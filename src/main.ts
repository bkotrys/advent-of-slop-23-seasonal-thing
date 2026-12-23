import * as THREE from 'three';
import './light';
import { Sound } from './audio';
import { figure } from './figures';
import type { Figure, Who } from './figures';
import { air, recall } from './sdf';
import { Mirror } from './mirror';
import { Player } from './player';
import { Lens } from './post';
import type { Glow } from './smoke';
import { standing } from './body';
import { Hud } from './hud';
import { BARN, CLOCK, DOOR, HATCH, MIRROR, SEATS, WINDOW, World, wax } from './world';
import './style.css';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

const strong = !matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
let ratio = Math.min(devicePixelRatio, strong ? 1.5 : 1.25);
renderer.setPixelRatio(ratio);
renderer.setSize(innerWidth, innerHeight);
app.append(renderer.domElement);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.03, 80);
const world = new World();
const { scene } = world;
const player = new Player(camera, renderer.domElement);
const sound = new Sound();
const mirror = new Mirror(strong ? 900 : 512);
const cast = {} as Record<Who, Figure>;

// ---- Time: the story waits on the picture's own clock, so a hidden tab holds its breath.

let time = 0;
const waiting: { test: () => boolean; done: () => void }[] = [];
const until = (test: () => boolean, most = Infinity): Promise<void> => {
  const end = time + most;
  return new Promise((done) => waiting.push({ test: () => test() || time >= end, done }));
};
const wait = (s: number): Promise<void> => until(() => false, s);
const every: ((dt: number) => boolean | void)[] = [];
/** Moves something from 0 to 1 over some seconds. */
const over = (seconds: number, f: (u: number) => void): Promise<void> => {
  const from = time;
  return new Promise((done) => every.push(() => {
    const u = Math.min(1, (time - from) / seconds);
    f(u);
    if (u === 1) done();
    return u === 1;
  }));
};
const smooth = (u: number): number => u * u * (3 - 2 * u);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;

// ---- The light in the room

const light = { hand: 1, table: [1, 1] as [number, number], draught: 0, dim: 1, moon: 1.5, star: 0, stove: 1, up: false };
const view = { fade: 0, fear: 0, breath: 0, shock: 0, exposure: 2.5 };
let place: 'house' | 'barn' = 'house';
const environments = {} as Record<'house' | 'barn', THREE.Texture>;

const flicker = (t: number, k: number): number =>
  1 + 0.055 * Math.sin(t * 11.3 + k) + 0.04 * Math.sin(t * 23.7 + k * 3) + 0.05 * Math.sin(t * 5.1 + k * 7) * Math.sin(t * 2.3);

let paper: THREE.MeshStandardMaterial | null = null;
const drag = new THREE.Vector3();
/** What lights the smoke: your candle, the two on the table, the star, the stove. And the moon. */
const glows: Glow[] = Array.from({ length: 5 }, () => ({ at: new THREE.Vector3(), color: new THREE.Vector3() }));
const moonbeam = new THREE.Vector3();
const glow = (i: number, at: THREE.Vector3, l: THREE.PointLight, power: number): void => {
  glows[i]!.at.copy(at);
  glows[i]!.color.set(l.color.r, l.color.g, l.color.b).multiplyScalar(power);
};
const lights = (dt: number): void => {
  const gust = light.draught * (0.75 + 0.25 * Math.sin(time * 9));
  const hand = light.hand * light.dim * flicker(time, 0) * (1 - light.draught * 0.45 * (0.5 + 0.5 * Math.sin(time * 13 + Math.sin(time * 31))));
  const right = camera.aspect < 0.8 ? 0.13 : 0.25;
  const off = new THREE.Vector3(right, -0.25 + Math.sin(time * 1.5) * 0.003, -0.5);
  // The candle goes a little towards what you look at.
  const aim = player.aim().applyQuaternion(camera.quaternion.clone().invert());
  off.x += aim.x * 0.06;
  off.y += aim.y * 0.05;
  const p = off.applyQuaternion(camera.quaternion).add(camera.position);
  // It hangs back a little when you turn, tips, and its flame lies down behind it.
  const before = world.held.position.clone();
  world.held.position.lerp(p, 1 - Math.exp(-dt * 11));
  if (world.held.position.distanceTo(p) > 0.3) world.held.position.copy(p);
  const went = world.held.position.clone().sub(before).divideScalar(Math.max(dt, 0.004)).applyAxisAngle(new THREE.Vector3(0, 1, 0), -player.yaw);
  if (went.length() < 4) drag.lerp(went, 1 - Math.exp(-dt * 7));
  const shiver = 0.004 * Math.sin(time * 31) * (0.3 + view.fear * 2);
  world.held.rotation.set(drag.z * 0.09 + shiver, player.yaw, Math.sin(time * 1.1) * 0.02 - drag.x * 0.13 + shiver);
  world.heldFlame.update(dt, light.hand > 0.02 ? Math.min(1, 0.25 + hand * 0.75) : 0, gust - THREE.MathUtils.clamp(drag.x * 0.9, -0.9, 0.9));
  if (!light.up) {
    world.candle.position.copy(world.held.position).add(new THREE.Vector3(Math.sin(time * 9) * 0.0022, 0.155, Math.cos(time * 7.3) * 0.0022));
    world.candle.intensity = 1.5 * hand;
  }
  const lamp = place === 'house';
  const a = light.table[0] * flicker(time, 4), b = light.table[1] * flicker(time, 9);
  if (lamp) {
    world.tableFlames[0]!.update(dt, light.table[0] * light.dim, gust * 0.3 + 0.04 * Math.sin(time * 1.7));
    world.tableFlames[1]!.update(dt, light.table[1] * light.dim, gust * 0.3 + 0.05 * Math.sin(time * 1.3 + 2));
    world.tableLight.intensity = 0.72 * (a + b) * light.dim;
  } else {
    world.lantern.rotation.z = Math.sin(time * 1.2) * 0.09;
    world.lantern.rotation.x = Math.sin(time * 0.83) * 0.05;
    world.lanternFlame.update(dt, light.table[0] * light.dim, 0.1 * Math.sin(time * 2));
    world.tableLight.position.copy(world.lantern.localToWorld(new THREE.Vector3(0, -0.3, 0)));
    world.tableLight.intensity = 5 * a * light.dim;
  }
  world.stoveLight.intensity = lamp ? 0.24 * light.stove * flicker(time * 0.5, 2) : 0;
  world.starLight.intensity = light.star * 3.2 * flicker(time, 6) * light.dim;
  world.moon.intensity = light.moon;
  const flame = new THREE.Vector3();
  glow(0, world.candle.position, world.candle, world.candle.intensity);
  if (lamp) [a, b].forEach((k, i) => glow(1 + i, world.tableFlames[i]!.mesh.getWorldPosition(flame), world.tableLight, 0.72 * k * light.dim));
  else { glow(1, world.tableLight.position, world.tableLight, world.tableLight.intensity); glow(2, flame, world.tableLight, 0); }
  glow(3, world.starLight.position, world.starLight, world.starLight.intensity);
  glow(4, world.stoveLight.position, world.stoveLight, world.stoveLight.intensity);
  moonbeam.set(world.moon.color.r, world.moon.color.g, world.moon.color.b).multiplyScalar(lamp ? light.moon * 13 : 0);
  wax.emissiveIntensity = 0.35 * light.dim * Math.min(1, Math.max(light.hand, light.table[0]!, light.table[1]!));
  if (paper) paper.emissiveIntensity = 1.5 * light.star * light.dim;
  scene.environmentIntensity = (lamp ? 0.2 : 0.2) * (0.12 + 0.88 * Math.min(1, light.dim * (light.hand * 0.4 + a * 0.35 + b * 0.25)));
  for (const f of [world.snow, world.dust]) {
    f.material.uniforms.uTime!.value += dt;
    f.material.uniforms.uCandle!.value.copy(world.candle.position);
    f.material.uniforms.uPower!.value = hand;
  }
};

