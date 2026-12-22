import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadKit } from '../world/ModelKit.js';
import { Builder, blobShape } from '../world/Builder.js';
import { PropSet } from '../world/Props.js';
import * as T from '../world/textures.js';
import { STAR_MISSION, COMMON_MISSIONS } from '../gameplay/Missions.js';

const _v = new THREE.Vector3();
const std = (o) => new THREE.MeshStandardMaterial(o);
export const KITCHEN = { x0: -6, x1: 6, z0: -4.5, z1: 4.5, h: 2.8 };
const TOP = 0.9; // counter height
const DEPTH = 0.82; // deep enough for a car to pass in front of the appliances
const ISLAND = { x: 0, z: 0, w: 2.4, d: 1.0, h: 0.8 };
const TABLE = { x: 3.05, z: 0, w: 2.0, d: 1.4, h: 0.6 };
const HOLE = { z: 2.4, w: 0.66, h: 0.44 }; // the mouse's front door in the west wall
const DEN = { x0: -7.8, z0: 1.5, z1: 3.3, h: 0.95 };
const FLOUR = { x: -2.7, z: 2.6, r: 1.15 };
const MILK = { x: 0.9, z: 2.75, r: 1.0 };

const MISSIONS = [
  { id: 'counter', icon: '🍳', title: 'Counter Cruiser', desc: 'Drive up the long ramp onto the worktop', reward: 500, progress: ({ stats }) => (stats.counter ? 1 : 0) },
  { id: 'hob', icon: '🔥', title: 'Too Hot to Handle', desc: 'Drive across the glowing hob', reward: 700, progress: ({ stats }) => (stats.hob ? 1 : 0) },
  { id: 'gap', icon: '🫖', title: 'Mind the Gap', desc: 'Jump from the island to the dining table', reward: 1000, progress: ({ stats }) => (stats.gap ? 1 : 0) },
  { id: 'cereal', icon: '🥣', title: 'Cereal Killer', desc: 'Crash through all 6 cereal boxes', reward: 600,
    progress: ({ props }) => props.countDisplaced('cereal', 0.15) / 6, label: ({ props }) => `${props.countDisplaced('cereal', 0.15)}/6` },
  { id: 'cups', icon: '🥤', title: 'Paper Cup Panic', desc: 'Smash the paper cup pyramid', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('cups', 0.12) / 12), label: ({ props }) => `${Math.min(12, props.countDisplaced('cups', 0.12))}/12` },
  { id: 'sugar', icon: '🧊', title: 'Sugar Rush', desc: 'Drive through the sugar-cube wall', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('sugar', 0.08) / 14) },
  { id: 'fruit', icon: '🍎', title: 'Fruit Salad', desc: 'Knock 6 pieces of fruit off the island', reward: 800,
    progress: ({ props }) => Math.min(1, props.countBelow('fruit', 0.6) / 6), label: ({ props }) => `${Math.min(6, props.countBelow('fruit', 0.6))}/6` },
  { id: 'milk', icon: '🥛', title: 'Spilt Milk', desc: 'Drift for 1 second in total in the milk puddle', reward: 600,
    progress: ({ stats }) => Math.min(1, stats.milkDrift), label: ({ stats }) => `${stats.milkDrift.toFixed(1)} s` },
  { id: 'flour', icon: '🌾', title: 'Flour Power', desc: 'Drive 15 m through the spilled flour', reward: 500,
    progress: ({ stats }) => Math.min(1, stats.flour / 15), label: ({ stats }) => `${Math.floor(stats.flour)} m` },
  { id: 'den', icon: '🐭', title: 'Mouse House', desc: 'Visit the mouse behind the wall', reward: 700, progress: ({ stats }) => (stats.den ? 1 : 0) },
];

/** A real-size kitchen: worktops to climb, spills to slide on, a mouse hole to explore. */
export class KitchenLevel {
  static id = 'kitchen';
  static kind = 'explore';
  static label = 'Kitchen';
  static icon = '🍳';
  static blurb = 'Climb the worktop, jump the table, slide on spilt milk.';

  constructor(game) {
    this.game = game;
    this.id = KitchenLevel.id;
    this.bounds = { minX: DEN.x0, maxX: KITCHEN.x1, minZ: KITCHEN.z0, maxZ: KITCHEN.z1, maxY: KITCHEN.h };
    this.missions = [STAR_MISSION, ...MISSIONS, ...COMMON_MISSIONS];
    this.cameraFar = 60;
    this.mapFloor = 'rgba(203,213,225,0.45)';
  }

