import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { loadDb, saveDb, MEDIA_DIR, uid } from './store.js';

const VIDEO_MIME = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/x-matroska': '.mkv',
  'application/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
  'video/avi': '.avi',
  'video/mp2t': '.ts',
  'video/mpeg': '.mpg',
  'video/x-flv': '.flv',
  'video/x-ms-wmv': '.wmv',
  'video/3gpp': '.3gp',
  'video/ogg': '.ogv'
};
const IMAGE_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};
const EXT_MIME = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.3gp': 'video/3gpp',
  '.ogv': 'video/ogg',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};
// Codecs audio que Chrome, Firefox, Edge et Safari lisent sans conversion.
const BROWSER_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
const REMUX_EXTENSIONS = new Set(['.mkv', '.avi', '.ts', '.m2ts', '.mpg', '.mpeg', '.flv', '.wmv', '.3gp', '.ogv']);
const REMUX_MIME = new Set([
  'video/x-matroska',
  'application/x-matroska',
  'video/x-msvideo',
  'video/avi',
  'video/mp2t',
  'video/mpeg',
  'video/x-flv',
  'video/x-ms-wmv',
  'video/3gpp',
  'video/ogg'
]);

/**
 * Vrai quand le navigateur ne peut pas lire le fichier tel quel : conteneur
 * MKV/AVI/TS, ou piste audio AC3, E-AC3, DTS, TrueHD. Le son est alors
 * réencodé en AAC et le fichier est remuxé en MP4 fragmenté.
 */
export function needsPlaybackRemux(media) {
  if (!media) return false;
  const mime = String(media.mime || '').toLowerCase().split(';')[0].trim();
  const ext = path.extname(String(media.file || '')).toLowerCase();
  const audio = String(media.audioCodec || '').toLowerCase();
  if (audio && !BROWSER_AUDIO.has(audio)) return true;
  if (REMUX_EXTENSIONS.has(ext) || REMUX_MIME.has(mime)) return true;
  return false;
}

export class MediaError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Enregistre un fichier reçu par multipart dans data/media ou data/art.
 * Retourne { stored, size, mime, ext }.
 */
export async function storeUpload(file, filename, { dir = MEDIA_DIR, image = false, prefix = image ? 'img' : 'md' } = {}) {
  if (!file || !file.path) throw new MediaError(400, 'Fichier manquant.');
  const allowed = image ? IMAGE_MIME : VIDEO_MIME;
  const original = path.basename(String(filename || file.name || 'fichier')).replace(/[^A-Za-z0-9._-]/g, '_');
  const originalExt = path.extname(original).toLowerCase();
  let mime = String(file.type || '').toLowerCase().split(';')[0].trim();

  if (!mime || mime === 'application/octet-stream') {
    mime = EXT_MIME[originalExt] || '';
  }

  const allowedByMime = Boolean(allowed[mime]);
  const allowedByExt = Object.entries(allowed).some(([, ext]) => ext === originalExt);
  if (!allowedByMime && !allowedByExt) {
    await fs.promises.unlink(file.path).catch(() => {});
    throw new MediaError(415, image
      ? 'Image refusée. Formats : JPEG, PNG, WebP ou GIF.'
      : 'Vidéo refusée. Formats : MP4, MKV, WebM, MOV, AVI, TS, MPG, FLV, WMV, 3GP ou OGV.');
  }

  if (!allowedByMime) mime = EXT_MIME[originalExt] || mime;
  const ext = allowed[mime] || (allowedByExt ? originalExt : '.bin');
  const stored = `${prefix}_${uid('f').slice(2)}${ext}`;
  const target = path.join(dir, stored);

  try {
    await fs.promises.copyFile(file.path, target);
  } finally {
    await fs.promises.unlink(file.path).catch(() => {});
  }
  const stat = await fs.promises.stat(target);
  return { stored, size: stat.size, mime, ext };
}

