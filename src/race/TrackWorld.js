import * as THREE from 'three';
import { canvasTexture, rand, checkerTexture } from '../world/textures.js';
import { lawnTexture, sandTexture, barkTexture } from '../world/park/parkTextures.js';
import { Builder } from '../world/Builder.js';
import { WALL_VISUAL } from './Track.js';

const std = (o) => new THREE.MeshStandardMaterial(o);

/** Look of each race map: sky, light, road, barriers and trackside scenery. */
export const THEMES = {
  speedway: {
    sky: ['#3f8fe0', '#cfe8ff', '#9fc4a0'], fog: ['#cfe8ff', 45, 140],
    hemi: ['#dbeeff', '#5f8a3a', 0.9], sun: ['#fff1d6', 3, [9, 16, 7]],
    road: () => std({ map: asphaltTexture('#4a4f58', '#ffffff'), roughness: 0.85 }),
    wall: ['#e53935', '#fafafa'], kerb: ['#e53935', '#ffffff'], map: ['rgba(95,158,58,0.55)', '#4a4f58', '#f8fafc'],
    ground: () => { const t = lawnTexture(); t.repeat.set(30, 30); return std({ map: t, roughness: 1 }); },
  },
  neon: {
    sky: ['#05061a', '#2a1150', '#070714'], fog: ['#120a2c', 25, 95],
    hemi: ['#8b9cff', '#3a1a5c', 2.6], sun: ['#d5dcff', 2.6, [-8, 16, -6]],
    road: () => std({ map: asphaltTexture('#20223a', '#22d3ee'), roughness: 0.35, metalness: 0.25, emissive: '#ffffff', emissiveMap: laneGlowTexture(), emissiveIntensity: 0.9 }),
    wall: ['#22d3ee', '#e879f9'], glow: 1.5, kerb: ['#e879f9', '#1e1b4b'], map: ['rgba(30,20,70,0.7)', '#4338ca', '#22d3ee'],
    ground: () => { const t = gridTexture(); t.repeat.set(75, 75); return std({ map: t, roughness: 0.6, metalness: 0.2, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 }); },
  },
  canyon: {
    sky: ['#e08a4a', '#ffe0b0', '#d99a62'], fog: ['#fcd9a8', 38, 130],
    hemi: ['#ffe9cf', '#a8643a', 0.95], sun: ['#ffd9a0', 3.1, [12, 11, 6]],
    road: () => std({ map: dirtTexture(), roughness: 1 }),
    wall: ['#a9713f', '#8a5a33'], kerb: ['#e7d3a8', '#b98a55'], map: ['rgba(200,130,80,0.55)', '#9a6238', '#ffe0b0'],
    ground: () => { const t = sandTexture().clone(); t.needsUpdate = true; t.repeat.set(26, 26); return std({ map: t, color: '#e8a574', roughness: 1 }); },
  },
  // Built by OrangeWorld.js
  orange: {
    sky: ['#1b7fe0', '#c9ecff', '#5cc3dc'], fog: ['#c9ecff', 70, 230],
    hemi: ['#e3f3ff', '#3f9db5', 1], sun: ['#fff3da', 3.1, [8, 16, 9]],
    map: ['rgba(31,163,196,0.5)', '#ff6a13', '#fff1dc'],
  },
};

export class TrackWorld extends Builder {
  constructor(scene, physics, track, themeId, kit) {
    super(scene, physics, `track-${themeId}`);
    this.track = track;
    this.themeId = themeId;
    this.theme = THEMES[themeId];
    this.kit = kit;
    const xs = track.samples.map((s) => s.p.x), zs = track.samples.map((s) => s.p.z);
    const m = 5;
    this.bounds = { minX: Math.min(...xs) - m, maxX: Math.max(...xs) + m, minZ: Math.min(...zs) - m, maxZ: Math.max(...zs) + m, maxY: 14, minY: -0.5 };

    this.buildGround();
    this.buildRoad();
    this.buildPads();
    this.buildStart();
    this.buildSigns();
    if (themeId === 'speedway') this.dressSpeedway();
    if (themeId === 'neon') this.dressNeon();
    if (themeId === 'canyon') this.dressCanyon();
  }

  /** Is (x, z) at least `gap` metres clear of the track edge? */
  clear(x, z, gap) {
    const lim = (this.track.halfWidth + gap) ** 2;
    return this.track.samples.every((s) => (s.p.x - x) ** 2 + (s.p.z - z) ** 2 > lim);
  }

