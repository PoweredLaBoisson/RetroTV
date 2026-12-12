const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

let app = { channels: [], media: [], settings: {} };
let selectedChannelId = null;
let programChannelId = null;
let cityResults = [];
let posterTarget = null;
let droppedFile = null;
let obsChannelId = null;
let obsMediaId = null;
let obsFile = null;
let seriesData = [];

const LOGO_PRESETS = {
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
let logoGeometry = { ...LOGO_PRESETS['top-left'] };
let logoDrag = null;

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

async function api(path, { method = 'GET', body } = {}) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erreur HTTP ${res.status}`);
  return data;
}

function toast(message, kind = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4200);
}

function fmtDuration(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '—';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

function daysLabel(days) {
  const names = { 1: 'lun', 2: 'mar', 3: 'mer', 4: 'jeu', 5: 'ven', 6: 'sam', 0: 'dim' };
  const list = Array.isArray(days) ? days : [];
  return list.length >= 7 ? 'tous les jours' : list.map((d) => names[d] || d).join(' ');
}

function toLocalInput(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function selectedChannel() {
  return app.channels.find((c) => c.id === selectedChannelId) || null;
}

function currentProgramChannel() {
  return app.channels.find((c) => c.id === programChannelId) || null;
}

function mediaTitle(id) {
  return app.media.find((m) => m.id === id)?.title || null;
}

/* ------------------------------------------------------------------ */
/* Onglets                                                             */
/* ------------------------------------------------------------------ */

function showTab(name) {
  const tabs = ['channels', 'programs', 'media', 'obs', 'weather', 'settings'];
  const current = tabs.includes(name) ? name : 'channels';
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === current);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${current}`);
  });
  if (location.hash !== `#${current}`) history.replaceState(null, '', `#${current}`);
  if (current === 'obs') {
    renderObs();
    loadState();
  }
  if (current === 'weather') loadWeatherPreview();
  if (current === 'settings') { fillSettings(); checkEncoder(false); }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
});

/* ------------------------------------------------------------------ */
/* Chaînes                                                             */
/* ------------------------------------------------------------------ */

function renderChannelList() {
  const list = $('channel-list');
  $('channel-count').textContent = `${app.channels.length} chaîne${app.channels.length > 1 ? 's' : ''}`;
  list.innerHTML = app.channels.length
    ? app.channels.map((channel) => {
      const selected = channel.id === selectedChannelId;
      const launchable = channel.type === 'weather' || channel.programs.length > 0;
      return `<div class="channel-entry${selected ? ' selected' : ''}">
        <button type="button" class="channel-item${selected ? ' selected' : ''}" data-id="${esc(channel.id)}">
          <img src="${esc(channel.artUrl)}" alt="" loading="lazy">
          <span class="ci-main"><span class="ci-name">${esc(channel.name)}</span><span class="ci-meta">${esc(channel.category)} · ${channel.programs.length} prog.</span></span>
          <span class="ci-num">${channel.number}</span>
        </button>
        <button type="button" class="channel-launch" data-launch="${esc(channel.id)}" ${launchable ? '' : 'disabled'} title="${launchable ? 'Ouvrir le récepteur sur cette chaîne.' : 'Ajoutez un programme avant de lancer la diffusion.'}">▶ Lancer la diffusion</button>
      </div>`;
    }).join('')
    : '<p class="muted">Aucune chaîne.</p>';

  for (const item of list.querySelectorAll('.channel-item')) {
    item.addEventListener('click', () => selectChannel(item.dataset.id));
  }
  for (const button of list.querySelectorAll('.channel-launch')) {
    button.addEventListener('click', () => {
      launchChannel(app.channels.find((channel) => channel.id === button.dataset.launch));
    });
  }
}

function launchChannel(channel) {
  if (!channel) return;
  if (channel.type !== 'weather' && !channel.programs?.length) {
    toast('Ajoutez au moins un programme avant de lancer la diffusion.', 'bad');
    return;
  }
  const win = window.open(`/?channel=${encodeURIComponent(channel.number)}`, '_blank');
  if (!win) toast('Autorisez les fenêtres pop-up pour lancer la diffusion.', 'bad');
  else win.opener = null;
}

function selectChannel(id) {
  selectedChannelId = id;
  renderChannelList();
  const channel = selectedChannel();
  if (!channel) return;
  $('channel-empty').hidden = true;
  $('channel-form').hidden = false;
  $('editor-title').textContent = channel.name;
  $('editor-sub').textContent = `Chaîne ${channel.number} · ${channel.category}`;
  $('ed-number').value = channel.number;
  $('ed-name').value = channel.name;
  $('ed-category').value = channel.category;
  $('ed-color').value = /^#[0-9a-f]{6}$/i.test(channel.color || '') ? channel.color : '#223344';
  $('ed-type').value = channel.type || 'tv';
  $('ed-mode').value = channel.mode || 'grid';
  $('ed-anchor').value = toLocalInput(channel.anchor);
  $('anchor-row').hidden = channel.mode !== 'sequence';
  $('weather-options').hidden = channel.type !== 'weather';
  $('ed-weather-query').value = channel.weatherQuery || '';
  $('ed-weather-aspect').value = channel.weatherAspect === '16:9' ? '16:9' : '4:3';
  $('ed-weather-track').value = channel.weatherMusicTrack || 'weatherstar';
  $('ed-weather-music').checked = channel.weatherMusic !== false;
  $('ed-weather-logo').value = channel.weatherLogoPosition || (channel.weatherCenterLogo === false ? 'left' : 'center');
  $('ed-program-aspect').value = channel.programAspect === '4:3' ? '4:3' : 'auto';
  $('program-aspect-row').hidden = channel.type === 'weather';
  $('ed-quality').value = channel.videoQuality || '720p';
  $('ed-crt').checked = channel.crtFilter === true;
  $('ed-ads-enabled').checked = channel.adEnabled === true;
  $('ed-ads-interval').value = Number(channel.adInterval) || 15;
  $('ads-options').hidden = channel.type === 'weather';
  renderAdMediaOptions(channel);
  $('ed-art-preview').src = channel.artUrl || '/assets/placeholder.svg';
  $('ed-art-name').textContent = '';
  $('ed-art').value = '';
  $('ed-logo-position').value = channel.logoPosition || 'top-left';
  setLogoGeometry({ x: channel.logoX, y: channel.logoY, width: channel.logoWidth });
  showChannelLogo(channel);
  $('ed-logo-name').textContent = '';
  $('ed-logo').value = '';
  $('ed-delete').hidden = false;
}

function isMp4Media(media) {
  const mime = String(media?.mime || '').toLowerCase();
  return mime.includes('mp4') || mime.includes('m4v') || /\.mp4$/i.test(String(media?.title || ''));
}

function renderAdMediaOptions(channel) {
  const list = $('ed-ads-list');
  if (!list) return;
  const selected = new Set(Array.isArray(channel?.adMediaIds) ? channel.adMediaIds : []);
  const media = app.media.filter(isMp4Media);
  if (!app.media.length) {
    list.innerHTML = '<p class="muted">Aucun média. Téléversez un MP4 de publicité dans l’onglet Médias.</p>';
    return;
  }
  if (!media.length) {
    list.innerHTML = '<p class="muted">Aucun fichier MP4. Convertissez vos pubs en MP4 pour le récepteur web et l’app iOS.</p>';
    return;
  }
  list.innerHTML = media.map((item) => `<label class="ad-media-item">
    <input type="checkbox" value="${esc(item.id)}" ${selected.has(item.id) ? 'checked' : ''}>
    <span class="ad-media-main"><strong>${esc(item.title)}</strong><small>${fmtDuration(item.duration)} · MP4</small></span>
  </label>`).join('');
}