/** Lit la durée et les codecs vidéo/audio avec ffmpeg, sans créer de fichier. */
export function probeMediaFile(filePath) {
  return new Promise((resolve) => {
    const bin = String(loadDb().settings.ffmpegPath || 'ffmpeg').trim() || 'ffmpeg';
    const empty = { duration: 0, videoCodec: null, audioCodec: null };
    let stderr = '';
    let child;
    try {
      child = spawn(bin, ['-hide_banner', '-nostdin', '-i', filePath], { windowsHide: true });
    } catch {
      resolve(empty);
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      resolve(empty);
    }, 15_000);
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 64_000) stderr = stderr.slice(-32_000);
    });
    child.on('error', () => { clearTimeout(timer); resolve(empty); });
    child.on('close', () => {
      clearTimeout(timer);
      const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
      const seconds = durationMatch
        ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
        : 0;
      const videoMatch = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Video: ([A-Za-z0-9_-]+)/.exec(stderr);
      const audioMatch = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio: ([A-Za-z0-9_-]+)/.exec(stderr);
      resolve({
        duration: Number.isFinite(seconds) ? Math.round(seconds) : 0,
        videoCodec: videoMatch ? videoMatch[1].toLowerCase() : null,
        audioCodec: audioMatch ? audioMatch[1].toLowerCase() : null
      });
    });
  });
}

function probeDurationWithFfmpeg(filePath) {
  return probeMediaFile(filePath).then((probe) => probe.duration);
}

/** Complète les codecs des médias ajoutés avant la version qui les enregistre. */
export async function hydrateMediaCodecs() {
  const db = loadDb();
  let changed = false;
  for (const media of db.media) {
    if (media.source === 'jellyfin' || media.codecProbed) continue;
    const file = mediaPath(media.file);
    if (!file) continue;
    const probe = await probeMediaFile(file);
    media.videoCodec = probe.videoCodec || media.videoCodec || null;
    media.audioCodec = probe.audioCodec || media.audioCodec || null;
    media.codecProbed = true;
    changed = true;
  }
  if (changed) saveDb();
}

/** Lit la durée dans l'atome mvhd du MP4, puis avec ffmpeg pour les autres formats. */
export async function probeDuration(filePath) {
  let handle;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const { size } = await handle.stat();
    const max = Math.min(size, 2_000_000);
    const buffer = Buffer.alloc(max);
    await handle.read(buffer, 0, max, 0);

    let offset = 0;
    while (offset + 8 <= buffer.length) {
      const atomSize = buffer.readUInt32BE(offset);
      const atomType = buffer.toString('ascii', offset + 4, offset + 8);
      const header = atomSize === 1 ? 16 : 8;

      if (atomType === 'moov') {
        const duration = findMvhd(buffer, offset + header, Math.min(buffer.length, offset + (atomSize || buffer.length)));
        if (duration) return duration;
      }
      if (atomSize < 8) break;
      offset += atomSize;
    }

    // Certains MP4 placent « moov » à la fin du fichier : on lit la queue.
    if (size > max) {
      const tailSize = Math.min(size, 4_000_000);
      const tail = Buffer.alloc(tailSize);
      await handle.read(tail, 0, tailSize, size - tailSize);
      const index = tail.indexOf('mvhd');
      if (index >= 8) {
        const found = readMvhd(tail, index - 4);
        if (found) return found;
      }
    }
  } catch {
    // Le fichier n'est pas un MP4 lisible : ffmpeg tente sa chance.
  } finally {
    await handle?.close().catch(() => {});
  }
  return probeDurationWithFfmpeg(filePath);
}

function readMvhd(buffer, start) {
  if (start < 0 || start + 32 > buffer.length) return 0;
  const version = buffer[start + 8];
  const timeScale = version === 1
    ? buffer.readUInt32BE(start + 28)
    : buffer.readUInt32BE(start + 20);
  const duration = version === 1
    ? Number(buffer.readBigUInt64BE(start + 32))
    : buffer.readUInt32BE(start + 24);
  return timeScale > 0 ? Math.round(duration / timeScale) : 0;
}

function findMvhd(buffer, from, to) {
  let offset = from;
  while (offset + 8 <= to) {
    const size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'mvhd') {
      const duration = readMvhd(buffer, offset);
      if (duration) return duration;
    }
    if (size < 8) break;
    offset += size;
  }
  return 0;
}

export function mediaPath(file) {
  if (!file) return null;
  const safe = path.basename(String(file));
  const full = path.join(MEDIA_DIR, safe);
  return fs.existsSync(full) ? full : null;
}