/** All flames nearly go out; what happens meanwhile is not seen. */
const gutter = async (dark: number, change: () => void): Promise<void> => {
  const moon = light.moon;
  await over(0.12, (u) => { light.dim = 1 - u * 0.985; light.moon = moon * (1 - u * 0.93); });
  sound.play('gust', null, 0.25, 1.5);
  change();
  world.moon.shadow.needsUpdate = true;
  await wait(dark);
  await over(0.35, (u) => { light.dim = 0.015 + 0.985 * u * (0.7 + 0.3 * Math.sin(u * 40)); light.moon = moon * (0.07 + 0.93 * u); });
  light.dim = 1;
  light.moon = moon;
};

// ---- The figures

const put = (f: Figure, x: number, z: number, yaw: number, y = 0): void => {
  if (f.root.parent !== scene) scene.add(f.root);
  f.root.visible = true;
  f.root.position.set(x, y, z);
  f.root.rotation.set(0, yaw, 0);
  f.head.rotation.set(0, 0, 0);
  f.jaw?.rotation.set(0, 0, 0);
  if (f.prop) f.prop.visible = true;
  f.body.act = standing();
  f.body.onStep = () => {};
  f.body.snap();
};
const hide = (f: Figure): void => { f.root.visible = false; };
const seatOf: Record<Who, number> = { goat: 0, child: 1, bear: 2, death: 3, sack: 4 };
const sit = (f: Figure): void => {
  const [x, z, yaw] = SEATS[seatOf[f.who]]!;
  put(f, x, z, yaw, f.who === 'child' ? 0.06 : -0.43);
  if (f.prop) f.prop.visible = false;
  f.head.rotation.x = 0.55;
  // Both hands on the table, and its fingers cannot wait.
  const arm: [number, number, number] = f.who === 'child' ? [0.7, 0.12, 0.8] : [0.5, 0.12, 1.25];
  f.body.act = { lean: 0.1, lift: [[...arm], [...arm]], palm: 1, lively: 0.85, free: 0.3, drum: 0.75 };
  f.body.snap();
};
const reach = (f: Figure, lift: number, out: number, bend: number, which: readonly (0 | 1)[] = [0, 1]): void => {
  for (const i of which) f.body.act.lift[i] = [lift, out, bend];
  f.body.act.palm = 1;
};
const headAt = (f: Figure): THREE.Vector3 => f.head.getWorldPosition(new THREE.Vector3());

/** It comes at you. */
const lunge = async (f: Figure): Promise<void> => {
  sound.hush();
  sound.play('scream', null, 1.25);
  sound.play('boom', null, 1);
  sound.tension(1, 0.1);
  if (f.root.parent !== scene) scene.add(f.root);
  f.root.visible = true;
  f.head.rotation.set(0, 0, 0);
  const snout = f.who === 'goat' || f.who === 'bear';
  const [near, rise, nod] = f.who === 'goat' ? [0.72, 0.075, -0.4] : f.who === 'bear' ? [0.6, 0.02, -0.27] : [0.36, -0.035, 0.03];
  light.up = true;
  f.body.stare = true;
  if (f.prop) f.prop.visible = false;
  f.body.act = { lean: 0.12, lift: [], palm: 0.9, lively: 0.5, free: 0.6, drum: 1 };
  const claws: [number, number, number] = f.who === 'death' ? [0.85, 1.15, 1] : f.who === 'bear' ? [0.5, 0.75, 0.9] : [1.15, 0.85, 1.15];
  f.body.act.lift = [[...claws], [...claws]];
  f.body.snap();
  light.dim = 0.3;
  world.held.visible = false;
  const neck = f.head.parent!.position;
  view.shock = 1;
  await over(0.95, (u) => {
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const reach = near + 0.95 * Math.max(0, 1 - u * 6.5) ** 2 - 0.07 * u;
    const jolt = 0.016 * (1 - u * 0.5);
    const at = camera.position.clone().addScaledVector(fwd, reach);
    at.x += (Math.random() - 0.5) * jolt;
    at.y += (Math.random() - 0.5) * jolt + rise;
    at.z += (Math.random() - 0.5) * jolt;
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    f.root.rotation.set(0, yaw, 0);
    f.root.position.copy(at).sub(neck.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    f.head.rotation.set(nod + Math.sin(u * 60) * 0.03, 0, Math.sin(u * 47) * 0.12);
    if (f.jaw) f.jaw.rotation.x = (snout ? 0.42 : 0.3) + 0.25 * Math.abs(Math.sin(u * 26));
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x);
    world.candle.position.copy(camera.position).addScaledVector(fwd, 0.1).addScaledVector(side, 0.13).add(new THREE.Vector3(0, -0.24, 0));
    world.candle.intensity = (snout ? 1.25 : 0.5) * (0.8 + 0.2 * Math.sin(u * 90));
    view.shock = 1 - u * 0.4;
  });
  view.fade = 1;
  view.shock = 0;
  light.up = false;
  world.held.visible = true;
  f.eyes.emissiveIntensity = 0;
  f.body.stare = false;
  hide(f);
  sound.tension(0, 0.4);
  sound.wind(0.0, 0, 0.6);
  await wait(2.6);
};

const pull = (to: THREE.Vector3, strength: number, seconds: number): Promise<void> => {
  player.pullTo.copy(to);
  const from = player.pull;
  return over(seconds, (u) => (player.pull = from + (strength - from) * smooth(u)));
};
const release = (seconds = 1): Promise<void> => {
  const from = player.pull;
  return over(seconds, (u) => (player.pull = from * (1 - u)));
};

/** The way round the table from where you are, one side or the other, whichever is shorter. */
const ring: [number, number][] = [[0.1, 2.0], [-1.45, 1.7], [-2.05, 0.7], [-2.05, -1.0], [-1.3, -1.95], [0.2, -2.1], [1.55, -1.95], [2.05, -1.0], [2.05, 0.6], [1.4, 1.75]];
const around = (x: number, z: number): [number, number][] => {
  const near = (px: number, pz: number): number => ring.reduce((b, [rx, rz], i) => Math.hypot(rx - px, rz - pz) < Math.hypot(ring[b]![0] - px, ring[b]![1] - pz) ? i : b, 0);
  const a = near(player.at.x, player.at.z), b = near(x, z), n = ring.length;
  if (a === b) return [];
  const fwd = (b - a + n) % n, way = fwd <= n - fwd ? 1 : -1;
  const out: [number, number][] = [];
  for (let i = a; ; i = (i + way + n) % n) { out.push(ring[i]!); if (i === b) break; }
  if (out.length > 1) out.shift();
  out.pop();
  return out;
};
const inTheRoom = (x: number, z: number): [number, number] => {
  x = THREE.MathUtils.clamp(x, -2.2, 2.2);
  z = THREE.MathUtils.clamp(z, -2.6, 2.3);
  if (z > 1.75 && x < -0.45) z = 1.75;
  if (x > 1.95 && z > 1.1) x = 1.95;
  // The table and its chairs.
  const w = Math.abs(z + 0.13) < 0.75 ? 1.98 : 1.45, l = x - w, r = x + w, n = z + 1.62, s = z - 1.5;
  if (l < 0 && r > 0 && n > 0 && s < 0) {
    const m = Math.min(-l, r, n, -s);
    if (m === -l) x = w; else if (m === r) x = -w; else if (m === n) z = -1.62; else z = 1.5;
  }
  return [x, z];
};

// ---- The paths

type Path = 'door' | 'mirror' | 'barn';
const done = new Set<Path>();
const guestAfter: Record<Path, Who> = { door: 'goat', mirror: 'death', barn: 'bear' };

