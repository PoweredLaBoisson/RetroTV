/** Coupures de pub : un spot MP4 par intervalle, en rotation. */

export const AD_DEFAULT_INTERVAL = 15;
export const AD_MIN_INTERVAL = 1;
export const AD_MAX_INTERVAL = 240;
export const AD_MAX_MEDIA = 24;
export const AD_MAX_BREAKS = 200;

export function normalizeAdInterval(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return AD_DEFAULT_INTERVAL;
  return Math.min(AD_MAX_INTERVAL, Math.max(AD_MIN_INTERVAL, number));
}

export function normalizeAdMediaIds(value) {
  if (!Array.isArray(value)) return [];
  const ids = value
    .map((id) => String(id || '').trim())
    .filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
  return [...new Set(ids)].slice(0, AD_MAX_MEDIA);
}

/**
 * Calcule les coupures d'un média. `mediaById` est une Map id -> média.
 * Chaque coupure reçoit le média suivant de la liste, en rotation.
 */
export function adBreaksFor(channel, mediaById, duration) {
  if (!channel || channel.adEnabled !== true) return [];
  const seconds = Math.max(0, Number(duration) || 0);
  const interval = normalizeAdInterval(channel.adInterval) * 60;
  if (!seconds || seconds <= interval) return [];

  const ids = normalizeAdMediaIds(channel.adMediaIds)
    .filter((id) => mediaById && mediaById.has(id));
  if (!ids.length) return [];

  const breaks = [];
  let adIndex = 0;
  for (let at = interval; at < seconds - 2 && breaks.length < AD_MAX_BREAKS; at += interval) {
    const media = mediaById.get(ids[adIndex % ids.length]);
    if (media) {
      breaks.push({ at: Math.round(at), media });
      adIndex += 1;
    }
  }
  return breaks;
}
