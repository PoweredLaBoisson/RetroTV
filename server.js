import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDb, DATA_DIR } from './src/store.js';
import { handleApi } from './src/api.js';
import { hydrateMediaCodecs } from './src/media.js';
import { isWs4kpPath, proxyWs4kp } from './src/ws4kp.js';
import { startWeatherStar, stopWeatherStar } from './src/weatherstar.js';
import { stopAllHls } from './src/live.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8099);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function sendFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const cache = ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600';

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

function tryStatic(req, res, pathname) {
  let relative;
  if (pathname === '/' || pathname === '/index.html') relative = 'index.html';
  else if (pathname === '/studio' || pathname === '/studio/') relative = 'studio.html';
  else relative = pathname.replace(/^\/+/, '');

  const decoded = (() => {
    try { return decodeURIComponent(relative); } catch { return null; }
  })();
  if (!decoded) return false;

  const target = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (!target.startsWith(PUBLIC_DIR + path.sep)) return false;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return false;

  sendFile(req, res, target);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  try {
    if (await handleApi(req, res, url)) return;

    if (url.pathname === '/ws4kp/fr.js') {
      return sendFile(req, res, path.join(PUBLIC_DIR, 'ws4kp-fr.js'));
    }

    const db = loadDb();
    if (isWs4kpPath(url.pathname)) {
      return await proxyWs4kp(req, res, url, db.settings);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (tryStatic(req, res, url.pathname)) return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Introuvable');
  } catch (err) {
    console.error('[server]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Erreur interne');
    } else {
      res.destroy();
    }
  }
});

server.listen(PORT, HOST, () => {
  loadDb();
  console.log(`[retrotv] récepteur  http://127.0.0.1:${PORT}`);
  console.log(`[retrotv] régie      http://127.0.0.1:${PORT}/studio`);
  console.log(`[retrotv] données    ${DATA_DIR}`);
  if (HOST === '0.0.0.0') console.log('[retrotv] réseau local activé (pour l’APK)');
  setTimeout(() => {
    startWeatherStar().catch((error) => console.error('[weatherstar]', error.message));
  }, 1200);
  setTimeout(() => {
    hydrateMediaCodecs().catch((error) => console.error('[media] codecs :', error.message));
  }, 4000);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopWeatherStar();
    stopAllHls();
    server.close(() => process.exit(0));
  });
}
