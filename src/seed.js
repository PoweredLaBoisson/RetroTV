import crypto from 'node:crypto';

const uid = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

/**
 * Une seule chaîne livrée : WeatherStar 4000.
 * Les autres chaînes sont créées par l'utilisateur, avec sa vignette.
 */
export function seedChannels() {
  return [{
    id: uid('ch'),
    number: 400,
    name: 'WeatherStar 4000',
    category: 'Météo',
    color: '#1b5670',
    type: 'weather',
    mode: 'grid',
    anchor: new Date().toISOString(),
    art: null,
    logo: null,
    logoPosition: 'top-left',
    logoX: 0.03,
    logoY: 0.04,
    logoWidth: 0.12,
    videoQuality: '720p',
    crtFilter: false,
    weatherQuery: '',
    weatherMusic: true,
    weatherCenterLogo: true,
    weatherLogoPosition: 'center',
    weatherAspect: '4:3',
    weatherMusicTrack: 'weatherstar',
    programs: [],
    createdAt: new Date().toISOString()
  }];
}
