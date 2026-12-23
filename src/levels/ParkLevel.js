import * as THREE from 'three';
import { Park, PARK } from '../world/park/Park.js';
import { Cat } from '../world/park/Cat.js';
import { loadKit } from '../world/ModelKit.js';
import { skyGradientMaterial } from '../world/park/parkTextures.js';
import { PropSet } from '../world/Props.js';
import { checkerTexture } from '../world/textures.js';
import { STAR_MISSION, COMMON_MISSIONS } from '../gameplay/Missions.js';

const _v = new THREE.Vector3();

const PARK_MISSIONS = [
  { id: 'pool', icon: '🏊', title: 'Pool Party', desc: 'Drive down into the empty swimming pool', reward: 400,
    progress: ({ stats }) => (stats.poolDrop ? 1 : 0) },
  { id: 'bowl', icon: '🛹', title: 'Bowl Rider', desc: 'Ride the pool wall and launch out above the deck', reward: 900,
    progress: ({ stats }) => (stats.poolAir ? 1 : 0) },
  { id: 'slide', icon: '🛝', title: 'Slide Down', desc: 'Drive up to the playground tower and take a slide', reward: 800,
    progress: ({ stats }) => (stats.slid ? 1 : stats.onTower ? 0.5 : 0) },
  { id: 'dive', icon: '🤿', title: 'Deep Diver', desc: 'Drive through the long fish pond, end to end', reward: 1000,
    progress: ({ stats }) => (stats.pondCrossed ? 1 : stats.pondEntered ? 0.4 : 0) },
  { id: 'fish', icon: '🐟', title: 'Swim With Fish', desc: 'Spend 8 seconds underwater', reward: 700,
    progress: ({ stats }) => Math.min(1, stats.underwater / 8), label: ({ stats }) => `${stats.underwater.toFixed(1)} s` },
  { id: 'sand', icon: '🏖', title: 'Sand Drifter', desc: 'Drift 1.2 s in the playground sand', reward: 600,
    progress: ({ stats }) => Math.min(1, stats.sandDrift / 1.2), label: ({ stats }) => `${stats.sandDrift.toFixed(1)} s` },
  { id: 'meadow', icon: '🌾', title: 'Lawn Mower', desc: 'Drive 25 m through the tall grass', reward: 600,
    progress: ({ stats }) => Math.min(1, stats.meadowDist / 25), label: ({ stats }) => `${Math.floor(stats.meadowDist)} m` },
  { id: 'cones', icon: '🚧', title: 'Cone Crusher', desc: 'Hit 8 of the traffic cones on the plaza', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('cones', 0.25) / 8), label: ({ props }) => `${props.countDisplaced('cones', 0.25)}/8` },
  { id: 'seesaw', icon: '⚖', title: 'See-Saw', desc: 'Drive over the seesaw and tip it the other way', reward: 500,
    progress: ({ stats }) => (stats.seesawFlipped ? 1 : 0) },
  { id: 'crates', icon: '📦', title: 'Crate Smash', desc: 'Knock down the crate stack', reward: 400,
    progress: ({ props }) => Math.min(1, props.countDisplaced('crates', 0.2) / 3) },
];

/** Outdoor park level: pool, playground, ponds with fish, sand, tall grass. */
export class ParkLevel {
  static id = 'park';
  static label = 'Park';
  static icon = '🌳';
  static blurb = 'Ponds, a drained pool, a playground and very long grass.';

  constructor(game) {
    this.game = game;
    this.id = ParkLevel.id;
    this.bounds = { minX: PARK.minX, maxX: PARK.maxX, minZ: PARK.minZ, maxZ: PARK.maxZ, maxY: 20, minY: -2.5, camMinY: -1.6 };
    this.missions = [STAR_MISSION, ...PARK_MISSIONS, ...COMMON_MISSIONS];
    this.cameraFar = 170;
    this.mapFloor = 'rgba(95,158,58,0.55)';
    this.inWater = null;
  }

