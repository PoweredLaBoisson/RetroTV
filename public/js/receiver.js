const PAGE_SIZE = 20;
const $ = (id) => document.getElementById(id);

if (new URLSearchParams(location.search).get('tv') === '1') {
  document.body.classList.add('tv-mode');
}

const state = {
  channels: [],
  settings: {},
  media: [],
  page: 0,
  focus: 0,
  loaded: false
};

const player = {
  channel: null,
  videoTimer: null,
  hideTimer: null,
  transitionTimer: null,
  transitionToken: 0,
  syncInFlight: false,
  remux: false,
  remuxFallback: false,
  startedAt: 0,
  offset: 0,
  duration: 0,
  ad: null,
  adBreaks: [],
  adIndex: 0,
  adTimer: null
};

const music = {
  ctx: null,
  master: null,
  timer: null,
  playing: false,
  channelId: null,
  track: null
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function timezone() {
  return state.settings.timezone || 'Europe/Paris';
}

function hhmm(iso) {
  if (!iso) return '--:--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: timezone()
  }).format(date);
}

function clockText() {
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: timezone()
  }).format(new Date());
}

function dateText() {
  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: timezone()
  }).format(new Date()).replaceAll('.', '').toUpperCase();
}

function pages() {
  return Math.max(1, Math.ceil(state.channels.length / PAGE_SIZE));
}

function channelAt(index) {
  return state.channels[index] || null;
}

function currentChannel() {
  return channelAt(state.focus);
}

function pageChannels() {
  return state.channels.slice(state.page * PAGE_SIZE, state.page * PAGE_SIZE + PAGE_SIZE);
}

function tuneText(channel) {
  if (!channel) return '';
  const playing = channel.playing || {};
  if (channel.type === 'weather') return 'Météo en continu';
  if (playing.isFiller) {
    return channel.next ? `À suivre à ${hhmm(channel.next.start)}` : 'Mire technique';
  }
  return `${hhmm(playing.start)} – ${hhmm(playing.end)}`;
}

function artOf(channel) {
  return channel.playing?.poster || channel.artUrl || '/assets/placeholder.svg';
}

const LOGO_POSITIONS = ['top-left', 'top-center', 'top-right', 'middle-left', 'center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right'];

function musicAllowed(channel) {
  return Boolean(channel && channel.type === 'weather'
    && channel.weatherMusic !== false
    && state.settings.weatherMusic !== false);
}

function weatherAspectOf(channel) {
  return channel?.weatherAspect === '16:9' ? '16:9' : '4:3';
}

/* ------------------------------------------------------------------ */
/* Rendu                                                               */
/* ------------------------------------------------------------------ */

