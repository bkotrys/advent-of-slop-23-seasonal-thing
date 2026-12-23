import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cow, grip, trunk } from './figures';
import type { Lid } from './faces';
import { strands } from './hair';
import { noise, scans, sculpt } from './sdf';
import { Words } from './words';

export const DOOR = new THREE.Vector3(-1.15, 1.35, -3.1);
export const MIRROR = new THREE.Vector3(2.5, 1.62, -1.4);
export const HATCH = new THREE.Vector3(-2.6, 1.3, -0.75);
export const WINDOW = new THREE.Vector3(1.2, 1.5, -3.1);
export const CLOCK = new THREE.Vector3(-2.35, 1.6, 1.25);
export const BARN = new THREE.Vector3(-40, 0, 0);
/** Where people sit: x, z and the way they face. The last is yours. */
export const SEATS: [number, number, number][] = [
  [-0.55, -0.98, 0], [0.55, -0.98, 0], [-1.62, -0.15, Math.PI / 2], [1.62, -0.15, -Math.PI / 2], [-0.55, 0.72, Math.PI], [0.55, 0.78, Math.PI],
];

const textures = new THREE.TextureLoader();
const models = new GLTFLoader();
const file = (name: string): string => `./a/${name}`;

const load = async (name: string, kind: 'd' | 'n' | 'a'): Promise<THREE.Texture> => {
  const t = await textures.loadAsync(file(`${name}_${kind}.jpg`));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (kind === 'd') t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const scanned = async (name: string, o: THREE.MeshStandardMaterialParameters = {}): Promise<THREE.MeshStandardMaterial> => {
  const [d, n, a] = await Promise.all([load(name, 'd'), load(name, 'n'), load(name, 'a')]);
  return new THREE.MeshStandardMaterial({ map: d, normalMap: n, aoMap: a, roughnessMap: a, metalness: 0, ...o });
};

/** A block whose picture keeps its real size: `tile` metres to one repeat. `turn` runs the boards the other way. */
const block = (w: number, h: number, d: number, x: number, y: number, z: number, tile: number, turn = false): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i) + x, py = p.getY(i) + y, pz = p.getZ(i) + z;
    let u: number, v: number;
    if (Math.abs(n.getX(i)) > 0.5) { u = pz; v = py; }
    else if (Math.abs(n.getY(i)) > 0.5) { u = px; v = pz; }
    else { u = px; v = py; }
    uv.setXY(i, (turn ? v : u) / tile, (turn ? u : v) / tile);
  }
  g.translate(x, y, z);
  return g;
};

const solidMesh = (g: THREE.BufferGeometry | THREE.BufferGeometry[], m: THREE.Material): THREE.Mesh => {
  const made = new THREE.Mesh(Array.isArray(g) ? mergeGeometries(g) : g, m);
  made.castShadow = true;
  made.receiveShadow = true;
  return made;
};

/** A candle's flame: a card that always faces the eye, and leans with the draught. */
export class Flame {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(size = 1) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.06 * size, 0.1 * size), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: Math.random() * 90 }, uLean: { value: 0 }, uPower: { value: 1 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv;
        vec4 at = modelViewMatrix * vec4(0., 0., 0., 1.);
        vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        vec4 up = viewMatrix * vec4(0., 1., 0., 0.);
        vec2 u = normalize(up.xy + 1e-4);
        vec2 q = vec2(position.x * s.x, (position.y + ${(0.036 * size).toFixed(4)}) * s.y);
        at.xy += vec2(u.y, -u.x) * q.x + u * q.y;
        gl_Position = projectionMatrix * at; }`,
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform float uTime, uLean, uPower;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){ vec2 p = vec2((vUv.x - .5) * 2., vUv.y);
          float y = p.y;
          p.x -= uLean * y * y * 1.1 + (n(vec2(y * 2.5 - uTime * 3.4, uTime * .7)) - .5) * .55 * y;
          float top = mix(.2, .84, uPower) + .07 * n(vec2(uTime * 6., 2.));
          float t = clamp((y - .13) / (top - .13), 0., 1.);
          float w = .27 * pow(max(sin(3.1416 * pow(t, .62)), 0.), .85) * (1. - .35 * t);
          float d = abs(p.x) / max(w, .001);
          float body = smoothstep(1., .35, d) * step(.13, y) * step(y, top);
          float core = smoothstep(.75, .0, d) * smoothstep(.05, .4, t);
          vec3 c = mix(vec3(1., .33, .05), vec3(1., .78, .38), core) * (2.2 + 7. * core);
          c = mix(c, vec3(.12, .25, 1.) * .9, smoothstep(.22, .0, t) * .8);
          c *= mix(.55, 1., smoothstep(.0, .35, t));
          float halo = exp(-length(vec2(p.x * 1.1, (y - .45) * 1.7)) * 4.6) * .03;
          gl_FragColor = vec4((c * body + vec3(1., .42, .12) * halo) * uPower, 1.); }`,
    }));
    this.mesh.frustumCulled = false;
  }
  update(dt: number, power: number, lean: number): void {
    const u = this.mesh.material.uniforms;
    u.uTime!.value += dt;
    u.uPower!.value = power;
    u.uLean!.value = lean;
    this.mesh.visible = power > 0.03;
  }
}

const brass = new THREE.MeshStandardMaterial({ color: 0x8a5f28, metalness: 1, roughness: 0.34 });
export const wax = new THREE.MeshPhysicalMaterial({ color: 0xd8c6a4, roughness: 0.42, emissive: 0xff8a3a, emissiveIntensity: 0.35, vertexColors: true });

