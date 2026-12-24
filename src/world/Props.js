import * as THREE from 'three';
import * as T from './textures.js';
import { resetBody } from '../physics/PhysicsWorld.js';

/** A set of dynamic, physically simulated props with helpers for missions. */
export class PropSet {
  constructor(scene, physics, name = 'props') {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();
    this.group.name = name;
    scene.add(this.group);
    this.all = [];
    this.groups = {};
  }

  add(mesh, shape, opts, groupName) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(mesh);
    const prop = this.physics.dynamic(mesh, shape, { tag: { name: 'prop', group: groupName, sound: opts.sound ?? 'thud' }, ...opts });
    prop.group = groupName;
    this.all.push(prop);
    if (groupName) (this.groups[groupName] ??= []).push(prop);
    return prop;
  }

  reset() {
    // Left awake on purpose: a body put to sleep here keeps its old place in the collision
    // search, and the car would drive straight through it. They doze off by themselves.
    for (const p of this.all) resetBody(p.body, p.home);
  }

  /** Number of props in `group` whose up-vector tilted more than ~50°. */
  countToppled(group) {
    let n = 0;
    for (const p of this.groups[group] ?? []) if (tilt(p.body) < 0.65) n++;
    return n;
  }

  /** Number of props in `group` displaced more than `dist` metres from home. */
  countDisplaced(group, dist = 0.12) {
    let n = 0;
    for (const p of this.groups[group] ?? []) {
      const t = p.body.translation();
      const h = p.home.p;
      if (Math.hypot(t.x - h.x, t.y - h.y, t.z - h.z) > dist) n++;
    }
    return n;
  }

  countBelow(group, y) {
    let n = 0;
    for (const p of this.groups[group] ?? []) if (p.body.translation().y < y) n++;
    return n;
  }
}

/**
 * Dynamic, physically simulated room objects. Each group exposes enough state
 * for the mission system (how many are knocked over / off the desk / etc.).
 */
export class Props extends PropSet {
  constructor(scene, physics, room, models) {
    super(scene, physics);
    this.room = room;

    this.buildBowling();
    this.buildDominoes();
    this.buildJenga();
    this.buildBlockWall();
    this.buildCans();
    this.buildBoxes();
    this.buildDeskItems();
    this.buildChair();
    this.buildBalls();
    this.buildSoftToys();
    this.buildFigure(models.figure);
  }

  // ─────────────────────────── builders ───────────────────────────