  async build(onProgress) {
    const { scene, physics } = this.game;
    onProgress(0.1, 'Heating the oven…');
    this.setupLighting();
    this.kit = await loadKit('scenery');
    const B = (this.b = new Builder(scene, physics, 'kitchen'));
    this.m = {
      white: std({ color: '#f8fafc', roughness: 0.45 }), cabinet: std({ color: '#3f7d78', roughness: 0.55 }), cabinet2: std({ color: '#356b67', roughness: 0.55 }),
      top: std({ map: marbleTexture(), roughness: 0.25 }), wood: std({ map: boardTexture(), roughness: 0.6 }), metal: std({ color: '#b6bec8', metalness: 0.85, roughness: 0.28 }),
      dark: std({ color: '#16181d', roughness: 0.25, metalness: 0.2 }), trim: std({ color: '#ffffff', roughness: 0.5 }), ramp: std({ map: T.stripeTexture('#facc15', '#1f2937', 'ramp'), roughness: 0.5 }),
    };
    this.buildShell();
    this.buildCounters();
    this.buildIslandAndTable();
    this.buildPantry();
    this.buildDen();
    this.buildFloorStuff();
    onProgress(0.6, 'Setting the table…');
    this.props = new PropSet(scene, physics, 'kitchen-props');
    this.buildProps();
    this.mapShapes = B.mapShapes;
    this.spawn = { position: new THREE.Vector3(-3.6, 0, -1.9), yaw: 0 };
    this.starSpots = STARS.map((p) => new THREE.Vector3(...p));
  }

  setupLighting() {
    const { scene, renderer } = this.game;
    scene.background = new THREE.Color('#dfeefa');
    scene.fog = null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environmentIntensity = 0.34;
    scene.add(new THREE.HemisphereLight('#f3f8ff', '#a58a6a', 0.45));
    const sun = new THREE.DirectionalLight('#fff0d4', 2.4);
    sun.position.set(-2, 9, -5);
    sun.castShadow = true;
    const c = sun.shadow.camera;
    c.left = -8.3; c.right = 6.8; c.top = 6.5; c.bottom = -6.5; c.near = 1; c.far = 22;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.015;
    scene.add(sun, sun.target);
    this.sun = sun;
    const lamp = new THREE.PointLight('#ffe3b0', 5, 9, 1.4);
    lamp.position.set(1.6, 2.1, 0);
    scene.add(lamp);
  }

  // ───────────────────────── architecture ─────────────────────────

  buildShell() {
    const { b, m } = this;
    const K = KITCHEN, W = K.x1 - K.x0, D = K.z1 - K.z0, P = this.game.physics;
    const floorTex = tileTexture();
    floorTex.repeat.set(W / 1.2, D / 1.2);
    const floor = b.mesh(new THREE.PlaneGeometry(W, D), std({ map: floorTex, roughness: 0.3 }), { cast: false });
    floor.rotation.x = -Math.PI / 2;
    P.staticBox(-1, -0.25, 0, W + 6, 0.5, D + 2, { friction: 0.95, tag: { name: 'floor', surface: 'tiles' } });
    const wall = std({ color: '#fdf3df', roughness: 0.9 });
    const tileMat = std({ map: splashTexture(), roughness: 0.25 });
    const plane = (w, h, x, y, z, ry, mat) => { const q = b.mesh(new THREE.PlaneGeometry(w, h), mat, { cast: false }); q.position.set(x, y, z); q.rotation.y = ry; return q; };
    plane(W, K.h, 0, K.h / 2, K.z0, 0, wall);
    plane(W, K.h, 0, K.h / 2, K.z1, Math.PI, wall);
    plane(D, K.h, K.x1, K.h / 2, 0, -Math.PI / 2, wall);
    // Splashback
    const sb = splashTexture();
    sb.repeat.set(10, 0.6);
    plane(10.2, 0.6, 0.9, TOP + 0.3, K.z0 + 0.005, 0, tileMat);
    // West wall is cut out around the mouse hole
    const hz0 = HOLE.z - HOLE.w / 2, hz1 = HOLE.z + HOLE.w / 2;
    plane(hz0 - K.z0, K.h, K.x0, K.h / 2, (K.z0 + hz0) / 2, Math.PI / 2, wall);
    plane(K.z1 - hz1, K.h, K.x0, K.h / 2, (hz1 + K.z1) / 2, Math.PI / 2, wall);
    plane(HOLE.w, K.h - HOLE.h, K.x0, (K.h + HOLE.h) / 2, HOLE.z, Math.PI / 2, wall);
    const t = 0.5, o = { restitution: 0.3, tag: { name: 'wall' } };
    P.staticBox(0, K.h / 2, K.z0 - t / 2, W + 2, K.h, t, o);
    P.staticBox(0, K.h / 2, K.z1 + t / 2, W + 2, K.h, t, o);
    P.staticBox(K.x1 + t / 2, K.h / 2, 0, t, K.h, D + 2, o);
    P.staticBox(K.x0 - 0.05, K.h / 2, (K.z0 + hz0) / 2, 0.1, K.h, hz0 - K.z0, o);
    P.staticBox(K.x0 - 0.05, K.h / 2, (hz1 + K.z1) / 2, 0.1, K.h, K.z1 - hz1, o);
    P.staticBox(K.x0 - 0.05, (K.h + HOLE.h) / 2, HOLE.z, 0.1, K.h - HOLE.h, HOLE.w, o);
    P.staticBox(0, K.h + t / 2, 0, W + 2, t, D + 2);
    const ceil = b.mesh(new THREE.PlaneGeometry(W, D), std({ color: '#fffdf7', roughness: 1 }), { cast: false });
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = K.h;
    // Skirting
    for (const [cx, cz, sx, sz] of [[0, K.z1 - 0.01, W, 0.02], [K.x1 - 0.01, 0, 0.02, D], [K.x0 + 0.01, (K.z0 + hz0) / 2, 0.02, hz0 - K.z0], [K.x0 + 0.01, (hz1 + K.z1) / 2, 0.02, K.z1 - hz1]]) {
      b.box(cx, 0.05, cz, sx, 0.1, sz, m.trim, { restitution: 0.3 });
    }
    // Window over the sink
    const glass = plane(1.9, 1.05, 0.4, 1.95, K.z0 + 0.01, 0, new THREE.MeshBasicMaterial({ map: T.skyTexture() }));
    glass.receiveShadow = false;
    for (const [dx, dy, sx, sy] of [[0, 0.55, 2.02, 0.07], [0, -0.55, 2.1, 0.07], [-0.97, 0, 0.07, 1.1], [0.97, 0, 0.07, 1.1], [0, 0, 0.04, 1.1]]) b.box(0.4 + dx, 1.95 + dy, K.z0 + 0.03, sx, sy, 0.06, m.trim, { collide: false });
    // Garden door + mat
    b.box(-2.2, 1.05, K.z1 - 0.025, 0.95, 2.1, 0.05, std({ color: '#c2703d', roughness: 0.6 }), { collide: false });
    const pane = plane(0.6, 0.8, -2.2, 1.55, K.z1 - 0.055, Math.PI, new THREE.MeshBasicMaterial({ map: T.skyTexture() }));
    pane.receiveShadow = false;
    b.patch(new THREE.PlaneGeometry(1.0, 0.55), -2.2, 4.0, std({ map: T.fabricTexture('#7c4a2d', 'mat'), roughness: 1 }));
    // Pendant lamps over the island
    for (const x of [-0.6, 0.6]) {
      b.cylinder(x, 2.45, 0, 0.006, 0.7, m.dark, { collide: false, seg: 6 });
      const s = b.mesh(new THREE.ConeGeometry(0.2, 0.2, 24, 1, true), std({ color: '#f59e0b', side: THREE.DoubleSide, roughness: 0.4 }));
      s.position.set(x, 2.08, 0);
      const bulb = b.mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff3c4' }), { cast: false });
      bulb.position.set(x, 2.02, 0);
    }
  }