const throughTheDoor = async (): Promise<void> => {
  world.outside.visible = true;
  sound.tension(0.3);
  await player.walk([...around(-1.28, -1.95), [-1.28, -1.95]]);
  await pull(DOOR, 0.55, 1);
  sound.play('breath', DOOR.clone().add(new THREE.Vector3(0, 0.1, -0.4)), 1.2, 0.72);
  await wait(3.4);
  sound.play('clack', DOOR, 0.5, 0.7);
  await over(0.25, (u) => (world.latch.rotation.z = u * 0.5));
  await wait(0.9);
  const row: [Who, number][] = [['goat', 0.05], ['bear', -0.95], ['death', 0.98], ['sack', -1.75], ['child', 1.72]];
  const stand = (d: number): void => {
    row.forEach(([who, x], i) => {
      const f = cast[who];
      const k = Math.min(1, d / 5);
      put(f, DOOR.x + x * (0.62 + 0.38 * k), DOOR.z - d - (i % 2) * 0.35 - Math.abs(x) * 0.25, -x * 0.09, -0.1);
      f.head.rotation.set(0.05, (Math.random() - 0.5) * 0.1, [0.16, -0.1, 0.12, -0.2, 0.24][i]! * (1.3 - k));
      f.body.act.lively = 1.25;
      f.body.onStep = () => sound.play(pick(['snow0', 'snow1', 'snow2']), f.root.position, 0.9, 0.75 + i * 0.06);
      // The nearer they are, the more their hands want something.
      if (d < 4) reach(f, 0.55 + i * 0.07, 0.12, 0.7, f.prop ? [0] : [0, 1]);
    });
  };
  /** They come on through the snow, each at its own walk, as near as `to`. */
  let coming = 0;
  const come = (speed: number, to: number): void => {
    const mine = ++coming;
    every.push((dt) => {
      if (mine !== coming) return true;
      row.forEach(([who], i) => {
        const f = cast[who], p = f.root.position, go = DOOR.z - to - Math.abs(row[i]![1]) * 0.3 - (i % 2) * 0.35 - p.z;
        p.z += Math.max(0, Math.min(1, go * 2)) * speed * dt * (0.85 + 0.3 * Math.abs(Math.sin(time * 1.1 + i * 2)));
      });
      const s = cast.sack.root.position;
      world.starLight.position.set(s.x + 0.27, 2.2, s.z + 0.55);
      return false;
    });
  };
  stand(8.2);
  come(0.34, 6.2);
  light.star = 1;
  world.moon.shadow.needsUpdate = true;
  light.moon = 2.2;
  sound.play('creak0', DOOR, 0.9);
  sound.wind(0.85, 1, 1.5);
  await over(2.4, (u) => {
    world.door.rotation.y = -1.85 * smooth(u);
    light.draught = u;
    world.snow.material.uniforms.uIn!.value = u;
    view.breath = u;
  });
  const middle = (): THREE.Vector3 => cast.goat.root.position.clone().setY(1.4);
  sound.musicBox(middle(), 2.6, 84, 0.35);
  await release(1.5);
  await player.walk([[-1.2, -2.35]], 0.5);
  sound.tension(0.45, 4);
  await until(() => player.off(middle()) < 0.4, 6);
  await wait(2.6);
  for (const [d, t, to] of [[5.9, 100, 4], [3.7, 66, 2.3], [2.05, 44, 1.15]] as const) {
    await gutter(0.5, () => {
      stand(d);
      come(d > 3 ? 0.42 : 0.3, to);
      sound.musicBox(middle(), 2.2, t, 0.6);
      for (let i = 0; i < 5; i++) sound.play(`snow${i % 3}`, middle(), 1.3, 0.85, i * 0.09);
    });
    sound.tension(0.45 + (8 - d) * 0.06, 1);
    await until(() => player.off(middle()) < 0.45, 5);
    await wait(d > 3 ? 2.5 : 1.7);
  }
  // Only the goat is left, and it is on the threshold.
  sound.hush();
  await gutter(0.9, () => {
    coming++;
    for (const who of ['bear', 'death', 'sack', 'child'] as const) hide(cast[who]);
    light.star = 0;
    // You have stepped back without knowing it.
    player.at.z = -1.95;
    put(cast.goat, DOOR.x + 0.04, DOOR.z - 0.33, 0, -0.02);
    cast.goat.head.rotation.z = 0.3;
    sound.wind(0.25, 0.4, 0.3);
    sound.tension(0.2, 0.3);
  });
  await pull(headAt(cast.goat), 0.8, 0.7);
  await wait(0.5);
  // It bends down under the lintel and puts its head into the room.
  sound.play('creak3', headAt(cast.goat), 1, 0.6);
  // One hand takes hold of the frame, the other feels for you.
  cast.goat.body.act.lean = 0.1;
  reach(cast.goat, 1.35, 0.42, 0.35, [1]);
  reach(cast.goat, 1.0, 0.05, 0.75, [0]);
  void over(3.4, (u) => {
    const k = smooth(u);
    cast.goat.root.position.z = DOOR.z - 0.33 + 0.22 * k;
    cast.goat.root.rotation.x = 0.1 * k;
    cast.goat.head.rotation.set(-0.12 * k, 0.12 * Math.sin(u * 5), 0.3 - 0.62 * k);
  });
  await wait(1.6);
  for (const gap of [0.55, 0.35, 0.22, 0.2]) {
    sound.play('clack', headAt(cast.goat), 1.3, 0.9 + Math.random() * 0.15);
    await over(0.13, (u) => (cast.goat.jaw!.rotation.x = 0.42 * Math.sin(u * Math.PI)));
    await wait(gap);
  }
  await over(0.14, (u) => (world.door.rotation.y = -1.85 * (1 - u)));
  sound.play('boom', DOOR, 1.6);
  sound.play('knock', DOOR, 1.6, 0.6);
  hide(cast.goat);
  world.latch.rotation.z = 0;
  world.snow.material.uniforms.uIn!.value = 0;
  view.shock = 0.5;
  light.dim = 0.03;
  sound.wind(0.3, 0.05, 0.3);
  await over(0.4, (u) => (view.shock = 0.5 * (1 - u)));
  sit(cast.goat);
  await over(2.4, (u) => {
    light.dim = 0.03 + 0.97 * u;
    light.draught = 1 - u;
    view.breath = 1 - u;
  });
  light.moon = 1.5;
  await release(1);
  await wait(1.6);
  // It is behind you.
  const g = cast.goat;
  sound.play('clack', headAt(g), 1.2, 0.85);
  sound.play('clack', headAt(g), 1.2, 0.8, 0.4);
  await until(() => player.off(headAt(g)) < 0.5, 4.5);
  if (player.off(headAt(g)) >= 0.5) await pull(headAt(g), 0.95, 1.6);
  player.pullTo.copy(headAt(g));
  await over(0.6, (u) => (player.pull = Math.max(player.pull, 0.7 * u)));
  await wait(1.1);
  const v = camera.position.clone().sub(g.root.position);
  const back = Math.atan2(v.x, v.z);
  sound.play('creak1', headAt(g), 1.2, 0.8);
  sound.tension(0.95, 2.2);
  await over(2.3, (u) => {
    g.head.rotation.x = 0.55 * (1 - u);
    g.head.rotation.y = back * smooth(u);
  });
  await wait(0.5);
  sound.play('creak2', headAt(g), 1.2, 0.55);
  g.body.act.lively = 1.3;
  reach(g, 1.25, 0.2, 0.4);
  await over(1.5, (u) => {
    g.root.position.y = -0.43 + 0.43 * smooth(u);
    player.pullTo.copy(headAt(g));
  });
  await wait(0.25);
  light.dim = 0.01;
  sound.tension(0, 0.1);
  await wait(0.75);
  await lunge(g);
};

