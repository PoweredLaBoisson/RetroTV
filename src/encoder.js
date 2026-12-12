import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { loadDb } from './store.js';
import { mediaPath, MediaError } from './media.js';

function ffmpegBin() {
  return String(loadDb().settings.ffmpegPath || 'ffmpeg').trim() || 'ffmpeg';
}

function run(bin, args, timeout = 20_000) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let child;
    try {
      child = spawn(bin, args, { windowsHide: true });
    } catch (error) {
      resolve({ code: -1, out, err: error.message });
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ code: -1, out, err: `${err}\nDélai dépassé.` });
    }, timeout);
    child.stdout.on('data', (chunk) => { out += chunk.toString(); if (out.length > 200_000) out = out.slice(-100_000); });
    child.stderr.on('data', (chunk) => { err += chunk.toString(); if (err.length > 200_000) err = err.slice(-100_000); });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: `${err}\n${error.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

function testArgs(settings) {
  const common = ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=10', '-t', '1'];
  if (settings.amdEncoder === 'h264_vaapi') {
    return [...common, '-vaapi_device', settings.amdDevice || '/dev/dri/renderD128',
      '-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi', '-f', 'null', '-'];
  }
  return [...common, '-c:v', 'h264_amf', '-f', 'null', '-'];
}

export async function encoderStatus({ test = false } = {}) {
  const db = loadDb();
  const settings = db.settings;
  const bin = ffmpegBin();
  const base = {
    ffmpegPath: bin,
    selected: settings.amdEncoder || 'h264_amf',
    device: settings.amdDevice || '/dev/dri/renderD128',
    bitrate: Number(settings.amdBitrate) || 6000,
    version: null,
    amf: false,
    vaapi: false,
    available: false,
    tested: false,
    testOk: null,
    error: null,
    detail: null
  };

  const version = await run(bin, ['-hide_banner', '-version'], 8000);
  if (version.code !== 0) {
    return { ...base, error: `ffmpeg introuvable (${bin}). Indiquez son chemin complet dans les réglages.` };
  }
  base.version = (version.out.split(/\r?\n/)[0] || '').replace(/^ffmpeg version\s*/i, '').slice(0, 120);

  const encoders = await run(bin, ['-hide_banner', '-encoders'], 10_000);
  const text = `${encoders.out}\n${encoders.err}`;
  base.amf = /\bh264_amf\b/.test(text);
  base.vaapi = /\bh264_vaapi\b/.test(text);
  base.available = base.selected === 'h264_vaapi' ? base.vaapi : base.amf;
  if (!base.available) {
    base.error = base.selected === 'h264_vaapi'
      ? 'Cette version de ffmpeg ne propose pas h264_vaapi.'
      : 'Cette version de ffmpeg ne propose pas h264_amf.';
    return base;
  }

  if (!test) return base;
  base.tested = true;
  const result = await run(bin, testArgs(settings), 30_000);
  base.testOk = result.code === 0;
  if (!base.testOk) {
    const last = result.err.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ');
    base.error = `Le test d’encodage AMD a échoué${last ? ` : ${last}` : '.'}`;
  }
  return base;
}

function transcodeArgs(settings, input, { encoder = 'software', start = 0, duration = 0 } = {}) {
  const bitrate = Math.max(500, Number(settings.amdBitrate) || 6000);
  const useAmd = encoder === 'amd';
  const video = useAmd && settings.amdEncoder === 'h264_vaapi'
    ? [
      '-vaapi_device', settings.amdDevice || '/dev/dri/renderD128',
      '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=nv12,hwupload',
      '-c:v', 'h264_vaapi', '-profile:v', 'main', '-level', '4.1',
      '-b:v', `${bitrate}k`, '-maxrate', `${bitrate}k`, '-bufsize', `${bitrate * 2}k`
    ]
    : useAmd
      ? [
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
        '-c:v', 'h264_amf', '-profile:v', 'main', '-level', '4.1',
        '-b:v', `${bitrate}k`, '-maxrate', `${bitrate}k`, '-bufsize', `${bitrate * 2}k`
      ]
      : [
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
        '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
        '-profile:v', 'main', '-level', '4.1', '-pix_fmt', 'yuv420p',
        '-g', '50', '-keyint_min', '50', '-sc_threshold', '0',
        '-b:v', `${bitrate}k`, '-maxrate', `${bitrate}k`, '-bufsize', `${bitrate * 2}k`
      ];

  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin', '-re'];
  if (Number(start) > 0) args.push('-ss', Number(start).toFixed(3));
  args.push('-i', input);
  if (Number(duration) > 0) args.push('-t', Number(duration).toFixed(3));
  args.push(
    '-map', '0:v:0',
    '-map', '0:a:0?',
    ...video,
    '-sn', '-dn',
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000',
    '-max_muxing_queue_size', '1024',
    '-f', 'mpegts', 'pipe:1'
  );
  return args;
}

/** Flux MPEG-TS H.264/AAC pour VLC, avec démarrage et durée optionnels. */
export async function streamTranscode(mediaId, req, res, options = {}) {
  const db = loadDb();
  const media = db.media.find((item) => item.id === mediaId);
  if (!media) throw new MediaError(404, 'Média introuvable.');
  const settings = db.settings;
  const bin = ffmpegBin();

  let input;
  if (media.source === 'jellyfin') {
    // Le proxy local ajoute l'en-tête Authorization : Jellyfin 12 refuse
    // la clé passée en ?api_key=. ffmpeg n'a donc jamais la clé.
    const port = Number(process.env.PORT) || 8099;
    input = `http://127.0.0.1:${port}/stream/${encodeURIComponent(media.id)}`;
  } else {
    const file = mediaPath(media.file);
    if (!file || !fs.existsSync(file)) throw new MediaError(404, 'Fichier média manquant.');
    input = file;
  }

  const args = transcodeArgs(settings, input, options);
  const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let headersSent = false;
  let ended = false;

  child.on('error', (error) => {
    if (ended) return;
    ended = true;
    if (!headersSent && !res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`ffmpeg : ${error.message}`);
    } else {
      res.destroy();
    }
  });

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 8000) stderr = stderr.slice(-4000);
  });

  child.on('close', (code) => {
    if (ended) return;
    ended = true;
    if (!res.writableEnded && res.headersSent) res.end();
    if (code !== 0 && !res.writableEnded) {
      const last = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ');
      res.destroy(new Error(last || `ffmpeg a quitté avec le code ${code}.`));
    }
  });

  req.on('close', () => {
    if (!ended) child.kill('SIGKILL');
  });

  res.writeHead(200, {
    'Content-Type': 'video/mp2t',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  headersSent = true;
  child.stdout.pipe(res);
}
