import fs from 'node:fs';
import path from 'node:path';
import { loadDb, saveDb, uid, publicSettings, ART_DIR, MEDIA_DIR, WEATHER_TRACKS, normalizeLogoPosition, normalizeLogoGeometry, logoGeometryForPosition, normalizeVideoQuality, normalizeWeatherLogoPosition } from './store.js';
import { channelNow, channelEpg, normalizeDays, durationOf } from './schedule.js';
import {
  storeUpload,
  probeDuration,
  probeMediaFile,
  needsPlaybackRemux,
  mediaPath,
  streamFile,
  MediaError,
  jellyfinConfig,
  jellyfinConfigured,
  saveRemoteImage
} from './media.js';
import { streamPlayable } from './playback.js';
import { jellyfinStatus, jellyfinItems, jellyfinSeries, jellyfinEpisodes, importJellyfinItem, streamJellyfin } from './jellyfin.js';
import { encoderStatus, streamTranscode } from './encoder.js';
import { channelArtSvg } from './art.js';
import { readMultipart } from './multipart.js';
import { ensureHlsSession, hlsSessionKey, hlsPlaylistPath, hlsSegmentPath } from './live.js';
import { ensureWeatherStar, weatherStarEnabled, weatherStarPlaylistPath, weatherStarSegmentPath } from './weatherstar.js';
import { normalizeAdInterval, normalizeAdMediaIds, adBreaksFor } from './ads.js';

const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_BYTES || 4 * 1024 * 1024 * 1024);
const MAX_IMAGE = 25 * 1024 * 1024;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const geocodeCache = new Map();

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readJson(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new MediaError(413, 'Requête trop volumineuse.');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new MediaError(400, 'JSON invalide.');
  }
}

function asString(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

function asSeconds(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.min(86_400, Math.max(5, n)));
}

function asStart(value) {
  return TIME_RE.test(String(value || '')) ? String(value) : null;
}

function findChannel(db, id) {
  const channel = db.channels.find((c) => c.id === id);
  if (!channel) throw new MediaError(404, 'Chaîne introuvable.');
  return channel;
}

function findProgram(db, id) {
  for (const channel of db.channels) {
    const index = (channel.programs || []).findIndex((p) => p.id === id);
    if (index >= 0) return { channel, program: channel.programs[index], index };
  }
  throw new MediaError(404, 'Programme introuvable.');
}

function findMedia(db, id) {
  return db.media.find((m) => m.id === id) || null;
}

function mediaUrl(media) {
  if (!media) return null;
  return media.source === 'jellyfin'
    ? `/api/jellyfin/stream/${encodeURIComponent(media.jellyfinId)}`
    : `/stream/${media.id}`;
}

function m3uLabel(value, fallback = 'Sans titre') {
  const text = String(value ?? '')
    .replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return text || String(fallback || 'Sans titre').replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ').trim();
}

function serializeProgram(program) {
  return {
    id: program.id,
    title: program.title,
    start: program.start || '00:00',
    days: normalizeDays(program.days),
    duration: durationOf(program),
    kind: program.kind || 'video',
    mediaId: program.mediaId || null,
    poster: program.poster ? `/art/${program.poster}` : null,
    createdAt: program.createdAt || null
  };
}

function effectiveChannel(channel) {
  if (channel.type === 'weather' || channel.mode !== 'sequence') return channel;
  const db = loadDb();
  const programs = (channel.programs || []).map((program) => {
    if (!program.mediaId || program.kind === 'mire') return program;
    const media = findMedia(db, program.mediaId);
    const duration = Number(media?.duration) || 0;
    return duration > 0 ? { ...program, duration } : program;
  });
  return { ...channel, programs };
}

function adBreakView(breakItem) {
  const media = breakItem.media;
  return {
    at: breakItem.at,
    mediaId: media.id,
    title: media.title,
    duration: Number(media.duration) || 0,
    streamUrl: needsPlaybackRemux(media)
      ? `/api/play/${encodeURIComponent(media.id)}?offset=0`
      : mediaUrl(media)
  };
}

function channelAdBreaks(channel, playing) {
  if (channel.adEnabled !== true) return [];
  if (channel.type === 'weather' || !playing?.mediaId || playing.isFiller) return [];
  const mediaById = new Map(loadDb().media.map((media) => [media.id, media]));
  const media = mediaById.get(playing.mediaId);
  const mediaDuration = Number(media?.duration) || 0;
  const duration = mediaDuration > 0
    ? Math.min(Number(playing.duration) || mediaDuration, mediaDuration)
    : playing.duration;
  return adBreaksFor(channel, mediaById, duration)
    .map((item) => adBreakView(item));
}

