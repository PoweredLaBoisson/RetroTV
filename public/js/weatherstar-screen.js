/* Écran virtuel : la page ws4kp + la musique WeatherStar, capturés par ffmpeg. */
const params = new URLSearchParams(location.search);
const aspect = params.get('aspect') === '16:9' ? '16:9' : '4:3';
const screen = document.getElementById('screen');

const query = new URLSearchParams(String(params.get('query') || '').replace(/^\?/, ''));
query.set('kiosk', 'true');
query.set('settings-wide-checkbox', aspect === '16:9' ? 'true' : 'false');
if (!query.has('settings-hideWebamp-checkbox')) query.set('settings-hideWebamp-checkbox', 'true');
query.set('retrotv-static', '1');
query.set('retrotv-logo', params.get('logo') || 'center');
query.delete('retrotv-center');
screen.src = `/ws4kp/?${query.toString()}`;

const MUSIC_TRACKS = {
  weatherstar: {
    chords: [
      [146.83, 174.61, 220.00, 261.63],
      [196.00, 246.94, 293.66, 349.23],
      [130.81, 164.81, 196.00, 246.94],
      [110.00, 130.81, 164.81, 196.00]
    ],
    pattern: [0, 1, 2, 3], step: 1.8, note: 2.4, bar: 7.2,
    wave: 'triangle', filter: 1600, volume: 0.055,
    bass: { volume: 0.045, wave: 'sine', filter: 800 }
  },
  piano: {
    chords: [
      [261.63, 329.63, 392.00, 493.88],
      [220.00, 261.63, 329.63, 392.00],
      [174.61, 220.00, 261.63, 329.63],
      [196.00, 246.94, 293.66, 349.23]
    ],
    pattern: [0, 1, 2, 3, 2, 1], step: 0.45, note: 1.4, bar: 2.9,
    wave: 'sine', filter: 3200, volume: 0.05, bass: null
  },
  jazz: {
    chords: [
      [130.81, 155.56, 196.00, 233.08],
      [174.61, 220.00, 261.63, 311.13],
      [116.54, 146.83, 174.61, 207.65],
      [146.83, 174.61, 220.00, 261.63]
    ],
    pattern: [0, 2, 1, 3], step: 0.9, note: 1.3, bar: 3.6,
    wave: 'triangle', filter: 2200, volume: 0.06,
    bass: { volume: 0.04, wave: 'sine', filter: 700 }
  },
  cristal: {
    chords: [
      [523.25, 659.25, 783.99, 987.77],
      [440.00, 523.25, 659.25, 783.99],
      [349.23, 440.00, 523.25, 659.25],
      [392.00, 493.88, 587.33, 698.46]
    ],
    pattern: [3, 2, 1, 0], step: 1.2, note: 3.2, bar: 4.8,
    wave: 'sine', filter: 5200, volume: 0.035,
    bass: { volume: 0.03, wave: 'sine', filter: 600 }
  }
};

const music = { ctx: null, master: null, timer: null, bar: 0 };
let musicPlaying = false;

function note(freq, at, duration, volume, wave, cutoff) {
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

function scheduleBar() {
  if (!musicPlaying || !music.ctx) return;
  const track = MUSIC_TRACKS[params.get('track')] || MUSIC_TRACKS.weatherstar;
  const chord = track.chords[music.bar % track.chords.length];
  const now = music.ctx.currentTime + 0.08;
  track.pattern.forEach((index, position) => {
    note(chord[index % chord.length], now + position * track.step, track.note, track.volume, track.wave, track.filter);
  });
  if (track.bass) {
    note(chord[0] / 2, now, Math.max(2, track.bar - 0.8), track.bass.volume, track.bass.wave, track.bass.filter);
  }
  music.bar += 1;
  clearTimeout(music.timer);
  music.timer = setTimeout(scheduleBar, track.bar * 1000);
}

async function startMusic() {
  if (params.get('music') === '0') return;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  try {
    music.ctx = new AudioCtor();
    await music.ctx.resume();
    music.master = music.ctx.createGain();
    music.master.gain.value = 0.5;
    music.master.connect(music.ctx.destination);
    musicPlaying = true;
    scheduleBar();
  } catch {
    musicPlaying = false;
  }
}

startMusic();
