import * as THREE from 'three';
import { Sound } from './audio';
import { figure } from './figures';
import type { Figure, Who } from './figures';
import { recall } from './sdf';
import { Mirror } from './mirror';
import { Player } from './player';
import { Lens } from './post';
import { BARN, CLOCK, DOOR, HATCH, MIRROR, SEATS, WINDOW, World, wax } from './world';
import './style.css';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

const strong = !matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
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

const light = { hand: 1, table: [1, 1] as [number, number], draught: 0, dim: 1, moon: 0.55, star: 0, stove: 1, up: false };
const view = { fade: 1, fear: 0, breath: 0, shock: 0, exposure: 2.5 };
let place: 'house' | 'barn' = 'house';
const environments = {} as Record<'house' | 'barn', THREE.Texture>;

const flicker = (t: number, k: number): number =>
  1 + 0.055 * Math.sin(t * 11.3 + k) + 0.04 * Math.sin(t * 23.7 + k * 3) + 0.05 * Math.sin(t * 5.1 + k * 7) * Math.sin(t * 2.3);

let paper: THREE.MeshStandardMaterial | null = null;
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
  world.held.position.lerp(p, 1 - Math.exp(-dt * 16));
  if (world.held.position.distanceTo(p) > 0.3) world.held.position.copy(p);
  world.held.rotation.set(0, player.yaw, Math.sin(time * 1.1) * 0.012);
  world.heldFlame.update(dt, light.hand > 0.02 ? Math.min(1, 0.25 + hand * 0.75) : 0, gust);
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
  wax.emissiveIntensity = 0.35 * light.dim * Math.min(1, Math.max(light.hand, light.table[0]!, light.table[1]!));
  if (paper) paper.emissiveIntensity = 1.5 * light.star * light.dim;
  scene.environmentIntensity = (lamp ? 0.55 : 0.4) * (0.12 + 0.88 * Math.min(1, light.dim * (light.hand * 0.4 + a * 0.35 + b * 0.25)));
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
  f.root.traverse((o) => { if (o.name === 'prop') o.visible = true; });
};
const hide = (f: Figure): void => { f.root.visible = false; };
const seatOf: Record<Who, number> = { goat: 0, child: 1, bear: 2, death: 3, sack: 4 };
const sit = (f: Figure): void => {
  const [x, z, yaw] = SEATS[seatOf[f.who]]!;
  put(f, x, z, yaw, f.who === 'child' ? 0.06 : -0.43);
  f.root.traverse((o) => { if (o.name === 'prop') o.visible = false; });
  f.head.rotation.x = 0.55;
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
  const [near, rise, nod] = f.who === 'goat' ? [0.72, 0.03, -0.2] : f.who === 'bear' ? [0.52, -0.02, -0.02] : [0.36, -0.035, 0.03];
  light.up = true;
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
    world.candle.position.copy(camera.position).addScaledVector(fwd, 0.14).addScaledVector(side, 0.36).add(new THREE.Vector3(0, -0.2, 0));
    world.candle.intensity = (snout ? 1.1 : 0.5) * (0.8 + 0.2 * Math.sin(u * 90));
    view.shock = 1 - u * 0.4;
  });
  view.fade = 1;
  view.shock = 0;
  light.up = false;
  world.held.visible = true;
  f.eyes.emissiveIntensity = 0;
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

// ---- The paths

type Path = 'door' | 'mirror' | 'barn';
const done = new Set<Path>();
const guestAfter: Record<Path, Who> = { door: 'goat', mirror: 'death', barn: 'bear' };

const throughTheDoor = async (): Promise<void> => {
  world.outside.visible = true;
  sound.tension(0.3);
  await player.walk([[-1.3, 1.75], [-2.12, 0.55], [-2.1, -0.95], [-1.28, -1.95]]);
  player.heading = 0;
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
    });
    const s = cast.sack.root.position;
    world.starLight.position.set(s.x + 0.27, 2.2, s.z + 0.55);
  };
  stand(8.2);
  light.star = 1;
  world.moon.shadow.needsUpdate = true;
  light.moon = 0.95;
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
  for (const [d, t] of [[5.9, 100], [3.7, 66], [2.05, 44]] as const) {
    await gutter(0.5, () => {
      stand(d);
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
    for (const who of ['bear', 'death', 'sack', 'child'] as const) hide(cast[who]);
    light.star = 0;
    put(cast.goat, DOOR.x + 0.04, DOOR.z - 0.33, 0, -0.02);
    cast.goat.head.rotation.z = 0.3;
    sound.wind(0.25, 0.4, 0.3);
    sound.tension(0.2, 0.3);
  });
  await pull(headAt(cast.goat), 0.8, 0.7);
  await wait(1.3);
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
  light.moon = 0.55;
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
    g.head.rotation.y = (back > 0 ? back : back) * smooth(u);
  });
  await wait(0.8);
  light.dim = 0.01;
  sound.tension(0, 0.1);
  await wait(0.75);
  await lunge(g);
};