export function parseRange(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match) return null;
  let start;
  let end;
  if (match[1] === '' && match[2] === '') return null;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Number(match[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

export function streamFile(filePath, req, res, mime = 'application/octet-stream') {
  const stat = fs.statSync(filePath);
  const range = parseRange(req.headers.range, stat.size);

  if (range) {
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Length': range.end - range.start + 1,
      'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath, { start: range.start, end: range.end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
}

/* ------------------------------------------------------------------ */
/* Jellyfin                                                            */
/* ------------------------------------------------------------------ */

export function cleanBase(value) {
  return String(value || '').trim().replace(/\/+$/, '').replace(/\/web(\/.*)?$/i, '');
}

export function jellyfinConfig() {
  const db = loadDb();
  return {
    base: cleanBase(db.settings.jellyfinUrl),
    key: String(db.settings.jellyfinKey || '').trim(),
    user: String(db.settings.jellyfinUser || '').trim(),
    pass: String(db.settings.jellyfinPass || '')
  };
}

let jellyfinSession = { base: '', user: '', pass: '', token: '', userId: '' };

function resetJellyfinSession() {
  jellyfinSession = { base: '', user: '', pass: '', token: '', userId: '' };
}

function authHeader(token = '') {
  return `MediaBrowser Client="RetroTV", Device="Regie", DeviceId="retrotv", Version="1.0.0"${token ? `, Token="${token}"` : ''}`;
}

/**
 * Jellyfin 12 refuse X-Emby-Token : l'en-tête Authorization est obligatoire.
 * On envoie aussi X-Emby-Token pour les anciens serveurs.
 */
function jellyfinHeaders(token, extra = {}) {
  return {
    Authorization: authHeader(token),
    'X-Emby-Token': token,
    ...extra
  };
}

export function jellyfinConfigured(cfg = jellyfinConfig()) {
  return Boolean(cfg.base && (cfg.key || (cfg.user && cfg.pass)));
}

/** Authentifie par clé API, ou par utilisateur/mot de passe si aucune clé. */
export async function jellyfinAuth(cfg = jellyfinConfig()) {
  if (!cfg.base) throw new MediaError(400, 'URL Jellyfin manquante.');
  if (cfg.key) return { ...cfg, token: cfg.key, userId: '', mode: 'key' };
  if (!cfg.user || !cfg.pass) {
    throw new MediaError(400, 'Jellyfin : renseignez une clé API, ou un utilisateur et un mot de passe.');
  }
  if (jellyfinSession.base === cfg.base
      && jellyfinSession.user === cfg.user
      && jellyfinSession.pass === cfg.pass
      && jellyfinSession.token) {
    return { ...cfg, token: jellyfinSession.token, userId: jellyfinSession.userId, mode: 'user' };
  }

  let res;
  try {
    res = await fetch(`${cfg.base}/Users/AuthenticateByName`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader(),
        'X-Emby-Authorization': authHeader()
      },
      body: JSON.stringify({ Username: cfg.user, Pw: cfg.pass }),
      signal: AbortSignal.timeout(12_000)
    });
  } catch (err) {
    throw new MediaError(502, `Jellyfin injoignable : ${err.message}`);
  }
  if (!res.ok) {
    throw new MediaError(res.status === 401 ? 401 : 502, res.status === 401
      ? 'Jellyfin refuse cet utilisateur ou ce mot de passe.'
      : `Jellyfin a répondu ${res.status} à la connexion.`);
  }
  const data = await res.json();
  if (!data?.AccessToken || !data?.User?.Id) throw new MediaError(502, 'Jellyfin n’a pas renvoyé de jeton.');
  jellyfinSession = { base: cfg.base, user: cfg.user, pass: cfg.pass, token: data.AccessToken, userId: data.User.Id };
  return { ...cfg, token: data.AccessToken, userId: data.User.Id, mode: 'user' };
}

export async function getJellyfinJson(base, token, endpoint) {
  if (!base) throw new MediaError(400, 'URL Jellyfin manquante.');
  if (!token) throw new MediaError(400, 'Jeton Jellyfin manquant.');
  let res;
  try {
    res = await fetch(`${base}${endpoint}`, {
      headers: jellyfinHeaders(token, { Accept: 'application/json' }),
      signal: AbortSignal.timeout(12_000)
    });
  } catch (err) {
    throw new MediaError(502, `Jellyfin injoignable : ${err.message}`);
  }
  if (res.status === 401 || res.status === 403) {
    resetJellyfinSession();
    throw new MediaError(res.status, 'Jellyfin refuse l’accès. Vérifiez la clé API ou le compte.');
  }
  if (!res.ok) throw new MediaError(502, `Jellyfin a répondu ${res.status}.`);
  return res.json();
}

export function itemsEndpoint(userId, query) {
  return userId ? `/Users/${encodeURIComponent(userId)}/Items?${query}` : `/Items?${query}`;
}

export async function jellyfinItems() {
  const auth = await jellyfinAuth();
  const query = 'IncludeItemTypes=Movie,Episode&Recursive=true&Fields=PrimaryImageAspectRatio,RunTimeTicks,ProductionYear,SeriesName,ParentIndexNumber,IndexNumber&SortBy=SortName&SortOrder=Ascending&Limit=300';
  const data = await getJellyfinJson(auth.base, auth.token, itemsEndpoint(auth.userId, query));
  const items = Array.isArray(data.Items) ? data.Items : [];
  return items.map((item) => ({
    id: item.Id,
    name: item.Name,
    year: item.ProductionYear || null,
    ticks: item.RunTimeTicks || 0,
    duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10_000_000) : 0,
    image: item.ImageTags?.Primary ? `/api/jellyfin/image/${item.Id}` : null,
    series: item.SeriesName || null,
    season: Number.isFinite(item.ParentIndexNumber) ? item.ParentIndexNumber : null,
    episode: Number.isFinite(item.IndexNumber) ? item.IndexNumber : null
  }));
}