/** A wax candle that has burned for a while, its foot at the origin. */
const candle = (h: number, r: number, seed: number): THREE.Mesh => {
  const g = sculpt((x, y, z) => {
    const a = Math.atan2(x, z), l = Math.hypot(x, z);
    const drip = Math.max(0, noise(a * 2.2 + seed, seed, 0) - 0.1) * 0.007 * (noise(a * 2.2, y * 9 + seed, 3) > -0.4 ? 1 : 0.2);
    const top = h + 0.004 * noise(a * 1.4 + seed, 0, 1) - 0.006 * Math.max(0, 1 - l / (r * 0.7));
    return Math.max(l - r - drip - 0.0012 * noise(x * 90, y * 40, z * 90), y - top, -y);
  }, [-r * 1.7, -0.004, -r * 1.7], [r * 1.7, h + 0.012, r * 1.7], 0.0021, (_x, y) => {
    const k = Math.min(1, Math.max(0, (y - h + 0.05) / 0.05));
    return [0.5 + 0.5 * k, 0.42 + 0.5 * k, 0.32 + 0.4 * k];
  }, 0.008);
  const m = new THREE.Mesh(g, wax);
  const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0011, 0.0014, 0.014, 6), new THREE.MeshBasicMaterial({ color: 0x0a0504 }));
  wick.position.y = h + 0.003;
  m.add(wick);
  return m;
};

const lathe = (points: [number, number][]): THREE.Mesh =>
  solidMesh(new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(90), 48), brass);

const candlestick = (): THREE.Mesh =>
  lathe([[0.002, 0], [0.058, 0.001], [0.06, 0.008], [0.045, 0.016], [0.02, 0.024], [0.012, 0.04], [0.021, 0.056], [0.012, 0.07], [0.009, 0.1], [0.012, 0.135], [0.023, 0.147], [0.013, 0.158], [0.03, 0.172], [0.031, 0.178], [0.015, 0.18]]);

export class World {
  readonly scene = new THREE.Scene();
  readonly room = new THREE.Group();
  readonly outside = new THREE.Group();
  readonly barn = new THREE.Group();
  readonly door = new THREE.Group();
  readonly hatch = new THREE.Group();
  readonly latch = new THREE.Group();
  frost!: THREE.MeshStandardMaterial;
  readonly held = new THREE.Group();
  readonly heldFlame = new Flame(1);
  readonly tableFlames = [new Flame(1), new Flame(0.92)];
  readonly lantern = new THREE.Group();
  readonly lanternFlame = new Flame(1.9);
  readonly heads: { root: THREE.Object3D; eyes: THREE.MeshStandardMaterial; lids: Lid[]; rest: number; high: number; flank: THREE.Object3D; big: number }[] = [];
  readonly chairs: THREE.Object3D[] = [];
  readonly rat = new THREE.Group();
  readonly hour = { hand: null as THREE.Object3D | null, minute: null as THREE.Object3D | null };
  /** Your candle. Its shadows are most of the picture. */
  readonly candle = new THREE.PointLight(0xffb27a, 1, 0, 2);
  readonly tableLight = new THREE.PointLight(0xffab70, 1, 0, 2);
  readonly stoveLight = new THREE.PointLight(0xff6a2a, 0.5, 5, 2);
  readonly starLight = new THREE.PointLight(0xff9a4c, 0, 0, 2);
  readonly moon = new THREE.DirectionalLight(0x8fb0e8, 0.9);
  readonly snow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  mirrorFrame!: THREE.Object3D;
  readonly words = new Words(0.03, 1.5, -3.1);

  constructor() {
    const { scene } = this;
    scene.background = new THREE.Color(0x04060b);
    scene.fog = new THREE.FogExp2(0x070b14, 0.05);
    scene.add(this.room, this.outside, this.barn, this.held);
    this.barn.position.copy(BARN);
    this.barn.visible = false;
    this.candle.castShadow = true;
    this.candle.shadow.mapSize.set(1024, 1024);
    this.candle.shadow.camera.near = 0.06;
    this.candle.shadow.camera.far = 14;
    this.candle.shadow.bias = -0.002;
    this.candle.shadow.normalBias = 0.012;
    this.candle.shadow.radius = 5;
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.02;
    const c = this.moon.shadow.camera;
    c.left = c.bottom = -9; c.right = c.top = 9; c.near = 1; c.far = 45;
    scene.add(this.candle, this.tableLight, this.stoveLight, this.starLight, this.moon, this.moon.target);
    this.moonOver('house');
    this.snow = this.flakes(7000, true);
    this.dust = this.flakes(700, false);
    scene.add(this.snow, this.dust);
  }

  moonOver(place: 'house' | 'barn'): void {
    if (place === 'house') {
      this.moon.position.set(9, 11, -17);
      this.moon.target.position.set(0, 0, -5);
      this.moon.intensity = 1.5;
    } else {
      this.moon.position.set(BARN.x - 15, 9, 5);
      this.moon.target.position.copy(BARN);
      this.moon.intensity = 2.4;
    }
  }

