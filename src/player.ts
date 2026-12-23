import * as THREE from 'three';

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const turn = (from: number, to: number): number => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

/** You: a pair of eyes that can turn, and that walk where the story takes them. */
export class Player {
  readonly at = new THREE.Vector3(0.1, 1.62, 2.3);
  /** Where the eyes are, a blink behind where the hand has turned them. */
  yaw = 0;
  pitch = -0.08;
  private wantYaw = 0;
  private wantPitch = -0.08;
  /** 0 to 1: how firmly something else turns your head. It stays where it was turned to. */
  pull = 0;
  readonly pullTo = new THREE.Vector3();
  lean = 0;
  still = false;
  /** While you may walk where you like: says where a step may end. */
  free: ((x: number, z: number) => [number, number]) | null = null;
  /** You are walking by your own will. */
  walking = false;
  /** The last touch turned the view, so it was not a tap. */
  dragged = false;
  private readonly go = new THREE.Vector2();
  onStep: () => void = () => {};
  /** The middle of the view, which is where a mouse always points. */
  private readonly middle = new THREE.Vector2();
  /** Where a finger last was. */
  private tap = new THREE.Vector2(0, 0);
  /** A mouse is used, and not a finger. */
  pointing = false;
  private route: THREE.Vector3[] = [];
  private speed = 1;
  private pace = 0;
  private gone = 0;
  private stepAt = 0;
  private arrive: (() => void) | null = null;
  private time = 0;
  private readonly keys = new Set<string>();
  private device: { yaw: number; pitch: number } | null = null;
  private deviceZero: number | null = null;

