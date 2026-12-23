import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import * as PT from './parkTextures.js';
import { stripeTexture } from '../textures.js';
import { sweepGeometry, wedgePoints, transformPoints } from '../geometry.js';
import { TallGrass } from './TallGrass.js';
import { FishSchool } from './Fish.js';

/**
 * Outdoor park at real scale (metres). x ∈ [-18, 18], z ∈ [-14, 14].
 *
 *  NW  empty swimming pool (skate-bowl fillets, deep + shallow end, entry ramp)
 *  SW  playground on a sand pit: tower, ramp up, straight + wavy slides, swings
 *  C   tiled plaza: cone slalom, kickers
 *  E   long fish pond (drive-in / drive-out ramps) + small fish pond
 *  SE  tall-grass meadow
 */
export const PARK = { minX: -18, maxX: 18, minZ: -14, maxZ: 14 };

const UP = new THREE.Vector3(0, 1, 0);

export class Park {
  constructor(scene, physics, fishModels) {
    this.scene = scene;
    this.fishModels = fishModels;
    this.physics = physics;
    this.group = new THREE.Group();
    this.group.name = 'park';
    scene.add(this.group);
    this.mapShapes = [];
    this.water = []; // pond volumes
    this.animated = [];

    this.mats = {
      lawn: new THREE.MeshStandardMaterial({ map: PT.lawnTexture(), roughness: 0.95 }),
      meadow: new THREE.MeshStandardMaterial({ map: PT.meadowTexture(), roughness: 1 }),
      sand: new THREE.MeshStandardMaterial({ map: PT.sandTexture(), roughness: 1 }),
      tiles: new THREE.MeshStandardMaterial({ map: PT.plazaTileTexture(), roughness: 0.75 }),
      pool: new THREE.MeshStandardMaterial({ map: PT.poolTileTexture(), roughness: 0.35, side: THREE.DoubleSide }),
      stone: new THREE.MeshStandardMaterial({ map: PT.stoneTexture(), roughness: 0.85, side: THREE.DoubleSide }),
      coping: new THREE.MeshStandardMaterial({ color: '#efe9de', roughness: 0.6 }),
      pebbles: new THREE.MeshStandardMaterial({ map: PT.pebbleTexture(), roughness: 0.9, side: THREE.DoubleSide }),
      wood: new THREE.MeshStandardMaterial({ color: '#9a6a3e', roughness: 0.7 }),
      darkWood: new THREE.MeshStandardMaterial({ color: '#5b3a23', roughness: 0.7 }),
      red: new THREE.MeshStandardMaterial({ color: '#e53935', roughness: 0.45 }),
      yellow: new THREE.MeshStandardMaterial({ color: '#fbc02d', roughness: 0.45 }),
      blue: new THREE.MeshStandardMaterial({ color: '#1e88e5', roughness: 0.4 }),
      slide: new THREE.MeshStandardMaterial({ color: '#ff7043', roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide }),
      slide2: new THREE.MeshStandardMaterial({ color: '#26c6da', roughness: 0.25, metalness: 0.1, side: THREE.DoubleSide }),
      metal: new THREE.MeshStandardMaterial({ color: '#b0bec5', roughness: 0.3, metalness: 0.8 }),
      bark: new THREE.MeshStandardMaterial({ map: PT.barkTexture(), roughness: 0.95 }),
      leaves: [
        new THREE.MeshStandardMaterial({ color: '#3f7f2a', roughness: 0.9, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: '#4f9a34', roughness: 0.9, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: '#2f6b25', roughness: 0.9, flatShading: true }),
      ],
      ramp: new THREE.MeshStandardMaterial({ map: stripeTexture('#facc15', '#1f2937', 'ramp'), roughness: 0.5 }),
      rampPlain: new THREE.MeshStandardMaterial({ color: '#90a4ae', roughness: 0.6 }),
    };

    this.holes = [
      { name: 'pool', x0: -14.5, x1: -7.5, z0: -12, z1: -8 },
      { name: 'pondA', x0: 6, x1: 15, z0: -3, z1: -0.5 },
      { name: 'pondB', x0: 8, x1: 12, z0: 5.5, z1: 7.5 },
    ];

    this.buildSky();
    this.buildGround();
    this.buildSurfaces();
    this.buildPool();
    this.buildPonds();
    this.buildPlayground();
    this.buildPlazaRamps();
    this.buildFurniture();
    this.buildTrees();
    this.buildFence();

    this.spawn = { position: new THREE.Vector3(5, 0.005, 5.8), yaw: Math.PI / 2 };
    this.starSpots = STAR_SPOTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  }

  // ─────────────────────────── helpers ───────────────────────────

  mesh(geo, mat, { cast = true, receive = true } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    this.group.add(m);
    return m;
  }

  box(cx, cy, cz, sx, sy, sz, mat, opts = {}) {
    const m = this.mesh(new THREE.BoxGeometry(sx, sy, sz), mat, opts);
    m.position.set(cx, cy, cz);
    if (opts.rotation) m.rotation.copy(opts.rotation);
    if (opts.collide !== false) {
      this.physics.staticBox(cx, cy, cz, sx, sy, sz, { rotation: opts.rotation, friction: opts.friction, restitution: opts.restitution, tag: opts.tag });
    }
    return m;
  }

