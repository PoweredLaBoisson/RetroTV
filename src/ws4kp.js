import { Readable } from 'node:stream';

const PREFIX = '/ws4kp';

/** Toutes les URLs que ws4kp appelle et qui doivent passer par le proxy. */
export function isWs4kpPath(pathname) {
  return pathname === PREFIX
    || pathname.startsWith(`${PREFIX}/`)
    || pathname.startsWith('/images/')
    || pathname.startsWith('/fonts/')
    || pathname.startsWith('/resources/');
}

function upstreamUrl(settings, pathname, search) {
  const base = new URL(settings.ws4kpUrl || 'https://mwood77.github.io/ws4kp-international/');
  const basePath = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`;

  let suffix = '';
  if (pathname === PREFIX || pathname === `${PREFIX}/`) {
    suffix = '';
  } else if (pathname.startsWith(`${PREFIX}/`)) {
    suffix = pathname.slice(PREFIX.length + 1);
  } else {
    suffix = pathname.replace(/^\/+/, '');
  }

  base.pathname = `${basePath}${suffix}`.replace(/\/{2,}/g, '/');
  base.search = search || '';
  return base;
}

function upstreamSearch(search) {
  const params = new URLSearchParams(search || '');
  params.delete('retrotv-center');
  params.delete('retrotv-logo');
  params.delete('retrotv-static');
  const value = params.toString();
  return value ? `?${value}` : '';
}

function staticCss(logoPosition) {
  const logoCss = logoPosition === 'center'
    ? '.header .logo{left:50%!important;transform:translateX(-50%)!important}'
    : logoPosition === 'right'
      ? '.header .logo{left:auto!important;right:26px!important;transform:none!important}'
      : '';
  return `<style id="retrotv-static">
*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}
${logoCss}
</style>`;
}

function bootstrap(settings) {
  const payload = JSON.stringify({
    query: String(settings.ws4kpQuery || '').replace(/^\?/, ''),
    french: settings.ws4kpFrench !== false
  }).replaceAll('<', '\\u003c');
  // ws4kp lit la ville dans localStorage et ignore le permalink s'il a déjà
  // une valeur (souvent « Paris » par défaut). On synchronise la ville de
  // l'URL avant le démarrage de l'application. Le produit Marine Forecast
  // est aussi désactivé ici : sans données marines, ws4kp afficherait
  // « MARINE API FAILURE » pour une ville intérieure.
  const syncLocation = `(function(){try{var p=new URLSearchParams(location.search);var q=p.get('latLonQuery');var l=p.get('latLon');if(q)localStorage.setItem('latLonQuery',q);if(l)localStorage.setItem('latLon',l);}catch(e){}try{var u=new URL(location.href);if(!u.searchParams.has('marine-forecast-checkbox')){u.searchParams.set('marine-forecast-checkbox','false');history.replaceState(null,'',u.href);}}catch(e){}})();`;
  return `<script>window.__RETROTV_WS4KP__=${payload};${syncLocation}</script>
<script src="/ws4kp/fr.js" defer></script>`;
}

/** Relaie une page ou un asset de ws4kp et injecte la couche française. */
export async function proxyWs4kp(req, res, url, settings) {
  const target = upstreamUrl(settings, url.pathname, upstreamSearch(url.search));
  let upstream;
  try {
    upstream = await fetch(target, {
      headers: {
        Accept: req.headers.accept || '*/*',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.6',
        'User-Agent': 'RetroTV/1.0 ws4kp-proxy',
        Referer: target.origin
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(25_000)
    });
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`ws4kp est injoignable : ${err.message}`);
    return;
  }

  if (!upstream.ok) {
    res.writeHead(upstream.status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(`ws4kp a répondu ${upstream.status}.`);
    return;
  }

  const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
  const isHtml = contentType.includes('text/html');

  if (!isHtml) {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': url.pathname.startsWith(PREFIX) ? 'public, max-age=300' : 'public, max-age=3600',
      'X-RetroTV-Proxy': 'ws4kp'
    });
    Readable.fromWeb(upstream.body).pipe(res);
    return;
  }

  let html = await upstream.text();
  const logoPosition = url.searchParams.get('retrotv-logo')
    || (url.searchParams.get('retrotv-center') === '1' ? 'center' : 'left');
  const inject = `${bootstrap(settings)}\n${staticCss(logoPosition)}`;
  html = html.includes('</head>')
    ? html.replace('</head>', `${inject}\n</head>`)
    : `${inject}\n${html}`;

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-RetroTV-Proxy': 'ws4kp'
  });
  res.end(html);
}
