import * as THREE from 'three';

// What is left on the wall at the end, written by a wet finger while you watch.

type Stroke = [number, number][];
const letters: Record<string, { wide: number; strokes: Stroke[] }> = {
  M: { wide: 1.05, strokes: [[[0, 1.02], [0.1, 0], [0.5, 0.66], [0.9, 0.02], [1.02, 1.04]]] },
  E: { wide: 0.85, strokes: [[[0.86, 0.02], [0.08, 0], [0.05, 1], [0.92, 0.96]], [[0.06, 0.48], [0.7, 0.5]]] },
  R: { wide: 0.9, strokes: [[[0.08, 1.04], [0.06, 0]], [[0, 0.07], [0.5, -0.03], [0.88, 0.22], [0.56, 0.48], [0.1, 0.53]], [[0.34, 0.5], [0.98, 1.08]]] },
  Y: { wide: 0.95, strokes: [[[0, 0], [0.48, 0.5]], [[1, -0.04], [0.5, 0.5], [0.38, 1.1]]] },
  C: { wide: 0.9, strokes: [[[0.92, 0.18], [0.55, -0.03], [0.1, 0.32], [0.09, 0.72], [0.48, 1.03], [0.96, 0.82]]] },
  H: { wide: 0.92, strokes: [[[0.08, 0], [0.05, 1.03]], [[0.92, -0.05], [0.94, 1]], [[0.05, 0.53], [0.94, 0.46]]] },
  I: { wide: 0.4, strokes: [[[0.5, 0], [0.46, 1.02]]] },
  S: { wide: 0.85, strokes: [[[0.9, 0.14], [0.52, -0.03], [0.12, 0.2], [0.36, 0.45], [0.76, 0.6], [0.88, 0.84], [0.5, 1.03], [0.03, 0.88]]] },
  T: { wide: 0.95, strokes: [[[0, 0.05], [1.02, -0.01]], [[0.51, 0.02], [0.46, 1.06]]] },
  A: { wide: 0.95, strokes: [[[0, 1.03], [0.48, -0.03], [1, 1.02]], [[0.18, 0.66], [0.86, 0.6]]] },
};

const WIDE = 1.24, HIGH = 1.1, W = 1280, H = Math.round((W * HIGH) / WIDE), PX = W / WIDE;

export class Words {
  readonly mesh: THREE.Mesh;
  /** When each stroke begins, 0 to 1, and where, for its sound. */
  readonly strokes: { from: number; at: THREE.Vector3 }[] = [];
  private readonly ink = { value: 0 };
  private readonly material: THREE.MeshPhysicalMaterial;