function renderGrid() {
  const grid = $('grid');
  const list = pageChannels();
  grid.classList.toggle('single', list.length === 1);

  grid.innerHTML = list.length
    ? list.map((channel, i) => {
      const index = state.page * PAGE_SIZE + i;
      const focused = index === state.focus;
      return `<button class="tile${focused ? ' focused' : ''}" data-id="${esc(channel.id)}" data-index="${index}" tabindex="${focused ? '0' : '-1'}" aria-label="${esc(channel.name)} numéro ${channel.number}">
        <img class="thumb" src="${esc(artOf(channel))}" alt="" loading="${index < 10 ? 'eager' : 'lazy'}">
        ${channel.type === 'weather' ? `<span class="weather-tag">MÉTÉO ${weatherAspectOf(channel)}</span>` : ''}
        <span class="label"><span class="name">${esc(channel.name)}</span><span class="number">${channel.number}</span></span>
      </button>`;
    }).join('')
    : '<div class="empty-page">Aucune chaîne. Ouvrez la régie pour en créer une.</div>';

  for (const img of grid.querySelectorAll('img.thumb')) {
    img.addEventListener('error', () => {
      if (!img.src.endsWith('/assets/placeholder.svg')) img.src = '/assets/placeholder.svg';
    }, { once: true });
  }

  for (const button of grid.querySelectorAll('.tile')) {
    button.addEventListener('click', () => {
      const index = Number(button.dataset.index);
      setFocus(index);
      openChannel(currentChannel());
    });
    button.addEventListener('mouseenter', () => {
      const index = Number(button.dataset.index);
      if (index !== state.focus) setFocus(index, { keepPage: true });
    });
  }

  $('page-prev').disabled = state.page <= 0;
  $('page-next').disabled = state.page >= pages() - 1;

  const dots = $('page-dots');
  dots.innerHTML = Array.from({ length: pages() }, (_, i) =>
    `<button class="dot${i === state.page ? ' active' : ''}" data-page="${i}" aria-label="Page ${i + 1}"></button>`
  ).join('');
  for (const dot of dots.querySelectorAll('.dot')) {
    dot.addEventListener('click', () => {
      state.page = Number(dot.dataset.page);
      state.focus = Math.min(state.focus, state.channels.length - 1);
      render();
    });
  }

  const focused = grid.querySelector('.tile.focused');
  focused?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateTuneBar() {
  const channel = currentChannel();
  const bar = $('tune-bar');
  if (!channel) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  $('tb-art').src = artOf(channel);
  $('tb-number').textContent = channel.number;
  $('tb-name').textContent = channel.name;
  $('tb-now').textContent = channel.playing?.title || 'Mire technique';
  const next = channel.next
    ? channel.next.start
      ? `À suivre ${hhmm(channel.next.start)} · ${channel.next.title}`
      : `À suivre · ${channel.next.title}`
    : tuneText(channel);
  $('tb-next').textContent = next;
  const progress = Math.round(Math.max(0, Math.min(1, Number(channel.playing?.progress) || 0)) * 100);
  $('tb-progress').style.width = `${progress}%`;
}

function layoutGrid() {
  const grid = $('grid');
  const stage = document.querySelector('.stage');
  if (!grid || !stage) return;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;
  const cols = 5;
  const rows = 4;
  const gap = width < 900 ? 8 : 12;
  const label = height < 500 ? 20 : height < 650 ? 24 : 30;
  const availW = Math.max(240, width - 80);
  const availH = Math.max(120, height - 16);
  const maxTileW = (availW - (cols - 1) * gap) / cols;
  const tileWByHeight = (((availH - (rows - 1) * gap) / rows) - label) * (16 / 9);
  const tileW = Math.max(54, Math.min(maxTileW, tileWByHeight, 330));
  grid.style.setProperty('--tile-width', `${Math.floor(tileW)}px`);
  grid.style.setProperty('--thumb-height', `${Math.floor(tileW * 9 / 16)}px`);
  grid.style.setProperty('--label-height', `${label}px`);
  grid.style.setProperty('--gap', `${gap}px`);
}

function render() {
  state.page = Math.max(0, Math.min(pages() - 1, state.page));
  state.focus = Math.max(0, Math.min(state.channels.length - 1, state.focus));
  renderGrid();
  updateTuneBar();
  requestAnimationFrame(layoutGrid);
}

window.addEventListener('resize', () => requestAnimationFrame(layoutGrid));

function setFocus(index, { keepPage = false } = {}) {
  if (!state.channels.length) return;
  const next = Math.max(0, Math.min(state.channels.length - 1, index));
  if (!keepPage) state.page = Math.floor(next / PAGE_SIZE);
  state.focus = next;
  render();
}

function columns() {
  const value = getComputedStyle($('grid')).gridTemplateColumns;
  const count = value.split(' ').filter(Boolean).length;
  return Math.max(1, count || 5);
}

function moveFocus(dx, dy) {
  if (!state.channels.length) return;
  const target = state.focus + dx + dy * columns();
  if (target < 0 || target >= state.channels.length) return;
  setFocus(target);
}

/* ------------------------------------------------------------------ */
/* Chargement                                                          */
/* ------------------------------------------------------------------ */

async function load({ silent = false } = {}) {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const previousId = currentChannel()?.id;
    state.channels = Array.isArray(data.channels) ? data.channels : [];
    state.settings = data.settings || {};
    state.media = data.media || [];
    state.loaded = true;

    if (previousId) {
      const index = state.channels.findIndex((c) => c.id === previousId);
      if (index >= 0) state.focus = index;
    }
    const status = $('receiver-status');
    if (status) status.hidden = true;
    render();
    if (player.channel) refreshPlayerInfo();
  } catch (err) {
    if (!silent || !state.loaded) {
      showStatus(`Serveur injoignable : ${err.message}`, 5000);
    }
  }
}

function showStatus(message, ms = 2500) {
  const el = $('receiver-status');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => { el.hidden = true; }, ms);
}

/* ------------------------------------------------------------------ */
/* Lecteur                                                             */
/* ------------------------------------------------------------------ */