  async build(tick: () => void): Promise<void> {
    const t = <T>(p: Promise<T>): Promise<T> => p.then((v) => (tick(), v));
    const model = (name: string): Promise<THREE.Group> => t(models.loadAsync(file(`${name}.glb`)).then((g) => {
      g.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      return g.scene;
    }));
    const [floor, wall, plaster, planks, linen, snow, chair, mirror, clock, plate, bowl, frame, lantern, cabinet, stove, jug, spoon, bucket, rat] = await Promise.all([
      t(scanned('old_wooden_floor_01', { color: 0x8f918e })), t(scanned('raw_plank_wall', { color: 0x858b90 })), t(scanned('clay_plaster', { color: 0x9a9080 })),
      t(scanned('weathered_planks', { color: 0x8f9290 })), t(scanned('rough_linen', { color: 0xcfc6b4, side: THREE.DoubleSide })), t(scanned('snow_02')),
      model('painted_wooden_chair_01'), model('ornate_mirror_01'), model('vintage_grandfather_clock_01'), model('carved_wooden_plate'),
      model('wooden_bowl_01'), model('hanging_picture_frame_01'), model('wooden_lantern_01'), model('painted_wooden_cabinet'),
      model('barrel_stove'), model('jug_01'), model('wooden_spoon'), model('wooden_bucket_01'), model('street_rat'),
    ]);
    const cloth = linen as THREE.MeshStandardMaterial;
    scans.linen = { d: cloth.map!, n: cloth.normalMap! };
    this.shell(floor, wall, plaster, planks);
    this.table(linen, planks, plate, bowl, jug, spoon);
    this.furnish(chair, mirror, clock, frame, cabinet, stove, bucket, rat);
    this.wild(snow);
    this.stable(planks, floor, lantern, bucket);
    this.candleInHand();
  }