  async build(onProgress) {
    const { scene, physics } = this.game;
    onProgress(0.1, 'Planting the park…');
    this.setupLighting();
    await nextFrame();
    const kinds = ['fish', 'koi'];
    const [cat, ...kits] = await Promise.all(['cat', ...kinds].map(loadKit));
    this.park = new Park(scene, physics, Object.fromEntries(kinds.map((k, i) => [k, kits[i].scene.getObjectByName(k)])));
    onProgress(0.7, 'Filling the ponds…');
    this.props = new PropSet(scene, physics, 'park-props');
    this.buildProps();
    this.buildCat(cat);
    this.spawn = this.park.spawn;
    this.starSpots = this.park.starSpots;
    this.mapShapes = this.park.mapShapes;
  }

  setupLighting() {
    const { scene, renderer } = this.game;
    const skyColor = new THREE.Color('#cfe8ff');
    scene.background = skyColor;
    // One fog object for both air and underwater (swapping fog *types* would
    // force every shader to recompile); only colour and range change.
    this.skyColor = skyColor.clone();
    this.waterColor = new THREE.Color('#1b6a83');
    scene.fog = new THREE.Fog(skyColor.clone(), 40, 140);
    // Environment map from the sky gradient
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyGradientMaterial()));
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    pmrem.dispose();
    scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight('#dbeeff', '#5f8a3a', 0.85));
    const sun = new THREE.DirectionalLight('#fff1d6', 3.0);
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9;
    sc.near = 0.5; sc.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.position.set(8, 16, 6);
    scene.add(sun, sun.target);
    this.sun = sun;
    this.sunOffset = new THREE.Vector3(8, 16, 6);
  }

  buildProps() {
    const P = this.props;
    // Traffic cones: slalom across the plaza
    const coneMat = new THREE.MeshStandardMaterial({ color: '#ff6d00', roughness: 0.5 });
    const bandMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
    const coneGeo = new THREE.ConeGeometry(0.1, 0.4, 16, 1, true);
    const bandGeo = new THREE.CylinderGeometry(0.052, 0.068, 0.07, 16, 1, true);
    const baseGeo = new THREE.BoxGeometry(0.28, 0.03, 0.28);
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(Math.cos(a) * 0.1, -0.2, Math.sin(a) * 0.1, Math.cos(a) * 0.015, 0.2, Math.sin(a) * 0.015);
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push(sx * 0.14, -0.215, sz * 0.14, sx * 0.14, -0.185, sz * 0.14);
    const conePts = new Float32Array(pts);
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(coneGeo, coneMat);
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.position.y = 0.02;
      const base = new THREE.Mesh(baseGeo, coneMat);
      base.position.y = -0.2;
      g.add(body, band, base);
      g.position.set(-5 + i, 0.221, 1.5);
      P.add(g, { type: 'convex', points: conePts }, { density: 60, friction: 0.7, restitution: 0.2, sound: 'cardboard' }, 'cones');
    }
    // Balls
    const soccer = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 2), new THREE.MeshStandardMaterial({ map: checkerTexture('#ffffff', '#111111', 6), roughness: 0.5, flatShading: true }));
    soccer.position.set(2, 0.12, -6.5);
    P.add(soccer, { type: 'sphere', r: 0.11 }, { density: 77, restitution: 0.7, linearDamping: 0.25, angularDamping: 0.4, sound: 'ball' }, 'balls');
    const beach = new THREE.Mesh(new THREE.SphereGeometry(0.25, 32, 16), new THREE.MeshStandardMaterial({ color: '#f44336', roughness: 0.35 }));
    beach.position.set(-6.5, 0.26, -11.5);
    P.add(beach, { type: 'sphere', r: 0.25 }, { density: 1.6, restitution: 0.85, linearDamping: 0.4, angularDamping: 0.5, sound: 'ball' }, 'balls');
    const bb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.7 }));
    bb.position.set(-10, 0.13, 3.5);
    P.add(bb, { type: 'sphere', r: 0.12 }, { density: 83, restitution: 0.75, linearDamping: 0.2, angularDamping: 0.4, sound: 'ball' }, 'balls');
    // Crate stack by the fish pond
    const crateMat = new THREE.MeshStandardMaterial({ color: '#b07a45', roughness: 0.8 });
    const s = 0.34;
    let k = 0;
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 2 - row; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
        c.position.set(14.2, s / 2 + row * (s + 0.002) + 0.006, 6.0 + (i - (1 - row) / 2) * (s + 0.02));
        P.add(c, { type: 'box', size: [s, s, s] }, { density: 40, friction: 0.6, sound: 'wood' }, 'crates');
        k++;
      }
    }
    void k;
    this.buildSeesaw(0.5, 11.3);
  }

  buildCat(model) {
    const P = this.park, seesaw = { x0: -1.3, x1: 2.3, z0: 10.9, z1: 11.7 };
    this.cat = new Cat(this.game, model, {
      home: { x: 2.5, z: 5 }, bounds: this.bounds, holes: P.holes, water: P.water,
      avoid: [...P.holes, P.sandRect, P.meadowRect, seesaw],
    });
  }

  onContact(a, b) {
    if ((a === this.cat.tag && b?.name === 'car') || (b === this.cat.tag && a?.name === 'car')) this.cat.onCar();
  }

  /** The cat has been sent flying. */
  onCatHit(power) {
    const g = this.game, p = this.cat.body.translation();
    g.audio.meow(1);
    g.audio.impact(1 + power * 0.4, 'soft');
    g.cameraRig.addShake(Math.min(0.02, power * 0.003));
    g.ui.stunt('🙀 Cat-astrophe!', 0, '#ea580c');
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 0.8;
      g.effects.particles.emit(p, { x: Math.cos(a) * s, y: 0.3 + Math.random() * 0.8, z: Math.sin(a) * s }, { color: [0.75, 0.7, 0.62], alpha: 0.5, size: 0.05, life: 0.7, grow: 1.5, gravity: 1 });
    }
  }

  /** Seesaw: plank on a revolute joint (real hinge) — drive up, tip it over. */
  buildSeesaw(x, z) {
    const { physics } = this.game;
    const RAPIER = physics.RAPIER;
    const pivotY = 0.3;
    const standMat = new THREE.MeshStandardMaterial({ color: '#1e88e5', roughness: 0.4 });
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.2, pivotY, 4), standMat);
    stand.position.set(x, pivotY / 2, z);
    stand.castShadow = true;
    this.game.scene.add(stand);
    physics.staticBox(x, pivotY / 2 - 0.03, z, 0.12, pivotY - 0.06, 0.3);
    const plankMat = new THREE.MeshStandardMaterial({ color: '#fbc02d', roughness: 0.5 });
    const plank = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.5), plankMat);
    plank.add(board);
    for (const sx of [-1.05, 1.05]) {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI), standMat);
      handle.position.set(sx, 0.02, 0);
      plank.add(handle);
    }
    plank.position.set(x, pivotY + 0.02, z);
    plank.rotation.z = -0.24;
    const prop = this.props.add(plank, { type: 'box', size: [2.4, 0.04, 0.5] }, { density: 20, friction: 1.0, angularDamping: 0.4, canSleep: false, sound: 'wood' }, 'seesaw');
    const anchor = physics.fixedBody({ x, y: pivotY + 0.02, z });
    const params = RAPIER.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    physics.world.createImpulseJoint(params, anchor, prop.body, true);
    this.seesaw = prop;
    this.seesawStartSign = -1;
    // Rubber run-up wedges at both ends so low sports cars can climb on
    const reach = 1.2 * Math.cos(0.24);
    // (kept a hair clear of the plank ends so they never wedge the hinge)
    this.park.wedge(x + reach + 0.24, z, 0.4, 0.5, 0.045, Math.PI, this.park.mats.rampPlain);
    this.park.wedge(x - reach - 0.24, z, 0.4, 0.5, 0.045, 0, this.park.mats.rampPlain);
  }

  freshStats() {
    return { poolDrop: false, poolAir: false, onTower: false, slid: false, pondEntered: false, pondCrossed: false,
      underwater: 0, sandDrift: 0, meadowDist: 0, seesawFlipped: false };
  }

  reset() {
    this.props.reset();
    this.cat.reset();
    this.pondEntry = null;
  }

  // ─────────────────────────── physics rules ───────────────────────────

  /** Every physics step, also while the garage is open. */
  worldStep(dt, driving) {
    this.cat.step(dt, this.game.vehicle.sim.body, driving);
  }

  fixedStep(dt, ground) {
    const g = this.game;
    const v = g.vehicle;
    const body = v.sim.body;
    const t = body.translation();
    const lv = body.linvel();
    const s = g.stats;
    const park = this.park;
    const m = v.spec.physics.mass;

    // ── Water: buoyancy + drag, splashes, underwater timer, pond crossing ──
    let inWater = null;
    for (const w of park.water) {
      if (t.x > w.x0 && t.x < w.x1 && t.z > w.z0 && t.z < w.z1 && t.y < w.surfaceY + 0.03) inWater = w;
    }
    if (inWater) {
      const hy = v.sim.halfExtents.y;
      const sub = THREE.MathUtils.clamp((inWater.surfaceY - (t.y - hy)) / (hy * 2 + 0.04), 0, 1);
      if (!this.inWater && lv.y < -0.2) this.splash(t, Math.min(1, Math.hypot(lv.x, lv.y, lv.z) / 4));
      // Buoyancy (a plastic RC car is light but not that light) and water drag
      body.applyImpulse({ x: 0, y: m * 9.81 * 0.4 * sub * dt, z: 0 }, true);
      const k = Math.exp(-1.6 * sub * dt);
      body.setLinvel({ x: lv.x * k, y: lv.y * Math.exp(-3 * sub * dt), z: lv.z * k }, true);
      const av = body.angvel();
      const ka = Math.exp(-3 * sub * dt);
      body.setAngvel({ x: av.x * ka, y: av.y * ka, z: av.z * ka }, true);
      if (sub > 0.95) s.underwater += dt;
      // Bubbles
      if (sub > 0.6 && Math.random() < 0.25) {
        g.effects.particles.emit(_v.set(t.x + (Math.random() - 0.5) * 0.2, t.y + 0.05, t.z + (Math.random() - 0.5) * 0.2),
          { x: 0, y: 0.35, z: 0 }, { color: [0.85, 0.95, 1], alpha: 0.6, size: 0.015, life: 0.8, grow: 0.3 });
      }
      if (inWater === park.water[0]) {
        // Only counts if you came in down one of the end ramps
        if (!this.pondEntry && !this.inWater) {
          if (t.x < inWater.x0 + 2.2) this.pondEntry = 'west';
          else if (t.x > inWater.x1 - 2.2) this.pondEntry = 'east';
        }
        s.pondEntered = true;
      }
    } else if (this.inWater && this.pondEntry && this.inWater === park.water[0]) {
      const w = this.inWater;
      if ((this.pondEntry === 'west' && t.x > w.x1 - 1.8) || (this.pondEntry === 'east' && t.x < w.x0 + 1.8)) {
        if (!s.pondCrossed) g.ui.stunt('🤿 Pond crossed!', 0, '#0284c7');
        s.pondCrossed = true;
      }
      this.pondEntry = null;
    }
    if (!inWater && this.inWater && lv.y > 0.2) this.splash(t, 0.4);
    this.inWater = inWater;

    // ── Pool ──
    const pool = park.pool;
    const overPool = t.x > pool.x0 - 0.6 && t.x < pool.x1 + 0.6 && t.z > pool.z0 - 0.6 && t.z < pool.z1 + 0.6;
    if (overPool && t.y < -0.4) {
      s.poolDrop = true;
      this.lastInPool = g.elapsed;
    }
    if (overPool && v.grounded === 0 && t.y > 0.35 && g.elapsed - (this.lastInPool ?? -99) < 2.5) {
      if (!s.poolAir) g.ui.stunt('🛹 Bowl air!', 0, '#0ea5e9');
      s.poolAir = true;
    }

    // ── Playground slides ──
    const T = park.tower;
    if (Math.abs(t.x - T.x) < T.size / 2 && Math.abs(t.z - T.z) < T.size / 2 && t.y > T.h) {
      s.onTower = true;
      this.slideTimer = 6;
    }
    if (this.slideTimer > 0) {
      this.slideTimer -= dt;
      for (const e of park.slideEnds) {
        if (Math.hypot(t.x - e.x, t.z - e.z) < 0.7 && t.y < 0.35) {
          if (!s.slid) g.ui.stunt('🛝 Wheee!', 0, '#f97316');
          s.slid = true;
          this.slideTimer = 0;
        }
      }
    }

    // ── Surfaces: sand drifting, meadow mowing ──
    let onSand = false;
    for (const h of ground) if (g.physics.colliderTags.get(h)?.surface === 'sand') onSand = true;
    if (onSand && g.stunts.drift > 0) {
      this.sandDrift = (this.sandDrift ?? 0) + dt;
      s.sandDrift = Math.max(s.sandDrift, this.sandDrift);
    } else this.sandDrift = 0;
    const M = park.meadowRect;
    if (t.x > M.x0 && t.x < M.x1 && t.z > M.z0 && t.z < M.z1 && v.grounded > 0) s.meadowDist += Math.abs(v.speed) * dt;
  }

  splash(t, strength) {
    const g = this.game;
    g.audio.splash?.(strength);
    const y = this.park.water[0].surfaceY;
    for (let i = 0; i < 30 * strength + 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.4 + Math.random() * 1.2 * strength;
      g.effects.particles.emit(_v.set(t.x, y + 0.02, t.z), { x: Math.cos(a) * sp, y: 1 + Math.random() * 2 * strength, z: Math.sin(a) * sp },
        { color: [0.8, 0.92, 1], alpha: 0.75, size: 0.03, life: 0.7, grow: 0.4, gravity: 6 });
    }
  }

  checkStats() {
    const s = this.game.stats;
    // Seesaw: has the plank tipped over to the other side?
    const q = this.seesaw.body.rotation();
    const angle = 2 * Math.atan2(q.z, q.w);
    if (Math.sign(angle) !== this.seesawStartSign && Math.abs(angle) > 0.15) s.seesawFlipped = true;
  }

  update(dt, elapsed, paused) {
    if (!paused) this.cat.update(dt);
    const car = this.game.vehicle.root.position;
    this.park.update(dt, elapsed, car);
    // Keep a tight, sharp shadow frustum centred on the car
    this.sun.target.position.copy(car);
    this.sun.position.copy(car).add(this.sunOffset);
  }

  /** Underwater: switch to dense blue fog when the camera dips below a pond surface. */
  afterCamera(camera) {
    const p = camera.position;
    let under = false;
    for (const w of this.park.water) {
      if (p.x > w.x0 && p.x < w.x1 && p.z > w.z0 && p.z < w.z1 && p.y < w.surfaceY) under = true;
    }
    if (under === this.underwater) return;
    this.underwater = under;
    const scene = this.game.scene;
    scene.fog.color.copy(under ? this.waterColor : this.skyColor);
    scene.fog.near = under ? 0 : 40;
    scene.fog.far = under ? 2.6 : 140;
    scene.background.copy(scene.fog.color);
  }

  drawMap(ctx, X, Z, s) {
    // fish dots in the ponds
    ctx.fillStyle = '#ff8a3d';
    for (const w of this.park.water) {
      for (const f of w.fish.fish) {
        ctx.beginPath();
        ctx.arc(X(f.pos.x), Z(f.pos.z), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const cat = this.cat.position;
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🐈', X(cat.x), Z(cat.z));
    void s;
  }
}

function nextFrame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
