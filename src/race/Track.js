import * as THREE from 'three';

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
 */
export class Track {
  constructor(def) {
    this.def = def;
    this.halfWidth = def.width / 2;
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
  wallStrip(side, height) {
    const a = side * this.halfWidth, c = side * (this.halfWidth + WALL_THICK);
    return this.strip((s) => {
      const q = (lat, h) => s.p.clone().addScaledVector(s.b, lat).addScaledVector(s.n, h);
      const pts = [q(a, -0.02), q(a, height), q(c, height), q(c, -0.02)];
      return side > 0 ? pts : pts.reverse();
    });
  }

  /** Create the static colliders in a Rapier world. Returns { road, walls }. */
  addColliders(RAPIER, world) {
    const flags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES | RAPIER.TriMeshFlags.MERGE_DUPLICATE_VERTICES;
    const trimesh = (g, friction, restitution) => world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(g.attributes.position.array), new Uint32Array(g.index.array), flags).setFriction(friction).setRestitution(restitution));
    const road = trimesh(this.ribbon(-this.halfWidth - WALL_THICK, this.halfWidth + WALL_THICK), 0.95, 0);
    const walls = [-1, 1].map((side) => trimesh(this.wallStrip(side, WALL_HEIGHT), 0.05, 0.1));
    return { road, walls };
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
  for (let it = 0; it < 2500; it++) {
    for (let j = 0; j < M; j++) {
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
  const k = smooth(pts.map((p, i) => Math.abs(signedCurvature(pts[(i - 4 + N) % N], p, pts[(i + 4) % N]))), 3);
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