const intoTheMirror = async (): Promise<void> => {
  mirror.active = true;
  mirror.set({ fog: 1, ghost: 0, crack: 0 });
  sound.tension(0.25);
  let seen: boolean | null = null;
  // Asked for only now, on the way to the glass.
  void openMirror().then((yes) => (seen = yes));
  await player.walk([...around(1.74, MIRROR.z), [1.86, MIRROR.z]]);
  await pull(MIRROR, 0.8, 1.2);
  sound.play('breath', null, 0.35, 1.05);
  await until(() => seen !== null, 40);
  if (seen) mirror.you = 1;
  await over(4, (u) => mirror.set({ fog: 1 - 0.95 * u }));
  await wait(2.4);
  // You are moved a little to one side. Something needs the room.
  if (seen) mirror.aside = 0.13;
  await wait(1.6);
  const ghost = cast.death, b = ghost.body, by = seen ? 1 : 0;
  mirror.setGhost(ghost);
  ghost.root.visible = true;
  ghost.root.rotation.set(0, 0, 0);
  ghost.jaw?.rotation.set(0, 0, 0);
  if (ghost.prop) ghost.prop.visible = true;
  b.act = { ...standing(), lively: 0.7 };
  b.snap();
  sound.musicBox(MIRROR.clone().add(new THREE.Vector3(2, 0, 0)), 0.9, 62, 0.5);
  /** Its face at this place in the glass, in metres from the middle of it, turned and tilted. */
  const face = (x: number, y: number, z: number, nod: number, yaw: number, roll: number): void => {
    ghost.root.position.set(x, y - 1.886, z);
    ghost.head.rotation.set(nod, yaw, roll);
  };
  const flame = new THREE.Vector3(0.45, -0.35, -0.7);
  // Far behind you, with its head down. Then it has heard you breathe.
  mirror.gaze.copy(flame);
  await gutter(0.35, () => { face(-0.42 * by, 0.28, -5, 0.6, 0, 0); mirror.set({ ghost: 1, blur: 0.02 }); });
  sound.play('step0', MIRROR, 0.6, 0.6);
  sound.tension(0.35, 1.5);
  await over(3.6, (u) => face(-0.42 * by, 0.28, -5, 0.6 - 0.62 * smooth(Math.max(0, u * 2.2 - 1.2)), 0, 0));
  await gutter(0.35, () => { face(-0.27 * by, 0.2, -2.9, 0.02, 0.1 * by, -0.06); mirror.set({ blur: 0.011 }); });
  sound.play('step1', MIRROR, 0.8, 0.7);
  sound.tension(0.55, 1.5);
  await over(3.2, (u) => face(-0.27 * by, 0.2, -2.9 + 0.55 * u, 0.02, 0.1 * by, -0.06 - 0.1 * u));
  await gutter(0.35, () => {
    face(-0.155 * by, 0.13, -1.75, 0.05, 0.22 * by, -0.1);
    mirror.set({ blur: 0.005 });
    if (ghost.prop) ghost.prop.visible = false;
  });
  sound.play('step2', MIRROR, 0.8, 0.7);
  sound.tension(0.7, 1.5);
  await over(3, (u) => face(-0.155 * by, 0.13, -1.75 + 0.12 * u, 0.05, 0.22 * by, -0.1 - 0.12 * smooth(u)));
  // It bends to your ear.
  await gutter(0.35, () => { face(-0.1 * by, 0.1, -1.3, 0.02, 0.3 * by, -0.12); mirror.set({ blur: 0.0022 }); });
  const ear = camera.position.clone().add(new THREE.Vector3(-0.35, 0, 0.12));
  sound.play('breath', ear, 1.1, 0.85);
  await over(2.6, (u) => face(-0.1 * by, 0.1 - 0.03 * smooth(u), -1.3 + 0.08 * u, 0.02, (0.3 + 0.25 * smooth(u)) * by, -0.12 - 0.2 * smooth(u)));
  sound.play('say:come', ear, 1.5, 0.9);
  await over(1.7, (u) => { if (ghost.jaw) ghost.jaw.rotation.x = 0.001 + 0.13 * Math.max(0, Math.sin(u * 17)) * Math.sin(Math.PI * u); });
  // Now the reflection stops. You do not. And its eyes leave your picture and find you.
  sound.hush();
  sound.tension(0, 0.3);
  mirror.freeze(true);
  b.act.lively = 0.15;
  await wait(1.9);
  b.stare = true;
  await over(0.09, (u) => mirror.gaze.copy(flame).multiplyScalar(1 - u));
  await over(2.2, (u) => face(-0.1 * by, 0.07, -1.22, 0.02, (0.55 - 0.5 * smooth(u)) * by, -0.32));
  // It stands where you stood.
  await gutter(0.6, () => { mirror.close(); face(0.03, 0.015, -1.5, 0.1, 0, 0); mirror.set({ blur: 0.0008 }); });
  await over(1.8, (u) => face(0.03, 0.015, -1.5, 0.1 - 0.12 * smooth(u), 0, 0.3 * smooth(u)));
  // It lays a hand on the glass, from inside.
  reach(ghost, 1.2, 0.3, 1.9, [0]);
  void over(1.2, (u) => mirror.set({ pool: 9 - 6 * u }));
  await wait(0.5);
  for (const [gap, loud, rate] of [[1.1, 0.9, 1.9], [0.9, 1.15, 1.8], [0.62, 1.4, 1.6]] as const) {
    await wait(gap);
    b.act.lift[0] = [1.12, 0.3, 2.2];
    await wait(0.14);
    b.act.lift[0] = [1.28, 0.3, 1.75];
    await wait(0.07);
    sound.play('knock', MIRROR, loud, rate);
    b.act.lift[0] = [1.2, 0.3, 1.9];
  }
  sound.play('glass', MIRROR, 1.4);
  mirror.set({ crack: 1 });
  await over(0.75, (u) => {
    face(0.03 * (1 - u), 0.015 - 0.02 * u, -1.5 + 0.82 * smooth(u), -0.02, 0, 0.3 * (1 - u));
    if (ghost.jaw) ghost.jaw.rotation.x = 0.001 + 0.5 * smooth(u);
  });
  light.dim = 0.01;
  b.stare = false;
  await wait(0.6);
  mirror.set({ ghost: 0, crack: 0, pool: 9 });
  mirror.active = false;
  sound.play('glass', null, 1);
  await lunge(ghost);
};

