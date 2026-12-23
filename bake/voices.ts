// The voices of the house, one array of samples each. Made in a worker.

const RATE = 44100;
const TAU = Math.PI * 2;
const rnd = (): number => Math.random() * 2 - 1;
type Fill = (t: number, i: number) => number;

/** A two-pole resonator: noise through it rings at f. */
const reson = (f: number, bw: number): ((x: number, at?: number) => number) => {
  let y1 = 0, y2 = 0;
  const r = Math.exp((-Math.PI * bw) / RATE);
  return (x, at = f) => {
    const y = (1 - r) * x * 2 + 2 * r * Math.cos((TAU * at) / RATE) * y1 - r * r * y2;
    y2 = y1;
    y1 = y;
    return y;
  };
};

export class Voices {
  readonly bank = new Map<string, Float32Array>();

  constructor() {
    this.compute();
  }

  private buffer(seconds: number, fill: Fill): Float32Array {
    const d = new Float32Array(Math.floor(seconds * RATE));
    for (let i = 0; i < d.length; i++) d[i] = fill(i / RATE, i);
    return d;
  }

  /** Brings a sound to a known loudness. */
  private put(name: string, peak: number, d: Float32Array): void {
    let top = 1e-6;
    for (const v of d) top = Math.max(top, Math.abs(v));
    for (let i = 0; i < d.length; i++) d[i]! *= peak / top;
    this.bank.set(name, d);
  }

  private modes(list: readonly (readonly [number, number, number])[]): (t: number) => number {
    return (t) => list.reduce((s, [f, a, d]) => s + a * Math.sin(TAU * f * t) * Math.exp(-d * t), 0);
  }