function weatherUrl(channel) {
  const query = String(channel?.weatherQuery || state.settings.ws4kpQuery || '').trim().replace(/^\?/, '');
  const params = new URLSearchParams(query);
  const aspect = weatherAspectOf(channel);
  params.set('kiosk', 'true');
  params.set('settings-wide-checkbox', aspect === '16:9' ? 'true' : 'false');
  if (!params.has('settings-hideWebamp-checkbox')) params.set('settings-hideWebamp-checkbox', 'true');
  params.set('retrotv-static', '1');
  const logoPosition = channel?.weatherLogoPosition
    || (channel?.weatherCenterLogo === false ? 'left' : 'center');
  params.set('retrotv-logo', logoPosition);
  params.delete('retrotv-center');
  return `/ws4kp/?${params.toString()}`;
}

/* ------------------------------------------------------------------ */
/* Musique WeatherStar (Web Audio, sans fichier externe)                */
/* ------------------------------------------------------------------ */

const MUSIC_TRACKS = {
  weatherstar: {
    chords: [
      [146.83, 174.61, 220.00, 261.63],
      [196.00, 246.94, 293.66, 349.23],
      [130.81, 164.81, 196.00, 246.94],
      [110.00, 130.81, 164.81, 196.00]
    ],
    pattern: [0, 1, 2, 3],
    step: 1.8,
    note: 2.4,
    bar: 7.2,
    wave: 'triangle',
    filter: 1600,
    volume: 0.055,
    bass: { volume: 0.045, wave: 'sine', filter: 800 }
  },
  piano: {
    chords: [
      [261.63, 329.63, 392.00, 493.88],
      [220.00, 261.63, 329.63, 392.00],
      [174.61, 220.00, 261.63, 329.63],
      [196.00, 246.94, 293.66, 349.23]
    ],
    pattern: [0, 1, 2, 3, 2, 1],
    step: 0.45,
    note: 1.4,
    bar: 2.9,
    wave: 'sine',
    filter: 3200,
    volume: 0.05,
    bass: null
  },
  jazz: {
    chords: [
      [130.81, 155.56, 196.00, 233.08],
      [174.61, 220.00, 261.63, 311.13],
      [116.54, 146.83, 174.61, 207.65],
      [146.83, 174.61, 220.00, 261.63]
    ],
    pattern: [0, 2, 1, 3],
    step: 0.9,
    note: 1.3,
    bar: 3.6,
    wave: 'triangle',
    filter: 2200,
    volume: 0.06,
    bass: { volume: 0.04, wave: 'sine', filter: 700 }
  },
  cristal: {
    chords: [
      [523.25, 659.25, 783.99, 987.77],
      [440.00, 523.25, 659.25, 783.99],
      [349.23, 440.00, 523.25, 659.25],
      [392.00, 493.88, 587.33, 698.46]
    ],
    pattern: [3, 2, 1, 0],
    step: 1.2,
    note: 3.2,
    bar: 4.8,
    wave: 'sine',
    filter: 5200,
    volume: 0.035,
    bass: { volume: 0.03, wave: 'sine', filter: 600 }
  }
};
let musicBar = 0;

function musicNote(freq, at, duration, volume, wave = 'triangle', cutoff = 1600) {
  const osc = music.ctx.createOscillator();
  const gain = music.ctx.createGain();
  const filter = music.ctx.createBiquadFilter();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, at);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.35);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(music.master);
  osc.start(at);
  osc.stop(at + duration + 0.1);
}

function scheduleMusicBar() {
  if (!music.playing || !music.ctx) return;
  const track = MUSIC_TRACKS[music.track] || MUSIC_TRACKS.weatherstar;
  const chord = track.chords[musicBar % track.chords.length];
  const now = music.ctx.currentTime + 0.08;
  track.pattern.forEach((index, position) => {
    musicNote(chord[index % chord.length], now + position * track.step, track.note, track.volume, track.wave, track.filter);
  });
  if (track.bass) {
    musicNote(chord[0] / 2, now, Math.max(2, track.bar - 0.8), track.bass.volume, track.bass.wave, track.bass.filter);
  }
  musicBar += 1;
  clearTimeout(music.timer);
  music.timer = setTimeout(scheduleMusicBar, track.bar * 1000);
}

async function startWeatherMusic(channel) {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return false;
  stopWeatherMusic();
  try {
    music.ctx = new AudioCtor();
    await music.ctx.resume();
    music.master = music.ctx.createGain();
    music.master.gain.value = 0.5;
    music.master.connect(music.ctx.destination);
    music.track = MUSIC_TRACKS[channel.weatherMusicTrack] ? channel.weatherMusicTrack : 'weatherstar';
    music.playing = true;
    music.channelId = channel.id;
    musicBar = 0;
    scheduleMusicBar();
    updateMusicButton(channel);
    return true;
  } catch {
    stopWeatherMusic();
    return false;
  }
}