const intoTheBarn = async (): Promise<void> => {
  sound.tension(0.3);
  await player.walk([...around(-1.95, HATCH.z), [-1.95, HATCH.z]]);
  await pull(HATCH, 0.6, 0.8);
  sound.play('creak1', HATCH, 1, 0.9);
  await over(2.1, (u) => (world.hatch.rotation.y = Math.PI / 2 - 1.75 * smooth(u)));
  await wait(0.7);
  void player.walk([[-2.45, HATCH.z]], 0.7);
  await over(1.5, (u) => (view.fade = u));
  await release(0.1);
  for (let i = 0; i < 5; i++) sound.play(`snow${i % 3}`, null, 0.5, 1, i * 0.55);
  sound.wind(0.7, 0.8, 0.5);
  enter('barn');
  for (const h of world.heads) h.root.rotation.y = h.rest;
  world.hatch.rotation.y = Math.PI / 2;
  player.at.set(BARN.x, 1.62, BARN.z + 4.3);
  player.face(0);
  await wait(3);
  sound.wind(0.4, 0.35);
  sound.play('creak2', BARN.clone().setZ(5), 1);
  player.onStep = () => sound.play(pick(['snow0', 'snow1', 'snow2']), null, 0.16, 0.7);
  await over(2.5, (u) => (view.fade = 1 - u));
  view.breath = 0.8;
  const from = (i: number): THREE.Vector3 => world.heads[i]!.root.getWorldPosition(new THREE.Vector3()).setY(1.5);
  sound.play('snort', from(4), 0.8, 0.8);
  const walk = player.walk([[BARN.x, 2.2], [BARN.x + 0.05, 0.75]], 0.55);
  await wait(3);
  sound.play('snort', from(1), 0.9, 0.9);
  await walk;
  sound.play('snort', from(3), 0.9, 0.7);
  await wait(1.5);
  // Midnight.
  const tower = new THREE.Vector3(BARN.x + 25, 12, -30);
  let striking = true;
  void (async () => {
    for (let i = 0; i < 12 && striking; i++) {
      sound.play('bell', tower, 7);
      await wait(1.75);
    }
  })();
  await wait(2.6);
  const words = ['say:come', 'say:sit', 'say:place', 'say:time'];
  const turnTo = (i: number, amount: number): void => {
    const h = world.heads[i]!;
    const v = camera.position.clone().sub(h.root.getWorldPosition(new THREE.Vector3()));
    const a = Math.atan2(v.x, v.z);
    let d = a - h.rest;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    h.root.rotation.y = h.rest + d * amount;
    h.eyes.emissiveIntensity = amount > 0.9 ? 6 : 0;
  };
  for (const [n, hold] of [[1, 2.6], [3, 2.6], [6, 1.6]] as const) {
    if (n === 1) await over(2.8, (u) => turnTo(4, smooth(u)));
    else await gutter(0.35, () => { for (const i of [4, 1, 3, 0, 2, 5].slice(0, n)) turnTo(i, 1); });
    sound.tension(0.3 + n * 0.09, 1.5);
    for (let k = 0; k < n + 1; k++) sound.play(words[k % 4]!, from([4, 1, 3, 0, 2, 5][k % 6]!), 1.7, 0.75 + Math.random() * 0.3, k * 0.45 + Math.random() * 0.3);
    await wait(hold);
  }
  for (let k = 0; k < 26; k++) sound.play(pick(words), from(k % 6), 0.7 + k * 0.055, 0.7 + Math.random() * 0.5, k * 0.16);
  sound.tension(0.95, 3.5);
  await over(4.4, (u) => { view.fear = u * 0.7; });
  striking = false;
  sound.tension(0, 0.15);
  // They all look at the same thing now. It is not you.
  await gutter(0.6, () => {
    world.heads.forEach((h) => {
      const v = new THREE.Vector3(BARN.x, 0, 3.4).sub(h.root.getWorldPosition(new THREE.Vector3()));
      h.root.rotation.y = Math.atan2(v.x, v.z);
    });
    put(cast.bear, BARN.x + 0.1, player.at.z + 2.15, Math.PI);
    cast.bear.head.rotation.z = 0.22;
    cast.bear.body.act.lively = 1.3;
    reach(cast.bear, 0.2, 0.35, 0.5);
  });
  view.fear = 0.2;
  await wait(2.3);
  sound.play('snort', headAt(cast.bear), 1.5, 0.55);
  await until(() => player.off(headAt(cast.bear)) < 0.5, 5.5);
  if (player.off(headAt(cast.bear)) >= 0.5) {
    sound.play('say:come', headAt(cast.bear), 2, 0.7);
    await pull(headAt(cast.bear), 0.97, 1.5);
  }
  player.pullTo.copy(headAt(cast.bear));
  await over(0.5, (u) => (player.pull = Math.max(player.pull, 0.8 * u)));
  await wait(0.6);
  for (const side of [1, -1]) {
    reach(cast.bear, side > 0 ? 0.45 : 0.7, 0.75, 0.35);
    const z = cast.bear.root.position.z;
    sound.play(pick(['step0', 'step1', 'step2']), headAt(cast.bear), 2, 0.55);
    await over(0.75, (u) => {
      cast.bear.root.position.z = z - 0.36 * smooth(u);
      cast.bear.root.rotation.z = side * 0.09 * Math.sin(u * Math.PI);
      cast.bear.head.rotation.z = 0.22 * side * (1 - 2 * smooth(u));
      player.pullTo.copy(headAt(cast.bear));
    });
    await wait(0.35);
  }
  sound.play('rise', null, 0.9);
  await wait(0.9);
  await lunge(cast.bear);
};

/** Everyone has come. The last place is yours. */
const supper = async (): Promise<void> => {
  world.held.visible = false;
  light.hand = 0;
  player.at.set(0.55, 1.2, 0.83);
  player.face(0);
  world.chairs[5]!.visible = false;
  for (const f of Object.values(cast)) sit(f);
  light.table = [1, 1];
  sound.wind(0.3, 0.05);
  sound.musicBox(new THREE.Vector3(0, 0.9, -0.2), 1.1, 70, 0.55);
  await over(4, (u) => (view.fade = 1 - u));
  sound.tension(0.3, 5);
  await wait(4.5);
  for (const who of ['goat', 'bear', 'death', 'sack', 'child'] as const) {
    const f = cast[who];
    const v = camera.position.clone().sub(headAt(f));
    let d = Math.atan2(v.x, v.z) - f.root.rotation.y;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    sound.play(pick(['creak2', 'creak3']), headAt(f), 1, 0.8 + Math.random() * 0.3);
    await over(1.1, (u) => {
      f.head.rotation.x = 0.55 * (1 - smooth(u)) + 0.04;
      f.head.rotation.y = d * smooth(u);
    });
    // Its fingers stop. It leans to you.
    f.body.act.drum = 0;
    f.body.act.lean = 0.2;
    sound.tension(0.35 + 0.1 * seatOf[who], 1);
    await wait(0.75);
  }
  // And all their hands come over the cloth.
  for (const f of Object.values(cast)) { reach(f, 1.05, 0.1, 0.7); Object.assign(f.body.act, { lean: 0.32, drum: 0.5 }); }
  await wait(2.2);
  sound.hush();
  await over(0.5, (u) => (light.table[0] = 1 - u));
  sound.play('say:place', new THREE.Vector3(-0.1, 1.2, 0.85), 1.8, 0.85);
  await wait(2.4);
  await over(0.5, (u) => (light.table[1] = 1 - u));
  light.stove = 0.15;
  sound.tension(0, 0.4);
  await wait(1.2);
  sound.play('say:sit', new THREE.Vector3(1.0, 1.2, 0.9), 1.8, 0.8);
  await wait(2.6);
  sound.play('breath', camera.position.clone().add(new THREE.Vector3(-0.2, 0, 0.1)), 1, 0.9);
  await wait(3.1);
  light.hand = 1;
  await lunge(cast.child);
  for (const f of Object.values(cast)) hide(f);
  world.chairs[5]!.visible = true;
  light.stove = 1;
  await wait(3.5);
  await greeting();
};

/** The wall between the door and the window, and what is written there while you stand before it. */
const greeting = async (): Promise<void> => {
  // Far enough to read all of it, on a narrow screen too.
  const far = Math.max(1.26, 0.7 / Math.tan(Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect)));
  world.held.visible = true;
  Object.assign(light, { hand: 1, table: [0, 0], stove: 0.1, dim: 1 });
  Object.assign(view, { fear: 0, breath: 0, shock: 0 });
  player.at.set(0.03, 1.55, -3.1 + far + 0.55);
  player.face(0);
  player.pullTo.set(0.03, 1.56, -3.1);
  player.pull = 0.96;
  sound.musicBox(new THREE.Vector3(0, 0.9, -0.2), 0.8, 46, 0.7);
  void over(16, (u) => (player.at.z = -3.1 + far + 0.55 * (1 - smooth(u))));
  await over(2.6, (u) => (view.fade = 1 - smooth(u)));
  await wait(1.4);
  let next = 0;
  await over(8.5, (u) => {
    world.words.write(u);
    const s = world.words.strokes[next];
    if (s && u >= s.from) { next++; sound.play(pick(['smear0', 'smear1']), s.at, 0.9, 0.8 + Math.random() * 0.45); }
  });
  world.words.write(1);
  sound.hush();
  await wait(1.6);
  // It says it, close behind you.
  const ear = camera.position.clone().add(new THREE.Vector3(-0.22, 0, 0.16));
  sound.play('say:merry', ear, 2.2);
  sound.tension(0.7, 3);
  await wait(4.1);
  // Your candle goes out. Another one is lit behind you, and something stands up in front of it.
  sound.play('gust', ear, 1, 1.2);
  await over(0.35, (u) => (light.hand = 1 - u));
  world.held.visible = false;
  light.up = true;
  const g = cast.goat, flame = new THREE.Vector3(0.1, 2.05, 0.62);
  put(g, 0, -3.1 + far + 0.62, Math.PI, -1.5);
  world.candle.position.copy(flame);
  world.candle.intensity = 0;
  await wait(1.3);
  void over(12, () => {
    world.candle.position.set(flame.x + 0.012 * Math.sin(time * 9), flame.y + 0.008 * Math.sin(time * 7.3), flame.z);
    world.candle.intensity = light.up ? 13 * flicker(time, 3) : 0;
  });
  g.body.act.lively = 1.2;
  reach(g, 0, 0.25, 0.1);
  await over(5.6, (u) => { g.root.position.y = -1.5 * (1 - smooth(u)); if (u > 0.6) reach(g, 0, 2.1, 0.1); });
  sound.play('breath', ear, 1.3, 0.8);
  await wait(2.4);
  view.fade = 1;
  light.up = false;
  sound.tension(0, 0.1);
  sound.play('boom', null, 1);
  hide(g);
  await wait(3.5);
  sound.play('tine', new THREE.Vector3(0, 0.9, -0.2), 1, 0.5);
  await wait(3);
  world.words.dry();
  sound.hush();
};

