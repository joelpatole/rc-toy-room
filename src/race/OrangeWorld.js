import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackWorld, skyMaterial } from './TrackWorld.js';
import { canvasTexture, rand } from '../world/textures.js';
import { sandTexture, waterTexture } from '../world/park/parkTextures.js';

const std = (o) => new THREE.MeshStandardMaterial(o);
const ORANGE = '#ff6a13', BLUE = '#1d4ed8';
const VOLCANO = { x: -22.3, z: -6.8, r: 3.9, h: 9.4 };

/**
 * The giant orange toy track: bright plastic road on blue posts, high above a
 * bay, with loops, a corkscrew and a jump. Rules and riding are in Race.js,
 * the shape is `orange` in tracks.js.
 */
export class OrangeWorld extends TrackWorld {
  buildGround() {
    const wt = waterTexture().clone();
    wt.needsUpdate = true;
    wt.repeat.set(46, 46);
    this.seaTex = wt;
    this.sea = this.mesh(new THREE.CircleGeometry(170, 64), std({ color: '#1fa3c4', map: wt, roughness: 0.18, metalness: 0.1 }), { cast: false });
    this.sea.rotation.x = -Math.PI / 2;
    // Cars that miss the jump sink out of sight before they are put back
    this.physics.staticBox(0, -1.5, 0, 200, 1, 200, { friction: 0.9, tag: { name: 'ground', surface: 'default' } });
    this.mesh(new THREE.SphereGeometry(180, 32, 16), skyMaterial(this.theme.sky), { cast: false, receive: false }).renderOrder = -1;
  }

  buildRoad() {
    const { track, physics } = this;
    const hw = track.halfWidth;
    const { roads, walls } = track.addColliders(physics.RAPIER, physics.world);
    for (const r of roads) physics.tag(r, { name: 'road', surface: 'default' });
    for (const w of walls) physics.tag(w, { name: 'wall', noCamera: true });

    // One moulded cross-section: flat road, rounded side rails, thin underside
    const plastic = std({ color: ORANGE, roughness: 0.32, emissive: ORANGE, emissiveIntensity: 0.14, side: THREE.DoubleSide });
    // A little glow of its own keeps the undersides of the loops orange
    const deck = std({ map: plasticTexture(), roughness: 0.36, emissive: '#ffffff', emissiveMap: plasticTexture(), emissiveIntensity: 0.22, side: THREE.DoubleSide });
    const runs = [...track.roadRuns, ...track.guides.map((g) => [g.a, g.b])];
    const rail = (s) => [[hw, 0], [hw, 0.115], [hw + 0.02, 0.14], [hw + 0.06, 0.14], [hw + 0.08, 0.115], [hw + 0.08, -0.07]].map(([l, h]) => [s * l, h]);
    const sweep = (q, line) => line.map(([l, h]) => q.p.clone().addScaledVector(q.b, l).addScaledVector(q.n, h));
    // Several strips side by side: single wide quads would show their diagonals where the road twists
    const across = (half, h, n) => Array.from({ length: n + 1 }, (_, i) => [half * ((2 * i) / n - 1), h]);
    for (const [a, b] of runs) {
      const twisty = track.at(a).kind === 'guide';
      const top = across(hw, 0, twisty ? 12 : 4), under = across(hw + 0.08, -0.07, twisty ? 12 : 1);
      this.mesh(track.strip((q) => sweep(q, top), a, b), deck);
      for (const s of [-1, 1]) this.mesh(track.strip((q) => sweep(q, rail(s)), a, b), plastic);
      this.mesh(track.strip((q) => sweep(q, under), a, b), plastic, { cast: false });
    }
    this.buildJoints();
    this.buildPosts();
    for (const g of track.guides) this.buildStand(g);
    this.buildBoosters();
  }

