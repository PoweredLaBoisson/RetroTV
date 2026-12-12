/**
 * Profils H.264 communs au transcodage des médias et à l'écran WeatherStar.
 * Les dimensions sont celles d'une image 16:9 ; l'écran météo 4:3 réutilise
 * la hauteur et calcule sa largeur.
 */

export const QUALITY_PROFILES = {
  '480p': { width: 854, height: 480, bitrate: '1200k', maxrate: '1200k', bufsize: '2400k', level: '3.1' },
  '720p': { width: 1280, height: 720, bitrate: '2500k', maxrate: '2500k', bufsize: '5000k', level: '3.1' },
  '1080p': { width: 1920, height: 1080, bitrate: '4500k', maxrate: '4500k', bufsize: '9000k', level: '4.0' }
};

export function qualityProfile(value) {
  return QUALITY_PROFILES[value] || QUALITY_PROFILES['720p'];
}