function serializeChannel(channel, now) {
  const scheduled = effectiveChannel(channel);
  const { playing, next } = channelNow(scheduled, now);
  const tp = playing.mediaId ? findMedia(loadDb(), playing.mediaId) : null;
  const tn = next?.mediaId ? findMedia(loadDb(), next.mediaId) : null;
  if (tp) playing.mediaName = tp.title;
  if (tn) next.mediaName = tn.title;
  const logo = normalizeLogoGeometry(channel);
  return {
    id: channel.id,
    number: channel.number,
    name: channel.name,
    category: channel.category || 'Divers',
    type: channel.type || 'tv',
    mode: channel.mode === 'sequence' ? 'sequence' : 'grid',
    anchor: channel.anchor || null,
    artUrl: channel.art ? `/art/${channel.art}` : '/assets/placeholder.svg',
    logoUrl: channel.logo ? `/art/${channel.logo}` : null,
    logoPosition: normalizeLogoPosition(channel.logoPosition),
    logoX: logo.logoX,
    logoY: logo.logoY,
    logoWidth: logo.logoWidth,
    videoQuality: normalizeVideoQuality(channel.videoQuality),
    crtFilter: channel.crtFilter === true,
    adEnabled: channel.adEnabled === true,
    adInterval: normalizeAdInterval(channel.adInterval),
    adMediaIds: normalizeAdMediaIds(channel.adMediaIds)
      .filter((id) => Boolean(findMedia(loadDb(), id))),
    adBreaks: channelAdBreaks(channel, playing),
    weatherQuery: channel.weatherQuery || '',
    weatherMusic: channel.weatherMusic !== false,
    weatherCenterLogo: channel.weatherCenterLogo !== false,
    weatherLogoPosition: normalizeWeatherLogoPosition(channel.weatherLogoPosition)
      || (channel.weatherCenterLogo === false ? 'left' : 'center'),
    weatherAspect: channel.weatherAspect === '16:9' ? '16:9' : '4:3',
    programAspect: channel.programAspect === '4:3' ? '4:3' : 'auto',
    weatherMusicTrack: WEATHER_TRACKS.includes(channel.weatherMusicTrack) ? channel.weatherMusicTrack : 'weatherstar',
    liveUrl: channel.type === 'weather' && weatherStarEnabled() ? '/api/weatherstar/live.m3u8' : null,
    programCount: (scheduled.programs || []).length,
    playing,
    next,
    programs: (scheduled.programs || []).map(serializeProgram)
  };
}

function removeArt(file) {
  if (!file) return;
  fs.promises.unlink(path.join(ART_DIR, path.basename(String(file)))).catch(() => {});
}

async function uploadImage(req, prefix, maxBytes = MAX_IMAGE) {
  const { file } = await readMultipart(req, { maxBytes });
  if (!file) throw new MediaError(400, 'Aucune image reçue.');
  const stored = await storeUpload(
    { path: file.path, name: file.name, type: file.type },
    file.name,
    { dir: ART_DIR, image: true, prefix: 'tmp' }
  );
  const name = `${prefix}${stored.ext}`;
  await fs.promises.rename(path.join(ART_DIR, stored.stored), path.join(ART_DIR, name));
  return name;
}

function sendHlsFile(res, filePath, contentType, cacheControl) {
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    'Access-Control-Allow-Origin': '*',
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(filePath).pipe(res);
}

function mediaView(media) {
  return {
    id: media.id,
    title: media.title,
    duration: Number(media.duration) || 0,
    size: Number(media.size) || 0,
    mime: media.mime || 'video/mp4',
    source: media.source || 'upload',
    series: media.series || null,
    season: Number.isFinite(media.season) ? media.season : null,
    episode: Number.isFinite(media.episode) ? media.episode : null,
    createdAt: media.createdAt || null,
    audioCodec: media.audioCodec || null,
    videoCodec: media.videoCodec || null,
    needsRemux: needsPlaybackRemux(media),
    streamUrl: mediaUrl(media),
    playUrl: `/api/play/${encodeURIComponent(media.id)}`,
    hlsUrl: `/api/hls/${encodeURIComponent(media.id)}/index.m3u8`
  };
}

/* ------------------------------------------------------------------ */
/* Routeur                                                             */
/* ------------------------------------------------------------------ */

export async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const isApi = pathname.startsWith('/api/') || pathname.startsWith('/art/') || pathname.startsWith('/stream/');
  if (!isApi) return false;

  try {
    await route(req, res, url);
  } catch (err) {
    const status = err instanceof MediaError ? err.status : 500;
    if (status >= 500) console.error('[api]', err);
    if (!res.headersSent) {
      sendJson(res, status, { error: err.message || 'Erreur interne.' });
    } else {
      res.destroy();
    }
  }
  return true;
}

