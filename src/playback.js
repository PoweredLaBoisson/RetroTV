import { spawn } from 'node:child_process';
import { loadDb, saveDb, normalizeVideoQuality } from './store.js';
import { mediaPath, probeMediaFile, MediaError } from './media.js';
import { qualityProfile } from './quality.js';

/**
 * Flux MP4 fragmenté pour le récepteur web. Le conteneur MKV et les pistes
 * AC3, E-AC3, DTS ou TrueHD ne sont pas lisibles par Chrome. La vidéo H.264
 * est copiée sans perte, l'audio est réencodé en AAC, et le tout est remuxé
 * en MP4 au fil de la lecture. Les autres codecs vidéo sont transcodés.
 */

const NON_COPYABLE_VIDEO = new Set([
  'hevc', 'h265', 'mpeg2video', 'mpeg4', 'msmpeg4v3', 'vc1', 'wmv1', 'wmv2', 'wmv3', 'theora'
]);

function ffmpegBin() {
  return String(loadDb().settings.ffmpegPath || 'ffmpeg').trim() || 'ffmpeg';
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

/** Complète les codecs manquants pour les médias ajoutés avant cette version. */
async function ensureCodecs(media, input) {
  if (media.codecProbed || media.videoCodec || media.audioCodec || media.source === 'jellyfin') return;
  const probe = await probeMediaFile(input);
  media.videoCodec = probe.videoCodec || null;
  media.audioCodec = probe.audioCodec || null;
  media.codecProbed = true;
  try { saveDb(); } catch {}
}

function videoFilters(profile) {
  return `scale=${profile.width}:${profile.height}:force_original_aspect_ratio=decrease,pad=${profile.width}:${profile.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

function transcodeArgs(media, input, offset, quality, forceTranscode) {
  const profile = qualityProfile(normalizeVideoQuality(quality));
  const codec = String(media.videoCodec || '').toLowerCase();
  const copyVideo = !forceTranscode && codec !== '' && !NON_COPYABLE_VIDEO.has(codec);
  const args = ['-hide_banner', '-loglevel', 'warning', '-nostdin'];
  if (offset > 0.5) args.push('-ss', offset.toFixed(3));
  args.push('-re', '-i', input);
  args.push('-map', '0:V:0', '-map', '0:a:0?');
  if (copyVideo) {
    args.push('-c:v', 'copy');
  } else {
    args.push(
      '-vf', videoFilters(profile),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-tune', 'zerolatency',
      '-profile:v', 'main',
      '-level', profile.level,
      '-pix_fmt', 'yuv420p',
      '-b:v', profile.bitrate, '-maxrate', profile.maxrate, '-bufsize', profile.bufsize
    );
  }
  args.push(
    '-c:a', 'aac',
    '-b:a', '160k',
    '-ac', '2',
    '-ar', '48000',
    '-sn', '-dn',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4',
    'pipe:1'
  );
  return args;
}

/** Route GET /api/play/:id : MP4 fragmenté lisible par le navigateur. */
export async function streamPlayable(mediaId, req, res, options = {}) {
  const media = loadDb().media.find((item) => item.id === mediaId);
  if (!media) throw new MediaError(404, 'Média introuvable.');

  const input = inputFor(media);
  await ensureCodecs(media, input);

  const offset = Math.max(0, Math.min(86_400, Number(options.offset) || 0));
  const args = transcodeArgs(media, input, offset, options.quality, options.video === 'transcode');
  const child = spawn(ffmpegBin(), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  let headersSent = false;
  let ended = false;
  const headerTimer = setTimeout(() => {
    if (headersSent || ended) return;
    ended = true;
    try { child.kill('SIGKILL'); } catch {}
    if (!res.headersSent) {
      res.writeHead(504, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('ffmpeg n’a produit aucune image.');
    }
  }, 15_000);

  child.on('error', (error) => {
    if (ended) return;
    ended = true;
    clearTimeout(headerTimer);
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
    clearTimeout(headerTimer);
    if (!headersSent && !res.headersSent) {
      const last = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ');
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(`Transcodage impossible${last ? ` : ${last}` : '.'}`);
      return;
    }
    if (!res.writableEnded) res.end();
    if (code !== 0) {
      const last = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ');
      console.error(`[play] ffmpeg ${mediaId} a quitté avec le code ${code}${last ? ` : ${last}` : '.'}`);
      if (!res.writableEnded) res.destroy();
    }
  });

  res.on('close', () => {
    clearTimeout(headerTimer);
    if (!ended) {
      ended = true;
      try { child.kill('SIGKILL'); } catch {}
    }
  });

  // On n'annonce 200 qu'après la première donnée : une erreur ffmpeg donne
  // un vrai code 502 au navigateur au lieu d'un flux vide.
  child.stdout.once('data', (first) => {
    if (ended || res.destroyed) return;
    clearTimeout(headerTimer);
    child.stdout.pause();
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'none',
      'X-Content-Type-Options': 'nosniff'
    });
    headersSent = true;
    res.write(first);
    child.stdout.pipe(res);
  });
}