// ---- The room, and the choice

const enter = (where: 'house' | 'barn'): void => {
  place = where;
  world.room.visible = world.outside.visible = where === 'house';
  world.barn.visible = where === 'barn';
  world.snow.visible = where === 'house';
  world.moonOver(where);
  light.moon = world.moon.intensity;
  world.moon.shadow.needsUpdate = true;
  scene.environment = environments[where];
  (scene.fog as THREE.FogExp2).density = where === 'house' ? 0.05 : 0.035;
  if (where === 'house') world.tableLight.position.set(-0.08, 1.15, -0.23);
};

const reset = (): void => {
  enter('house');
  for (const f of Object.values(cast)) hide(f);
  for (const p of done) sit(cast[guestAfter[p]]);
  for (const h of world.heads) h.eyes.emissiveIntensity = 0;
  world.door.rotation.y = 0;
  world.hatch.rotation.y = Math.PI / 2;
  world.held.visible = true;
  world.frost.opacity = 1;
  Object.assign(light, { hand: 1, table: [1, 1], draught: 0, dim: 1, moon: 1.5, star: 0, stove: 1, up: false });
  Object.assign(view, { fear: 0, breath: 0, shock: 0 });
  player.pull = 0;
  player.at.set(0.1, 1.62, 2.25);
  player.face(0);
  player.onStep = () => {
    sound.play(pick(['step0', 'step1', 'step2']), camera.position.clone().setY(0), 0.55, 0.9 + Math.random() * 0.2);
    if (Math.random() < 0.3) sound.play(pick(['creak2', 'creak3']), camera.position.clone().setY(0), 0.25, 0.8 + Math.random() * 0.5);
  };
};

/** What can be gone to: its middle, and half its width and height. `along` is the axis it is flat on. */
const spots: Record<Path, { at: THREE.Vector3; along: 'x' | 'z'; middle: number; wide: number; high: number }> = {
  door: { at: DOOR, along: 'x', middle: 1.02, wide: 0.56, high: 1.06 },
  mirror: { at: MIRROR, along: 'z', middle: MIRROR.y, wide: 0.46, high: 0.72 },
  barn: { at: HATCH, along: 'z', middle: 0.97, wide: 0.56, high: 1.02 },
};
/** Whether a look from the eye lands on it. */
const lands = (aim: THREE.Vector3, p: Path): boolean => {
  const s = spots[p], across = s.along === 'x' ? 'z' : 'x', eye = camera.position;
  const t = (s.at[across] - eye[across]) / aim[across];
  return t > 0 && Math.abs(eye[s.along] + aim[s.along] * t - s.at[s.along]) < s.wide && Math.abs(eye.y + aim.y * t - s.middle) < s.high;
};
let press = false;
const hud = new Hud(app);

/** You walk about, and go to the thing you click, walk up to, or look at for long enough. */
const choose = async (): Promise<Path> => {
  let chosen: Path | null = null, beat = 0;
  press = false;
  player.free = inTheRoom;
  hud.tell();
  const from = player.at.clone();
  every.push(() => {
    const aim = player.aim();
    let under: Path | null = null;
    for (const p of ['door', 'mirror', 'barn'] as const) {
      if (done.has(p)) continue;
      const on = lands(aim, p);
      if (on) under = p;
      // You can also simply walk up to it.
      if (on && player.walking && Math.hypot(spots[p].at.x - player.at.x, spots[p].at.z - player.at.z) < 1.05) chosen = p;
    }
    if (press && under) chosen = under;
    else if (press && aim.y < -0.12) {
      const t = -camera.position.y / aim.y;
      const [x, z] = inTheRoom(camera.position.x + aim.x * t, camera.position.z + aim.z * t);
      void player.walk([...around(x, z), [x, z]]);
    }
    press = false;
    if (from.distanceTo(player.at) > 0.5) hud.learned();
    hud.point(player.spot(), Boolean(under));
    if (under && time > beat) { beat = time + 1.05; sound.play('heart', null, 0.45); }
    return chosen !== null;
  });
  await until(() => chosen !== null);
  player.free = null;
  hud.point(null, false);
  hud.learned();
  return chosen!;
};