function stopWeatherMusic() {
  clearTimeout(music.timer);
  music.timer = null;
  music.playing = false;
  music.channelId = null;
  music.track = null;
  if (music.ctx) {
    const ctx = music.ctx;
    music.ctx = null;
    music.master = null;
    setTimeout(() => { ctx.close?.().catch(() => {}); }, 50);
  }
}

function updateMusicButton(channel = player.channel) {
  const button = $('music-toggle');
  if (!button) return;
  const weather = channel?.type === 'weather';
  button.hidden = !weather;
  button.textContent = music.playing ? '♪ Musique : ON' : '♪ Musique : OFF';
  button.setAttribute('aria-pressed', music.playing ? 'true' : 'false');
  button.classList.toggle('active', music.playing);
}

async function toggleWeatherMusic() {
  const channel = player.channel;
  if (!channel || channel.type !== 'weather') return;
  showControls();
  if (music.playing) {
    stopWeatherMusic();
    updateMusicButton(channel);
    return;
  }
  const ok = await startWeatherMusic(channel);
  updateMusicButton(channel);
  if (!ok) showStatus('Musique indisponible : le navigateur bloque le son. Cliquez à nouveau sur ♪.', 4000);
}

function setPlayerLogo(channel) {
  const logo = $('player-logo');
  if (!logo) return;
  const custom = [channel?.logoX, channel?.logoY, channel?.logoWidth]
    .every((value) => typeof value === 'number' && Number.isFinite(value));
  const position = LOGO_POSITIONS.includes(channel?.logoPosition) ? channel.logoPosition : 'top-left';
  for (const value of LOGO_POSITIONS) {
    logo.classList.toggle(`logo-${value}`, !custom && value === position);
  }
  if (custom) {
    logo.style.left = `${channel.logoX * 100}%`;
    logo.style.top = `${channel.logoY * 100}%`;
    logo.style.width = `${channel.logoWidth * 100}%`;
    logo.style.height = 'auto';
    logo.style.right = 'auto';
    logo.style.bottom = 'auto';
    logo.style.maxWidth = 'none';
    logo.style.maxHeight = 'none';
    logo.style.transform = 'none';
  } else {
    logo.style.left = '';
    logo.style.top = '';
    logo.style.width = '';
    logo.style.height = '';
    logo.style.right = '';
    logo.style.bottom = '';
    logo.style.maxWidth = '';
    logo.style.maxHeight = '';
    logo.style.transform = '';
  }
  const url = channel?.logoUrl || '';
  logo.hidden = !url;
  if (!url) {
    logo.removeAttribute('src');
    return;
  }
  if (logo.getAttribute('src') !== url) logo.src = url;
}

function clearTransitionTimer() {
  clearTimeout(player.transitionTimer);
  player.transitionTimer = null;
  player.transitionToken += 1;
}

function scheduleChannelTransition(channel) {
  clearTransitionTimer();
  if (!channel || channel.type === 'weather') return;
  const end = Date.parse(channel.playing?.end || '');
  if (!Number.isFinite(end)) return;
  const token = player.transitionToken;
  const delay = Math.min(2_147_000_000, Math.max(250, end - Date.now() + 300));
  player.transitionTimer = setTimeout(() => {
    if (token !== player.transitionToken) return;
    resyncScheduled(channel.id);
  }, delay);
}

function retryScheduledTransition(channelId, delay = 3000) {
  const token = player.transitionToken;
  player.transitionTimer = setTimeout(() => {
    if (token !== player.transitionToken) return;
    resyncScheduled(channelId);
  }, delay);
}

async function resyncScheduled(channelId) {
  const active = player.channel;
  if (!active || active.id !== channelId || active.type === 'weather' || player.syncInFlight) return;
  player.syncInFlight = true;
  player.transitionTimer = null;
  const token = player.transitionToken;

  let data = null;
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch {
    player.syncInFlight = false;
    if (player.channel?.id === channelId && token === player.transitionToken) {
      retryScheduledTransition(channelId, 5000);
    }
    return;
  }

  player.syncInFlight = false;
  if (token !== player.transitionToken) return;
  if (!player.channel || player.channel.id !== channelId) return;
  const fresh = (Array.isArray(data.channels) ? data.channels : []).find((channel) => channel.id === channelId);
  if (!fresh) return closePlayer();

  const before = player.channel.playing || {};
  const after = fresh.playing || {};
  const changed = Boolean(after.isFiller) !== Boolean(before.isFiller)
    || (!after.isFiller && (after.programId !== before.programId || after.start !== before.start));

  if (changed) {
    openChannel(fresh);
    return;
  }
  retryScheduledTransition(channelId);
}

