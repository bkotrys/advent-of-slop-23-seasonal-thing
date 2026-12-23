// Makes public/a/shapes.bin and public/a/voices.mp3, which the page only plays back. `pnpm bake`; needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { gzipSync } from 'node:zlib';
import { cow, figure, grip, trunk } from '../src/figures';
import { tape } from '../src/sdf';
import type { Shape } from '../src/sdf';
import { Voices } from './voices';

const out = 'public/a';
const parts = new Set(process.argv.slice(2));

// `bake shapes` makes everything. `make <names>` makes only those and keeps them; `pack` puts together what is kept.
const kept = 'node_modules/.bake/kept';
const all: Record<string, () => unknown> = { ...Object.fromEntries((['goat', 'bear', 'death', 'sack', 'child'] as const).map((who) => [who, () => figure(who)])), grip, ox: () => cow(true), cow: () => cow(false), trunk };
if (parts.has('shapes') || parts.has('make')) {
  tape.recording = true;
  mkdirSync(kept, { recursive: true });
  for (const [name, make] of Object.entries(all)) {
    if (!parts.has('shapes') && !parts.has(name)) continue;
    const from = performance.now();
    tape.shapes.clear();
    make();
    writeFileSync(`${kept}/${name}`, serialize([...tape.shapes]));
    console.log(name, tape.shapes.size, `${((performance.now() - from) / 1000).toFixed(1)} s`);
  }
}
if (parts.has('shapes') || parts.has('pack')) {
  tape.shapes.clear();
  for (const name of Object.keys(all)) if (existsSync(`${kept}/${name}`)) for (const [key, s] of deserialize(readFileSync(`${kept}/${name}`)) as [string, Shape][]) tape.shapes.set(key, s);
  const head: Record<string, { n: number; i: number; min: number[]; size: number[]; arm?: boolean }> = {};
  const chunks: Uint8Array[] = [];
  for (const [name, s] of tape.shapes) {
    const n = s.position.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    s.position.forEach((v, k) => { min[k % 3] = Math.min(min[k % 3]!, v); max[k % 3] = Math.max(max[k % 3]!, v); });
    const size = min.map((m, k) => max[k]! - m || 1);
    const position = Uint16Array.from(s.position, (v, k) => Math.round(((v - min[k % 3]!) / size[k % 3]!) * 65535));
    const normal = new Int8Array(n * 3);
    for (let v = 0; v < n; v++) {
      const l = Math.hypot(s.normal[v * 3]!, s.normal[v * 3 + 1]!, s.normal[v * 3 + 2]!) || 1;
      for (let k = 0; k < 3; k++) normal[v * 3 + k] = Math.round((s.normal[v * 3 + k]! / l) * 127);
    }
    const color = Uint8Array.from(s.color, (v) => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255));
    // Neighbours in the list are neighbours in number, so the differences pack well.
    const index = Int32Array.from(s.index, (v, k) => v - (k ? s.index[k - 1]! : 0));
    head[name] = { n, i: index.length, min, size, ...(s.arm && { arm: true }) };
    const arm = Uint8Array.from(s.arm ?? [], (v) => Math.round(v * 255));
    for (const a of [position, normal, color, index, arm]) chunks.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }
  const json = new TextEncoder().encode(JSON.stringify(head));
  const packed = gzipSync(Buffer.concat([new Uint8Array(new Uint32Array([json.length]).buffer), json, ...chunks]), { level: 9 });
  writeFileSync(`${out}/shapes.bin`, packed);
  console.log('shapes', Object.keys(head).length, (packed.length / 1e6).toFixed(2), 'MB');
}

if (parts.has('voices')) {
  const { bank } = new Voices();
  const RATE = 44100, gap = Math.floor(0.08 * RATE);
  const places: Record<string, [number, number]> = {};
  let at = gap;
  for (const [name, d] of bank) { places[name] = [at, d.length]; at += d.length + gap; }
  const all = new Float32Array(at);
  for (const [name, d] of bank) all.set(d, places[name]![0]);
  const raw = `${process.env.TMPDIR ?? '/tmp'}/voices.f32`;
  writeFileSync(raw, new Uint8Array(all.buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', raw, '-c:a', 'libmp3lame', '-q:a', '1', `${out}/voices.mp3`]);
  rmSync(raw);
  writeFileSync('src/voices.json', JSON.stringify(places));
  console.log('voices', bank.size, (at / RATE).toFixed(1), 's');
}