export async function jellyfinSeries() {
  const auth = await jellyfinAuth();
  const query = 'IncludeItemTypes=Series&Recursive=true&Fields=ProductionYear,ChildCount&SortBy=SortName&SortOrder=Ascending&Limit=500';
  const data = await getJellyfinJson(auth.base, auth.token, itemsEndpoint(auth.userId, query));
  const items = Array.isArray(data.Items) ? data.Items : [];
  return items.map((item) => ({
    id: item.Id,
    name: item.Name,
    year: item.ProductionYear || null,
    episodeCount: Number(item.ChildCount) || 0,
    image: item.ImageTags?.Primary ? `/api/jellyfin/image/${item.Id}` : null
  }));
}

export async function jellyfinEpisodes(seriesId) {
  const auth = await jellyfinAuth();
  let query = 'Fields=RunTimeTicks,SeriesName,ParentIndexNumber,IndexNumber&StartIndex=0&Limit=500';
  if (auth.userId) query += `&UserId=${encodeURIComponent(auth.userId)}`;
  const data = await getJellyfinJson(auth.base, auth.token, `/Shows/${encodeURIComponent(seriesId)}/Episodes?${query}`);
  const items = Array.isArray(data.Items) ? data.Items : [];
  return items.map((item) => ({
    id: item.Id,
    name: item.Name,
    series: item.SeriesName || null,
    season: Number.isFinite(item.ParentIndexNumber) ? item.ParentIndexNumber : null,
    episode: Number.isFinite(item.IndexNumber) ? item.IndexNumber : null,
    ticks: item.RunTimeTicks || 0,
    duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10_000_000) : 0,
    image: item.ImageTags?.Primary ? `/api/jellyfin/image/${item.Id}` : null
  }));
}

export async function importJellyfinItem(itemId) {
  const auth = await jellyfinAuth();
  const data = await getJellyfinJson(
    auth.base,
    auth.token,
    `/Items?Ids=${encodeURIComponent(itemId)}&Fields=RunTimeTicks,SeriesName,ProductionYear,ParentIndexNumber,IndexNumber,SeriesId,MediaSources&Limit=1`
  );
  const item = Array.isArray(data.Items)
    ? data.Items.find((entry) => entry.Id === itemId) || data.Items[0]
    : null;
  if (!item || !item.Id) throw new MediaError(404, 'Média Jellyfin introuvable.');
  const streams = Array.isArray(item.MediaSources)
    ? (item.MediaSources[0]?.MediaStreams || [])
    : [];
  const videoStream = streams.find((stream) => stream?.Type === 'Video');
  const audioStream = streams.find((stream) => stream?.Type === 'Audio');
  const db = loadDb();
  const existing = db.media.find((m) => m.source === 'jellyfin' && m.jellyfinId === item.Id);
  if (existing) {
    if (videoStream?.Codec && existing.videoCodec !== videoStream.Codec) {
      existing.videoCodec = videoStream.Codec;
      saveDb();
    }
    if (audioStream?.Codec && existing.audioCodec !== audioStream.Codec) {
      existing.audioCodec = audioStream.Codec;
      saveDb();
    }
    return existing;
  }

  const container = String(item.Container || '').toLowerCase();
  const mime = container === 'mkv'
    ? 'video/x-matroska'
    : container === 'webm'
      ? 'video/webm'
      : container === 'mov'
        ? 'video/quicktime'
        : container === 'm4v'
          ? 'video/x-m4v'
          : 'video/mp4';
  const record = {
    id: uid('md'),
    title: item.Name || 'Sans titre',
    file: `jellyfin:${item.Id}`,
    source: 'jellyfin',
    jellyfinId: item.Id,
    size: 0,
    mime,
    videoCodec: videoStream?.Codec || null,
    audioCodec: audioStream?.Codec || null,
    codecProbed: true,
    duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 10_000_000) : 0,
    series: item.SeriesName || null,
    season: Number.isFinite(item.ParentIndexNumber) ? item.ParentIndexNumber : null,
    episode: Number.isFinite(item.IndexNumber) ? item.IndexNumber : null,
    seriesId: item.SeriesId || null,
    createdAt: new Date().toISOString()
  };
  db.media.push(record);
  saveDb();
  return record;
}