  cylinder(x, y, z, r, h, mat, collide = true, seg = 12) {
    const m = this.mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y, z);
    if (collide) this.physics.staticCylinder(x, y, z, r, h);
    return m;
  }

  /** Flat plank whose top surface runs from `from` to `to`. */
  plank(from, to, width, thickness, mat, tag) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = dir.length();
    const x = dir.clone().normalize();
    const z = new THREE.Vector3().crossVectors(x, UP).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const center = from.clone().add(to).multiplyScalar(0.5).addScaledVector(y, -thickness / 2);
    const m = this.mesh(new THREE.BoxGeometry(length + 0.02, thickness, width), mat);
    m.position.copy(center);
    m.quaternion.copy(q);
    this.physics.staticBox(center.x, center.y, center.z, length + 0.02, thickness, width, { rotation: q, friction: 1.0, tag });
    return { mesh: m, q, center, length, side: z, normal: y };
  }

  wedge(cx, cz, length, width, height, yaw, mat, baseY = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const pos = new THREE.Vector3(cx, baseY, cz);
    const pts = transformPoints(wedgePoints(length, width, height), pos, q);
    const vecs = [];
    for (let i = 0; i < pts.length; i += 3) vecs.push(new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]));
    const geo = new ConvexGeometry(vecs);
    const p = geo.attributes.position;
    const uv = [];
    for (let i = 0; i < p.count; i++) uv.push(p.getX(i) * 2 + p.getZ(i) * 2, p.getY(i) * 4 + p.getZ(i));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh(geo, mat);
    this.physics.staticConvex(pts, { friction: 1.0, tag: { name: 'ramp', surface: 'tiles' } });
  }

  /** Split `rect` into axis-aligned cells that avoid `holes`. */
  cells(rect, holes) {
    const xs = new Set([rect.x0, rect.x1]);
    const zs = new Set([rect.z0, rect.z1]);
    for (const h of holes) {
      for (const x of [h.x0, h.x1]) if (x > rect.x0 && x < rect.x1) xs.add(x);
      for (const z of [h.z0, h.z1]) if (z > rect.z0 && z < rect.z1) zs.add(z);
    }
    const X = [...xs].sort((a, b) => a - b);
    const Z = [...zs].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < X.length - 1; i++) {
      for (let j = 0; j < Z.length - 1; j++) {
        const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2;
        if (holes.some((h) => cx > h.x0 && cx < h.x1 && cz > h.z0 && cz < h.z1)) continue;
        out.push({ x0: X[i], x1: X[i + 1], z0: Z[j], z1: Z[j + 1] });
      }
    }
    return out;
  }

  /** Flat textured surface patch (with world-space UVs) + optional thin collider. */
  surface(cells, y, mat, uvScale, surfaceName, colliderTop = null) {
    const geos = cells.map((c) => {
      const g = new THREE.PlaneGeometry(c.x1 - c.x0, c.z1 - c.z0);
      g.rotateX(-Math.PI / 2);
      g.translate((c.x0 + c.x1) / 2, y, (c.z0 + c.z1) / 2);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / uvScale, -p.getZ(i) / uvScale);
      return g;
    });
    const merged = mergeGeometries(geos);
    this.mesh(merged, mat, { cast: false });
    if (colliderTop !== null) {
      for (const c of cells) {
        const th = 0.2;
        this.physics.staticBox((c.x0 + c.x1) / 2, colliderTop - th / 2, (c.z0 + c.z1) / 2, c.x1 - c.x0, th, c.z1 - c.z0,
          { friction: 0.95, tag: { name: 'ground', surface: surfaceName } });
      }
    }
  }

  // ─────────────────────────── sky & ground ───────────────────────────

  buildSky() {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), PT.skyGradientMaterial());
    dome.renderOrder = -1;
    this.group.add(dome);
    this.skyDome = dome;
    // Distant hills
    const hillMat = new THREE.MeshStandardMaterial({ color: '#6b9b4a', roughness: 1, flatShading: true });
    const hills = [[-60, -90, 40, 14], [10, -110, 55, 20], [80, -70, 45, 16], [-110, 20, 50, 15], [110, 30, 60, 18], [20, 115, 60, 15], [-70, 100, 45, 13]];
    for (const [x, z, r, h] of hills) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), hillMat);
      m.scale.set(r, h, r);
      m.position.set(x, -2, z);
      this.group.add(m);
    }
  }

  buildGround() {
    const B = PARK;
    const lawnCells = this.cells({ x0: B.minX, x1: B.maxX, z0: B.minZ, z1: B.maxZ }, this.holes);
    this.surface(lawnCells, 0, this.mats.lawn, 4, 'grass', 0);
    // Outer lawn beyond the fence (visual) + a thick slab under it so nothing falls forever
    const far = 120;
    const outer = [
      { x0: -far, x1: far, z0: -far, z1: B.minZ }, { x0: -far, x1: far, z0: B.maxZ, z1: far },
      { x0: -far, x1: B.minX, z0: B.minZ, z1: B.maxZ }, { x0: B.maxX, x1: far, z0: B.minZ, z1: B.maxZ },
    ];
    this.surface(outer, -0.01, this.mats.lawn, 4, 'grass', null);
    this.physics.staticBox(0, -3, 0, 300, 2, 300);
  }

  buildSurfaces() {
    const holes = this.holes;
    // Tiled central plaza
    const plaza = { x0: -6, x1: 6, z0: -4, z1: 8 };
    this.surface([plaza], 0.006, this.mats.tiles, 1.6, 'tiles', 0.005);
    this.mapShapes.push(rect(plaza, '#cfc6b8'));
    // Paths from plaza to areas
    this.surface([{ x0: -7.5, x1: -6, z0: -1.2, z1: 0.6 }, { x0: 6, x1: 9, z0: 1.2, z1: 3 }], 0.006, this.mats.tiles, 1.6, 'tiles', 0.005);
    // Pool deck (tiles around the pool)
    const deck = { x0: -16.5, x1: -5.8, z0: -13.6, z1: -6.4 };
    this.surface(this.cells(deck, holes), 0.006, this.mats.tiles, 1.2, 'tiles', 0.005);
    this.mapShapes.push(rect(deck, '#d8d2c6'));
    // Stone edging around the ponds
    for (const h of holes.filter((x) => x.name.startsWith('pond'))) {
      const r = { x0: h.x0 - 0.45, x1: h.x1 + 0.45, z0: h.z0 - 0.45, z1: h.z1 + 0.45 };
      this.surface(this.cells(r, [h]), 0.007, this.mats.stone, 0.8, 'tiles', 0.005);
    }
    // Playground sand pit
    this.sandRect = { x0: -15.5, x1: -8, z0: 4.5, z1: 12.8 };
    this.surface([this.sandRect], 0.007, this.mats.sand, 2.5, 'sand', 0.005);
    this.mapShapes.push(rect(this.sandRect, '#e3c68b'));
    // Wooden border around the sand (flush, decorative)
    const sr = this.sandRect;
    for (const [x0, x1, z0, z1] of [[sr.x0 - 0.12, sr.x1 + 0.12, sr.z0 - 0.12, sr.z0], [sr.x0 - 0.12, sr.x1 + 0.12, sr.z1, sr.z1 + 0.12],
      [sr.x0 - 0.12, sr.x0, sr.z0, sr.z1], [sr.x1, sr.x1 + 0.12, sr.z0, sr.z1]]) {
      const m = this.mesh(new THREE.BoxGeometry(x1 - x0, 0.02, z1 - z0), this.mats.wood, { cast: false });
      m.position.set((x0 + x1) / 2, 0.003, (z0 + z1) / 2);
    }
    // Tall-grass meadow
    this.meadowRect = { x0: 3, x1: 16.5, z0: 9, z1: 13.4 };
    this.surface([this.meadowRect], 0.004, this.mats.meadow, 2, 'tallgrass', 0.003);
    this.tallGrass = new TallGrass(this.group, this.meadowRect, 300);
    this.mapShapes.push(rect(this.meadowRect, '#2f6b25'));
  }

  // ─────────────────────────── empty swimming pool ───────────────────────────

  buildPool() {
    const P = this.holes[0];
    const cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2;
    const hx = (P.x1 - P.x0) / 2, hz = (P.z1 - P.z0) / 2;
    const rc = 0.7; // corner radius in plan
    const fr = 0.55; // floor-to-wall fillet radius
    const depthAt = (x) => 0.75 + 0.8 * smoothstep(-10.2, -12.9, x); // shallow east, deep west
    const rings = [];
    // wall: top + bottom of the vertical part
    rings.push({ e: 0, y: () => 0 });
    rings.push({ e: 0, y: (x) => -depthAt(x) + fr });
    // fillet (quarter circle from wall to floor)
    for (let k = 1; k <= 7; k++) {
      const phi = (k / 7) * (Math.PI / 2);
      rings.push({ e: fr - fr * Math.cos(phi), y: (x) => -depthAt(x) + fr - fr * Math.sin(phi) });
    }
    // floor rings
    for (let e = fr + 0.3; e < hz - 0.12; e += 0.3) rings.push({ e, y: (x) => -depthAt(x) });
    const segs = { corner: 10, long: 36, short: 18 };
    const ringPts = rings.map((r) => roundedRectRing(cx, cz, hx, hz, rc, r.e, segs).map((p) => ({ ...p, y: r.y(p.x) })));
    const N = ringPts[0].length;
    const pos = [], uv = [], idx = [];
    const vAcc = new Array(N).fill(0);
    ringPts.forEach((ring, ri) => {
      let sAcc = 0;
      ring.forEach((p, i) => {
        if (i > 0) sAcc += Math.hypot(p.x - ring[i - 1].x, p.z - ring[i - 1].z);
        if (ri > 0) {
          const q = ringPts[ri - 1][i];
          vAcc[i] += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        }
        pos.push(p.x, p.y, p.z);
        uv.push(sAcc / 0.5, vAcc[i] / 0.5);
      });
    });
    for (let r = 0; r < ringPts.length - 1; r++) {
      for (let i = 0; i < N; i++) {
        const a = r * N + i, b = r * N + ((i + 1) % N), c = a + N, d = b + N;
        idx.push(a, c, b, b, c, d);
      }
    }
    // cap the innermost ring with a fan to the centre
    const centre = pos.length / 3;
    pos.push(cx, -depthAt(cx), cz);
    uv.push(0, vAcc[0] / 0.5 + 1);
    const last = (ringPts.length - 1) * N;
    for (let i = 0; i < N; i++) idx.push(centre, last + ((i + 1) % N), last + i);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.mesh(geo, this.mats.pool, { cast: false });
    this.poolCollider = this.physics.staticTrimesh(geo, { friction: 1.0, tag: { name: 'pool', surface: 'pool' } });

    // Fill the four gaps between the rectangular ground hole and the rounded rim
    const rim = roundedRectRing(cx, cz, hx, hz, rc, 0, segs);
    const per = segs.corner + segs.long; // points per corner+edge block (edges alternate long/short)
    const cornerStarts = [0, segs.corner + segs.long, 2 * segs.corner + segs.long + segs.short, 3 * segs.corner + 2 * segs.long + segs.short];
    const rectCorners = [[P.x1, P.z1], [P.x0, P.z1], [P.x0, P.z0], [P.x1, P.z0]];
    const fp = [], fi = [];
    cornerStarts.forEach((st, k) => {
      const base = fp.length / 3;
      fp.push(rectCorners[k][0], 0.006, rectCorners[k][1]);
      for (let i = 0; i <= segs.corner; i++) {
        const p = rim[(st + i) % rim.length];
        fp.push(p.x, 0.006, p.z);
      }
      for (let i = 0; i < segs.corner; i++) fi.push(base, base + 1 + i, base + 2 + i);
    });
    void per;
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    const fuv = [];
    for (let i = 0; i < fp.length; i += 3) fuv.push(fp[i] / 1.2, -fp[i + 2] / 1.2);
    fill.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fill.setIndex(fi);
    fill.computeVertexNormals();
    this.mesh(fill, new THREE.MeshStandardMaterial({ map: this.mats.tiles.map, roughness: 0.75, side: THREE.DoubleSide }), { cast: false });
    const fillCol = fill.clone();
    fillCol.translate(0, -0.001, 0);
    this.physics.staticTrimesh(fillCol, { friction: 0.95, tag: { name: 'ground', surface: 'tiles' } });

    // White coping around the rim
    const inner = roundedRectRing(cx, cz, hx, hz, rc, 0, segs);
    const outer = roundedRectRing(cx, cz, hx, hz, rc, -0.28, segs);
    const cp = [], ci = [];
    inner.forEach((p, i) => { cp.push(p.x, 0.016, p.z, outer[i].x, 0.016, outer[i].z); });
    for (let i = 0; i < N; i++) {
      const a = i * 2, b = ((i + 1) % N) * 2;
      ci.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    cg.setIndex(ci);
    cg.computeVertexNormals();
    this.mesh(cg, new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.6, side: THREE.DoubleSide }), { cast: false });

    // Depth markings + lane line on the floor
    const lane = this.mesh(new THREE.PlaneGeometry(hx * 2 - 1.6, 0.18), new THREE.MeshStandardMaterial({ color: '#1f4e79', roughness: 0.5 }), { cast: false });
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(cx + 0.2, -depthAt(cx) + 0.004, cz);
    // the lane follows the slope roughly: tilt a little
    lane.visible = false;

    // Entry/exit ramp at the shallow end. Its top meets the deck exactly at the
    // rim and runs down inside the pool, so cars can drive in *and* out.
    const rampTop = new THREE.Vector3(P.x1 + 0.02, 0.006, -9.3);
    const rampBottom = new THREE.Vector3(-10.4, -depthAt(-10.4) + 0.004, -9.3);
    const ramp = this.plank(rampTop, rampBottom, 1.1, 0.05, this.mats.rampPlain, { name: 'ramp', surface: 'tiles' });
    for (const side of [-1, 1]) {
      const c = ramp.center.clone().addScaledVector(ramp.side, side * 0.57).addScaledVector(ramp.normal, 0.05);
      const curb = this.mesh(new THREE.BoxGeometry(ramp.length, 0.08, 0.04), this.mats.yellow);
      curb.position.copy(c);
      curb.quaternion.copy(ramp.q);
      this.physics.staticBox(c.x, c.y, c.z, ramp.length, 0.08, 0.04, { rotation: ramp.q });
    }
    // Legs down to the pool floor
    for (const t of [0.3, 0.65]) {
      const p = rampTop.clone().lerp(rampBottom, t);
      const floorY = -depthAt(p.x);
      const h = p.y - floorY;
      for (const side of [-1, 1]) {
        const leg = this.mesh(new THREE.CylinderGeometry(0.03, 0.03, h, 8), this.mats.metal);
        leg.position.set(p.x, floorY + h / 2, p.z + side * 0.45);
      }
    }
    // Ladder at the deep end (visual)
    for (const dz of [-0.25, 0.25]) {
      const rail = this.mesh(new THREE.TorusGeometry(0.28, 0.025, 8, 16, Math.PI), this.mats.metal);
      rail.position.set(-14.35, 0.0, -10 + dz);
      rail.rotation.y = Math.PI / 2;
    }
    this.pool = { ...P, depthAt, cx, cz };
    this.mapShapes.push(rect(P, '#7fd3ef'));
  }

  // ─────────────────────────── ponds ───────────────────────────

  buildPonds() {
    const ponds = [
      { hole: this.holes[1], depth: 0.6, rampIn: 2.0, rampOut: 2.0, fish: [
        { kind: 'fish', count: 7, minLen: 0.2, maxLen: 0.33 }, { kind: 'koi', count: 7, minLen: 0.3, maxLen: 0.46 }] },
      { hole: this.holes[2], depth: 0.5, rampIn: 1.6, rampOut: 0, fish: [
        { kind: 'fish', count: 4, minLen: 0.18, maxLen: 0.27 }, { kind: 'koi', count: 4, minLen: 0.26, maxLen: 0.36 }] },
    ];
    const waterTex = PT.waterTexture();
    const caustics = PT.causticsTexture();
    caustics.wrapS = caustics.wrapT = THREE.RepeatWrapping;
    ponds.forEach((pd, n) => {
      const h = pd.hole;
      const D = pd.depth;
      const floorAt = (x) => {
        if (pd.rampIn && x < h.x0 + pd.rampIn) return -D * Math.max(0, (x - h.x0) / pd.rampIn);
        if (pd.rampOut && x > h.x1 - pd.rampOut) return -D * Math.max(0, (h.x1 - x) / pd.rampOut);
        return -D;
      };
      const xs = [];
      for (let x = h.x0; x <= h.x1 + 1e-6; x += 0.25) xs.push(Math.min(x, h.x1));
      // Floor (two columns across z) + side walls + end wall if no ramp
      const fp = [], fu = [], fi = [];
      xs.forEach((x) => {
        const y = floorAt(x);
        fp.push(x, y, h.z0, x, y, h.z1);
        fu.push(x / 1.5, h.z0 / 1.5, x / 1.5, h.z1 / 1.5);
      });
      for (let i = 0; i < xs.length - 1; i++) {
        const a = i * 2;
        fi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const floor = new THREE.BufferGeometry();
      floor.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
      floor.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
      floor.setIndex(fi);
      floor.computeVertexNormals();
      this.mesh(floor, this.mats.pebbles, { cast: false });
      const floorCol = this.physics.staticTrimesh(floor, { friction: 0.9, tag: { name: 'pondFloor', surface: 'mud' } });

      const wp = [], wu = [], wi = [];
      let base = 0;
      for (const z of [h.z0, h.z1]) {
        xs.forEach((x) => {
          wp.push(x, floorAt(x) - 0.01, z, x, 0.01, z);
          wu.push(x / 1.2, floorAt(x) / 1.2, x / 1.2, 0);
        });
        for (let i = 0; i < xs.length - 1; i++) {
          const a = base + i * 2;
          wi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
        base += xs.length * 2;
      }
      if (!pd.rampOut) {
        wp.push(h.x1, -D - 0.01, h.z0, h.x1, 0.01, h.z0, h.x1, -D - 0.01, h.z1, h.x1, 0.01, h.z1);
        wu.push(h.z0, -D, h.z0, 0, h.z1, -D, h.z1, 0);
        wi.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
      const walls = new THREE.BufferGeometry();
      walls.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
      walls.setAttribute('uv', new THREE.Float32BufferAttribute(wu, 2));
      walls.setIndex(wi);
      walls.computeVertexNormals();
      this.mesh(walls, this.mats.stone, { cast: false });
      this.physics.staticTrimesh(walls, { friction: 0.6, tag: { name: 'pondWall' } });

      // Animated caustics on the floor
      const cMat = new THREE.MeshBasicMaterial({ map: caustics, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false });
      const cGeo = floor.clone();
      cGeo.translate(0, 0.004, 0);
      const cMesh = this.mesh(cGeo, cMat, { cast: false, receive: false });
      cMesh.renderOrder = 1;

      // Water surface (seen from above and below)
      const surfaceY = -0.07;
      const wTex = waterTex.clone();
      wTex.needsUpdate = true;
      wTex.wrapS = wTex.wrapT = THREE.RepeatWrapping;
      wTex.repeat.set((h.x1 - h.x0) / 1.5, (h.z1 - h.z0) / 1.5);
      const water = this.mesh(new THREE.PlaneGeometry(h.x1 - h.x0, h.z1 - h.z0), clearWater(new THREE.MeshStandardMaterial({
        color: '#2f93a8', map: wTex, transparent: true, roughness: 0.06, metalness: 0.2,
        side: THREE.DoubleSide, depthWrite: false,
      })), { cast: false, receive: true });
      water.rotation.x = -Math.PI / 2;
      water.position.set((h.x0 + h.x1) / 2, surfaceY, (h.z0 + h.z1) / 2);
      water.renderOrder = 3;
      // Lily pads
      const padMat = new THREE.MeshStandardMaterial({ color: '#3f8f3a', roughness: 0.7, side: THREE.DoubleSide });
      for (let i = 0; i < (n === 0 ? 7 : 4); i++) {
        const pad = this.mesh(new THREE.CircleGeometry(0.12 + (i % 3) * 0.04, 16, 0.3, Math.PI * 2 - 0.3), padMat, { cast: false });
        pad.rotation.x = -Math.PI / 2;
        pad.rotation.z = i * 1.7;
        pad.position.set(h.x0 + pd.rampIn + 0.4 + ((i * 1.37) % 1) * (h.x1 - h.x0 - pd.rampIn - pd.rampOut - 0.8), surfaceY + 0.004, h.z0 + 0.3 + ((i * 0.61) % 1) * (h.z1 - h.z0 - 0.6));
        if (i % 2 === 0) {
          const flower = this.mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshStandardMaterial({ color: '#f8bbd0' }), { cast: false });
          flower.position.copy(pad.position).add(new THREE.Vector3(0.03, 0.02, 0));
        }
      }
      const vol = { ...h, depth: D, surfaceY, floorAt, floorCollider: floorCol, water, caustics: cMat, waterTex: wTex };
      vol.fish = new FishSchool(this.group, vol, this.fishModels, pd.fish, { seed: n + 3, caustics });
      this.water.push(vol);
      this.mapShapes.push(rect(h, '#2e8fb8'));
    });
    this.causticsTex = caustics;
  }

  // ─────────────────────────── playground ───────────────────────────

  buildPlayground() {
    const m = this.mats;
    const T = { x: -12.5, z: 7.6, size: 1.3, h: 1.1 };
    this.tower = T;
    const hs = T.size / 2;
    // Posts + platform + roof
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.cylinder(T.x + sx * (hs - 0.05), 1.0, T.z + sz * (hs - 0.05), 0.05, 2.0, m.red, true, 10);
    this.box(T.x, T.h - 0.025, T.z, T.size, 0.05, T.size, m.wood, { tag: { name: 'platform', surface: 'tiles' } });
    const roof = this.mesh(new THREE.ConeGeometry(hs * 1.45, 0.6, 4), m.blue);
    roof.position.set(T.x, 2.3, T.z);
    roof.rotation.y = Math.PI / 4;
    // Side railing (west) so cars don't fall off the back
    this.box(T.x - hs + 0.03, T.h + 0.2, T.z, 0.05, 0.4, T.size, m.yellow);
    // Ramp up from the north (along +z) onto the platform
    const rampFrom = new THREE.Vector3(T.x, 0.005, 2.6);
    const rampTo = new THREE.Vector3(T.x, T.h, T.z - hs + 0.02);
    const ramp = this.plank(rampFrom, rampTo, 0.8, 0.05, m.wood, { name: 'ramp', surface: 'tiles' });
    // Curbs along the ramp
    for (const side of [-1, 1]) {
      const c = ramp.center.clone().addScaledVector(ramp.side, side * 0.42).addScaledVector(ramp.normal, 0.05);
      const curb = this.mesh(new THREE.BoxGeometry(ramp.length, 0.08, 0.04), m.yellow);
      curb.position.copy(c);
      curb.quaternion.copy(ramp.q);
      this.physics.staticBox(c.x, c.y, c.z, ramp.length, 0.08, 0.04, { rotation: ramp.q });
    }
    // Support legs under the ramp
    for (const t of [0.35, 0.7]) {
      const p = rampFrom.clone().lerp(rampTo, t);
      for (const side of [-1, 1]) this.cylinder(p.x + side * 0.35, p.y / 2, p.z, 0.03, p.y, m.darkWood, false, 8);
    }

    // Slide 1 — straight, heading east (+x), landing in the sand
    const slide1 = [];
    const L1 = 3.3;
    for (let i = 0; i <= 40; i++) {
      const s = i / 40;
      const x = T.x + hs + s * L1;
      const y = T.h * slideProfile(s);
      slide1.push(new THREE.Vector3(x, y, T.z));
    }
    this.slide(slide1, 0.6, m.slide);
    // Slide 2 — wavy, heading south (+z)
    const slide2 = [];
    const L2 = 3.8;
    for (let i = 0; i <= 60; i++) {
      const s = i / 60;
      const z = T.z + hs + s * L2;
      const y = T.h * slideProfile(s) + Math.sin(s * Math.PI * 3) * 0.08 * Math.sin(s * Math.PI);
      slide2.push(new THREE.Vector3(T.x, y, z));
    }
    this.slide(slide2, 0.6, m.slide2);
    this.slideEnds = [slide1[slide1.length - 1], slide2[slide2.length - 1]];

    // Swing set (visual + post colliders) on the lawn
    const S = { x: -4.2, z: 11.2 };
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = this.mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 8), m.metal);
        leg.position.set(S.x + sx * 1.2, 1.0, S.z + sz * 0.45);
        leg.rotation.x = -sz * 0.4;
      }
      this.physics.staticCylinder(S.x + sx * 1.2, 0.5, S.z, 0.05, 1.0);
    }
    const bar = this.mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 8), m.metal);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(S.x, 1.95, S.z);
    this.swings = [];
    for (const sx of [-0.5, 0.5]) {
      const pivot = new THREE.Group();
      pivot.position.set(S.x + sx, 1.95, S.z);
      for (const dz of [-0.17, 0.17]) {
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.45, 4), m.metal);
        chain.position.set(0, -0.72, dz);
        pivot.add(chain);
      }
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.42), m.red);
      seat.position.y = -1.45;
      seat.castShadow = true;
      pivot.add(seat);
      this.group.add(pivot);
      this.swings.push(pivot);
    }
    this.mapShapes.push({ type: 'rect', x: T.x, z: T.z, w: T.size, d: T.size, color: '#e53935' });
    this.mapShapes.push({ type: 'rect', x: T.x + hs + L1 / 2, z: T.z, w: L1, d: 0.6, color: '#ff7043' });
    this.mapShapes.push({ type: 'rect', x: T.x, z: T.z + hs + L2 / 2, w: 0.6, d: L2, color: '#26c6da' });
    this.mapShapes.push({ type: 'rect', x: T.x, z: (2.6 + T.z - hs) / 2, w: 0.8, d: T.z - hs - 2.6, color: '#9a6a3e' });
  }

  /** A playground slide: U-channel swept along `pts` (all in one vertical plane). */
  slide(pts, width, mat) {
    const frames = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const t = b.clone().sub(a).normalize();
      const lat = new THREE.Vector3().crossVectors(t, UP).normalize();
      const n = new THREE.Vector3().crossVectors(lat, t).normalize();
      return { p: p.clone(), n, b: lat };
    });
    const hw = width / 2, wall = 0.16, th = 0.03;
    const section = [[-hw - th, wall], [-hw, wall], [-hw, 0], [hw, 0], [hw, wall], [hw + th, wall], [hw + th, -th], [-hw - th, -th], [-hw - th, wall]];
    const geo = sweepGeometry(frames, section);
    this.mesh(geo, mat);
    this.physics.staticTrimesh(geo, { friction: 0.5, tag: { name: 'slide', surface: 'pool' } });
  }

  // ─────────────────────────── plaza ───────────────────────────

  buildPlazaRamps() {
    const m = this.mats;
    this.wedge(-3.5, -1.0, 0.9, 0.8, 0.22, 0, m.ramp);
    this.wedge(3.6, -2.6, 1.2, 1.0, 0.32, Math.PI / 2, m.ramp);
    // Kicker launching south into the tall-grass meadow
    this.wedge(5.2, 7.2, 1.2, 1.0, 0.35, -Math.PI / 2, m.ramp);
    // Funbox: up-ramp, table, down-ramp
    this.wedge(-1.6, 4.5, 0.9, 1.2, 0.25, 0, m.ramp);
    this.box(-0.55, 0.125, 4.5, 1.2, 0.25, 1.2, m.rampPlain, { tag: { name: 'ramp', surface: 'tiles' } });
    this.wedge(0.5, 4.5, 0.9, 1.2, 0.25, Math.PI, m.ramp);
    // Ramp jump over the corner of the long pond
    this.wedge(4.4, -4.4, 1.1, 0.9, 0.35, -0.5, m.ramp);
    this.mapShapes.push({ type: 'rect', x: -0.55, z: 4.5, w: 3, d: 1.2, color: '#facc15' });
  }

  // ─────────────────────────── furniture & trees ───────────────────────────

  buildFurniture() {
    const m = this.mats;
    const bench = (x, z, yaw) => {
      const g = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.42), m.wood);
      seat.position.y = 0.45;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.05), m.wood);
      back.position.set(0, 0.7, -0.2);
      back.rotation.x = -0.15;
      g.add(seat, back);
      for (const sx of [-0.6, 0.6]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 0.4), m.darkWood);
        leg.position.set(sx, 0.225, 0);
        g.add(leg);
      }
      g.position.set(x, 0, z);
      g.rotation.y = yaw;
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.group.add(g);
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
      for (const sx of [-0.6, 0.6]) {
        const p = new THREE.Vector3(sx, 0.225, 0).applyQuaternion(q);
        this.physics.staticBox(x + p.x, 0.225, z + p.z, 0.06, 0.45, 0.4, { rotation: q });
      }
      this.physics.staticBox(x, 0.45, z, 1.4, 0.05, 0.42, { rotation: q });
      this.mapShapes.push({ type: 'rect', x, z, w: 0.5, d: 0.5, color: '#9a6a3e' });
    };
    bench(10.5, 0.6, Math.PI);
    bench(10, 4.3, 0);
    bench(-11, -5.6, Math.PI);
    bench(-6.8, 3, Math.PI / 2);
    // Lamp posts
    const lampHead = new THREE.MeshStandardMaterial({ color: '#fff8e1', emissive: '#ffe082', emissiveIntensity: 0.6 });
    for (const [x, z] of [[-6.5, -4.5], [6.5, -4.5], [-6.5, 8.5], [6.5, 8.5], [16, 3], [-16, 2]]) {
      this.cylinder(x, 1.5, z, 0.05, 3, m.metal, true, 8);
      const head = this.mesh(new THREE.SphereGeometry(0.16, 12, 8), lampHead);
      head.position.set(x, 3.1, z);
    }
    // Trash bins
    for (const [x, z] of [[-6.6, -2.2], [6.6, 6.2]]) {
      this.cylinder(x, 0.4, z, 0.25, 0.8, new THREE.MeshStandardMaterial({ color: '#2e7d32', roughness: 0.6 }), true, 14);
    }
    // Flower beds along the plaza
    const flowerCols = ['#e91e63', '#ffeb3b', '#ff5722', '#ba68c8', '#ffffff'];
    for (let i = 0; i < 60; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (6.3 + (i % 3) * 0.12);
      const z = -3.6 + ((i * 0.37) % 1) * 11;
      const f = this.mesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshStandardMaterial({ color: flowerCols[i % 5] }), { cast: false });
      f.position.set(x, 0.12, z);
      const st = this.mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4), this.mats.leaves[1], { cast: false });
      st.position.set(x, 0.06, z);
    }
  }

  buildTrees() {
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.16, 1, 8);
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const tree = (x, z, s, collide = true) => {
      const h = 2.2 * s;
      const trunk = this.mesh(trunkGeo, this.mats.bark);
      trunk.scale.set(s, h, s);
      trunk.position.set(x, h / 2, z);
      for (let k = 0; k < 4; k++) {
        const leaf = this.mesh(leafGeo, this.mats.leaves[THREE.MathUtils.euclideanModulo(k + Math.round(x), 3)]);
        const a = k * 1.9 + x;
        leaf.position.set(x + Math.cos(a) * 0.45 * s * (k ? 1 : 0), h + 0.3 * s + (k ? 0 : 0.5 * s), z + Math.sin(a) * 0.45 * s * (k ? 1 : 0));
        leaf.scale.setScalar((k ? 0.85 : 1.15) * s);
      }
      if (collide) {
        this.physics.staticCylinder(x, h / 2, z, 0.14 * s, h);
        this.mapShapes.push({ type: 'circle', x, z, r: 0.9 * s, color: '#2f6b25', alpha: 0.6 });
      }
    };
    const inside = [[-16.5, -3], [-16, 4], [-3, -12.5], [3, -12.8], [9, -11.5], [16.3, -9], [16.5, 7.5], [1, 12.8], [-2, -6.5], [-17, 13], [17, 13], [-5.5, -8.2], [16, -2.5],
      [12.5, -6], [-1, 9.8]];
    for (const [x, z] of inside) tree(x, z, 0.9 + ((x * 7 + z * 3) % 5 + 5) % 5 * 0.12);
    // Tree line outside the fence
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2;
      const r = 24 + (i % 4) * 3;
      tree(Math.cos(a) * r * 1.15, Math.sin(a) * r, 1.1 + (i % 3) * 0.3, false);
    }
  }

  buildFence() {
    const B = PARK;
    const postGeo = new THREE.BoxGeometry(0.08, 0.7, 0.08);
    const mat = this.mats.wood;
    const posts = [];
    for (let x = B.minX; x <= B.maxX + 1e-6; x += 2) posts.push([x, B.minZ], [x, B.maxZ]);
    for (let z = B.minZ + 2; z < B.maxZ; z += 2) posts.push([B.minX, z], [B.maxX, z]);
    const inst = new THREE.InstancedMesh(postGeo, mat, posts.length);
    const m4 = new THREE.Matrix4();
    posts.forEach(([x, z], i) => { m4.makeTranslation(x, 0.35, z); inst.setMatrixAt(i, m4); });
    inst.castShadow = true;
    this.group.add(inst);
    const railGeoX = new THREE.BoxGeometry(B.maxX - B.minX, 0.06, 0.04);
    const railGeoZ = new THREE.BoxGeometry(0.04, 0.06, B.maxZ - B.minZ);
    for (const y of [0.3, 0.6]) {
      for (const z of [B.minZ, B.maxZ]) { const r = this.mesh(railGeoX, mat); r.position.set(0, y, z); }
      for (const x of [B.minX, B.maxX]) { const r = this.mesh(railGeoZ, mat); r.position.set(x, y, 0); }
    }
    const t = 0.4;
    this.physics.staticBox(0, 0.4, B.minZ - t / 2, B.maxX - B.minX + 1, 0.8, t, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(0, 0.4, B.maxZ + t / 2, B.maxX - B.minX + 1, 0.8, t, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(B.minX - t / 2, 0.4, 0, t, 0.8, B.maxZ - B.minZ + 1, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(B.maxX + t / 2, 0.4, 0, t, 0.8, B.maxZ - B.minZ + 1, { restitution: 0.3, tag: { name: 'wall' } });
  }

  update(dt, elapsed, carPos) {
    this.tallGrass.update(elapsed, carPos);
    this.causticsTex.offset.set(Math.sin(elapsed * 0.3) * 0.2, elapsed * 0.04);
    for (const w of this.water) {
      w.waterTex.offset.set(elapsed * 0.03, elapsed * 0.02);
      w.fish.update(dt, elapsed, carPos);
    }
    this.swings.forEach((s, i) => { s.rotation.z = Math.sin(elapsed * 1.6 + i * 2) * 0.12; });
  }
}

// ─────────────────────────── helpers ───────────────────────────

function rect(r, color) {
  return { type: 'rect', x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0, color };
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Slide height profile 1 → 0: steep start, smooth run-out. */
function slideProfile(s) {
  if (s < 0.08) return 1 - s * 0.3;
  const t = (s - 0.08) / 0.92;
  const y = 1 - 0.024 - (1 - 0.024) * (1 - Math.pow(1 - t, 2.2));
  return Math.max(0.035, y);
}

/**
 * Points around a rounded rectangle inset by `e` (a true offset curve), with a
 * fixed number of samples per edge/corner so rings at different insets line up.
 */
function roundedRectRing(cx, cz, hx, hz, rc, e, segs) {
  const r = Math.max(rc - e, 0.02);
  const ax = hx - e - r, az = hz - e - r;
  const corners = [[ax, az, 0], [-ax, az, Math.PI / 2], [-ax, -az, Math.PI], [ax, -az, Math.PI * 1.5]];
  const pts = [];
  corners.forEach(([ccx, ccz, a0], k) => {
    for (let i = 0; i < segs.corner; i++) {
      const a = a0 + (i / segs.corner) * (Math.PI / 2);
      pts.push({ x: cx + ccx + Math.cos(a) * r, z: cz + ccz + Math.sin(a) * r });
    }
    const [nx, nz, na] = corners[(k + 1) % 4];
    const sx = ccx + Math.cos(a0 + Math.PI / 2) * r, sz = ccz + Math.sin(a0 + Math.PI / 2) * r;
    const ex = nx + Math.cos(na) * r, ez = nz + Math.sin(na) * r;
    const n = k % 2 === 0 ? segs.long : segs.short;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push({ x: cx + sx + (ex - sx) * t, z: cz + sz + (ez - sz) * t });
    }
  });
  return pts;
}

const STAR_SPOTS = [
  [-13.6, -1.35, -10],  // pool deep end
  [-8.9, -0.6, -10.8],  // pool shallow end
  [-11, 0.7, -7.6],     // air off the pool wall
  [-12.5, 1.3, 7.6],    // top of the playground tower
  [-8.9, 0.2, 7.6],     // bottom of the straight slide
  [-12.5, 0.2, 12.1],   // bottom of the wavy slide
  [-12.5, 0.75, 5.0],   // up the ramp
  [10.5, -0.45, -1.75], // underwater, long pond
  [12.8, -0.45, -1.2],  // underwater, long pond
  [10.3, -0.35, 6.5],   // underwater, fish pond
  [8, 0.15, 11.5],      // hidden in the tall grass
  [14.5, 0.15, 12.6],   // deep in the tall grass
  [5.2, 0.8, 9.4],      // kicker into the meadow
  [5, 0.15, 1.5],       // end of the cone slalom
  [-15, 0.15, 12.2],    // sand pit corner
  [0.5, 0.9, 11.6],     // over the seesaw
  [16.2, 0.15, -12.5],  // NE corner behind a tree
  [-0.55, 0.45, 4.5],   // on the funbox
  [-2.2, 0.6, -1.0],    // kicker air
  [5.7, 0.65, -3.7],    // pond-corner jump
];

/** Pond surface: clear when you look down into it, reflective at a low angle (Fresnel). */
function clearWater(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float facing = abs(dot(normalize(vViewPosition), normal));
      diffuseColor.a = mix(0.6, 0.13, smoothstep(0.0, 0.32, facing));
      #include <opaque_fragment>`);
  };
  return mat;
}