const intoTheMirror = async (): Promise<void> => {
  mirror.active = true;
  mirror.set({ fog: 1, ghost: 0, front: 0, crack: 0 });
  sound.tension(0.25);
  let seen: boolean | null = null;
  // Asked for only now, on the way to the glass.
  void mirror.open().then((yes) => (seen = yes));
  await player.walk([[1.35, 1.75], [2.0, 0.72], [2.16, -0.55], [1.74, MIRROR.z]]);
  player.heading = -Math.PI / 2;
  await pull(MIRROR, 0.8, 1.2);
  sound.play('breath', null, 0.35, 1.05);
  await until(() => seen !== null, 40);
  if (seen) mirror.you = 1;
  await over(4, (u) => mirror.set({ fog: 1 - 0.93 * u }));
  await wait(3.2);
  const ghost = cast.death;
  mirror.setGhost(ghost);
  ghost.root.visible = true;
  ghost.root.rotation.set(0, 0, 0);
  ghost.root.traverse((o) => { if (o.name === 'prop') o.visible = true; });
  sound.musicBox(MIRROR.clone().add(new THREE.Vector3(2, 0, 0)), 0.9, 62, 0.5);
  const stand = (x: number, z: number, drop: number, roll: number): void => {
    ghost.root.position.set(x, -1.85 + drop, z);
    ghost.head.rotation.set(0.05, -x * 0.35, roll);
  };
  for (const [x, z, drop, roll, hold] of [[0.72, -6, 0.32, 0, 3.4], [-0.45, -3.7, 0.24, -0.12, 3], [0.27, -2.2, 0.17, 0.16, 2.8], [0.185, -1.32, 0.12, 0.3, 3.4]] as const) {
    await gutter(0.35, () => {
      stand(x, z, drop, roll);
      mirror.set({ ghost: 1 });
    });
    sound.play(pick(['step0', 'step1', 'step2']), MIRROR, 0.8, 0.7);
    sound.tension(0.75 + z * 0.075, 1.5);
    await wait(hold);
  }
  const ear = camera.position.clone().add(new THREE.Vector3(-0.35, 0, 0.12));
  sound.play('breath', ear, 1.1, 0.85);
  await wait(2.6);
  sound.play('say:chodz', ear, 1.5, 0.9);
  await wait(1.6);
  // Now the reflection stops. You do not.
  sound.hush();
  sound.tension(0, 0.3);
  mirror.freeze(true);
  await wait(3);
  sound.play('knock', MIRROR, 0.8, 1.9);
  await wait(1);
  sound.play('knock', MIRROR, 1.1, 1.8);
  await wait(0.7);
  sound.play('glass', MIRROR, 1.4);
  sound.play('knock', MIRROR, 1.5, 1.5);
  mirror.set({ crack: 1 });
  await over(1.1, (u) => {
    ghost.root.position.set(0.21 * (1 - u), -1.79 - 0.03 * u, -1.32 + 0.5 * smooth(u));
    ghost.head.rotation.set(0, 0, 0.3 * (1 - u));
    mirror.set({ front: smooth(u) });
  });
  mirror.close();
  light.dim = 0.01;
  await wait(0.6);
  mirror.set({ ghost: 0, crack: 0 });
  mirror.active = false;
  sound.play('glass', null, 1);
  await lunge(ghost);
};

