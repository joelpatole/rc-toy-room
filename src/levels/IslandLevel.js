import * as THREE from 'three';
import { loadKit } from '../world/ModelKit.js';
import { Builder } from '../world/Builder.js';
import { PropSet } from '../world/Props.js';
import * as T from '../world/textures.js';
import { sandTexture, waterTexture } from '../world/park/parkTextures.js';
import { skyMaterial } from '../race/TrackWorld.js';
import { sweepGeometry } from '../world/geometry.js';
import { STAR_MISSION, COMMON_MISSIONS } from '../gameplay/Missions.js';

const _v = new THREE.Vector3();
const std = (o) => new THREE.MeshStandardMaterial(o);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const HALF = { x: 19, z: 15 };
const SHIP = { x: 7.6, z: -6.6, yaw: 0.35, deck: 0.62 };
const LIGHT = { x: -11.2, z: 5.2, r: 1.25, w: 0.86, turns: 2.5, h: 2.9 };
const CASTLE = { x: 2.6, z: 6.4, s: 1.35, yaw: 0 };
const LOG = { x: -9.2, z: -6.4, yaw: 0.6, r: 0.42, len: 2.4 };
const PIER = { x0: 11.2, x1: 17.2, z: 1.4, y: 0.5, w: 1.3 };
const HILL = { x: -4.5, z: -3.6, r: 4.0, h: 1.75 };
/** Places kept level so buildings sit properly: [x, z, radius, height]. */
const FLATS = [[SHIP.x, SHIP.z, 3.4, 0.16], [LIGHT.x, LIGHT.z, 2.3, 0.3], [CASTLE.x, CASTLE.z, 2.3, 0.3], [LOG.x, LOG.z, 1.7, 0.3], [PIER.x0 - 1.2, PIER.z, 1.6, 0.24], [1.5, 0.6, 2.2, 0.36], [-2.6, 8.6, 1.0, 0.24], [-5.6, 4.9, 0.6, 0.34]];
/** Packed-sand road around the island (fast, grippy). */
const ROAD = new THREE.CatmullRomCurve3([[1.5, 0.6], [6.6, 1.0], [10, 1.4], [10.6, -2.6], [4.4, -3.6], [2.4, -8], [-3.4, -8.2], [-7.4, -4.9], [-9.4, -1], [-8.6, 3.2], [-5.4, 6.6], [-0.6, 5.4], [-0.2, 2.6]]
  .map(([x, z]) => new THREE.Vector3(x, 0, z)), true).getSpacedPoints(220);

const roadDist = (x, z) => { let d = 99; for (const p of ROAD) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2); return Math.sqrt(d); };

/** Terrain height: one island, a grassy hill, small dunes, level pads for the buildings. Sea level is 0. */
export function islandHeight(x, z) {
  const a = Math.atan2(z, x);
  const coast = 1 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5 + 2.2);
  const d = Math.hypot(x / 15.2, z / 11.6) / coast;
  let h = 0.36 - smooth(0.74, 1.24, d) * 1.75;
  const dune = Math.sin(x * 0.9 + z * 0.4) * Math.cos(z * 0.8 - x * 0.3) * 0.13 + Math.sin(x * 2.1 + 3) * Math.sin(z * 1.9) * 0.035;
  h += dune * (1 - smooth(0.6, 0.85, d)) * smooth(0.5, 1.4, roadDist(x, z));
  h += HILL.h * smooth(HILL.r, 0.7, Math.hypot(x - HILL.x, z - HILL.z));
  for (const [fx, fz, r, fh] of FLATS) {
    const k = smooth(r * 1.55, r, Math.hypot(x - fx, z - fz));
    h = h * (1 - k) + fh * k;
  }
  return h;
}

const MISSIONS = [
  { id: 'ship', icon: '🏴‍☠️', title: 'All Aboard', desc: 'Take the gangplank onto the shipwreck', reward: 500, progress: ({ stats }) => (stats.deck ? 1 : 0) },
  { id: 'plank', icon: '🦈', title: 'Walk the Plank', desc: 'Drive off the plank on the far side of the ship', reward: 800, progress: ({ stats }) => (stats.plank ? 1 : stats.deck ? 0.3 : 0) },
  { id: 'light', icon: '🗼', title: 'Lighthouse Keeper', desc: 'Climb the spiral ramp to the top', reward: 1000,
    progress: ({ stats }) => Math.min(1, stats.light / (LIGHT.h * 0.95)), label: ({ stats }) => `${stats.light.toFixed(1)} m` },
  { id: 'pier', icon: '🌊', title: 'Pier Pressure', desc: 'Launch off the end of the pier', reward: 700, progress: ({ stats }) => (stats.pier ? 1 : 0) },
  { id: 'crabs', icon: '🦀', title: 'Crab Chase', desc: 'Tag all 7 scuttling crabs', reward: 1200, progress: ({ stats }) => stats.crabs / 7, label: ({ stats }) => `${stats.crabs}/7` },
  { id: 'buckets', icon: '🪣', title: 'Bucket Brawl', desc: 'Knock over 8 sand buckets', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('buckets', 0.2) / 8), label: ({ props }) => `${Math.min(8, props.countDisplaced('buckets', 0.2))}/8` },
  { id: 'coconuts', icon: '🥥', title: 'Coconut Bowling', desc: 'Scatter the coconut pyramid', reward: 500, progress: ({ props }) => Math.min(1, props.countDisplaced('coconuts', 0.25) / 8) },
  { id: 'surf', icon: '🏄', title: 'Surf Rider', desc: 'Splash 25 m through the shallows', reward: 600, progress: ({ stats }) => Math.min(1, stats.surf / 25), label: ({ stats }) => `${Math.floor(stats.surf)} m` },
  { id: 'log', icon: '🪵', title: 'Log Flume', desc: 'Drive right through the hollow log', reward: 500, progress: ({ stats }) => (stats.log ? 1 : 0) },
];