  buildCounters() {
    const { b, m, kit } = this;
    const K = KITCHEN;
    const tag = { name: 'counter' };
    // North run and the east return, with cupboard doors
    const run = (x0, x1, z0, z1, alongX) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      b.box(cx, (TOP - 0.04) / 2, cz, x1 - x0 - (alongX ? 0 : 0.06), TOP - 0.04, z1 - z0 - (alongX ? 0.06 : 0), m.cabinet, { map: '#3f7d78' });
      b.box(cx, TOP - 0.02, cz, x1 - x0, 0.04, z1 - z0, m.top, { friction: 0.9, tag });
      const n = Math.round((alongX ? x1 - x0 : z1 - z0) / 0.62);
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const px = alongX ? x0 + (x1 - x0) * u : x0 + 0.022, pz = alongX ? z1 - 0.022 : z0 + (z1 - z0) * u;
        const w = (alongX ? x1 - x0 : z1 - z0) / n - 0.05;
        b.box(px, 0.46, pz, alongX ? w : 0.02, 0.68, alongX ? 0.02 : w, m.cabinet2, { collide: false });
        b.box(px + (alongX ? w * 0.36 : -0.02), 0.68, pz + (alongX ? 0.02 : w * 0.36), 0.02, 0.12, 0.02, m.metal, { collide: false });
      }
    };
    run(-4.2, K.x1 - DEPTH, K.z0, K.z0 + DEPTH, true);
    run(K.x1 - DEPTH, K.x1, K.z0, -0.5, false);
    // Fridge in the north-west corner (with a gap behind it…)
    b.box(-4.8, 0.95, -4.12, 0.72, 1.9, 0.72, std({ color: '#e2e8f0', metalness: 0.35, roughness: 0.3 }), { map: '#e2e8f0' });
    b.box(-4.8, 1.2, -3.755, 0.68, 0.015, 0.02, m.dark, { collide: false });
    for (const y of [1.05, 1.4]) b.box(-4.52, y, -3.74, 0.03, 0.22, 0.03, m.metal, { collide: false });
    ['#ef4444', '#facc15', '#22c55e', '#3b82f6'].forEach((c, i) => b.box(-5.0 + (i % 2) * 0.17 + i * 0.03, 1.45 + (i * 0.37 % 0.3), -3.75, 0.07, 0.07, 0.02, std({ color: c }), { collide: false }));
    // Long ramp: a serving board from the floor to the east worktop
    b.plank(new THREE.Vector3(5.67, 0, 3.1), new THREE.Vector3(5.67, TOP, -0.48), 0.6, 0.03, m.wood);
    b.box(5.67, 0.2, 0.9, 0.5, 0.4, 0.28, std({ map: T.bookSpinesTexture(12), roughness: 0.7 }));
    // Sink: a steel tray level with the worktop, slippery with suds
    b.box(0.4, TOP + 0.003, -4.16, 0.95, 0.006, 0.46, m.metal, { tag: { name: 'sink', surface: 'milk' } });
    b.model(kit, 'tap', 0.4, TOP, -4.43, { yaw: -Math.PI / 2, scale: 1.1 });
    const foam = new THREE.SphereGeometry(1, 10, 8), fm = std({ color: '#ffffff', roughness: 0.2, transparent: true, opacity: 0.85 });
    const r = T.rand(8);
    b.instances(foam, fm, Array.from({ length: 44 }, () => [0.4 + (r() - 0.5) * 0.85, TOP + 0.01, -4.16 + (r() - 0.5) * 0.38, 0.012 + r() * 0.03])).castShadow = false;
    // Hob with four glowing rings
    this.hob = { x0: 2.25, x1: 3.05, z0: -4.35, z1: -3.85 };
    b.box(2.65, TOP + 0.003, -4.1, 0.8, 0.006, 0.5, m.dark);
    this.rings = [];
    for (const [x, z, s] of [[2.45, -4.23, 0.07], [2.85, -4.23, 0.09], [2.45, -3.97, 0.09], [2.85, -3.97, 0.07]]) {
      for (const k of [1, 0.6]) {
        const q = b.mesh(new THREE.TorusGeometry(s * k, 0.006, 6, 32), std({ color: '#5b1206', emissive: '#ff3b0a', emissiveIntensity: 2 }), { cast: false });
        q.rotation.x = Math.PI / 2;
        q.position.set(x, TOP + 0.008, z);
        this.rings.push(q);
      }
    }
    // Appliances against the wall leave a driving lane along the front edge
    const put = (id, x, z, yaw, w, h, d, scale = 1) => {
      b.model(kit, id, x, TOP, z, { yaw, scale });
      this.game.physics.staticBox(x, TOP + h / 2, z, w, h, d);
    };
    put('toaster', -3.6, -4.34, 0, 0.34, 0.22, 0.2);
    put('kettle', -2.7, -4.33, 0.6, 0.24, 0.22, 0.24);
    put('mixer', -1.5, -4.33, 0, 0.38, 0.4, 0.2);
    put('pot', 1.45, -4.33, 0, 0.27, 0.22, 0.27);
    put('pot', 5.86, -2.2, 0, 0.22, 0.18, 0.22, 0.8);
    b.model(kit, 'pan', 4.35, TOP, -4.35, { yaw: 0.05, scale: 0.8 });
    this.game.physics.staticCylinder(4.35, TOP + 0.02, -4.35, 0.13, 0.04);
    // Wall cupboards
    for (const x of [-3.7, -2.9, -2.1, 2.3, 3.1, 3.9, 4.7]) {
      b.box(x, 1.95, -4.33, 0.76, 0.75, 0.34, m.cabinet, { collide: false });
      b.box(x + 0.28, 1.72, -4.15, 0.02, 0.12, 0.02, m.metal, { collide: false });
    }
  }

  buildIslandAndTable() {
    const { b, m } = this;
    const I = ISLAND, D = TABLE;
    b.box(I.x, (I.h - 0.05) / 2, I.z, I.w - 0.16, I.h - 0.05, I.d - 0.16, m.cabinet, { map: '#3f7d78' });
    b.box(I.x, I.h - 0.025, I.z, I.w, 0.05, I.d, m.wood, { friction: 0.95, tag: { name: 'island' } });
    // Run-up from the west, a full-throttle lane to the gap in the east
    b.plank(new THREE.Vector3(-4.4, 0, 0), new THREE.Vector3(I.x - I.w / 2 + 0.01, I.h, 0), 0.62, 0.03, m.ramp);
    for (const t of [0.4, 0.75]) b.box(-4.4 + 3.2 * t, I.h * t / 2 - 0.02, 0, 0.05, I.h * t - 0.04, 0.5, m.wood);
    b.wedge(I.x + I.w / 2 - 0.2, 0, 0.4, 0.62, 0.07, 0, m.ramp, I.h);
    // Dining table, lower than the island so the jump works
    b.box(D.x, D.h - 0.025, D.z, D.w, 0.05, D.d, m.wood, { friction: 0.95, tag: { name: 'table' }, map: '#b9824f' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(D.x + sx * (D.w / 2 - 0.07), (D.h - 0.05) / 2, D.z + sz * (D.d / 2 - 0.07), 0.07, D.h - 0.05, 0.07, m.wood);
    const runner = b.mesh(new THREE.BoxGeometry(D.w - 0.1, 0.004, 0.42), std({ map: T.fabricTexture('#dc2626', 'runner'), roughness: 1 }), { cast: false });
    runner.position.set(D.x, D.h + 0.002, D.z);
    // Stools
    for (const [x, z] of [[2.6, 1.15], [3.8, 1.2], [2.7, -1.2], [3.8, -1.15], [-0.6, 1.05], [0.6, 1.05]]) {
      b.cylinder(x, 0.43, z, 0.17, 0.05, std({ color: '#f59e0b', roughness: 0.5 }), { map: '#f59e0b' });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + x;
        b.cylinder(x + Math.cos(a) * 0.12, 0.2, z + Math.sin(a) * 0.12, 0.014, 0.4, m.metal, { seg: 8 });
      }
    }
  }

  buildPantry() {
    const { b, m } = this;
    const x0 = 1.9, x1 = 4.5, z = 4.27;
    // Open shelves; the lowest one starts at 0.45 m so cars fit underneath
    for (const y of [0.47, 0.95, 1.4]) b.box((x0 + x1) / 2, y, z, x1 - x0, 0.035, 0.42, m.wood);
    for (const x of [x0, x1]) b.box(x, 0.75, z, 0.05, 1.5, 0.42, m.wood, { map: '#b9824f' });
    const jar = new THREE.CylinderGeometry(0.06, 0.06, 0.17, 16), lid = new THREE.CylinderGeometry(0.062, 0.062, 0.03, 16);
    const fills = ['#b91c1c', '#d97706', '#65a30d', '#7c2d12', '#facc15', '#9333ea'].map((c) => std({ color: c, roughness: 0.2 }));
    const jars = fills.map(() => []), lids = [];
    for (let s = 0; s < 3; s++) for (let i = 0; i < 13; i++) {
      if ((i + s * 2) % 6 === 5) continue;
      const x = x0 + 0.16 + i * 0.19, y = [0.47, 0.95, 1.4][s] + 0.018;
      jars[(i * 5 + s) % 6].push([x, y + 0.085, z]);
      lids.push([x, y + 0.185, z]);
    }
    fills.forEach((f, i) => b.instances(jar, f, jars[i]));
    b.instances(lid, m.metal, lids);
  }

  /** The mouse's home behind the west wall. */
  buildDen() {
    const { b, m, kit } = this;
    const X0 = DEN.x0, X1 = KITCHEN.x0 - 0.02, W = X1 - X0, D = DEN.z1 - DEN.z0, cz = (DEN.z0 + DEN.z1) / 2;
    const paper = std({ color: '#c98f6b', roughness: 1, side: THREE.DoubleSide });
    const floor = b.patch(new THREE.PlaneGeometry(W, D), (X0 + X1) / 2, cz, std({ map: boardTexture(), roughness: 0.8 }), null, 0.002);
    floor.receiveShadow = true;
    b.box(X0 - 0.03, DEN.h / 2, cz, 0.06, DEN.h, D, paper);
    b.box((X0 + X1) / 2, DEN.h / 2, DEN.z0 - 0.03, W, DEN.h, 0.06, paper);
    b.box((X0 + X1) / 2, DEN.h / 2, DEN.z1 + 0.03, W, DEN.h, 0.06, paper);
    b.box((X0 + X1) / 2, DEN.h + 0.03, cz, W, 0.06, D + 0.1, paper);
    // Skirting-board arch around the door
    const arch = new THREE.Shape();
    const w = HOLE.w / 2, h = HOLE.h;
    arch.moveTo(-w - 0.09, 0); arch.lineTo(-w - 0.09, h + 0.1); arch.lineTo(w + 0.09, h + 0.1); arch.lineTo(w + 0.09, 0); arch.lineTo(w, 0); arch.lineTo(w, h * 0.55);
    arch.absellipse(0, h * 0.55, w, h * 0.45, 0, Math.PI, false);
    arch.lineTo(-w, 0);
    const frame = b.mesh(new THREE.ExtrudeGeometry(arch, { depth: 0.05, bevelEnabled: false, curveSegments: 20 }), m.trim);
    frame.rotation.y = Math.PI / 2;
    frame.position.set(X1, 0, HOLE.z);
    // Matchbox bed, cotton-reel table, a warm bulb and the owner
    b.box(-7.35, 0.05, 1.75, 0.42, 0.1, 0.24, std({ color: '#dc2626' }));
    b.box(-7.35, 0.11, 1.75, 0.36, 0.05, 0.2, std({ map: T.fabricTexture('#fde68a', 'mousebed') }), { collide: false });
    b.cylinder(-6.5, 0.06, 3.1, 0.07, 0.12, std({ color: '#60a5fa' }));
    const bulb = b.mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffe7a3' }), { cast: false });
    bulb.position.set(-6.95, DEN.h - 0.08, cz);
    const light = new THREE.PointLight('#ffc873', 1.6, 3, 1.5);
    light.position.set(-6.95, DEN.h - 0.18, cz);
    this.b.group.add(light);
    this.mouse = mouseModel();
    this.mouse.position.set(-7.45, 0, 3.0);
    this.mouse.rotation.y = -0.7;
    b.group.add(this.mouse);
    b.mapShapes.push({ type: 'rect', x: (X0 + X1) / 2, z: cz, w: W, d: D, color: '#c98f6b' });
  }

  buildFloorStuff() {
    const { b, m, kit } = this;
    // Toppled flour bag and its drift of flour
    b.patch(blobShape(FLOUR.r * 1.06, 2), FLOUR.x, FLOUR.z, std({ color: '#f6e7c8', roughness: 1 }), 'flour');
    b.box(FLOUR.x - 1.05, 0.12, FLOUR.z + 0.55, 0.42, 0.24, 0.28, std({ color: '#d8b98a', roughness: 1 }), { rotation: new THREE.Euler(0, 0.6, 0) });
    b.mapShapes.push({ type: 'circle', x: FLOUR.x, z: FLOUR.z, r: FLOUR.r, color: '#ffffff' });
    // Milk carton on its side
    b.patch(blobShape(MILK.r * 1.06, 5), MILK.x, MILK.z, std({ color: '#dcebff', roughness: 0.05, metalness: 0.05 }), 'milk');
    b.box(MILK.x + 0.95, 0.09, MILK.z - 0.55, 0.34, 0.18, 0.18, std({ color: '#2563eb', roughness: 0.4 }), { rotation: new THREE.Euler(0, 0.6, 0) });
    b.mapShapes.push({ type: 'circle', x: MILK.x, z: MILK.z, r: MILK.r, color: '#e0f2fe' });
    // Dog corner
    // The basket is open towards the room so a car can climb in
    b.cylinder(-5.15, 0.012, 3.6, 0.55, 0.03, std({ map: T.fabricTexture('#6d4c8c', 'dogbed'), roughness: 1 }), { collide: false, seg: 32, map: '#6d4c8c' });
    const rim = b.mesh(new THREE.TorusGeometry(0.52, 0.09, 12, 36, Math.PI * 1.5), std({ map: T.fabricTexture('#8b66ad', 'dogrim'), roughness: 1 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(-5.15, 0.07, 3.6);
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 1.5, x = -5.15 + Math.cos(a) * 0.52, z = 3.6 + Math.sin(a) * 0.52;
      this.game.physics.staticCylinder(x, 0.08, z, 0.09, 0.16, { friction: 0.4 });
      if (i % 12 === 0) { // rounded ends
        const cap = b.mesh(new THREE.SphereGeometry(0.09, 14, 10), rim.material);
        cap.position.set(x, 0.07, z);
      }
    }
    b.model(kit, 'dogbowl', -4.15, 0, 4.1);
    this.game.physics.staticCylinder(-4.15, 0.04, 4.1, 0.16, 0.08);
    // Chopping-board kickers
    b.wedge(-1.4, -2.4, 0.9, 0.7, 0.24, 0, m.ramp);
    b.wedge(4.7, 2.6, 0.9, 0.7, 0.26, Math.PI, m.ramp);
    b.wedge(-4.4, 1.35, 0.8, 0.7, 0.2, -Math.PI / 2, m.ramp);
  }

  buildProps() {
    const P = this.props, { kit } = this;
    // Cereal boxes in a tempting row
    const names = [['CRUNCH', '#dc2626'], ['HOOPS', '#f59e0b'], ['FLAKES', '#2563eb'], ['CHOCO', '#7c2d12'], ['STARS', '#7c3aed'], ['OATIES', '#15803d']];
    names.forEach(([n, c], i) => {
      const face = std({ map: cerealTexture(n, c), roughness: 0.6 }), side = std({ color: c, roughness: 0.6 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.23), [face, face, side, side, side, side]);
      box.position.set(1.0 + i * 0.22, 0.171, -2.6);
      P.add(box, { type: 'box', size: [0.07, 0.34, 0.23] }, { density: 70, friction: 1.1, sound: 'cardboard' }, 'cereal');
    });
    // Paper cup pyramid
    const cupMat = std({ color: '#f8fafc', roughness: 0.7, side: THREE.DoubleSide }), band = std({ color: '#0ea5e9', roughness: 0.6 });
    const cg = new THREE.CylinderGeometry(0.03, 0.042, 0.11, 18), bg = new THREE.CylinderGeometry(0.0365, 0.0395, 0.03, 18, 1, true);
    for (let row = 0; row < 5; row++) for (let k = 0; k < 5 - row; k++) {
      const cup = new THREE.Group();
      cup.add(new THREE.Mesh(cg, cupMat), new THREE.Mesh(bg, band));
      cup.position.set(-0.4, 0.056 + row * 0.112, 3.75 + (k - (4 - row) / 2) * 0.095);
      P.add(cup, { type: 'cylinder', r: 0.04, h: 0.11 }, { density: 45, friction: 0.5, restitution: 0.2, sound: 'cardboard' }, 'cups');
    }
    // Sugar-cube wall
    const sg = new THREE.BoxGeometry(0.075, 0.075, 0.075), sm = std({ color: '#ffffff', roughness: 0.85 });
    for (let row = 0; row < 4; row++) for (let k = 0; k < 7; k++) {
      const s = new THREE.Mesh(sg, sm);
      s.position.set(-3.0, 0.038 + row * 0.0755, -2.55 + (k - 3) * 0.078 + (row % 2) * 0.02);
      P.add(s, { type: 'box', size: [0.075, 0.075, 0.075] }, { density: 300, friction: 0.6, sound: 'click' }, 'sugar');
    }
    // Fruit rolling around on the island
    const fruit = [['apple', 0.28, 0.25], ['orange', 0.42, 0.3], ['apple', 0.55, 0.22], ['orange', 0.2, -0.3], ['apple', 0.36, -0.26], ['orange', 0.52, -0.32], ['apple', 0.68, -0.25], ['orange', 0.7, 0.32]];
    for (const [id, x, z] of fruit) {
      const g = new THREE.Group();
      const f = kit.get(id);
      f.position.y = -0.04;
      f.scale.setScalar(1.15);
      g.add(f);
      g.position.set(x, ISLAND.h + 0.047, z);
      P.add(g, { type: 'sphere', r: 0.046 }, { density: 420, friction: 0.7, restitution: 0.3, linearDamping: 0.5, angularDamping: 1.2, sound: 'ball' }, 'fruit');
    }
    const banana = new THREE.Group();
    banana.add(kit.get('banana'));
    banana.position.set(1.8, 0.02, 1.9);
    P.add(banana, { type: 'box', size: [0.2, 0.04, 0.04], offset: [0, 0.02, 0] }, { density: 300, friction: 0.15, lowFriction: true, sound: 'soft' }, 'banana');
    // Tins on the worktop
    ['#dc2626', '#16a34a', '#f59e0b'].forEach((c, i) => {
      const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.11, 20), [std({ color: c, metalness: 0.4, roughness: 0.4 }), this.m.metal, this.m.metal]);
      tin.position.set(5.6 + (i - 1) * 0.11, TOP + 0.056, -3.2 + (i % 2) * 0.1);
      P.add(tin, { type: 'cylinder', r: 0.037, h: 0.11 }, { density: 350, restitution: 0.2, sound: 'can' }, 'tins');
    });
    // Dog's tennis ball
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), std({ color: '#d9f99d', roughness: 0.95 }));
    ball.position.set(-4.3, 0.036, 2.9);
    P.add(ball, { type: 'sphere', r: 0.035 }, { density: 370, restitution: 0.75, linearDamping: 0.15, angularDamping: 0.3, ccd: true, sound: 'ball' }, 'balls');
  }

  // ───────────────────────── rules ─────────────────────────

  freshStats() {
    return { counter: false, hob: false, gap: false, milkDrift: 0, flour: 0, den: false };
  }

  reset() {
    this.props.reset();
    this.onCarReset();
  }

  onCarReset() {
    this.jumpFrom = 0;
  }

  fixedStep(dt) {
    const g = this.game, s = g.stats, v = g.vehicle;
    const t = v.sim.body.translation();
    const grounded = v.grounded > 0;
    if (t.y > TOP && grounded && (t.z < KITCHEN.z0 + DEPTH || t.x > KITCHEN.x1 - DEPTH)) s.counter = true;
    const H = this.hob;
    if (t.y > TOP && t.x > H.x0 && t.x < H.x1 && t.z > H.z0 - 0.1 && t.z < H.z1 + 0.05) {
      if (!s.hob) g.ui.stunt('🔥 Hot hot hot!', 0, '#ea580c');
      s.hob = true;
      if (Math.random() < 0.15) g.effects.particles.emit(_v.set(t.x, TOP + 0.02, t.z), { x: 0, y: 0.5, z: 0 }, { color: [0.8, 0.8, 0.8], alpha: 0.4, size: 0.05, life: 0.8, grow: 1.6 });
    }
    // Island → table without touching the floor
    if (grounded) {
      const onIsland = Math.abs(t.x - ISLAND.x) < ISLAND.w / 2 && Math.abs(t.z) < ISLAND.d / 2 && t.y > ISLAND.h;
      const onTable = Math.abs(t.x - TABLE.x) < TABLE.w / 2 && Math.abs(t.z) < TABLE.d / 2 && t.y > TABLE.h;
      if (onIsland) this.jumpFrom = 2;
      else if (onTable && this.jumpFrom > 0) {
        if (!s.gap) g.ui.stunt('🫖 Tea is served!', 0, '#0ea5e9');
        s.gap = true;
      } else if (t.y < 0.3) this.jumpFrom = 0;
    }
    this.jumpFrom = Math.max(0, (this.jumpFrom ?? 0) - dt);
    const low = t.y < 0.3;
    if (low && grounded && Math.hypot(t.x - FLOUR.x, t.z - FLOUR.z) < FLOUR.r) s.flour += Math.abs(v.speed) * dt;
    if (low && Math.hypot(t.x - MILK.x, t.z - MILK.z) < MILK.r + 0.1 && g.stunts.drift > 0) s.milkDrift += dt;
    if (t.x < KITCHEN.x0 - 0.45) {
      if (!s.den) { g.ui.stunt('🐭 Squeak! Hello!', 0, '#a855f7'); g.audio.tone(1900, 0.12, { vol: 0.08, slide: 500 }); }
      s.den = true;
    }
  }

  checkStats() {}

  update(dt, elapsed) {
    this.rings.forEach((r, i) => { r.material.emissiveIntensity = 1.6 + Math.sin(elapsed * 3 + i) * 0.5; });
    const c = this.game.vehicle.root.position, m = this.mouse;
    if (c.x < -5) m.rotation.y = Math.atan2(c.x - m.position.x, c.z - m.position.z);
    m.position.y = Math.abs(Math.sin(elapsed * (c.x < KITCHEN.x0 ? 9 : 2))) * (c.x < KITCHEN.x0 ? 0.05 : 0.008);
  }
}