async function route(req, res, url) {
  const db = loadDb();
  const method = req.method || 'GET';
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      app: 'RetroTV',
      version: '1.5.0',
      channels: db.channels.length,
      media: db.media.length,
      now: new Date().toISOString()
    });
  }

  if (method === 'GET' && pathname === '/api/state') {
    const now = new Date();
    return sendJson(res, 200, {
      app: 'RetroTV',
      version: '1.5.0',
      now: now.toISOString(),
      settings: publicSettings(),
      channels: [...db.channels]
        .sort((a, b) => a.number - b.number)
        .map((channel) => serializeChannel(channel, now)),
      media: db.media.map(mediaView)
    });
  }

  if (pathname === '/api/settings') {
    if (method === 'GET') return sendJson(res, 200, publicSettings());
    if (method === 'PATCH') {
      const body = await readJson(req);
      const s = db.settings;
      if (body.siteName !== undefined) s.siteName = asString(body.siteName, 40) || 'R.Net';
      if (body.receiverName !== undefined) s.receiverName = asString(body.receiverName, 60) || 'R.Net TV';
      if (body.timezone !== undefined) s.timezone = asString(body.timezone, 64) || 'Europe/Paris';
      if (body.ws4kpUrl !== undefined) {
        const value = asString(body.ws4kpUrl, 500);
        if (value && !/^https?:\/\//i.test(value)) throw new MediaError(400, 'Adresse ws4kp invalide.');
        s.ws4kpUrl = value || 'https://mwood77.github.io/ws4kp-international/';
      }
      if (body.ws4kpQuery !== undefined) s.ws4kpQuery = asString(body.ws4kpQuery, 3000);
      if (body.ws4kpFrench !== undefined) s.ws4kpFrench = Boolean(body.ws4kpFrench);
      if (body.weatherMusic !== undefined) s.weatherMusic = Boolean(body.weatherMusic);
      if (body.weatherCenterLogo !== undefined) s.weatherCenterLogo = Boolean(body.weatherCenterLogo);
      if (body.ffmpegPath !== undefined) s.ffmpegPath = asString(body.ffmpegPath, 300) || 'ffmpeg';
      if (body.amdEncoder !== undefined) s.amdEncoder = body.amdEncoder === 'h264_vaapi' ? 'h264_vaapi' : 'h264_amf';
      if (body.amdDevice !== undefined) s.amdDevice = asString(body.amdDevice, 200) || '/dev/dri/renderD128';
      if (body.amdBitrate !== undefined) s.amdBitrate = Math.min(50_000, Math.max(500, Number(body.amdBitrate) || 6000));
      if (body.jellyfinUrl !== undefined) {
        const value = asString(body.jellyfinUrl, 500).replace(/\/+$/, '');
        if (value && !/^https?:\/\//i.test(value)) throw new MediaError(400, 'Adresse Jellyfin invalide.');
        s.jellyfinUrl = value;
      }
      if (body.jellyfinKey !== undefined) {
        const value = asString(body.jellyfinKey, 500);
        if (value) s.jellyfinKey = value;
        else if (body.jellyfinKey === null) s.jellyfinKey = '';
      }
      if (body.jellyfinUser !== undefined) s.jellyfinUser = asString(body.jellyfinUser, 80);
      if (body.jellyfinPass !== undefined) {
        const value = asString(body.jellyfinPass, 300);
        if (value) s.jellyfinPass = value;
        else if (body.jellyfinPass === null) s.jellyfinPass = '';
      }
      saveDb();
      return sendJson(res, 200, { ok: true, settings: publicSettings() });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  if (pathname === '/api/media') {
    if (method === 'GET') return sendJson(res, 200, { media: db.media.map(mediaView) });
    if (method === 'POST') {
      const { file, fields } = await readMultipart(req, { maxBytes: MAX_UPLOAD });
      if (!file) throw new MediaError(400, 'Aucun fichier reçu.');
      const stored = await storeUpload(
        { path: file.path, name: file.name, type: file.type },
        file.name,
        { dir: MEDIA_DIR, image: false }
      );
      const probe = await probeMediaFile(path.join(MEDIA_DIR, stored.stored));
      const duration = probe.duration || await probeDuration(path.join(MEDIA_DIR, stored.stored));
      const title = asString(fields.title || file.name.replace(/\.[^.]+$/, ''), 120) || 'Sans titre';
      const record = {
        id: uid('md'),
        title,
        file: stored.stored,
        source: 'upload',
        size: stored.size,
        mime: stored.mime,
        duration,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        codecProbed: true,
        createdAt: new Date().toISOString()
      };
      db.media.push(record);
      saveDb();
      return sendJson(res, 201, { media: mediaView(record) });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  const mediaMatch = /^\/api\/media\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (mediaMatch) {
    const media = findMedia(db, mediaMatch[1]);
    if (!media) throw new MediaError(404, 'Média introuvable.');
    if (method === 'DELETE') {
      for (const channel of db.channels) {
        for (const program of channel.programs || []) {
          if (program.mediaId === media.id) program.mediaId = null;
        }
        channel.adMediaIds = normalizeAdMediaIds(channel.adMediaIds).filter((id) => id !== media.id);
      }
      db.media = db.media.filter((m) => m.id !== media.id);
      if (media.source !== 'jellyfin' && media.file) {
        fs.promises.unlink(path.join(MEDIA_DIR, path.basename(media.file))).catch(() => {});
      }
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  if (pathname === '/api/channels' && method === 'POST') {
    const body = await readJson(req);
    const number = Number(body.number);
    if (!Number.isInteger(number) || number < 1 || number > 9999) {
      throw new MediaError(400, 'Numéro de chaîne invalide (1 à 9999).');
    }
    if (db.channels.some((c) => Number(c.number) === number)) {
      throw new MediaError(409, 'Ce numéro de chaîne est déjà pris.');
    }
    const name = asString(body.name, 60);
    if (!name) throw new MediaError(400, 'Le nom de la chaîne est obligatoire.');
    const type = body.type === 'weather' ? 'weather' : 'tv';
    const weatherLogoPosition = normalizeWeatherLogoPosition(body.weatherLogoPosition)
      || (body.weatherCenterLogo === false ? 'left' : 'center');
    const logoPosition = normalizeLogoPosition(body.logoPosition);
    const logo = normalizeLogoGeometry({
      logoPosition,
      logoX: body.logoX,
      logoY: body.logoY,
      logoWidth: body.logoWidth
    });
    const channel = {
      id: uid('ch'),
      number,
      name,
      category: asString(body.category, 40) || 'Divers',
      color: asString(body.color, 16) || '#223344',
      type,
      mode: body.mode === 'sequence' ? 'sequence' : 'grid',
      anchor: new Date().toISOString(),
      art: null,
      logo: null,
      logoPosition,
      ...logo,
      videoQuality: normalizeVideoQuality(body.videoQuality),
      crtFilter: Boolean(body.crtFilter),
      adEnabled: body.adEnabled === true,
      adInterval: normalizeAdInterval(body.adInterval),
      adMediaIds: normalizeAdMediaIds(body.adMediaIds)
        .filter((id) => Boolean(findMedia(db, id))),
      weatherQuery: asString(body.weatherQuery, 3000),
      weatherMusic: body.weatherMusic !== false,
      weatherCenterLogo: weatherLogoPosition === 'center',
      weatherLogoPosition,
      weatherAspect: body.weatherAspect === '16:9' ? '16:9' : '4:3',
      programAspect: body.programAspect === '4:3' ? '4:3' : 'auto',
      weatherMusicTrack: WEATHER_TRACKS.includes(body.weatherMusicTrack) ? body.weatherMusicTrack : 'weatherstar',
      programs: [],
      createdAt: new Date().toISOString()
    };
    db.channels.push(channel);
    saveDb();
    return sendJson(res, 201, { channel: serializeChannel(channel, new Date()) });
  }

  const playlistMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/playlist\.m3u$/.exec(pathname);
  if (playlistMatch && method === 'GET') {
    const channel = findChannel(db, playlistMatch[1]);
    const origin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${process.env.PORT || 8099}`}`;
    const requested = String(url.searchParams.get('encode') || 'vlc').toLowerCase();
    const mode = requested === 'amd' ? 'amd' : requested === 'direct' ? 'direct' : 'vlc';
    const lines = ['#EXTM3U', `#PLAYLIST:${m3uLabel(channel.name, 'RetroTV')}`];
    const mediaById = new Map(db.media.map((media) => [media.id, media]));

    const pushItem = (media, label, start, duration) => {
      if (!media) return;
      const safeStart = Math.max(0, Number(start) || 0);
      const safeDuration = Math.max(1, Number(duration) || 0);
      lines.push(`#EXTINF:${Math.round(safeDuration)},${m3uLabel(label, media.title)}`);
      lines.push('#EXTVLCOPT:network-caching=1500');
      if (mode === 'direct') {
        lines.push(`#EXTVLCOPT:start-time=${safeStart.toFixed(3)}`);
        lines.push(`#EXTVLCOPT:stop-time=${(safeStart + safeDuration).toFixed(3)}`);
        lines.push(`${origin}${mediaUrl(media)}`);
      } else {
        const encoder = mode === 'amd' ? 'amd' : 'software';
        const query = new URLSearchParams({
          encoder,
          start: String(Math.floor(safeStart)),
          duration: String(Math.ceil(safeDuration))
        });
        lines.push(`${origin}/api/transcode/${encodeURIComponent(media.id)}?${query.toString()}`);
      }
    };

    for (const program of channel.programs || []) {
      const media = program.mediaId ? mediaById.get(program.mediaId) : null;
      if (!media) continue;
      const contentDuration = Math.max(1, Number(media.duration) || Number(program.duration) || 1);
      const breaks = adBreaksFor(channel, mediaById, contentDuration);
      const title = program.title || media.title;
      if (!breaks.length) {
        pushItem(media, title, 0, contentDuration);
        continue;
      }

      let cursor = 0;
      let part = 1;
      for (const item of breaks) {
        if (item.at <= cursor + 1 || item.at >= contentDuration - 2) continue;
        pushItem(media, `${title} · partie ${part}`, cursor, item.at - cursor);
        part += 1;
        const adDuration = Math.max(1, Number(item.media.duration) || 30);
        pushItem(item.media, `[PUB] ${item.media.title}`, 0, adDuration);
        cursor = item.at;
      }
      if (cursor < contentDuration) {
        pushItem(media, part > 1 ? `${title} · partie ${part}` : title, cursor, contentDuration - cursor);
      }
    }

    if (lines.length <= 2) throw new MediaError(404, 'Aucun média dans cette chaîne.');
    const body = `${lines.join('\n')}\n`;
    res.writeHead(200, {
      'Content-Type': 'audio/x-mpegurl; charset=utf-8',
      'Content-Disposition': `attachment; filename="${channel.name.replace(/[^A-Za-z0-9._-]/g, '_')}.m3u"`,
      'Cache-Control': 'no-store',
      'X-RetroTV-Playlist': mode,
      'Content-Length': Buffer.byteLength(body)
    });
    return res.end(body);
  }

  const channelMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (channelMatch) {
    const channel = findChannel(db, channelMatch[1]);
    if (method === 'GET') return sendJson(res, 200, { channel: serializeChannel(channel, new Date()) });
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.number !== undefined) {
        const number = Number(body.number);
        if (!Number.isInteger(number) || number < 1 || number > 9999) throw new MediaError(400, 'Numéro invalide.');
        if (db.channels.some((c) => c.id !== channel.id && Number(c.number) === number)) {
          throw new MediaError(409, 'Ce numéro de chaîne est déjà pris.');
        }
        channel.number = number;
      }
      if (body.name !== undefined) {
        const name = asString(body.name, 60);
        if (!name) throw new MediaError(400, 'Le nom est obligatoire.');
        channel.name = name;
      }
      if (body.category !== undefined) channel.category = asString(body.category, 40) || 'Divers';
      if (body.color !== undefined) channel.color = asString(body.color, 16) || '#223344';
      if (body.type !== undefined) channel.type = body.type === 'weather' ? 'weather' : 'tv';
      if (body.art === null) {
        removeArt(channel.art);
        channel.art = null;
      }
      if (body.weatherQuery !== undefined) channel.weatherQuery = asString(body.weatherQuery, 3000);
      if (body.weatherMusic !== undefined) channel.weatherMusic = Boolean(body.weatherMusic);
      if (body.weatherCenterLogo !== undefined) channel.weatherCenterLogo = Boolean(body.weatherCenterLogo);
      if (body.weatherAspect !== undefined) channel.weatherAspect = body.weatherAspect === '16:9' ? '16:9' : '4:3';
      if (body.programAspect !== undefined) channel.programAspect = body.programAspect === '4:3' ? '4:3' : 'auto';
      if (body.weatherMusicTrack !== undefined) channel.weatherMusicTrack = WEATHER_TRACKS.includes(body.weatherMusicTrack) ? body.weatherMusicTrack : 'weatherstar';
      if (body.logo === null) {
        removeArt(channel.logo);
        channel.logo = null;
      }
      if (body.logoPosition !== undefined) {
        channel.logoPosition = normalizeLogoPosition(body.logoPosition);
        if (body.logoX === undefined && body.logoY === undefined && body.logoWidth === undefined) {
          const preset = logoGeometryForPosition(channel.logoPosition);
          channel.logoX = preset.x;
          channel.logoY = preset.y;
          channel.logoWidth = preset.width;
        }
      }
      if (body.logoX !== undefined || body.logoY !== undefined || body.logoWidth !== undefined) {
        Object.assign(channel, normalizeLogoGeometry({
          logoPosition: channel.logoPosition,
          logoX: body.logoX !== undefined ? body.logoX : channel.logoX,
          logoY: body.logoY !== undefined ? body.logoY : channel.logoY,
          logoWidth: body.logoWidth !== undefined ? body.logoWidth : channel.logoWidth
        }));
      }
      if (body.videoQuality !== undefined) {
        channel.videoQuality = normalizeVideoQuality(body.videoQuality);
      }
      if (body.crtFilter !== undefined) {
        channel.crtFilter = Boolean(body.crtFilter);
      }
      if (body.adEnabled !== undefined) channel.adEnabled = Boolean(body.adEnabled);
      if (body.adInterval !== undefined) channel.adInterval = normalizeAdInterval(body.adInterval);
      if (body.adMediaIds !== undefined) {
        channel.adMediaIds = normalizeAdMediaIds(body.adMediaIds)
          .filter((id) => Boolean(findMedia(db, id)));
      }
      if (body.weatherLogoPosition !== undefined) {
        const weatherLogoPosition = normalizeWeatherLogoPosition(body.weatherLogoPosition) || 'center';
        channel.weatherLogoPosition = weatherLogoPosition;
        channel.weatherCenterLogo = weatherLogoPosition === 'center';
      }
      if (body.mode !== undefined) {
        channel.mode = body.mode === 'sequence' ? 'sequence' : 'grid';
        if (channel.mode === 'sequence' && !channel.anchor) channel.anchor = new Date().toISOString();
      }
      if (body.anchor !== undefined) {
        const anchor = new Date(body.anchor);
        if (!Number.isNaN(anchor.getTime())) channel.anchor = anchor.toISOString();
      }
      saveDb();
      return sendJson(res, 200, { channel: serializeChannel(channel, new Date()) });
    }
    if (method === 'DELETE') {
      removeArt(channel.art);
      removeArt(channel.logo);
      for (const program of channel.programs || []) removeArt(program.poster);
      db.channels = db.channels.filter((c) => c.id !== channel.id);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  const artMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/art$/.exec(pathname);
  if (artMatch && method === 'POST') {
    const channel = findChannel(db, artMatch[1]);
    const name = await uploadImage(req, `ch-${channel.id}-${Date.now()}`);
    removeArt(channel.art);
    channel.art = name;
    saveDb();
    return sendJson(res, 200, { ok: true, artUrl: `/art/${name}` });
  }

  const logoMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/logo$/.exec(pathname);
  if (logoMatch) {
    const channel = findChannel(db, logoMatch[1]);
    if (method === 'POST') {
      const name = await uploadImage(req, `ch-${channel.id}-logo-${Date.now()}`);
      removeArt(channel.logo);
      channel.logo = name;
      saveDb();
      return sendJson(res, 200, { ok: true, logoUrl: `/art/${name}` });
    }
    if (method === 'DELETE') {
      removeArt(channel.logo);
      channel.logo = null;
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  const episodesMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/episodes$/.exec(pathname);
  if (episodesMatch && method === 'POST') {
    const channel = findChannel(db, episodesMatch[1]);
    if (channel.type === 'weather') throw new MediaError(400, 'La chaîne météo n’accepte pas d’épisodes.');
    const body = await readJson(req);
    if (!Array.isArray(body.episodeIds)) throw new MediaError(400, 'Liste d’épisodes manquante.');
    const episodeIds = [...new Set(body.episodeIds.map((id) => asString(id, 80)).filter(Boolean))].slice(0, 100);
    if (!episodeIds.length) throw new MediaError(400, 'Sélectionnez au moins un épisode.');

    channel.programs = channel.programs || [];
    let added = 0;
    let skipped = 0;
    for (const episodeId of episodeIds) {
      const media = await importJellyfinItem(episodeId);
      if (channel.programs.some((program) => program.mediaId === media.id)) {
        skipped += 1;
        continue;
      }
      const seasonCode = Number.isFinite(media.season) ? `S${String(media.season).padStart(2, '0')}` : '';
      const episodeCode = Number.isFinite(media.episode) ? `E${String(media.episode).padStart(2, '0')}` : '';
      const title = [media.series, `${seasonCode}${episodeCode}`, media.title]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 120);
      channel.programs.push({
        id: uid('pg'),
        title: title || media.title,
        mediaId: media.id,
        poster: null,
        kind: 'video',
        start: '00:00',
        days: normalizeDays([0, 1, 2, 3, 4, 5, 6]),
        duration: Number(media.duration) > 0 ? Number(media.duration) : 3600,
        createdAt: new Date().toISOString()
      });
      added += 1;
    }
    channel.mode = 'sequence';
    if (!channel.anchor) channel.anchor = new Date().toISOString();
    saveDb();
    return sendJson(res, 200, {
      ok: true,
      added,
      skipped,
      channel: serializeChannel(channel, new Date())
    });
  }

  const programMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/programs$/.exec(pathname);
  if (programMatch && method === 'POST') {
    const channel = findChannel(db, programMatch[1]);
    if (channel.type === 'weather') throw new MediaError(400, 'La chaîne météo n’accepte pas de programmes.');
    const body = await readJson(req);
    const title = asString(body.title, 120);
    if (!title) throw new MediaError(400, 'Le titre est obligatoire.');
    const kind = body.kind === 'mire' ? 'mire' : 'video';
    const media = body.mediaId ? findMedia(db, body.mediaId) : null;
    if (kind === 'video' && body.mediaId && !media) throw new MediaError(404, 'Média introuvable.');
    const start = channel.mode === 'sequence' ? '00:00' : asStart(body.start);
    if (channel.mode !== 'sequence' && !start) throw new MediaError(400, 'Heure invalide (HH:MM).');
    const fallback = media?.duration > 0 ? media.duration : 3600;
    const duration = asSeconds(body.duration, fallback);
    const program = {
      id: uid('pg'),
      title,
      mediaId: kind === 'video' ? (media?.id || null) : null,
      poster: null,
      kind,
      start,
      days: normalizeDays(body.days),
      duration,
      createdAt: new Date().toISOString()
    };
    channel.programs.push(program);
    if (channel.mode === 'sequence' && !channel.anchor) channel.anchor = new Date().toISOString();
    saveDb();
    return sendJson(res, 201, { program: serializeProgram(program) });
  }

  const programById = /^\/api\/programs\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (programById) {
    const found = findProgram(db, programById[1]);
    if (method === 'PATCH') {
      const body = await readJson(req);
      if (body.title !== undefined) {
        const title = asString(body.title, 120);
        if (!title) throw new MediaError(400, 'Le titre est obligatoire.');
        found.program.title = title;
      }
      if (body.start !== undefined && found.channel.mode !== 'sequence') {
        const start = asStart(body.start);
        if (!start) throw new MediaError(400, 'Heure invalide (HH:MM).');
        found.program.start = start;
      }
      if (body.days !== undefined) found.program.days = normalizeDays(body.days);
      if (body.duration !== undefined) found.program.duration = asSeconds(body.duration, found.program.duration);
      if (body.kind !== undefined) found.program.kind = body.kind === 'mire' ? 'mire' : 'video';
      if (body.mediaId !== undefined) {
        const media = body.mediaId ? findMedia(db, body.mediaId) : null;
        if (body.mediaId && !media) throw new MediaError(404, 'Média introuvable.');
        found.program.mediaId = media?.id || null;
        if (media?.duration > 0 && body.duration === undefined) found.program.duration = media.duration;
      }
      saveDb();
      return sendJson(res, 200, { program: serializeProgram(found.program) });
    }
    if (method === 'DELETE') {
      removeArt(found.program.poster);
      found.channel.programs.splice(found.index, 1);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  const posterMatch = /^\/api\/programs\/([A-Za-z0-9_-]+)\/poster$/.exec(pathname);
  if (posterMatch) {
    const found = findProgram(db, posterMatch[1]);
    if (method === 'POST') {
      const name = await uploadImage(req, `pg-${found.program.id}-${Date.now()}`);
      removeArt(found.program.poster);
      found.program.poster = name;
      saveDb();
      return sendJson(res, 200, { ok: true, poster: `/art/${name}` });
    }
    if (method === 'DELETE') {
      removeArt(found.program.poster);
      found.program.poster = null;
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    throw new MediaError(405, 'Méthode non autorisée.');
  }

  const moveMatch = /^\/api\/channels\/([A-Za-z0-9_-]+)\/programs\/([A-Za-z0-9_-]+)\/move$/.exec(pathname);
  if (moveMatch && method === 'POST') {
    const channel = findChannel(db, moveMatch[1]);
    const body = await readJson(req);
    const direction = body.direction === 'up' ? 'up' : 'down';
    const index = channel.programs.findIndex((p) => p.id === moveMatch[2]);
    if (index < 0) throw new MediaError(404, 'Programme introuvable.');
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= channel.programs.length) {
      return sendJson(res, 200, { ok: true, moved: false });
    }
    if (channel.mode === 'sequence') {
      [channel.programs[index], channel.programs[target]] = [channel.programs[target], channel.programs[index]];
    } else {
      const a = channel.programs[index];
      const b = channel.programs[target];
      [a.start, b.start] = [b.start, a.start];
      [channel.programs[index], channel.programs[target]] = [channel.programs[target], channel.programs[index]];
    }
    saveDb();
    return sendJson(res, 200, { ok: true, moved: true });
  }

  if (pathname === '/api/epg' && method === 'GET') {
    const hours = Math.min(48, Math.max(1, Number(url.searchParams.get('hours')) || 12));
    const from = new Date();
    const channels = [...db.channels]
      .sort((a, b) => a.number - b.number)
      .map((channel) => ({
        id: channel.id,
        number: channel.number,
        name: channel.name,
        type: channel.type,
        epg: channelEpg(effectiveChannel(channel), from, hours)
      }));
    return sendJson(res, 200, { from: from.toISOString(), hours, channels });
  }

  const artFile = /^\/art\/([A-Za-z0-9._-]+)$/.exec(pathname);
  if (artFile && method === 'GET') {
    const full = path.join(ART_DIR, path.basename(artFile[1]));
    if (!fs.existsSync(full)) throw new MediaError(404, 'Image introuvable.');
    const ext = path.extname(full).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    return streamFile(full, req, res, mime);
  }

  const artChannel = /^\/api\/art\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (artChannel && method === 'GET') {
    const channel = findChannel(db, artChannel[1]);
    const svg = channelArtSvg(channel);
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.end(svg);
  }

  const playMatch = /^\/api\/play\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (playMatch && (method === 'GET' || method === 'HEAD')) {
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' });
      return res.end();
    }
    return streamPlayable(playMatch[1], req, res, {
      offset: Math.max(0, Math.min(86_400, Number(url.searchParams.get('offset')) || 0)),
      quality: normalizeVideoQuality(url.searchParams.get('quality')),
      video: url.searchParams.get('video') === 'transcode' ? 'transcode' : 'auto'
    });
  }

  const streamMatch = /^\/stream\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (streamMatch && (method === 'GET' || method === 'HEAD')) {
    const media = findMedia(db, streamMatch[1]);
    if (!media) throw new MediaError(404, 'Média introuvable.');
    if (media.source === 'jellyfin') {
      if (method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': media.mime || 'video/mp4', 'Accept-Ranges': 'bytes' });
        return res.end();
      }
      return streamJellyfin(media.jellyfinId, req, res);
    }
    const filePath = mediaPath(media.file);
    if (!filePath) throw new MediaError(404, 'Fichier absent du disque.');
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': media.mime || 'video/mp4', 'Accept-Ranges': 'bytes' });
      return res.end();
    }
    return streamFile(filePath, req, res, media.mime || 'video/mp4');
  }

  if (pathname === '/api/ws4kp/status' && method === 'GET') {
    const target = db.settings.ws4kpUrl || 'https://mwood77.github.io/ws4kp-international/';
    try {
      const upstream = await fetch(target, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'RetroTV/1.0' }
      });
      return sendJson(res, 200, { ok: upstream.ok, status: upstream.status, url: target });
    } catch (err) {
      return sendJson(res, 200, { ok: false, status: 0, url: target, error: err.message });
    }
  }

  if (pathname === '/api/ws4kp/geocode' && method === 'GET') {
    const q = asString(url.searchParams.get('q'), 80);
    if (q.length < 2) throw new MediaError(400, 'Entrez au moins deux lettres.');
    const cacheKey = q.toLowerCase();
    const cached = geocodeCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 300_000) {
      return sendJson(res, 200, { results: cached.results });
    }
    const endpoint = new URL('https://geocoding-api.open-meteo.com/v1/search');
    endpoint.searchParams.set('name', q);
    endpoint.searchParams.set('count', '6');
    endpoint.searchParams.set('language', 'fr');
    endpoint.searchParams.set('format', 'json');
    let data;
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
    } catch (err) {
      throw new MediaError(502, `Recherche de ville indisponible : ${err.message}`);
    }
    const results = (data.results || []).slice(0, 6).map((item) => ({
      id: item.id,
      name: item.name,
      region: item.admin1 || '',
      country: item.country_code || '',
      countryName: item.country || '',
      latitude: item.latitude,
      longitude: item.longitude
    }));
    geocodeCache.set(cacheKey, { at: Date.now(), results });
    return sendJson(res, 200, { results });
  }

  if (pathname === '/api/jellyfin/status' && method === 'GET') {
    return sendJson(res, 200, await jellyfinStatus());
  }

  if (pathname === '/api/jellyfin/test' && method === 'POST') {
    const body = await readJson(req);
    const base = asString(body.jellyfinUrl, 500);
    if (base && !/^https?:\/\//i.test(base)) throw new MediaError(400, 'Adresse Jellyfin invalide.');
    return sendJson(res, 200, await jellyfinStatus({
      base,
      key: asString(body.jellyfinKey, 500),
      user: asString(body.jellyfinUser, 80),
      pass: typeof body.jellyfinPass === 'string' ? body.jellyfinPass.slice(0, 300) : ''
    }));
  }

  if (pathname === '/api/encoder/status' && method === 'GET') {
    return sendJson(res, 200, await encoderStatus({ test: url.searchParams.get('test') === '1' }));
  }

  const hlsPlaylist = /^\/api\/hls\/([A-Za-z0-9_-]+)\/index\.m3u8$/.exec(pathname);
  if (hlsPlaylist && (method === 'GET' || method === 'HEAD')) {
    const media = findMedia(db, hlsPlaylist[1]);
    if (!media) throw new MediaError(404, 'Média introuvable.');
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const offset = Math.max(0, Math.min(86_400, Number(url.searchParams.get('offset')) || 0));
    const quality = normalizeVideoQuality(url.searchParams.get('quality'));
    const crt = ['1', 'true', 'yes'].includes(String(url.searchParams.get('crt') || '').toLowerCase());
    await ensureHlsSession(media, offset, { quality, crt });
    const playlist = hlsPlaylistPath(hlsSessionKey(media.id, quality, crt));
    if (!playlist) throw new MediaError(503, 'Flux HLS indisponible.');
    return sendHlsFile(res, playlist, 'application/vnd.apple.mpegurl', 'no-store');
  }

  const hlsSegment = /^\/api\/hls\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/(seg\d+\.ts)$/.exec(pathname);
  if (hlsSegment && method === 'GET') {
    const segment = hlsSegmentPath(hlsSegment[2], hlsSegment[3]);
    if (!segment) throw new MediaError(404, 'Segment HLS introuvable.');
    return sendHlsFile(res, segment, 'video/mp2t', 'public, max-age=5');
  }

  if (pathname === '/api/weatherstar/live.m3u8' && method === 'GET') {
    await ensureWeatherStar();
    return sendHlsFile(res, weatherStarPlaylistPath(), 'application/vnd.apple.mpegurl', 'no-store');
  }

  const weatherSegment = /^\/api\/weatherstar\/live\/(seg\d+\.ts)$/.exec(pathname);
  if (weatherSegment && method === 'GET') {
    const segment = weatherStarSegmentPath(weatherSegment[1]);
    if (!segment) throw new MediaError(404, 'Segment WeatherStar introuvable.');
    return sendHlsFile(res, segment, 'video/mp2t', 'public, max-age=5');
  }

  const transcodeMatch = /^\/api\/transcode\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (transcodeMatch && (method === 'GET' || method === 'HEAD')) {
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const options = {
      encoder: url.searchParams.get('encoder') === 'amd' ? 'amd' : 'software',
      start: Math.max(0, Math.min(86_400, Number(url.searchParams.get('start')) || 0)),
      duration: Math.max(0, Math.min(86_400, Number(url.searchParams.get('duration')) || 0))
    };
    return streamTranscode(transcodeMatch[1], req, res, options);
  }

  if (pathname === '/api/jellyfin/items' && method === 'GET') {
    return sendJson(res, 200, { items: await jellyfinItems() });
  }

  if (pathname === '/api/jellyfin/series' && method === 'GET') {
    return sendJson(res, 200, { series: await jellyfinSeries() });
  }

  const jellyfinSeriesEpisodes = /^\/api\/jellyfin\/series\/([A-Za-z0-9_-]+)\/episodes$/.exec(pathname);
  if (jellyfinSeriesEpisodes && method === 'GET') {
    return sendJson(res, 200, { episodes: await jellyfinEpisodes(jellyfinSeriesEpisodes[1]) });
  }

  if (pathname === '/api/jellyfin/import' && method === 'POST') {
    const body = await readJson(req);
    const itemId = asString(body.itemId, 80);
    if (!itemId) throw new MediaError(400, 'Identifiant Jellyfin manquant.');
    const media = await importJellyfinItem(itemId);
    return sendJson(res, 200, { media: mediaView(media) });
  }

  const jfImage = /^\/api\/jellyfin\/image\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (jfImage && method === 'GET') {
    const { base, key } = jellyfinConfig();
    if (!jellyfinConfigured()) throw new MediaError(400, 'Jellyfin n’est pas configuré.');
    const image = await saveRemoteImage(
      `${base}/Items/${encodeURIComponent(jfImage[1])}/Images/Primary?maxWidth=640&quality=88`,
      base,
      key
    );
    res.writeHead(200, {
      'Content-Type': image.contentType,
      'Cache-Control': 'public, max-age=3600',
      'Content-Length': image.bytes.length
    });
    return res.end(image.bytes);
  }

  const jfStream = /^\/api\/jellyfin\/stream\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (jfStream && (method === 'GET' || method === 'HEAD')) {
    if (method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' });
      return res.end();
    }
    return streamJellyfin(jfStream[1], req, res);
  }

  throw new MediaError(404, 'Route inconnue.');
}
