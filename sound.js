const cues = {
  start: [.53, 'lowpass', 750, [[0, .32, 170, .036], [.17, .36, 248, .023]]],
  page: [.23, 'bandpass', 2350, [[0, .21, 0, .055]]],
  dissolve: [.78, 'bandpass', 1200, [[0, .77, 0, .05], [.28, .48, 183, .024]]],
  gather: [.65, 'lowpass', 1280, [[0, .65, 248, .026], [.16, .46, 369, .018]]],
  jump: [.47, 'bandpass', 680, [[0, .43, 0, .09], [.031, .33, 94, .029]]],
  glimpse: [.39, 'bandpass', 1500, [[0, .35, 0, .047], [.09, .28, 372, .022]]],
  paper: [.31, 'bandpass', 2500, [[0, .19, 0, .09], [.08, .22, 0, .059]]],
  write: [1.38, 'bandpass', 2260, [[0, .25, 0, .095], [.29, .27, 0, .058], [.67, .31, 0, .083], [1.04, .30, 0, .064]]],
  put: [.23, 'lowpass', 1230, [[0, .12, 117, .07], [.045, .17, 0, .074]]],
  fracture: [.65, 'bandpass', 2900, [[0, .16, 0, .16], [.055, .18, 0, .097], [.14, .22, 0, .078], [.29, .33, 0, .06]]],
  blocked: [.47, 'lowpass', 490, [[0, .36, 67, .047], [.059, .37, 0, .12]]],
  done: [.58, 'lowpass', 700, [[0, .54, 146, .024], [.14, .42, 220, .018]]],
  outsideStep: [.23, 'bandpass', 940, [[0, .14, 0, .14], [.065, .14, 0, .07]]],
  insideStep: [.21, 'lowpass', 840, [[0, .18, 105, .052], [.019, .14, 0, .16]]],
};

const maxMusic = .19;
const music = document.getElementById('story-bgm');
const buffers = new Map();
const musicLevel = { value: 1 };
const duck = { value: 1 };
let duckTimer;
let context;
let output;

function applyMusicVolume() {
  music.volume = Math.max(0, Math.min(1, maxMusic * musicLevel.value * duck.value));
}

function ramp(channel, value, ms) {
  if (channel.finish) channel.finish();
  if (!ms) {
    channel.value = value;
    applyMusicVolume();
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const from = channel.value;
    const start = performance.now();
    channel.finish = () => {
      cancelAnimationFrame(channel.frame);
      channel.finish = null;
      resolve();
    };
    function step(now) {
      const t = Math.min(1, (now - start) / ms);
      channel.value = from + (value - from) * (t * t * (3 - 2 * t));
      applyMusicVolume();
      if (t < 1) channel.frame = requestAnimationFrame(step);
      else channel.finish();
    }
    channel.frame = requestAnimationFrame(step);
  });
}

function wave(key, seconds, generate) {
  if (buffers.has(key)) return buffers.get(key);
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.floor(rate * seconds), rate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = generate(i / rate);
  buffers.set(key, buffer);
  return buffer;
}

function player(buffer, { type = 'lowpass', frequency = 2000, volume = 1, pan = 0, rate = 1, loop = false } = {}) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  source.loop = loop;
  source.playbackRate.value = rate;
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = type === 'bandpass' ? .85 : .45;
  gain.gain.value = loop ? 0 : volume;
  source.connect(filter).connect(gain);
  if (pan && context.createStereoPanner) {
    const stereo = context.createStereoPanner();
    stereo.pan.value = pan;
    gain.connect(stereo).connect(output);
  } else gain.connect(output);
  const now = context.currentTime;
  source.start(now);
  if (loop) gain.gain.linearRampToValueAtTime(volume, now + .65);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    const time = context.currentTime;
    if (gain.gain.cancelAndHoldAtTime) gain.gain.cancelAndHoldAtTime(time);
    else gain.gain.cancelScheduledValues(time);
    gain.gain.linearRampToValueAtTime(0, time + .36);
    source.stop(time + .37);
  };
}