/** Outdoor treasure island: beach, sea, shipwreck, lighthouse, pier, sandcastle and crabs. */
export class IslandLevel {
  static id = 'island';
  static kind = 'explore';
  static label = 'Treasure Island';
  static icon = '🏝';
  static blurb = 'A shipwreck, a spiral lighthouse, cheeky crabs, and an X.';

  constructor(game) {
    this.game = game;
    this.id = IslandLevel.id;
    this.bounds = { minX: -HALF.x, maxX: HALF.x, minZ: -HALF.z, maxZ: HALF.z, maxY: 14, minY: -2, camMinY: 0.12, groundAt: islandHeight };
    this.missions = [STAR_MISSION, ...MISSIONS, ...COMMON_MISSIONS];
    this.cameraFar = 200;
    this.mapFloor = 'rgba(56,152,196,0.6)';
  }

  async build(onProgress) {
    const { scene, physics } = this.game;
    onProgress(0.1, 'Raising the island…');
    this.setupLighting();
    this.kit = await loadKit('scenery');
    this.b = new Builder(scene, physics, 'island');
    this.wood = std({ map: plankTexture(), roughness: 0.85 });
    this.buildTerrain();
    onProgress(0.5, 'Wrecking the ship…');
    this.buildShip();
    this.buildLighthouse();
    this.buildPier();
    this.buildCastle();
    this.buildLog();
    this.buildPlants();
    this.buildX();
    this.props = new PropSet(scene, physics, 'island-props');
    this.buildProps();
    this.buildCrabs();
    this.mapShapes = [];
    this.mapImage = this.renderMap();
    const y = islandHeight(1.5, 0.6);
    this.spawn = { position: new THREE.Vector3(1.5, y, 0.6), yaw: 0 };
    this.lastDry = this.spawn;
    this.starSpots = this.stars();
  }