  constructor(readonly camera: THREE.PerspectiveCamera, surface: HTMLElement) {
    let touch: { id: number; x: number; y: number; fromX: number; fromY: number } | null = null;
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.pointing = true;
        // A jump is the pointer coming back into the window, not a hand.
        if (Math.hypot(e.movementX, e.movementY) < 260) this.turn(-e.movementX * 0.002, -e.movementY * 0.002);
      } else if (touch?.id === e.pointerId) {
        if (Math.hypot(e.clientX - touch.fromX, e.clientY - touch.fromY) > 9) this.dragged = true;
        this.tap.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
        this.turn(((e.clientX - touch.x) / innerWidth) * 1.9, ((e.clientY - touch.y) / innerHeight) * 1.5);
        touch.x = e.clientX;
        touch.y = e.clientY;
      }
    });
    surface.addEventListener('pointerdown', (e) => {
      this.dragged = false;
      this.pointing = e.pointerType === 'mouse';
      this.tap.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      if (e.pointerType !== 'mouse') touch = { id: e.pointerId, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY };
    });
    for (const end of ['pointerup', 'pointercancel'] as const) window.addEventListener(end, () => (touch = null));
    // By place on the keyboard, so it is the same on every layout.
    window.addEventListener('keydown', (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) this.keys.add(e.code); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    const q = new THREE.Quaternion(), e = new THREE.Euler(), back = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), z = new THREE.Vector3(0, 0, 1);
    window.addEventListener('deviceorientation', (o) => {
      if (o.alpha === null || o.beta === null || o.gamma === null || this.pointing) return;
      const r = Math.PI / 180;
      q.setFromEuler(e.set(o.beta * r, o.alpha * r, -o.gamma * r, 'YXZ')).multiply(back)
        .multiply(new THREE.Quaternion().setFromAxisAngle(z, -(screen.orientation?.angle ?? 0) * r));
      e.setFromQuaternion(q, 'YXZ');
      this.deviceZero ??= e.y;
      this.device = { yaw: e.y - this.deviceZero, pitch: e.x };
    });
  }

  /** By hand. While something else turns your head, your own neck is weak. */
  private turn(yaw: number, pitch: number): void {
    const own = 1 - 0.8 * this.pull;
    this.wantYaw += yaw * own;
    this.wantPitch = clamp(this.wantPitch + pitch * own, -1.2, 1.1);
  }

  /** The direction being pointed at: the middle of the view, or under the finger. */
  aim(): THREE.Vector3 {
    const m = this.spot();
    const v = new THREE.Vector3(m.x, -m.y, 0.5);
    return v.unproject(this.camera).sub(this.camera.position).normalize();
  }

  /** The same on the screen, from -1 to 1. */
  spot(): THREE.Vector2 { return this.pointing ? this.middle : this.tap; }

  /** How far off the middle of the view a place is, in radians. */
  off(p: THREE.Vector3): number {
    return this.camera.getWorldDirection(new THREE.Vector3()).angleTo(p.clone().sub(this.camera.position));
  }

  /** At once, as after a cut. */
  face(yaw: number, pitch = -0.08): void {
    if (this.device) { this.deviceZero = (this.deviceZero ?? 0) + this.device.yaw; this.device.yaw = 0; }
    this.yaw = this.wantYaw = yaw;
    this.pitch = this.wantPitch = pitch;
  }

  walk(route: [number, number][], speed = 0.95): Promise<void> {
    this.route = route.map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.speed = speed;
    return new Promise((done) => (this.arrive = done));
  }

  update(dt: number): void {
    this.time += dt;
    const next = this.route[0];
    const wish = next ? this.speed * (this.route.length === 1 ? clamp(Math.hypot(next.x - this.at.x, next.z - this.at.z) * 2 + 0.15, 0, 1) : 1) : 0;
    this.pace += (wish - this.pace) * Math.min(1, dt * 3.5);
    if (next) {
      const dx = next.x - this.at.x, dz = next.z - this.at.z, d = Math.hypot(dx, dz);
      const s = Math.min(d, this.pace * dt);
      if (d > 1e-4) {
        this.at.x += (dx / d) * s;
        this.at.z += (dz / d) * s;
      }
      this.gone += s;
      if (this.gone > this.stepAt) {
        this.stepAt = this.gone + 0.62;
        this.onStep();
      }
      if (d < (this.route.length > 1 ? 0.28 : 0.03)) {
        this.route.shift();
        if (!this.route.length) {
          const done = this.arrive;
          this.arrive = null;
          done?.();
        }
      }
    }
    const key = (...k: string[]): number => Number(k.some((c) => this.keys.has(c)));
    const side = key('KeyD') - key('KeyA'), ahead = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown');
    this.turn((key('ArrowLeft', 'KeyQ') - key('ArrowRight', 'KeyE')) * dt * 1.9, 0);
    this.walking = false;
    if (this.free) {
      if (side || ahead) { this.route = []; this.arrive = null; }
      const l = Math.hypot(side, ahead) || 1, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const wx = ((c * side - s * ahead) / l) * 1.5, wz = ((-s * side - c * ahead) / l) * 1.5;
      const k = 1 - Math.exp(-dt * 10);
      this.go.x += (wx - this.go.x) * k;
      this.go.y += (wz - this.go.y) * k;
      const v = this.go.length();
      if (v > 0.03) {
        const [x, z] = this.free(this.at.x + this.go.x * dt, this.at.z + this.go.y * dt);
        const d = Math.hypot(x - this.at.x, z - this.at.z);
        this.at.x = x;
        this.at.z = z;
        this.gone += d;
        this.pace = Math.max(this.pace, d / Math.max(dt, 1e-3));
        this.walking = Boolean(side || ahead);
        if (this.gone > this.stepAt) { this.stepAt = this.gone + 0.62; this.onStep(); }
      }
      if (this.route.length) this.walking = true;
    } else this.go.set(0, 0);
    const tiltedYaw = this.device?.yaw ?? 0, tiltedPitch = this.device ? this.device.pitch + 0.08 : 0;
    if (this.pull > 0) {
      const v = this.pullTo.clone().sub(this.camera.position);
      const k = 1 - Math.exp(-dt * 6 * Math.min(1, this.pull * 1.15));
      this.wantYaw += turn(this.wantYaw + tiltedYaw, Math.atan2(-v.x, -v.z)) * k;
      this.wantPitch += (Math.atan2(v.y, Math.hypot(v.x, v.z)) - this.wantPitch - tiltedPitch) * k;
    }
    // Just enough softness to hide the steps of the mouse, too little to feel.
    const k = 1 - Math.exp(-dt * 38);
    this.yaw += turn(this.yaw, this.wantYaw + tiltedYaw) * k;
    this.pitch += (clamp(this.wantPitch + tiltedPitch, -1.2, 1.1) - this.pitch) * k;
    const swing = this.gone * (Math.PI / 0.62), walking = Math.min(1, this.pace);
    const breath = Math.sin(this.time * 1.5) * 0.006;
    const c = this.camera;
    c.rotation.set(
      this.pitch + breath * 0.5 + Math.sin(this.time * 0.37) * 0.004 + Math.max(0, Math.sin(swing)) ** 3 * 0.009 * walking,
      this.yaw + Math.sin(this.time * 0.29) * 0.006,
      Math.sin(swing / 2) * 0.012 * walking + Math.sin(this.time * 0.41) * 0.003, 'YXZ',
    );
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(this.lean);
    c.position.set(
      this.at.x + f.x + Math.cos(this.yaw) * Math.sin(swing / 2) * 0.016 * walking,
      this.at.y + breath - (1 - Math.abs(Math.sin(swing / 2)) ** 0.7) * 0.042 * walking,
      this.at.z + f.z - Math.sin(this.yaw) * Math.sin(swing / 2) * 0.016 * walking,
    );
    c.updateMatrixWorld();
  }
}