  buildGround() {
    const T = this.theme;
    const g = this.mesh(new THREE.PlaneGeometry(150, 150), T.ground(), { cast: false });
    g.rotation.x = -Math.PI / 2;
    this.physics.staticBox(0, -0.5, 0, 150, 1, 150, { friction: 0.95, tag: { name: 'ground', surface: this.themeId === 'canyon' ? 'sand' : this.themeId === 'neon' ? 'default' : 'grass' } });
    const dome = this.mesh(new THREE.SphereGeometry(120, 32, 16), skyMaterial(T.sky), { cast: false, receive: false });
    dome.renderOrder = -1;
  }

  buildRoad() {
    const { track, theme, physics } = this;
    const hw = track.halfWidth;
    const { roads, walls } = track.addColliders(physics.RAPIER, physics.world);
    for (const r of roads) physics.tag(r, { name: 'road', surface: track.def.surface ?? 'default' });
    for (const w of walls) physics.tag(w, { name: 'wall', noCamera: true });

    const surface = track.ribbon(-hw, hw, 0);
    this.mesh(surface, theme.road(), { cast: false });

    // Kerbs: striped strips just inside the barriers
    const kerb = kerbTexture(...theme.kerb);
    const kerbMat = std({ map: kerb, roughness: 0.6 });
    for (const s of [-1, 1]) {
      const a = s * (hw - 0.15), b = s * hw;
      this.mesh(track.ribbon(Math.min(a, b), Math.max(a, b), 0.004), kerbMat, { cast: false });
    }
    // Barriers
    const wt = wallTexture(...theme.wall);
    const wallMat = std({ map: wt, roughness: 0.45, side: THREE.DoubleSide, ...(theme.glow ? { emissive: '#ffffff', emissiveMap: wt, emissiveIntensity: theme.glow } : {}) });
    for (const s of [-1, 1]) this.mesh(track.wallStrip(s, WALL_VISUAL), wallMat);

    // Embankment down to the ground, or a thin deck with pillars where the track bridges itself
    const bankMat = std({ color: { speedway: '#6d8f4a', neon: '#17152f', canyon: '#b3713f' }[this.themeId], roughness: 1, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      this.mesh(track.strip((q, i) => {
        const top = q.p.clone().addScaledVector(q.b, s * (hw + 0.06));
        if (track.isBridge(i)) return [top, top.clone().addScaledVector(q.n, -0.1)];
        const slope = 0.1 + Math.max(0, top.y) * 0.45;
        return [top, new THREE.Vector3(top.x + q.b.x * s * slope, -0.02, top.z + q.b.z * s * slope)];
      }), bankMat);
    }
    this.mesh(track.strip((q) => [q.p.clone().addScaledVector(q.b, hw + 0.06).addScaledVector(q.n, -0.1), q.p.clone().addScaledVector(q.b, -hw - 0.06).addScaledVector(q.n, -0.1)]), std({ color: '#2b2d3a', roughness: 0.9, side: THREE.DoubleSide }));
    const pillar = std({ color: '#8b90a5', roughness: 0.6 });
    for (let i = 0; i < track.count; i += Math.round(1.2 / track.step)) {
      if (!track.isBridge(i)) continue;
      const s = track.at(i);
      for (const side of [-1, 1]) {
        const p = track.point(i, side * (hw - 0.05));
        // Never stand a pillar on the road below
        const blocked = track.samples.some((q) => q.p.y < s.p.y - 0.4 && Math.hypot(q.p.x - p.x, q.p.z - p.z) < hw + 0.2);
        if (!blocked) this.cylinder(p.x, (p.y - 0.1) / 2, p.z, 0.06, p.y - 0.1, pillar, { seg: 10 });
      }
    }
  }

  buildPads() {
    const { track } = this;
    this.padTex = chevronTexture();
    const mat = new THREE.MeshBasicMaterial({ map: this.padTex, transparent: true, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
    for (const p of track.pads) this.mesh(track.ribbon(p.lat - p.half, p.lat + p.half, 0.008, { from: p.i, to: p.i + p.len }), mat, { cast: false, receive: false });
  }

  buildStart() {
    const { track } = this;
    const hw = track.halfWidth;
    const check = checkerTexture('#ffffff', '#111111', 8);
    const lineMat = std({ map: check, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    const line = track.ribbon(-hw + 0.15, hw - 0.15, 0.006, { from: -1, to: 1 });
    const uv = line.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, Math.floor(i / 2) * 0.2);
    this.mesh(line, lineMat, { cast: false });
    // Grid boxes
    const boxMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
    for (let s = 0; s < 6; s++) {
      const g = track.gridSlot(s);
      const near = track.nearest(g.position, g.index);
      const i = g.index + Math.round(0.28 / track.step);
      this.mesh(track.ribbon(near.lat - 0.15, near.lat + 0.15, 0.006, { from: i, to: i + 1 }), boxMat, { cast: false, receive: false }).scale.set(1, 1, 1);
    }
    // Gantry
    const s = track.at(0);
    const post = std({ color: '#e5e7eb', roughness: 0.4, metalness: 0.4 });
    const h = 1.15;
    const ends = [-1, 1].map((side) => track.point(0, side * (hw + 0.2)));
    for (const e of ends) this.cylinder(e.x, e.y + h / 2 - 0.1, e.z, 0.045, h + 0.3, post, { seg: 12 });
    const banner = this.mesh(new THREE.BoxGeometry(0.06, 0.34, hw * 2 + 0.5), [std({ color: '#111' }), std({ color: '#111' }), post, post, post, post]);
    const tex = bannerTexture(this.themeId);
    // The face towards the oncoming cars reads START / FINISH the right way round
    banner.material[1] = new THREE.MeshBasicMaterial({ map: tex });
    banner.material[0] = new THREE.MeshBasicMaterial({ map: tex });
    banner.position.set(s.p.x, s.p.y + h, s.p.z);
    banner.rotation.y = track.yawAt(0);
    // Start lights (driven by the race countdown)
    this.lights = [-0.24, 0, 0.24].map((o) => {
      const m = this.mesh(new THREE.SphereGeometry(0.055, 14, 10), std({ color: '#3b0a0a', emissive: '#ff2020', emissiveIntensity: 0 }), { cast: false });
      m.position.copy(track.point(0, o)).add(new THREE.Vector3(-s.t.x * 0.05, h - 0.24, -s.t.z * 0.05));
      return m;
    });
  }

  /** n = lamps lit red (0…3), or 'go' for green. */
  setLights(n) {
    this.lights.forEach((l, i) => {
      l.material.emissive.set(n === 'go' ? '#22ff66' : '#ff2020');
      l.material.emissiveIntensity = n === 'go' || i < n ? 3 : 0;
    });
  }

  /** Chevron boards on the outside of the tight corners. */
  buildSigns() {
    const { track } = this;
    const N = track.count;
    const mats = [-1, 1].map((dir) => new THREE.MeshBasicMaterial({ map: signTexture(dir, this.themeId === 'neon'), side: THREE.DoubleSide }));
    const geo = new THREE.PlaneGeometry(0.5, 0.26);
    let last = -99;
    for (let i = 0; i < N; i++) {
      const k = track.samples[i].k;
      if (Math.abs(k) < 0.26 || i - last < 0.95 / track.step || track.isBridge(i)) continue;
      last = i;
      const side = k > 0 ? -1 : 1; // outside of the bend
      const p = track.point(i, side * (track.halfWidth + 0.16));
      const sign = this.mesh(geo, mats[k > 0 ? 1 : 0], { receive: false });
      sign.position.set(p.x, p.y + 0.3, p.z);
      const c = track.point(i, 0);
      sign.lookAt(c.x, p.y + 0.3, c.z);
    }
  }

  // ───────────────────────── scenery ─────────────────────────

  /** Scatter `n` items on free ground; `fn(x, z, r)` builds one. */
  scatter(n, gap, spread, seed, fn) {
    const r = rand(seed);
    const B = this.bounds;
    let placed = 0;
    const used = [];
    for (let tries = 0; tries < n * 30 && placed < n; tries++) {
      const x = B.minX - spread + r() * (B.maxX - B.minX + spread * 2);
      const z = B.minZ - spread + r() * (B.maxZ - B.minZ + spread * 2);
      if (!this.clear(x, z, gap) || used.some(([a, b]) => Math.hypot(a - x, b - z) < gap)) continue;
      used.push([x, z]);
      fn(x, z, r);
      placed++;
    }
  }

  tyreStack(x, z, y = 0) {
    this.tyreGeo ??= new THREE.TorusGeometry(0.1, 0.045, 10, 18);
    this.tyreMats ??= [std({ color: '#1f2937', roughness: 0.9 }), std({ color: '#f8fafc', roughness: 0.8 }), std({ color: '#dc2626', roughness: 0.8 })];
    for (let i = 0; i < 3; i++) {
      const t = this.mesh(this.tyreGeo, this.tyreMats[i]);
      t.rotation.x = Math.PI / 2;
      t.position.set(x, y + 0.045 + i * 0.085, z);
    }
  }

  dressSpeedway() {
    // Trees
    const bark = std({ map: barkTexture(), roughness: 0.95 });
    const leaves = ['#3f8f2f', '#4f9a34', '#2f6b25'].map((c) => std({ color: c, roughness: 0.9, flatShading: true }));
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.16, 1, 8), leafGeo = new THREE.IcosahedronGeometry(1, 1);
    this.scatter(34, 1.7, 14, 5, (x, z, r) => {
      const s = 0.9 + r() * 0.6, h = 2 * s;
      const t = this.mesh(trunkGeo, bark);
      t.scale.set(s, h, s);
      t.position.set(x, h / 2, z);
      for (let k = 0; k < 3; k++) {
        const l = this.mesh(leafGeo, leaves[(k + Math.floor(r() * 3)) % 3]);
        l.position.set(x + (k ? (r() - 0.5) * s : 0), h + 0.3 * s + (k ? 0 : 0.5 * s), z + (k ? (r() - 0.5) * s : 0));
        l.scale.setScalar((k ? 0.8 : 1.1) * s);
      }
    });
    this.scatter(26, 0.5, 2, 9, (x, z, r) => this.model(this.kit, 'mushroom', x, 0, z, { scale: 0.6 + r() * 0.8, yaw: r() * 6 }));
    this.scatter(9, 0.75, 0, 15, (x, z) => this.tyreStack(x, z));
    this.scatter(5, 1.3, 1, 21, (x, z, r) => this.model(this.kit, 'umbrella', x, 0, z, { yaw: r() * 6 }));
    // Grandstand full of toy blocks along the start straight
    this.grandstand();
  }

  grandstand(y = 0) {
    const { track } = this;
    const p = track.point(4, track.halfWidth + 1.5);
    if (!this.clear(p.x, p.z, 0.6)) return;
    const g = new THREE.Group();
    const step = std({ color: '#cbd5e1', roughness: 0.7 });
    const cols = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899'].map((c) => std({ color: c, roughness: 0.5 }));
    const body = new THREE.CapsuleGeometry(0.055, 0.1, 4, 8), head = new THREE.SphereGeometry(0.05, 10, 8);
    const skin = std({ color: '#ffd9b3', roughness: 0.6 });
    this.crowd = [];
    for (let r = 0; r < 4; r++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(6, 0.18 * (r + 1), 0.36), step);
      b.position.set(0, 0.09 * (r + 1), r * 0.36);
      b.castShadow = b.receiveShadow = true;
      g.add(b);
      for (let i = 0; i < 20; i++) {
        if ((i * 7 + r * 3) % 9 === 0) continue;
        const fan = new THREE.Group();
        const m = new THREE.Mesh(body, cols[(i * 5 + r * 2) % 6]);
        m.position.y = 0.1;
        const h = new THREE.Mesh(head, skin);
        h.position.y = 0.24;
        fan.add(m, h);
        fan.position.set(-2.85 + i * 0.3, 0.18 * (r + 1), r * 0.36);
        fan.userData = { y: fan.position.y, phase: i * 0.45 + r };
        g.add(fan);
        this.crowd.push(fan);
      }
    }
    const s = track.at(4);
    g.position.set(p.x, y, p.z);
    g.rotation.y = Math.atan2(s.b.x, s.b.z);
    this.group.add(g);
  }

  dressNeon() {
    const cols = ['#22d3ee', '#e879f9', '#a3e635', '#facc15', '#60a5fa'];
    const win = [0, 1, 2].map((i) => windowTexture(i));
    this.scatter(46, 1.3, 13, 3, (x, z, r) => {
      const w = 0.9 + r() * 1.5, d = 0.9 + r() * 1.5, h = 1.2 + r() ** 2 * 8;
      if (!this.clear(x, z, 0.4 + Math.max(w, d) * 0.75)) return;
      const t = win[Math.floor(r() * 3)].clone();
      t.needsUpdate = true;
      t.repeat.set(Math.max(1, Math.round(w)), Math.max(1, Math.round(h * 0.7)));
      const side = std({ color: '#0f1022', emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.4 });
      const top = std({ color: '#15162c' });
      const b = this.mesh(new THREE.BoxGeometry(w, h, d), [side, side, top, top, side, side]);
      b.position.set(x, h / 2, z);
      const c = cols[Math.floor(r() * cols.length)];
      const edge = this.mesh(new THREE.BoxGeometry(w + 0.06, 0.06, d + 0.06), new THREE.MeshBasicMaterial({ color: c }), { cast: false, receive: false });
      edge.position.set(x, h, z);
    });
    // Glowing rings over the track
    this.rings = [];
    for (const [at, c] of [[0.13, '#e879f9'], [0.42, '#22d3ee'], [0.7, '#a3e635'], [0.9, '#facc15']]) {
      const i = Math.round(at * this.track.count);
      const s = this.track.at(i);
      const ring = this.mesh(new THREE.TorusGeometry(this.track.halfWidth + 0.28, 0.045, 10, 48), new THREE.MeshBasicMaterial({ color: c }), { cast: false, receive: false });
      ring.position.copy(s.p);
      ring.lookAt(s.p.clone().add(s.t));
      this.rings.push(ring);
    }
    // Stars in the sky
    const pts = [];
    const r = rand(77);
    for (let i = 0; i < 700; i++) {
      const a = r() * Math.PI * 2, e = 0.08 + r() * 1.4;
      pts.push(Math.cos(a) * Math.cos(e) * 85, Math.sin(e) * 85, Math.sin(a) * Math.cos(e) * 85);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#dbeafe', size: 1.6, sizeAttenuation: false, fog: false })));
  }

  dressCanyon() {
    this.scatter(20, 2.0, 12, 4, (x, z, r) => this.model(this.kit, `mesa_${Math.floor(r() * 3)}`, x, -0.05, z, { scale: 0.8 + r() * 0.9, yaw: r() * 6 }));
    // A ring of big mesas on the horizon
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      this.model(this.kit, `mesa_${i % 3}`, Math.cos(a) * (48 + (i % 4) * 6), -0.3, Math.sin(a) * (42 + (i % 5) * 5), { scale: 5 + (i % 3) * 2, yaw: i });
    }
    this.scatter(32, 0.6, 5, 8, (x, z, r) => this.model(this.kit, 'cactus', x, 0, z, { scale: 0.45 + r() * 0.75, yaw: r() * 6 }));
    this.scatter(34, 0.45, 5, 12, (x, z, r) => this.model(this.kit, `rock_${Math.floor(r() * 3)}`, x, -0.04, z, { scale: 0.25 + r() * 0.8, yaw: r() * 6 }));
  }

  update(dt, elapsed) {
    this.padTex.offset.y = -elapsed * 1.6;
    this.crowd?.forEach((f) => { f.position.y = f.userData.y + Math.max(0, Math.sin(elapsed * 6 + f.userData.phase)) * 0.07; });
    this.rings?.forEach((r, i) => r.scale.setScalar(1 + Math.sin(elapsed * 3 + i * 1.6) * 0.025));
  }

  drawMap(ctx, X, Z, s) {
    const [, road, line] = this.theme.map;
    const path = () => {
      ctx.beginPath();
      this.track.samples.forEach((q, i) => (i % 3 === 0) && (i ? ctx.lineTo(X(q.p.x), Z(q.p.z)) : ctx.moveTo(X(q.p.x), Z(q.p.z))));
      ctx.closePath();
      ctx.stroke();
    };
    ctx.lineJoin = 'round';
    ctx.strokeStyle = line;
    ctx.lineWidth = this.track.def.width * s + 3;
    path();
    ctx.strokeStyle = road;
    ctx.lineWidth = this.track.def.width * s;
    path();
    const a = this.track.point(0, -this.track.halfWidth), b = this.track.point(0, this.track.halfWidth);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(a.x), Z(a.z));
    ctx.lineTo(X(b.x), Z(b.z));
    ctx.stroke();
  }
}

// ───────────────────────── textures & materials ─────────────────────────

export function skyMaterial([top, horizon, bottom]) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, horizon: { value: new THREE.Color(horizon) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, min(1.0, -h * 4.0));
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      }`,
  });
}

/** Road textures: u = across the track, v = metres along (one repeat per metre… per 2 m). */
function roadCanvas(key, draw) {
  const t = canvasTexture(key, 512, 512, draw);
  t.repeat.set(1, 0.5);
  return t;
}

function asphaltTexture(base, paint) {
  return roadCanvas(`road-${base}`, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const r = rand(17);
    for (let i = 0; i < 16000; i++) {
      ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.18})` : `rgba(255,255,255,${r() * 0.09})`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; // rubbered-in groove
    ctx.fillRect(w * 0.28, 0, w * 0.12, h);
    ctx.fillRect(w * 0.58, 0, w * 0.12, h);
    ctx.fillStyle = paint;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(w / 2 - 5, 0, 10, h * 0.45);
    ctx.globalAlpha = 1;
  });
}