function showChannelLogo(channel) {
  const image = $('ed-logo-preview');
  const empty = $('ed-logo-empty');
  const hasLogo = Boolean(channel?.logoUrl);
  image.hidden = !hasLogo;
  empty.hidden = hasLogo;
  if (hasLogo) image.src = channel.logoUrl;
  else image.removeAttribute('src');
  $('ed-logo-remove').hidden = !hasLogo;
  renderLogoGeometry();
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setLogoGeometry(next) {
  const preset = LOGO_PRESETS[$('ed-logo-position').value] || LOGO_PRESETS['top-left'];
  const hasX = next && next.x !== undefined && next.x !== null && Number.isFinite(Number(next.x));
  const hasY = next && next.y !== undefined && next.y !== null && Number.isFinite(Number(next.y));
  const hasWidth = next && next.width !== undefined && next.width !== null && Number.isFinite(Number(next.width));
  const width = clamp(hasWidth ? Number(next.width) : preset.width, 0.03, 0.9);
  logoGeometry = {
    width,
    x: clamp(hasX ? Number(next.x) : preset.x, 0, 1 - width),
    y: clamp(hasY ? Number(next.y) : preset.y, 0, 0.98)
  };
  renderLogoGeometry();
}

function renderLogoGeometry() {
  const stage = $('logo-stage');
  const box = $('logo-stage-box');
  const image = $('logo-stage-img');
  const empty = $('logo-stage-empty');
  const source = $('ed-logo-preview');
  if (!stage || !box || !image || !empty) return;
  const hasLogo = Boolean(source && !source.hidden && source.getAttribute('src'));
  box.hidden = !hasLogo;
  empty.hidden = hasLogo;
  if (!hasLogo) return;
  const src = source.getAttribute('src');
  if (image.getAttribute('src') !== src) image.src = src;
  box.style.left = `${logoGeometry.x * 100}%`;
  box.style.top = `${logoGeometry.y * 100}%`;
  box.style.width = `${logoGeometry.width * 100}%`;
}

function updateLogoPositionPreview() {
  const preset = LOGO_PRESETS[$('ed-logo-position').value] || LOGO_PRESETS['top-left'];
  logoGeometry = { ...preset };
  renderLogoGeometry();
}

$('logo-stage-box').addEventListener('pointerdown', (event) => {
  if (event.target.classList.contains('logo-handle')) return;
  const stage = $('logo-stage');
  const box = $('logo-stage-box').getBoundingClientRect();
  logoDrag = {
    mode: 'move',
    pointerId: event.pointerId,
    dx: event.clientX - box.left,
    dy: event.clientY - box.top
  };
  stage.setPointerCapture(event.pointerId);
  event.preventDefault();
});

document.querySelectorAll('#logo-stage .logo-handle').forEach((handle) => {
  handle.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    const stage = $('logo-stage');
    const stageBox = stage.getBoundingClientRect();
    const box = $('logo-stage-box').getBoundingClientRect();
    logoDrag = {
      mode: 'resize',
      corner: handle.dataset.corner || 'se',
      pointerId: event.pointerId,
      ratio: box.width > 0 ? box.height / box.width : 0.25,
      box: {
        left: box.left - stageBox.left,
        top: box.top - stageBox.top,
        width: box.width,
        height: box.height
      }
    };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
});

$('logo-stage').addEventListener('pointermove', (event) => {
  if (!logoDrag || event.pointerId !== logoDrag.pointerId) return;
  const stage = $('logo-stage');
  const rect = stage.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  if (logoDrag.mode === 'move') {
    const x = (event.clientX - rect.left - logoDrag.dx) / rect.width;
    const y = (event.clientY - rect.top - logoDrag.dy) / rect.height;
    logoGeometry = {
      ...logoGeometry,
      x: clamp(x, 0, 1 - logoGeometry.width),
      y: clamp(y, 0, 0.98)
    };
  } else {
    const box = logoDrag.box;
    const right = box.left + box.width;
    const bottom = box.top + box.height;
    let width = logoDrag.corner.includes('e')
      ? event.clientX - rect.left - box.left
      : right - (event.clientX - rect.left);
    width = clamp(width, 20, rect.width);
    let height = width * logoDrag.ratio;
    let left = logoDrag.corner.includes('w') ? right - width : box.left;
    let top = logoDrag.corner.startsWith('n') ? bottom - height : box.top;
    if (left < 0) { width += left; left = 0; height = width * logoDrag.ratio; }
    if (top < 0) { top = 0; height = Math.min(height, bottom); width = height / logoDrag.ratio; }
    if (left + width > rect.width) width = rect.width - left;
    if (top + height > rect.height) height = rect.height - top;
    logoGeometry = {
      x: clamp(left / rect.width, 0, 0.97),
      y: clamp(top / rect.height, 0, 0.98),
      width: clamp(width / rect.width, 0.03, 0.9)
    };
  }
  renderLogoGeometry();
  event.preventDefault();
});

function endLogoDrag(event) {
  if (!logoDrag || event.pointerId !== logoDrag.pointerId) return;
  logoDrag = null;
  try { $('logo-stage').releasePointerCapture(event.pointerId); } catch {}
}

$('logo-stage').addEventListener('pointerup', endLogoDrag);
$('logo-stage').addEventListener('pointercancel', endLogoDrag);

function newChannel() {
  selectedChannelId = null;
  renderChannelList();
  $('channel-empty').hidden = true;
  $('channel-form').hidden = false;
  $('channel-form').reset();
  $('editor-title').textContent = 'Nouvelle chaîne';
  $('editor-sub').textContent = 'Elle apparaîtra dans le guide du récepteur.';
  $('ed-number').value = Math.min(9999, Math.max(1, ...app.channels.map((c) => Number(c.number) + 1)));
  $('ed-name').value = '';
  $('ed-category').value = 'Divers';
  $('ed-color').value = '#223344';
  $('ed-type').value = 'tv';
  $('ed-mode').value = 'grid';
  $('ed-anchor').value = '';
  $('anchor-row').hidden = true;
  $('weather-options').hidden = true;
  $('ed-weather-query').value = '';
  $('ed-weather-aspect').value = '4:3';
  $('ed-weather-track').value = 'weatherstar';
  $('ed-weather-music').checked = true;
  $('ed-weather-logo').value = app.settings?.weatherCenterLogo === false ? 'left' : 'center';
  $('ed-program-aspect').value = 'auto';
  $('program-aspect-row').hidden = false;
  $('ed-quality').value = '720p';
  $('ed-crt').checked = false;
  $('ed-ads-enabled').checked = false;
  $('ed-ads-interval').value = 15;
  $('ads-options').hidden = false;
  renderAdMediaOptions(null);
  $('ed-art-preview').src = '/assets/placeholder.svg';
  $('ed-art-name').textContent = '';
  $('ed-art').value = '';
  $('ed-logo-position').value = 'top-left';
  setLogoGeometry(LOGO_PRESETS['top-left']);
  showChannelLogo(null);
  $('ed-logo-name').textContent = '';
  $('ed-logo').value = '';
  $('ed-delete').hidden = true;
}

$('new-channel').addEventListener('click', newChannel);
$('ed-mode').addEventListener('change', () => {
  $('anchor-row').hidden = $('ed-mode').value !== 'sequence';
});
$('ed-type').addEventListener('change', () => {
  $('weather-options').hidden = $('ed-type').value !== 'weather';
  $('program-aspect-row').hidden = $('ed-type').value === 'weather';
  $('ads-options').hidden = $('ed-type').value === 'weather';
});

async function uploadChannelImage(channelId, kind, file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`/api/channels/${channelId}/${kind}`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Image refusée.');
  return data;
}

$('channel-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const body = {
    number: Number($('ed-number').value),
    name: $('ed-name').value.trim(),
    category: $('ed-category').value.trim(),
    color: $('ed-color').value,
    type: $('ed-type').value,
    mode: $('ed-mode').value,
    weatherQuery: $('ed-weather-query').value.trim(),
    weatherAspect: $('ed-weather-aspect').value === '16:9' ? '16:9' : '4:3',
    programAspect: $('ed-program-aspect').value === '4:3' ? '4:3' : 'auto',
    weatherMusicTrack: $('ed-weather-track').value,
    weatherMusic: $('ed-weather-music').checked,
    weatherLogoPosition: $('ed-weather-logo').value,
    logoPosition: $('ed-logo-position').value,
    logoX: logoGeometry.x,
    logoY: logoGeometry.y,
    logoWidth: logoGeometry.width,
    videoQuality: $('ed-quality').value,
    crtFilter: $('ed-crt').checked,
    adEnabled: $('ed-ads-enabled').checked,
    adInterval: Math.max(1, Number($('ed-ads-interval').value) || 15),
    adMediaIds: [...document.querySelectorAll('#ed-ads-list input[type="checkbox"]:checked')]
      .map((input) => input.value)
  };
  if ($('ed-mode').value === 'sequence' && $('ed-anchor').value) {
    body.anchor = new Date($('ed-anchor').value).toISOString();
  }
  try {
    let channel;
    if (selectedChannelId) {
      channel = (await api(`/api/channels/${selectedChannelId}`, { method: 'PATCH', body })).channel;
    } else {
      channel = (await api('/api/channels', { method: 'POST', body })).channel;
    }
    const artFile = $('ed-art').files?.[0];
    if (artFile) await uploadChannelImage(channel.id, 'art', artFile);
    const logoFile = $('ed-logo').files?.[0];
    if (logoFile) await uploadChannelImage(channel.id, 'logo', logoFile);
    selectedChannelId = channel.id;
    await loadState();
    selectChannel(channel.id);
    toast('Chaîne enregistrée.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

$('ed-delete').addEventListener('click', async () => {
  const channel = selectedChannel();
  if (!channel) return;
  if (!confirm(`Supprimer la chaîne ${channel.number} « ${channel.name} » et ses programmes ?`)) return;
  try {
    await api(`/api/channels/${channel.id}`, { method: 'DELETE' });
    selectedChannelId = null;
    $('channel-form').hidden = true;
    $('channel-empty').hidden = false;
    programChannelId = null;
    await loadState();
    toast('Chaîne supprimée.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

$('ed-art').addEventListener('change', () => {
  const file = $('ed-art').files?.[0];
  $('ed-art-name').textContent = file ? file.name : '';
});

$('ed-art-upload').addEventListener('click', async () => {
  const channel = selectedChannel();
  if (!channel) return toast('Enregistrez d’abord la chaîne.', 'bad');
  const file = $('ed-art').files?.[0];
  if (!file) return toast('Choisissez une image.', 'bad');
  try {
    await uploadChannelImage(channel.id, 'art', file);
    await loadState();
    selectChannel(channel.id);
    toast('Vignette mise à jour.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

$('ed-logo').addEventListener('change', () => {
  const file = $('ed-logo').files?.[0];
  $('ed-logo-name').textContent = file ? file.name : '';
});

$('ed-logo-position').addEventListener('change', updateLogoPositionPreview);

async function saveSelectedLogoPosition(channelId) {
  await api(`/api/channels/${channelId}`, {
    method: 'PATCH',
    body: {
      logoPosition: $('ed-logo-position').value,
      logoX: logoGeometry.x,
      logoY: logoGeometry.y,
      logoWidth: logoGeometry.width
    }
  });
}

$('ed-logo-upload').addEventListener('click', async () => {
  const channel = selectedChannel();
  if (!channel) return toast('Enregistrez d’abord la chaîne.', 'bad');
  const file = $('ed-logo').files?.[0];
  if (!file) return toast('Choisissez un logo.', 'bad');
  try {
    await uploadChannelImage(channel.id, 'logo', file);
    await saveSelectedLogoPosition(channel.id);
    await loadState();
    selectChannel(channel.id);
    toast('Logo mis à jour.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

$('ed-logo-remove').addEventListener('click', async () => {
  const channel = selectedChannel();
  if (!channel || !channel.logoUrl) return;
  if (!confirm('Retirer le logo de cette chaîne ?')) return;
  try {
    await api(`/api/channels/${channel.id}/logo`, { method: 'DELETE' });
    await saveSelectedLogoPosition(channel.id);
    await loadState();
    selectChannel(channel.id);
    toast('Logo retiré.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

/* ------------------------------------------------------------------ */
/* Programmes                                                          */
/* ------------------------------------------------------------------ */

function renderProgramChannels() {
  const select = $('pg-channel');
  const previous = programChannelId;
  const channels = app.channels;
  select.innerHTML = channels.map((c) =>
    `<option value="${esc(c.id)}">${c.number} · ${esc(c.name)}${c.type === 'weather' ? ' (météo)' : ''}</option>`
  ).join('');
  if (previous && channels.some((c) => c.id === previous)) {
    select.value = previous;
  } else {
    programChannelId = channels.find((c) => c.type !== 'weather')?.id || channels[0]?.id || null;
    if (programChannelId) select.value = programChannelId;
  }
  updateProgramForm();
  renderPrograms();
  updateSeriesPanel();
}

function updateSeriesPanel() {
  const channel = currentProgramChannel();
  const available = Boolean(channel && channel.type !== 'weather');
  $('pg-series-load').disabled = !available;
  if (!available) {
    $('pg-series').disabled = true;
    $('pg-episodes-all').disabled = true;
    $('pg-episodes-add').disabled = true;
    $('pg-episodes').innerHTML = '<p class="muted">Choisissez une chaîne TV pour ajouter des épisodes.</p>';
    return;
  }
  $('pg-series').disabled = !seriesData.length;
  $('pg-episodes-all').disabled = !seriesData.length;
  $('pg-episodes-add').disabled = !seriesData.length;
}

function renderSeriesOptions() {
  const select = $('pg-series');
  const previous = select.value;
  select.innerHTML = seriesData.length
    ? seriesData.map((series) => `<option value="${esc(series.id)}">${esc(series.name)}${series.year ? ` · ${series.year}` : ''}</option>`).join('')
    : '<option value="">Aucune série trouvée</option>';
  if (seriesData.some((series) => series.id === previous)) select.value = previous;
  select.disabled = !seriesData.length;
}

async function loadSeriesEpisodes(seriesId) {
  const box = $('pg-episodes');
  if (!seriesId) {
    box.innerHTML = '<p class="muted">Choisissez une série.</p>';
    return;
  }
  box.innerHTML = '<p class="muted">Chargement des épisodes…</p>';
  try {
    const data = await api(`/api/jellyfin/series/${encodeURIComponent(seriesId)}/episodes`);
    const episodes = Array.isArray(data.episodes) ? data.episodes : [];
    if (!episodes.length) {
      box.innerHTML = '<p class="muted">Aucun épisode pour cette série.</p>';
      return;
    }
    box.innerHTML = episodes.map((episode) => {
      const season = Number.isFinite(episode.season) ? `S${String(episode.season).padStart(2, '0')}` : '';
      const number = Number.isFinite(episode.episode) ? `E${String(episode.episode).padStart(2, '0')}` : '';
      const code = [season, number].filter(Boolean).join(' ');
      return `<label class="episode-item">
        <input type="checkbox" value="${esc(episode.id)}">
        <img src="${esc(episode.image || '/assets/placeholder.svg')}" alt="" loading="lazy">
        <span class="episode-main"><span class="episode-title">${esc(episode.name)}</span><span class="episode-meta">${esc(code || 'Épisode')} · ${fmtDuration(episode.duration)}</span></span>
      </label>`;
    }).join('');
    $('pg-episodes-all').textContent = 'Tout cocher';
    $('pg-episodes-add').disabled = false;
  } catch (err) {
    box.innerHTML = '';
    toast(err.message, 'bad');
  }
}

async function loadJellyfinSeries() {
  const button = $('pg-series-load');
  button.disabled = true;
  button.textContent = 'Chargement…';
  try {
    const data = await api('/api/jellyfin/series');
    seriesData = Array.isArray(data.series) ? data.series : [];
    renderSeriesOptions();
    if (!seriesData.length) {
      $('pg-episodes').innerHTML = '<p class="muted">Aucune série trouvée sur ce serveur Jellyfin.</p>';
      return;
    }
    await loadSeriesEpisodes(seriesData[0].id);
    toast(`${seriesData.length} série${seriesData.length > 1 ? 's' : ''} chargée${seriesData.length > 1 ? 's' : ''}.`, 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  } finally {
    button.textContent = 'Charger les séries';
    updateSeriesPanel();
  }
}

$('pg-series-load').addEventListener('click', loadJellyfinSeries);
$('pg-series').addEventListener('change', () => loadSeriesEpisodes($('pg-series').value));

$('pg-episodes-all').addEventListener('click', () => {
  const checks = [...document.querySelectorAll('#pg-episodes input[type="checkbox"]')];
  if (!checks.length) return;
  const checkAll = checks.some((box) => !box.checked);
  checks.forEach((box) => { box.checked = checkAll; });
  $('pg-episodes-all').textContent = checkAll ? 'Tout décocher' : 'Tout cocher';
});

$('pg-episodes-add').addEventListener('click', async () => {
  const channel = currentProgramChannel();
  if (!channel || channel.type === 'weather') return toast('Choisissez une chaîne TV.', 'bad');
  const episodeIds = [...document.querySelectorAll('#pg-episodes input[type="checkbox"]:checked')]
    .map((box) => box.value);
  if (!episodeIds.length) return toast('Cochez au moins un épisode.', 'bad');
  const button = $('pg-episodes-add');
  button.disabled = true;
  try {
    const result = await api(`/api/channels/${channel.id}/episodes`, {
      method: 'POST',
      body: { episodeIds }
    });
    await loadState();
    toast(`${result.added} épisode${result.added > 1 ? 's' : ''} ajouté${result.added > 1 ? 's' : ''}${result.skipped ? ` · ${result.skipped} déjà présent(s)` : ''}.`, 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  } finally {
    button.disabled = false;
    updateSeriesPanel();
  }
});

$('pg-launch').addEventListener('click', () => launchChannel(currentProgramChannel()));

function updateProgramForm() {
  const channel = currentProgramChannel();
  const form = $('program-form');
  if (!channel) {
    form.querySelectorAll('input,select,button').forEach((el) => { el.disabled = true; });
    $('pg-launch').disabled = true;
    $('pg-mode-hint').textContent = 'Créez une chaîne TV pour ajouter des programmes.';
    $('program-list').innerHTML = '<p class="muted">Aucune chaîne.</p>';
    $('program-count').textContent = '';
    return;
  }
  form.querySelectorAll('input,select,button').forEach((el) => { el.disabled = false; });
  $('pg-launch').disabled = channel.type !== 'weather' && !channel.programs.length;
  if (channel.type === 'weather') {
    $('pg-mode-hint').textContent = 'Chaîne météo : diffusion en continu, aucun programme à ajouter.';
    $('pg-form-hint').textContent = 'La MétéoStar est diffusée en boucle en continu.';
    $('pg-title').disabled = true;
    $('pg-start').disabled = true;
    $('pg-duration').disabled = true;
    $('pg-kind').disabled = true;
    $('pg-media').disabled = true;
    form.querySelector('button[type="submit"]').disabled = true;
    $('pg-channel').disabled = false;
    return;
  }
  const sequence = channel.mode === 'sequence';
  $('pg-start').disabled = sequence;
  $('pg-start-field').style.opacity = sequence ? '0.5' : '1';
  $('pg-mode-hint').textContent = sequence
    ? `File ordonnée : ${channel.programs.length} programme(s), enchaînés automatiquement.`
    : `Grille horaire : ${channel.programs.length} programme(s).`;
  $('pg-form-hint').textContent = sequence
    ? 'Le programme est ajouté à la fin de la file. À la fin d’un média, le suivant démarre automatiquement. Pour une vidéo, la durée du média est utilisée.'
    : 'Le programme commence à l’heure dite, chaque jour coché.';
}

function renderPrograms() {
  const channel = currentProgramChannel();
  if (!channel) return;
  const list = $('program-list');
  $('program-count').textContent = `${channel.programs.length} programme${channel.programs.length > 1 ? 's' : ''}`;
  if (!channel.programs.length) {
    list.innerHTML = '<p class="muted">Aucun programme. Ajoutez un film ou une mire.</p>';
    return;
  }

  list.innerHTML = channel.programs.map((program, index) => {
    const media = mediaTitle(program.mediaId);
    const meta = channel.mode === 'sequence'
      ? `Position ${index + 1} · ${fmtDuration(program.duration)}`
      : `${program.start} · ${fmtDuration(program.duration)}`;
    return `<div class="program-item">
      <img class="poster" src="${esc(program.poster || channel.artUrl || '/assets/placeholder.svg')}" alt="">
      <div class="pi-main">
        <div class="pi-title">${esc(program.title)}</div>
        <div class="pi-meta">${esc(meta)} · ${esc(daysLabel(program.days))}</div>
        <div class="pi-meta">${program.kind === 'mire' ? 'Mire' : esc(media || 'Sans média')}</div>
      </div>
      <div class="pi-actions">
        <button class="btn ghost mini" data-move="up" data-id="${esc(program.id)}" ${index === 0 ? 'disabled' : ''} title="Monter">↑</button>
        <button class="btn ghost mini" data-move="down" data-id="${esc(program.id)}" ${index === channel.programs.length - 1 ? 'disabled' : ''} title="Descendre">↓</button>
        <button class="btn ghost mini" data-poster="${esc(program.id)}" title="Image du programme">Image</button>
        ${program.poster ? `<button class="btn ghost mini" data-unposter="${esc(program.id)}" title="Retirer l’image">Sans image</button>` : ''}
        <button class="btn danger ghost mini" data-del="${esc(program.id)}" title="Supprimer">✕</button>
      </div>
    </div>`;
  }).join('');

  list.querySelectorAll('[data-move]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api(`/api/channels/${channel.id}/programs/${button.dataset.id}/move`, {
          method: 'POST',
          body: { direction: button.dataset.move }
        });
        await loadState();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });

  list.querySelectorAll('[data-del]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('Supprimer ce programme ?')) return;
      try {
        await api(`/api/programs/${button.dataset.del}`, { method: 'DELETE' });
        await loadState();
        toast('Programme supprimé.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  });

  list.querySelectorAll('[data-poster]').forEach((button) => {
    button.addEventListener('click', () => {
      posterTarget = button.dataset.poster;
      $('poster-file').click();
    });
  });

  list.querySelectorAll('[data-unposter]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api(`/api/programs/${button.dataset.unposter}/poster`, { method: 'DELETE' });
        await loadState();
        toast('Image retirée.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

$('pg-channel').addEventListener('change', () => {
  programChannelId = $('pg-channel').value;
  updateProgramForm();
  renderPrograms();
  updateSeriesPanel();
});

$('pg-kind').addEventListener('change', () => {
  const mire = $('pg-kind').value === 'mire';
  $('pg-media').disabled = mire;
  $('pg-media').style.opacity = mire ? '0.5' : '1';
});

$('pg-media').addEventListener('change', () => {
  const media = app.media.find((m) => m.id === $('pg-media').value);
  if (media?.duration > 0) {
    $('pg-duration').value = Math.max(1, Math.round(media.duration / 60));
  }
  if (media && !$('pg-title').value.trim()) $('pg-title').value = media.title;
});

$('program-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const channel = currentProgramChannel();
  if (!channel) return;
  const days = [...document.querySelectorAll('.day-check:checked')].map((el) => Number(el.value));
  const kind = $('pg-kind').value;
  const body = {
    title: $('pg-title').value.trim(),
    start: $('pg-start').value || '20:00',
    duration: Math.max(1, Number($('pg-duration').value) || 60) * 60,
    days,
    kind,
    mediaId: kind === 'video' ? ($('pg-media').value || null) : null
  };
  try {
    await api(`/api/channels/${channel.id}/programs`, { method: 'POST', body });
    $('pg-title').value = '';
    await loadState();
    toast('Programme ajouté.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

$('poster-file').addEventListener('change', async () => {
  const file = $('poster-file').files?.[0];
  if (!file || !posterTarget) return;
  const form = new FormData();
  form.append('file', file);
  try {
    const res = await fetch(`/api/programs/${posterTarget}/poster`, { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Image refusée.');
    await loadState();
    toast('Image du programme mise à jour.', 'ok');
  } catch (err) {
    toast(err.message, 'bad');
  } finally {
    posterTarget = null;
    $('poster-file').value = '';
  }
});

/* ------------------------------------------------------------------ */
/* Médias                                                              */
/* ------------------------------------------------------------------ */

function renderMediaOptions() {
  const select = $('pg-media');
  const previous = select.value;
  select.innerHTML = '<option value="">Aucun média</option>' + app.media.map((m) =>
    `<option value="${esc(m.id)}">${esc(m.title)} · ${fmtDuration(m.duration)}</option>`
  ).join('');
  if (previous && app.media.some((m) => m.id === previous)) select.value = previous;
}

function renderMedia() {
  $('media-count').textContent = `${app.media.length} média${app.media.length > 1 ? 's' : ''}`;
  const list = $('media-list');
  if (!app.media.length) {
    list.innerHTML = '<p class="muted">Aucun film. Téléversez une vidéo ou importez depuis Jellyfin.</p>';
    return;
  }
  list.innerHTML = app.media.map((media) => `<div class="media-item">
    <span class="mi-icon">▶</span>
    <div class="mi-main">
      <div class="mi-title">${esc(media.title)}</div>
      <div class="mi-meta">${fmtDuration(media.duration)} · ${fmtSize(media.size)} · ${media.source === 'jellyfin' ? 'Jellyfin' : 'Fichier'}</div>
    </div>
    <button class="btn danger ghost mini" data-del-media="${esc(media.id)}">Supprimer</button>
  </div>`).join('');

  list.querySelectorAll('[data-del-media]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('Supprimer ce média ? Les programmes liés resteront sans fichier.')) return;
      try {
        await api(`/api/media/${button.dataset.delMedia}`, { method: 'DELETE' });
        await loadState();
        toast('Média supprimé.', 'ok');
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

$('media-file').addEventListener('change', () => {
  droppedFile = null;
  const file = $('media-file').files?.[0];
  if (file) {
    $('upload-label').textContent = `${file.name} · ${fmtSize(file.size)}`;
    if (!$('media-title').value.trim()) {
      $('media-title').value = file.name.replace(/\.[^.]+$/, '');
    }
  }
});

const dropzone = $('dropzone');
dropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropzone.classList.add('drag');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropzone.classList.remove('drag');
  const file = event.dataTransfer?.files?.[0];
  if (!file) return;
  droppedFile = file;
  $('upload-label').textContent = `${file.name} · ${fmtSize(file.size)}`;
  if (!$('media-title').value.trim()) $('media-title').value = file.name.replace(/\.[^.]+$/, '');
});

$('media-upload').addEventListener('click', () => {
  const file = droppedFile || $('media-file').files?.[0];
  if (!file) return toast('Choisissez un fichier vidéo.', 'bad');
  const form = new FormData();
  form.append('title', $('media-title').value.trim());
  form.append('file', file);

  const xhr = new XMLHttpRequest();
  const progress = $('upload-progress');
  progress.hidden = false;
  progress.querySelector('i').style.width = '0%';
  $('upload-label').textContent = 'Téléversement…';
  $('media-upload').disabled = true;

  xhr.upload.onprogress = (event) => {
    if (!event.lengthComputable) return;
    progress.querySelector('i').style.width = `${Math.round((event.loaded / event.total) * 100)}%`;
  };
  xhr.onload = async () => {
    $('media-upload').disabled = false;
    progress.hidden = true;
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 200 && xhr.status < 300) {
      $('upload-label').textContent = 'Ajouté.';
      $('media-title').value = '';
      $('media-file').value = '';
      droppedFile = null;
      await loadState();
      toast('Média ajouté à la médiathèque.', 'ok');
    } else {
      $('upload-label').textContent = '';
      toast(data.error || `Échec (${xhr.status}).`, 'bad');
    }
  };
  xhr.onerror = () => {
    $('media-upload').disabled = false;
    progress.hidden = true;
    $('upload-label').textContent = '';
    toast('Téléversement interrompu.', 'bad');
  };
  xhr.open('POST', '/api/media');
  xhr.send(form);
});

/* ------------------------------------------------------------------ */
/* OBS / VLC                                                           */
/* ------------------------------------------------------------------ */

function obsChannels() {
  return app.channels.filter((channel) => channel.type !== 'weather');
}

function obsChannel() {
  return obsChannels().find((channel) => channel.id === obsChannelId) || null;
}

function renderObsChannels() {
  const select = $('obs-channel');
  const channels = obsChannels();
  const previous = obsChannelId;
  select.innerHTML = channels.length
    ? channels.map((channel) => `<option value="${esc(channel.id)}">${channel.number} · ${esc(channel.name)}</option>`).join('')
    : '<option value="">Aucune chaîne TV</option>';
  if (previous && channels.some((channel) => channel.id === previous)) select.value = previous;
  else obsChannelId = channels[0]?.id || null;
  if (obsChannelId) select.value = obsChannelId;

  const m3u = obsChannelId ? `${location.origin}/api/channels/${obsChannelId}/playlist.m3u?encode=vlc` : '';
  $('obs-m3u-url').value = m3u;
  $('obs-m3u').disabled = !obsChannelId;
  $('obs-m3u-amd').disabled = !obsChannelId;
  $('obs-upload').disabled = !obsChannelId;
  $('obs-file').disabled = !obsChannelId;
}

function renderObsMedia() {
  const channel = obsChannel();
  const list = $('obs-media');
  $('obs-media-count').textContent = `${app.media.length} média${app.media.length > 1 ? 's' : ''} disponible${app.media.length > 1 ? 's' : ''}`;
  if (!app.media.length) {
    list.innerHTML = '<p class="muted">Aucun média. Téléversez un fichier ou importez-le depuis Jellyfin.</p>';
    return;
  }
  const used = new Set((channel?.programs || []).map((program) => program.mediaId).filter(Boolean));
  list.innerHTML = app.media.map((media) => `<div class="obs-media-item">
    <span class="omi-icon">▶</span>
    <div class="omi-main"><strong>${esc(media.title)}</strong><span>${fmtDuration(media.duration)} · ${media.source === 'jellyfin' ? 'Jellyfin' : 'Fichier'}</span></div>
    <button class="btn ghost mini" data-obs-add="${esc(media.id)}" ${used.has(media.id) || !channel ? 'disabled' : ''}>Ajouter</button>
  </div>`).join('');
  list.querySelectorAll('[data-obs-add]').forEach((button) => {
    button.addEventListener('click', () => addObsMedia(button.dataset.obsAdd));
  });
}

function selectObsMedia(mediaId, program = null) {
  const media = app.media.find((item) => item.id === mediaId);
  const video = $('obs-video');
  if (!media) {
    video.removeAttribute('src');
    video.load();
    $('obs-empty').hidden = false;
    $('obs-now').textContent = 'Aucun média sélectionné.';
    $('obs-preview-play').disabled = true;
    return;
  }
  obsMediaId = mediaId;
  video.src = media.needsRemux && media.playUrl
    ? `${media.playUrl}?offset=0`
    : media.streamUrl || (media.source === 'jellyfin' ? `/api/jellyfin/stream/${encodeURIComponent(media.jellyfinId)}` : `/stream/${media.id}`);
  video.load();
  $('obs-empty').hidden = true;
  const channel = obsChannel();
  const index = (channel?.programs || []).findIndex((item) => item.mediaId === mediaId);
  $('obs-now').textContent = `${program?.title || media.title}${index >= 0 ? ` · position ${index + 1}` : ''}`;
  $('obs-preview-play').disabled = false;
  video.play().catch(() => {});
}

function renderObsPlaylist() {
  const channel = obsChannel();
  const list = $('obs-list');
  if (!channel) {
    $('obs-playlist-count').textContent = 'Créez une chaîne TV.';
    list.innerHTML = '<p class="muted">Aucune chaîne TV. Créez-en une dans l’onglet Chaînes.</p>';
    return;
  }
  const programs = channel.programs || [];
  const hasMedia = programs.some((program) => program.mediaId);
  $('obs-m3u').disabled = !hasMedia;
  $('obs-m3u-amd').disabled = !hasMedia;
  $('obs-playlist-count').textContent = `${programs.length} média${programs.length > 1 ? 's' : ''} · ${channel.mode === 'sequence' ? 'file ordonnée' : 'grille horaire'}`;
  if (!programs.length) {
    list.innerHTML = '<p class="muted">Playlist vide. Ajoutez un média ci-contre.</p>';
    return;
  }
  list.innerHTML = programs.map((program, index) => `<div class="program-item obs-program${program.mediaId === obsMediaId ? ' selected' : ''}" data-obs-play="${esc(program.id)}">
    <span class="pi-index">${index + 1}</span>
    <img class="poster" src="${esc(program.poster || channel.artUrl || '/assets/placeholder.svg')}" alt="">
    <div class="pi-main">
      <div class="pi-title">${esc(program.title)}</div>
      <div class="pi-meta">${esc(mediaTitle(program.mediaId) || 'Média manquant')} · ${fmtDuration(program.duration)}</div>
    </div>
    <div class="pi-actions">
      <button class="btn ghost mini" data-obs-move="up" data-id="${esc(program.id)}" ${index === 0 ? 'disabled' : ''} title="Monter">↑</button>
      <button class="btn ghost mini" data-obs-move="down" data-id="${esc(program.id)}" ${index === programs.length - 1 ? 'disabled' : ''} title="Descendre">↓</button>
      <button class="btn danger ghost mini" data-obs-del="${esc(program.id)}" title="Retirer">✕</button>
    </div>
  </div>`).join('');

  list.querySelectorAll('[data-obs-play]').forEach((item) => {
    item.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      const program = programs.find((entry) => entry.id === item.dataset.obsPlay);
      if (program?.mediaId) selectObsMedia(program.mediaId, program);
    });
  });
  list.querySelectorAll('[data-obs-move]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api(`/api/channels/${channel.id}/programs/${button.dataset.id}/move`, { method: 'POST', body: { direction: button.dataset.obsMove } });
        await loadState();
        renderObs();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
  list.querySelectorAll('[data-obs-del]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('Retirer ce média de la playlist ?')) return;
      try {
        await api(`/api/programs/${button.dataset.obsDel}`, { method: 'DELETE' });
        await loadState();
        renderObs();
      } catch (err) { toast(err.message, 'bad'); }
    });
  });
}

function renderObs() {
  renderObsChannels();
  renderObsMedia();
  renderObsPlaylist();
}

async function addObsMedia(mediaId) {
  const channel = obsChannel();
  const media = app.media.find((item) => item.id === mediaId);
  if (!channel) return toast('Créez d’abord une chaîne TV.', 'bad');
  if (!media) return toast('Média introuvable.', 'bad');
  try {
    if (channel.mode !== 'sequence') {
      await api(`/api/channels/${channel.id}`, { method: 'PATCH', body: { mode: 'sequence' } });
    }
    await api(`/api/channels/${channel.id}/programs`, {
      method: 'POST',
      body: {
        title: media.title,
        start: '00:00',
        duration: Math.max(1, Math.round(media.duration || 3600)),
        days: [0, 1, 2, 3, 4, 5, 6],
        kind: 'video',
        mediaId: media.id
      }
    });
    obsMediaId = media.id;
    await loadState();
    renderObs();
    selectObsMedia(media.id);
    toast('Média ajouté à la playlist OBS.', 'ok');
  } catch (err) { toast(err.message, 'bad'); }
}

$('obs-channel').addEventListener('change', () => {
  obsChannelId = $('obs-channel').value || null;
  obsMediaId = null;
  renderObs();
});

$('obs-file').addEventListener('change', () => {
  obsFile = $('obs-file').files?.[0] || null;
  $('obs-upload-label').textContent = obsFile ? `${obsFile.name} · ${fmtSize(obsFile.size)}` : '';
  if (obsFile && !$('obs-upload-title').value.trim()) $('obs-upload-title').value = obsFile.name.replace(/\.[^.]+$/, '');
});

const obsDropzone = $('obs-dropzone');
obsDropzone.addEventListener('dragover', (event) => { event.preventDefault(); obsDropzone.classList.add('drag'); });
obsDropzone.addEventListener('dragleave', () => obsDropzone.classList.remove('drag'));
obsDropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  obsDropzone.classList.remove('drag');
  obsFile = event.dataTransfer?.files?.[0] || null;
  if (obsFile) {
    $('obs-upload-label').textContent = `${obsFile.name} · ${fmtSize(obsFile.size)}`;
    if (!$('obs-upload-title').value.trim()) $('obs-upload-title').value = obsFile.name.replace(/\.[^.]+$/, '');
  }
});

$('obs-upload').addEventListener('click', () => {
  if (!obsChannel()) return toast('Créez d’abord une chaîne TV.', 'bad');
  if (!obsFile) return toast('Choisissez une vidéo.', 'bad');
  const form = new FormData();
  form.append('title', $('obs-upload-title').value.trim() || obsFile.name);
  form.append('file', obsFile);
  const progress = $('obs-progress');
  progress.hidden = false;
  progress.querySelector('i').style.width = '0%';
  $('obs-upload').disabled = true;
  $('obs-upload-label').textContent = 'Téléversement…';
  const xhr = new XMLHttpRequest();
  xhr.upload.onprogress = (event) => {
    if (event.lengthComputable) progress.querySelector('i').style.width = `${Math.round((event.loaded / event.total) * 100)}%`;
  };
  xhr.onload = async () => {
    $('obs-upload').disabled = false;
    progress.hidden = true;
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 200 && xhr.status < 300 && data.media?.id) {
      $('obs-file').value = '';
      $('obs-upload-title').value = '';
      $('obs-upload-label').textContent = 'Ajouté.';
      obsFile = null;
      await loadState();
      await addObsMedia(data.media.id);
    } else {
      $('obs-upload-label').textContent = '';
      toast(data.error || `Échec (${xhr.status}).`, 'bad');
    }
  };
  xhr.onerror = () => {
    $('obs-upload').disabled = false;
    progress.hidden = true;
    $('obs-upload-label').textContent = '';
    toast('Téléversement interrompu.', 'bad');
  };
  xhr.open('POST', '/api/media');
  xhr.send(form);
});

$('obs-m3u').addEventListener('click', () => {
  if (obsChannelId) location.href = `/api/channels/${obsChannelId}/playlist.m3u?encode=vlc`;
});

$('obs-m3u-amd').addEventListener('click', () => {
  if (obsChannelId) location.href = `/api/channels/${obsChannelId}/playlist.m3u?encode=amd`;
});

$('obs-copy').addEventListener('click', async () => {
  const value = $('obs-m3u-url').value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast('URL M3U copiée.', 'ok');
  } catch {
    $('obs-m3u-url').select();
    document.execCommand('copy');
    toast('URL M3U copiée.', 'ok');
  }
});

$('obs-preview-play').addEventListener('click', () => {
  $('obs-video').play().catch(() => toast('Lecture impossible.', 'bad'));
});

$('obs-video').addEventListener('error', () => {
  if (!$('obs-video').getAttribute('src')) return;
  toast('Impossible de lire ce média dans l’aperçu.', 'bad');
});

/* ------------------------------------------------------------------ */
/* Jellyfin                                                            */
/* ------------------------------------------------------------------ */

function fillJellyfinFields() {
  const settings = app.settings;
  $('jf-url').value = settings.jellyfinUrl || '';
  $('jf-key').value = '';
  $('jf-key').placeholder = settings.jellyfinKeySet ? 'Clé enregistrée — laisser vide' : 'Clé API Jellyfin';
  $('jf-user').value = settings.jellyfinUser || '';
  $('jf-pass').value = '';
  $('jf-pass').placeholder = settings.jellyfinPassSet ? 'Mot de passe enregistré — laisser vide' : 'Mot de passe Jellyfin';
}

async function saveJellyfin() {
  const body = {
    jellyfinUrl: $('jf-url').value.trim(),
    jellyfinUser: $('jf-user').value.trim()
  };
  const key = $('jf-key').value.trim();
  if (key) body.jellyfinKey = key;
  const pass = $('jf-pass').value;
  if (pass) body.jellyfinPass = pass;
  try {
    await api('/api/settings', { method: 'PATCH', body });
    await loadState();
    toast('Connexion Jellyfin enregistrée.', 'ok');
  } catch (err) { toast(err.message, 'bad'); }
}

async function testJellyfin() {
  const pill = $('jf-status');
  pill.textContent = 'Test…';
  pill.className = 'status-pill';
  const typedKey = Boolean($('jf-key').value.trim());
  const body = {
    jellyfinUrl: $('jf-url').value.trim(),
    jellyfinUser: $('jf-user').value.trim()
  };
  const key = $('jf-key').value.trim();
  if (key) body.jellyfinKey = key;
  const pass = $('jf-pass').value;
  if (pass) body.jellyfinPass = pass;
  try {
    const status = await api('/api/jellyfin/test', { method: 'POST', body });
    if (status.reachable && status.keyValid) {
      pill.textContent = `Connecté · ${status.serverName || 'Jellyfin'}`;
      pill.className = 'status-pill ok';
      toast(`Jellyfin ${status.version || ''} répond.${typedKey ? ' Cliquez sur Enregistrer pour garder la clé.' : ''}`, 'ok');
    } else if (status.configured && status.reachable) {
      pill.textContent = 'Clé refusée';
      pill.className = 'status-pill bad';
      toast(status.error || 'La clé API Jellyfin est refusée.', 'bad');
    } else {
      pill.textContent = status.configured ? 'Injoignable' : 'Non configuré';
      pill.className = 'status-pill bad';
      toast(status.error || 'Jellyfin non configuré.', 'bad');
    }
  } catch (err) {
    pill.textContent = 'Erreur';
    pill.className = 'status-pill bad';
    toast(err.message, 'bad');
  }
}

async function loadJellyfinItems() {
  const box = $('jf-items');
  box.innerHTML = '<p class="muted">Chargement…</p>';
  try {
    const data = await api('/api/jellyfin/items');
    if (!data.items?.length) {
      box.innerHTML = '<p class="muted">Aucun film trouvé sur ce serveur.</p>';
      return;
    }
    box.innerHTML = data.items.map((item) => `<div class="jf-item">
      <img src="${esc(item.image || '/assets/placeholder.svg')}" alt="" loading="lazy">
      <div class="name">${esc(item.name)}</div>
      <div class="meta">${item.year || ''} · ${fmtDuration(item.duration)}</div>
      <button class="btn ghost mini" data-import="${esc(item.id)}">Importer</button>
    </div>`).join('');
    box.querySelectorAll('[data-import]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api('/api/jellyfin/import', { method: 'POST', body: { itemId: button.dataset.import } });
          await loadState();
          toast('Média importé.', 'ok');
        } catch (err) {
          button.disabled = false;
          toast(err.message, 'bad');
        }
      });
    });
  } catch (err) {
    box.innerHTML = '';
    toast(err.message, 'bad');
  }
}

$('jf-save').addEventListener('click', saveJellyfin);
$('jf-test').addEventListener('click', testJellyfin);
$('jf-load').addEventListener('click', loadJellyfinItems);

/* ------------------------------------------------------------------ */
/* Météo                                                               */
/* ------------------------------------------------------------------ */

function weatherQueryUrl() {
  const query = ($('ws-query').value || '').trim().replace(/^\?/, '');
  const params = new URLSearchParams(query);
  params.set('kiosk', 'true');
  params.set('settings-wide-checkbox', 'false');
  params.set('retrotv-static', '1');
  params.set('retrotv-center', $('ws-center').checked ? '1' : '0');
  return `/ws4kp/?${params.toString()}`;
}

function loadWeatherPreview() {
  const query = $('ws-query').value.trim();
  if (!query) return;
  const url = weatherQueryUrl();
  $('ws-frame').classList.add('ratio-4x3');
  if ($('ws-frame').getAttribute('src') !== url) $('ws-frame').src = url;
  $('ws-open').href = url;
}

const MUSIC_TRACK_ORDER = ['weatherstar', 'piano', 'jazz', 'cristal'];

function weatherChannelList() {
  return (app.channels || []).filter((channel) => channel.type === 'weather');
}

function musicTrackLabel(track) {
  const option = [...$('ed-weather-track').options].find((item) => item.value === track);
  return option ? option.textContent.trim() : 'WeatherStar · douce';
}

function updateMusicControls() {
  const channels = weatherChannelList();
  const enabled = app.settings?.weatherMusic !== false;
  $('ws-music-stop').disabled = !enabled;
  $('ws-music-stop').textContent = enabled ? 'Couper la musique' : 'Musique coupée';
  $('ws-music-next').disabled = !channels.length;
  $('ws-music-current').textContent = channels.length
    ? `Piste actuelle : ${musicTrackLabel(channels[0].weatherMusicTrack || 'weatherstar')}`
    : 'Aucune chaîne météo.';
}

$('ws-music-stop').addEventListener('click', async () => {
  if (app.settings.weatherMusic === false) return;
  try {
    await api('/api/settings', { method: 'PATCH', body: { weatherMusic: false } });
    app.settings.weatherMusic = false;
    $('ws-music').checked = false;
    updateMusicControls();
    toast('Musique météo coupée sur le lecteur.', 'ok');
  } catch (err) { toast(err.message, 'bad'); }
});

$('ws-music-next').addEventListener('click', async () => {
  const channels = weatherChannelList();
  if (!channels.length) return;
  const current = channels[0].weatherMusicTrack || 'weatherstar';
  const next = MUSIC_TRACK_ORDER[(MUSIC_TRACK_ORDER.indexOf(current) + 1) % MUSIC_TRACK_ORDER.length] || 'weatherstar';
  try {
    for (const channel of channels) {
      await api(`/api/channels/${channel.id}`, { method: 'PATCH', body: { weatherMusicTrack: next } });
      channel.weatherMusicTrack = next;
    }
    if (selectedChannel()?.type === 'weather') $('ed-weather-track').value = next;
    updateMusicControls();
    toast(`Piste suivante : ${musicTrackLabel(next)}.`, 'ok');
  } catch (err) { toast(err.message, 'bad'); }
});

async function searchCity() {
  const q = $('ws-city').value.trim();
  if (q.length < 2) return toast('Entrez au moins deux lettres.', 'bad');
  const box = $('ws-city-results');
  box.innerHTML = '<p class="muted">Recherche…</p>';
  $('ws-search').disabled = true;
  try {
    const data = await api(`/api/ws4kp/geocode?q=${encodeURIComponent(q)}`);
    cityResults = data.results || [];
    if (!cityResults.length) {
      box.innerHTML = '<p class="muted">Aucune ville trouvée.</p>';
      return;
    }
    box.innerHTML = cityResults.map((city, index) => `<div class="city-result">
      <div class="cr-main"><div class="cr-name">${esc(city.name)}</div><div class="cr-region">${esc(city.region || '')}${city.countryName ? ` · ${esc(city.countryName)}` : ''}</div></div>
      <button class="btn ghost mini" data-city="${index}">Utiliser</button>
    </div>`).join('');
    box.querySelectorAll('[data-city]').forEach((button) => {
      button.addEventListener('click', () => useCity(Number(button.dataset.city)));
    });
  } catch (err) {
    box.innerHTML = '';
    toast(err.message, 'bad');
  } finally {
    $('ws-search').disabled = false;
  }
}

async function useCity(index) {
  const city = cityResults[index];
  if (!city) return;
  const label = `${city.name}${city.region ? `, ${city.region}` : ''}`;
  const params = new URLSearchParams();
  params.set('latLonQuery', label);
  params.set('latLon', JSON.stringify({ lat: city.latitude, lon: city.longitude }));
  params.set('settings-kiosk-checkbox', 'true');
  params.set('settings-wide-checkbox', 'false');
  params.set('settings-temperatureUnits-select', '1');
  params.set('settings-hoursFormat-select', '2');
  params.set('settings-hideWebamp-checkbox', 'true');

  $('ws-query').value = params.toString();
  $('ws-city-results').innerHTML = '';
  try {
    await api('/api/settings', { method: 'PATCH', body: { ws4kpQuery: $('ws-query').value } });
    app.settings.ws4kpQuery = $('ws-query').value;
    loadWeatherPreview();
    toast(`Météo réglée sur ${city.name}.`, 'ok');
  } catch (err) { toast(err.message, 'bad'); }
}

$('ws-search').addEventListener('click', searchCity);
$('ws-city').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); searchCity(); }
});

$('ws-save').addEventListener('click', async () => {
  try {
    const body = {
      ws4kpQuery: $('ws-query').value.trim(),
      weatherMusic: $('ws-music').checked,
      weatherCenterLogo: $('ws-center').checked
    };
    await api('/api/settings', { method: 'PATCH', body });
    Object.assign(app.settings, body);
    updateMusicControls();
    loadWeatherPreview();
    toast('Météo enregistrée.', 'ok');
  } catch (err) { toast(err.message, 'bad'); }
});

$('ws-center').addEventListener('change', loadWeatherPreview);

$('ws-music').addEventListener('change', async () => {
  try {
    await api('/api/settings', { method: 'PATCH', body: { weatherMusic: $('ws-music').checked } });
    app.settings.weatherMusic = $('ws-music').checked;
    updateMusicControls();
    toast($('ws-music').checked ? 'Musique météo activée par défaut.' : 'Musique météo coupée par défaut.', 'ok');
  } catch (err) { toast(err.message, 'bad'); }
});

$('ws-refresh').addEventListener('click', () => {
  $('ws-frame').src = 'about:blank';
  setTimeout(loadWeatherPreview, 120);
});

/* ------------------------------------------------------------------ */
/* Réglages                                                            */
/* ------------------------------------------------------------------ */

async function checkEncoder(test = false) {
  const status = $('amd-status');
  if (!status) return;
  status.textContent = test ? 'Test ffmpeg / AMD…' : 'Détection…';
  try {
    const data = await api(`/api/encoder/status${test ? '?test=1' : ''}`);
    if (!data.available) {
      status.textContent = data.error || 'AMD non détecté.';
      return;
    }
    status.textContent = `ffmpeg ${data.version || ''} · ${data.selected === 'h264_vaapi' ? 'VAAPI' : 'AMF'} disponible${data.tested ? (data.testOk ? ' · test réussi' : ' · test échoué') : ''}${data.error ? ` · ${data.error}` : ''}`;
  } catch (err) {
    status.textContent = err.message;
  }
}

$('amd-test').addEventListener('click', () => checkEncoder(true));

function fillSettings() {
  const s = app.settings;
  $('set-site').value = s.siteName || 'R.Net';
  $('set-receiver').value = s.receiverName || 'R.Net TV';
  $('set-timezone').value = s.timezone || 'Europe/Paris';
  $('set-ws-url').value = s.ws4kpUrl || '';
  $('set-ws-french').checked = s.ws4kpFrench !== false;
  $('set-jf-url').value = s.jellyfinUrl || '';
  $('set-jf-key').value = '';
  $('set-jf-key').placeholder = s.jellyfinKeySet ? 'Clé enregistrée — laisser vide' : 'Laisser vide pour conserver';
  $('set-jf-user').value = s.jellyfinUser || '';
  $('set-jf-pass').value = '';
  $('set-jf-pass').placeholder = s.jellyfinPassSet ? 'Mot de passe enregistré — laisser vide' : 'Laisser vide pour conserver';
  $('set-ffmpeg').value = s.ffmpegPath || 'ffmpeg';
  $('set-amd-encoder').value = s.amdEncoder || 'h264_amf';
  $('set-amd-device').value = s.amdDevice || '/dev/dri/renderD128';
  $('set-amd-bitrate').value = s.amdBitrate || 6000;
  $('ws-music').checked = s.weatherMusic !== false;
  $('ws-center').checked = s.weatherCenterLogo !== false;
}

$('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const body = {
    siteName: $('set-site').value.trim(),
    receiverName: $('set-receiver').value.trim(),
    timezone: $('set-timezone').value,
    ws4kpUrl: $('set-ws-url').value.trim(),
    ws4kpFrench: $('set-ws-french').checked,
    weatherMusic: $('ws-music').checked,
    weatherCenterLogo: $('ws-center').checked,
    jellyfinUrl: $('set-jf-url').value.trim(),
    jellyfinUser: $('set-jf-user').value.trim(),
    ffmpegPath: $('set-ffmpeg').value.trim() || 'ffmpeg',
    amdEncoder: $('set-amd-encoder').value,
    amdDevice: $('set-amd-device').value.trim() || '/dev/dri/renderD128',
    amdBitrate: Number($('set-amd-bitrate').value) || 6000
  };
  const key = $('set-jf-key').value.trim();
  if (key) body.jellyfinKey = key;
  const pass = $('set-jf-pass').value;
  if (pass) body.jellyfinPass = pass;
  try {
    await api('/api/settings', { method: 'PATCH', body });
    $('settings-status').textContent = 'Enregistré.';
    await loadState();
    toast('Réglages enregistrés.', 'ok');
  } catch (err) {
    $('settings-status').textContent = '';
    toast(err.message, 'bad');
  }
});

/* ------------------------------------------------------------------ */
/* Chargement                                                          */
/* ------------------------------------------------------------------ */

async function loadState() {
  try {
    const data = await api('/api/state');
    app = { channels: data.channels || [], media: data.media || [], settings: data.settings || {} };
    if (!app.channels.some((c) => c.id === selectedChannelId)) {
      selectedChannelId = app.channels[0]?.id || null;
    }
      if (!app.channels.some((c) => c.id === programChannelId)) {
      programChannelId = app.channels.find((c) => c.type !== 'weather')?.id || app.channels[0]?.id || null;
    }

    $('studio-status').textContent = `En ligne · ${app.channels.length} chaîne${app.channels.length > 1 ? 's' : ''}`;
    $('studio-status').className = 'status-pill ok';

    renderChannelList();
    if (selectedChannelId) selectChannel(selectedChannelId);
    else {
      $('channel-form').hidden = true;
      $('channel-empty').hidden = false;
    }
    renderProgramChannels();
    renderMediaOptions();
    renderMedia();
    renderObs();
    fillJellyfinFields();
    fillSettings();
    updateMusicControls();
    if (!$('ws-query').value) $('ws-query').value = app.settings.ws4kpQuery || '';
    if ($('tab-weather').classList.contains('active')) loadWeatherPreview();
    document.title = `${app.settings.siteName || 'R.Net'} Régie — RetroTV`;
  } catch (err) {
    $('studio-status').textContent = 'Hors ligne';
    $('studio-status').className = 'status-pill bad';
    toast(`Serveur injoignable : ${err.message}`, 'bad');
  }
}

/* Démarrage */
const initialTab = location.hash.replace('#', '') || 'channels';
showTab(initialTab);
loadState().then(() => {
  const settings = app.settings;
  if (settings.jellyfinUrl || settings.jellyfinKeySet) testJellyfin();
});

window.addEventListener('hashchange', () => showTab(location.hash.replace('#', '')));
