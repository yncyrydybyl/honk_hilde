/**
 * Sound, all synthesised in code (GAME.md §9). Each clip is rendered once with
 * OfflineAudioContext into an AudioBuffer and cached; playing it is one buffer source. No files.
 *
 * Rules: no AudioContext before the first user gesture ("Let's pack!" or any tap); resume on
 * every gesture, suspend when the tab is hidden; mute per device (honkhilde.mute). Phone speakers:
 * a 30 Hz high-pass and a limiter on the master bus (peaks under -1 dBFS); UI sounds sit a bit
 * under the event sounds.
 */
export type Clip =
  | "klonk" | "thump" | "zzzrt" | "ratchet" | "whoosh" | "creak" | "chime" | "meow" | "purr" | "mrrp" | "whistle"
  | "plop" | "tick" | "horn" | "jingle" | "sigh" | "click" | "nope" | "pop" | "pickup";

const MUTE_KEY = "honkhilde.mute";
const SR = 32000;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();
const cache = new Map<string, AudioBuffer>();
const rendering = new Map<string, Promise<AudioBuffer | null>>();
const lastPlay = new Map<string, number>();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* blocked */ }
  if (!m) unlockAudio();
}

/** Call from inside a user gesture. Creates the context the first time, resumes it later. */
export function unlockAudio() {
  if (muted) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC({ latencyHint: "interactive" });
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 30;
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -6;
      lim.knee.value = 4;
      lim.ratio.value = 12;
      lim.attack.value = 0.002;
      lim.release.value = 0.12;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(hp).connect(lim).connect(ctx.destination);
      // iOS: start a one-sample buffer inside the gesture
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start();
      void warm();
    }
    if (ctx.state === "suspended") void ctx.resume();
  } catch { ctx = null; }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend(); else void ctx.resume();
  });
  // resume on every gesture (browsers suspend contexts on their own)
  for (const ev of ["pointerdown", "keydown"]) document.addEventListener(ev, () => { if (ctx) unlockAudio(); }, { capture: true, passive: true });
}

// ------------------------------------------------------------ the tiny synth

type Ctx = OfflineAudioContext;

interface Tone { type?: OscillatorType; f0: number; f1?: number; t?: number; dur: number; vol?: number; attack?: number; curve?: "exp" | "lin" }

function tone(c: Ctx, out: AudioNode, o: Tone) {
  const t = o.t ?? 0;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1 && o.f1 !== o.f0) {
    if (o.curve === "lin") osc.frequency.linearRampToValueAtTime(o.f1, t + o.dur);
    else osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
  }
  const a = o.attack ?? 0.006;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.3, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
  return osc;
}

interface Noise { t?: number; dur: number; vol?: number; type?: BiquadFilterType; f0: number; f1?: number; q?: number; attack?: number }

