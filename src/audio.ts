let ctx: AudioContext | undefined;
let master: GainNode, musicBus: GainNode, muted = false;

/** Must be called from a click, or browsers keep the sound muted. */
export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    const squash = ctx.createDynamicsCompressor(); // keeps music plus effects from clipping
    master = ctx.createGain(); musicBus = ctx.createGain();
    musicBus.gain.value = MUSIC_VOL; musicBus.connect(master);
    master.connect(squash).connect(ctx.destination);
  }
  void ctx.resume();
}
export function toggleMute() {
  muted = !muted;
  if (ctx) master.gain.value = muted ? 0 : 1;
  if (muted) speechSynthesis.cancel();
  return muted;
}

interface Tone { type?: OscillatorType; to?: number; at?: number; out?: AudioNode; cut?: number }
function tone(freq: number, len: number, vol = 0.2, { type = 'triangle', to = freq, at, out, cut }: Tone = {}) {
  if (!ctx) return;
  const t = at ?? ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  let node: AudioNode = o;
  if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; node = o.connect(f); }
  node.connect(g).connect(out ?? master); o.start(t); o.stop(t + len);
}
let hiss: AudioBuffer | undefined;
function noise(len: number, vol: number, freq: number, type: BiquadFilterType, at?: number, out?: AudioNode) {
  if (!ctx) return;
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = at ?? ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = hiss; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  s.connect(f).connect(g).connect(out ?? master); s.start(t, Math.random()); s.stop(t + len);
}

// ---- Music: a four-bar disco loop, scheduled slightly ahead so it stays tight ----
const MUSIC_VOL = 0.5;
const ROOTS = [45, 41, 48, 43];                                    // Am F C G
const CHORDS = [[69, 72, 76], [69, 72, 77], [67, 72, 76], [67, 71, 74]];
const BASS = [0, -1, 12, -1, 0, -1, 12, 0, -1, 0, 12, -1, 7, -1, 12, 10]; // semitones, -1 = rest
const LEAD = [76, 0, 0, 79, 0, 0, 81, 0, 79, 0, 76, 0, 74, 0, 72, 0];
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

let bpm = 112, step = 0, nextAt = 0, timer = 0, frozen = false;
const stepLen = () => 15 / bpm;

function schedule() {
  if (!ctx) return;
  if (nextAt < ctx.currentTime - 0.2) nextAt = ctx.currentTime + 0.05; // the tab was asleep
  while (nextAt < ctx.currentTime + 0.15) {
    if (!frozen) {
      const s = step % 16, bar = Math.floor(step / 16), c = bar % 4, t = nextAt, out = musicBus;
      if (s % 4 === 0) tone(150, 0.28, 0.75, { type: 'sine', to: 42, at: t, out });
      if (s === 4 || s === 12) noise(0.16, 0.38, 1700, 'bandpass', t, out);
      noise(s % 4 === 2 ? 0.13 : 0.035, s % 4 === 2 ? 0.2 : 0.09, 8000, 'highpass', t, out);
      if (BASS[s] >= 0) tone(hz(ROOTS[c] + BASS[s] - 12), stepLen() * 1.5, 0.34, { type: 'sawtooth', at: t, out, cut: 650 });
      if (s === 3 || s === 6 || s === 11 || s === 14) for (const n of CHORDS[c]) tone(hz(n), 0.14, 0.07, { type: 'sawtooth', at: t, out, cut: 2600 });
      if (bar % 8 >= 4 && LEAD[s]) tone(hz(LEAD[s]), 0.2, 0.09, { type: 'square', at: t, out, cut: 3000 });
    }
    step++; nextAt += stepLen();
  }
}
export const music = {
  play(tempo: number) {
    bpm = tempo; frozen = false;
    if (!ctx || timer) return;
    step = 0; nextAt = ctx.currentTime + 0.05;
    timer = window.setInterval(schedule, 30);
  },
  stop() { clearInterval(timer); timer = 0; },
  /** Musical-statues stop: cuts instantly, including notes already queued. */
  freeze(on: boolean) {
    frozen = on;
    if (ctx) musicBus.gain.setTargetAtTime(on ? 0 : MUSIC_VOL, ctx.currentTime, 0.01);
  },
  /** Position in beats, for syncing lights. Runs on the wall clock when there is no music. */
  beat() {
    return ctx && timer ? Math.max(0, (step - (nextAt - ctx.currentTime) / stepLen()) / 4) : performance.now() / 536;
  },
};

// ---- Announcer: only voices built into the device, so nothing is sent anywhere ----
export function say(text: string, interrupt = false) {
  if (muted || !('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith('en'));
  if (!voices.length) return;
  if (interrupt) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voices.find((v) => v.name.startsWith('Samantha')) ?? voices.find((v) => v.default) ?? voices[0];
  u.rate = 1.12; u.pitch = 1.25;
  const duck = (v: number) => { if (ctx && !frozen) musicBus.gain.setTargetAtTime(v, ctx.currentTime, 0.05); };
  u.onstart = () => duck(MUSIC_VOL * 0.45);
  u.onend = u.onerror = () => duck(MUSIC_VOL);
  speechSynthesis.speak(u);
}

export const hush = () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); };

const soon = (d: number) => (ctx?.currentTime ?? 0) + d;
export const sfx = {
  tick: () => tone(520, 0.12, 0.3),
  go: () => { tone(780, 0.5, 0.3); sfx.horn(); },
  launch: () => noise(0.35, 0.35, 2200, 'bandpass'),
  good: () => { tone(880, 0.12, 0.25); tone(1320, 0.3, 0.25, { at: soon(0.1) }); },
  bonk: () => { tone(330, 0.3, 0.35, { type: 'square', to: 70, cut: 1200 }); noise(0.2, 0.4, 900, 'bandpass'); },
  drip: () => tone(700 + Math.random() * 500, 0.08, 0.06, { type: 'sine', to: 1500 }),
  gust: () => noise(0.9, 0.7, 700, 'bandpass'),
  scratch: () => { noise(0.12, 0.6, 1400, 'bandpass'); tone(900, 0.22, 0.2, { type: 'sawtooth', to: 90 }); },
  horn: () => [0, 0.14, 0.28].forEach((d, i) => [466, 587].forEach((f) => tone(f, i === 2 ? 0.6 : 0.1, 0.11, { type: 'sawtooth', at: soon(d), cut: 2400 }))),
  cheer: () => {
    noise(1.8, 0.3, 1100, 'bandpass');
    for (let i = 0; i < 26; i++) noise(0.05, 0.25, 1200 + Math.random() * 1200, 'bandpass', soon(Math.random() * 1.6)); // clapping
    for (let i = 0; i < 4; i++) tone(700 + Math.random() * 300, 0.5, 0.05, { type: 'sine', to: 1500, at: soon(Math.random() * 0.8) });
  },
  smash: () => {
    noise(0.7, 0.9, 2800, 'highpass');
    for (let i = 0; i < 7; i++) tone(1800 + Math.random() * 3500, 0.3, 0.09, { type: 'sine', to: 1600, at: soon(Math.random() * 0.25) });
    sfx.out(0.45);
  },
  /** Sad trombone. */
  out: (delay = 0) => [311, 294, 277, 262].forEach((f, i) => tone(f, i === 3 ? 0.9 : 0.24, 0.16, { type: 'sawtooth', at: soon(delay + i * 0.27), cut: 1200 })),
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 0.25, { at: soon(i * 0.12) })); sfx.cheer(); },
};