function setPlayerInfo(channel) {
  const playing = channel.playing || {};
  $('player-number').textContent = channel.number;
  $('player-channel').textContent = channel.name;
  $('player-title').textContent = playing.title || 'Mire technique';
  $('player-sub').textContent = [channel.category, tuneText(channel)].filter(Boolean).join(' · ');
  $('player-next').textContent = channel.next
    ? channel.next.start
      ? `À suivre à ${hhmm(channel.next.start)} : ${channel.next.title}`
      : `À suivre : ${channel.next.title}`
    : '';
  const pct = Math.round(Math.max(0, Math.min(1, Number(playing.progress) || 0)) * 100);
  $('player-progress').style.width = `${pct}%`;
  setPlayerLogo(channel);
}

function refreshPlayerInfo() {
  if (!player.channel) return;
  const fresh = state.channels.find((c) => c.id === player.channel.id);
  if (!fresh) return closePlayer();
  const root = $('player');

  if (player.channel.type !== fresh.type || player.channel.mode !== fresh.mode) {
    openChannel(fresh);
    return;
  }

  if (player.channel.type !== 'weather') {
    const before = player.channel.playing || {};
    const after = fresh.playing || {};
    const changed = Boolean(after.isFiller) !== Boolean(before.isFiller)
      || (!after.isFiller && (after.programId !== before.programId || after.start !== before.start));
    if (changed) {
      openChannel(fresh);
      return;
    }
  }

  const previousTrack = player.channel.weatherMusicTrack;
  player.channel = fresh;
  setPlayerInfo(fresh);
  root.classList.toggle('crt', fresh.crtFilter === true);
  root.classList.toggle('program-4x3', fresh.type !== 'weather' && fresh.programAspect === '4:3');
  if (fresh.type !== 'weather') root.classList.remove('weather-4x3');
  if (fresh.type === 'weather') {
    const aspect = weatherAspectOf(fresh);
    const previousUrl = $('weather-frame').getAttribute('src');
    const nextUrl = weatherUrl(fresh);
    $('player').classList.toggle('weather-4x3', aspect === '4:3');
    if (previousUrl !== nextUrl) $('weather-frame').src = nextUrl;
    if (music.playing && (!musicAllowed(fresh) || previousTrack !== fresh.weatherMusicTrack)) {
      stopWeatherMusic();
      if (musicAllowed(fresh)) startWeatherMusic(fresh);
    }
    updateMusicButton(fresh);
  }
}

function startProgress() {
  clearInterval(player.videoTimer);
  player.startedAt = Date.now();
  player.videoTimer = setInterval(() => {
    if (!player.channel || !player.duration) return;
    const elapsed = player.offset + (Date.now() - player.startedAt) / 1000;
    const pct = Math.max(0, Math.min(1, elapsed / player.duration));
    $('player-progress').style.width = `${Math.round(pct * 100)}%`;
  }, 1000);
}

function showControls() {
  $('player').classList.remove('controls-hidden');
  clearTimeout(player.hideTimer);
  player.hideTimer = setTimeout(() => {
    if (!player.channel) return;
    const video = $('video');
    const canHide = player.channel.type === 'weather' || (!video.hidden && !video.paused);
    if (canHide) $('player').classList.add('controls-hidden');
  }, 3200);
}

function stopAd() {
  clearTimeout(player.adTimer);
  player.adTimer = null;
  const adVideo = $('ad-video');
  if (adVideo) {
    adVideo.onended = null;
    adVideo.onerror = null;
    adVideo.pause();
    adVideo.removeAttribute('src');
    adVideo.load();
    adVideo.hidden = true;
  }
  const badge = $('ad-badge');
  if (badge) badge.hidden = true;
  $('player')?.classList.remove('ad-playing');
  player.ad = null;
}

function finishAd() {
  if (!player.ad) return;
  const resume = Number(player.ad.resume) || 0;
  stopAd();
  if (!player.channel) return;
  const video = $('video');
  if (!video.getAttribute('src')) return;
  if (player.remux) {
    restartRemux(resume);
    return;
  }
  video.currentTime = resume;
  player.offset = resume;
  player.startedAt = Date.now();
  video.play().catch(() => $('player').classList.add('paused'));
  startProgress();
}

