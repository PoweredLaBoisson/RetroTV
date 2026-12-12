import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, loadDb, normalizeVideoQuality } from './store.js';
import { MediaError } from './media.js';
import { qualityProfile } from './quality.js';

/**
 * Écran virtuel WeatherStar : Xvfb + Chromium + ffmpeg.
 * Le navigateur affiche la page ws4kp en continu ; ffmpeg capture l'écran
 * et publie un flux HLS. Le serveur rediffuse ce flux à l'application iOS 6.
 */

const DIR = path.join(DATA_DIR, 'live', 'weatherstar');
const DISPLAY = process.env.WEATHERSTAR_DISPLAY || ':99';
const ENV_WIDTH = Math.max(320, Number(process.env.WEATHERSTAR_WIDTH) || 0);
const ENV_HEIGHT = Math.max(240, Number(process.env.WEATHERSTAR_HEIGHT) || 0);
const FPS = Math.max(5, Math.min(30, Number(process.env.WEATHERSTAR_FPS) || 15));
const ENABLED = process.env.WEATHERSTAR_ENABLED !== '0' && process.platform === 'linux';

const state = {
  started: false,
  stopping: false,
  xvfb: null,
  chrome: null,
  ffmpeg: null,
  pulse: null,
  quality: null,
  crt: false,
  aspect: null
};
let starting = null;
let restartTimer = null;
let pulseEnv = null;
let pulseReady = false;
let usePulseAudio = false;
let chromiumMissing = false;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function commandExists(bin) {
  if (!bin) return false;
  try {
    return spawnSync('which', [bin], { stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  }
}

function findChromium() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable'
  ].filter(Boolean);
  return candidates.find(commandExists) || null;
}

function ffmpegBin() {
  return String(loadDb().settings.ffmpegPath || 'ffmpeg').trim() || 'ffmpeg';
}

function ffmpegHasPulse() {
  try {
    const result = spawnSync(ffmpegBin(), ['-hide_banner', '-devices'], { encoding: 'utf8' });
    const text = `${result.stdout || ''}\n${result.stderr || ''}`;
    return result.status === 0 && /\bpulse\b/.test(text);
  } catch {
    return false;
  }
}

function weatherChannel() {
  const db = loadDb();
  return db.channels.find((channel) => channel.type === 'weather') || null;
}

function screenSize(channel) {
  if (ENV_WIDTH && ENV_HEIGHT) return { width: ENV_WIDTH, height: ENV_HEIGHT };
  const profile = qualityProfile(normalizeVideoQuality(channel.videoQuality));
  if (channel.weatherAspect === '16:9') {
    return { width: profile.width, height: profile.height };
  }
  return { width: Math.round(profile.height * 4 / 3), height: profile.height };
}

function crtFilters() {
  return 'eq=contrast=1.08:saturation=1.12,noise=alls=5:allf=t+u,rgbashift=rh=1:bh=-1,drawgrid=w=iw:h=3:t=1:c=black@0.16,vignette=PI/6';
}

function screenUrl(channel, settings) {
  const query = new URLSearchParams();
  query.set('query', String(channel.weatherQuery || settings.ws4kpQuery || '').trim().replace(/^\?/, ''));
  query.set('aspect', channel.weatherAspect === '16:9' ? '16:9' : '4:3');
  query.set('music', channel.weatherMusic !== false && settings.weatherMusic !== false ? '1' : '0');
  query.set('track', channel.weatherMusicTrack || 'weatherstar');
  query.set('logo', channel.weatherLogoPosition || 'center');
  const port = Number(process.env.PORT) || 8099;
  return `http://127.0.0.1:${port}/weatherstar-screen.html?${query.toString()}`;
}