const intoTheBarn = async (): Promise<void> => {
  sound.tension(0.3);
  await player.walk([[-1.3, 1.75], [-2.08, 0.62], [-1.72, HATCH.z]]);
  player.heading = Math.PI / 2;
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
  const words = ['say:chodz', 'say:siadaj', 'say:miejsce', 'say:czas'];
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
    await gutter(0.35, () => { for (const i of [4, 1, 3, 0, 2, 5].slice(0, n)) turnTo(i, 1); });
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
  });
  view.fear = 0.2;
  await wait(2.3);
  sound.play('snort', headAt(cast.bear), 1.5, 0.55);
  await until(() => player.off(headAt(cast.bear)) < 0.5, 5.5);
  if (player.off(headAt(cast.bear)) >= 0.5) {
    sound.play('say:chodz', headAt(cast.bear), 2, 0.7);
    await pull(headAt(cast.bear), 0.97, 1.5);
  }
  player.pullTo.copy(headAt(cast.bear));
  await over(0.5, (u) => (player.pull = Math.max(player.pull, 0.8 * u)));
  sound.play('rise', null, 0.9);
  await wait(1.75);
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
    sound.tension(0.35 + 0.1 * seatOf[who], 1);
    await wait(0.75);
  }
  await wait(1.6);
  sound.hush();
  await over(0.5, (u) => (light.table[0] = 1 - u));
  sound.play('say:miejsce', new THREE.Vector3(-0.1, 1.2, 0.85), 1.8, 0.85);
  await wait(2.4);
  await over(0.5, (u) => (light.table[1] = 1 - u));
  light.stove = 0.15;
  sound.tension(0, 0.4);
  await wait(1.2);
  sound.play('say:siadaj', new THREE.Vector3(1.0, 1.2, 0.9), 1.8, 0.8);
  await wait(2.6);
  sound.play('breath', camera.position.clone().add(new THREE.Vector3(-0.2, 0, 0.1)), 1, 0.9);
  await wait(3.1);
  light.hand = 1;
  await lunge(cast.child);
  for (const f of Object.values(cast)) hide(f);
  world.chairs[5]!.visible = true;
  light.stove = 1;
  await wait(4);
  sound.musicBox(new THREE.Vector3(0, 0.9, -0.2), 0.7, 58, 0.8);
  await wait(9);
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
  Object.assign(light, { hand: 1, table: [1, 1], draught: 0, dim: 1, moon: 0.55, star: 0, stove: 1, up: false });
  Object.assign(view, { fear: 0, breath: 0, shock: 0 });
  player.pull = 0;
  player.at.set(0.1, 1.62, 2.25);
  player.face(0);
  player.onStep = () => {
    sound.play(pick(['step0', 'step1', 'step2']), camera.position.clone().setY(0), 0.55, 0.9 + Math.random() * 0.2);
    if (Math.random() < 0.3) sound.play(pick(['creak2', 'creak3']), camera.position.clone().setY(0), 0.25, 0.8 + Math.random() * 0.5);
  };
};

const spots: Record<Path, { at: THREE.Vector3; size: number }> = {
  door: { at: DOOR, size: 0.62 }, mirror: { at: MIRROR, size: 0.6 }, barn: { at: HATCH, size: 0.62 },
};
let press = false;

