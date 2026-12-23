import * as THREE from 'three';

// What is under the cloth: hips, a spine, shoulders, elbows, wrists and fingers. The graphics card bends
// cloth, fur and their shadows round them, and the head and the hands are carried along.

type V3 = [number, number, number];
type Spring = { x: number; v: number; to: number; k: number };

/** Moves a point with the body, and gives back how it was turned. */
export const limbs = /* glsl */ `
  #ifdef SLEEVES
    attribute vec2 arm;
  #endif
  uniform vec3 uJoint[6], uArm[2], uSpine, uHip; uniform vec2 uWaist;
  mat3 turnX(float a){ float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
  mat3 turnY(float a){ float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
  mat3 turnZ(float a){ float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
  mat3 limbs(inout vec3 p){
    mat3 m = mat3(1.);
    vec3 rest = p;
    for (int i = 0; i < 2; i++) {
      vec3 S = uJoint[i * 3], E = uJoint[i * 3 + 1], H = uJoint[i * 3 + 2], a = E - S, b = H - E;
      float d = min(length(rest - S - a * clamp(dot(rest - S, a) / dot(a, a), 0., 1.)), length(rest - E - b * clamp(dot(rest - E, b) / dot(b, b), 0., 1.2)));
      float near = smoothstep(.165, .1, d) * step(0., rest.x * (float(i) * 2. - 1.) + .02);
      #ifdef SLEEVES
        near = i == 0 ? arm.x : arm.y;
      #endif
      float upper = near * smoothstep(-.03, .17, dot(rest - S, normalize(a))), fore = near * smoothstep(-.09, .07, dot(rest - E, normalize(b)));
      mat3 e = turnX(-uArm[i].z * fore);
      p = E + e * (p - E);
      mat3 s = turnZ((float(i) * 2. - 1.) * uArm[i].y * upper) * turnX(-uArm[i].x * upper);
      p = S + s * (p - S);
      m = s * e * m;
    }
    // One leg and then the other, under the cloth.
    float low = clamp(1. - rest.y / uWaist.x, 0., 1.);
    p.z += uHip.z * low * low * clamp(rest.x * 7., -1., 1.);
    float h = clamp((p.y - uWaist.x) / (uWaist.y - uWaist.x), 0., 1.4);
    vec3 c = vec3(0., uWaist.x, 0.);
    mat3 r = turnY(uSpine.y * h) * turnZ(uSpine.z * h) * turnX(uSpine.x * h);
    p = c + r * (p - c);
    p.xz += uHip.xy * smoothstep(0., 1., rest.y / uWaist.x);
    return r * m;
  }`;

const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const some = (a: number): number => (Math.random() * 2 - 1) * a;

/** What the story wants of a body. The rest it does by itself. */
export type Act = {
  /** Leaning forward, and each arm: raised, out to the side, bent. Left, then right. */
  lean: number; lift: V3[]; palm: number;
  /** How much it moves of its own accord, and how hard it drums with its fingers. How freely its arms wander.
   */
  lively: number; drum: number; free: number;
};
export const standing = (): Act => ({ lean: 0.02, lift: [[0.1, 0.03, 0.25], [0.12, 0.03, 0.3]], palm: 0.4, lively: 1, drum: 0.25, free: 1 });

export class Body {
  act = standing();
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly fingers = [0, 1].map(() => ({ uCurl: { value: new THREE.Vector2() } }));
  private readonly s: Record<string, Spring> = {};
  private readonly pins: { o: THREE.Object3D; at: THREE.Vector3; q: THREE.Quaternion; side: number }[] = [];
  private readonly joints: THREE.Vector3[];
  private readonly last = new THREE.Vector3(NaN);
  private next = { weight: 0, head: 0, arm: 0, tilt: 3 + Math.random() * 6, blink: 1 };
  private wish = { lift: [[0, 0, 0], [0, 0, 0]] as V3[] };
  private t = Math.random() * 100;
  private gait = 0;
  private stride = 0;
  private burst = 0;
  /** Turning of the head that goes on inside what the story asks for. */
  readonly nod = new THREE.Vector3();
  jaw = 0;
  /** The jaw as it was last left to itself. */
  chewed = 0;
  /** The eyelids: 0 open, 1 shut, below 0 torn wide. How long one blink takes, and whether it stares. */
  lid = 0;
  slow = 1;
  stare = false;
  private blink = 9;
  /** How far the shoulders follow a turned head. */
  turn = 0;
  onStep: () => void = () => {};

  constructor(shoulder: number, wide: number, stoop: number, bend: number, hands: [V3, V3]) {
    this.joints = hands.flatMap((h, i) => {
      const side = i ? 1 : -1, sx = side * 0.23 * wide;
      return [new THREE.Vector3(sx, shoulder - 0.12, stoop), new THREE.Vector3((sx + h[0]) / 2 + side * bend, (shoulder - 0.12 + h[1]) / 2 - 0.05, (stoop + h[2]) / 2 - 0.05), new THREE.Vector3(...h)];
    });
    this.uniforms = {
      uJoint: { value: this.joints }, uArm: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uSpine: { value: new THREE.Vector3() }, uHip: { value: new THREE.Vector3() },
      uWaist: { value: new THREE.Vector2(shoulder * 0.52, shoulder) }, uBreath: { value: 0 },
    };
  }

