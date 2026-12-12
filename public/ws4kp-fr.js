/* Traduction française de l'interface ws4kp-international.
   Les écrans WeatherStar ont des largeurs fixes : les libellés restent courts. */
(() => {
  const config = window.__RETROTV_WS4KP__ || {};
  if (config.french === false) return;

  document.documentElement.lang = 'fr';

  const WORDS = {
    'Currently': 'Actuel',
    'Current': 'Actuel',
    'Current Conditions': 'Conditions actuelles',
    'Press Here': 'Appuyez ici',
    'Hourly Graph': 'Graphe horaire',
    'Local Radar': 'Radar local',
    'Regional Forecast': 'Previsions regionales',
    'National Forecast': 'Previsions nationales',
    'Marine Forecast': 'Previsions marines',
    'Weekend Forecast': 'Previsions week-end',
    '7 Day Forecast': 'Previsions 7 jours',
    'Latest Observations': 'Observations recentes',
    'Storm Tracking': 'Suivi des orages',
    'Weather Bulletins': 'Bulletins meteo',
    'Hazardous Weather': 'Alertes meteo',
    'Radar Summary': 'Resume radar',
    'Today': 'Aujourd hui',
    'Tonight': 'Ce soir',
    'Tomorrow': 'Demain',
    'This Week': 'Cette semaine',
    'This weekend': 'Ce week-end',
    'Weekend': 'Week-end',
    'Now': 'Maintenant',
    'Feels like': 'Ressenti',
    'Feels Like': 'Ressenti',
    'Humidity': 'Humidite',
    'Wind': 'Vent',
    'Winds': 'Vents',
    'Pressure': 'Pression',
    'Visibility': 'Visibilite',
    'TEMP': 'TEMP',
    'LIKE': 'RESS',
    'WIND': 'VENT',
    'HUMIDITY': 'HUMIDITE',
    'PRESSURE': 'PRESSION',
    'VISIBILITY': 'VISIBILITE',
    'DEWPOINT': 'ROSEE',
    'DEW POINT': 'ROSEE',
    'FEELS LIKE': 'RESSENTI',
    'SUNRISE': 'LEVER',
    'SUNSET': 'COUCHER',
    'Dew point': 'Point de rosee',
    'Dew Point': 'Point de rosee',
    'UV Index': 'Indice UV',
    'Sunrise': 'Lever',
    'Sunset': 'Coucher',
    'High': 'Max',
    'Low': 'Min',
    'Highs': 'Max',
    'Lows': 'Min',
    'Radar': 'Radar',
    'Forecast': 'Previsions',
    'Local Forecast': 'Previsions locales',
    'Extended Forecast': 'Previsions etendues',
    'Hourly': 'Horaire',
    'Hourly Forecast': 'Previsions horaires',
    'Weather': 'Meteo',
    'Almanac': 'Almanach',
    'Travel': 'Voyage',
    'Air quality': 'Qualite de l air',
    'Air Quality': 'Qualite de l air',
    'Pollen': 'Pollen',
    'Moon': 'Lune',
    'Sun': 'Soleil',
    'Today’s': 'Aujourd hui',
    "Today's": 'Aujourd hui',
    'Monday': 'Lundi',
    'Tuesday': 'Mardi',
    'Wednesday': 'Mercredi',
    'Thursday': 'Jeudi',
    'Friday': 'Vendredi',
    'Saturday': 'Samedi',
    'Sunday': 'Dimanche',
    'Mon': 'Lun',
    'Tue': 'Mar',
    'Wed': 'Mer',
    'Thu': 'Jeu',
    'Fri': 'Ven',
    'Sat': 'Sam',
    'Sun': 'Dim',
    'January': 'Janvier',
    'February': 'Fevrier',
    'March': 'Mars',
    'April': 'Avril',
    'May': 'Mai',
    'June': 'Juin',
    'July': 'Juillet',
    'August': 'Aout',
    'September': 'Septembre',
    'October': 'Octobre',
    'November': 'Novembre',
    'December': 'Decembre',
    'Jan': 'Janv',
    'Feb': 'Fevr',
    'Mar': 'Mars',
    'Apr': 'Avr',
    'May': 'Mai',
    'Jun': 'Juin',
    'Jul': 'Juil',
    'Aug': 'Aout',
    'Sep': 'Sept',
    'Oct': 'Oct',
    'Nov': 'Nov',
    'Dec': 'Dec',
    'Refresh': 'Actualiser',
    'Settings': 'Réglages',
    'Search': 'Rechercher',
    'Loading': 'Chargement',
    'Loading...': 'Chargement…',
    'WeatherStar': 'MétéoStar',
    'WeatherStar 4000': 'MétéoStar 4000'
  };

  const MONTHS = { JAN: 'JANV', FEB: 'FEVR', MAR: 'MARS', APR: 'AVR', MAY: 'MAI', JUN: 'JUIN', JUL: 'JUIL', AUG: 'AOUT', SEP: 'SEPT', OCT: 'OCT', NOV: 'NOV', DEC: 'DEC' };
  const DAYS = { SUN: 'DIM', MON: 'LUN', TUE: 'MAR', WED: 'MER', THU: 'JEU', FRI: 'VEN', SAT: 'SAM' };
  const ACCENTS = { 'É': 'E', 'È': 'E', 'Ê': 'E', 'À': 'A', 'Â': 'A', 'Ç': 'C', 'Ô': 'O', 'Û': 'U', 'Î': 'I', 'Ï': 'I', 'Œ': 'OE', 'œ': 'oe' };

  function translateText(text) {
    let out = text;
    for (const [from, to] of Object.entries(WORDS)) {
      if (out === from) return to;
    }
    out = out.replace(/\b(SUN|MON|TUE|WED|THU|FRI|SAT)\b\.?/g, (m) => DAYS[m.replace('.', '')] || m);
    out = out.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b\.?/gi, (m) => {
      const fr = DAYS[m.replace('.', '').toUpperCase()];
      return fr ? `${fr[0]}${fr.slice(1).toLowerCase()}${m.endsWith('.') ? '.' : ''}` : m;
    });
    out = out.replace(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g, (m) => MONTHS[m] || m);
    out = out.replace(/[ÉÈÊÀÂÇÔÛÎÏŒœ]/g, (m) => ACCENTS[m] || m);
    return out;
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue;
      if (!value || !/[A-Za-z]/.test(value)) return;
      const trimmed = value.trim();
      if (!trimmed) return;
      const translated = translateText(trimmed);
      if (translated !== trimmed) {
        node.nodeValue = value.replace(trimmed, translated);
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(node.tagName)) return;
    for (const child of node.childNodes) walk(child);
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      walk(document.body);
    });
  }

  function applyQuery() {
    if (!config.query) return;
    try {
      const params = new URLSearchParams(config.query);
      const url = new URL(location.href);
      let changed = false;
      for (const [key, value] of params.entries()) {
        if (!url.searchParams.has(key)) {
          url.searchParams.set(key, value);
          changed = true;
        }
      }
      if (changed) history.replaceState(null, '', url.toString());
    } catch {}
  }

  applyQuery();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', schedule, { once: true });
  } else {
    schedule();
  }

  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  });

  setInterval(schedule, 2500);
})();
