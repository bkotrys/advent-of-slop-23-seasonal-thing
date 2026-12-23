import * as THREE from 'three';
import places from './voices.json';

// Every sound is computed, here or in bake/voices.ts; there are no recordings.

const RATE = 44100;
type Fill = (t: number, i: number) => number;

/** The notes of "Lulajże, Jezuniu" (trad.), [semitones from f', beats]; null is a rest. */
const CAROL: [number | null, number][] = [
  [4, 1], [4, 1], [4, 1], [5, 1], [5, 1.5], [4, 0.5], [2, 1], [2, 1], [2, 1], [5, 1], [4, 1], [null, 1],
  [0, 1], [0, 1], [0, 1], [2, 1], [2, 1.5], [0, 0.5], [-1, 1], [-3, 1], [-1, 1], [2, 1], [0, 1], [null, 1],
  [7, 1], [7, 1], [7, 1], [9, 1], [9, 1.5], [7, 0.5], [5, 1], [5, 1], [9, 1], [9, 1], [7, 1], [null, 1],
  [4, 1], [4, 1], [4, 1], [5, 1], [5, 1.5], [4, 0.5], [2, 1], [7, 1.5], [5, 0.5], [5, 1], [4, 1], [null, 1],
];

const rnd = (): number => Math.random() * 2 - 1;

export class Sound {
  readonly ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
  private readonly master: GainNode;
  private readonly wet: GainNode;
  private readonly bank = new Map<string, AudioBuffer>();
  private readonly storm: GainNode;
  private readonly stormTone: BiquadFilterNode;
  private readonly dread: GainNode;
  private readonly dreadTone: BiquadFilterNode;
  private carol: { stop: () => void } | null = null;

  constructor() {
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.ratio.value = 14;
    limit.attack.value = 0.002;
    this.master.connect(limit).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.stereo(2.6, (t) => rnd() * Math.exp(-t * 3.1) * (t < 0.012 ? 0 : 1) * (1 - t / 2.6));
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    this.wet.connect(reverb).connect(this.master);

    // The storm: two loops of noise, their bands wandering.
    this.storm = ctx.createGain();
    this.storm.gain.value = 0;
    this.stormTone = ctx.createBiquadFilter();
    this.stormTone.type = 'lowpass';
    this.stormTone.frequency.value = 500;
    this.stormTone.connect(this.storm).connect(this.master);
    let brown = 0;
    const loop = this.stereo(9, () => (brown = brown * 0.985 + rnd() * 0.09));
    for (const [f, q, g, lfo] of [[170, 0.6, 1.5, 0.07], [430, 7, 1.6, 0.11], [690, 13, 1.1, 0.17]] as const) {
      const src = this.loop(loop);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = f;
      band.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = g;
      const osc = ctx.createOscillator();
      osc.frequency.value = lfo;
      const depth = ctx.createGain();
      depth.gain.value = f * 0.35;
      osc.connect(depth).connect(band.frequency);
      const swell = ctx.createGain();
      swell.gain.value = g * 0.6;
      const osc2 = ctx.createOscillator();
      osc2.frequency.value = lfo * 0.63;
      osc2.connect(swell).connect(gain.gain);
      osc.start();
      osc2.start();
      src.connect(band).connect(gain).connect(this.stormTone);
    }

    // Dread: a low cluster that never resolves, and thin bowed strings above it as it rises.
    this.dread = ctx.createGain();
    this.dread.gain.value = 0;
    this.dreadTone = ctx.createBiquadFilter();
    this.dreadTone.type = 'lowpass';
    this.dreadTone.frequency.value = 90;
    this.dreadTone.Q.value = 2;
    this.dreadTone.connect(this.dread);
    this.dread.connect(this.master);
    this.dread.connect(this.wet);
    for (const [f, g] of [[36.7, 0.5], [38.9, 0.45], [55.3, 0.25], [73.1, 0.16], [466, 0.022], [494, 0.02], [523, 0.018], [1109, 0.008], [1175, 0.007]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 0.1 + Math.random() * 4.5 * (f > 200 ? 1 : 0.05);
      const depth = ctx.createGain();
      depth.gain.value = f * 0.008;
      wobble.connect(depth).connect(osc.frequency);
      const gain = ctx.createGain();
      gain.gain.value = g;
      osc.connect(gain).connect(this.dreadTone);
      osc.start();
      wobble.start();
    }
  }

  get awake(): boolean {
    return this.ctx.state === 'running';
  }

  private stereo(seconds: number, fill: Fill): AudioBuffer {
    const n = Math.floor(seconds * RATE);
    const b = this.ctx.createBuffer(2, n, RATE);
    for (const c of [0, 1]) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = fill(i / RATE, i);
    }
    return b;
  }

