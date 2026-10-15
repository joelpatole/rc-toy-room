import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import * as T from './textures.js';
import { sweepGeometry, wedgePoints, transformPoints } from './geometry.js';
import { NO_CAR_GROUPS } from '../physics/VehiclePhysics.js';

/**
 * Builds the static loft playroom: floor, walls, furniture, ramps, loop track,
 * quarter pipe, plus their physics colliders.
 *
 * Layout (metres): x ∈ [-7, 7] (west → east), z ∈ [-5.5, 5.5] (north → south).
 */
export const ROOM = { halfX: 7, halfZ: 5.5, height: 3.2 };

const UP = new THREE.Vector3(0, 1, 0);

export class Room {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();
    this.group.name = 'room';
    scene.add(this.group);

    this.colliders = {};
    this.zones = {};
    this.mapShapes = [];
    this.fallbacks = {}; // procedural decor that a GLB (see Decor.js) may replace
    this.mats = this.makeMaterials();

    this.buildShell();
    this.buildBedroomCorner();
    this.buildStudyCorner();
    this.buildLivingCorner();
    this.buildPlayZone();
    this.buildStuntPark();
    this.buildDecor();

    this.spawn = { position: new THREE.Vector3(0, 0, 2.3), yaw: Math.PI / 2 };
    this.starSpots = STAR_SPOTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  }

  makeMaterials() {
    const std = (o) => new THREE.MeshStandardMaterial(o);
    return {
      floor: std({ map: T.woodFloorTexture(), roughness: 0.55, metalness: 0.0 }),
      wall: std({ map: T.wallpaperTexture(), roughness: 0.9 }),
      ceiling: std({ color: '#f8fafc', roughness: 0.95 }),
      trim: std({ color: '#ffffff', roughness: 0.45 }),
      wood: std({ color: '#a0673a', roughness: 0.6 }),
      darkWood: std({ color: '#5b3a23', roughness: 0.55 }),
      lightWood: std({ color: '#d8b48a', roughness: 0.6 }),
      white: std({ color: '#f5f5f4', roughness: 0.5 }),
      metal: std({ color: '#9ca3af', roughness: 0.3, metalness: 0.8 }),
      black: std({ color: '#1f2937', roughness: 0.5 }),
      mattress: std({ map: T.fabricTexture('#e0f2fe', 'mattress'), roughness: 0.9 }),
      blanket: std({ map: T.fabricTexture('#3b82f6', 'blanket'), roughness: 0.95 }),
      sofa: std({ map: T.fabricTexture('#64748b', 'sofa'), roughness: 0.95 }),
      cardboard: std({ color: '#c8a26b', roughness: 0.9 }),
      track: std({ color: '#ff6a13', roughness: 0.35, side: THREE.DoubleSide }),
      ramp: std({ map: T.stripeTexture('#facc15', '#1f2937', 'ramp'), roughness: 0.5 }),
      rampPlain: std({ color: '#38bdf8', roughness: 0.45 }),
      plant: std({ color: '#2f855a', roughness: 0.8 }),
      pot: std({ color: '#c2410c', roughness: 0.7 }),
      glassSky: new THREE.MeshBasicMaterial({ map: T.skyTexture() }),
      lampShade: std({ color: '#fff7ed', emissive: '#ffd8a8', emissiveIntensity: 0.9, roughness: 0.9, side: THREE.DoubleSide }),
    };
  }

  // ─────────────────────────── helpers ───────────────────────────

  mesh(geometry, material, { cast = true, receive = true } = {}) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    this.group.add(m);
    return m;
  }

  /** Axis-aligned (optionally rotated) box with matching static collider. */
  box(cx, cy, cz, sx, sy, sz, material, opts = {}) {
    const m = this.mesh(new THREE.BoxGeometry(sx, sy, sz), material, opts);
    m.position.set(cx, cy, cz);
    if (opts.map !== false && cy - sy / 2 < 0.8 && sx * sz > 0.04 && sx < 10 && sz < 10) {
      this.mapShapes.push({ type: 'rect', x: cx, z: cz, w: sx, d: sz, color: '#' + (material.color?.getHexString?.() ?? '888888') });
    }
    if (opts.rotation) m.rotation.copy(opts.rotation);
    if (opts.collide !== false) {
      const col = this.physics.staticBox(cx, cy, cz, sx, sy, sz, {
        rotation: opts.rotation, friction: opts.friction, restitution: opts.restitution, tag: opts.tag,
      });
      if (opts.tag) this.colliders[opts.tag.name ?? opts.tag] = col;
    }
    return m;
  }

  /** A flat plank whose top surface runs exactly from `from` to `to`. */
  plank(from, to, width, thickness, material, tag) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = dir.length();
    const x = dir.clone().normalize();
    const z = new THREE.Vector3().crossVectors(x, UP).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const center = from.clone().add(to).multiplyScalar(0.5).addScaledVector(y, -thickness / 2);
    const m = this.mesh(new THREE.BoxGeometry(length + 0.02, thickness, width), material);
    m.position.copy(center);
    m.quaternion.copy(q);
    this.physics.staticBox(center.x, center.y, center.z, length + 0.02, thickness, width, { rotation: q, friction: 1.0, tag });
    return m;
  }

  /** Wedge kicker ramp rising along heading `yaw` (0 = +X). */
  wedge(cx, cz, length, width, height, yaw, material) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const pos = new THREE.Vector3(cx, 0, cz);
    const pts = transformPoints(wedgePoints(length, width, height), pos, q);
    const vecs = [];
    for (let i = 0; i < pts.length; i += 3) vecs.push(new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]));
    const geo = new ConvexGeometry(vecs);
    // planar UVs so the stripe texture reads along the ramp
    const uv = [];
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) uv.push(p.getX(i) * 2 + p.getZ(i) * 2, p.getY(i) * 4 + p.getZ(i));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh(geo, material);
    this.physics.staticConvex(pts, { friction: 1.0 });
  }

  // ─────────────────────────── shell ───────────────────────────

  buildShell() {
    const { halfX, halfZ, height } = ROOM;
    const m = this.mats;

    // Floor (visual) + thick physics slab
    const floorTex = m.floor.map;
    floorTex.repeat.set(halfX * 2 / 0.9, halfZ * 2 / 0.9);
    const floor = this.mesh(new THREE.PlaneGeometry(halfX * 2, halfZ * 2), m.floor, { cast: false });
    floor.rotation.x = -Math.PI / 2;
    this.physics.staticBox(0, -0.25, 0, halfX * 2 + 2, 0.5, halfZ * 2 + 2, { friction: 0.95, tag: { name: 'floor' } });

    // Walls: visual planes facing inward + thick colliders outside
    const wallGeoX = new THREE.PlaneGeometry(halfX * 2, height);
    const wallGeoZ = new THREE.PlaneGeometry(halfZ * 2, height);
    const walls = [
      { geo: wallGeoX, pos: [0, height / 2, -halfZ], rotY: 0 },
      { geo: wallGeoX, pos: [0, height / 2, halfZ], rotY: Math.PI },
      { geo: wallGeoZ, pos: [-halfX, height / 2, 0], rotY: Math.PI / 2 },
      { geo: wallGeoZ, pos: [halfX, height / 2, 0], rotY: -Math.PI / 2 },
    ];
    for (const w of walls) {
      const mesh = this.mesh(w.geo, m.wall, { cast: false });
      mesh.position.set(...w.pos);
      mesh.rotation.y = w.rotY;
    }
    const t = 0.5;
    this.physics.staticBox(0, height / 2, -halfZ - t / 2, halfX * 2 + 2, height, t, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(0, height / 2, halfZ + t / 2, halfX * 2 + 2, height, t, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(-halfX - t / 2, height / 2, 0, t, height, halfZ * 2 + 2, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(halfX + t / 2, height / 2, 0, t, height, halfZ * 2 + 2, { restitution: 0.3, tag: { name: 'wall' } });
    this.physics.staticBox(0, height + t / 2, 0, halfX * 2 + 2, t, halfZ * 2 + 2);

    // Ceiling
    const ceil = this.mesh(new THREE.PlaneGeometry(halfX * 2, halfZ * 2), m.ceiling, { cast: false });
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = height;

    // Baseboards (collide so cars bump them nicely)
    const bh = 0.09, bt = 0.018;
    this.box(0, bh / 2, -halfZ + bt / 2, halfX * 2, bh, bt, m.trim, { restitution: 0.3 });
    this.box(0, bh / 2, halfZ - bt / 2, halfX * 2, bh, bt, m.trim, { restitution: 0.3 });
    this.box(-halfX + bt / 2, bh / 2, 0, bt, bh, halfZ * 2, m.trim, { restitution: 0.3 });
    this.box(halfX - bt / 2, bh / 2, 0, bt, bh, halfZ * 2, m.trim, { restitution: 0.3 });

    // Window (north wall) with sky view, frame and curtains
    const win = { cx: -1.4, cy: 1.75, w: 3.0, h: 1.5 };
    const sky = this.mesh(new THREE.PlaneGeometry(win.w, win.h), m.glassSky, { cast: false, receive: false });
    sky.position.set(win.cx, win.cy, -halfZ + 0.005);
    const fr = 0.06;
    for (const [dx, dy, sx, sy] of [
      [0, win.h / 2, win.w + fr, fr], [0, -win.h / 2, win.w + fr, fr], [-win.w / 2, 0, fr, win.h], [win.w / 2, 0, fr, win.h],
      [0, 0, fr * 0.6, win.h], [0, 0, win.w, fr * 0.6],
    ]) {
      const b = this.mesh(new THREE.BoxGeometry(sx, sy, 0.06), m.trim);
      b.position.set(win.cx + dx, win.cy + dy, -halfZ + 0.03);
    }
    const sill = this.mesh(new THREE.BoxGeometry(win.w + 0.3, 0.04, 0.18), m.trim);
    sill.position.set(win.cx, win.cy - win.h / 2 - 0.04, -halfZ + 0.09);
    const curtainMat = new THREE.MeshStandardMaterial({ map: T.fabricTexture('#f59e0b', 'curtain'), roughness: 0.95, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(0.6, 2.3, 24, 1);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 30) * 0.04);
      geo.computeVertexNormals();
      const c = this.mesh(geo, curtainMat);
      c.position.set(win.cx + side * (win.w / 2 + 0.3), 1.45, -halfZ + 0.12);
    }
    const rod = this.mesh(new THREE.CylinderGeometry(0.015, 0.015, win.w + 1.6, 8), m.metal);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(win.cx, 2.62, -halfZ + 0.12);
    this.windowCenter = new THREE.Vector3(win.cx, win.cy, -halfZ);

    // Door (south wall)
    const door = this.mesh(new THREE.BoxGeometry(0.95, 2.1, 0.04), m.lightWood);
    door.position.set(-1.2, 1.05, halfZ - 0.02);
    const knob = this.mesh(new THREE.SphereGeometry(0.03, 12, 8), m.metal);
    knob.position.set(-0.85, 1.0, halfZ - 0.06);
    for (const [dx, dy, sx, sy] of [[-0.5, 1.07, 0.06, 2.2], [0.5, 1.07, 0.06, 2.2], [0, 2.15, 1.06, 0.07]]) {
      const b = this.mesh(new THREE.BoxGeometry(sx, sy, 0.05), m.trim);
      b.position.set(-1.2 + dx, dy, halfZ - 0.025);
    }

    // Ceiling light fixture
    const fixture = this.mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.08, 32), m.lampShade, { cast: false });
    fixture.position.set(0, height - 0.04, 0);
  }

  // ─────────────────────────── NW: bed ───────────────────────────

  buildBedroomCorner() {
    const m = this.mats;
    const bed = { cx: -6.15, cz: -4.4, w: 1.6, l: 2.1 };
    this.bed = bed;
    this.box(bed.cx, 0.15, bed.cz, bed.w, 0.3, bed.l, m.wood);
    this.box(bed.cx, 0.425, bed.cz, bed.w - 0.04, 0.25, bed.l - 0.06, m.mattress, {
      restitution: 0.7, friction: 0.9, tag: { name: 'mattress' },
    });
    const blanket = this.mesh(new THREE.BoxGeometry(bed.w - 0.02, 0.02, bed.l * 0.62), m.blanket);
    blanket.position.set(bed.cx, 0.546, bed.cz + bed.l * 0.18);
    this.box(bed.cx, 0.6, -5.43, bed.w + 0.1, 1.2, 0.08, m.darkWood);
    this.box(bed.cx, 0.25, bed.cz + bed.l / 2 + 0.03, bed.w + 0.1, 0.5, 0.06, m.darkWood);

    // Plank ramp up onto the bed (over the footboard)
    this.plank(new THREE.Vector3(bed.cx, 0, -1.7), new THREE.Vector3(bed.cx, 0.56, -3.33), 0.55, 0.025, m.lightWood);
    // Books under the plank for support (visual + colliders)
    const books = new THREE.MeshStandardMaterial({ map: T.bookSpinesTexture(4), roughness: 0.7 });
    this.box(bed.cx, 0.14, -2.75, 0.4, 0.28, 0.24, books);

    // Nightstand + lamp
    this.box(-4.95, 0.25, -5.2, 0.5, 0.5, 0.5, m.wood);
    const lampBase = this.mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 16), m.white);
    lampBase.position.set(-4.95, 0.65, -5.25);
    const shade = this.mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.18, 24, 1, true), m.lampShade);
    this.fallbacks.nightLamp = [lampBase, shade];
    shade.position.set(-4.95, 0.86, -5.25);
    this.nightLampPos = new THREE.Vector3(-4.95, 0.86, -5.25);
  }

  // ─────────────────────────── NE: study ───────────────────────────

  buildStudyCorner() {
    const m = this.mats;
    const desk = { cx: 4.2, cz: -5.075, w: 1.8, d: 0.75, top: 0.78 };
    this.desk = desk;
    this.box(desk.cx, desk.top - 0.02, desk.cz, desk.w, 0.04, desk.d, m.lightWood, { friction: 0.9, tag: { name: 'desk' } });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.box(desk.cx + sx * (desk.w / 2 - 0.04), (desk.top - 0.04) / 2, desk.cz + sz * (desk.d / 2 - 0.04), 0.05, desk.top - 0.04, 0.05, m.metal);
    }
    // Desk ramp (cardboard + tape stripes) from the floor to the desk top
    this.plank(new THREE.Vector3(0.75, 0, desk.cz), new THREE.Vector3(desk.cx - desk.w / 2 + 0.01, desk.top, desk.cz), 0.5, 0.025, m.ramp);
    const books = new THREE.MeshStandardMaterial({ map: T.bookSpinesTexture(8), roughness: 0.7 });
    this.box(2.4, 0.23, desk.cz, 0.3, 0.46, 0.3, books);

    // Desk lamp (static)
    const base = this.mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.02, 20), m.black);
    base.position.set(5.0, desk.top + 0.01, -5.3);
    const arm = this.mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 8), m.black);
    arm.position.set(5.0, desk.top + 0.22, -5.3);
    arm.rotation.z = 0.25;
    const head = this.mesh(new THREE.ConeGeometry(0.08, 0.12, 16, 1, true), m.black);
    head.position.set(4.92, desk.top + 0.44, -5.25);
    head.rotation.z = 2.2;
    this.physics.staticCylinder(5.0, desk.top + 0.2, -5.3, 0.06, 0.4);

    // Wall shelf with trophies
    this.box(4.2, 1.45, -5.38, 1.4, 0.03, 0.24, m.darkWood);
    const gold = new THREE.MeshStandardMaterial({ color: '#f5c542', metalness: 0.9, roughness: 0.25 });
    for (let i = 0; i < 4; i++) {
      const cup = this.mesh(new THREE.CylinderGeometry(0.05, 0.025, 0.1, 16), gold);
      cup.position.set(3.7 + i * 0.32, 1.53, -5.36);
      const st = this.mesh(new THREE.BoxGeometry(0.07, 0.04, 0.07), m.black);
      st.position.set(3.7 + i * 0.32, 1.485, -5.36);
    }

    // Posters
    const posters = [['race', 2.0], ['space', 6.2]];
    for (const [kind, x] of posters) {
      const p = this.mesh(new THREE.PlaneGeometry(0.6, 0.85), new THREE.MeshStandardMaterial({ map: T.posterTexture(kind), roughness: 0.6 }), { cast: false });
      p.position.set(x, 1.7, -ROOM.halfZ + 0.01);
    }

    // Bookshelf on the east wall
    const shelf = { cx: 6.79, cz: -1.2, d: 0.38, w: 2.0, h: 2.0 };
    this.box(shelf.cx, shelf.h / 2, shelf.cz, shelf.d, shelf.h, shelf.w, m.wood);
    for (let i = 0; i < 5; i++) {
      const tex = T.bookSpinesTexture(20 + i);
      const front = this.mesh(new THREE.PlaneGeometry(shelf.w - 0.08, 0.3), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), { cast: false });
      front.rotation.y = -Math.PI / 2;
      front.position.set(shelf.cx - shelf.d / 2 - 0.002, 0.22 + i * 0.4, shelf.cz);
      const board = this.mesh(new THREE.BoxGeometry(0.02, 0.025, shelf.w - 0.04), m.darkWood);
      board.position.set(shelf.cx - shelf.d / 2 - 0.01, 0.06 + i * 0.4, shelf.cz);
    }

    // Potted plant
    this.fallbacks.plantNE = this.plantAt(6.45, -4.95, 1.1);
  }

  // ─────────────────────────── SE: living ───────────────────────────

  buildLivingCorner() {
    const m = this.mats;
    // Sofa
    const s = { cx: 3.2, cz: 5.0, w: 2.8 };
    this.box(s.cx, 0.21, s.cz, s.w, 0.42, 0.9, m.sofa);
    this.box(s.cx, 0.67, 5.34, s.w, 0.5, 0.22, m.sofa);
    for (const sx of [-1, 1]) this.box(s.cx + sx * (s.w / 2 - 0.1), 0.31, s.cz, 0.2, 0.62, 0.9, m.sofa);
    const cushionMat = new THREE.MeshStandardMaterial({ map: T.fabricTexture('#94a3b8', 'cushion'), roughness: 0.95 });
    for (let i = 0; i < 3; i++) {
      const c = this.mesh(new THREE.BoxGeometry(0.78, 0.1, 0.7), cushionMat);
      c.position.set(s.cx - 0.85 + i * 0.85, 0.46, s.cz - 0.06);
    }

    // Coffee table (drive underneath!)
    const ct = { cx: 3.2, cz: 3.3, w: 1.2, d: 0.65, top: 0.44 };
    this.box(ct.cx, ct.top - 0.02, ct.cz, ct.w, 0.04, ct.d, m.darkWood);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.box(ct.cx + sx * (ct.w / 2 - 0.05), (ct.top - 0.04) / 2, ct.cz + sz * (ct.d / 2 - 0.05), 0.045, ct.top - 0.04, 0.045, m.darkWood);
    }
    this.coffeeTable = ct;

    // TV stand + TV
    this.box(6.74, 0.25, 1.6, 0.5, 0.5, 2.0, m.white);
    const tvCanvas = document.createElement('canvas');
    tvCanvas.width = 512; tvCanvas.height = 288;
    const tctx = tvCanvas.getContext('2d');
    const g = tctx.createLinearGradient(0, 0, 512, 288);
    g.addColorStop(0, '#1e3a8a'); g.addColorStop(1, '#7c3aed');
    tctx.fillStyle = g; tctx.fillRect(0, 0, 512, 288);
    tctx.fillStyle = '#fde047'; tctx.font = 'bold 64px Arial Black, Arial'; tctx.textAlign = 'center';
    tctx.fillText('RC ROOM', 256, 130); tctx.font = 'bold 34px Arial'; tctx.fillStyle = '#fff';
    tctx.fillText('★ RACING CHANNEL ★', 256, 200);
    const tvTex = new THREE.CanvasTexture(tvCanvas);
    tvTex.colorSpace = THREE.SRGBColorSpace;
    this.box(6.85, 0.85, 1.6, 0.05, 0.68, 1.18, m.black);
    const screen = this.mesh(new THREE.PlaneGeometry(1.12, 0.62), new THREE.MeshBasicMaterial({ map: tvTex }), { cast: false, receive: false });
    screen.rotation.y = -Math.PI / 2;
    screen.position.set(6.82, 0.85, 1.6);

    // Floor lamp
    const pole = this.mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.6, 8), m.metal);
    pole.position.set(5.2, 0.8, 5.1);
    const lbase = this.mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.03, 24), m.metal);
    lbase.position.set(5.2, 0.015, 5.1);
    const lshade = this.mesh(new THREE.CylinderGeometry(0.18, 0.25, 0.3, 24, 1, true), m.lampShade);
    lshade.position.set(5.2, 1.6, 5.1);
    this.fallbacks.floorLamp = [pole, lbase, lshade];
    this.physics.staticCylinder(5.2, 0.8, 5.1, 0.05, 1.6);
    this.physics.staticCylinder(5.2, 0.015, 5.1, 0.18, 0.03);
    this.floorLampPos = new THREE.Vector3(5.2, 1.6, 5.1);

    // Quarter pipe (skate ramp) against the east wall, south of the TV
    this.buildQuarterPipe(6.95, 4.35, 1.6, 0.85);
  }

  buildQuarterPipe(wallX, cz, width, radius) {
    const frames = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2) * 0.92;
      // circle centred at (wallX - 0.05 - 0? , radius) — surface goes from floor up the wall
      const cx = wallX - radius;
      const p = new THREE.Vector3(cx + Math.sin(a) * radius, radius - Math.cos(a) * radius, cz);
      const n = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
      frames.push({ p, n, b: new THREE.Vector3(0, 0, 1) });
    }
    const hw = width / 2;
    const geo = sweepGeometry(frames, [[-hw, 0], [hw, 0]]);
    this.mesh(geo, this.mats.rampPlain);
    this.physics.staticTrimesh(geo, { friction: 1.0 });
    // Side panels
    const sideShape = new THREE.Shape();
    sideShape.moveTo(0, 0);
    for (const f of frames) sideShape.lineTo(f.p.x - (wallX - radius), f.p.y);
    sideShape.lineTo(radius, frames[frames.length - 1].p.y);
    sideShape.lineTo(radius, 0);
    const sideGeo = new THREE.ShapeGeometry(sideShape);
    const sideMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', side: THREE.DoubleSide });
    for (const sz of [-1, 1]) {
      const side = this.mesh(sideGeo, sideMat);
      side.position.set(wallX - radius, 0, cz + sz * hw);
    }
  }

  // ─────────────────────────── SW: play zone ───────────────────────────

  buildPlayZone() {
    const m = this.mats;
    // Round play rug
    const rug = this.mesh(new THREE.CircleGeometry(1.3, 64), new THREE.MeshStandardMaterial({ map: T.roundRugTexture(), roughness: 1 }), { cast: false });
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-2.4, 0.004, 2.9);

    this.buildLoopTrack();

    // Bowling lane (pins are dynamic props)
    const lane = this.mesh(new THREE.PlaneGeometry(3.4, 0.62), new THREE.MeshStandardMaterial({ color: '#e7c08d', roughness: 0.25 }), { cast: false });
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(-2.75, 0.003, 4.55);
    for (const sz of [-1, 1]) {
      const gutter = this.mesh(new THREE.PlaneGeometry(3.4, 0.06), m.black, { cast: false });
      gutter.rotation.x = -Math.PI / 2;
      gutter.position.set(-2.75, 0.004, 4.55 + sz * 0.34);
    }
    // arrows on the lane
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#7c2d12' });
    for (let i = -2; i <= 2; i++) {
      const tri = this.mesh(new THREE.CircleGeometry(0.04, 3), arrowMat, { cast: false, receive: false });
      tri.rotation.x = -Math.PI / 2;
      tri.rotation.z = Math.PI;
      tri.position.set(-2.2, 0.005, 4.55 + i * 0.1);
    }
    // backstop
    this.box(-4.72, 0.15, 4.55, 0.06, 0.3, 0.9, m.darkWood, { restitution: 0.2 });
    this.bowling = { headPin: new THREE.Vector3(-3.75, 0, 4.55) };

    // Soccer goal on the west wall
    this.buildGoal(-6.6, -0.35);

    // Toy chest under the window
    this.box(-2.9, 0.22, -5.15, 0.9, 0.44, 0.5, new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.5 }));
    const lid = this.mesh(new THREE.BoxGeometry(0.94, 0.05, 0.54), new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.5 }));
    lid.position.set(-2.9, 0.465, -5.15);

    this.fallbacks.plantW = this.plantAt(-6.55, 1.1, 0.9);
    this.buildTrampoline(-3.9, -3.65);
  }

  buildTrampoline(cx, cz) {
    const r = 0.52, h = 0.25;
    const frameMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.4 });
    const padMat = new THREE.MeshStandardMaterial({ color: '#f43f5e', roughness: 0.6 });
    const matMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.8 });
    const pad = this.mesh(new THREE.TorusGeometry(r, 0.04, 10, 40), padMat);
    pad.rotation.x = Math.PI / 2;
    pad.position.set(cx, h, cz);
    const mat = this.mesh(new THREE.CircleGeometry(r - 0.02, 40), matMat);
    mat.rotation.x = -Math.PI / 2;
    mat.position.set(cx, h - 0.005, cz);
    this.trampolineMat = mat;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const leg = this.mesh(new THREE.CylinderGeometry(0.015, 0.015, h, 8), frameMat);
      leg.position.set(cx + Math.cos(a) * (r - 0.03), h / 2, cz + Math.sin(a) * (r - 0.03));
    }
    const col = this.physics.staticCylinder(cx, h / 2, cz, r + 0.04, h, { friction: 1.0, restitution: 0.9, tag: { name: 'trampoline' } });
    this.colliders.trampoline = col;
    this.trampoline = { center: new THREE.Vector3(cx, h, cz), radius: r };
    // Run-up ramp from the south
    this.wedge(cx, cz + r + 0.38, 0.72, 0.5, h + 0.01, Math.PI / 2, this.mats.ramp);
    this.mapShapes.push({ type: 'circle', x: cx, z: cz, r: r + 0.04, color: '#f43f5e' });
  }

  buildGoal(backX, cz) {
    const post = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
    const w = 1.0, h = 0.5, d = 0.4;
    const frontX = backX + d;
    const r = 0.018;
    const addPost = (x, y, z, len, axis) => {
      const g = new THREE.CylinderGeometry(r, r, len, 10);
      const mesh = this.mesh(g, post);
      mesh.position.set(x, y, z);
      if (axis === 'x') mesh.rotation.z = Math.PI / 2;
      if (axis === 'z') mesh.rotation.x = Math.PI / 2;
      const rot = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : null;
      this.physics.staticCylinder(x, y, z, r, len, { rotation: rot ? new THREE.Euler(...rot) : undefined, restitution: 0.4 });
    };
    addPost(frontX, h / 2, cz - w / 2, h, 'y');
    addPost(frontX, h / 2, cz + w / 2, h, 'y');
    addPost(frontX, h, cz, w, 'z');
    addPost(backX + d / 2, h, cz - w / 2, d, 'x');
    addPost(backX + d / 2, h, cz + w / 2, d, 'x');
    // Net (visual) + back/side colliders so the ball stays in
    const net = new THREE.MeshStandardMaterial({ color: '#e5e7eb', transparent: true, opacity: 0.35, side: THREE.DoubleSide, wireframe: true });
    const back = this.mesh(new THREE.PlaneGeometry(w, h, 10, 5), net, { cast: false });
    back.rotation.y = Math.PI / 2;
    back.position.set(backX + 0.01, h / 2, cz);
    for (const sz of [-1, 1]) {
      const side = this.mesh(new THREE.PlaneGeometry(d, h, 4, 5), net, { cast: false });
      side.position.set(backX + d / 2, h / 2, cz + sz * w / 2);
      this.physics.staticBox(backX + d / 2, h / 2, cz + sz * w / 2, d, h, 0.02);
    }
    this.physics.staticBox(backX + 0.01, h / 2, cz, 0.02, h, w);
    const top = this.mesh(new THREE.PlaneGeometry(d, w, 4, 10), net, { cast: false });
    top.rotation.x = Math.PI / 2;
    top.position.set(backX + d / 2, h, cz);
    this.physics.staticBox(backX + d / 2, h + 0.01, cz, d, 0.02, w);
    this.zones.goal = new THREE.Box3(new THREE.Vector3(-ROOM.halfX, 0, cz - w / 2), new THREE.Vector3(frontX - 0.05, h, cz + w / 2));
  }

  /** Hot-Wheels style orange track: entry straight → booster → loop → exit → kicker. */
  buildLoopTrack() {
    const x0 = -5.9, z0 = 4.0, R = 0.8, off = 0.58, width = 0.44, lift = 0.012;
    const frames = [];
    const lateral = new THREE.Vector3(-1, 0, 0);
    // Entry straight (z 5.25 → z0)
    for (let z = 5.25; z > z0 + 0.001; z -= 0.1) {
      frames.push({ p: new THREE.Vector3(x0, lift, z), n: UP.clone(), b: lateral.clone() });
    }
    // Clothoid loop: curvature eases in over 50°, constant 1/R, eases out —
    // like a real toy track, so the car isn't slammed by an instant curvature jump.
    const kMax = 1 / R, thE = THREE.MathUtils.degToRad(50);
    const Le = (2 * thE) / kMax, Lc = (Math.PI * 2 - 2 * thE) / kMax, Ltot = 2 * Le + Lc;
    const n = 2400, ds = Ltot / n;
    let th = 0, f = 0, y = 0, topY = 0, topF = 0;
    const path = []; // dense centre-line samples for the loop ride guide
    for (let i = 0; i < n; i++) {
      const sArc = (i + 0.5) * ds;
      const k = sArc < Le ? (kMax * sArc) / Le : sArc < Le + Lc ? kMax : (kMax * (Ltot - sArc)) / Le;
      th += k * ds;
      f += Math.cos(th) * ds;
      y += Math.sin(th) * ds;
      if (y > topY) { topY = y; topF = f; }
      if (i % 4 === 0) {
        path.push({
          s: sArc, k,
          p: new THREE.Vector3(x0 + off * smooth(sArc / Ltot), lift + y, z0 - f),
          t: new THREE.Vector3(0, Math.sin(th), -Math.cos(th)),
          n: new THREE.Vector3(0, Math.cos(th), Math.sin(th)),
        });
      }
      if (i % 15 === 14) {
        const p = new THREE.Vector3(x0 + off * smooth(sArc / Ltot), lift + y, z0 - f);
        frames.push({ p, n: new THREE.Vector3(0, Math.cos(th), Math.sin(th)), b: lateral.clone() });
      }
    }
    const exitZ = z0 - f;
    // Exit straight → kicker
    for (let z = exitZ - 0.1; z > 1.35; z -= 0.1) {
      frames.push({ p: new THREE.Vector3(x0 + off, lift, z), n: UP.clone(), b: lateral.clone() });
    }
    const kick = 6;
    for (let i = 0; i <= kick; i++) {
      const t = i / kick;
      const a = t * 0.38;
      const p = new THREE.Vector3(x0 + off, lift + (1 - Math.cos(a)) * 0.75, 1.35 - Math.sin(a) * 0.75);
      frames.push({ p, n: new THREE.Vector3(0, Math.cos(a), Math.sin(a)), b: lateral.clone() });
    }

    const hw = width / 2, rail = 0.05, rt = 0.015, thick = 0.012;
    const section = [
      [-hw - rt, rail], [-hw, rail], [-hw, 0], [hw, 0], [hw, rail], [hw + rt, rail],
      [hw + rt, -thick], [-hw - rt, -thick], [-hw - rt, rail],
    ];
    const geo = sweepGeometry(frames, section);
    this.mesh(geo, this.mats.track);
    // Zero friction (Min combine) so a scraping chassis slides instead of stopping;
    // the tyres use the ray-cast friction model and still grip.
    const col = this.physics.staticTrimesh(geo, { friction: 0, tag: { name: 'loop' } });
    col.setFrictionCombineRule(this.physics.RAPIER.CoefficientCombineRule.Min);
    col.setCollisionGroups(NO_CAR_GROUPS);
    this.colliders.loop = col;
    this.loop = { top: new THREE.Vector3(x0 + off / 2, lift + topY, z0 - topF), x0, off, z0, exitZ, path, length: Ltot };

    // Booster (two spinning wheels + sensor zone)
    const bz = 4.4;
    const boosterMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.4 });
    // Arch over the track (high enough for the monster truck)
    const arch = this.mesh(new THREE.BoxGeometry(0.06, 0.04, width + 0.28), boosterMat);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(x0, 0.44, bz);
    for (const sx of [-1, 1]) {
      const post = this.mesh(new THREE.BoxGeometry(0.05, 0.44, 0.05), boosterMat);
      post.position.set(x0 + sx * (hw + 0.12), 0.22, bz);
    }
    for (const sx of [-1, 1]) {
      const pillar = this.mesh(new THREE.BoxGeometry(0.08, 0.12, 0.28), boosterMat);
      pillar.position.set(x0 + sx * (hw + 0.06), 0.06, bz);
      this.physics.staticBox(x0 + sx * (hw + 0.06), 0.06, bz, 0.08, 0.12, 0.28);
    }
    this.boosterWheels = [];
    const tyre = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.8 });
    for (const sx of [-1, 1]) {
      const w = this.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 16), tyre);
      w.position.set(x0 + sx * (hw + 0.02), 0.07, bz);
      this.boosterWheels.push(w);
    }
    const label = this.mesh(new THREE.PlaneGeometry(0.4, 0.08), new THREE.MeshBasicMaterial({ color: '#facc15' }), { cast: false });
    label.position.set(x0, 0.44, bz + 0.031);
    this.zones.booster = new THREE.Box3(new THREE.Vector3(x0 - hw, 0, bz - 0.2), new THREE.Vector3(x0 + hw, 0.3, bz + 0.2));
    this.zones.boosterDir = new THREE.Vector3(0, 0, -1);

    // Track supports for the kicker end
    const sup = this.mesh(new THREE.BoxGeometry(0.05, 0.1, 0.05), this.mats.track);
    sup.position.set(x0 + off, 0.05, 1.12);
  }

  // ─────────────────────────── centre: stunt park ───────────────────────────

  buildStuntPark() {
    const m = this.mats;
    // Big racing rug
    const rug = this.mesh(new THREE.PlaneGeometry(5.2, 3.8), new THREE.MeshStandardMaterial({ map: T.rugTexture(), roughness: 1 }), { cast: false });
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.003, -0.6);

    // Gap jump: launch ramp → gap → landing ramp
    this.wedge(-0.95, -1.4, 0.9, 0.75, 0.24, 0, m.ramp);
    this.wedge(0.5, -1.4, 0.9, 0.75, 0.24, Math.PI, m.ramp);
    // Small kicker by the bookshelf
    this.wedge(4.5, -2.2, 0.6, 0.6, 0.14, 0, m.ramp);
    // Big kicker launching west toward the soccer goal
    this.wedge(-3.3, 0.55, 1.1, 0.7, 0.3, Math.PI, m.ramp);
  }

  buildDecor() {
    // Wall clock
    const face = this.mesh(new THREE.CircleGeometry(0.22, 40), new THREE.MeshStandardMaterial({ color: '#fefce8' }), { cast: false });
    face.position.set(-ROOM.halfX + 0.01, 2.2, 2.5);
    face.rotation.y = Math.PI / 2;
    const rim = this.mesh(new THREE.TorusGeometry(0.22, 0.02, 8, 40), this.mats.black, { cast: false });
    rim.position.copy(face.position);
    rim.rotation.y = Math.PI / 2;
    this.clockHands = [];
    for (const [len, w] of [[0.12, 0.018], [0.18, 0.01]]) {
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.004, len, w), this.mats.black);
      hand.geometry.translate(0, len / 2, 0);
      hand.position.set(-ROOM.halfX + 0.02, 2.2, 2.5);
      this.group.add(hand);
      this.clockHands.push(hand);
    }
    // Poster near the play zone
    const p = this.mesh(new THREE.PlaneGeometry(0.6, 0.85), new THREE.MeshStandardMaterial({ map: T.posterTexture('soccer') }), { cast: false });
    p.position.set(-ROOM.halfX + 0.01, 1.5, -0.35);
    p.rotation.y = Math.PI / 2;
  }

  plantAt(x, z, h) {
    const parts = [];
    const pot = this.mesh(new THREE.CylinderGeometry(0.18, 0.13, 0.32, 20), this.mats.pot);
    parts.push(pot);
    pot.position.set(x, 0.16, z);
    this.physics.staticCylinder(x, 0.16, z, 0.18, 0.32);
    for (let i = 0; i < 9; i++) {
      const leaf = this.mesh(new THREE.SphereGeometry(0.16, 10, 8), this.mats.plant);
      const a = (i / 9) * Math.PI * 2;
      const r = i === 0 ? 0 : 0.14;
      leaf.position.set(x + Math.cos(a) * r, 0.32 + h * (0.3 + 0.6 * ((i * 37) % 10) / 10), z + Math.sin(a) * r);
      leaf.scale.set(0.8, 1.6, 0.8);
      parts.push(leaf);
    }
    return parts;
  }

  update(dt, elapsed) {
    for (const w of this.boosterWheels) w.rotation.x += dt * 30;
    const now = new Date();
    if (this.clockHands.length) {
      const mins = now.getMinutes() + now.getSeconds() / 60;
      const hrs = (now.getHours() % 12) + mins / 60;
      this.clockHands[0].rotation.x = -(hrs / 12) * Math.PI * 2;
      this.clockHands[1].rotation.x = -(mins / 60) * Math.PI * 2;
    }
  }
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

