import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, loadDb, normalizeVideoQuality } from './store.js';
import { mediaPath, MediaError } from './media.js';
import { qualityProfile } from './quality.js';

/**
 * HLS à la demande pour les clients qui ne lisent ni MKV ni H.265 (iOS 6).
 * Un seul ffmpeg par média ; le flux démarre au décalage demandé par le direct.
 */

const LIVE_ROOT = path.join(DATA_DIR, 'live', 'media');
const HLS_TIME = 2;
const HLS_LIST_SIZE = 4;
const IDLE_MS = 120_000;
const sessions = new Map();

function videoFilters(profile, crt) {
  const base = `scale=${profile.width}:${profile.height}:force_original_aspect_ratio=decrease,pad=${profile.width}:${profile.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  if (!crt) return base;
  return `${base},eq=contrast=1.08:saturation=1.12,noise=alls=5:allf=t+u,rgbashift=rh=1:bh=-1,drawgrid=w=iw:h=3:t=1:c=black@0.16,vignette=PI/6`;
}

function ffmpegBin() {
  return String(loadDb().settings.ffmpegPath || 'ffmpeg').trim() || 'ffmpeg';
}

function liveDir(mediaId, sessionKey) {
  return path.join(LIVE_ROOT, mediaId, sessionKey);
}

export function hlsSessionKey(mediaId, quality, crt) {
  return `${mediaId}-${normalizeVideoQuality(quality)}-${crt ? 'crt' : 'plain'}`;
}

function inputFor(media) {
  if (media.source === 'jellyfin') {
    const port = Number(process.env.PORT) || 8099;
    return `http://127.0.0.1:${port}/stream/${encodeURIComponent(media.id)}`;
  }
  const file = mediaPath(media.file);
  if (!file) throw new MediaError(404, 'Fichier média manquant sur le disque.');
  return file;
}

function hardwareAvailable(settings) {
  return settings.amdEncoder === 'h264_vaapi'
    && Boolean(settings.amdDevice)
    && fs.existsSync(settings.amdDevice);
}

function transcodeArgs(settings, input, offset, dir, hardware, quality, crt, baseUrl) {
  const profile = qualityProfile(normalizeVideoQuality(quality));
  const filters = videoFilters(profile, crt);
  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin'];
  if (Number(offset) > 0.5) args.push('-ss', Number(offset).toFixed(3));
  const video = hardware
    ? [
      '-vaapi_device', settings.amdDevice,
      '-vf', `${filters},format=nv12,hwupload`,
      '-c:v', 'h264_vaapi',
      '-profile:v', 'main',
      '-level', profile.level,
      '-b:v', profile.bitrate, '-maxrate', profile.maxrate, '-bufsize', profile.bufsize
    ]
    : [
      '-vf', filters,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-tune', 'zerolatency',
      '-profile:v', 'main',
      '-level', profile.level,
      '-pix_fmt', 'yuv420p',
      '-b:v', profile.bitrate, '-maxrate', profile.maxrate, '-bufsize', profile.bufsize
    ];
  args.push(
    '-re',
    '-i', input,
    '-map', '0:v:0',
    '-map', '0:a:0?',
    ...video,
    '-force_key_frames', 'expr:gte(t,n_forced*2)',
    '-sc_threshold', '0',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ac', '2',
    '-f', 'hls',
    '-hls_time', String(HLS_TIME),
    '-hls_list_size', String(HLS_LIST_SIZE),
    '-hls_flags', 'delete_segments+omit_endlist',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'),
    '-hls_base_url', baseUrl,
    path.join(dir, 'index.m3u8')
  );
  return args;
}

function stopSession(sessionKey, { remove = true } = {}) {
  const session = sessions.get(sessionKey);
  if (!session) return;
  sessions.delete(sessionKey);
  try { session.child.kill('SIGKILL'); } catch {}
  if (remove) {
    setTimeout(() => {
      // Une nouvelle session peut avoir repris le même dossier entre-temps.
      if (sessions.has(sessionKey)) return;
      try { fs.rmSync(session.dir, { recursive: true, force: true }); } catch {}
    }, 1000);
  }
}

