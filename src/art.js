const PALETTES = {
  Sport: ['#14532d', '#166534', '#4ade80'],
  Cinéma: ['#3b1d2b', '#5b2333', '#f0a868'],
  Jeunesse: ['#1e3a5f', '#2563a8', '#ffd166'],
  Météo: ['#0c4a6e', '#0369a1', '#7dd3fc'],
  Info: ['#1f2937', '#374151', '#f87171'],
  Musique: ['#3b0764', '#6d28d9', '#f0abfc'],
  Divertissement: ['#4a2c0a', '#92400e', '#fbbf24']
};

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function initials(name) {
  return String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

/** Vignette SVG 16:9 : dégradé coloré, motif discret, initiales et nom. */
export function channelArtSvg(channel) {
  const palette = PALETTES[channel.category] || PALETTES.Divertissement;
  const [c1, c2, accent] = palette;
  const name = escapeXml(channel.name || 'Chaîne');
  const category = escapeXml(channel.category || '');
  const short = escapeXml(initials(channel.name) || '#');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="0.55" stop-color="${c2}"/>
      <stop offset="1" stop-color="${c1}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.35" r="0.7">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.5"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M32 0H0V32" fill="none" stroke="#ffffff" stroke-opacity="0.035" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="480" height="270" fill="url(#bg)"/>
  <rect width="480" height="270" fill="url(#grid)"/>
  <rect width="480" height="270" fill="url(#glow)"/>
  <g opacity="0.24" fill="none" stroke="#ffffff">
    <circle cx="92" cy="70" r="58" stroke-width="1.5"/>
    <circle cx="92" cy="70" r="84" stroke-width="0.75"/>
    <path d="M330 24h126M330 40h88M330 56h108" stroke-width="3" stroke-linecap="round"/>
  </g>
  <text x="24" y="38" font-family="Arial, Helvetica, sans-serif" font-size="13" fill="#ffffff" fill-opacity="0.62" letter-spacing="2">R.NET</text>
  <text x="24" y="140" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700" fill="${accent}" fill-opacity="0.9">${short}</text>
  <text x="240" y="222" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="700" fill="#ffffff">${name}</text>
  <text x="240" y="246" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="13" fill="#ffffff" fill-opacity="0.55" letter-spacing="2">${category.toUpperCase()}</text>
  <rect x="0" y="262" width="480" height="8" fill="${accent}" fill-opacity="0.8"/>
</svg>`;
}