function playbackSeconds() {
  const video = $('video');
  const time = Number(video.currentTime) || 0;
  return player.remux ? player.offset + time : time;
}

function playableUrl(media, offset, quality, transcode = false) {
  const base = media?.playUrl || `/api/play/${encodeURIComponent(media?.id || '')}`;
  const params = new URLSearchParams({ offset: String(Math.max(0, Math.floor(Number(offset) || 0))) });
  if (quality) params.set('quality', quality);
  if (transcode) params.set('video', 'transcode');
  return `${base}?${params.toString()}`;
}

function restartRemux(offset) {
  const channel = player.channel;
  const media = channel?.playing?.mediaId
    ? state.media.find((item) => item.id === channel.playing.mediaId)
    : null;
  const video = $('video');
  if (!media || !video) return;
  const limit = Math.max(0, Number(player.duration) || 0);
  const start = Math.max(0, Number(offset) || 0);
  player.offset = limit > 0 ? Math.min(start, Math.max(0, limit - 0.5)) : start;
  player.startedAt = Date.now();
  player.remuxFallback = false;
  video.src = playableUrl(media, player.offset, channel.videoQuality);
  video.load();
  video.play().catch(() => $('player').classList.add('paused'));
  startProgress();
}

function seekBy(seconds) {
  const video = $('video');
  if (video.hidden) return;
  if (player.remux) {
    restartRemux(Math.max(0, playbackSeconds() + seconds));
    return;
  }
  video.currentTime = Math.max(0, video.currentTime + seconds);
}

function startAd(item) {
  if (!item || player.ad || !player.channel) return;
  const video = $('video');
  const adVideo = $('ad-video');
  const badge = $('ad-badge');
  if (!adVideo || !badge) return;

  player.ad = {
    resume: playbackSeconds()
  };
  player.adIndex += 1;
  clearInterval(player.videoTimer);
  video.pause();
  $('player').classList.add('ad-playing');
  $('player').classList.remove('paused', 'controls-hidden');
  adVideo.src = item.streamUrl;
  adVideo.currentTime = 0;
  adVideo.hidden = false;
  adVideo.onended = finishAd;
  adVideo.onerror = finishAd;
  $('ad-title').textContent = item.title || '';
  badge.hidden = false;
  adVideo.play().catch(finishAd);

  const duration = Math.max(5, Number(item.duration) || 60);
  clearTimeout(player.adTimer);
  player.adTimer = setTimeout(finishAd, (duration + 15) * 1000);
}

function maybeStartAd() {
  const video = $('video');
  if (!player.channel || player.ad || !player.adBreaks.length || video.hidden) return;
  if (video.paused || video.ended || !video.getAttribute('src')) return;
  const now = playbackSeconds();
  // Après un saut en avant, ignore les coupures déjà dépassées au lieu de
  // jouer plusieurs pubs à la suite.
  while (player.adIndex < player.adBreaks.length
    && Number(player.adBreaks[player.adIndex].at) <= now - 0.5) {
    player.adIndex += 1;
  }
  const next = player.adBreaks[player.adIndex];
  if (!next) return;
  if (now + 0.2 < Number(next.at)) return;
  startAd(next);
}