  /** `side`: -1 and 1 for what the left and the right hand carry, 0 for what sits on the spine. */
  pin(o: THREE.Object3D, side = 0): void { this.pins.push({ o, side, at: o.position.clone(), q: o.quaternion.clone() }); }

  private spring(name: string, dt: number): number {
    const s = (this.s[name] ??= { x: 0, v: 0, to: 0, k: 14 });
    // Two short steps: stays calm when a frame is long.
    for (let i = 0; i < 2; i++) { s.v += ((s.to - s.x) * s.k - s.v * 1.5 * Math.sqrt(s.k)) * dt * 0.5; s.x += s.v * dt * 0.5; }
    return s.x;
  }
  private aim(name: string, to: number, k: number): void { Object.assign((this.s[name] ??= { x: 0, v: 0, to, k }), { to, k }); }

  /** Takes a pose at once, for the moments when it appears. */
  snap(): void {
    this.next.arm = this.next.weight = this.next.head = 0;
    this.last.set(NaN, 0, 0);
    this.gait = 0;
    for (const s of Object.values(this.s)) { s.x = s.to = 0; s.v = 0; }
    this.act.lift.forEach((l, i) => ['lift', 'out', 'bend'].forEach((n, k) => { this.aim(n + i, l[k]!, 14); this.s[n + i]!.x = l[k]!; }));
    this.aim('lean', this.act.lean, 6);
    this.s.lean!.x = this.act.lean;
  }

  /** `at`: where it stands, so that it walks when it is moved. `holds`: its right hand has something in it. */
  move(dt: number, at: THREE.Vector3, holds: boolean, rock: number): void {
    const a = this.act, n = this.next, w = a.lively;
    this.t += dt;
    const t = this.t;
    // It shifts its weight from one foot to the other, and its shoulders follow late.
    if ((n.weight -= dt) < 0) {
      n.weight = 0.9 + Math.random() * 2.4;
      const hip = some(0.055) * w, k = 5 + Math.random() * 14;
      this.aim('hipx', hip, k);
      this.aim('hipz', some(0.03) * w, k);
      this.aim('side', (hip * 1.5 + some(0.05)) * w, k * 0.7);
      this.aim('twist', some(0.26) * w, k * 0.8);
      this.aim('lean', a.lean + some(0.07) * w, k * 0.6);
    }
    // The head: a look aside, sometimes in one snap, as birds do.
    if ((n.head -= dt) < 0) {
      n.head = 0.35 + Math.random() * 2;
      const k = Math.random() < 0.4 ? 170 : 16;
      this.aim('nodx', some(0.13) * w, k);
      this.aim('nody', some(0.3) * w, k);
      if (Math.random() < 0.5) this.aim('nodz', some(0.16) * w, k);
    }
    // And now and then it lays its head on its shoulder, slowly, too far.
    if ((n.tilt -= dt) < 0) { n.tilt = 5 + Math.random() * 7; n.head = 2.6; this.aim('nodz', (Math.random() < 0.5 ? -1 : 1) * (0.32 + Math.random() * 0.2) * w, 5); }
    if ((n.arm -= dt) < 0) {
      n.arm = 0.7 + Math.random() * 2;
      const i = Math.random() < 0.5 ? 0 : 1, big = Math.random() ** 2;
      this.wish.lift[i] = [big * 0.5, some(0.08), Math.random() * 0.55];
      if (Math.random() < 0.12) this.burst = 1;
    }
    this.burst = Math.max(0, this.burst - dt * 2.6);
    if ((n.blink -= dt) < 0) { n.blink = Math.random() < 0.18 ? 0.34 * this.slow : 1.1 + Math.random() * 4.6; this.blink = 0; }
    this.blink += dt / this.slow;
    const b = this.blink, shut = b < 0.075 ? b / 0.075 : b < 0.115 ? 1 : Math.max(0, 1 - (b - 0.115) / 0.19);
    this.lid += ((this.stare ? -0.35 : shut * shut * (3 - 2 * shut) + 0.05 * Math.sin(t * 0.7) - 0.16 * this.burst) - this.lid) * (1 - Math.exp(-dt * 60));
    const shake = this.burst * this.burst * Math.sin(t * 61) * w;

    // The walk comes from how fast it is being moved.
    const gone = Number.isFinite(this.last.x) ? Math.hypot(at.x - this.last.x, at.z - this.last.z) : 0;
    this.last.copy(at);
    const pace = gone < 0.4 ? Math.min(1, gone / Math.max(dt, 1e-3) / 0.38) : 0;
    this.gait += (pace - this.gait) * (1 - Math.exp(-dt * 7));
    if (gone < 0.4) {
      const before = Math.floor(this.stride);
      this.stride += gone / 0.3;
      if (Math.floor(this.stride) !== before) this.onStep();
    }
    const leg = Math.sin(this.stride * Math.PI), g = this.gait, lift = Math.abs(Math.cos(this.stride * Math.PI));

    const breath = Math.sin(t * 1.9) + 0.25 * Math.sin(t * 3.8 + 0.6);
    this.uniforms.uBreath!.value = breath * (0.6 + 0.4 * w);
    const spine = this.uniforms.uSpine!.value as THREE.Vector3, hip = this.uniforms.uHip!.value as THREE.Vector3;
    spine.set(this.spring('lean', dt) - 0.022 * breath * w + 0.05 * g + shake * 0.03, this.spring('twist', dt) + 0.2 * g * leg + this.turn, this.spring('side', dt) + 0.1 * g * leg + rock);
    hip.set(this.spring('hipx', dt) - 0.05 * g * leg, this.spring('hipz', dt), 0.17 * g * leg);
    const arms = this.uniforms.uArm!.value as THREE.Vector3[];
    for (const i of [0, 1]) {
      const own = holds && i ? 0.12 : w * a.free, l = a.lift[i]!, x = this.wish.lift[i]!;
      ['lift', 'out', 'bend'].forEach((name, k) => this.aim(name + i, l[k]! + x[k]! * own, 9 + 5 * i));
      arms[i]!.set(this.spring(`lift${i}`, dt) + (i ? 1 : -1) * 0.42 * g * leg * (holds && i ? 0.12 : w) + 0.02 * breath + shake * 0.12, this.spring(`out${i}`, dt), this.spring(`bend${i}`, dt) + 0.05 * Math.sin(t * 1.3 + i * 2) + shake * 0.15);
      const f = this.fingers[i]!.uCurl.value;
      f.set(holds && i ? 0.7 : 0.12 + 0.3 * Math.sin(t * 0.8 + i * 2.4) + 0.4 * this.burst, holds && i ? 0.02 : a.drum * (0.5 + 0.5 * Math.sin(t * 0.63 + i * 3)));
    }
    this.nod.set(this.spring('nodx', dt) + 0.02 * breath + shake * 0.12, this.spring('nody', dt) - shake * 0.2 - this.turn * 1.2, this.spring('nodz', dt) - rock * 1.4 + shake * 0.16);
    this.jaw = Math.max(0, 0.05 + 0.05 * breath + 0.1 * Math.max(0, Math.sin(t * 0.9)) * Math.sin(t * 7.3) ** 2) * w;
    this.carry(lift * 0.025 * g, holds);
  }

