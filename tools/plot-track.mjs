/**
 * Draws a race track to an SVG (plan and height profile) and checks it:
 *   node tools/plot-track.mjs <track> <out.svg>
 * Reports the length, tightest bend, steepest slope and places where two parts
 * of the track come too close to each other.
 */
import fs from 'node:fs';
import { Track } from '../src/race/Track.js';
import { TRACKS } from '../src/race/tracks.js';

const [, , id = 'speedway', file] = process.argv;
const T = new Track(TRACKS[id]);
const N = T.count, S = T.samples;
const road = (s) => (s.kind ?? 'road') === 'road';
let kMax = 0, kAt = 0, slope = 0, slopeAt = 0;
S.forEach((s, i) => {
  if (road(s) && Math.abs(s.k) > kMax) { kMax = Math.abs(s.k); kAt = i; }
  if (road(s) && Math.abs(s.t.y) > slope) { slope = Math.abs(s.t.y); slopeAt = i; }
});
console.log(`${id}: ${T.length.toFixed(1)} m, ${N} samples, tightest radius ${(1 / kMax).toFixed(2)} m at ${kAt}, steepest ${(Math.asin(slope) * 57.3).toFixed(0)}° at ${slopeAt}, lowest ${Math.min(...S.map((s) => s.p.y)).toFixed(2)}`);
// Clearance between edges of parts that are far apart along the lap
const pts = S.map((s, i) => [-1, -0.5, 0, 0.5, 1].map((u) => T.point(i, u * (T.halfWidth + 0.08))));
const bad = [];
for (let i = 0; i < N; i += 2) for (let j = i + 16; j < N; j += 2) {
  if (N - j + i < 16) continue;
  if (S[i].p.distanceTo(S[j].p) > 4) continue;
  for (const a of pts[i]) for (const b of pts[j]) {
    const h = Math.hypot(a.x - b.x, a.z - b.z), v = Math.abs(a.y - b.y);
    if (h < 0.35 && v < 0.95 || a.distanceTo(b) < 0.1) { bad.push([i, j, +h.toFixed(2), +v.toFixed(2)]); }
  }
}
const near = bad.filter((b, n) => n === 0 || Math.abs(b[0] - bad[n - 1][0]) > 4 || Math.abs(b[1] - bad[n - 1][1]) > 12);
console.log(near.length ? `too close (sample, sample, apart, height): ${JSON.stringify(near.slice(0, 16))}` : 'no part of the track comes too close to another');
for (const g of [...T.guides, ...T.gaps]) console.log(`  ${JSON.stringify(g.piece)} samples ${g.a}–${g.b} from (${S[g.a].p.toArray().map((v) => v.toFixed(1))}) to (${T.at(g.b).p.toArray().map((v) => v.toFixed(1))})`);
if (file) {
  const k = 14, ox = 36 * k, oz = 27 * k, col = (s) => ({ guide: '#2563eb', gap: '#dc2626' }[s.kind] ?? `hsl(${28 + s.p.y * 14} 90% 50%)`);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="1010" height="960" font-size="11" font-family="sans-serif"><rect width="1010" height="960" fill="#eef6ff"/>`;
  [...S.keys()].sort((a, b) => S[a].p.y - S[b].p.y).forEach((i) => {
    const a = T.point(i, -T.halfWidth), b = T.point(i, T.halfWidth), c = T.point(i + 1, T.halfWidth), d = T.point(i + 1, -T.halfWidth);
    o += `<path d="M${[a, b, c, d].map((p) => `${(p.x * k + ox).toFixed(1)} ${(p.z * k + oz).toFixed(1)}`).join('L')}Z" fill="${col(S[i])}" stroke="#0003" stroke-width=".4"/>`;
  });
  S.forEach((s, i) => { if (i % 50 === 0) o += `<text x="${s.p.x * k + ox}" y="${s.p.z * k + oz}">${i} (${s.p.y.toFixed(1)})</text>`; });
  S.forEach((s, i) => { o += `<rect x="${(i / N) * 1000 + 5}" y="${945 - s.p.y * 14}" width="1.6" height="3" fill="${col(s)}"/>`; });
  fs.writeFileSync(file, `${o}</svg>`);
}