function openChannel(channel) {
  if (!channel) return;
  closePlayer({ keepFocus: true });
  player.channel = channel;
  player.offset = Number(channel.playing?.offset) || 0;
  player.duration = Number(channel.playing?.duration) || 0;
  player.adBreaks = Array.isArray(channel.adBreaks)
    ? channel.adBreaks.filter((item) => Number(item.at) > 0 && item.streamUrl).sort((a, b) => a.at - b.at)
    : [];
  player.adIndex = player.adBreaks.findIndex((item) => Number(item.at) > player.offset + 0.5);
  if (player.adIndex < 0) player.adIndex = player.adBreaks.length;

  const root = $('player');
  root.hidden = false;
  root.classList.remove('controls-hidden');
  root.classList.add('paused');
  root.classList.toggle('weather', channel.type === 'weather');
  root.classList.toggle('crt', channel.crtFilter === true);
  root.classList.toggle('weather-4x3', channel.type === 'weather' && weatherAspectOf(channel) === '4:3');
  root.classList.toggle('program-4x3', channel.type !== 'weather' && channel.programAspect === '4:3');
  document.body.classList.add('watching');

  $('player-error').hidden = true;
  const video = $('video');
  const frame = $('weather-frame');
  const mire = $('player-mire');
  const poster = $('player-poster');

  video.hidden = true;
  frame.hidden = true;
  mire.hidden = true;
  poster.hidden = true;
  video.pause();
  video.removeAttribute('src');
  video.load();

  setPlayerInfo(channel);
  showControls();

  if (channel.type === 'weather') {
    frame.hidden = false;
    frame.src = weatherUrl(channel);
    $('big-play').style.display = 'none';
    updateMusicButton(channel);
    if (musicAllowed(channel)) startWeatherMusic(channel);
    return;
  }

  stopWeatherMusic();
  updateMusicButton(channel);
  const playing = channel.playing || {};
  $('big-play').style.display = '';

  const media = playing.mediaId
    ? state.media.find((item) => item.id === playing.mediaId)
    : null;
  const remux = media?.needsRemux === true;
  player.remux = remux;
  player.remuxFallback = false;

  if (playing.mediaId && playing.kind !== 'mire') {
    video.hidden = false;
    poster.hidden = !playing.poster;
    if (playing.poster) poster.src = playing.poster;

    if (remux) {
      video.src = playableUrl(media, player.offset, channel.videoQuality);
    } else {
      video.src = `/stream/${encodeURIComponent(playing.mediaId)}`;
      video.currentTime = player.offset;
    }
    video.play().then(() => {
      root.classList.remove('paused');
      poster.hidden = true;
    }).catch(() => {
      root.classList.add('paused');
    });

    video.onloadedmetadata = () => {
      if (!remux && player.offset > 0 && Math.abs(video.currentTime - player.offset) > 1) {
        video.currentTime = player.offset;
      }
      poster.hidden = true;
    };
    video.ontimeupdate = maybeStartAd;
    video.onplay = () => {
      root.classList.remove('paused');
      poster.hidden = true;
      showControls();
    };
    video.onpause = () => {
      if (!video.ended && !player.ad) root.classList.add('paused');
    };
    video.onerror = () => {
      // Certains codecs vidéo passent en copie mais ne sont pas lisibles :
      // on relance une fois avec un transcodage vidéo complet.
      if (remux && !player.remuxFallback) {
        player.remuxFallback = true;
        video.src = playableUrl(media, player.offset, channel.videoQuality, true);
        video.load();
        video.play().catch(() => {});
        return;
      }
      $('player-error').textContent = 'Impossible de lire ce média. Vérifiez le fichier dans la régie.';
      $('player-error').hidden = false;
      poster.hidden = true;
    };
    startProgress();
    scheduleChannelTransition(channel);
    return;
  }

  mire.hidden = false;
  $('mire-channel').textContent = `${channel.number} · ${channel.name}`;
  $('mire-program').textContent = playing.title && !playing.isFiller ? playing.title : 'Mire technique';
  $('mire-aspect').textContent = channel.programAspect === '4:3' ? '4:3' : '16:9';
  $('big-play').style.display = 'none';
  startProgress();
  scheduleChannelTransition(channel);
}

function closePlayer({ keepFocus = false } = {}) {
  if (!player.channel && $('player').hidden) return;
  stopAd();
  player.channel = null;
  player.remux = false;
  player.remuxFallback = false;
  player.adBreaks = [];
  player.adIndex = 0;
  clearInterval(player.videoTimer);
  clearTimeout(player.hideTimer);
  clearTransitionTimer();
  player.syncInFlight = false;
  stopWeatherMusic();
  updateMusicButton(null);
  setPlayerLogo(null);

  const video = $('video');
  video.onloadedmetadata = null;
  video.onplay = null;
  video.onpause = null;
  video.onended = null;
  video.onerror = null;
  video.ontimeupdate = null;
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('weather-frame').src = 'about:blank';
  $('weather-frame').hidden = true;
  $('player-mire').hidden = true;
  $('player-poster').hidden = true;
  $('player').hidden = true;
  $('player').classList.remove('paused', 'controls-hidden', 'weather', 'weather-4x3', 'program-4x3');
  document.body.classList.remove('watching');
  if (!keepFocus) {
    const focused = document.querySelector('.tile.focused');
    focused?.focus({ preventScroll: true });
  }
}