const noise = () => Math.random() * 2 - 1;
const ready = () => context?.state === 'running';

export const sound = {
  enable() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return Promise.resolve();
    try {
      if (!context) {
        context = new AudioContext();
        output = context.createDynamicsCompressor();
        output.threshold.value = -19;
        output.ratio.value = 3.2;
        const master = context.createGain();
        master.gain.value = .83;
        output.connect(master).connect(context.destination);
      }
      return context.resume().catch(() => {});
    } catch {
      return Promise.resolve();
    }
  },

  cue(name, volume = 1, pan = 0) {
    if (!ready()) return;
    const [length, type, frequency, parts] = cues[name];
    const buffer = wave(name, length, (t) => {
      const n = noise();
      let value = 0;
      for (const [start, duration, pitch, amplitude] of parts) {
        const age = (t - start) / duration;
        if (age < 0 || age >= 1) continue;
        const envelope = Math.min(1, age * (pitch ? 16 : 35)) * (1 - age) ** 2.1;
        value += amplitude * envelope * (pitch ? Math.sin((t - start) * Math.PI * 2 * pitch) : n);
      }
      return value;
    });
    player(buffer, { type, frequency, volume, pan, rate: .97 + Math.random() * .06 });
  },

  ambience(kind, level = 1) {
    if (!ready()) return () => {};
    const seconds = kind === 'clock' ? 2 : kind === 'rain' ? 4 : 8;
    const buffer = wave('ambience-' + kind, seconds, (t) => {
      const n = noise();
      if (kind === 'clock') {
        const beat = t % 1;
        const pitch = t < 1 ? 780 : 935;
        return Math.exp(-beat * 137) * (.095 * n + .07 * Math.sin(beat * Math.PI * 2 * pitch));
      }
      if (kind === 'rain') {
        const turn = t % 2;
        const wiper = Math.exp(-((turn - .65) ** 2) / .046) + .67 * Math.exp(-((turn - 1.46) ** 2) / .038);
        return n * (.049 + .12 * wiper);
      }
      const wind = .55 + .22 * Math.sin(t * Math.PI / 2) + .17 * Math.sin(t * Math.PI * 3 / 4);
      return wind * n * (kind === 'park' ? .13 : .095);
    });
    const frequency = { clock: 1320, rain: 1900, park: 1280, street: 730 }[kind];
    return player(buffer, { type: kind === 'clock' ? 'bandpass' : 'lowpass', frequency,
      volume: level * (kind === 'rain' ? .74 : kind === 'clock' ? .91 : .56), loop: true });
  },

  shutter(short = false) {
    if (!ready()) return;
    const buffer = wave(short ? 'half-shutter' : 'shutter', short ? .064 : .18, (t) => {
      const second = t >= .065 ? .55 * Math.exp(-95 * (t - .065)) : 0;
      const envelope = Math.exp(-72 * t) + second;
      return envelope * (.20 * noise() + .14 * Math.sin(t * 2 * Math.PI * 630));
    });
    player(buffer, { type: 'bandpass', frequency: 1720, volume: short ? .6 : .86 });
  },

  voice(variant, pan) {
    if (!ready()) return;
    const buffer = wave('voice-' + variant, 1, (t) => {
      const syllables = .08 + .80 * Math.max(0, Math.sin((t + variant * .026) * 34)) ** 2;
      const breakup = .36 + .64 * Math.max(0, Math.sin(t * 79 + variant)) ** .75;
      return .105 * noise() * syllables * breakup * Math.min(1, 21 * t) * (1 - t) ** .75;
    });
    player(buffer, { type: 'bandpass', frequency: 1000 + variant * 340, volume: 1.1, pan });
  },

  musicTo(value, ms = 0) { return ramp(musicLevel, value, ms); },

  duckMusic(ms, level = .65) {
    clearTimeout(duckTimer);
    ramp(duck, level, 140);
    duckTimer = setTimeout(() => ramp(duck, 1, 510), ms);
  },
};