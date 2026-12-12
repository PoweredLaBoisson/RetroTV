import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { seedChannels } from './seed.js';
import { normalizeAdInterval, normalizeAdMediaIds } from './ads.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const ART_DIR = path.join(DATA_DIR, 'art');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const DEFAULT_SETTINGS = {
  siteName: 'R.Net',
  receiverName: 'R.Net TV',
  timezone: 'Europe/Paris',
  ws4kpUrl: 'https://mwood77.github.io/ws4kp-international/',
  ws4kpQuery: 'latLonQuery=Paris%2C+France&latLon=%7B%22lat%22%3A48.8566%2C%22lon%22%3A2.3522%7D&settings-kiosk-checkbox=true&settings-wide-checkbox=false&settings-temperatureUnits-select=1&settings-hoursFormat-select=2&settings-hideWebamp-checkbox=true',
  ws4kpFrench: true,
  weatherMusic: true,
  weatherCenterLogo: true,
  jellyfinUrl: '',
  jellyfinKey: '',
  jellyfinUser: '',
  jellyfinPass: '',
  ffmpegPath: 'ffmpeg',
  amdEncoder: 'h264_amf',
  amdDevice: '/dev/dri/renderD128',
  amdBitrate: 6000
};

// Anciennes chaînes de démonstration à retirer une seule fois.
export const WEATHER_TRACKS = ['weatherstar', 'piano', 'jazz', 'cristal'];
export const VIDEO_QUALITIES = ['480p', '720p', '1080p'];
export const LOGO_POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];
export const WEATHER_LOGO_POSITIONS = ['left', 'center', 'right'];

const LOGO_GEOMETRY = {
  'top-left': { x: 0.03, y: 0.04, width: 0.12 },
  'top-center': { x: 0.44, y: 0.04, width: 0.12 },
  'top-right': { x: 0.85, y: 0.04, width: 0.12 },
  'middle-left': { x: 0.03, y: 0.44, width: 0.12 },
  center: { x: 0.44, y: 0.44, width: 0.12 },
  'middle-right': { x: 0.85, y: 0.44, width: 0.12 },
  'bottom-left': { x: 0.03, y: 0.78, width: 0.12 },
  'bottom-center': { x: 0.44, y: 0.78, width: 0.12 },
  'bottom-right': { x: 0.85, y: 0.78, width: 0.12 }
};

export function normalizeLogoPosition(value) {
  return LOGO_POSITIONS.includes(value) ? value : 'top-left';
}

export function normalizeVideoQuality(value) {
  return VIDEO_QUALITIES.includes(value) ? value : '720p';
}

export function logoGeometryForPosition(position) {
  return { ...(LOGO_GEOMETRY[normalizeLogoPosition(position)] || LOGO_GEOMETRY['top-left']) };
}

export function normalizeLogoGeometry(channel) {
  const preset = logoGeometryForPosition(channel.logoPosition);
  const width = Number(channel.logoWidth);
  const x = Number(channel.logoX);
  const y = Number(channel.logoY);
  const nextWidth = Number.isFinite(width) ? Math.min(0.9, Math.max(0.03, width)) : preset.width;
  return {
    logoX: Number.isFinite(x) ? Math.min(1 - nextWidth, Math.max(0, x)) : preset.x,
    logoY: Number.isFinite(y) ? Math.min(0.98, Math.max(0, y)) : preset.y,
    logoWidth: nextWidth
  };
}

export function normalizeWeatherLogoPosition(value) {
  return WEATHER_LOGO_POSITIONS.includes(value) ? value : null;
}

const LEGACY_SEED_NUMBERS = new Set([86, 88, 93, 94, 100, 101, 102, 103, 104, 105, 106, 108, 109, 110, 112, 120, 121, 122, 123, 124, 999]);
const LEGACY_DEMO = 'md_c7fd8d37d4a7.mp4';

let db = null;