  /** The head and the hands, brought to where the cloth has gone. */
  private carry(up: number, holds: boolean): void {
    const spine = this.uniforms.uSpine!.value as THREE.Vector3, hip = this.uniforms.uHip!.value as THREE.Vector3, waist = this.uniforms.uWaist!.value as THREE.Vector2;
    const arms = this.uniforms.uArm!.value as THREE.Vector3[];
    const q = new THREE.Quaternion(), r = new THREE.Quaternion(), pivot = new THREE.Vector3(0, waist.x, 0);
    for (const pin of this.pins) {
      const p = pin.o.position.copy(pin.at);
      q.identity();
      if (pin.side) {
        const i = pin.side > 0 ? 1 : 0, S = this.joints[i * 3]!, E = this.joints[i * 3 + 1]!, arm = arms[i]!;
        if (pin.o.name === 'prop') p.copy(this.joints[i * 3 + 2]!);
        r.setFromAxisAngle(X, -arm.z);
        p.sub(E).applyQuaternion(r).add(E);
        q.copy(r);
        r.setFromAxisAngle(Z, pin.side * arm.y).multiply(new THREE.Quaternion().setFromAxisAngle(X, -arm.x));
        p.sub(S).applyQuaternion(r).add(S);
        q.premultiply(r);
      }
      const h = Math.min(1.4, Math.max(0, (p.y - waist.x) / (waist.y - waist.x)));
      r.setFromEuler(new THREE.Euler(spine.x * h, spine.y * h, spine.z * h, 'YZX'));
      p.sub(pivot).applyQuaternion(r).add(pivot);
      const k = Math.min(1, Math.max(0, pin.at.y / waist.x)), s = k * k * (3 - 2 * k);
      p.x += hip.x * s;
      p.z += hip.y * s;
      if (pin.o.name === 'prop') {
        // Its foot stays on the ground, and its middle goes with the hand.
        const H = this.joints[5]!;
        const dx = p.x - H.x, dz = p.z - H.z;
        p.set(pin.at.x + dx * 0.25, up, pin.at.z + dz * 0.25);
        pin.o.quaternion.setFromEuler(new THREE.Euler((dz * 0.75) / H.y, 0, (-dx * 0.75) / H.y)).multiply(pin.q);
        continue;
      }
      pin.o.quaternion.copy(q).premultiply(r).multiply(pin.q);
      // A hand turns at the wrist: palm to the front, or down on the table.
      if (pin.side && !(holds && pin.side > 0)) pin.o.quaternion.multiply(r.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pin.side * this.act.palm * Math.PI));
    }
  }
}