  /** Blue clips where two lengths of track join. */
  buildJoints() {
    const { track } = this;
    const hw = track.halfWidth + 0.11, n = Math.round(4.8 / track.step), mx = new THREE.Matrix4();
    const spots = [];
    for (let i = 6; i < track.count; i += n) if (track.at(i).kind !== 'gap') spots.push(track.at(i));
    const clip = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.07, hw * 2), std({ color: BLUE, roughness: 0.4 }), spots.length);
    spots.forEach((s, k) => clip.setMatrixAt(k, mx.makeBasis(s.t, s.n, s.b).setPosition(s.p.clone().addScaledVector(s.n, -0.1))));
    clip.castShadow = clip.receiveShadow = true;
    clip.frustumCulled = false;
    this.group.add(clip);
  }

  /** Posts from the road down to the sea, wherever nothing is in the way. */
  buildPosts() {
    const { track } = this;
    const posts = [], feet = [], reach = track.halfWidth + 0.3;
    for (let i = 10; i < track.count; i += Math.round(3.4 / track.step)) {
      const s = track.at(i);
      if (s.kind !== 'road') continue;
      for (const side of [-1, 1]) {
        const p = track.point(i, side * track.halfWidth * 0.72, -0.1);
        if (track.samples.some((q) => q.p.y < p.y - 0.4 && Math.hypot(q.p.x - p.x, q.p.z - p.z) < reach)) continue;
        if (Math.hypot(p.x - VOLCANO.x, p.z - VOLCANO.z) < VOLCANO.r) continue;
        posts.push([p.x, p.y, p.z]);
        feet.push([p.x, 0.03, p.z]);
      }
    }
    const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.075, 1, 10).translate(0, -0.5, 0), std({ color: '#2563eb', roughness: 0.4 }), posts.length);
    const mx = new THREE.Matrix4();
    posts.forEach(([x, y, z], i) => post.setMatrixAt(i, mx.makeScale(1, y + 0.4, 1).setPosition(x, y, z)));
    post.castShadow = post.receiveShadow = true;
    post.frustumCulled = false;
    this.group.add(post);
    this.instances(new THREE.CylinderGeometry(0.2, 0.26, 0.12, 16), std({ color: '#facc15', roughness: 0.5 }), feet).frustumCulled = false;
  }

  /** Frames that hold up a loop or a corkscrew. */
  buildStand(g) {
    const { track } = this;
    const blue = std({ color: BLUE, roughness: 0.4 }), yellow = std({ color: '#facc15', roughness: 0.45 });
    const from = track.at(g.a), hw = track.halfWidth;
    const dir = from.t.clone().setY(0).normalize(), right = from.b;
    const at = (f, l, y) => from.p.clone().addScaledVector(dir, f).addScaledVector(right, l).setY(y);
    const yaw = track.yawAt(g.a);
    if (g.piece.loop) {
      let top = from;
      for (let i = g.a; i < g.b; i++) if (track.at(i).p.y > top.p.y) top = track.at(i);
      const f = top.p.clone().sub(from.p).dot(dir), y = top.p.y + 0.2, shift = g.piece.loop.shift;
      const l0 = Math.min(0, shift) - hw - 0.55, l1 = Math.max(0, shift) + hw + 0.55;
      for (const l of [l0, l1]) {
        const p = at(f, l, y / 2);
        this.cylinder(p.x, p.y, p.z, 0.13, y, blue, { r2: 0.1, seg: 14, collide: false });
        const cap = at(f, l, y);
        this.mesh(new THREE.SphereGeometry(0.2, 18, 12), yellow).position.copy(cap);
      }
      const bar = this.mesh(new THREE.CylinderGeometry(0.09, 0.09, l1 - l0, 14), blue);
      bar.position.copy(at(f, (l0 + l1) / 2, y));
      bar.rotation.set(Math.PI / 2, 0, 0);
      bar.rotation.order = 'YXZ';
      bar.rotation.y = yaw;
      const sign = this.mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: signTexture('LOOP!'), side: THREE.DoubleSide }), { receive: false });
      sign.position.copy(at(f - 0.12, (l0 + l1) / 2, y + 0.5));
      sign.rotation.y = yaw - Math.PI / 2;
      return;
    }
    const { r, len } = g.piece.cork;
    const R = Math.hypot(r, hw) + 0.3;
    for (const u of [0.02, 0.27, 0.5, 0.73, 0.98]) {
      const c = at(len * u, 0, from.p.y + r);
      const ring = this.mesh(new THREE.TorusGeometry(R, 0.08, 12, 56), u === 0.5 ? yellow : blue);
      ring.position.copy(c);
      ring.rotation.y = yaw + Math.PI / 2;
      const h = c.y - R;
      if (h > 0.2) this.cylinder(c.x, h / 2, c.z, 0.11, h, blue, { r2: 0.09, seg: 12, collide: false });
    }
  }

  /** Booster gates: wheel houses on both sides of every wide pad, joined by an arch. */
  buildBoosters() {
    const { track } = this;
    const house = std({ color: '#1e3a8a', roughness: 0.4 }), trim = std({ color: '#facc15', roughness: 0.4 });
    const rubber = std({ color: '#111827', roughness: 0.8 }), glow = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const parts = new Map([[house, []], [trim, []], [rubber, []], [glow, []]]);
    for (const pad of track.pads.filter((p) => p.wide)) {
      const s = track.at(pad.i + Math.round(pad.len / 2));
      const m = new THREE.Matrix4().makeBasis(s.t, s.n, s.b).setPosition(s.p);
      const part = (geo, mat, x, y, z) => parts.get(mat).push(geo.translate(x, y, z).applyMatrix4(m));
      const w = track.halfWidth + 0.3;
      for (const z of [-w, w]) {
        part(new THREE.BoxGeometry(1.2, 0.42, 0.34), house, 0, 0.16, z);
        part(new THREE.BoxGeometry(1.24, 0.05, 0.38), trim, 0, 0.39, z);
        part(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 20), rubber, 0, 0.47, z);
        part(new THREE.CylinderGeometry(0.08, 0.08, 0.13, 14), trim, 0, 0.47, z);
        part(new THREE.BoxGeometry(0.09, 0.75, 0.09), house, 0.45, 0.72, z);
      }
      part(new THREE.BoxGeometry(0.12, 0.13, w * 2 + 0.1), house, 0.45, 1.1, 0);
      part(new THREE.BoxGeometry(0.02, 0.05, w * 2 - 0.3), glow, 0.385, 1.1, 0);
    }
    for (const [mat, geos] of parts) this.mesh(mergeGeometries(geos), mat);
  }

  buildSigns() {
    this.dress();
  }

  // ───────────────────────── scenery ─────────────────────────

  dress() {
    this.volcano();
    this.shark();
    this.islands();
    this.sky();
    this.grandstand(this.track.at(4).p.y - 0.55);
    const p = this.track.point(4, this.track.halfWidth + 2.05);
    this.box(p.x, (p.y - 0.6) / 2, p.z, 6.6, p.y - 0.6, 2, std({ color: '#2563eb', roughness: 0.5 }), { collide: false });
  }

  /** A sand bank with a green top at sea level. */
  isle(x, z, r, h = 0.5) {
    this.sandMat ??= (() => { const t = sandTexture().clone(); t.needsUpdate = true; t.repeat.set(4, 4); return std({ map: t, color: '#ffe3ad', roughness: 1 }); })();
    this.grassMat ??= std({ color: '#5fae3c', roughness: 1 });
    const ball = this.ballGeo ??= new THREE.SphereGeometry(1, 40, 20);
    for (const [k, y, mat] of [[1, 0, this.sandMat], [0.72, h * 0.3, this.grassMat]]) {
      const m = this.mesh(ball, mat, { cast: false });
      m.scale.set(r * k, h * (k === 1 ? 1 : 0.95), r * k);
      m.position.set(x, y, z);
    }
  }

  islands() {
    const r = rand(12);
    const palms = (x, z, R, h, n) => {
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = R * (0.15 + r() * 0.5), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (this.clear(px, pz, 1.1)) this.model(this.kit, r() < 0.5 ? 'palm_a' : 'palm_b', px, h * (1 - (d / R) ** 2) * 0.95, pz, { yaw: r() * 6, scale: 0.8 + r() * 0.5 });
      }
    };
    // [x, z, radius, height, palms]
    for (const [x, z, R, h, n] of [[13, 9.5, 5.6, 0.8, 9], [-2, 13.6, 4, 0.6, 5], [16, -14.2, 3.4, 0.5, 4], [38, -1, 3.8, 0.6, 5], [-37, 9, 5, 0.8, 7], [-5, -15, 3.6, 0.6, 5], [-3, 31, 6, 0.8, 8], [37, 25, 5, 0.7, 6]]) {
      this.isle(x, z, R, h);
      palms(x, z, R, h, n);
    }
    this.model(this.kit, 'castle', 13, 0.7, 9.4, { scale: 2.2, yaw: 0.6 });
    this.model(this.kit, 'lighthouse', 37.6, 0.5, -1, { scale: 1.6 });
    this.model(this.kit, 'ship', 24, -0.1, 30, { scale: 2, yaw: 0.5 });
    this.model(this.kit, 'ship', -42, -0.1, -24, { scale: 1.8, yaw: 2.3 });
    this.model(this.kit, 'umbrella', -1, 0.55, 14.4, { scale: 1.6, yaw: 1 });
    this.model(this.kit, 'crab', 14.6, 0.62, 11.4, { scale: 4, yaw: 2 });
    // Far coast
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + r() * 0.1, d = 105 + r() * 25;
      const m = this.mesh(this.ballGeo, this.grassMat, { cast: false });
      m.scale.set(9 + r() * 12, 4 + r() * 9, 9 + r() * 12);
      m.position.set(Math.cos(a) * d, -1.5, Math.sin(a) * d);
    }
  }

  /** The spiral climbs around it. */
  volcano() {
    const { x, z, r, h } = VOLCANO;
    const prof = [[r, -0.3], [r * 0.93, 0.5], [r * 0.7, h * 0.28], [r * 0.5, h * 0.55], [r * 0.36, h * 0.82], [r * 0.32, h], [r * 0.24, h], [r * 0.2, h * 0.9]];
    const geo = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 36);
    const pos = geo.attributes.position, col = [], c = new THREE.Color();
    const grass = new THREE.Color('#4d9a3a'), rock = new THREE.Color('#6b4636'), ash = new THREE.Color('#3b2a28');
    for (let i = 0; i < pos.count; i++) {
      const X = pos.getX(i), Y = pos.getY(i), Z = pos.getZ(i), a = Math.atan2(Z, X), k = 1 + 0.07 * Math.sin(a * 5 + Y) + 0.05 * Math.sin(a * 9 - Y * 2);
      pos.setXYZ(i, X * k, Y, Z * k);
      const u = Y / h;
      c.copy(u < 0.35 ? grass : rock).lerp(u < 0.35 ? rock : ash, u < 0.35 ? THREE.MathUtils.smoothstep(u, 0.12, 0.35) : THREE.MathUtils.smoothstep(u, 0.5, 1));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    this.mesh(geo, std({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })).position.set(x, 0, z);
    this.isle(x, z, r + 1.6, 0.45);
    this.lava = std({ color: '#7a1500', emissive: '#ff5a12', emissiveIntensity: 2.2, roughness: 0.6 });
    const pool = this.mesh(new THREE.CircleGeometry(r * 0.27, 24), this.lava, { cast: false });
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x, h * 0.95, z);
    // Streams down the sides
    for (const [a, len] of [[0.5, 0.72], [2.3, 0.55], [4.1, 0.8], [5.4, 0.45]]) {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const y = h * (1.01 - (i / 12) * len), rr = radiusAt(prof, y), t = a + Math.sin(i * 0.9 + a) * 0.13;
        const k = 1 + 0.07 * Math.sin(t * 5 + y) + 0.05 * Math.sin(t * 9 - y * 2);
        pts.push(new THREE.Vector3(x + Math.cos(t) * rr * k, y, z + Math.sin(t) * rr * k));
      }
      this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.13, 8), this.lava, { cast: false });
    }
    // Smoke puffs, animated in update()
    const puff = new THREE.IcosahedronGeometry(1, 2);
    this.smoke = Array.from({ length: 9 }, (_, i) => {
      const m = this.mesh(puff, new THREE.MeshStandardMaterial({ color: '#d8d2ce', roughness: 1, transparent: true, depthWrite: false }), { cast: false, receive: false });
      m.userData.u = i / 9;
      return m;
    });
  }

  /** A toy shark leaping under the jump. */
  shark() {
    const gap = this.track.gaps[0];
    if (!gap) return;
    const mid = this.track.at(Math.round((gap.a + gap.b) / 2));
    const g = new THREE.Group(), blue = std({ color: '#5b7f9e', roughness: 0.45 }), white = std({ color: '#f1f5f9', roughness: 0.5 });
    const add = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    // Built standing on its tail, snout up (+y), belly towards +z
    const V = (pts) => pts.map(([x, y]) => new THREE.Vector2(x, y));
    const body = V([[0.02, 0], [0.34, 0.4], [0.55, 1], [0.6, 1.6], [0.56, 2.05]]);
    add(new THREE.LatheGeometry(body, 28), blue);
    add(new THREE.LatheGeometry(body, 20, -0.8, 1.6), white, 0, 0, 0.012, 1.01, 1, 1.01);
    // Jaws: two pointed half shells hinged at the neck, wide open
    const gum = std({ color: '#b91c1c', roughness: 0.6, side: THREE.DoubleSide });
    const tooth = new THREE.ConeGeometry(0.05, 0.17, 7).translate(0, 0.085, 0);
    const jaw = (len, wide, mat, open, back) => {
      const j = new THREE.Group();
      const prof = V([[wide, 0], [wide * 0.96, len * 0.3], [wide * 0.72, len * 0.65], [wide * 0.36, len * 0.92], [0, len]]);
      // Half a shell, bulging away from the mouth, and the flat red inside
      const shell = new THREE.Mesh(new THREE.LatheGeometry(prof, 18, back ? Math.PI / 2 : -Math.PI / 2, Math.PI), mat);
      const flat = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([...prof, ...[...prof].reverse().map((p) => new THREE.Vector2(-p.x, p.y))])), gum);
      shell.castShadow = true;
      j.add(shell, flat);
      for (let i = 0; i < 13; i++) {
        const u = -1 + (i / 12) * 2, y = len * (0.93 - 0.75 * u * u);
        let x = 0;
        for (let k = 1; k < prof.length; k++) if (y <= prof[k].y && y >= prof[k - 1].y) x = THREE.MathUtils.mapLinear(y, prof[k - 1].y, prof[k].y, prof[k - 1].x, prof[k].x);
        const t = new THREE.Mesh(tooth, white);
        t.position.set(Math.sign(u) * x * 0.88, y * 0.96, 0);
        t.rotation.x = back ? Math.PI / 2 : -Math.PI / 2;
        j.add(t);
      }
      j.position.set(0, 2.0, back ? -0.12 : 0.12);
      j.rotation.x = back ? -open : open;
      g.add(j);
      return j;
    };
    const head = jaw(1.35, 0.58, blue, 0.3, true);
    jaw(0.95, 0.5, white, 0.62, false);
    add(new THREE.SphereGeometry(0.5, 24, 14), gum, 0, 1.95, 0, 1, 0.45, 0.9);
    const eye = new THREE.SphereGeometry(0.085, 14, 10), black = std({ color: '#0b1020', roughness: 0.2 });
    for (const s of [-1, 1]) for (const [k, mat] of [[1.25, white], [1, black]]) {
      const e = new THREE.Mesh(eye, mat);
      e.scale.setScalar(k);
      e.position.set(s * (0.44 + (k === 1 ? 0.04 : 0)), 0.42, -0.26);
      head.add(e);
    }
    const fin = (pts) => new THREE.ExtrudeGeometry(new THREE.Shape(V(pts)), { depth: 0.09, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
    add(fin([[0, 0], [0.75, -0.35], [0, 0.8]]), blue, -0.045, 0.95, -0.5).rotation.y = Math.PI / 2;
    for (const s of [-1, 1]) {
      const f = add(fin([[0, 0], [0.95, -0.55], [0, 0.5]]), blue, s * 0.48, 1.25, 0.1);
      if (s < 0) f.rotation.y = Math.PI;
    }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.02, 0.32, 0.03), black, s * 0.575, 1.55, -0.02 - i * 0.1);
    g.scale.setScalar(0.92);
    g.position.set(mid.p.x, 0, mid.p.z);
    g.rotation.set(0, Math.atan2(-mid.t.x, -mid.t.z), 0);
    this.group.add(g);
    this.fish = { g, top: mid.p.y - 3.65 };
    const foam = std({ color: '#ffffff', roughness: 0.9, transparent: true, opacity: 0.85 });
    this.foam = [0.75, 1.05].map((R) => {
      const m = this.mesh(new THREE.TorusGeometry(R, 0.08, 8, 40), foam, { cast: false });
      m.rotation.x = Math.PI / 2;
      m.position.set(mid.p.x, 0.02, mid.p.z);
      return m;
    });
  }

  sky() {
    const r = rand(33);
    const white = std({ color: '#ffffff', roughness: 1, emissive: '#dbeafe', emissiveIntensity: 0.35 });
    const puffs = [];
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2, d = 50 + r() * 50, y = 20 + r() * 16;
      for (let k = 0; k < 5; k++) puffs.push([Math.cos(a) * d + (k - 2) * 2.4 * Math.sin(a), y + r(), Math.sin(a) * d - (k - 2) * 2.4 * Math.cos(a), 1.6 + r() * 1.8]);
    }
    const clouds = this.instances(new THREE.IcosahedronGeometry(1, 1), white, puffs);
    clouds.castShadow = clouds.receiveShadow = false;
    clouds.frustumCulled = false;
    // Hot-air balloons drifting over the bay
    const geo = new THREE.LatheGeometry([[0.2, -1.5], [0.55, -1.15], [1.05, -0.4], [1.2, 0.2], [0.95, 0.85], [0.4, 1.2], [0, 1.25]].map(([a, b]) => new THREE.Vector2(a, b)), 28);
    this.balloons = [['#ef4444', '#fde047', 2, 9.4, -6], ['#2563eb', '#ffffff', 21, 11, 7], ['#16a34a', '#fb923c', -12, 11.6, 14], ['#a855f7', '#fde047', 34, 12, -24]].map(([a, b, x, y, z], i) => {
      const g = new THREE.Group();
      const m = new THREE.Mesh(geo, std({ map: balloonTexture(a, b), roughness: 0.6 }));
      const basket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.36), std({ color: '#92602f', roughness: 0.9 }));
      basket.position.y = -2.1;
      g.add(m, basket);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.6, 5), basket.material);
        rope.position.set(sx * 0.17, -1.7, sz * 0.17);
        g.add(rope);
      }
      g.position.set(x, y, z);
      g.userData = { y, i };
      this.group.add(g);
      return g;
    });
  }

  update(dt, elapsed) {
    super.update(dt, elapsed);
    this.seaTex.offset.set(elapsed * 0.012, elapsed * 0.018);
    this.lava.emissiveIntensity = 2 + Math.sin(elapsed * 2.3) * 0.5;
    for (const s of this.smoke) {
      const u = (s.userData.u + elapsed * 0.07) % 1;
      s.position.set(VOLCANO.x + u * u * 3 + Math.sin(elapsed * 0.6 + s.userData.u * 20) * 0.25, VOLCANO.h + 0.1 + u * 5.5, VOLCANO.z + u * 1.2);
      s.scale.setScalar(0.45 + u * 1.5);
      s.material.opacity = Math.min(1, u * 5) * (1 - u) * 0.75;
    }
    for (const b of this.balloons) b.position.y = b.userData.y + Math.sin(elapsed * 0.4 + b.userData.i * 2) * 0.35;
    if (this.fish) {
      const u = Math.sin(elapsed * 1.5);
      this.fish.g.position.y = this.fish.top + u * 0.28;
      this.fish.g.rotation.z = Math.sin(elapsed * 2.1) * 0.05;
      this.foam.forEach((f, i) => f.scale.setScalar(1 + Math.sin(elapsed * 1.5 + i) * 0.08));
    }
  }
}