  setupLighting() {
    const { scene, renderer } = this.game;
    const sky = ['#2f8fe6', '#d6f1ff', '#3aa0c4'];
    scene.background = new THREE.Color(sky[1]);
    scene.fog = new THREE.Fog(sky[1], 45, 150);
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(sky)));
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.02).texture;
    pmrem.dispose();
    scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight('#e2f4ff', '#c9a56b', 0.9));
    const sun = new THREE.DirectionalLight('#fff3d6', 3.1);
    sun.castShadow = true;
    const c = sun.shadow.camera;
    c.left = -9; c.right = 9; c.top = 9; c.bottom = -9; c.near = 0.5; c.far = 45;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    this.sunOffset = new THREE.Vector3(8, 16, 7);
    sun.position.copy(this.sunOffset);
    scene.add(sun, sun.target);
    this.sun = sun;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), skyMaterial(sky));
    dome.renderOrder = -1;
    scene.add(dome);
  }

  zone(x, z, h = islandHeight(x, z)) {
    if (roadDist(x, z) < 0.62) return 'default';
    if (Math.hypot(x - HILL.x, z - HILL.z) < HILL.r * 0.85) return 'grass';
    return h < 0.13 ? 'wetsand' : 'beach';
  }

  buildTerrain() {
    const { b } = this;
    const step = 0.3, nx = Math.ceil((HALF.x * 2 + 8) / step), nz = Math.ceil((HALF.z * 2 + 8) / step);
    const geo = new THREE.PlaneGeometry(nx * step, nz * step, nx, nz);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    const col = new Float32Array(p.count * 3);
    const C = { default: '#d2a566', grass: '#79ad46', wetsand: '#c69f66', beach: '#f3d595', deep: '#2f8fb0' };
    for (const k in C) C[k] = new THREE.Color(C[k]);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = islandHeight(x, z);
      p.setY(i, h);
      uv.setXY(i, x / 2.4, z / 2.4);
      c.copy(C.beach).lerp(C.wetsand, smooth(0.22, 0.06, h)).lerp(C.deep, smooth(-0.12, -1.1, h));
      c.lerp(C.grass, smooth(HILL.r * 1.0, HILL.r * 0.75, Math.hypot(x - HILL.x, z - HILL.z)));
      c.lerp(C.default, smooth(0.85, 0.5, roadDist(x, z)));
      c.toArray(col, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    b.mesh(geo, std({ map: sandTexture(), vertexColors: true, roughness: 1 }), { cast: false });
    this.game.physics.staticTrimesh(geo, { friction: 0.95, tag: { name: 'ground', surface: (x, z) => this.zone(x, z) } });

    // Sea: far opaque ocean + near translucent water
    const wt = waterTexture().clone();
    wt.needsUpdate = true;
    wt.repeat.set(180, 180);
    this.seaTex = wt;
    const sea = b.mesh(new THREE.CircleGeometry(150, 64), std({ color: '#35b3cf', map: wt, transparent: true, opacity: 0.62, roughness: 0.07, metalness: 0.15, depthWrite: false }), { cast: false });
    sea.rotation.x = -Math.PI / 2;
    sea.renderOrder = 3;
    this.sea = sea;
    const far = b.mesh(new THREE.RingGeometry(1, 150, 64, 1), std({ color: '#2f8fb0', roughness: 1 }), { cast: false });
    far.rotation.x = -Math.PI / 2;
    far.position.y = -1.32;
    // Invisible edge
    const P = this.game.physics;
    for (const [x, z, sx, sz] of [[0, -HALF.z - 0.5, 60, 1], [0, HALF.z + 0.5, 60, 1], [-HALF.x - 0.5, 0, 1, 60], [HALF.x + 0.5, 0, 1, 60]]) P.staticBox(x, 1, z, sx, 6, sz, { tag: { name: 'wall', noCamera: true } });
    // Little islands on the horizon
    for (const [x, z, r] of [[-60, -40, 14], [50, -70, 20], [75, 30, 12], [-40, 80, 16]]) {
      const m = b.mesh(new THREE.SphereGeometry(1, 20, 10), std({ color: '#5f9a52', roughness: 1, flatShading: true }), { cast: false });
      m.scale.set(r, r * 0.35, r * 0.8);
      m.position.set(x, -1.5, z);
    }
  }

  /** Transform from a building's local frame to the world. */
  local(o, x, z) {
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw);
    return { x: o.x + x * c + z * s, z: o.z - x * s + z * c };
  }

  buildShip() {
    const { b } = this, P = this.game.physics;
    const y0 = islandHeight(SHIP.x, SHIP.z) - 0.06;
    this.shipY = y0;
    b.model(this.kit, 'ship', SHIP.x, y0, SHIP.z, { yaw: SHIP.yaw });
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SHIP.yaw);
    const half = (t) => 0.95 * (0.78 + 0.22 * Math.min(1, t / 0.3)) * (t < 0.55 ? 1 : Math.sqrt(Math.max(0, 1 - ((t - 0.55) / 0.45) ** 2.2)));
    const N = 14, L = 5.6;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, w = half(t) * 2;
      if (w < 0.15) continue;
      const c = this.local(SHIP, (t - 0.5) * L, 0);
      P.staticBox(c.x, y0 + SHIP.deck / 2, c.z, L / N + 0.002, SHIP.deck, w, { rotation: q, friction: 0.95, tag: { name: 'deck' } });
    }
    const cab = this.local(SHIP, -2.28, 0);
    P.staticBox(cab.x, y0 + SHIP.deck + 0.33, cab.z, 0.97, 0.67, 1.4, { rotation: q });
    const mast = this.local(SHIP, 0.15, 0);
    P.staticCylinder(mast.x, y0 + SHIP.deck + 1, mast.z, 0.08, 2);
    // Gangplank up from the beach (south side), plank out over the other side
    const deckY = y0 + SHIP.deck;
    const g0 = this.local(SHIP, 0.9, 3.9), g1 = this.local(SHIP, 0.9, 0.86);
    b.plank(new THREE.Vector3(g0.x, islandHeight(g0.x, g0.z) - 0.005, g0.z), new THREE.Vector3(g1.x, deckY, g1.z), 0.72, 0.04, this.wood);
    const p0 = this.local(SHIP, -0.75, -0.85), p1 = this.local(SHIP, -0.75, -2.3);
    b.plank(new THREE.Vector3(p0.x, deckY, p0.z), new THREE.Vector3(p1.x, deckY + 0.05, p1.z), 0.5, 0.04, this.wood, { name: 'plank' });
    this.spots = { deck: [...Object.values(this.local(SHIP, -1.35, 0.35))] };
    this.spots.deck = [this.spots.deck[0], deckY, this.spots.deck[1]];
  }

  buildLighthouse() {
    const { b } = this, P = this.game.physics;
    const y0 = islandHeight(LIGHT.x, LIGHT.z);
    b.model(this.kit, 'lighthouse', LIGHT.x, y0 - 0.05, LIGHT.z);
    P.staticCylinder(LIGHT.x, y0 + 2.2, LIGHT.z, 0.79, 4.5);
    // Spiral ramp, entered from the east
    const frames = [], n = 110;
    const lead = 0.35; // straight run-in before the climb
    const at = (u) => {
      const a = -u * LIGHT.turns * Math.PI * 2;
      return new THREE.Vector3(LIGHT.x + Math.cos(a) * LIGHT.r, y0 + 0.012 + LIGHT.h * u, LIGHT.z - Math.sin(a) * LIGHT.r);
    };
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const p = at(u), t = at(Math.min(1, u + 0.002)).sub(at(Math.max(0, u - 0.002))).normalize();
      const lat = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)).normalize();
      frames.push({ p, b: lat, n: new THREE.Vector3().crossVectors(lat, t).normalize() });
    }
    // Run-in tangent to the spiral, sinking just below the sand
    const f0 = frames[0], dir = new THREE.Vector3().crossVectors(f0.n, f0.b).normalize();
    const back = dir.clone().multiplyScalar(-1);
    if (at(0.01).sub(f0.p).dot(back) > 0) back.negate();
    const p0 = f0.p.clone().addScaledVector(back, lead);
    p0.y = y0 - 0.03;
    frames.unshift({ p: p0, b: f0.b.clone(), n: new THREE.Vector3(0, 1, 0) });
    const hw = LIGHT.w / 2;
    const deck = sweepGeometry(frames, [[-hw, 0], [hw, 0]]);
    const under = sweepGeometry(frames, [[hw, -0.05], [-hw, -0.05]]);
    const wood = this.wood.clone();
    wood.side = THREE.DoubleSide;
    b.mesh(deck, wood);
    b.mesh(under, wood);
    P.staticTrimesh(deck, { friction: 1, tag: { name: 'spiral' } });
    // Rail on the open (outer) edge
    const outer = Math.sign(new THREE.Vector3(f0.p.x - LIGHT.x, 0, f0.p.z - LIGHT.z).dot(f0.b)) * hw;
    const rail = sweepGeometry(frames.slice(1), outer > 0 ? [[outer, -0.05], [outer, 0.12], [outer + 0.04, 0.12], [outer + 0.04, -0.05]] : [[outer - 0.04, -0.05], [outer - 0.04, 0.12], [outer, 0.12], [outer, -0.05]]);
    b.mesh(rail, std({ color: '#f8fafc', roughness: 0.5, side: THREE.DoubleSide }));
    P.staticTrimesh(rail, { friction: 0.1, tag: { name: 'wall', noCamera: true } });
    const post = std({ color: '#7d5936', roughness: 0.9 });
    for (let i = 8; i < frames.length; i += 9) {
      const f = frames[i], p = f.p.clone().addScaledVector(f.b, outer * 1.02);
      b.cylinder(p.x, (y0 + p.y) / 2, p.z, 0.03, p.y - y0, post, { seg: 8, collide: false });
    }
    // Landing at the top, open on the far side for a big leap
    const end = frames.at(-1), tan = end.p.clone().sub(frames.at(-2).p).setY(0).normalize();
    const yaw = Math.atan2(-tan.z, tan.x);
    const c = end.p.clone().addScaledVector(tan, 0.55);
    b.box(c.x, end.p.y - 0.03, c.z, 1.12, 0.06, 1.1, this.wood, { rotation: new THREE.Euler(0, yaw, 0), friction: 1, tag: { name: 'spiral' } });
    b.cylinder(c.x, (y0 + end.p.y) / 2 - 0.03, c.z, 0.05, end.p.y - y0 - 0.06, post, { seg: 10 });
    this.lightTop = { x: c.x, y: end.p.y, z: c.z, dx: tan.x, dz: tan.z };
    this.lightBase = y0;
    this.spots.lighthouse = [c.x, end.p.y, c.z];
    this.beam = new THREE.Mesh(new THREE.ConeGeometry(1.1, 9, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#fff6c8', transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.geometry.translate(0, -4.5, 0);
    this.beam.geometry.rotateZ(Math.PI / 2);
    this.beam.position.set(LIGHT.x, y0 + 4.93, LIGHT.z);
    b.group.add(this.beam);
  }

  buildPier() {
    const { b } = this, R = PIER;
    const post = std({ color: '#6b4a2f', roughness: 0.95 });
    const start = R.x0 - 1.7, gy = islandHeight(start, R.z);
    b.plank(new THREE.Vector3(start, gy - 0.01, R.z), new THREE.Vector3(R.x0, R.y, R.z), R.w, 0.05, this.wood);
    b.box((R.x0 + R.x1) / 2, R.y - 0.03, R.z, R.x1 - R.x0, 0.06, R.w, this.wood, { friction: 1, tag: { name: 'pier' } });
    for (let x = R.x0 + 0.2; x <= R.x1; x += 1.15) for (const s of [-1, 1]) {
      b.cylinder(x, -0.35, R.z + s * (R.w / 2 + 0.03), 0.055, 2.1, post, { seg: 10 });
    }
    b.wedge(R.x1 - 0.55, R.z - 0.2, 1.1, 0.8, 0.3, 0, std({ map: T.stripeTexture('#facc15', '#1f2937', 'ramp'), roughness: 0.5 }), R.y);
    this.spots.pier = [R.x1 - 0.9, R.y, R.z + 0.42];
  }

  buildCastle() {
    const { b } = this, P = this.game.physics, S = CASTLE.s;
    const y0 = islandHeight(CASTLE.x, CASTLE.z) - 0.02;
    // Blender's open side (+y) faces -z here: the gate looks north, towards the road
    b.model(this.kit, 'castle', CASTLE.x, y0, CASTLE.z, { scale: S });
    const box = (x, z, w, d) => P.staticBox(CASTLE.x + x * S, y0 + 0.24 * S, CASTLE.z + z * S, w * S, 0.48 * S, d * S);
    box(0, 0.95, 1.5, 0.2); box(-0.95, 0, 0.2, 1.5); box(0.95, 0, 0.2, 1.5); box(-0.68, -0.95, 0.42, 0.2); box(0.68, -0.95, 0.42, 0.2);
    for (const x of [-0.95, 0.95]) for (const z of [-0.95, 0.95]) P.staticCylinder(CASTLE.x + x * S, y0 + 0.37 * S, CASTLE.z + z * S, 0.26 * S, 0.74 * S);
    P.staticCylinder(CASTLE.x, y0 + 0.55 * S, CASTLE.z + 0.55 * S, 0.35 * S, 1.1 * S);
    this.spots.castle = [CASTLE.x - 0.58 * S, y0 + 0.02, CASTLE.z + 0.35 * S];
  }

  buildLog() {
    const { b } = this;
    const y = islandHeight(LOG.x, LOG.z) + LOG.r - 0.07;
    const n = 28, prof = (r) => Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r]);
    const d = new THREE.Vector3(Math.cos(LOG.yaw), 0, -Math.sin(LOG.yaw)), up = new THREE.Vector3(0, 1, 0), lat = new THREE.Vector3().crossVectors(d, up);
    const frames = [-1, 1].map((s) => ({ p: new THREE.Vector3(LOG.x, y, LOG.z).addScaledVector(d, (s * LOG.len) / 2), n: up, b: lat }));
    const bark = std({ color: '#6f4c2e', roughness: 1, side: THREE.DoubleSide }), pale = std({ color: '#b98a58', roughness: 0.9, side: THREE.DoubleSide });
    const inner = sweepGeometry(frames, prof(LOG.r)), outer = sweepGeometry(frames, prof(LOG.r + 0.07));
    b.mesh(inner, pale);
    b.mesh(outer, bark);
    for (const f of frames) {
      const ring = b.mesh(new THREE.RingGeometry(LOG.r, LOG.r + 0.07, n), pale);
      ring.position.copy(f.p);
      ring.lookAt(f.p.clone().add(d));
    }
    this.game.physics.staticTrimesh(inner, { friction: 0.9 });
    this.game.physics.staticTrimesh(outer, { friction: 0.9 });
    this.logAxis = d;
    this.spots.log = [LOG.x, y - LOG.r + 0.01, LOG.z];
    for (const [dx, s] of [[-0.6, 0.35], [0.5, 0.28]]) this.b.model(this.kit, 'mushroom', LOG.x + d.x * dx, y + LOG.r + 0.03, LOG.z + d.z * dx, { scale: s });
  }

  buildPlants() {
    const { b, kit } = this, P = this.game.physics;
    const r = T.rand(12);
    const palms = [[-7.2, -8.6], [-1.2, -9.3], [4.6, -9.2], [11.4, -5.3], [12.2, 4.6], [9, 7.3], [5.4, 8.8], [-0.6, 9.4], [-5.2, 8.8], [-8.4, 8.0], [-13.2, 1.6], [-12.4, -3.4], [-3.0, 1.6], [4.0, 2.8], [-6.6, 1.0], [8.0, 3.6], [1.0, -5.6]];
    palms.forEach(([x, z], i) => {
      const s = 0.85 + r() * 0.35;
      const y = islandHeight(x, z);
      b.model(kit, i % 2 ? 'palm_a' : 'palm_b', x, y - 0.06, z, { yaw: r() * 6.3, scale: s });
      P.staticCylinder(x, y + 0.5, z, 0.12 * s, 1.1);
    });
    this.palms = palms;
    // Rocks along the north shore and scattered about
    const rocks = [[1.4, -10.2, 0.9], [2.9, -10.5, 1.1], [3.3, -9.7, 0.6], [1.7, -9.3, 0.5], [-13.6, 4.4, 0.9], [-14, -4.6, 1], [13.4, -2.4, 0.8], [7.4, 9.0, 0.9], [-10.8, 8.2, 0.8], [-6.5, -1.4, 0.5], [-2.2, -5.9, 0.6]];
    rocks.forEach(([x, z, s], i) => {
      const y = islandHeight(x, z) - 0.08;
      const m = b.model(kit, `rock_${i % 3}`, x, y, z, { yaw: i * 1.3, scale: s });
      m.updateMatrixWorld(true);
      const pts = [];
      m.traverse((o) => { if (o.isMesh) { const p = o.geometry.attributes.position; for (let k = 0; k < p.count; k += 3) { _v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); pts.push(_v.x, _v.y, _v.z); } } });
      P.staticConvex(pts, { friction: 0.8 });
    });
    // Holiday corner
    for (const [x, z, c, yaw] of [[6.2, 4.6, '#0ea5e9', 0.3], [7.5, 5.7, '#f472b6', -0.4]]) {
      const y = islandHeight(x, z);
      b.model(kit, 'umbrella', x, y - 0.05, z);
      P.staticCylinder(x, y + 0.6, z, 0.03, 1.2);
      const t = b.mesh(new THREE.BoxGeometry(0.62, 0.012, 1.25), std({ map: T.stripeTexture(c, '#ffffff', `towel-${c}`), roughness: 1 }), { cast: false });
      t.position.set(x + 0.5, islandHeight(x + 0.5, z) + 0.02, z - 0.1);
      t.rotation.y = yaw;
    }
    // Jump ramps on the road
    const ramp = std({ map: T.stripeTexture('#facc15', '#1f2937', 'ramp'), roughness: 0.5 });
    b.wedge(4.9, 0.85, 1.0, 0.8, 0.28, 0, ramp, islandHeight(4.9, 0.85) - 0.02);
    b.wedge(-0.5, -8.25, 1.1, 0.8, 0.3, Math.PI, ramp, islandHeight(-0.5, -8.25) - 0.02);
    b.wedge(-9.0, 1.4, 1.0, 0.8, 0.26, -Math.PI / 2, ramp, islandHeight(-9, 1.4) - 0.02);
  }

  /** X marks the spot. */
  buildX() {
    const mat = std({ color: '#c81e1e', roughness: 1 });
    for (const s of [-1, 1]) {
      const m = this.b.mesh(new THREE.BoxGeometry(1.1, 0.02, 0.17), mat, { cast: false });
      m.position.set(-2.6, islandHeight(-2.6, 8.6) + 0.006, 8.6);
      m.rotation.y = s * Math.PI / 4;
    }
  }

  buildProps() {
    const P = this.props, r = T.rand(6);
    // Upturned sand buckets
    const cols = ['#ef4444', '#3b82f6', '#facc15', '#22c55e'].map((c) => std({ color: c, roughness: 0.4 }));
    const bucket = new THREE.CylinderGeometry(0.075, 0.105, 0.19, 18), rim = new THREE.TorusGeometry(0.104, 0.009, 6, 20);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, x = CASTLE.x + Math.cos(a) * 2.35, z = CASTLE.z + Math.sin(a) * 2.2;
      if (Math.abs(x - CASTLE.x) < 0.7 && z < CASTLE.z) continue; // keep the gate free
      const g = new THREE.Group();
      const ring = new THREE.Mesh(rim, cols[i % 4]);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.088;
      g.add(new THREE.Mesh(bucket, cols[i % 4]), ring);
      g.position.set(x, islandHeight(x, z) + 0.105, z);
      P.add(g, { type: 'cylinder', r: 0.1, h: 0.19 }, { density: 60, friction: 0.7, restitution: 0.25, sound: 'cardboard' }, 'buckets');
    }
    // Coconut pyramid
    const nut = new THREE.IcosahedronGeometry(0.075, 2), nm = std({ color: '#5b3a1e', roughness: 1 });
    // …stacked in a rimmed crate lid, otherwise the bottom row rolls apart by itself
    const cx = -5.6, cz = 4.9, base = islandHeight(cx, cz) + 0.004;
    this.b.box(cx, base - 0.03, cz, 0.54, 0.06, 0.54, this.wood);
    for (const s of [-1, 1]) {
      this.b.box(cx + s * 0.25, base + 0.008, cz, 0.035, 0.016, 0.54, this.wood);
      this.b.box(cx, base + 0.008, cz + s * 0.25, 0.54, 0.016, 0.035, this.wood);
    }
    for (const [layer, n] of [[0, 3], [1, 2], [2, 1]]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const m = new THREE.Mesh(nut, nm);
      const x = cx + (i - (n - 1) / 2) * 0.153, z = cz + (j - (n - 1) / 2) * 0.153;
      m.position.set(x, base + 0.076 + layer * 0.109, z);
      P.add(m, { type: 'sphere', r: 0.075 }, { density: 260, friction: 0.9, restitution: 0.2, linearDamping: 0.5, angularDamping: 0.9, sound: 'wood' }, 'coconuts');
    }
    for (let i = 0; i < 6; i++) {
      const [px, pz] = this.palms[i * 2], x = px + 0.5 + r() * 0.3, z = pz + r() * 0.5;
      const m = new THREE.Mesh(nut, nm);
      m.position.set(x, islandHeight(x, z) + 0.08, z);
      P.add(m, { type: 'sphere', r: 0.075 }, { density: 260, friction: 0.9, linearDamping: 0.5, angularDamping: 0.9, sound: 'wood' }, 'loose');
    }
    const beach = new THREE.Mesh(new THREE.SphereGeometry(0.25, 32, 16), std({ map: ballTexture(), roughness: 0.35 }));
    beach.position.set(5.2, islandHeight(5.2, 5.4) + 0.26, 5.4);
    P.add(beach, { type: 'sphere', r: 0.25 }, { density: 1.6, restitution: 0.85, linearDamping: 0.4, angularDamping: 0.5, sound: 'ball' }, 'balls');
  }

  buildCrabs() {
    this.crabs = [[4.5, 4.4], [9.6, 3.6], [-1.8, 7.4], [-7.6, 6.0], [-12.4, -1.0], [-5.4, -9.2], [9.4, -3.4]].map(([x, z], i) => {
      const m = this.b.model(this.kit, 'crab', x, islandHeight(x, z), z, { yaw: i });
      return { mesh: m, x, z, home: [x, z], a: i * 1.3, tagged: 0, dead: false, turn: 0 };
    });
  }

  stars() {
    const S = [
      [LIGHT.x - LIGHT.r, this.lightBase + LIGHT.h * 0.6 + 0.15, LIGHT.z, true], // on the second turn of the spiral
      [this.lightTop.x + this.lightTop.dx * 1.15, this.lightTop.y + 0.02, this.lightTop.z + this.lightTop.dz * 1.15, true], // the leap from the top
      [...this.spotAbove('deck', 1.1, 0), true], [PIER.x1 + 0.9, 1.15, PIER.z - 0.2, true], [PIER.x0 + 2.5, PIER.y + 0.14, PIER.z, true],
      [CASTLE.x, islandHeight(CASTLE.x, CASTLE.z) + 0.16, CASTLE.z - 0.5, true], [HILL.x + 1.2, 0.15, HILL.z + 0.6], [LOG.x + this.logAxis.x * 1.9, 0.15, LOG.z + this.logAxis.z * 1.9],
      [6.0, 0.75, 0.95], [-1.7, 0.75, -8.25], [-9.0, 0.7, 2.7], [2.3, 0.15, -10.9], [11.6, 0.15, 5.7], [-12.5, 0.15, 0.4], [0.4, 0.15, 10.2], [-9.6, 0.15, 8.9],
      [10.8, 0.15, -8.2], [-10.8, 0.15, -6.2], [-0.2, 0.15, 2.8], [7.0, 0.15, 6.4],
    ];
    return S.map(([x, y, z, abs]) => new THREE.Vector3(x, abs ? y : Math.max(-0.05, islandHeight(x, z)) + y, z));
  }

  spotAbove(id, dx, dz) {
    const [x, y, z] = this.spots[id];
    return [x + dx, y + 0.14, z + dz];
  }

  /** Hunt items defined relative to a building or the terrain. */
  resolveSpot(def) {
    if (def.on) return this.spots[def.on];
    return [def.at[0], islandHeight(def.at[0], def.at[2]), def.at[2]];
  }

  // ───────────────────────── rules ─────────────────────────

  freshStats() {
    return { deck: false, plank: false, light: 0, pier: false, crabs: 0, surf: 0, log: false };
  }

  reset() {
    this.props.reset();
    for (const c of this.crabs) { c.dead = false; [c.x, c.z] = c.home; c.mesh.visible = true; c.mesh.scale.setScalar(1); }
  }

  fixedStep(dt, ground) {
    const g = this.game, s = g.stats, v = g.vehicle, body = v.sim.body;
    const t = body.translation(), lv = body.linvel(), m = v.spec.physics.mass;
    const hy = v.sim.halfExtents.y;

    // ── Sea: buoyancy, drag, spray ──
    const sub = Math.max(0, Math.min(1, (0 - (t.y - hy - 0.03)) / (hy * 2 + 0.05)));
    if (sub > 0) {
      const sp = Math.hypot(lv.x, lv.z);
      if (!this.wet && lv.y < -1) { g.audio.splash(0.8); this.spray(t, 26, 1.4); }
      this.wet = true;
      body.applyImpulse({ x: 0, y: m * 9.81 * 0.45 * sub * dt, z: 0 }, true);
      const k = Math.exp(-1.3 * sub * dt);
      body.setLinvel({ x: lv.x * k, y: lv.y * Math.exp(-2.5 * sub * dt), z: lv.z * k }, true);
      if (v.grounded) s.surf += sp * dt;
      if (sp > 1 && Math.random() < 0.35) this.spray(t, 1, 0.5 + sp * 0.1);
    } else this.wet = false;
    // Out of its depth: fish the car out where it last stood on dry land
    if (t.y < -0.62) {
      this.deep = (this.deep ?? 0) + dt;
      if (this.deep > 0.8) {
        this.deep = 0;
        g.ui.stunt('🌊 Too deep!', 0, '#0284c7');
        v.resetTo(this.lastDry);
        g.stunts.reset();
        g.cameraRig.snap(v);
        return;
      }
    } else this.deep = 0;
    this.dryTimer = (this.dryTimer ?? 0) - dt;
    if (this.dryTimer <= 0 && v.grounded === 4 && t.y > 0.18 && v.sim.up().y > 0.9 && Math.abs(v.speed) > 0.3) {
      this.dryTimer = 0.6;
      const f = v.sim.forward();
      const y = islandHeight(t.x, t.z);
      if (y > 0.1 && t.y - y < 0.3) this.lastDry = { position: new THREE.Vector3(t.x, y + 0.03, t.z), yaw: Math.atan2(-f.z, f.x) };
    }

    // ── Landmarks ──
    const tag = (name) => { for (const h of ground) if (g.physics.colliderTags.get(h)?.name === name) return true; return false; };
    if (tag('deck')) { s.deck = true; this.onShip = 3; }
    if (tag('plank')) this.onPlank = 1.5;
    if (this.onPlank > 0) {
      this.onPlank -= dt;
      if (t.y < this.shipY + 0.35 && !tag('plank')) { if (!s.plank) g.ui.stunt('🦈 Arrr!', 0, '#0f766e'); s.plank = true; this.onPlank = 0; }
    }
    if (tag('spiral')) s.light = Math.max(s.light, t.y - hy - this.lightBase);
    if (tag('pier')) this.fromPier = 2;
    this.fromPier = Math.max(0, (this.fromPier ?? 0) - dt);
    if (this.fromPier > 0 && t.x > PIER.x1 + 0.35 && t.y > 0.2 && v.grounded === 0) { if (!s.pier) g.ui.stunt('🌊 Cannonball!', 0, '#0ea5e9'); s.pier = true; }
    // Through the log from one end to the other
    const along = (t.x - LOG.x) * this.logAxis.x + (t.z - LOG.z) * this.logAxis.z;
    const side = Math.abs((t.x - LOG.x) * this.logAxis.z - (t.z - LOG.z) * this.logAxis.x);
    const inLog = side < 0.3 && Math.abs(along) < LOG.len / 2 && t.y < this.spots.log[1] + LOG.r * 1.5;
    if (inLog) this.logFrom ??= Math.sign(along);
    else if (this.logFrom) {
      if (side < 0.5 && Math.sign(along) === -this.logFrom) { if (!s.log) g.ui.stunt('🪵 Log flume!', 0, '#92400e'); s.log = true; }
      this.logFrom = undefined;
    }
  }

  spray(t, n, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.game.effects.particles.emit(_v.set(t.x + Math.cos(a) * 0.15, 0.03, t.z + Math.sin(a) * 0.15), { x: Math.cos(a) * power * 0.6, y: power * (0.8 + Math.random()), z: Math.sin(a) * power * 0.6 },
        { color: [0.85, 0.96, 1], alpha: 0.7, size: 0.035, life: 0.6, grow: 0.5, gravity: 6 });
    }
  }

  checkStats() {}

  update(dt, elapsed) {
    const g = this.game, car = g.vehicle.root.position;
    this.seaTex.offset.set(elapsed * 0.012, elapsed * 0.018);
    this.sea.position.y = Math.sin(elapsed * 0.9) * 0.018;
    this.beam.rotation.y = elapsed * 0.7;
    this.sun.target.position.copy(car);
    this.sun.position.copy(car).add(this.sunOffset);
    if (g.state === 'drive') this.updateCrabs(dt, elapsed, car);
  }

  updateCrabs(dt, elapsed, car) {
    const g = this.game;
    for (const c of this.crabs) {
      if (c.dead) {
        c.tagged -= dt;
        c.mesh.position.y += dt * 1.4;
        c.mesh.rotation.y += dt * 16;
        c.mesh.scale.setScalar(Math.max(0.01, c.tagged / 0.6));
        if (c.tagged <= 0) c.mesh.visible = false;
        continue;
      }
      const dx = c.x - car.x, dz = c.z - car.z, d = Math.hypot(dx, dz);
      let sp = 0.25;
      if (d < 2.6) { c.a = Math.atan2(dz, dx) + Math.sin(elapsed * 2.2 + c.home[0]) * 0.8; sp = 1.7; }
      else if ((c.turn -= dt) < 0) { c.turn = 1 + Math.random() * 2; c.a = Math.random() < 0.4 ? Math.atan2(c.home[1] - c.z, c.home[0] - c.x) : Math.random() * 6.3; }
      const nx = c.x + Math.cos(c.a) * sp * dt, nz = c.z + Math.sin(c.a) * sp * dt, h = islandHeight(nx, nz);
      if (h > 0.03 && h < 0.9) { c.x = nx; c.z = nz; } else c.a += 2.2 * dt * 3;
      c.mesh.position.set(c.x, islandHeight(c.x, c.z) + Math.abs(Math.sin(elapsed * sp * 14)) * 0.012, c.z);
      c.mesh.rotation.y = -c.a; // crabs run sideways
      if (d < g.carRadius + 0.1 && Math.abs(car.y - c.mesh.position.y) < 0.3) {
        c.dead = true;
        c.tagged = 0.6;
        g.stats.crabs++;
        g.addScore(200);
        g.audio.stunt();
        g.ui.stunt('🦀 Tagged!', 200, '#ef4444');
      }
    }
  }

  /** The minimap shows the real coastline, rendered once. */
  renderMap() {
    const c = document.createElement('canvas');
    const k = 6;
    c.width = HALF.x * 2 * k; c.height = HALF.z * 2 * k;
    const ctx = c.getContext('2d');
    for (let j = 0; j < c.height; j += 3) for (let i = 0; i < c.width; i += 3) {
      const x = i / k - HALF.x, z = j / k - HALF.z, h = islandHeight(x, z);
      if (h < -0.05) continue;
      ctx.fillStyle = { default: '#c79a5e', grass: '#6fa03f', wetsand: '#d9b679', beach: '#f0d08d' }[this.zone(x, z, h)];
      ctx.fillRect(i, j, 3, 3);
    }
    return c;
  }

  drawMap(ctx, X, Z, s) {
    ctx.drawImage(this.mapImage, X(-HALF.x), Z(-HALF.z), HALF.x * 2 * s, HALF.z * 2 * s);
    const icon = (e, x, z) => ctx.fillText(e, X(x), Z(z));
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    icon('🏴‍☠️', SHIP.x, SHIP.z); icon('🗼', LIGHT.x, LIGHT.z); icon('🏰', CASTLE.x, CASTLE.z);
    ctx.fillStyle = '#8a5a33';
    ctx.fillRect(X(PIER.x0 - 1.7), Z(PIER.z - PIER.w / 2), (PIER.x1 - PIER.x0 + 1.7) * s, PIER.w * s);
    ctx.fillStyle = '#ef4444';
    for (const c of this.crabs) if (!c.dead) { ctx.beginPath(); ctx.arc(X(c.x), Z(c.z), 2.2, 0, Math.PI * 2); ctx.fill(); }
  }
}

function plankTexture() {
  return T.canvasTexture('island-planks', 256, 256, (ctx, w, h) => {
    const r = T.rand(44);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = ['#a47a4b', '#94693d', '#b08656', '#9c7243'][i % 4];
      ctx.fillRect(0, i * 32, w, 32);
      for (let k = 0; k < 8; k++) { ctx.fillStyle = `rgba(60,35,12,${r() * 0.2})`; ctx.fillRect(0, i * 32 + r() * 32, w, 1.5); }
      ctx.fillStyle = 'rgba(40,22,8,0.6)';
      ctx.fillRect(0, i * 32, w, 2.5);
    }
  });
}

function ballTexture() {
  return T.canvasTexture('island-ball', 256, 64, (ctx, w, h) => {
    ['#ef4444', '#ffffff', '#3b82f6', '#ffffff', '#facc15', '#ffffff'].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect((i * w) / 6, 0, w / 6 + 1, h); });
  });
}