const STARS = [
  [-7.0, 0.14, 2.2],   // in the mouse den
  [5.67, 0.65, 1.0],   // up the long ramp
  [5.6, 1.03, -1.6],   // east worktop
  [4.0, 1.03, -4.0],   // north worktop, beside the hob
  [2.65, 1.05, -4.0],  // on the hob
  [-0.6, 1.03, -4.0],  // north worktop
  [-3.9, 1.03, -4.05], // far end by the fridge
  [0, 0.95, 0],        // middle of the island
  [1.7, 0.95, 0],      // over the gap
  [3.9, 0.75, 0],      // on the dining table
  [3.2, 0.14, -0.3],   // under the dining table
  [-2.7, 0.14, 2.6],   // in the flour
  [0.9, 0.14, 2.75],   // in the milk
  [4.0, 0.14, 4.2],    // under the pantry
  [-5.6, 0.14, -2.9],  // beside the fridge
  [-0.8, 0.5, -2.4],   // chopping-board air
  [4.0, 0.55, 2.6],    // second kicker
  [5.5, 0.14, 4.1],    // south-east corner
  [-2.2, 0.14, 4.0],   // door mat
  [-2.6, 0.62, 0],     // island ramp
];

function mouseModel() {
  const g = new THREE.Group();
  const fur = std({ color: '#a8a29e', roughness: 1 }), pink = std({ color: '#fda4af', roughness: 0.8 }), black = std({ color: '#111', roughness: 0.2 });
  const add = (geo, mat, x, y, z, s = [1, 1, 1]) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(...s); m.castShadow = true; g.add(m); return m; };
  const ball = new THREE.SphereGeometry(1, 16, 12);
  add(ball, fur, 0, 0.08, -0.02, [0.075, 0.08, 0.1]);
  add(ball, fur, 0, 0.165, 0.05, [0.052, 0.05, 0.062]);
  for (const s of [-1, 1]) {
    add(ball, fur, s * 0.05, 0.215, 0.03, [0.036, 0.036, 0.01]);
    add(ball, pink, s * 0.05, 0.215, 0.036, [0.025, 0.025, 0.008]);
    add(ball, black, s * 0.022, 0.178, 0.1, [0.008, 0.01, 0.008]);
    add(ball, pink, s * 0.04, 0.012, 0.05, [0.018, 0.012, 0.03]);
  }
  add(ball, pink, 0, 0.16, 0.112, [0.01, 0.009, 0.01]);
  const tail = new THREE.CatmullRomCurve3([[0, 0.03, -0.1], [0.04, 0.02, -0.17], [0, 0.03, -0.24], [-0.05, 0.07, -0.27]].map((p) => new THREE.Vector3(...p)));
  add(new THREE.TubeGeometry(tail, 20, 0.007, 6), pink, 0, 0, 0);
  g.scale.setScalar(1.2);
  return g;
}

