import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const D = 0.05; // metres between raw path points
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * Centre line of a track with stunts. `points` mixes [x, z, height] control
 * points with stunt pieces, which start at the control point before them and
 * keep its heading; the road carries on from wherever the piece ends:
 *
 *   { loop: { r, shift } }      vertical loop of radius r that comes out `shift` m to the right
 *   { cork: { r, len } }        one full barrel roll around a level axis
 *   { jump: { len, drop, up, down } }  a gap: take-off and landing slopes in radians
 *
 * Returns points { p, kind: 'road' | 'guide' | 'gap', piece, t?, b?, n? }, about D apart.
 */
export function stuntPath(points) {
  const start = points.findIndex((e) => !Array.isArray(e));
  // Begin right after the first piece so every road section is one run of control points
  const order = [...points.slice(start), ...points.slice(0, start)];
  const runs = [];
  for (const e of order) {
    if (Array.isArray(e)) runs.at(-1).road.push(new THREE.Vector3(e[0], e[2] ?? 0, e[1]));
    else runs.push({ piece: e, road: [] });
  }
  // Where each piece starts and ends
  const exits = runs.map((run, i) => {
    const before = runs.at(i - 1).road;
    const at = before.at(-1), dir = at.clone().sub(before.at(-2)).setY(0).normalize();
    return build(run.piece, at, dir);
  });
  const out = [];
  let firstRoad = 0;
  runs.forEach((run, i) => {
    out.push(...exits[i].path);
    const next = exits[(i + 1) % runs.length];
    const ctrl = [exits[i].end, ...run.road];
    // Extra points beyond both ends pin the slope and heading where road and piece meet
    const pts = [exits[i].end.clone().addScaledVector(exits[i].outDir, -1.2), ...ctrl, ctrl.at(-1).clone().addScaledVector(next.inDir, 1.2)];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const n = pts.length - 1, dense = [];
    for (let s = 1; s < n - 1; s++) for (let k = 0; k < 60; k++) dense.push(curve.getPoint((s + k / 60) / n));
    dense.push(ctrl.at(-1).clone());
    if (i === runs.length - 1) firstRoad = { from: out.length, first: points[0] };
    out.push(...respace(dense).map((p) => ({ p, kind: 'road' })));
  });
  // Start the lap at the first control point
  let best = 0, d = Infinity;
  const [x, z, y = 0] = firstRoad.first;
  for (let i = firstRoad.from; i < out.length; i++) {
    const q = out[i].p, e = (q.x - x) ** 2 + (q.z - z) ** 2 + (q.y - y) ** 2;
    if (e < d) { d = e; best = i; }
  }
  return [...out.slice(best), ...out.slice(0, best)];
}

/** One piece: { path, end, inDir, outDir }. */
function build(piece, at, dir) {
  const right = new THREE.Vector3().crossVectors(dir, UP);
  const path = [];
  const level = { inDir: dir, outDir: dir };
  if (piece.loop) {
    // Clothoid ends: the curvature eases in and out like on a real toy loop
    const { r, shift } = piece.loop;
    const k1 = 1 / r, ease = THREE.MathUtils.degToRad(55);
    const Le = (2 * ease) * r, Lc = (Math.PI * 2 - 2 * ease) * r, L = 2 * Le + Lc;
    const n = Math.round(L / D), ds = L / n;
    let th = 0, f = 0, y = 0;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * ds;
      const p = at.clone().addScaledVector(dir, f).addScaledVector(right, shift * smooth(i / n));
      p.y += y;
      const n3 = UP.clone().multiplyScalar(Math.cos(th)).addScaledVector(dir, -Math.sin(th));
      path.push({ p, n: n3, kind: 'guide', piece });
      th += (s < Le ? (k1 * s) / Le : s < Le + Lc ? k1 : (k1 * (L - s)) / Le) * ds;
      f += Math.cos(th) * ds;
      y += Math.sin(th) * ds;
    }
    const end = at.clone().addScaledVector(dir, f).addScaledVector(right, shift);
    return { path: frames(path, end), end, ...level };
  }
  if (piece.cork) {
    const { r, len } = piece.cork;
    const n = Math.round(Math.hypot(len, Math.PI * 2 * r) / D);
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 2 * smooth(i / n);
      const n3 = UP.clone().multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a));
      const p = at.clone().addScaledVector(dir, (len * i) / n).addScaledVector(UP, r).addScaledVector(n3, -r);
      path.push({ p, n: n3, kind: 'guide', piece });
    }
    const end = at.clone().addScaledVector(dir, len);
    return { path: frames(path, end), end, ...level };
  }
  const { len, drop, up, down } = piece.jump;
  const slope = (a) => dir.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a));
  const end = at.clone().addScaledVector(dir, len).addScaledVector(UP, -drop);
  // Cubic with the take-off and landing slopes
  const m0 = Math.tan(up) * len, m1 = -Math.tan(down) * len, n = Math.round(len / D);
  for (let i = 0; i < n; i++) {
    const u = i / n, u2 = u * u, u3 = u2 * u;
    const p = at.clone().addScaledVector(dir, len * u);
    p.y += (u3 - 2 * u2 + u) * m0 + (u3 * 2 - u2 * 3) * drop + (u3 - u2) * m1;
    path.push({ p, kind: 'gap', piece });
  }
  return { path, end, inDir: slope(up), outDir: slope(-down) };
}

/** Tangent and lateral of a guided piece from its points and surface normals. */
function frames(path, end) {
  path.forEach((q, i) => {
    const a = path[Math.max(0, i - 1)].p, b = path[i + 1]?.p ?? end;
    q.t = b.clone().sub(a).normalize();
    q.b = new THREE.Vector3().crossVectors(q.t, q.n).normalize();
    q.n = new THREE.Vector3().crossVectors(q.b, q.t).normalize();
  });
  return path;
}

/** Even spacing of about D along a polyline (the last point is left out: the next piece starts there). */
function respace(pts) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const L = at.at(-1), n = Math.round(L / D), out = [];
  for (let i = 0, j = 0; i < n; i++) {
    const s = (i * L) / n;
    while (at[j + 1] < s) j++;
    out.push(pts[j].clone().lerp(pts[j + 1], (s - at[j]) / (at[j + 1] - at[j] || 1)));
  }
  return out;
}