// Collectible star positions (x, y, z)
const STAR_SPOTS = [
  [-6.15, 0.75, -4.1],  // on the bed
  [-3.9, 1.45, -3.65],  // bounce high off the trampoline
  [-6.15, 0.45, -2.6],  // bed ramp
  [2.0, 0.65, -5.07],   // desk ramp
  [3.6, 0.95, -5.07],   // on the desk
  [-5.61, 1.6, 3.32],   // top of the loop
  [-0.22, 0.55, -1.4],  // over the gap jump
  [3.2, 0.12, 3.3],     // under the coffee table
  [6.55, 0.7, 4.35],    // up the quarter pipe
  [-4.45, 0.12, 4.55],  // behind the pins
  [-6.75, 0.12, -0.35], // in the goal
  [4.2, 0.12, -5.0],    // under the desk
  [6.3, 0.12, -1.2],    // bookshelf
  [6.2, 0.12, 1.6],     // TV stand
  [-5.32, 0.55, 0.55],  // track kicker air
  [1.5, 0.12, 4.9],     // beside the sofa
  [-4.5, 0.12, -3.8],   // behind the bed
  [-4.35, 0.62, 0.55],  // big kicker air
  [-2.9, 0.65, -5.15],  // on the toy chest
  [-5.9, 0.12, 4.75],   // track start
];