/** Looking at a thing long enough is choosing it. */
const choose = async (): Promise<Path> => {
  let on: Path | null = null, held = 0, beat = 0;
  let chosen: Path | null = null;
  await new Promise<void>((ok) => every.push((dt) => {
    // The middle of the view or the hidden pointer: whichever is nearer to something.
    const aims = [camera.getWorldDirection(new THREE.Vector3()), player.aim()];
    let now: Path | null = null, best = 1;
    for (const p of ['door', 'mirror', 'barn'] as const) {
      if (done.has(p)) continue;
      const v = spots[p].at.clone().sub(camera.position);
      const miss = Math.min(...aims.map((a) => a.angleTo(v))) / (Math.atan(spots[p].size / v.length()) * 1.2);
      if (miss < best) { best = miss; now = p; }
    }
    if (now !== on) { on = now; held = Math.min(held, 0.3); }
    held = Math.max(0, held + (on ? dt : -dt * 1.5));
    if (on && press) held = 9;
    press = false;
    const u = Math.min(1, Math.max(0, (held - 0.5) / 2));
    player.lean = 0.28 * smooth(u);
    view.fear = 0.55 * u;
    if (u > 0.1 && time > beat) {
      beat = time + 1 - u * 0.35;
      sound.play('heart', null, 0.35 + u * 0.7);
    }
    if (on && u >= 1) { chosen = on; ok(); return true; }
    return false;
  }));
  void over(1.4, (u) => { player.lean = 0.28 * (1 - u); view.fear = 0.55 * (1 - u); });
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
      put(cast.child, WINDOW.x + 0.05, WINDOW.z - 0.62, 0, 0.28);
      cast.child.head.rotation.z = 0.2;
      await until(() => !mine() || player.off(WINDOW) < 0.42, 14);
      if (!mine()) break;
      sound.play('rise', WINDOW, 0.5, 1.2);
      await wait(1.5);
      if (!mine()) break;
      sound.play('knock', WINDOW, 0.9, 2.4);
      await gutter(0.3, () => { if (mine()) hide(cast.child); });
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
      sound.play('say:chodz', MIRROR, 1.3, 0.85);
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

const night = async (): Promise<never> => {
  for (;;) {
    done.clear();
    while (done.size < 3) {
      reset();
      sound.wind(0.42, 0.06, 4);
      sound.tension(0.12 + done.size * 0.1, 6);
      mirror.active = !done.has('mirror');
      mirror.set({ fog: 0.35, ghost: 0, front: 0 });
      void haunt(++calls);
      // By the clock and not by the frame, so a slow machine is not left in the dark.
      const from = performance.now(), long = done.size ? 3000 : 4500;
      await until(() => {
        const u = Math.min(1, (performance.now() - from) / long);
        view.fade = 1 - smooth(u);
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

const wake = (): void => {
  press = true;
  if (sound.awake) return;
  void sound.ctx.resume().then(() => {
    sound.wind(0.42, 0.06, 2);
    sound.tension(0.15, 5);
    for (let i = 0; i < 3; i++) sound.play('knock', DOOR, 1.7, 0.95, 1.2 + i * 0.62);
  });
  const motion = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  motion?.requestPermission?.().catch((reason: unknown) => console.info('No motion sensor:', reason));
};
renderer.domElement.addEventListener('click', wake);
window.addEventListener('keydown', wake);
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

let slow = 0, frames = 0;
let blink = 0;
const dart = new THREE.Vector3();
const frame = (dt: number): void => {
  time += dt;
  player.update(dt);
  for (let i = every.length - 1; i >= 0; i--) if (every[i]!(dt)) every.splice(i, 1);
  for (let i = waiting.length - 1; i >= 0; i--) {
    const w = waiting[i]!;
    if (w.test()) { waiting.splice(i, 1); w.done(); }
  }
  lights(dt);
  sound.hear(camera);
  // Eyes that follow you, with the small jumps of living ones.
  if (time > blink) {
    blink = time + 0.3 + Math.random() * 1.6;
    dart.set((Math.random() - 0.5) * 0.07, (Math.random() - 0.5) * 0.05, 0);
  }
  const to = camera.position.clone().add(dart);
  for (const f of Object.values(cast)) if (f.root.visible && f.root.parent === scene) for (const b of f.balls) b.lookAt(to);
  mirror.update(renderer, dt, time, light.dim * light.hand);
  mirror.glass.visible = place === 'house';
  lens.render(dt, view);
};

const start = async (): Promise<void> => {
  const ember = document.querySelector<HTMLElement>('.ember');
  let got = 0;
  const tick = (): void => ember?.style.setProperty('--glow', String(Math.min(1, ++got / 22)));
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
  lens = new Lens(renderer, scene, camera, strong);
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
  ember?.remove();
  if (import.meta.env.DEV) console.log('ready', Math.round(performance.now()));
  void night();
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    const real = now - last;
    last = now;
    frame(dt);
    // A slower machine gets fewer pixels, not fewer frames.
    if (real < 700) { slow += real; frames++; }
    if (frames === 90 || slow > 2500) {
      const mean = slow / frames;
      if (mean > 24 && ratio > 0.7) { ratio = Math.max(0.7, ratio * 0.82); fit(); }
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
  Object.assign(window, { x: { go, ahead, alone, world, player, cast, light, view, mirror, sound, done, camera, renderer, lens: () => lens, frame, put, sit, hide, lunge, THREE, at: () => time } });
}

start().catch((reason: unknown) => {
  document.querySelector('.ember')?.remove();
  console.error(reason);
});