// ───────────────────────── textures ─────────────────────────

function tileTexture() {
  return T.canvasTexture('kitchen-tiles', 512, 512, (ctx, w, h) => {
    const r = T.rand(4);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#efe6d6' : '#5f8f8a';
      ctx.fillRect(i * 128, j * 128, 128, 128);
      for (let k = 0; k < 60; k++) {
        ctx.fillStyle = `rgba(255,255,255,${r() * 0.12})`;
        ctx.fillRect(i * 128 + r() * 120, j * 128 + r() * 120, 8 * r(), 8 * r());
      }
      ctx.strokeStyle = '#8b8577';
      ctx.lineWidth = 3;
      ctx.strokeRect(i * 128, j * 128, 128, 128);
    }
  });
}

function splashTexture() {
  return T.canvasTexture('kitchen-splash', 256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#d8d3c7';
    ctx.fillRect(0, 0, w, h);
    for (let j = 0; j < 4; j++) for (let i = -1; i < 4; i++) {
      ctx.fillStyle = `hsl(${168 + ((i * 7 + j * 5) % 5) * 3}, 28%, ${84 + ((i * 3 + j * 11) % 4) * 2}%)`;
      ctx.fillRect(i * 64 + (j % 2) * 32 + 2, j * 32 + 2, 60, 28);
    }
  });
}