function ensureDirs() {
  for (const dir of [DATA_DIR, MEDIA_DIR, ART_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function freshDb() {
  return {
    version: 2,
    seedVersion: 2,
    createdAt: new Date().toISOString(),
    settings: { ...DEFAULT_SETTINGS },
    channels: seedChannels(),
    media: []
  };
}

function migrate(db) {
  let changed = false;
  if (Number(db.seedVersion || 1) < 2) {
    const before = db.channels.length;
    db.channels = db.channels.filter((channel) => {
      if (channel.type === 'weather') return true;
      return !LEGACY_SEED_NUMBERS.has(Number(channel.number));
    });
    if (db.channels.length !== before) changed = true;

    const weather = db.channels.find((channel) => channel.type === 'weather');
    if (weather) {
      weather.name = 'WeatherStar 4000';
      weather.number = 400;
      weather.category = 'Météo';
      weather.weatherQuery = weather.weatherQuery || '';
      weather.weatherMusic = weather.weatherMusic !== false;
      weather.weatherCenterLogo = weather.weatherCenterLogo !== false;
      db.channels = [weather];
    } else {
      db.channels = seedChannels();
    }

    const demo = db.media.find((media) => media.file === LEGACY_DEMO);
    if (demo) {
      try { fs.unlinkSync(path.join(MEDIA_DIR, LEGACY_DEMO)); } catch {}
      db.media = db.media.filter((media) => media.file !== LEGACY_DEMO);
      changed = true;
    }
    db.version = 2;
    db.seedVersion = 2;
    changed = true;
  }

  // Champs ajoutés après la première version : format 4:3 et ambiance musicale.
  for (const channel of db.channels) {
    if (channel.type !== 'weather') continue;
    if (channel.weatherAspect !== '16:9' && channel.weatherAspect !== '4:3') {
      channel.weatherAspect = '4:3';
      changed = true;
    }
    if (!WEATHER_TRACKS.includes(channel.weatherMusicTrack)) {
      channel.weatherMusicTrack = 'weatherstar';
      changed = true;
    }
    if (!WEATHER_LOGO_POSITIONS.includes(channel.weatherLogoPosition)) {
      channel.weatherLogoPosition = db.settings.weatherCenterLogo !== false && channel.weatherCenterLogo !== false ? 'center' : 'left';
      changed = true;
    }
  }
  for (const channel of db.channels) {
    if (typeof channel.adEnabled !== 'boolean') {
      channel.adEnabled = false;
      changed = true;
    }
    const adInterval = normalizeAdInterval(channel.adInterval);
    if (channel.adInterval !== adInterval) {
      channel.adInterval = adInterval;
      changed = true;
    }
    const adMediaIds = normalizeAdMediaIds(channel.adMediaIds)
      .filter((id) => db.media.some((media) => media.id === id));
    if (JSON.stringify(channel.adMediaIds || []) !== JSON.stringify(adMediaIds)) {
      channel.adMediaIds = adMediaIds;
      changed = true;
    }
  }
  for (const channel of db.channels) {
    const logoPosition = normalizeLogoPosition(channel.logoPosition);
    if (channel.logoPosition !== logoPosition) {
      channel.logoPosition = logoPosition;
      changed = true;
    }
    const quality = normalizeVideoQuality(channel.videoQuality);
    if (channel.videoQuality !== quality) {
      channel.videoQuality = quality;
      changed = true;
    }
    if (typeof channel.crtFilter !== 'boolean') {
      channel.crtFilter = false;
      changed = true;
    }
    const geometry = normalizeLogoGeometry(channel);
    if (channel.logoX !== geometry.logoX) {
      channel.logoX = geometry.logoX;
      changed = true;
    }
    if (channel.logoY !== geometry.logoY) {
      channel.logoY = geometry.logoY;
      changed = true;
    }
    if (channel.logoWidth !== geometry.logoWidth) {
      channel.logoWidth = geometry.logoWidth;
      changed = true;
    }
  }
  return changed;
}

export function loadDb() {
  if (db) return db;
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    db = freshDb();
    saveDb();
    return db;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    db = {
      ...freshDb(),
      ...parsed,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      media: Array.isArray(parsed.media) ? parsed.media : []
    };
    // Une base antérieure n'a pas seedVersion : le spread de freshDb ne doit
    // pas la faire passer pour une base déjà migrée.
    if (parsed.seedVersion === undefined) db.seedVersion = 1;
    if (migrate(db)) saveDb();
  } catch (err) {
    console.error('[store] db.json illisible, sauvegarde de secours puis réinitialisation :', err.message);
    try {
      fs.copyFileSync(DB_FILE, `${DB_FILE}.broken-${Date.now()}`);
    } catch {}
    db = freshDb();
    saveDb();
  }
  return db;
}

export function saveDb() {
  if (!db) return;
  ensureDirs();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

export function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function publicSettings() {
  const s = db.settings;
  return {
    siteName: s.siteName,
    receiverName: s.receiverName,
    timezone: s.timezone,
    ws4kpUrl: s.ws4kpUrl,
    ws4kpQuery: s.ws4kpQuery || '',
    ws4kpFrench: s.ws4kpFrench !== false,
    weatherMusic: s.weatherMusic !== false,
    weatherCenterLogo: s.weatherCenterLogo !== false,
    jellyfinUrl: s.jellyfinUrl || '',
    jellyfinKeySet: Boolean(s.jellyfinKey),
    jellyfinUser: s.jellyfinUser || '',
    jellyfinPassSet: Boolean(s.jellyfinPass),
    ffmpegPath: s.ffmpegPath || 'ffmpeg',
    amdEncoder: s.amdEncoder || 'h264_amf',
    amdDevice: s.amdDevice || '/dev/dri/renderD128',
    amdBitrate: Number(s.amdBitrate) || 6000
  };
}