async function fetchJellyfinFile(auth, itemId, req) {
  const headers = jellyfinHeaders(auth.token);
  if (req.headers.range) headers.Range = req.headers.range;
  const urls = [
    `${auth.base}/Videos/${encodeURIComponent(itemId)}/stream?static=true`,
    `${auth.base}/Items/${encodeURIComponent(itemId)}/Download`
  ];
  let lastStatus = 0;
  for (const url of urls) {
    let upstream;
    try {
      upstream = await fetch(url, { headers, signal: AbortSignal.timeout(120_000), redirect: 'follow' });
    } catch (err) {
      throw new MediaError(502, `Jellyfin injoignable : ${err.message}`);
    }
    lastStatus = upstream.status;
    if (upstream.ok || upstream.status === 206) return upstream;
    await upstream.body?.cancel().catch(() => {});
  }
  throw new MediaError(lastStatus === 404 ? 404 : 502, `Jellyfin refuse le fichier (${lastStatus}). Vérifiez les droits du compte sur la bibliothèque.`);
}

export async function streamJellyfin(itemId, req, res) {
  let auth = await jellyfinAuth();
  let upstream;
  try {
    upstream = await fetchJellyfinFile(auth, itemId, req);
  } catch (err) {
    if (err.status !== 401 || auth.mode !== 'user') throw err;
    resetJellyfinSession();
    auth = await jellyfinAuth();
    upstream = await fetchJellyfinFile(auth, itemId, req);
  }
  if (!upstream.ok && upstream.status !== 206) {
    throw new MediaError(upstream.status === 404 ? 404 : 502, `Jellyfin a répondu ${upstream.status}.`);
  }

  const responseHeaders = {
    'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache'
  };
  const length = upstream.headers.get('content-length');
  const range = upstream.headers.get('content-range');
  if (length) responseHeaders['Content-Length'] = length;
  if (range) responseHeaders['Content-Range'] = range;

  if (!upstream.body) throw new MediaError(502, 'Flux Jellyfin vide.');
  res.writeHead(upstream.status === 206 ? 206 : 200, responseHeaders);
  const upstreamStream = Readable.fromWeb(upstream.body);
  upstreamStream.on('error', (err) => {
    console.error(`[stream] ${itemId} interrompu :`, err.message);
    if (!res.writableEnded) res.destroy();
  });
  res.on('close', () => upstreamStream.destroy());
  upstreamStream.pipe(res);
}

export async function saveRemoteImage(url, base, key = '') {
  if (!url) return null;
  let token = key;
  if (!token) token = (await jellyfinAuth()).token;
  let res;
  try {
    res = await fetch(url, {
      headers: jellyfinHeaders(token, { Accept: 'image/*' }),
      signal: AbortSignal.timeout(20_000)
    });
  } catch (err) {
    throw new MediaError(502, `Image Jellyfin injoignable : ${err.message}`);
  }
  if (!res.ok) throw new MediaError(502, `Image Jellyfin : ${res.status}.`);
  const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const ext = IMAGE_MIME[contentType];
  if (!ext) throw new MediaError(415, 'Format d’image Jellyfin non pris en charge.');
  const bytes = Buffer.from(await res.arrayBuffer());
  return { bytes, ext, contentType, base };
}