  constructor(x: number, y: number, z: number) {
    const thick = new Float32Array(W * H), when = new Float32Array(W * H).fill(2);
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const dab = (cx: number, cy: number, r: number, h: number, t: number): void => {
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(H - 1, cy + r); j++) for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(W - 1, cx + r); i++) {
        const d = Math.hypot(i - cx, j - cy) / r;
        if (d >= 1) continue;
        const k = j * W + i;
        thick[k] = Math.max(thick[k]!, h * Math.sqrt(1 - d * d));
        when[k] = Math.min(when[k]!, t);
      }
    };
    const lines = [{ text: 'MERRY', tall: 0.29, wide: 0.176, gap: 0.05, top: 0.07 }, { text: 'CHRISTMAS', tall: 0.215, wide: 0.112, gap: 0.028, top: 0.47 }];
    const paths: { points: [number, number][]; r: number }[] = [];
    for (const l of lines) {
      const long = [...l.text].reduce((s, c) => s + letters[c]!.wide * l.wide + l.gap, -l.gap);
      let left = (WIDE - long) / 2;
      for (const c of l.text) {
        const g = letters[c]!, dy = (rnd() - 0.5) * 0.035, lean = (rnd() - 0.5) * 0.12, k = 0.94 + rnd() * 0.14;
        for (const s of g.strokes) {
          paths.push({ r: l.tall * PX * 0.038, points: s.map(([u, v]) => [
            (left + (u * g.wide + (0.5 - v) * lean) * l.wide + (rnd() - 0.5) * 0.007) * PX, (l.top + dy + v * l.tall * k + (rnd() - 0.5) * 0.008) * PX]) });
        }
        left += g.wide * l.wide + l.gap;
      }
    }
    const curves = paths.map((p) => new THREE.CatmullRomCurve3(p.points.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'catmullrom', 0.35));
    const total = curves.reduce((s, c) => s + c.getLength() + 60, 0);
    let run = 0;
    curves.forEach((curve, n) => {
      const long = curve.getLength(), steps = Math.ceil(long / 1.5), r = paths[n]!.r, from = (run / total) * 0.86;
      const lanes = Array.from({ length: 9 }, () => [rnd() * 9, 0.7 + rnd() * 0.5] as const);
      const p = new THREE.Vector3(), d = new THREE.Vector3();
      curve.getPoint(0, p);
      this.strokes.push({ from, at: new THREE.Vector3(x + p.x / PX - WIDE / 2, y + HIGH / 2 - p.y / PX, z + 0.05) });
      for (let i = 0; i <= steps; i++) {
        const u = i / steps, t = ((run + u * long) / total) * 0.86;
        curve.getPointAt(u, p);
        curve.getTangentAt(u, d);
        // The finger presses where it lands, and the paint runs out on the way.
        const press = 1.15 - 0.35 * u + 0.25 * Math.exp(-u * 12) + 0.1 * Math.sin(u * 17 + n);
        lanes.forEach(([o, w], q) => {
          const side = ((q - 4) / 4) * r * press, dry = Math.sin(o * 7 + u * long * 0.021 * w) + 0.6 * Math.sin(o * 3 + u * long * 0.057);
          if (dry > 1.4 - 0.95 * u - Math.abs(q - 4) * 0.07) return;
          dab(p.x - d.y * side + (rnd() - 0.5) * 1.6, p.y + d.x * side + (rnd() - 0.5) * 1.6, r * 0.34 * w, 0.55 + 0.45 * (1 - Math.abs(q - 4) / 5), t);
        });
        if (rnd() < 0.0016) dab(p.x + (rnd() - 0.5) * r * 9, p.y + rnd() * r * 7, 1.5 + rnd() * 3.5, 0.8, t);
      }
      // It runs down.
      for (let q = 0; q < 1 + Math.floor(rnd() * 2.4); q++) {
        const u = 0.15 + rnd() * 0.85, far = (0.035 + 0.27 * rnd() ** 2) * PX, w = 1.7 + rnd() * 2, t = ((run + u * long) / total) * 0.86 + 0.01;
        curve.getPointAt(u, p);
        let sx = p.x;
        for (let i = 0; i < far; i++) {
          const v = i / far;
          sx += (rnd() - 0.5) * 0.35;
          dab(sx, p.y + i, w * (1.5 - 0.7 * Math.min(1, v * 4)) * (v > 0.93 ? 1.5 : 1), 0.75, Math.min(1, t + 0.3 * v * v + 0.04 * v));
        }
      }
      run += long + 60;
    });
    const data = new Uint8Array(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, o = ((H - 1 - j) * W + i) * 4;
      data[o] = Math.min(255, thick[k]! * 255);
      // Beside the paint, the time of the nearest paint, so that its edge is clean.
      let t = when[k]!;
      if (t > 1) for (const m of [-1, 1, -W, W, -2, 2, -2 * W, 2 * W]) t = Math.min(t, when[k + m] ?? 2);
      data[o + 1] = Math.min(255, t * 250);
      data[o + 3] = 255;
    }
    const map = new THREE.DataTexture(data, W, H);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 8;
    map.needsUpdate = true;
    this.material = new THREE.MeshPhysicalMaterial({ color: 0x430504, roughness: 0.2, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { tInk: { value: map }, uInk: this.ink });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vInk;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInk = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vInk; uniform sampler2D tInk; uniform float uInk;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 ink = texture2D(tInk, vInk);
          diffuseColor.a = smoothstep(.12, .42, ink.r) * step(ink.g * 255. / 250., uInk);
          if (diffuseColor.a < .01) discard;
          diffuseColor.rgb *= mix(1.7, .5, ink.r);`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          { vec2 e = vec2(1.5 / ${W}., 1.5 / ${H}.);
            vec2 g = vec2(texture2D(tInk, vInk + vec2(e.x, 0.)).r - texture2D(tInk, vInk - vec2(e.x, 0.)).r, texture2D(tInk, vInk + vec2(0., e.y)).r - texture2D(tInk, vInk - vec2(0., e.y)).r);
            normal = normalize(normal - 1.3 * (g.x * (viewMatrix * vec4(1., 0., 0., 0.)).xyz + g.y * (viewMatrix * vec4(0., 1., 0., 0.)).xyz)); }`);
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, HIGH), this.material);
    this.mesh.position.set(x, y, z + 0.003);
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** 0: nothing yet. 1: all of it. */
  write(u: number): void {
    this.ink.value = u;
    this.mesh.visible = u > 0;
    this.material.color.set(0x430504);
    this.material.roughness = 0.2;
  }

  /** A night later. */
  dry(): void {
    this.material.color.set(0x2c0a07);
    this.material.roughness = 0.75;
  }
}