  private compute(): void {
    // A fist on a heavy door: the panel's modes, a thud of air, the latch rattling after it.
    {
      const body = this.modes([[58, 1, 17], [91, 0.9, 20], [147, 0.7, 27], [233, 0.4, 38], [371, 0.25, 55], [590, 0.12, 80]]);
      let lp = 0;
      const latch = reson(2300, 160);
      this.put('knock', 1, this.buffer(0.7, (t) => {
        lp += (rnd() * Math.exp(-t * 90) - lp) * 0.22;
        const rattle = latch(Math.random() < 0.01 && t > 0.03 ? Math.exp(-t * 16) : 0);
        return body(t) * (1 - Math.exp(-t * 2500)) + lp * 1.6 + rattle * 1.5;
      }));
    }
    // Wood on wood: the goat's jaw.
    this.put('clack', 1, this.buffer(0.3, (t) =>
      this.modes([[410, 1, 45], [873, 0.8, 60], [1530, 0.6, 85], [2710, 0.3, 120]])(t) + rnd() * Math.exp(-t * 400)));
    // Hinges and boards: stick and slip, a train of small shocks through the wood.
    for (let v = 0; v < 4; v++) {
      const rs = [reson(310 + v * 70, 38), reson(720 + v * 130, 50), reson(1330 + v * 190, 80), reson(2480 + v * 90, 140)];
      let phase = 0, wander = 0;
      const long = v < 2 ? 2.6 : 0.9;
      this.put(`creak${v}`, 1, this.buffer(long, (t) => {
        const u = t / long;
        wander += rnd() * 0.02 - wander * 0.0004;
        const rate = 24 + 70 * Math.sin(Math.PI * u) * (1 + wander * 0.5) + (v % 2) * 30 * u;
        phase += rate / RATE;
        let x = 0;
        if (phase > 1) { phase -= 1; x = 0.6 + Math.random() * 0.6; }
        const env = Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.7;
        return (rs[0]!(x) + rs[1]!(x) * 0.9 + rs[2]!(x) * 0.7 + rs[3]!(x) * 0.35) * env;
      }));
    }
    for (let v = 0; v < 3; v++) {
      const thump = this.modes([[62 + v * 7, 1, 26], [118 + v * 11, 0.6, 34], [205, 0.25, 48]]);
      let lp = 0;
      this.put(`step${v}`, 0.8, this.buffer(0.4, (t) => {
        lp += (rnd() * Math.exp(-t * 45) - lp) * 0.12;
        return thump(t) + lp * 0.8;
      }));
      const crunch = [reson(1500 + v * 300, 900), reson(3300, 1500)];
      this.put(`snow${v}`, 0.7, this.buffer(0.45, (t) => {
        const g = Math.random() < 0.05 + 0.09 * Math.sin(t * 60) ** 2 ? rnd() : 0;
        const env = Math.min(1, t * 40) * Math.exp(-t * 9);
        return (crunch[0]!(g) + crunch[1]!(g) * 0.6) * env;
      }));
    }
    this.put('tick', 0.5, this.buffer(0.12, (t) =>
      this.modes([[1180, 1, 95], [2930, 0.7, 130], [640, 0.6, 70]])(t) + rnd() * Math.exp(-t * 900) * 0.6));
    this.put('heart', 1, this.buffer(0.9, (t) => {
      const beat = (s: number, a: number): number =>
        t < s ? 0 : a * Math.sin(TAU * (46 + 34 * Math.exp(-(t - s) * 40)) * (t - s)) * Math.exp(-(t - s) * 17);
      return beat(0, 1) + beat(0.27, 0.65);
    }));
    // A church bell a long way off.
    this.put('bell', 0.8, this.buffer(6, (t) =>
      this.modes([[110, 0.7, 0.5], [219, 1, 0.75], [262, 0.8, 0.95], [329, 0.45, 1.2], [441, 0.7, 1.5], [557, 0.3, 2.1], [663, 0.3, 2.6], [881, 0.2, 3.3]])(t) * (1 - Math.exp(-t * 300))));
    // Breath: in, a catch, out.
    {
      const a = reson(620, 420), b = reson(1450, 500), c = reson(2700, 900);
      this.put('breath', 0.9, this.buffer(3.4, (t) => {
        const inn = t < 1.3 ? Math.sin((Math.PI * t) / 1.3) ** 1.5 * 0.6 : 0;
        const out = t > 1.55 ? Math.sin((Math.PI * (t - 1.55)) / 1.85) ** 0.8 : 0;
        const rough = 1 + 0.6 * Math.sin(TAU * 27 * t) * out;
        const n = rnd();
        return (a(n) * out + b(n) * (inn + out * 0.7) + c(n) * inn * 0.8) * (inn + out) * rough;
      }));
    }
    // An animal: low, wet, close.
    {
      let ph = 0, lp = 0;
      const a = reson(210, 90), b = reson(520, 130);
      this.put('snort', 1, this.buffer(1.3, (t) => {
        const env = Math.min(1, t * 9) * Math.exp(-t * 3.2);
        ph += (62 + 14 * Math.sin(t * 31) + rnd() * 6) / RATE;
        lp += (rnd() - lp) * 0.3;
        const buzz = (ph % 1 < 0.35 ? 1 : -0.4) * 0.8;
        return (a(buzz + lp) + b(buzz * 0.5 + lp * 1.4)) * env;
      }));
    }
    this.whispers();
    this.greeting();
    // A wet finger dragged over boards: it sticks, slips and squeaks.
    for (const k of [0, 1]) {
      const a = reson(900 + k * 260, 500), b = reson(2300 + k * 400, 260);
      let ph = 0;
      this.put(`smear${k}`, 0.8, this.buffer(0.62, (t) => {
        const env = Math.min(1, t * 22) * Math.min(1, (0.62 - t) * 7) * (0.6 + 0.4 * Math.sin(t * (31 + k * 9)));
        ph += (150 + 90 * Math.sin(t * 13 + k)) / RATE;
        const slip = Math.exp(-(ph % 1) * 9), n = rnd() * slip;
        return (a(n) + b(n, 2100 + 700 * Math.sin(t * 9 + k * 2)) * 0.7 + rnd() * 0.04) * env;
      }));
    }
    // The scream: three rough throats, sliding, and noise over all of it.
    {
      const phase = [0, 0, 0];
      const f1 = reson(880, 160), f2 = reson(1750, 240), f3 = reson(3100, 420);
      this.put('scream', 1, this.buffer(2.3, (t) => {
        const env = Math.min(1, t * 140) * (t < 1.3 ? 1 : Math.exp(-(t - 1.3) * 5));
        let s = 0;
        for (let v = 0; v < 3; v++) {
          const f = [413, 587, 861][v]! * (1 + 0.45 * Math.exp(-t * 5) + 0.05 * Math.sin(t * (41 + v * 17)) - t * 0.1);
          phase[v]! += (f * (1 + 0.24 * Math.sin(TAU * (71 + v * 13) * t))) / RATE;
          s += (phase[v]! % 1) * 2 - 1;
        }
        const n = rnd();
        const x = s * 0.5 + n * 0.7;
        const low = Math.sin(TAU * 44 * t) * Math.exp(-t * 3) * 1.6;
        return Math.tanh((f1(x) * 2.6 + f2(x) * 2.4 + f3(x) * 1.7 + x * 0.18 + low) * 1.8) * env;
      }));
    }
    this.put('boom', 1, this.buffer(3, (t) =>
      Math.tanh(2.4 * Math.sin(TAU * (30 * t + 5 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 1.7)) + rnd() * Math.exp(-t * 30) * 0.4));
    // Reversed air: what comes just before.
    {
      const a = reson(900, 700);
      this.put('rise', 0.8, this.buffer(1.8, (t) => a(rnd(), 300 + 2600 * (t / 1.8) ** 3) * (t / 1.8) ** 3.5));
    }
    {
      const a = reson(2600, 300), b = reson(5200, 500);
      this.put('glass', 0.9, this.buffer(1, (t) => {
        const shard = Math.random() < 0.012 * Math.exp(-t * 4) ? rnd() * 3 : 0;
        const n = rnd() * Math.exp(-t * 70) + shard;
        return a(n) + b(n) * 0.9 + this.modes([[3170, 0.05, 18], [4410, 0.04, 22]])(t);
      }));
    }
    {
      let lp = 0;
      this.put('gust', 0.9, this.buffer(3.2, (t) => {
        lp += (rnd() - lp) * (0.03 + 0.1 * Math.sin((Math.PI * t) / 3.2));
        return lp * Math.min(1, t * 6) * Math.exp(-t * 0.9);
      }));
    }
    // One tine of a music box.
    this.put('tine', 0.8, this.buffer(3, (t) =>
      this.modes([[698.46, 1, 2.1], [698.46 * 2.004, 0.25, 3], [698.46 * 5.41, 0.16, 9], [698.46 * 8.93, 0.06, 22]])(t) + rnd() * Math.exp(-t * 700) * 0.12));
  }

  /**
   * "Merry Christmas", said aloud and slowly by three at once: a throat far too low, a whisper, and a child behind them.
   * Pulses of air go through the four resonances of a mouth, one after another, while the mouth moves from sound to sound.
   */
  private greeting(): void {
    type Sound = [f1: number, f2: number, f3: number, voice: number, air: number, hiss: number, hissAt: number, ms: number];
    const said: Sound[] = [
      [260, 1050, 2200, 0.45, 0.05, 0, 5500, 190], [560, 1780, 2500, 1, 0.12, 0, 5500, 260], [330, 1090, 1520, 0.75, 0.1, 0, 5500, 190], [290, 2230, 2950, 0.85, 0.12, 0, 5500, 480],
      [290, 2000, 2700, 0, 0.12, 0, 5500, 240],
      [300, 1500, 2100, 0, 0, 0, 1700, 80], [330, 1450, 2000, 0, 0.35, 0.8, 1750, 40], [330, 1120, 1560, 0.15, 0.55, 0.1, 1700, 70], [330, 1090, 1540, 0.8, 0.12, 0, 5500, 130],
      [410, 1960, 2560, 1, 0.12, 0, 5500, 230], [320, 1700, 2600, 0, 0.05, 1, 5900, 230], [260, 1100, 2200, 0.45, 0.05, 0, 5500, 170],
      [600, 1230, 2480, 0.9, 0.15, 0, 5500, 280], [320, 1600, 2600, 0, 0.05, 0.95, 5900, 620], [320, 1500, 2500, 0, 0.1, 0, 5900, 400],
    ];
    const total = said.reduce((s, p) => s + p[7], 0) / 1000;
    const mouth = (size: number, pitch: (t: number) => number, voice: number, air: number): Float32Array => {
      const y = [[0, 0], [0, 0], [0, 0], [0, 0]], now = [...said[0]!], hiss = reson(5900, 1700), burst = reson(1750, 700), wide = [70, 95, 150, 260];
      let k = 0, end = said[0]![7] / 1000, ph = 0, beat = 0, wobble = 0, last = 0;
      return this.buffer(total, (t) => {
        if (t > end && k < said.length - 1) end += said[++k]![7] / 1000;
        const p = said[k]!;
        // The tongue takes about 40 ms to get there, the breath less.
        for (let q = 0; q < 6; q++) now[q]! += (p[q]! - now[q]!) * (q < 3 ? 0.0009 : 0.0028);
        wobble += (rnd() - wobble) * 0.002;
        ph += (pitch(t) * (1 + wobble * 1.6)) / RATE;
        if (ph >= 1) { ph -= 1; beat++; }
        // One pulse of the throat. Every second one is weak: that is what makes it rattle.
        const o = ph / 0.62, flow = o < 1 ? 6.75 * o * o * (1 - o) * (beat % 2 ? 0.5 : 1) : 0;
        const pulse = (flow - last) * 24;
        last = flow;
        let s = pulse * now[3]! * voice + rnd() * (now[4]! * air + now[3]! * (0.05 + 0.5 * air) * (0.3 + flow)) * 0.35;
        for (let q = 0; q < 4; q++) {
          const f = (q < 3 ? now[q]! : 3500) * size, r = Math.exp((-Math.PI * wide[q]! * size) / RATE);
          const B = 2 * r * Math.cos((TAU * f) / RATE), C = -r * r, m = y[q]!, out = (1 - B - C) * s + B * m[0]! + C * m[1]!;
          m[1] = m[0]!;
          m[0] = out;
          s = out;
        }
        const n = rnd() * now[5]!;
        return s + (p[6] > 3000 ? hiss(n) * 0.24 : burst(n) * 0.7);
      });
    };
    const even = (d: Float32Array): Float32Array => { let top = 1e-6; for (const v of d) top = Math.max(top, Math.abs(v)); return d.map((v) => v / top); };
    const low = even(mouth(0.86, (t) => 66 - 5.5 * t + 5 * Math.sin(t * 2.4), 1, 0.35)), whisper = even(mouth(1, () => 90, 0, 1.6)), child = even(mouth(1.3, (t) => 262 + 26 * Math.sin(t * 3.1) - 14 * t, 1, 0.5));
    const at = (d: Float32Array, i: number): number => d[Math.max(0, Math.floor(i))] ?? 0;
    this.put('say:merry', 1, this.buffer(total + 0.12, (_t, i) => Math.tanh(1.7 * at(low, i)) + 0.42 * at(whisper, i - 0.02 * RATE) + 0.2 * at(child, i - 0.075 * RATE)));
  }

  /** Whispered words, from noise shaped by the mouth: "come", "sit down", "your place", "it is time". */
  private whispers(): void {
    type Phone = [f1: number, f2: number, f3: number, breath: number, hiss: number, hissAt: number, ms: number];
    const P: Record<string, Phone> = {
      a: [750, 1300, 2500, 1, 0, 0, 170], o: [540, 900, 2400, 1, 0, 0, 190], u: [350, 750, 2300, 0.8, 0, 0, 150],
      e: [560, 1750, 2500, 1, 0, 0, 160], i: [300, 2300, 3000, 0.7, 0.05, 4000, 120], j: [300, 2200, 3000, 0.6, 0.05, 4000, 80],
      x: [500, 1200, 2500, 0.8, 0.25, 1700, 130], S: [400, 1800, 2600, 0.05, 1, 3000, 150], s: [400, 1500, 2600, 0.02, 0.9, 6500, 130],
      C: [350, 2200, 3000, 0.1, 1, 3900, 190], t: [400, 1700, 2600, 0, 0, 4000, 55], T: [400, 1700, 2600, 0.1, 0.9, 4500, 35],
      d: [350, 1600, 2600, 0.25, 0.05, 3500, 55], w: [320, 800, 2300, 0.35, 0.15, 1500, 70], m: [280, 1000, 2200, 0.3, 0, 0, 90],
      V: [640, 1190, 2400, 1, 0, 0, 150], n: [280, 1600, 2500, 0.3, 0, 0, 95], l: [360, 1200, 2700, 0.55, 0, 0, 80],
      K: [450, 1500, 2500, 0.15, 0.9, 1800, 45], P: [400, 1100, 2400, 0.25, 0.5, 1200, 40],
      _: [500, 1500, 2500, 0, 0, 3000, 130],
    };
    const say: Record<string, string> = {
      come: 'KxVVVmm__', sit: 'ssiit_daauwnn_', place: 'joou_Pleeeijss_', time: 'iit_iiss_tTaaaijmm_',
    };
    for (const [name, word] of Object.entries(say)) {
      const seq = [...word].map((c) => P[c]!);
      const total = seq.reduce((s, p) => s + p[6], 0) / 1000 + 0.15;
      const r = [reson(500, 90), reson(1500, 130), reson(2500, 190), reson(3000, 900)];
      const now: number[] = [...seq[0]!];
      let k = 0, end = seq[0]![6] / 1000;
      this.put(`say:${name}`, 1, this.buffer(total, (t) => {
        if (t > end && k < seq.length - 1) end += seq[++k]![6] / 1000;
        const p = seq[k]!;
        for (let q = 0; q < 6; q++) now[q]! += (p[q]! - now[q]!) * (q < 3 ? 0.0011 : 0.003);
        const n = rnd() * now[3]!, h = rnd() * now[4]!;
        const fade = Math.min(1, (total - t) * 12);
        return (r[0]!(n, now[0]) + r[1]!(n, now[1]) * 0.9 + r[2]!(n, now[2]) * 0.5 + r[3]!(h, Math.max(1000, now[5]!)) * 0.8) * fade;
      }));
    }
  }
}