let calls = 0;
/** While you hesitate, the house does things. */
const haunt = async (turnNo: number): Promise<void> => {
  const mine = () => calls === turnNo;
  let ticks = 0;
  every.push((dt) => {
    ticks += dt;
    if (ticks > 1) {
      ticks -= 1;
      if (place === 'house') sound.play('tick', CLOCK, 0.4, Math.floor(time) % 2 ? 1 : 0.92);
    }
    return !mine();
  });
  await wait(3);
  let n = 0;
  while (mine()) {
    const free = (['door', 'mirror', 'barn'] as const).filter((p) => !done.has(p));
    const what = n++ % 5;
    if (what === 0 && !done.has('door')) {
      for (let i = 0; i < 3; i++) sound.play('knock', DOOR, 1.5, 0.95, i * 0.62);
      void over(1.9, (u) => {
        const hit = Math.max(0, Math.sin(((u * 1.9) / 0.62) * Math.PI * 2 + 1.5)) ** 12 * (u < 0.95 ? 1 : 0);
        world.latch.rotation.z = hit * 0.12;
        world.door.rotation.y = -hit * 0.014;
      });
    } else if (what === 1 && !done.has('barn')) {
      sound.play('creak0', HATCH, 0.8, 0.8);
      await over(2.6, (u) => { if (mine()) world.hatch.rotation.y = Math.PI / 2 - 0.22 * smooth(u); });
    } else if (what === 2) {
      // Someone small, at the window, only while you look elsewhere.
      await until(() => !mine() || player.off(WINDOW) > 0.75, 12);
      if (!mine()) break;
      const c = cast.child, pane = world.frost;
      put(c, WINDOW.x - 0.22, WINDOW.z - 0.44, 0, 0.1);
      c.head.rotation.set(0, 0.1, 0.2);
      reach(c, 0.5, 0.1, 2.2, [1]);
      pane.opacity = 0.75;
      await until(() => !mine() || player.off(WINDOW) < 0.42, 14);
      if (!mine()) { pane.opacity = 1; break; }
      sound.play('rise', WINDOW, 0.5, 1.2);
      // Its breath melts the frost, and it puts its head on one side to see you better.
      await over(2.2, (u) => { if (mine()) { pane.opacity = 0.75 - 0.5 * smooth(u); c.head.rotation.z = 0.2 - 0.55 * smooth(u); } });
      if (!mine()) { pane.opacity = 1; break; }
      reach(c, 0.75, 0.1, 1.9, [1]);
      await over(0.12, (u) => { if (mine()) c.root.position.z = WINDOW.z - 0.44 + 0.09 * u; });
      sound.play('knock', WINDOW, 0.9, 2.4);
      await wait(0.4);
      await gutter(0.3, () => { if (mine()) hide(c); });
      void over(5, (u) => (pane.opacity = 0.25 + 0.75 * u));
    } else if (what === 3) {
      const side = pick([-1, 1]);
      world.rat.visible = true;
      world.rat.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      sound.play('snow1', new THREE.Vector3(0, 0, -2.6), 0.5, 2.4);
      await over(1.5, (u) => {
        world.rat.position.set(side * (2.3 - 4.6 * u), Math.abs(Math.sin(u * 50)) * 0.006, -2.75 + Math.sin(u * 9) * 0.06);
        world.rat.rotation.y = (side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.cos(u * 9) * 0.2;
      });
      world.rat.visible = false;
    } else if (what === 4 && !done.has('mirror')) {
      sound.play('say:come', MIRROR, 1.3, 0.85);
      mirror.set({ fog: 0.7 });
    }
    // Those already at the table move when they are not watched.
    for (const p of done) {
      const f = cast[guestAfter[p]];
      if (player.off(headAt(f)) > 0.7) f.head.rotation.y = (Math.random() - 0.5) * 1.1;
    }
    if (free.length) await until(() => !mine(), 4.5 + Math.random() * 4);
  }
};

let begun = false;
const night = async (): Promise<never> => {
  for (;;) {
    done.clear();
    while (done.size < 3) {
      reset();
      sound.wind(0.42, 0.06, 4);
      sound.tension(0.12 + done.size * 0.1, 6);
      mirror.active = !done.has('mirror');
      mirror.set({ fog: 0.35, ghost: 0 });
      void haunt(++calls);
      // By the clock and not by the frame, so a slow machine is not left in the dark.
      // The very first time you are simply there; the still that stood in for the room gives way to it.
      if (!begun) { begun = true; view.fade = 0; hud.tell(); renderer.domElement.classList.add('live'); }
      const from = performance.now(), long = view.fade > 0 ? 3000 : 400, dark = view.fade;
      await until(() => {
        const u = Math.min(1, (performance.now() - from) / long);
        view.fade = dark * (1 - smooth(u));
        return u === 1;
      });
      const path = await choose();
      calls++;
      hide(cast.child);
      if (path !== 'mirror') mirror.active = false;
      if (path !== 'barn') world.hatch.rotation.y = Math.PI / 2;
      await { door: throughTheDoor, mirror: intoTheMirror, barn: intoTheBarn }[path]();
      done.add(path);
      await wait(1.5);
    }
    reset();
    calls++;
    await supper();
  }
};

// ---- Waking up

let woken = false;
const wake = (): void => {
  if (sound.awake || sound.ctx.state === 'running') return;
  void sound.ctx.resume().then(() => {
    if (woken) return;
    woken = true;
    sound.wind(0.42, 0.06, 2);
    sound.tension(0.15, 5);
    for (let i = 0; i < 3; i++) sound.play('knock', DOOR, 1.7, 0.95, 1.2 + i * 0.62);
  });
  const motion = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  motion?.requestPermission?.().catch((reason: unknown) => console.info('No motion sensor:', reason));
};
// The first click hands the mouse over to your eyes, Esc gives it back; every other click goes where you point.
const page = renderer.domElement;
let holds = 'requestPointerLock' in page, held = false, asking = false;
const hold = (): void => { void Promise.resolve(page.requestPointerLock()).catch(() => {}); };
const mouseIsYours = (): void => hud.held(held || !holds || asking || !matchMedia('(pointer: fine)').matches);
document.addEventListener('pointerlockchange', () => { held = document.pointerLockElement === page; if (held) { once = true; asking = false; } mouseIsYours(); });
// Where a page may not take the mouse, a click is a click.
let once = false;
document.addEventListener('pointerlockerror', () => { if (!once) holds = false; mouseIsYours(); });
page.addEventListener('click', () => {
  if (player.pointing && holds && !held) hold();
  else press = !player.dragged;
});
mouseIsYours();
/** The browser's own question needs the mouse, and then it is taken back. */
const openMirror = async (): Promise<boolean> => {
  const known = await navigator.permissions?.query({ name: 'camera' as PermissionName }).then((p) => p.state, () => 'prompt');
  if (held && known === 'prompt') { asking = true; document.exitPointerLock(); }
  return mirror.open(() => { if (asking) { asking = false; hold(); mouseIsYours(); } });
};
for (const what of ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const) window.addEventListener(what, wake, { capture: true });
hud.onMute = (quiet) => sound.mute(quiet);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) void sound.ctx.suspend();
  else if (navigator.userActivation?.hasBeenActive) void sound.ctx.resume();
});

let lens: Lens;
const fit = (): void => {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 74 : 60;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight);
  lens.resize(innerWidth, innerHeight, ratio);
  world.snow.material.uniforms.uScale!.value = world.dust.material.uniforms.uScale!.value = (innerHeight * ratio) / 900;
};

let slow = 0, frames = 0, settled = false;
let tried: { mean: number; ratio: number } | null = null;
let blink = 0;
const dart = new THREE.Vector3();
/** What bodies do by themselves, under what the story asks of them. */
const live = (f: Figure, dt: number): void => {
  // To the carol they rock together, out of the dark.
  const rock = light.star * 0.075 * Math.sin(time * 1.9 + f.height), b = f.body;
  b.turn = f.head.rotation.y * 0.3;
  b.move(dt, f.root.position, Boolean(f.prop?.visible), rock);
  f.skull.rotation.set(b.nod.x, b.nod.y, b.nod.z);
  if (f.veil) {
    f.veil.uNow.value.copy(f.head.quaternion).multiply(f.skull.quaternion);
    f.veil.uLate.value.slerp(f.veil.uNow.value, 1 - Math.exp(-dt * 5));
  }
  for (const l of f.lids) l.o.rotation.x = l.open + (l.shut - l.open) * b.lid;
  if (f.jaw && (f.jaw.rotation.x === 0 || f.jaw.rotation.x === b.chewed)) f.jaw.rotation.x = b.chewed = b.jaw;
};

/** What the eye is on, and so what is sharp. */
let sharp = 3;
const focus = (dt: number): number => {
  const p = camera.position, d = camera.getWorldDirection(new THREE.Vector3());
  let z = 12;
  const [lx, hx, lz, hz] = place === 'house' ? [-2.6, 2.6, -3.1, 3.1] : [BARN.x - 3.1, BARN.x + 3.1, -5, 5];
  const wall = Math.min(d.x > 0 ? (hx - p.x) / d.x : (lx - p.x) / (d.x - 1e-6), d.z > 0 ? (hz - p.z) / d.z : (lz - p.z) / (d.z - 1e-6), d.y < -0.05 ? -p.y / d.y : 99);
  if (wall > 0) z = Math.min(z, wall);
  if (place === 'house' && world.door.rotation.y < -0.8 && p.z < -1.4 && d.z < -0.6) z = 7;
  for (const f of Object.values(cast)) {
    if (!f.root.visible || f.root.parent !== scene) continue;
    const at = headAt(f), v = at.sub(p), l = v.length();
    if (d.angleTo(v) < Math.atan(0.42 / l) + 0.05) z = Math.min(z, Math.max(0.3, l - 0.12));
  }
  sharp += (z - sharp) * (1 - Math.exp(-dt * (light.up ? 40 : 4.5)));
  return sharp;
};