function noise(c: Ctx, out: AudioNode, o: Noise) {
  const t = o.t ?? 0;
  const len = Math.ceil(c.sampleRate * o.dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = o.type ?? "bandpass";
  f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
  const g = c.createGain();
  const a = o.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.3, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  s.connect(f).connect(g).connect(out);
  s.start(t);
}

/** A formant-filtered sawtooth: cartoon voices (meow, mrrp, sigh). */
function voice(c: Ctx, out: AudioNode, o: { t?: number; dur: number; f: [number, number, number]; formants: [number, number][]; vol?: number }) {
  const t = o.t ?? 0;
  const osc = c.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(o.f[0], t);
  osc.frequency.linearRampToValueAtTime(o.f[1], t + o.dur * 0.4);
  osc.frequency.linearRampToValueAtTime(o.f[2], t + o.dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol ?? 0.25, t + 0.04);
  g.gain.setValueAtTime(o.vol ?? 0.25, t + o.dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  const sum = c.createGain();
  for (const [ff, q] of o.formants) {
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(ff, t);
    bp.Q.value = q;
    osc.connect(bp).connect(sum);
  }
  sum.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

const semis = (f: number, n: number) => f * 2 ** (n / 12);

/** The recipe of every clip. `v` is the variant (piece size for klonk, combo step for chime). */
const RECIPES: Record<Clip, { dur: (v: number) => number; make: (c: Ctx, out: AudioNode, v: number) => void }> = {
  // wooden "klonk" on landing: lower for bigger pieces
  klonk: {
    dur: () => 0.32,
    make: (c, o, v) => {
      const f = 420 / (1 + v * 0.18);
      tone(c, o, { type: "triangle", f0: f * 1.6, f1: f, dur: 0.16, vol: 0.55, attack: 0.002 });
      tone(c, o, { type: "sine", f0: f * 0.5, f1: f * 0.42, dur: 0.28, vol: 0.4, attack: 0.002 });
      noise(c, o, { dur: 0.05, vol: 0.25, type: "bandpass", f0: 2200, q: 2 });
    },
  },
  // cardboard thump
  thump: {
    dur: () => 0.25,
    make: (c, o) => {
      noise(c, o, { dur: 0.18, vol: 0.5, type: "lowpass", f0: 900, f1: 200, q: 0.7 });
      tone(c, o, { f0: 140, f1: 70, dur: 0.2, vol: 0.5, attack: 0.003 });
    },
  },
  // tape "ZZZRRT": a rising filtered noise sweep with a buzz
  zzzrt: {
    dur: () => 0.5,
    make: (c, o) => {
      noise(c, o, { dur: 0.42, vol: 0.4, type: "bandpass", f0: 900, f1: 4200, q: 3, attack: 0.02 });
      tone(c, o, { type: "sawtooth", f0: 90, f1: 160, dur: 0.38, vol: 0.12, attack: 0.02 });
    },
  },
  // strap ratchet: quick clicks
  ratchet: {
    dur: () => 0.42,
    make: (c, o) => {
      for (let i = 0; i < 6; i++) {
        noise(c, o, { t: i * 0.055, dur: 0.03, vol: 0.45, type: "highpass", f0: 2500, q: 0.8 });
        tone(c, o, { t: i * 0.055, type: "square", f0: 1400 + i * 60, f1: 900, dur: 0.025, vol: 0.12, attack: 0.001 });
      }
    },
  },
  // bundle flies up to the roof
  whoosh: {
    dur: () => 0.5,
    make: (c, o) => {
      noise(c, o, { dur: 0.45, vol: 0.32, type: "bandpass", f0: 400, f1: 2600, q: 1.4, attack: 0.12 });
      tone(c, o, { f0: 300, f1: 900, dur: 0.4, vol: 0.06, attack: 0.1 });
    },
  },
  // the tower creaks
  creak: {
    dur: () => 0.5,
    make: (c, o) => {
      tone(c, o, { type: "sawtooth", f0: 180, f1: 240, dur: 0.22, vol: 0.08, attack: 0.03, curve: "lin" });
      tone(c, o, { t: 0.2, type: "sawtooth", f0: 230, f1: 170, dur: 0.26, vol: 0.07, attack: 0.03, curve: "lin" });
      noise(c, o, { dur: 0.45, vol: 0.05, type: "bandpass", f0: 800, q: 6 });
    },
  },
  // combo chime, one semitone higher per step
  chime: {
    dur: () => 0.7,
    make: (c, o, v) => {
      const f = semis(784, Math.min(12, v));
      tone(c, o, { type: "sine", f0: f, dur: 0.6, vol: 0.25, attack: 0.003 });
      tone(c, o, { type: "sine", f0: f * 2.01, dur: 0.35, vol: 0.08, attack: 0.003 });
      tone(c, o, { t: 0.07, type: "triangle", f0: semis(f, 7), dur: 0.5, vol: 0.15, attack: 0.003 });
    },
  },
  meow: {
    dur: () => 0.62,
    make: (c, o) => voice(c, o, { dur: 0.58, f: [520, 760, 430], formants: [[900, 6], [1800, 8], [2900, 9]], vol: 0.55 }),
  },
  purr: {
    dur: () => 1.0,
    make: (c, o) => {
      for (let i = 0; i < 14; i++) noise(c, o, { t: i * 0.068, dur: 0.06, vol: 0.18, type: "lowpass", f0: 260, q: 2, attack: 0.02 });
      tone(c, o, { type: "sawtooth", f0: 26, dur: 0.95, vol: 0.05, attack: 0.1 });
    },
  },
  mrrp: {
    dur: () => 0.3,
    make: (c, o) => voice(c, o, { dur: 0.26, f: [380, 620, 680], formants: [[700, 5], [1500, 7]], vol: 0.5 }),
  },
  // Ferdl's two-note whistle
  whistle: {
    dur: () => 0.75,
    make: (c, o) => {
      tone(c, o, { type: "sine", f0: 1568, f1: 1760, dur: 0.24, vol: 0.22, attack: 0.03 });
      tone(c, o, { t: 0.3, type: "sine", f0: 1760, f1: 1318, dur: 0.4, vol: 0.22, attack: 0.03 });
    },
  },
  // something lands on the curb
  plop: {
    dur: () => 0.22,
    make: (c, o) => tone(c, o, { type: "sine", f0: 520, f1: 180, dur: 0.18, vol: 0.4, attack: 0.002 }),
  },
  // note pinned
  tick: {
    dur: () => 0.1,
    make: (c, o) => {
      tone(c, o, { type: "square", f0: 1900, f1: 1500, dur: 0.035, vol: 0.12, attack: 0.001 });
      noise(c, o, { dur: 0.03, vol: 0.12, type: "highpass", f0: 4000 });
    },
  },
  // two-tone van horn
  horn: {
    dur: () => 1.0,
    make: (c, o) => {
      for (const [t, d] of [[0, 0.22], [0.3, 0.55]] as const) {
        tone(c, o, { t, type: "square", f0: 392, dur: d, vol: 0.16, attack: 0.01 });
        tone(c, o, { t, type: "square", f0: 494, dur: d, vol: 0.14, attack: 0.01 });
        tone(c, o, { t, type: "sawtooth", f0: 196, dur: d, vol: 0.08, attack: 0.01 });
      }
    },
  },
  // a small accordion jingle on full departure
  jingle: {
    dur: () => 1.9,
    make: (c, o) => {
      const notes = [0, 4, 7, 12, 9, 12, 16];
      notes.forEach((n, i) => {
        const f = semis(392, n);
        const t = i * 0.17 + (i === notes.length - 1 ? 0.12 : 0);
        const d = i === notes.length - 1 ? 0.7 : 0.2;
        tone(c, o, { t, type: "sawtooth", f0: f, dur: d, vol: 0.07, attack: 0.03 });
        tone(c, o, { t, type: "sawtooth", f0: f * 1.004, dur: d, vol: 0.07, attack: 0.03 });
        tone(c, o, { t, type: "triangle", f0: f / 2, dur: d, vol: 0.06, attack: 0.03 });
      });
    },
  },
  // a sigh and a coffee-cup clink (second trip)
  sigh: {
    dur: () => 1.3,
    make: (c, o) => {
      noise(c, o, { dur: 0.75, vol: 0.18, type: "bandpass", f0: 1200, f1: 500, q: 1.2, attack: 0.15 });
      voice(c, o, { dur: 0.6, f: [240, 200, 150], formants: [[600, 4], [1100, 5]], vol: 0.12 });
      tone(c, o, { t: 0.95, type: "sine", f0: 2637, dur: 0.3, vol: 0.12, attack: 0.001 });
      tone(c, o, { t: 0.95, type: "sine", f0: 3951, dur: 0.2, vol: 0.06, attack: 0.001 });
    },
  },
  click: {
    dur: () => 0.06,
    make: (c, o) => tone(c, o, { type: "triangle", f0: 900, f1: 650, dur: 0.045, vol: 0.18, attack: 0.001 }),
  },
  // does not fit
  nope: {
    dur: () => 0.3,
    make: (c, o) => {
      tone(c, o, { type: "square", f0: 220, f1: 200, dur: 0.1, vol: 0.08 });
      tone(c, o, { t: 0.12, type: "square", f0: 180, f1: 160, dur: 0.14, vol: 0.08 });
    },
  },
  // TP pop
  pop: {
    dur: () => 0.16,
    make: (c, o, v) => tone(c, o, { type: "sine", f0: semis(600, v), f1: semis(1200, v), dur: 0.12, vol: 0.22, attack: 0.002 }),
  },
  // a piece is picked up
  pickup: {
    dur: () => 0.12,
    make: (c, o) => tone(c, o, { type: "sine", f0: 380, f1: 620, dur: 0.1, vol: 0.14, attack: 0.004 }),
  },
};

const UI: ReadonlySet<Clip> = new Set(["click", "tick", "pickup", "pop", "nope"]);

function render(clip: Clip, v: number): Promise<AudioBuffer | null> {
  const key = `${clip}:${v}`;
  const have = cache.get(key);
  if (have) return Promise.resolve(have);
  let p = rendering.get(key);
  if (!p) {
    p = (async () => {
      try {
        const r = RECIPES[clip];
        const OAC = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
        if (!OAC) return null;
        const c = new OAC(1, Math.ceil(SR * r.dur(v)), SR);
        const out = c.createGain();
        out.connect(c.destination);
        r.make(c, out, v);
        const buf = await c.startRendering();
        cache.set(key, buf);
        return buf;
      } catch { return null; } finally { rendering.delete(key); }
    })();
    rendering.set(key, p);
  }
  return p;
}

/** Pre-render the common clips right after the first gesture, so the first klonk is not late. */
async function warm() {
  for (const k of ["klonk:1", "klonk:3", "pickup:0", "zzzrt:0", "ratchet:0", "whoosh:0", "plop:0", "click:0", "chime:0", "pop:0"]) {
    const [c, v] = k.split(":") as [Clip, string];
    await render(c, Number(v));
  }
}

/** Play a clip (variant `v`), optionally after `delay` seconds. Same clip at most every 40 ms. */
export function sfx(clip: Clip, v = 0, delay = 0) {
  if (muted || !ctx || !master) return;
  const key = `${clip}:${v}`;
  const t = performance.now();
  if (t - (lastPlay.get(key) ?? 0) < 40) return;
  lastPlay.set(key, t);
  const play = (buf: AudioBuffer | null) => {
    if (!buf || !ctx || !master || muted) return;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = UI.has(clip) ? 0.6 : 0.9;
    s.connect(g).connect(master);
    s.start(ctx.currentTime + Math.max(0, delay));
  };
  const have = cache.get(key);
  if (have) play(have); else void render(clip, v).then(play);
}

/** Tests / e2e: what the audio system is doing. */
export const audioState = () => (ctx ? ctx.state : "none");