function marbleTexture() {
  return T.canvasTexture('kitchen-marble', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#efece6';
    ctx.fillRect(0, 0, w, h);
    const r = T.rand(19);
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = `rgba(110,115,125,${0.06 + r() * 0.16})`;
      ctx.lineWidth = 1 + r() * 5;
      ctx.beginPath();
      let x = r() * w, y = 0;
      ctx.moveTo(x, y);
      while (y < h) { x += (r() - 0.4) * 60; y += 20 + r() * 40; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
}

function boardTexture() {
  return T.canvasTexture('kitchen-board', 512, 256, (ctx, w, h) => {
    const r = T.rand(29);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = ['#b9824f', '#c48f5c', '#ae7643', '#bd8955'][i % 4];
      ctx.fillRect(0, (i * h) / 6, w, h / 6 + 1);
      for (let k = 0; k < 14; k++) {
        ctx.strokeStyle = `rgba(80,45,15,${0.05 + r() * 0.12})`;
        ctx.beginPath();
        const y = ((i + r()) * h) / 6;
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 9, w * 0.6, y + (r() - 0.5) * 9, w, y);
        ctx.stroke();
      }
    }
  });
}

function cerealTexture(name, color) {
  return T.canvasTexture(`cereal-${name}`, 184, 272, (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.68, 74, 40, 0, 0, Math.PI * 2);
    ctx.fill();
    const r = T.rand(name.length * 7 + name.charCodeAt(0));
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = ['#d97706', '#f59e0b', '#b45309'][i % 3];
      ctx.beginPath();
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      ctx.arc(w / 2 + Math.cos(a) * d * 60, h * 0.65 + Math.sin(a) * d * 26, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fff';
    ctx.font = '900 40px Arial Black, Arial';
    ctx.textAlign = 'center';
    ctx.fillText(name, w / 2, 70, w - 16);
  });
}