  buildBowling() {
    const profile = [
      [0, 0], [0.026, 0], [0.032, 0.03], [0.04, 0.08], [0.036, 0.12], [0.02, 0.165],
      [0.017, 0.18], [0.024, 0.205], [0.022, 0.225], [0.012, 0.238], [0, 0.24],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const geo = new THREE.LatheGeometry(profile, 20);
    geo.translate(0, -0.12, 0);
    const white = new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.25 });
    const red = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.3 });
    const ringGeo = new THREE.TorusGeometry(0.0185, 0.004, 6, 20);
    const head = this.room.bowling.headPin;
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k <= row; k++) {
        const pin = new THREE.Mesh(geo, white);
        for (const dy of [0.05, 0.062]) {
          const ring = new THREE.Mesh(ringGeo, red);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = dy;
          pin.add(ring);
        }
        pin.position.set(head.x - row * 0.11, 0.121, head.z + (k - row / 2) * 0.12);
        this.add(pin, { type: 'cylinder', r: 0.032, h: 0.24 }, { density: 180, friction: 0.4, restitution: 0.35, sound: 'pin' }, 'pins');
      }
    }
  }

  buildDominoes() {
    const mats = ['#111827', '#1e40af', '#b91c1c', '#047857', '#7c2d12'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 }));
    const dotMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const size = { h: 0.15, w: 0.075, t: 0.02 };
    const geo = new THREE.BoxGeometry(size.t, size.h, size.w);
    const dotGeo = new THREE.CircleGeometry(0.006, 8);
    const start = new THREE.Vector2(1.4, 0.65);
    const end = new THREE.Vector2(4.5, 2.35);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(start.x, 0, start.y),
      new THREE.Vector3(2.3, 0, 1.25),
      new THREE.Vector3(3.0, 0, 1.0),
      new THREE.Vector3(3.8, 0, 1.6),
      new THREE.Vector3(end.x, 0, end.y),
    ]);
    const len = curve.getLength();
    const n = Math.floor(len / 0.09);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const d = new THREE.Mesh(geo, mats[i % mats.length]);
      for (const side of [-1, 1]) {
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.set(side * (size.t / 2 + 0.0005), 0.03 * (i % 3 - 1), 0);
        dot.rotation.y = side * Math.PI / 2;
        d.add(dot);
      }
      d.position.set(p.x, size.h / 2 + 0.001, p.z);
      d.rotation.y = Math.atan2(-tan.z, tan.x);
      this.add(d, { type: 'box', size: [size.t, size.h, size.w] }, { density: 650, friction: 0.45, restitution: 0.05, sound: 'click' }, 'dominoes');
    }
    this.dominoStart = new THREE.Vector3(start.x, 0, start.y);
  }

  buildJenga() {
    const cx = -2.2, cz = 0.9;
    const L = 0.225, H = 0.045, Wd = 0.075;
    const mat = new THREE.MeshStandardMaterial({ color: '#e9c89b', roughness: 0.7 });
    const matB = new THREE.MeshStandardMaterial({ color: '#dcb27f', roughness: 0.7 });
    const geo = new THREE.BoxGeometry(L, H, Wd);
    for (let layer = 0; layer < 12; layer++) {
      const alongX = layer % 2 === 0;
      for (let k = -1; k <= 1; k++) {
        const b = new THREE.Mesh(geo, (layer + k) % 2 ? mat : matB);
        const y = H / 2 + layer * (H + 0.0005) + 0.0005;
        if (alongX) b.position.set(cx, y, cz + k * (Wd + 0.002));
        else { b.position.set(cx + k * (Wd + 0.002), y, cz); b.rotation.y = Math.PI / 2; }
        this.add(b, { type: 'box', size: [L, H, Wd] }, { density: 420, friction: 0.6, restitution: 0.05, sound: 'wood' }, 'jenga');
      }
    }
  }

  buildBlockWall() {
    const s = 0.085;
    const cx = 1.45, cz = -2.75;
    const letters = 'ABCDEFGHIJKLMNO';
    const cols = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'];
    const geo = new THREE.BoxGeometry(s, s, s);
    let i = 0;
    for (let row = 0; row < 5; row++) {
      const count = 5 - row;
      for (let k = 0; k < count; k++) {
        const tex = T.letterBlockTexture(letters[i], cols[i % cols.length]);
        const b = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
        b.position.set(cx + (k - (count - 1) / 2) * (s + 0.003), s / 2 + row * (s + 0.001) + 0.001, cz);
        this.add(b, { type: 'box', size: [s, s, s] }, { density: 380, friction: 0.6, restitution: 0.1, sound: 'wood' }, 'blocks');
        i++;
      }
    }
  }

  buildCans() {
    const r = 0.033, h = 0.122;
    const cx = 4.8, cz = -0.6;
    const labels = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b'];
    const geo = new THREE.CylinderGeometry(r, r, h, 20);
    const top = new THREE.MeshStandardMaterial({ color: '#d1d5db', metalness: 0.9, roughness: 0.25 });
    let n = 0;
    for (let row = 0; row < 4; row++) {
      const count = 4 - row;
      for (let k = 0; k < count; k++) {
        const side = new THREE.MeshStandardMaterial({ color: labels[n % labels.length], metalness: 0.6, roughness: 0.3 });
        const can = new THREE.Mesh(geo, [side, top, top]);
        can.position.set(cx, h / 2 + row * (h + 0.002) + 0.001, cz + (k - (count - 1) / 2) * (2 * r + 0.006));
        this.add(can, { type: 'cylinder', r, h }, { density: 140, friction: 0.5, restitution: 0.3, sound: 'can' }, 'cans');
        n++;
      }
    }
  }

  buildBoxes() {
    const s = 0.34;
    const cx = 5.6, cz = -2.9;
    const tapeMat = new THREE.MeshStandardMaterial({ color: '#a8875a', roughness: 0.6 });
    const boxMat = new THREE.MeshStandardMaterial({ color: '#c8a26b', roughness: 0.9 });
    const geo = new THREE.BoxGeometry(s, s, s);
    const tapeGeo = new THREE.BoxGeometry(s + 0.002, 0.002, 0.05);
    for (let row = 0; row < 3; row++) {
      const count = 3 - row;
      for (let k = 0; k < count; k++) {
        const b = new THREE.Mesh(geo, boxMat);
        const tape = new THREE.Mesh(tapeGeo, tapeMat);
        tape.position.y = s / 2;
        b.add(tape);
        b.position.set(cx, s / 2 + row * (s + 0.002) + 0.001, cz + (k - (count - 1) / 2) * (s + 0.01));
        this.add(b, { type: 'box', size: [s, s, s] }, { density: 14, friction: 0.6, restitution: 0.15, sound: 'cardboard' }, 'boxes');
      }
    }
  }

  buildDeskItems() {
    const top = this.room.desk.top;
    // Laptop (closed)
    const laptop = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.24), new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.8, roughness: 0.3 }));
    const logo = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), new THREE.MeshBasicMaterial({ color: '#f8fafc' }));
    logo.rotation.x = -Math.PI / 2;
    logo.position.y = 0.0105;
    laptop.add(shell, logo);
    laptop.position.set(4.55, top + 0.011, -5.05);
    laptop.rotation.y = 0.2;
    this.add(laptop, { type: 'box', size: [0.34, 0.02, 0.24] }, { density: 700, friction: 0.5, sound: 'thud' }, 'desk');

    // Mug
    const mug = new THREE.Group();
    const mugMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.3 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 20, 1, true), mugMat);
    mugMat.side = THREE.DoubleSide;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.04, 20), mugMat);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -0.049;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.007, 8, 16, Math.PI), mugMat);
    handle.rotation.z = -Math.PI / 2;
    handle.position.x = 0.04;
    mug.add(body, bottom, handle);
    mug.position.set(3.85, top + 0.051, -4.9);
    this.add(mug, { type: 'cylinder', r: 0.04, h: 0.1 }, { density: 350, friction: 0.5, restitution: 0.2, sound: 'ceramic' }, 'desk');

    // Pencil cup with pencils
    const cup = new THREE.Group();
    cup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.1, 16), new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.4 })));
    const pencilCols = ['#facc15', '#ef4444', '#22c55e', '#3b82f6'];
    pencilCols.forEach((c, i) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 6), new THREE.MeshStandardMaterial({ color: c }));
      p.position.set(Math.cos(i * 1.6) * 0.015, 0.05, Math.sin(i * 1.6) * 0.015);
      p.rotation.set(Math.sin(i) * 0.15, 0, Math.cos(i) * 0.15);
      cup.add(p);
    });
    cup.position.set(4.95, top + 0.051, -4.85);
    this.add(cup, { type: 'cylinder', r: 0.035, h: 0.1 }, { density: 300, sound: 'thud' }, 'desk');

    // Stack of books
    const bookCols = ['#7c3aed', '#0f766e'];
    bookCols.forEach((c, i) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.16), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
      b.position.set(4.15, top + 0.018 + i * 0.036, -5.25);
      b.rotation.y = i * 0.25;
      this.add(b, { type: 'box', size: [0.22, 0.035, 0.16] }, { density: 600, sound: 'thud' }, 'desk');
    });

    // Puzzle cube
    const faceCols = ['#ef4444', '#f97316', '#ffffff', '#facc15', '#22c55e', '#3b82f6'];
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.057, 0.057, 0.057), faceCols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 })));
    cube.position.set(3.7, top + 0.029, -5.22);
    this.add(cube, { type: 'box', size: [0.057, 0.057, 0.057] }, { density: 500, restitution: 0.3, sound: 'click' }, 'desk');

    // Soda can
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.122, 20), new THREE.MeshStandardMaterial({ color: '#0ea5e9', metalness: 0.7, roughness: 0.3 }));
    can.position.set(4.35, top + 0.062, -4.85);
    this.add(can, { type: 'cylinder', r: 0.033, h: 0.122 }, { density: 300, restitution: 0.25, sound: 'can' }, 'desk');
  }

  buildChair() {
    const chair = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.6 });
    const metal = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.8, roughness: 0.3 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.46), dark);
    seat.position.y = 0.45;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.44), dark);
    back.position.set(0.24, 0.75, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 10), metal);
    stem.position.y = 0.25;
    chair.add(seat, back, stem);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.04), metal);
      leg.position.set(Math.cos(a) * 0.15, 0.06, Math.sin(a) * 0.15);
      leg.rotation.y = -a;
      const caster = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), dark);
      caster.position.set(Math.cos(a) * 0.29, 0.025, Math.sin(a) * 0.29);
      chair.add(leg, caster);
    }
    chair.position.set(4.3, 0.0, -4.15);
    chair.rotation.y = -0.4;
    this.add(chair, {
      type: 'cylinder', r: 0.3, h: 0.05, offset: [0, 0.03, 0],
      extra: [
        { type: 'box', size: [0.48, 0.07, 0.46], offset: [0, 0.45, 0], density: 120 },
        { type: 'box', size: [0.06, 0.5, 0.44], offset: [0.24, 0.75, 0], density: 60 },
        { type: 'cylinder', r: 0.025, h: 0.36, offset: [0, 0.25, 0], density: 3000 },
      ],
    }, { density: 160, friction: 0.04, lowFriction: true, restitution: 0.05, angularDamping: 2, linearDamping: 0.3, sound: 'thud' }, 'chair');
  }

  buildBalls() {
    // Soccer ball
    const soccer = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 2), new THREE.MeshStandardMaterial({ map: T.checkerTexture('#ffffff', '#111111', 6), roughness: 0.5, flatShading: true }));
    soccer.position.set(-4.6, 0.11, -0.35);
    this.soccerBall = this.add(soccer, { type: 'sphere', r: 0.11 }, { density: 77, restitution: 0.7, friction: 0.6, linearDamping: 0.25, angularDamping: 0.4, sound: 'ball' }, 'soccer');

    // Basketball
    const bb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.7 }));
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.003, 4, 32), new THREE.MeshBasicMaterial({ color: '#111' }));
    const seam2 = seam.clone();
    seam2.rotation.y = Math.PI / 2;
    bb.add(seam, seam2);
    bb.position.set(-1.6, 0.12, 3.5);
    this.add(bb, { type: 'sphere', r: 0.12 }, { density: 83, restitution: 0.75, linearDamping: 0.2, angularDamping: 0.4, sound: 'ball' }, 'balls');

    // Beach ball
    const beachTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const ctx = c.getContext('2d');
      const cols = ['#ef4444', '#ffffff', '#3b82f6', '#ffffff', '#facc15', '#ffffff'];
      cols.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect((i * 256) / 6, 0, 256 / 6 + 1, 64); });
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const beach = new THREE.Mesh(new THREE.SphereGeometry(0.25, 32, 16), new THREE.MeshStandardMaterial({ map: beachTex, roughness: 0.35 }));
    beach.position.set(2.6, 0.25, -3.7);
    this.add(beach, { type: 'sphere', r: 0.25 }, { density: 1.6, restitution: 0.85, linearDamping: 0.4, angularDamping: 0.5, sound: 'ball' }, 'balls');

    // Tennis balls
    const tennisMat = new THREE.MeshStandardMaterial({ color: '#d9f99d', roughness: 0.95 });
    for (const [x, z] of [[-0.8, -3.2], [-1.0, -3.15], [5.5, 3.0], [0.6, 4.4], [-3.0, -3.4]]) {
      const t = new THREE.Mesh(new THREE.SphereGeometry(0.033, 16, 12), tennisMat);
      t.position.set(x, 0.033, z);
      this.add(t, { type: 'sphere', r: 0.033 }, { density: 370, restitution: 0.75, linearDamping: 0.15, angularDamping: 0.3, ccd: true, sound: 'ball' }, 'balls');
    }
  }

  /** Collectible figure on a round stand: one light, convex piece of plastic, so it topples in one go. */
  buildFigure(model) {
    model.position.set(-0.35, 0.001, -0.25);
    model.rotation.y = 0.25;
    const pts = [], v = new THREE.Vector3();
    // The stand as two exact rings, so the figure rests perfectly flat
    for (let i = 0; i < 48; i++) pts.push(Math.cos((i / 24) * Math.PI * 2) * 0.077, i < 24 ? 0 : 0.014, Math.sin((i / 24) * Math.PI * 2) * 0.077);
    model.updateMatrixWorld(true);
    const inverse = model.matrixWorld.clone().invert();
    model.traverse((o) => {
      if (!o.isMesh || o.material.name === 'stand') return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) pts.push(...v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyMatrix4(inverse));
    });
    this.add(model, { type: 'convex', points: new Float32Array(pts) },
      { density: 100, friction: 0.5, restitution: 0.25, angularDamping: 0.3, sound: 'click' }, 'figure');
  }

  buildSoftToys() {
    const bed = this.room.bed;
    const pillowMat = new THREE.MeshStandardMaterial({ map: T.fabricTexture('#fefefe', 'pillow'), roughness: 0.95 });
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.38), pillowMat);
      p.geometry = roundedPillow(0.62, 0.12, 0.38);
      p.position.set(bed.cx + sx * 0.36, 0.62, -5.12);
      this.add(p, { type: 'box', size: [0.6, 0.12, 0.36] }, { density: 25, friction: 0.9, restitution: 0.1, linearDamping: 0.6, angularDamping: 0.8, sound: 'soft' }, 'pillows');
    }
    // Teddy bear (compound of spheres)
    const fur = new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 1 });
    const snout = new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 1 });
    const black = new THREE.MeshBasicMaterial({ color: '#111' });
    const bear = new THREE.Group();
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); bear.add(m); return m; };
    add(new THREE.SphereGeometry(0.1, 20, 16), fur, 0, 0, 0).scale.set(1, 1.15, 0.9);
    add(new THREE.SphereGeometry(0.075, 20, 16), fur, 0, 0.16, 0);
    add(new THREE.SphereGeometry(0.03, 12, 8), fur, -0.055, 0.22, 0);
    add(new THREE.SphereGeometry(0.03, 12, 8), fur, 0.055, 0.22, 0);
    add(new THREE.SphereGeometry(0.03, 12, 8), snout, 0, 0.145, 0.065);
    add(new THREE.SphereGeometry(0.01, 8, 6), black, -0.028, 0.18, 0.065);
    add(new THREE.SphereGeometry(0.01, 8, 6), black, 0.028, 0.18, 0.065);
    add(new THREE.SphereGeometry(0.012, 8, 6), black, 0, 0.152, 0.093);
    for (const sx of [-1, 1]) {
      add(new THREE.SphereGeometry(0.04, 12, 10), fur, sx * 0.1, 0.03, 0.02);
      add(new THREE.SphereGeometry(0.045, 12, 10), fur, sx * 0.06, -0.09, 0.05);
    }
    bear.position.set(bed.cx - 0.45, 0.67, -4.6);
    this.add(bear, {
      type: 'sphere', r: 0.1,
      extra: [{ type: 'sphere', r: 0.075, offset: [0, 0.16, 0] }],
    }, { density: 60, friction: 0.9, restitution: 0.2, linearDamping: 0.4, angularDamping: 0.6, sound: 'soft' }, 'bear');

    // Floor cushions by the sofa
    const cushionMat = new THREE.MeshStandardMaterial({ map: T.fabricTexture('#f472b6', 'floorcushion'), roughness: 0.95 });
    for (const [x, z, r] of [[1.7, 3.9, 0.3], [4.9, 3.6, -0.5]]) {
      const c = new THREE.Mesh(roundedPillow(0.5, 0.14, 0.5), cushionMat);
      c.position.set(x, 0.071, z);
      c.rotation.y = r;
      this.add(c, { type: 'box', size: [0.48, 0.14, 0.48] }, { density: 30, friction: 0.9, restitution: 0.1, linearDamping: 0.5, angularDamping: 0.8, sound: 'soft' }, 'pillows');
    }
  }
}

function tilt(body) {
  const q = body.rotation();
  // world-space Y component of the body's local up vector
  return 1 - 2 * (q.x * q.x + q.z * q.z);
}

function roundedPillow(w, h, d) {
  const g = new THREE.SphereGeometry(0.5, 24, 12);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // squash a sphere into a puffy cushion
    const sx = Math.sign(x) * Math.pow(Math.abs(x * 2), 0.35) / 2;
    const sz = Math.sign(z) * Math.pow(Math.abs(z * 2), 0.35) / 2;
    pos.setXYZ(i, sx * w, y * h, sz * d);
  }
  g.computeVertexNormals();
  return g;
}