function radiusAt(prof, y) {
  for (let i = 1; i < prof.length; i++) {
    const [r0, y0] = prof[i - 1], [r1, y1] = prof[i];
    if (y <= y1 && y >= y0) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || 1);
  }
  return prof[5][0];
}

/** Moulded plastic: two long grooves, a pale centre dash and a hint of wear. */
function plasticTexture() {
  const t = canvasTexture('orange-plastic', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#ff6a13';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    for (const [u, c] of [[0, 'rgba(120,30,0,.35)'], [0.07, 'rgba(120,30,0,0)'], [0.5, 'rgba(255,190,110,.28)'], [0.93, 'rgba(120,30,0,0)'], [1, 'rgba(120,30,0,.35)']]) g.addColorStop(u, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const u of [0.2, 0.8]) {
      ctx.fillStyle = 'rgba(130,38,0,0.45)';
      ctx.fillRect(w * u - 5, 0, 10, h);
      ctx.fillStyle = 'rgba(255,215,160,0.55)';
      ctx.fillRect(w * u + 5, 0, 3, h);
    }
    ctx.fillStyle = 'rgba(255,244,214,0.92)';
    ctx.fillRect(w / 2 - 7, 0, 14, h * 0.4);
    const r = rand(5);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(255,225,190,${r() * 0.14})`;
      ctx.fillRect(r() * w, r() * h, 1.5, 12 + r() * 50);
    }
  });
  t.repeat.set(1, 0.5);
  return t;
}

function signTexture(text) {
  return canvasTexture(`orange-sign-${text}`, 512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#fde047';
    ctx.font = '900 88px Arial Black, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 6, w - 60);
  });
}

function balloonTexture(a, b) {
  return canvasTexture(`balloon-${a}`, 256, 8, (ctx, w, h) => {
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? a : b;
      ctx.fillRect((i * w) / 12, 0, w / 12 + 1, h);
    }
  });
}