const frame = (dt: number): void => {
  time += dt;
  air.uLife.value = time;
  air.uGale.value = place === 'house' ? 0.25 * light.draught + light.star * 0.6 : 0.1;
  player.update(dt);
  for (let i = every.length - 1; i >= 0; i--) if (every[i]!(dt)) every.splice(i, 1);
  for (let i = waiting.length - 1; i >= 0; i--) {
    const w = waiting[i]!;
    if (w.test()) { waiting.splice(i, 1); w.done(); }
  }
  lights(dt);
  sound.hear(camera);
  hud.silent(sound.ctx.state !== 'running');
  // Eyes that follow you, with the small jumps of living ones.
  if (time > blink) {
    blink = time + 0.3 + Math.random() * 1.6;
    dart.set((Math.random() - 0.5) * 0.07, (Math.random() - 0.5) * 0.05, 0);
  }
  for (const f of Object.values(cast)) if (f.root.visible) live(f, dt);
  if (place === 'barn') world.heads.forEach((h, i) => {
    const skull = h.root.children[0]!, t = time * (0.8 + i * 0.07) + i * 9;
    // They chew, look round, and throw their heads.
    const toss = Math.max(0, Math.sin(t * 0.47 + i) - 0.93) * 6;
    skull.rotation.set(0.11 * Math.sin(t * 0.7) + 0.035 * Math.sin(t * 5.2) * Math.max(0, Math.sin(t * 0.31)) - toss * Math.abs(Math.sin(t * 6)), 0.17 * Math.sin(t * 0.43) + 0.06 * Math.sin(t * 1.1), 0.09 * Math.sin(t * 0.57) + 0.02 * Math.sin(t * 5.2 + 1) + toss * 0.4 * Math.sin(t * 7));
    const shut = h.eyes.emissiveIntensity > 0.05 ? 0 : Math.max(0, 1 - Math.abs(((t * 0.37 + i * 0.31) % 1) - 0.5) * 26) + 0.12;
    for (const l of h.lids) l.o.rotation.x = l.shut * Math.min(1, shut);
    const breath = Math.sin(t * 1.9);
    h.root.position.y = h.high + 0.012 * breath;
    h.flank.scale.set(h.big * (1 + 0.03 * breath), h.big * (1 + 0.012 * breath), h.big);
  });
  const to = camera.position.clone().add(dart);
  for (const f of Object.values(cast)) if (f.root.visible && f.root.parent === scene) for (const b of f.balls) b.lookAt(to);
  mirror.update(renderer, dt, time, light.dim * light.hand);
  mirror.glass.visible = place === 'house';
  const flame = light.hand > 0.02 && world.held.visible ? world.heldFlame.mesh.getWorldPosition(new THREE.Vector3()) : null;
  lens.render(dt, { ...view, focus: focus(dt), flame, smoke: place === 'house' ? 0.0021 : 0.0017, moon: moonbeam });
};

const start = async (): Promise<void> => {
  const tick = (): void => {};
  await recall('./a/shapes.bin').then(tick);
  if (import.meta.env.DEV) console.log('ready: shapes', Math.round(performance.now()));
  await Promise.all([world.build(tick), sound.learn().then(tick)]);
  if (import.meta.env.DEV) console.log('ready: world', Math.round(performance.now()));
  for (const who of ['goat', 'bear', 'death', 'sack', 'child'] as const) {
    cast[who] = figure(who);
    scene.add(cast[who].root);
    await new Promise((next) => setTimeout(next));
  }
  paper = (cast.sack.root.getObjectByName('paper') as THREE.Mesh).material as THREE.MeshStandardMaterial;
  mirror.glass.position.set(2.543, MIRROR.y, MIRROR.z);
  mirror.glass.rotation.y = -Math.PI / 2;
  world.room.add(mirror.glass);
  const minutes = 23 * 60 + 48;
  if (world.hour.hand) world.hour.hand.rotation.z = -((minutes / 720) % 1) * Math.PI * 2;
  if (world.hour.minute) world.hour.minute.rotation.z = -((minutes / 60) % 1) * Math.PI * 2;

  // The light that comes back off the walls, taken once for each place.
  world.moon.shadow.autoUpdate = false;
  const pmrem = new THREE.PMREMGenerator(renderer);
  mirror.glass.visible = false;
  for (const f of Object.values(cast)) hide(f);
  world.snow.visible = world.dust.visible = false;
  for (const [where, at] of [['barn', new THREE.Vector3(BARN.x, 1.6, 0)], ['house', new THREE.Vector3(0.3, 1.45, 0.9)]] as const) {
    enter(where);
    world.snow.visible = false;
    world.candle.position.copy(at).add(new THREE.Vector3(0, 0, 0.6));
    world.candle.intensity = 1.5;
    world.tableLight.intensity = 1.4;
    if (where === 'barn') world.tableLight.position.set(BARN.x, 1.4, -1.2);
    environments[where] = pmrem.fromScene(scene, 0.03, 0.05, 60, { position: at }).texture;
  }
  world.dust.visible = true;
  if (import.meta.env.DEV) console.log('ready: light', Math.round(performance.now()));
  lens = new Lens(renderer, scene, camera, strong, world.candle, glows);
  fit();
  window.addEventListener('resize', fit);
  // Everything is drawn once behind the dark, so nothing stutters when it first appears.
  for (const f of Object.values(cast)) f.root.visible = true;
  for (const where of ['barn', 'house'] as const) {
    enter(where);
    player.at.set(where === 'barn' ? BARN.x : 0.1, 1.62, 2.25);
    for (const f of Object.values(cast)) f.root.position.set(player.at.x, 0, -1);
    frame(0.016);
  }
  if (import.meta.env.DEV) console.log('ready', Math.round(performance.now()));
  // Sound is on from the start where the browser allows it, and otherwise from the first touch or key.
  wake();
  void night();
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    // The browser's clock for a frame can lie before our own when the machine is busy.
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
    const real = now - last;
    last = now;
    frame(dt);
    // A slower machine gets fewer pixels, not fewer frames.
    if (real < 700) { slow += real; frames++; }
    if (frames === 90 || slow > 2500) {
      const mean = slow / frames;
      // If the last step down did not help, the pixels were not to blame: they come back, and stay.
      if (tried && mean > tried.mean * 0.93) { ratio = tried.ratio; tried = null; settled = true; fit(); }
      else if (mean > 24 && ratio > 0.7 && !settled) { tried = { mean, ratio }; ratio = Math.max(0.7, ratio * 0.82); fit(); }
      else tried = null;
      slow = frames = 0;
    }
  });
};

if (import.meta.env.DEV) {
  // For looking at one moment at a time while building.
  const go = (where: 'house' | 'barn', p: [number, number, number], q: [number, number, number], f?: () => void): void => {
    renderer.setAnimationLoop(null);
    calls++;
    every.length = waiting.length = 0;
    Object.assign(view, { fear: 0, breath: 0, shock: 0, fade: 0 });
    enter(where);
    player.pull = 1;
    player.pullTo.set(...q);
    player.at.set(...p);
    f?.();
    for (let i = 0; i < 50; i++) player.update(0.05);
    world.moon.shadow.needsUpdate = true;
    for (let i = 0; i < 3; i++) { view.fade = 0; frame(0.016); }
  };
  /** Runs the story ahead without drawing it, then draws one frame. */
  let hands = true;
  const alone = (): void => { hands = false; Object.assign(player, { pointing: false }); };
  window.addEventListener('pointermove', (e) => { if (!hands) e.stopImmediatePropagation(); }, true);
  const ahead = async (seconds: number, each?: () => void): Promise<string> => {
    renderer.setAnimationLoop(null);
    const { render } = lens;
    lens.render = () => {};
    const end = time + seconds;
    let n = 0;
    while (time < end) {
      each?.();
      frame(0.033);
      await Promise.resolve();
      if (++n % 60 === 0) await new Promise((next) => setTimeout(next));
    }
    lens.render = render;
    frame(0.001);
    return `${time.toFixed(1)}s at ${player.at.x.toFixed(2)},${player.at.z.toFixed(2)} fade ${view.fade.toFixed(2)} done ${[...done].join()}`;
  };
  Object.assign(window, { x: { go, spots, reach, supper, greeting, throughTheDoor, intoTheMirror, intoTheBarn, reset, every, ahead, alone, world, player, cast, light, view, mirror, sound, done, camera, renderer, lens: () => lens, frame, put, sit, hide, lunge, THREE, at: () => time } });
}

start().catch((reason: unknown) => {
  console.error(reason);
});