function laneGlowTexture() {
  return roadCanvas('road-glow', (ctx, w, h) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(w / 2 - 5, 0, 10, h * 0.45);
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(w * 0.1, 0, 5, h);
    ctx.fillRect(w * 0.9 - 5, 0, 5, h);
  });
}

function dirtTexture() {
  return roadCanvas('road-dirt', (ctx, w, h) => {
    ctx.fillStyle = '#b87848';
    ctx.fillRect(0, 0, w, h);
    const r = rand(23);
    for (let i = 0; i < 22000; i++) {
      ctx.fillStyle = r() < 0.5 ? `rgba(90,48,20,${r() * 0.3})` : `rgba(255,214,160,${r() * 0.25})`;
      const s = 1 + r() * 3;
      ctx.fillRect(r() * w, r() * h, s, s);
    }
    for (const u of [0.3, 0.42, 0.6, 0.72]) {
      const g = ctx.createLinearGradient(w * (u - 0.04), 0, w * (u + 0.04), 0);
      g.addColorStop(0, 'rgba(80,42,18,0)');
      g.addColorStop(0.5, 'rgba(80,42,18,0.4)');
      g.addColorStop(1, 'rgba(80,42,18,0)');
      ctx.fillStyle = g;
      ctx.fillRect(w * (u - 0.04), 0, w * 0.08, h);
    }
  });
}

