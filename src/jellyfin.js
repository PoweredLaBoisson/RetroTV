import {
  cleanBase,
  jellyfinConfig,
  jellyfinConfigured,
  jellyfinAuth,
  getJellyfinJson,
  itemsEndpoint,
  jellyfinItems,
  jellyfinSeries,
  jellyfinEpisodes,
  importJellyfinItem,
  saveRemoteImage,
  streamJellyfin,
  MediaError
} from './media.js';

export { MediaError };

/** État de la connexion Jellyfin (sans exposer la clé ni le mot de passe). */
export async function jellyfinStatus(override = null) {
  const current = jellyfinConfig();
  const cfg = override
    ? {
        ...current,
        ...(override.base ? { base: cleanBase(override.base) } : {}),
        ...(override.key ? { key: String(override.key).trim() } : {}),
        ...(override.user ? { user: String(override.user).trim() } : {}),
        ...(override.pass ? { pass: String(override.pass) } : {})
      }
    : current;
  if (!cfg.base) return { configured: false, url: null };
  if (!jellyfinConfigured(cfg)) {
    return {
      configured: false,
      url: cfg.base,
      keySet: Boolean(cfg.key),
      user: cfg.user,
      error: cfg.key
        ? null
        : 'Ajoutez une clé API, ou un utilisateur et un mot de passe Jellyfin.'
    };
  }

  let info = {};
  try {
    const publicInfo = await fetch(`${cfg.base}/System/Info/Public`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000)
    });
    if (publicInfo.ok) info = await publicInfo.json();
  } catch {
    // Le test authentifié ci-dessous décidera de la disponibilité réelle.
  }

  try {
    const auth = await jellyfinAuth(cfg);
    await getJellyfinJson(
      auth.base,
      auth.token,
      itemsEndpoint(auth.userId, 'Limit=1&Recursive=true&IncludeItemTypes=Movie')
    );
    return {
      configured: true,
      reachable: true,
      keyValid: true,
      url: cfg.base,
      serverName: info.ServerName || 'Jellyfin',
      version: info.Version || null,
      authMode: auth.mode,
      user: cfg.user || null
    };
  } catch (err) {
    return {
      configured: true,
      reachable: err.status !== 502,
      keyValid: false,
      url: cfg.base,
      serverName: info.ServerName || 'Jellyfin',
      version: info.Version || null,
      authMode: cfg.key ? 'key' : 'user',
      user: cfg.user || null,
      error: err.message
    };
  }
}

export { jellyfinItems, jellyfinSeries, jellyfinEpisodes, importJellyfinItem, streamJellyfin, saveRemoteImage };