function togglePlay() {
  const channel = player.channel;
  if (!channel) return;
  if (player.ad) {
    const adVideo = $('ad-video');
    if (adVideo.paused) adVideo.play().catch(finishAd);
    else adVideo.pause();
    return;
  }
  const video = $('video');
  if (video.hidden || !video.src) return;
  if (video.paused) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* Clavier                                                             */
/* ------------------------------------------------------------------ */

let digitBuffer = '';
let digitTimer = null;

function handleDigits(key) {
  digitBuffer += key;
  showStatus(`Chaîne ${digitBuffer}…`, 900);
  clearTimeout(digitTimer);
  digitTimer = setTimeout(() => {
    const number = Number(digitBuffer);
    const found = state.channels.find((c) => Number(c.number) === number);
    digitBuffer = '';
    if (found) {
      state.focus = state.channels.findIndex((c) => c.id === found.id);
      state.page = Math.floor(state.focus / PAGE_SIZE);
      render();
      openChannel(found);
    }
  }, 750);
}

document.addEventListener('keydown', (event) => {
  const key = event.key;

  if (player.channel) {
    if (player.ad && key !== 'Escape' && key !== ' ' && key !== 'Enter') return;
    if (key === 'Escape') { event.preventDefault(); return closePlayer(); }
    if (key === ' ') {
      event.preventDefault();
      if (player.channel.type === 'weather') return toggleWeatherMusic();
      return togglePlay();
    }
    if (key === 'Enter') { event.preventDefault(); return togglePlay(); }
    if (key === 'f' || key === 'F') { event.preventDefault(); return toggleFullscreen(); }
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault();
      seekBy(key === 'ArrowLeft' ? -10 : 10);
      showControls();
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault();
      const video = $('video');
      if (!video.hidden) video.volume = Math.max(0, Math.min(1, video.volume + (key === 'ArrowUp' ? 0.1 : -0.1)));
      showControls();
      return;
    }
    return;
  }

  if (key === 'ArrowLeft') { event.preventDefault(); moveFocus(-1, 0); showControls(); }
  else if (key === 'ArrowRight') { event.preventDefault(); moveFocus(1, 0); showControls(); }
  else if (key === 'ArrowUp') { event.preventDefault(); moveFocus(0, -1); showControls(); }
  else if (key === 'ArrowDown') { event.preventDefault(); moveFocus(0, 1); showControls(); }
  else if (key === 'Enter') { event.preventDefault(); openChannel(currentChannel()); }
  else if (key === 'Escape') { $('tune-bar').hidden = true; }
  else if (key === 'f' || key === 'F') { event.preventDefault(); toggleFullscreen(); }
  else if (/^\d$/.test(key)) { event.preventDefault(); handleDigits(key); }
});

/* ------------------------------------------------------------------ */
/* Boutons                                                             */
/* ------------------------------------------------------------------ */

$('page-prev').addEventListener('click', () => {
  state.page = Math.max(0, state.page - 1);
  state.focus = state.page * PAGE_SIZE;
  render();
});

$('page-next').addEventListener('click', () => {
  state.page = Math.min(pages() - 1, state.page + 1);
  state.focus = Math.min(state.channels.length - 1, state.page * PAGE_SIZE);
  render();
});

$('tb-close').addEventListener('click', () => { $('tune-bar').hidden = true; });
$('player-close').addEventListener('click', () => closePlayer());
$('big-play').addEventListener('click', togglePlay);
$('player-logo').addEventListener('error', () => { $('player-logo').hidden = true; });
$('music-toggle').addEventListener('click', toggleWeatherMusic);

$('player').addEventListener('mousemove', showControls);
$('player').addEventListener('click', (event) => {
  if (event.target.closest('button')) return;
  if ($('player').classList.contains('controls-hidden')) {
    showControls();
    return;
  }
  if (event.target.tagName === 'IFRAME') return;
  togglePlay();
});

$('brand').addEventListener('pointerdown', () => {
  $('brand').dataset.press = String(Date.now());
});
$('brand').addEventListener('pointerup', () => {
  const start = Number($('brand').dataset.press);
  if (start && Date.now() - start > 1200) window.RetroTV?.openSetup?.();
});

/* ------------------------------------------------------------------ */
/* Démarrage                                                           */
/* ------------------------------------------------------------------ */

setInterval(() => {
  $('clock').textContent = clockText();
  $('guide-date').textContent = dateText();
}, 1000);

$('clock').textContent = clockText();
$('guide-date').textContent = dateText();

load();
setInterval(() => load({ silent: true }), 5_000);

const params = new URLSearchParams(location.search);
const deepChannel = params.get('channel');
if (deepChannel) {
  const wait = setInterval(() => {
    if (!state.loaded) return;
    clearInterval(wait);
    const channel = state.channels.find((c) => String(c.number) === String(deepChannel));
    if (channel) {
      state.focus = state.channels.findIndex((c) => c.id === channel.id);
      state.page = Math.floor(state.focus / PAGE_SIZE);
      render();
      openChannel(channel);
    }
  }, 200);
}