function stripes(key, a, b, repeat) {
  const t = canvasTexture(key, 16, 128, (ctx, w, h) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, w, h / 2);
    ctx.fillStyle = b;
    ctx.fillRect(0, h / 2, w, h / 2);
  });
  t.repeat.set(1, repeat);
  return t;
}
const kerbTexture = (a, b) => stripes(`kerb-${a}`, a, b, 2.5);
const wallTexture = (a, b) => stripes(`wall-${a}`, a, b, 0.5);

function gridTexture() {
  return canvasTexture('neon-grid', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0a0a1e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5b21b6';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, w, h);
  });
}

function windowTexture(seed) {
  return canvasTexture(`windows-${seed}`, 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, w, h);
    const r = rand(seed * 31 + 5);
    const cols = ['#fde68a', '#67e8f9', '#f0abfc', '#fca5a5'];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      if (r() < 0.45) continue;
      ctx.fillStyle = cols[Math.floor(r() * cols.length)];
      ctx.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
    }
  });
}

function chevronTexture() {
  const t = canvasTexture('turbo-pad', 128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 22;
    for (const y of [-32, 32, 96, 160]) {
      ctx.beginPath();
      ctx.moveTo(8, y + 28);
      ctx.lineTo(w / 2, y - 28);
      ctx.lineTo(w - 8, y + 28);
      ctx.stroke();
    }
  });
  t.repeat.set(1, 1.8);
  return t;
}