function startSession(media, offset, settings, hardware, quality, crt) {
  const key = hlsSessionKey(media.id, quality, crt);
  const dir = liveDir(media.id, key);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const input = inputFor(media);
  const bin = ffmpegBin();
  const baseUrl = `/api/hls/${encodeURIComponent(media.id)}/${encodeURIComponent(key)}/`;
  const child = spawn(bin, transcodeArgs(settings, input, offset, dir, hardware, quality, crt, baseUrl), {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe']
  });
  const session = {
    mediaId: media.id,
    key,
    offset: Number(offset) || 0,
    quality: normalizeVideoQuality(quality),
    crt: Boolean(crt),
    dir,
    child,
    lastAccess: Date.now(),
    stderr: ''
  };
  sessions.set(key, session);

  child.stderr.on('data', (chunk) => {
    session.stderr += chunk.toString();
    if (session.stderr.length > 8000) session.stderr = session.stderr.slice(-4000);
  });
  child.on('error', (error) => {
    session.stderr += `\n${error.message}`;
    console.error('[hls] ffmpeg :', error.message);
  });
  child.on('close', (code) => {
    if (sessions.get(session.key) !== session) return;
    sessions.delete(session.key);
    if (code !== 0 && code !== null) {
      console.error(`[hls] ffmpeg ${media.id} a quitté avec le code ${code}.`, session.stderr.slice(-800));
    }
    setTimeout(() => {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    }, 30_000);
  });
  return session;
}

function playlistSegmentsReady(session, file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const names = text.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split('/').pop());
    if (!names.length) return false;
    return names.every((name) => {
      if (!/^seg\d+\.ts$/.test(name)) return false;
      try {
        return fs.statSync(path.join(session.dir, name)).size > 0;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function waitForPlaylist(session, timeout = 20_000) {
  const file = path.join(session.dir, 'index.m3u8');
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (sessions.get(session.key) !== session || Date.now() - started > timeout) {
        clearInterval(timer);
        const detail = session.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ');
        reject(new MediaError(502, `Transcodage HLS impossible${detail ? ` : ${detail}` : '.'}`));
        return;
      }
      if (fs.existsSync(file) && playlistSegmentsReady(session, file)) {
        clearInterval(timer);
        resolve();
      }
    }, 200);
  });
}

export async function ensureHlsSession(media, offset = 0, options = {}) {
  if (!media) throw new MediaError(404, 'Média introuvable.');
  const startOffset = Math.max(0, Math.min(86_400, Number(offset) || 0));
  const quality = normalizeVideoQuality(options.quality);
  const crt = Boolean(options.crt);
  const key = hlsSessionKey(media.id, quality, crt);
  const current = sessions.get(key);
  // Le lecteur HLS peut redemander la playlist sans le paramètre offset :
  // on garde la session vivante plutôt que de repartir du début.
  if (current && current.child && current.child.exitCode === null) {
    current.lastAccess = Date.now();
    return current;
  }
  if (current) stopSession(key);

  const settings = loadDb().settings;
  const hardware = hardwareAvailable(settings);
  let session = startSession(media, startOffset, settings, hardware, quality, crt);
  try {
    await waitForPlaylist(session);
  } catch (error) {
    stopSession(key);
    if (!hardware) throw error;
    // Le GPU est configuré mais le flux n'a pas démarré : on repasse en CPU.
    console.error(`[hls] VAAPI a échoué pour ${media.id}, repli libx264.`);
    session = startSession(media, startOffset, settings, false, quality, crt);
    await waitForPlaylist(session);
  }
  return session;
}

export function hlsPlaylistPath(sessionKey) {
  const session = sessions.get(sessionKey);
  return session ? path.join(session.dir, 'index.m3u8') : null;
}

export function hlsSegmentPath(sessionKey, name) {
  const session = sessions.get(sessionKey);
  if (!session) return null;
  const safe = path.basename(String(name || ''));
  if (!/^seg\d+\.ts$/.test(safe)) return null;
  const full = path.join(session.dir, safe);
  if (!fs.existsSync(full)) return null;
  session.lastAccess = Date.now();
  return full;
}

export function stopAllHls() {
  for (const sessionKey of [...sessions.keys()]) stopSession(sessionKey);
}

const cleaner = setInterval(() => {
  const now = Date.now();
  for (const [sessionKey, session] of sessions) {
    if (now - session.lastAccess > IDLE_MS) stopSession(sessionKey);
  }
}, 30_000);
cleaner.unref?.();
