import * as THREE from 'three';
import { stuntPath } from './stuntPath.js';
import { NO_CAR_GROUPS } from '../physics/VehiclePhysics.js';

const UP = new THREE.Vector3(0, 1, 0);
export const SAMPLE = 0.2; // metres between centre-line samples
export const WALL_VISUAL = 0.13;
const WALL_HEIGHT = 0.42; // collider is taller than the visible barrier so cars stay on the track
const WALL_THICK = 0.06;

/**
 * Closed race track built from a few control points. Geometry and maths only
 * (no materials, no DOM) so races can be simulated headlessly.
 *
 * def: { points: [[x, z, height?], …], width, bank, pads: [{ at, lat }] }
 *
 * Every sample is { p, t, b, n, k }: centre point, tangent, lateral (to the
 * driver's right), surface normal and signed curvature (+ = right-hander).
 *
 * Points may also hold loops, corkscrews and jumps (see stuntPath.js). Cars are
 * guided through `guides`; `gaps` have no road at all. Samples of a guide also
 * carry `flat`, the straight continuation of the road before it, so steering
 * towards it makes sense.
 */
export class Track {
  constructor(def) {
    this.def = def;
    this.halfWidth = def.width / 2;
    this.guides = [];
    this.gaps = [];
    if (def.points.some((p) => !Array.isArray(p))) {
      this.buildStunts(def);
      return;
    }
    const curve = new THREE.CatmullRomCurve3(def.points.map(([x, z, y = 0]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    curve.arcLengthDivisions = 2000;
    this.length = curve.getLength();
    this.count = Math.round(this.length / SAMPLE);
    this.step = this.length / this.count;
    const N = this.count;
    const pts = [];
    for (let i = 0; i < N; i++) pts.push(curve.getPointAt(i / N));

    // Signed curvature of the ground-plane projection, smoothed
    const raw = pts.map((p, i) => signedCurvature(pts[(i - 3 + N) % N], p, pts[(i + 3) % N]));
    const k = smooth(raw, 6);
    const bankAngle = smooth(k.map((c) => THREE.MathUtils.clamp(c * (def.bank ?? 0.5), -0.3, 0.3)), 10);

    this.samples = pts.map((p, i) => {
      const t = pts[(i + 1) % N].clone().sub(pts[(i - 1 + N) % N]).normalize();
      const flat = new THREE.Vector3().crossVectors(t, UP).normalize();
      // Right-hander: the right edge drops
      const b = flat.clone().applyAxisAngle(t, bankAngle[i]);
      const n = new THREE.Vector3().crossVectors(b, t).normalize();
      // Lift the centre so the low edge of a banked corner never digs into the floor
      const c = p.clone();
      c.y += 0.03 + Math.abs(b.y) * (this.halfWidth + 0.12);
      return { p: c, t, b, n, k: k[i] };
    });
    this.line = racingLine(this);
    this.pads = (def.pads ?? []).map((pad) => ({ i: Math.round(pad.at * N) % N, lat: pad.lat ?? 0, len: Math.round(1.1 / this.step), half: 0.32 }));
  }

  /** Same as above for a track with stunt pieces. */
  buildStunts(def) {
    const raw = stuntPath(def.points);
    const s = [0];
    raw.forEach((q, i) => s.push(s[i] + q.p.distanceTo(raw[(i + 1) % raw.length].p)));
    this.length = s.at(-1);
    this.count = Math.round(this.length / SAMPLE);
    this.step = this.length / this.count;
    const N = this.count, w = (i) => ((i % N) + N) % N;
    const pts = [];
    for (let i = 0, j = 0; i < N; i++) {
      const at = i * this.step;
      while (s[j + 1] < at) j++;
      const a = raw[j], b = raw[(j + 1) % raw.length], f = (at - s[j]) / (s[j + 1] - s[j]);
      const q = { ...a, p: a.p.clone().lerp(b.p, f) };
      if (a.n) for (const v of ['t', 'n', 'b']) q[v] = (b[v] ? a[v].clone().lerp(b[v], f) : a[v].clone()).normalize();
      pts.push(q);
    }
    const road = (i) => pts[w(i)].kind === 'road';
    const k = smooth(pts.map((q, i) => (road(i - 3) && road(i) && road(i + 3) ? signedCurvature(pts[w(i - 3)].p, q.p, pts[w(i + 3)].p) : 0)), 6);
    const max = def.maxBank ?? 0.3;
    const roll = smooth(smooth(k.map((c) => THREE.MathUtils.clamp(c * (def.bank ?? 0.5), -max, max)), 14), 14);
    this.samples = pts.map((q, i) => {
      const p = q.p;
      p.y += 0.03;
      if (q.kind === 'guide') return { p, t: q.t, b: q.b, n: q.n, k: 0, kind: q.kind, piece: q.piece };
      const t = pts[w(i + 1)].p.clone().sub(pts[w(i - 1)].p).normalize();
      if (!road(i - 1) || !road(i + 1)) t.copy(road(i + 1) ? pts[w(i + 1)].p : p).sub(road(i + 1) ? p : pts[w(i - 1)].p).normalize();
      const b = new THREE.Vector3().crossVectors(t, UP).normalize().applyAxisAngle(t, roll[i]);
      return { p, t, b, n: new THREE.Vector3().crossVectors(b, t).normalize(), k: k[i], kind: q.kind, piece: q.piece };
    });
    for (let i = 0; i < N; i++) {
      const c = this.samples[i];
      if (c.kind === 'road' || this.samples[w(i - 1)].kind === c.kind) continue;
      let e = i;
      while (this.samples[w(e)].kind === c.kind) e++;
      (c.kind === 'guide' ? this.guides : this.gaps).push({ a: i, b: e, piece: c.piece });
    }
    for (const g of this.guides) {
      const from = this.at(g.a - 1);
      for (let i = g.a; i < g.b; i++) this.samples[i].flat = { p: from.p.clone().addScaledVector(from.t, (i - g.a + 1) * this.step), t: from.t, b: from.b };
    }
    this.line = racingLine(this);
    // A `wide` pad is a booster gate: it spans the road and throws harder (`cap` × top speed, at least `min` m/s)
    this.pads = def.pads.map((pad) => {
      const near = pad.before != null ? [...this.guides, ...this.gaps].sort((p, q) => p.a - q.a)[pad.before].a - Math.round((pad.gap ?? 2) / this.step) : Math.round(pad.at * N);
      return { i: w(near), lat: pad.lat ?? 0, len: Math.round((pad.wide ? 1.4 : 1.1) / this.step), half: pad.wide ? this.halfWidth - 0.16 : 0.32, wide: !!pad.wide, cap: pad.cap, min: pad.min };
    });
  }

  /** Runs of samples that have a normal road: [[from, to], …]. */
  get roadRuns() {
    const holes = [...this.guides, ...this.gaps].sort((p, q) => p.a - q.a);
    if (!holes.length) return [[0, this.count]];
    return holes.map((h, i) => [h.b, i + 1 < holes.length ? holes[i + 1].a : holes[0].a + this.count]);
  }

  /** The guide or gap holding sample `i`, if any. */
  pieceAt(list, i) {
    const m = ((i % this.count) + this.count) % this.count;
    return list.find((g) => m >= g.a && m < g.b);
  }

  /** Last sample at or before `i` where a car can be put down: level road clear of stunts. */
  safeIndex(i) {
    if (!this.guides.length && !this.gaps.length) return i;
    const clear = Math.round(1.2 / this.step), runUp = Math.round(8.5 / this.step);
    // Never in front of a jump without enough road to get up to speed
    const short = (j) => { const m = ((j % this.count) + this.count) % this.count; return this.gaps.some((g) => m > g.a - runUp && m < g.b); };
    for (let d = 0; d < this.count; d++) {
      const s = this.at(i - d);
      if (s.n.y > 0.93 && Math.abs(s.t.y) < 0.2 && this.at(i - d + 2).kind === 'road' && this.at(i - d - clear).kind === 'road' && s.kind === 'road' && !short(i - d)) return i - d;
    }
    return i;
  }

  at(i) {
    return this.samples[((i % this.count) + this.count) % this.count];
  }

  /** World position at sample `i`, `lat` metres right of the centre line, `h` above the road. */
  point(i, lat = 0, h = 0, out = new THREE.Vector3()) {
    const s = this.at(i);
    return out.copy(s.p).addScaledVector(s.b, lat).addScaledVector(s.n, h);
  }

  yawAt(i) {
    const t = this.at(i).t;
    return Math.atan2(-t.z, t.x);
  }

  /** Closest sample to `pos`, searching only near `from` (so bridges and crossings can't confuse it). */
  nearest(pos, from, back = 12, ahead = 24) {
    let best = from, bestD = Infinity;
    for (let d = -back; d <= ahead; d++) {
      const p = this.at(from + d).p;
      const dist = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 + (p.y - pos.y) ** 2;
      if (dist < bestD) { bestD = dist; best = from + d; }
    }
    const s = this.at(best);
    const lat = (pos.x - s.p.x) * s.b.x + (pos.y - s.p.y) * s.b.y + (pos.z - s.p.z) * s.b.z;
    return { i: best, lat, dist: Math.sqrt(bestD) };
  }

  /** Starting grid: two staggered columns behind the line. Slot 0 is pole. */
  gridSlot(slot) {
    const back = 4 + slot * Math.round(0.62 / this.step);
    const lat = (slot % 2 ? 1 : -1) * Math.min(0.42, this.halfWidth * 0.45);
    const position = this.point(-back, lat);
    return { position: new THREE.Vector3(position.x, position.y + 0.01, position.z), yaw: this.yawAt(-back), index: -back };
  }

  padAt(i, lat) {
    const N = this.count;
    const m = ((i % N) + N) % N;
    return this.pads.find((p) => ((m - p.i + N) % N) <= p.len && Math.abs(lat - p.lat) < p.half + 0.08);
  }

  /** Ribbon between two lateral offsets, `h` above the surface. UVs: u across, v in metres along. */
  ribbon(l0, l1, h = 0, { from = 0, to = this.count, h1 = h } = {}) {
    return this.strip((s) => [s.p.clone().addScaledVector(s.b, l0).addScaledVector(s.n, h), s.p.clone().addScaledVector(s.b, l1).addScaledVector(s.n, h1)], from, to);
  }

  /** Generic strip: `section(sample, i)` returns the polyline of points for that sample. */
  strip(section, from = 0, to = this.count) {
    const pos = [], uv = [], idx = [];
    let cols = 0;
    for (let i = from; i <= to; i++) {
      const pts = section(this.at(i), ((i % this.count) + this.count) % this.count);
      cols = pts.length;
      pts.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(j / (cols - 1), i * this.step); });
    }
    for (let r = 0; r < to - from; r++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = r * cols + j;
        idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** Barrier cross-section on one side (-1 left, +1 right). */
  wallStrip(side, height, from = 0, to = this.count) {
    const a = side * this.halfWidth, c = side * (this.halfWidth + WALL_THICK);
    return this.strip((s) => {
      const q = (lat, h) => s.p.clone().addScaledVector(s.b, lat).addScaledVector(s.n, h);
      const pts = [q(a, -0.02), q(a, height), q(c, height), q(c, -0.02)];
      return side > 0 ? pts : pts.reverse();
    }, from, to);
  }

  /** Create the static colliders in a Rapier world. Returns { roads, walls }. */
  addColliders(RAPIER, world) {
    const flags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.MERGE_DUPLICATE_VERTICES;
    const trimesh = (g, friction, restitution) => world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(g.attributes.position.array), new Uint32Array(g.index.array), flags).setFriction(friction).setRestitution(restitution));
    const deck = (from, to) => trimesh(this.ribbon(-this.halfWidth - WALL_THICK, this.halfWidth + WALL_THICK, 0, { from, to }), 0.95, 0);
    const roads = this.roadRuns.map(([a, b]) => deck(a, b));
    const walls = this.roadRuns.flatMap(([a, b]) => [-1, 1].map((side) => trimesh(this.wallStrip(side, WALL_HEIGHT, a, b), 0.05, 0.1)));
    // Guided pieces only carry the wheels: the chassis would dig into the curve
    for (const g of this.guides) {
      const c = deck(g.a, g.b);
      c.setCollisionGroups(NO_CAR_GROUPS);
      roads.push(c);
    }
    return { roads, walls };
  }

  /** True where another part of the track runs underneath sample `i` (a bridge). */
  isBridge(i) {
    if (!this.bridge) {
      const N = this.count, reach = this.halfWidth * 2 + 0.7, far = Math.round((reach * 2) / this.step);
      this.bridge = this.samples.map((s, a) => this.samples.some((o, b) => {
        const gap = Math.min(Math.abs(a - b), N - Math.abs(a - b));
        return gap > far && s.p.y - o.p.y > 0.4 && Math.hypot(s.p.x - o.p.x, s.p.z - o.p.z) < reach;
      }));
    }
    return this.bridge[((i % this.count) + this.count) % this.count];
  }
}

/** Minimum-curvature line inside the track: { lat[], k[] } per sample (k ≥ 0). */
function racingLine(track) {
  const N = track.count;
  const margin = Math.max(0.1, track.halfWidth - 0.24);
  const stride = 4;
  const M = Math.floor(N / stride);
  const idx = Array.from({ length: M }, (_, j) => Math.round((j * N) / M));
  const S = idx.map((i) => track.samples[i]);
  const o = new Float64Array(M);
  const x = (j) => S[j].p.x + S[j].b.x * o[j];
  const z = (j) => S[j].p.z + S[j].b.z * o[j];
  const w = (a) => ((a % M) + M) % M;
  // Cars come to the middle for the stunts
  const near = Math.ceil(3 / track.step);
  const fixed = idx.map((i) => track.guides.length + track.gaps.length > 0 && [-near, 0, near].some((d) => track.at(i + d).kind !== 'road'));
  for (let it = 0; it < 2500; it++) {
    for (let j = 0; j < M; j++) {
      if (fixed[j]) continue;
      // Gauss-Seidel on the squared second difference
      const tx = (4 * (x(w(j - 1)) + x(w(j + 1))) - x(w(j - 2)) - x(w(j + 2))) / 6;
      const tz = (4 * (z(w(j - 1)) + z(w(j + 1))) - z(w(j - 2)) - z(w(j + 2))) / 6;
      const goal = (tx - S[j].p.x) * S[j].b.x + (tz - S[j].p.z) * S[j].b.z;
      o[j] = THREE.MathUtils.clamp(o[j] + (goal - o[j]) * 1.2, -margin, margin);
    }
  }
  const lat = new Array(N);
  for (let i = 0; i < N; i++) {
    const f = (i * M) / N, a = Math.floor(f), u = f - a;
    lat[i] = o[w(a)] * (1 - u) + o[w(a + 1)] * u;
  }
  const sl = smooth(lat, 4);
  const pts = sl.map((l, i) => track.point(i, l));
  const road = (i) => (track.at(i).kind ?? 'road') === 'road';
  const k = smooth(pts.map((p, i) => (road(i - 4) && road(i) && road(i + 4) ? Math.abs(signedCurvature(pts[(i - 4 + N) % N], p, pts[(i + 4) % N])) : 0)), 3);
  return { lat: sl, k };
}

function signedCurvature(a, b, c) {
  const ax = b.x - a.x, az = b.z - a.z, bx = c.x - b.x, bz = c.z - b.z, cx = c.x - a.x, cz = c.z - a.z;
  const den = Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(cx, cz);
  return den < 1e-9 ? 0 : (2 * (ax * bz - az * bx)) / den;
}

/** Circular moving average (window 2r + 1). */
function smooth(a, r) {
  const N = a.length;
  return a.map((_, i) => {
    let s = 0;
    for (let d = -r; d <= r; d++) s += a[(i + d + N) % N];
    return s / (2 * r + 1);
  });
}