function signTexture(dir, neon) {
  return canvasTexture(`sign-${dir}-${neon}`, 256, 128, (ctx, w, h) => {
    ctx.fillStyle = neon ? '#1e1b4b' : '#dc2626';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = neon ? '#f0abfc' : '#ffffff';
    ctx.lineWidth = 20;
    for (let i = 0; i < 3; i++) {
      const x = w / 2 + (i - 1) * 72;
      ctx.beginPath();
      ctx.moveTo(x - dir * 18, 20);
      ctx.lineTo(x + dir * 18, h / 2);
      ctx.lineTo(x - dir * 18, h - 20);
      ctx.stroke();
    }
  });
}

function bannerTexture(id) {
  return canvasTexture(`banner-${id}`, 1024, 128, (ctx, w, h) => {
    const cols = { speedway: ['#b91c1c', '#ffffff'], neon: ['#1e1b4b', '#67e8f9'], canyon: ['#7c2d12', '#fde68a'], orange: ['#1e3a8a', '#fde047'] }[id];
    ctx.fillStyle = cols[0];
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#fff' : '#111';
      ctx.fillRect(i * 16, j * 32, 16, 32);
      ctx.fillRect(w - 128 + i * 16, j * 32, 16, 32);
    }
    ctx.fillStyle = cols[1];
    ctx.font = '900 84px Arial Black, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START / FINISH', w / 2, h / 2 + 6, w - 300);
  });
}