  private loop(b: AudioBuffer): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    src.start(0, Math.random() * b.duration);
    return src;
  }

  /** Loads the voices, all in one file, and cuts them apart. */
  async learn(): Promise<void> {
    const data = await (await fetch('./a/voices.mp3')).arrayBuffer();
    const all = (await this.ctx.decodeAudioData(data)).getChannelData(0);
    for (const [name, [from, length]] of Object.entries(places)) {
      const b = this.ctx.createBuffer(1, length!, RATE);
      b.copyToChannel(all.slice(from, from! + length!), 0);
      this.bank.set(name, b);
    }
  }

  mute(quiet: boolean): void {
    this.master.gain.setTargetAtTime(quiet ? 0 : 0.9, this.ctx.currentTime, 0.08);
  }

  hear(camera: THREE.Camera): void {
    const p = camera.getWorldPosition(new THREE.Vector3());
    const f = camera.getWorldDirection(new THREE.Vector3());
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  /** Plays a sound at a place, or inside the head when there is none. */
  play(name: string, at: THREE.Vector3 | null, volume = 1, rate = 1, delay = 0): void {
    if (!this.awake) return;
    const b = this.bank.get(name);
    if (!b) throw new Error(`No sound "${name}"`);
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    const send = this.ctx.createGain();
    send.gain.value = 0.55;
    gain.connect(send).connect(this.wet);
    if (at) gain.connect(this.panner(at)).connect(this.master);
    else gain.connect(this.master);
    src.start(this.ctx.currentTime + delay);
  }

  private panner(at: THREE.Vector3): PannerNode {
    return new PannerNode(this.ctx, {
      panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1.3, rolloffFactor: 0.9,
      positionX: at.x, positionY: at.y, positionZ: at.z,
    });
  }

  /** How hard the storm blows, and how open the house is to it. */
  wind(level: number, open: number, over = 1.5): void {
    const t = this.ctx.currentTime;
    this.storm.gain.setTargetAtTime(level, t, over / 3);
    this.stormTone.frequency.setTargetAtTime(260 + open * 3800, t, over / 3);
  }

  tension(level: number, over = 3): void {
    const t = this.ctx.currentTime;
    this.dread.gain.setTargetAtTime(level * 0.55, t, over / 3);
    this.dreadTone.frequency.setTargetAtTime(80 + level ** 2.2 * 2600, t, over / 3);
  }

  /** The music box: it runs down as it plays, slower and lower. */
  musicBox(at: THREE.Vector3, volume: number, tempo: number, sag: number): void {
    this.carol?.stop();
    if (!this.awake) return;
    const pan = this.panner(at);
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    gain.connect(pan).connect(this.master);
    const send = this.ctx.createGain();
    send.gain.value = 0.8;
    gain.connect(send).connect(this.wet);
    let i = 0, when = this.ctx.currentTime + 0.1, beats = 0;
    const timer = window.setInterval(() => {
      while (when < this.ctx.currentTime + 0.4) {
        const [note, length] = CAROL[i % CAROL.length]!;
        const tired = Math.min(0.62, (beats / 60) * sag);
        if (note !== null) {
          const src = this.ctx.createBufferSource();
          src.buffer = this.bank.get('tine')!;
          src.playbackRate.value = 2 ** ((note - tired * 7 + rnd() * 0.12) / 12);
          const g = this.ctx.createGain();
          g.gain.value = 0.7 + Math.random() * 0.3;
          src.connect(g).connect(gain);
          src.start(when + Math.random() * 0.03);
        }
        when += ((60 / tempo) * length * (1 + Math.random() * 0.05)) / (1 - tired);
        beats += length;
        i++;
      }
    }, 90);
    this.carol = {
      stop: () => {
        clearInterval(timer);
        gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      },
    };
  }

  hush(): void {
    this.carol?.stop();
    this.carol = null;
  }
}