  private shell(floor: THREE.Material, wall: THREE.Material, plaster: THREE.Material, planks: THREE.Material): void {
    const T = 1.9, H = 2.45, D = 0.22;
    this.room.add(solidMesh(block(5.6, 0.1, 6.6, 0, -0.05, 0, 2.2), floor));
    const walls: THREE.BufferGeometry[] = [
      // North: a door and a window.
      block(1.2, H, D, -2.225, H / 2, -3.21, T), block(0.95, H - 2.02, D, DOOR.x, 2.02 + (H - 2.02) / 2, -3.21, T),
      block(1.38, H, D, 0.015, H / 2, -3.21, T), block(1, 0.98, D, WINDOW.x, 0.49, -3.21, T),
      block(1, H - 1.98, D, WINDOW.x, 1.98 + (H - 1.98) / 2, -3.21, T), block(1.12, H + 0.3, D, 2.26, H / 2, -3.21, T),
      block(5.7, H + 0.3, D, 0, H / 2, 3.21, T), block(D, H + 0.3, 6.6, 2.71, H / 2, 0, T),
      // West: the way to the barn.
      block(D, H + 0.3, 2.07, -2.71, H / 2, -2.26, T), block(D, H + 0.3, 3.55, -2.71, H / 2, 1.5, T), block(D, H - 1.92, 0.95, -2.71, 1.92 + (H - 1.92) / 2, HATCH.z, T),
    ];
    this.room.add(solidMesh(walls, wall), this.words.mesh);
    // The moon's light must not creep in where wall and floor meet: a second, unseen skin outside keeps it out.
    const skin = new THREE.Mesh(mergeGeometries([
      block(0.04, 3.4, 7, 2.79, 0.9, 0, T), block(0.04, 3.4, 2.2, -2.79, 0.9, -2.4, T), block(0.04, 3.4, 3.7, -2.79, 0.9, 1.6, T), block(5.9, 3.4, 0.04, 0, 0.9, 3.29, T), block(6, 0.04, 7, 0, 2.66, 0, T),
      block(1.35, 3.4, 0.04, -2.3, 0.9, -3.29, T), block(1.36, 3.4, 0.04, 0.015, 0.9, -3.29, T), block(1.25, 3.4, 0.04, 2.33, 0.9, -3.29, T), block(1, 1.3, 0.04, WINDOW.x, 0.32, -3.29, T), block(1, 0.7, 0.04, WINDOW.x, 2.35, -3.29, T), block(1, 0.6, 0.04, DOOR.x, 2.34, -3.29, T),
    ]), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    skin.castShadow = true;
    this.room.add(skin);
    this.room.add(solidMesh(block(5.8, 0.24, 6.8, 0, H + 0.12, 0, 1.4, true), planks));
    const beams = [-2.2, -0.75, 0.75, 2.2].map((z) => block(5.4, 0.17, 0.15, 0, H - 0.08, z, 1.1, true));
    // Posts, lintels and sills.
    const x = DOOR.x, w = WINDOW.x;
    beams.push(
      block(0.1, 2.06, 0.3, x - 0.51, 1.03, -3.17, 1), block(0.1, 2.06, 0.3, x + 0.51, 1.03, -3.17, 1), block(1.16, 0.12, 0.31, x, 2.08, -3.17, 1, true),
      block(0.09, 1.12, 0.3, w - 0.51, 1.48, -3.17, 1), block(0.09, 1.12, 0.3, w + 0.51, 1.48, -3.17, 1),
      block(1.12, 0.09, 0.3, w, 2.0, -3.17, 1, true), block(1.24, 0.06, 0.4, w, 0.96, -3.13, 1, true),
      block(0.03, 1, 0.05, w, 1.48, -3.2, 1), block(1, 0.03, 0.05, w, 1.55, -3.2, 1, true),
      block(0.3, 2, 0.1, -2.67, 1, HATCH.z - 0.5, 1), block(0.3, 2, 0.1, -2.67, 1, HATCH.z + 0.5, 1), block(0.31, 0.12, 1.12, -2.67, 1.98, HATCH.z, 1, true),
    );
    this.room.add(solidMesh(beams, planks));

    const leaf = (group: THREE.Group, width: number, height: number): void => {
      const boards = Array.from({ length: 5 }, (_, i) =>
        block(width / 5 - 0.006, height, 0.045 + (i % 2) * 0.006, (width / 5) * (i + 0.5), height / 2, 0, 0.9 + i * 0.07));
      boards.push(block(width - 0.08, 0.13, 0.03, width / 2, 0.36, 0.035, 0.8, true), block(width - 0.08, 0.13, 0.03, width / 2, height - 0.36, 0.035, 0.8, true));
      group.add(solidMesh(boards, planks));
    };
    const iron = new THREE.MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.85, roughness: 0.55 });
    leaf(this.door, 0.92, 2.0);
    this.door.position.set(x - 0.46, 0.01, -3.13);
    const plateIron = solidMesh(new THREE.BoxGeometry(0.05, 0.2, 0.012), iron);
    plateIron.position.set(0.83, 1.04, 0.058);
    const bar = solidMesh(new THREE.CapsuleGeometry(0.009, 0.16, 4, 10), iron);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(-0.05, 0, 0.03);
    this.latch.position.set(0.83, 1.06, 0.06);
    this.latch.add(bar);
    this.door.add(plateIron, this.latch);
    leaf(this.hatch, 0.9, 1.9);
    this.hatch.position.set(-2.62, 0.01, HATCH.z + 0.45);
    this.hatch.rotation.y = Math.PI / 2;
    const ring = solidMesh(new THREE.TorusGeometry(0.05, 0.008, 8, 24), iron);
    ring.position.set(0.8, 1, 0.05);
    this.hatch.add(ring);
    // Nothing behind it but dark.
    const dark = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.3), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    dark.position.set(-2.86, 1.1, HATCH.z);
    dark.rotation.y = Math.PI / 2;
    this.room.add(this.door, this.hatch, dark);

    // Frost on the panes.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const im = g.createImageData(256, 256);
    for (let i = 0; i < 65536; i++) {
      const px = (i % 256) / 256, py = Math.floor(i / 256) / 256;
      const edge = Math.max(Math.abs((px * 2) % 1 - 0.5), Math.abs((py * 1.8) % 1 - 0.5)) * 2;
      const fern = Math.abs(noise(px * 26, py * 26, noise(px * 7, py * 7, 1) * 4)) ** 0.5;
      const a = Math.max(0, edge * 1.25 - 0.62 + (1 - fern) * 0.55);
      im.data.set([150, 170, 200, Math.min(215, a * 235)], i * 4);
    }
    g.putImageData(im, 0, 0);
    const frost = new THREE.CanvasTexture(c);
    frost.colorSpace = THREE.SRGBColorSpace;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.02), new THREE.MeshStandardMaterial({ map: frost, transparent: true, roughness: 0.25, depthWrite: false }));
    pane.position.set(w, 1.48, -3.215);
    this.frost = pane.material;
    this.room.add(pane);
    void plaster;
    const oven = solidMesh([block(1.25, 1.2, 1.1, -1.95, 0.6, 2.62, 1.3), block(0.95, 1.3, 0.8, -2.12, 1.8, 2.75, 1.3)], plaster);
    this.room.add(oven);
  }

  private table(linen: THREE.Material, planks: THREE.Material, plate: THREE.Object3D, bowl: THREE.Object3D, jug: THREE.Object3D, spoon: THREE.Object3D): void {
    const top = 0.76, cx = 0, cz = -0.13, hx = 1.06, hz = 0.43;
    const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => block(0.08, 0.74, 0.08, cx + a! * 0.95, 0.37, cz + b! * 0.34, 1));
    legs.push(block(hx * 2, 0.04, hz * 2, cx, top - 0.025, cz, 1, true));
    this.room.add(solidMesh(legs, planks));
    // The cloth: flat over the hay, then falling in folds.
    const N = 190, M = 110, drop = 0.36;
    const g = new THREE.PlaneGeometry(1, 1, N, M);
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2 * (hx + drop), v = p.getY(i) * 2 * (hz + drop);
      const ix = Math.min(hx, Math.max(-hx, u)), iz = Math.min(hz, Math.max(-hz, v));
      const ox = u - ix, oz = v - iz, d = Math.hypot(ox, oz);
      const lump = 0.007 * noise(u * 5, v * 5, 1) + 0.004 * noise(u * 14, v * 14, 2) + 0.0025 * Math.exp(-(((u * 1.5) % 0.75) ** 2) * 900);
      if (d < 1e-5) p.setXYZ(i, cx + u, top + 0.004 + lump, cz - v);
      else {
        const round = Math.min(1, d / 0.03);
        const s = u - v * Math.sign(ox * oz || 1);
        const wave = (Math.sin(s * 17 + 2 * noise(s * 3, 0, 0)) * 0.026 + 0.012 * noise(s * 11, d * 4, 5)) * Math.min(1, d / 0.22);
        const outward = 0.012 * round + Math.max(-0.012, wave) + d * 0.07;
        p.setXYZ(i, cx + ix + (ox / d) * outward, top + 0.004 + lump * (1 - round) - Math.max(0, d - 0.008), cz - iz - (oz / d) * outward);
      }
      uv.setXY(i, u / 0.62, v / 0.62);
    }
    g.computeVertexNormals();
    this.room.add(solidMesh(g, linen));
    // Hay under the cloth, as it is done, sticking out at the edge.
    const line = new THREE.BufferGeometry();
    const pts: number[] = [], ns: number[] = [];
    for (let i = 0; i < 500; i++) {
      // In wisps, not in a row.
      const s = i % 2 ? 1 : -1, x = [-0.78, -0.55, -0.16, 0.34, 0.6][i % 5]! + (Math.random() + Math.random() - 1) * [0.05, 0.16, 0.04, 0.1, 0.03][i % 5]! * 2;
      pts.push(cx + x, top + 0.006, cz + s * (hz - 0.02));
      ns.push((Math.random() - 0.5) * 1.2, (Math.random() - 0.4) * 0.8, s);
    }
    line.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    line.setAttribute('normal', new THREE.Float32BufferAttribute(ns, 3));
    const hay = strands('', line, { count: 190, length: 0.085, width: 0.0009, fall: 0.35, lie: 0, tuft: 0, curl: 0.15, colors: [[0.5, 0.38, 0.17], [0.28, 0.2, 0.08]] });
    this.room.add(hay);

    const beet = new THREE.MeshPhysicalMaterial({ color: 0x2c0206, roughness: 0.04, clearcoat: 1 });
    const settings: [number, number][] = [[-0.55, -0.4], [0.55, -0.4], [-0.88, -0.13], [0.88, -0.13], [-0.55, 0.14], [0.55, 0.14]];
    settings.forEach(([x, z], i) => {
      const a = plate.clone();
      a.position.set(cx + x, top + 0.008, cz + z);
      a.scale.setScalar(0.88);
      a.rotation.y = i * 1.3;
      this.room.add(a);
      // The last place is laid, and empty.
      if (i < 5) {
        const b = bowl.clone();
        b.scale.setScalar(0.52);
        b.position.set(cx + x, top + 0.021, cz + z);
        b.rotation.y = i * 2.1;
        const soup = new THREE.Mesh(new THREE.CircleGeometry(0.066, 40), beet);
        soup.rotation.x = -Math.PI / 2;
        soup.position.set(cx + x, top + 0.052, cz + z);
        this.room.add(b, soup);
      }
      const s = spoon.clone();
      s.scale.setScalar(0.62);
      const [, , turn] = SEATS[i]!;
      s.position.set(cx + x + Math.cos(turn) * 0.16, top + 0.022, cz + z - Math.sin(turn) * 0.16);
      s.rotation.y = turn + 0.1;
      this.room.add(s);
    });
    const j = jug.clone();
    j.position.set(0.24, top + 0.008, cz - 0.1);
    j.rotation.y = 2.2;
    this.room.add(j);
    // The wafer, broken.
    const wafer = new THREE.MeshPhysicalMaterial({ color: 0xe9e2d0, roughness: 0.7, side: THREE.DoubleSide });
    for (const [x, z, r] of [[-0.02, 0.02, 0.3], [0.05, 0.035, 0.75]] as const) {
      const w = solidMesh(new THREE.BoxGeometry(0.065, 0.0015, 0.1), wafer);
      w.position.set(cx + x, top + 0.013 + r * 0.004, cz + z);
      w.rotation.set(0.02, r, 0.03);
      this.room.add(w);
    }
    [[-0.17, -0.02, 0.15], [0.02, -0.21, 0.11]].forEach(([x, z, h], i) => {
      const stick = candlestick();
      stick.position.set(cx + x!, top + 0.008, cz + z!);
      const wx = candle(h!, 0.0125, i * 7 + 2);
      wx.position.y = 0.176;
      wx.castShadow = false;
      this.tableFlames[i]!.mesh.position.set(0, 0.176 + h! + 0.002, 0);
      stick.add(wx, this.tableFlames[i]!.mesh);
      this.room.add(stick);
    });
    this.tableLight.position.set(cx - 0.08, top + 0.39, cz - 0.1);
  }

  private furnish(chair: THREE.Object3D, mirror: THREE.Object3D, clock: THREE.Object3D, frame: THREE.Object3D, cabinet: THREE.Object3D, stove: THREE.Object3D, bucket: THREE.Object3D, rat: THREE.Object3D): void {
    chair.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).color.set(0x5e5145);
    });
    SEATS.forEach(([x, z, turn], i) => {
      const c = chair.clone();
      c.position.set(x, 0, z);
      c.rotation.y = turn + (i === 5 ? 0.42 : (i % 3 - 1) * 0.07);
      if (i === 5) c.position.set(x + 0.14, 0, z + 0.16);
      this.chairs.push(c);
      this.room.add(c);
    });
    mirror.scale.setScalar(1.75);
    mirror.position.set(2.59, MIRROR.y, MIRROR.z);
    mirror.rotation.y = -Math.PI / 2;
    this.mirrorFrame = mirror;
    this.room.add(mirror);

    clock.position.set(-2.38, 0, CLOCK.z);
    clock.rotation.y = Math.PI / 2;
    this.hour.hand = clock.getObjectByName('vintage_grandfather_clock_01_HourHand') ?? null;
    this.hour.minute = clock.getObjectByName('vintage_grandfather_clock_01_MinuteHand') ?? null;
    this.room.add(clock);

    [[-0.35, 1.62, 0.78], [0.45, 1.58, 0.92], [1.2, 1.66, 0.7]].forEach(([x, y, s], i) => {
      const f = frame.clone();
      f.position.set(x!, y!, 3.09);
      f.scale.setScalar(s!);
      f.rotation.set(0, Math.PI, [0.012, -0.03, 0.02][i]!);
      f.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.Material;
        if (m.name.endsWith('artwork')) o.material = new THREE.MeshStandardMaterial({ map: portrait(i), roughness: 0.55 });
        else if (m.name.endsWith('glass')) o.visible = false;
        else o.material = Object.assign((m as THREE.MeshStandardMaterial).clone(), { color: new THREE.Color(0x4a3520) });
      });
      this.room.add(f);
    });
    cabinet.position.set(2.3, 0, 1.75);
    cabinet.rotation.y = -Math.PI / 2;
    this.room.add(cabinet);
    stove.position.set(-0.95, 0, 2.7);
    stove.scale.setScalar(0.92);
    this.room.add(stove);
    this.stoveLight.position.set(-0.95, 0.35, 2.2);
    const b = bucket.clone();
    b.position.set(-2.15, 0, -2.5);
    this.room.add(b);
    this.rat.add(rat);
    rat.scale.setScalar(1.7);
    this.rat.visible = false;
    this.room.add(this.rat);
  }

  private wild(material: THREE.MeshStandardMaterial): void {
    const g = new THREE.PlaneGeometry(70, 60, 260, 220);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -33.3);
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const path = Math.exp(-(((x - DOOR.x) / 1.3) ** 2));
      const drift = 0.38 * noise(x * 0.16, z * 0.16, 0) + 0.12 * noise(x * 0.55, z * 0.55, 4) + 0.03 * noise(x * 2.3, z * 2.3, 9);
      p.setY(i, -0.09 + drift * (1 - path * 0.9) * Math.min(1, (-z - 3.2) / 3) + Math.max(0, -z - 16) * 0.05 - path * 0.03);
      uv.setXY(i, x / 2.4, z / 2.4);
    }
    g.computeVertexNormals();
    material.color.set(0xc8d2e4);
    const ground = new THREE.Mesh(g, material);
    ground.receiveShadow = true;
    this.outside.add(ground);

    // Firs, from one branch drawn on a card.
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const d = c.getContext('2d')!;
    d.lineCap = 'round';
    const twig = (x: number, y: number, a: number, l: number, deep: number): void => {
      for (let i = 0; i < l; i += 1.6) {
        const u = i / l, px = x + Math.cos(a) * i, py = y + Math.sin(a) * i, len = (15 - deep * 4) * (1 - u * 0.65);
        for (const s of [-1, 1]) {
          const na = a + s * (0.75 + Math.random() * 0.35);
          d.strokeStyle = Math.random() < 0.3 ? '#c3ccd8' : `rgb(${14 + Math.random() * 14},${24 + Math.random() * 18},${18 + Math.random() * 12})`;
          d.lineWidth = 1.5;
          d.beginPath();
          d.moveTo(px, py);
          d.lineTo(px + Math.cos(na) * len, py + Math.sin(na) * len);
          d.stroke();
        }
      }
    };
    twig(128, 4, Math.PI / 2, 246, 0);
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) twig(128, 22 + i * 26, Math.PI / 2 - s * 0.85, 108 * (1 - i / 9.5), 1);
    const needle = new THREE.CanvasTexture(c);
    needle.colorSpace = THREE.SRGBColorSpace;
    needle.anisotropy = 4;
    const cards: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 17; k++) {
      const u = k / 16, len = 1.75 * (1 - u) + 0.22, n = Math.round(11 - u * 5);
      for (let i = 0; i < n; i++) {
        const card = new THREE.PlaneGeometry(len * 0.78, len, 1, 3);
        const q = card.getAttribute('position');
        for (let v = 0; v < q.count; v++) {
          const away = 0.5 - q.getY(v) / len;
          q.setXYZ(v, q.getX(v), -away * len * 0.28 - away * away * len * 0.3, away * len * 0.92);
        }
        card.rotateY((i / n) * Math.PI * 2 + k * 1.7);
        card.translate(0, 0.7 + u * 5.6, 0);
        cards.push(card);
      }
    }
    const tree = mergeGeometries(cards);
    tree.computeVertexNormals();
    const trees = new THREE.InstancedMesh(tree, new THREE.MeshStandardMaterial({ map: needle, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 1 }), 74);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 74; i++) {
      let x: number, z: number;
      do {
        x = (Math.random() * 2 - 1) * 20;
        z = -9 - Math.random() ** 1.3 * 20;
      } while (Math.abs(x - DOOR.x) < 3.1 + Math.max(0, -z - 16) * -0.15);
      const s = 0.85 + Math.random() * 0.75;
      m.compose(new THREE.Vector3(x, -0.4 + Math.max(0, -z - 16) * 0.05, z), q.setFromAxisAngle(up, Math.random() * 7), new THREE.Vector3(s, s * (0.9 + Math.random() * 0.4), s));
      trees.setMatrixAt(i, m);
    }
    trees.castShadow = true;
    trees.receiveShadow = true;
    trees.frustumCulled = false;
    this.outside.add(trees);
  }

  private stable(planks: THREE.MeshStandardMaterial, floor: THREE.MeshStandardMaterial, lantern: THREE.Object3D, bucket: THREE.Object3D): void {
    const { barn } = this;
    const boards: THREE.BufferGeometry[] = [];
    const W = 3.1, L = 5, H = 3.1;
    const board = (x: number, z: number, along: 'x' | 'z', h: number): void => {
      const w = 0.17 + Math.random() * 0.05;
      const g = block(along === 'x' ? w : 0.03, h, along === 'x' ? 0.03 : w, 0, h / 2, 0, 1.1);
      const uv = g.getAttribute('uv');
      const shift = Math.random();
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + shift, uv.getY(i) + shift * 3);
      g.rotateX((Math.random() - 0.5) * 0.008);
      g.rotateZ((Math.random() - 0.5) * 0.012);
      g.translate(x, Math.random() * 0.05, z);
      boards.push(g);
    };
    for (let z = -L; z <= L; z += 0.222) { board(-W, z, 'z', H); board(W, z, 'z', H); }
    for (let x = -W; x <= W; x += 0.222) { board(x, -L, 'x', H + 0.6); if (Math.abs(x) > 0.6) board(x, L, 'x', H + 0.6); }
    for (const s of [-1, 1]) {
      const roof = block(3.7, 0.05, 2 * L + 0.6, 0, 0, 0, 1.4);
      roof.rotateZ(-s * 0.42);
      roof.translate(s * 1.6, H + 0.62, 0);
      boards.push(roof);
      // Stalls, open at the top.
      for (const z of [-3.2, -1.2, 0.8, 2.8]) boards.push(block(1.5, 1.35, 0.05, s * (W - 0.75), 0.68, z, 1.1, true), block(0.13, 2.7, 0.13, s * (W - 1.5), 1.35, z, 1));
      for (const y of [0.3, 0.62, 0.94]) boards.push(block(0.045, 0.2, 6, s * (W - 1.5), y, -0.2, 1.1));
    }
    for (const z of [-3.2, -1.2, 0.8, 2.8]) boards.push(block(2 * W, 0.17, 0.15, 0, 2.72, z, 1.1, true));
    barn.add(solidMesh(boards, planks));
    const ground = new THREE.PlaneGeometry(2 * W, 2 * L, 90, 120);
    ground.rotateX(-Math.PI / 2);
    const gp = ground.getAttribute('position');
    for (let i = 0; i < gp.count; i++) gp.setY(i, 0.05 * noise(gp.getX(i) * 1.7, 0, gp.getZ(i) * 1.7));
    ground.computeVertexNormals();
    const earth = floor.clone();
    earth.color.set(0x2e241a);
    barn.add(solidMesh(ground, earth));
    const hay = strands('', ground, { count: 52000, length: 0.24, width: 0.0026, fall: 0.12, lie: 0, tuft: 0, curl: 0.25, strewn: true, colors: [[0.4, 0.32, 0.18], [0.16, 0.12, 0.065]] });
    barn.add(hay);

    [[-1, -2.2, 1], [-1, -0.2, 0.93], [-1, 1.8, 1.05], [1, -2.2, 1.04], [1, -0.2, 1], [1, 1.8, 0.95]].forEach(([s, z, k], i) => {
      const { root, eyes, lids } = cow(i % 2 === 0);
      // The head turns at the shoulders; the body stands along the wall.
      const neck = new THREE.Group(), body = trunk();
      root.position.set(0, 0.1, 0.52);
      neck.add(root);
      for (const g of [neck, body]) {
        g.scale.setScalar(1.12 * k!);
        g.position.set(s! * (W - 1.12), 1.27 - (i % 3) * 0.05, z! - 0.2);
        barn.add(g);
      }
      const rest = Math.PI - s! * 0.25;
      neck.rotation.y = rest;
      this.heads.push({ root: neck, eyes, lids, rest, high: neck.position.y, flank: body, big: 1.12 * k! });
    });
    // Moonlight between the boards, seen in the dust.
    const beams: number[] = [], fade: number[] = [];
    for (const z of [-3.9, -2.55, -1.45, 0.35, 1.7, 2.9]) {
      const w = 0.03 + Math.random() * 0.05;
      for (let i = 0; i < 12; i++) {
        const [y0, y1] = [(i / 12) * 2.9, ((i + 1) / 12) * 2.9];
        const at = (y: number, u: number, side: number): void => {
          beams.push(-W + 0.03 + (15 / 9) * y * u, y * (1 - u), z - (5 / 9) * y * u + side * w);
          fade.push(1 - u * 0.8);
        };
        for (const [y, u, q] of [[y0, 0, -1], [y1, 0, -1], [y1, 1, 1], [y0, 0, -1], [y1, 1, 1], [y0, 1, 1]] as const) at(y, u, q);
      }
    }
    const shafts = new THREE.BufferGeometry();
    shafts.setAttribute('position', new THREE.Float32BufferAttribute(beams, 3));
    shafts.setAttribute('fade', new THREE.Float32BufferAttribute(fade, 1));
    barn.add(new THREE.Mesh(shafts, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float fade; varying float vF; varying vec3 vP; void main(){ vF = fade; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float vF; varying vec3 vP; void main(){ float n = .7 + .3 * sin(vP.y * 9. + vP.x * 7.) * sin(vP.x * 5. - vP.y * 3.); gl_FragColor = vec4(vec3(.0055, .0085, .015) * vF * vF * n, 1.); }',
    })));
    lantern.position.y = -0.52;
    lantern.scale.setScalar(1.25);
    lantern.traverse((o) => {
      o.castShadow = false;
      if (o instanceof THREE.Mesh && (o.material as THREE.Material).name.endsWith('glass')) o.visible = false;
    });
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0x20180f, roughness: 1 }));
    cord.position.y = 0.5;
    this.lanternFlame.mesh.position.y = -0.36;
    this.lantern.add(lantern, cord, this.lanternFlame.mesh);
    this.lantern.position.set(0, 1.85, -1.2);
    barn.add(this.lantern);
    const b = bucket.clone();
    b.position.set(1.2, 0.02, 1.5);
    barn.add(b);
  }

  private candleInHand(): void {
    const dish = lathe([[0.001, 0], [0.05, 0.001], [0.066, 0.01], [0.069, 0.016], [0.062, 0.012], [0.045, 0.006], [0.019, 0.007], [0.016, 0.018], [0.0165, 0.034], [0.0205, 0.038], [0.014, 0.039]]);
    const loop = solidMesh(new THREE.TorusGeometry(0.018, 0.0032, 8, 24), brass);
    loop.position.set(0.079, 0.014, 0);
    const wx = candle(0.092, 0.0128, 5);
    wx.position.y = 0.03;
    this.heldFlame.mesh.position.y = 0.124;
    this.held.add(dish, loop, wx, this.heldFlame.mesh, grip());
    // So near the flame everything would burn out: these take a fraction of its light.
    this.held.traverse((o) => {
      o.castShadow = false;
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
      if (o.material !== brass && o.material !== wax) o.material.color.setScalar(0.085);
    });
  }

  /** Snow outside, dust inside: points that wrap around the eye. */
  private flakes(count: number, snow: boolean): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from({ length: count * 3 }, () => Math.random()), 3));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: snow ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uWind: { value: 1 }, uIn: { value: 0 }, uCandle: { value: new THREE.Vector3() }, uPower: { value: 1 }, uScale: { value: 1 } },
      vertexShader: /* glsl */ `uniform float uTime, uWind, uIn, uScale; uniform vec3 uCandle; varying float vA; varying float vLit;
        void main(){ vec3 b = ${snow ? 'vec3(15., 7., 15.)' : 'vec3(4., 2.6, 4.)'};
          vec3 p = position * b;
          float k = fract(position.x * 91.7 + position.z * 13.3);
          ${snow
            ? 'p += vec3(uTime * (1.1 + k) * uWind + sin(uTime * 1.3 + k * 40.) * .25, -uTime * (.75 + k * .7), uTime * (.5 + k) * uWind + cos(uTime + k * 50.) * .2);'
            : 'p += vec3(sin(uTime * .11 + k * 40.) * .4 + uTime * .02, uTime * -.013 * (k + .4), cos(uTime * .09 + k * 30.) * .4);'}
          vec3 c = cameraPosition;
          p = mod(p - c + b * .5, b) + c - b * .5;
          bool room = abs(p.x) < 2.75 && p.z > -3.3 && p.z < 3.4;
          vA = ${snow ? '(room ? uIn * smoothstep(1.2, -3.2, p.z) * step(abs(p.x + 1.15), 1.1 + (p.z + 3.2) * .3) : step(p.z, -3.3))' : '1.'};
          float dl = distance(p, uCandle);
          vLit = 1. / (.08 + dl * dl);
          vec4 m = viewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * m;
          gl_PointSize = uScale * ${snow ? '(7. + 10. * k)' : '(1.6 + 2.2 * k)'} / max(-m.z, .3);
          if (vA < .01 || -m.z < .15) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: /* glsl */ `uniform float uPower; varying float vA, vLit;
        void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .2, d) * vA;
          ${snow
            ? 'gl_FragColor = vec4(vec3(.11, .14, .2) + vec3(1., .52, .22) * min(vLit * .22 * uPower, 1.), a * .8);'
            : 'gl_FragColor = vec4(vec3(1., .55, .25) * min(vLit * .02, .22) * uPower * a, 1.);'} }`,
    }));
    points.frustumCulled = false;
    return points;
  }
}

/** An old photograph of someone, its face worn away. */
const portrait = (i: number): THREE.Texture => {
  const c = document.createElement('canvas');
  c.width = 360; c.height = 520;
  const g = c.getContext('2d')!;
  const bg = g.createRadialGradient(180, 210, 40, 180, 260, 360);
  bg.addColorStop(0, '#5d4f3b');
  bg.addColorStop(1, '#120d08');
  g.fillStyle = bg;
  g.fillRect(0, 0, 360, 520);
  g.filter = 'blur(5px)';
  g.fillStyle = '#0d0a08';
  g.beginPath();
  g.ellipse(180, 505, 150, 190, 0, 0, 7);
  g.fill();
  g.beginPath();
  g.ellipse(180, 212, 72 + i * 4, 98, 0, 0, 7);
  g.fill();
  g.fillStyle = '#8d7a5e';
  g.beginPath();
  g.ellipse(180, 222, 50, 70, 0, 0, 7);
  g.fill();
  g.fillRect(162, 270, 36, 50);
  g.filter = 'blur(3px)';
  g.fillStyle = '#080605';
  for (const x of [-20, 20]) {
    g.beginPath();
    g.ellipse(180 + x, 208, 11, 9 + i * 3, 0, 0, 7);
    g.fill();
  }
  g.beginPath();
  g.ellipse(180, 258, 15, 3 + i * 7, 0, 0, 7);
  g.fill();
  g.filter = 'none';
  const im = g.getImageData(0, 0, 360, 520);
  for (let p = 0; p < 360 * 520; p++) {
    const x = p % 360, y = Math.floor(p / 360);
    const n = 0.86 + 0.24 * noise(x * 0.4, y * 0.4, i) + 0.3 * Math.max(0, noise(x * 0.02, y * 0.02, i + 5) - 0.2);
    for (let q = 0; q < 3; q++) im.data[p * 4 + q]! *= n;
  }
  g.putImageData(im, 0, 0);
  g.strokeStyle = 'rgba(150,130,100,.35)';
  for (let k = 0; k < 22; k++) {
    g.lineWidth = Math.random() * 1.6;
    g.beginPath();
    g.moveTo(130 + Math.random() * 100, 150 + Math.random() * 60);
    g.lineTo(130 + Math.random() * 100, 230 + Math.random() * 70);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  return t;
};