async function startPulse() {
  if (pulseEnv) return pulseReady;
  if (!commandExists('pulseaudio') || !commandExists('pactl')) return false;
  const runtime = '/tmp/retrotv-pulse';
  fs.mkdirSync(runtime, { recursive: true });
  pulseEnv = {
    ...process.env,
    XDG_RUNTIME_DIR: runtime,
    PULSE_SERVER: `unix:${runtime}/pulse/native`
  };
  try {
    state.pulse = spawn('pulseaudio', ['--daemonize=yes', '--exit-idle-time=-1', '--log-target=stderr'], {
      env: pulseEnv,
      stdio: 'ignore'
    });
    state.pulse.on('error', () => {});
  } catch {
    pulseEnv = null;
    return false;
  }
  await delay(1400);
  const result = spawnSync('pactl', ['load-module', 'module-null-sink', 'sink_name=retrotv'], {
    env: pulseEnv,
    encoding: 'utf8'
  });
  pulseReady = result.status === 0;
  if (!pulseReady) console.error('[weatherstar] PulseAudio indisponible : audio de secours silencieux.');
  return pulseReady;
}

function ffmpegArgs(channel) {
  const { width, height } = screenSize(channel);
  const profile = qualityProfile(normalizeVideoQuality(channel.videoQuality));
  const bitrate = profile.bitrate;
  const args = [
    '-hide_banner', '-loglevel', 'warning', '-nostdin',
    '-thread_queue_size', '512',
    '-f', 'x11grab',
    '-draw_mouse', '0',
    '-framerate', String(FPS),
    '-video_size', `${width}x${height}`,
    '-i', `${DISPLAY}.0`
  ];
  if (usePulseAudio) {
    args.push('-thread_queue_size', '512', '-f', 'pulse', '-i', 'retrotv.monitor');
  } else {
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }
  args.push(
    '-map', '0:v:0',
    '-map', '1:a:0',
    ...(channel.crtFilter ? ['-vf', crtFilters()] : []),
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-tune', 'zerolatency',
    '-profile:v', 'main',
    '-level', profile.level,
    '-pix_fmt', 'yuv420p',
    '-g', String(FPS * 2),
    '-keyint_min', String(FPS * 2),
    '-sc_threshold', '0',
    '-b:v', bitrate,
    '-maxrate', profile.maxrate,
    '-bufsize', profile.bufsize,
    '-c:a', 'aac',
    '-b:a', '96k',
    '-ac', '2',
    '-f', 'hls',
    '-hls_time', '2',
    '-hls_list_size', '4',
    '-hls_flags', 'delete_segments+omit_endlist',
    '-hls_segment_filename', path.join(DIR, 'seg%05d.ts'),
    path.join(DIR, 'index.m3u8')
  );
  return args;
}

function stopChildren() {
  for (const key of ['ffmpeg', 'chrome', 'xvfb']) {
    const child = state[key];
    state[key] = null;
    if (child) {
      try { child.kill('SIGKILL'); } catch {}
    }
  }
}

function scheduleRestart(reason) {
  if (state.stopping || restartTimer) return;
  state.started = false;
  stopChildren();
  console.error(`[weatherstar] ${reason}. Nouvelle tentative dans 4 s.`);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    startWeatherStar().catch((error) => {
      console.error('[weatherstar] redémarrage impossible :', error.message);
    });
  }, 4000);
}

async function spawnStack() {
  const channel = weatherChannel();
  if (!channel) {
    console.log('[weatherstar] aucune chaîne météo, écran virtuel non démarré.');
    return false;
  }
  const chromium = findChromium();
  if (!chromium) {
    chromiumMissing = true;
    console.error('[weatherstar] Chromium introuvable. Installez chromium dans le conteneur.');
    return false;
  }

  const { width, height } = screenSize(channel);
  await startPulse();
  usePulseAudio = pulseReady && ffmpegHasPulse();
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });

  state.xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp', '-ac'], {
    stdio: 'ignore'
  });
  state.xvfb.on('error', (error) => scheduleRestart(`Xvfb : ${error.message}`));
  state.xvfb.on('close', (code) => scheduleRestart(`Xvfb a quitté (${code})`));
  await delay(900);
  if (state.stopping) return false;

  const env = {
    ...process.env,
    DISPLAY,
    ...(pulseEnv ? { PULSE_SERVER: pulseEnv.PULSE_SERVER, PULSE_SINK: 'retrotv' } : {})
  };
  const settings = loadDb().settings;
  const url = screenUrl(channel, settings);
  state.chrome = spawn(chromium, [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--kiosk',
    '--app=' + url,
    '--window-size=' + `${width},${height}`,
    '--window-position=0,0',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-infobars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--user-data-dir=/tmp/retrotv-chromium'
  ], { env, stdio: 'ignore' });
  state.chrome.on('error', (error) => scheduleRestart(`Chromium : ${error.message}`));
  state.chrome.on('close', (code) => scheduleRestart(`Chromium a quitté (${code})`));
  await delay(3500);
  if (state.stopping) return false;

  const bin = ffmpegBin();
  state.quality = normalizeVideoQuality(channel.videoQuality);
  state.crt = channel.crtFilter === true;
  state.aspect = channel.weatherAspect === '16:9' ? '16:9' : '4:3';
  state.ffmpeg = spawn(bin, ffmpegArgs(channel), {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true
  });
  let stderr = '';
  state.ffmpeg.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 4000) stderr = stderr.slice(-2000);
  });
  state.ffmpeg.on('error', (error) => scheduleRestart(`ffmpeg : ${error.message}`));
  state.ffmpeg.on('close', (code) => {
    if (code !== 0 && stderr.trim()) {
      console.error('[weatherstar] ffmpeg :', stderr.trim().split(/\r?\n/).slice(-2).join(' '));
    }
    scheduleRestart(`ffmpeg a quitté (${code})`);
  });

  console.log(`[weatherstar] écran virtuel ${width}x${height}, ${FPS} i/s, qualité ${normalizeVideoQuality(channel.videoQuality)}${channel.crtFilter ? ', filtre cathodique' : ''}, HLS dans ${DIR}`);
  return true;
}

export function weatherStarEnabled() {
  return ENABLED && fs.existsSync(path.join(DIR, 'index.m3u8'));
}

export async function startWeatherStar() {
  if (!ENABLED) {
    if (process.platform === 'win32') {
      console.log('[weatherstar] désactivé sur Windows ; utilisez le conteneur Docker pour l’écran virtuel.');
    }
    return false;
  }
  if (state.started) return true;
  if (chromiumMissing) return false;
  if (starting) return starting;
  state.stopping = false;
  starting = spawnStack()
    .then((ok) => {
      state.started = Boolean(ok);
      return ok;
    })
    .catch((error) => {
      console.error('[weatherstar] démarrage impossible :', error.message);
      scheduleRestart(error.message);
      return false;
    })
    .finally(() => { starting = null; });
  return starting;
}

export async function ensureWeatherStar() {
  const channel = weatherChannel();
  const quality = normalizeVideoQuality(channel?.videoQuality);
  const crt = channel?.crtFilter === true;
  const aspect = channel?.weatherAspect === '16:9' ? '16:9' : '4:3';
  let restarted = false;
  if (state.started && (state.quality !== quality || state.crt !== crt || state.aspect !== aspect)) {
    stopWeatherStar();
    await delay(600);
    fs.rmSync(DIR, { recursive: true, force: true });
    restarted = true;
  }
  if (!restarted && fs.existsSync(path.join(DIR, 'index.m3u8'))) return;
  if (!state.started) await startWeatherStar();
  const started = Date.now();
  while (!fs.existsSync(path.join(DIR, 'index.m3u8')) && Date.now() - started < 15_000) {
    await delay(250);
  }
  if (!fs.existsSync(path.join(DIR, 'index.m3u8'))) {
    throw new MediaError(503, 'Écran virtuel WeatherStar indisponible. Vérifiez Chromium et Xvfb dans le conteneur.');
  }
}

export function weatherStarPlaylistPath() {
  return path.join(DIR, 'index.m3u8');
}

export function weatherStarSegmentPath(name) {
  const safe = path.basename(String(name || ''));
  if (!/^seg\d+\.ts$/.test(safe)) return null;
  const full = path.join(DIR, safe);
  return fs.existsSync(full) ? full : null;
}

export function stopWeatherStar() {
  state.stopping = true;
  state.started = false;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  stopChildren();
  if (state.pulse) {
    const pulse = state.pulse;
    state.pulse = null;
    try { pulse.kill('SIGTERM'); } catch {}
  }
  pulseEnv = null;
  pulseReady = false;
}
