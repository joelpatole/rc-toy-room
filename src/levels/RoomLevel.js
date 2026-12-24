import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Room, ROOM } from '../world/Room.js';
import { Props } from '../world/Props.js';
import { loadKit } from '../world/ModelKit.js';
import { loadDecor } from '../world/Decor.js';
import { STAR_MISSION, ROOM_MISSIONS, COMMON_MISSIONS } from '../gameplay/Missions.js';

const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * The indoor loft playroom: bed, desk, loop track, trampoline, toys.
 * Owns the room-specific rules (trampoline, booster, loop guide, goal…).
 */
export class RoomLevel {
  static id = 'room';
  static label = 'Toy Room';
  static icon = '🧸';
  static blurb = 'A giant playroom full of things to smash, climb and loop.';

  constructor(game) {
    this.game = game;
    this.id = RoomLevel.id;
    this.bounds = { minX: -ROOM.halfX, maxX: ROOM.halfX, minZ: -ROOM.halfZ, maxZ: ROOM.halfZ, maxY: ROOM.height };
    this.missions = [STAR_MISSION, ...ROOM_MISSIONS, ...COMMON_MISSIONS];
    this.cameraFar = 60;
  }

  async build(onProgress) {
    const { scene, physics } = this.game;
    this.setupLighting();
    onProgress(0.2, 'Building the room…');
    this.room = new Room(scene, physics);
    onProgress(0.5, 'Placing toys…');
    this.props = new Props(scene, physics, this.room, { figure: (await loadKit('figure')).get('figure') });
    onProgress(0.6, 'Loading furniture…');
    await loadDecor(this.room, physics, (p) => onProgress(0.6 + p * 0.4, 'Loading furniture…'));
    this.spawn = this.room.spawn;
    this.starSpots = this.room.starSpots;
    this.mapShapes = this.room.mapShapes;
  }

  setupLighting() {
    const { scene, renderer } = this.game;
    scene.background = new THREE.Color('#cfe3f5');
    scene.fog = null;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight('#eef6ff', '#8b5a2b', 0.75));

    const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
    sun.position.set(-3, 9, -6);
    sun.target.position.set(0, 0, 0.5);
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = -ROOM.halfX - 0.5; sc.right = ROOM.halfX + 0.5;
    sc.top = ROOM.halfZ + 2; sc.bottom = -ROOM.halfZ - 2;
    sc.near = 1; sc.far = 25;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.015;
    scene.add(sun, sun.target);
    this.sun = sun;

    const ceiling = new THREE.PointLight('#ffe8c2', 6, 12, 1.4);
    ceiling.position.set(0, 3.0, 0);
    scene.add(ceiling);
  }

  freshStats() {
    return { goal: false, loopBest: 0, onBed: false, trampHeight: 0, trampMaxY: null, chairMoved: 0 };
  }

  reset() {
    this.props.reset();
    this.loopRide = null;
  }

  onCarReset() {
    this.loopRide = null;
  }

  // ─────────────────────────── physics rules ───────────────────────────

  fixedStep(dt, ground) {
    const g = this.game;
    const v = g.vehicle;
    const room = this.room;
    const body = v.sim.body;
    const lv = body.linvel();
    const t = body.translation();
    const onTramp = ground.has(room.colliders.trampoline.handle);
    const onLoop = ground.has(room.colliders.loop.handle);

    // Trampoline: springy mat returns more energy than it absorbs (it's a toy trampoline!)
    this.trampCooldown = Math.max(0, (this.trampCooldown ?? 0) - dt);
    const tc = room.trampoline.center;
    const nearTramp = Math.hypot(t.x - tc.x, t.z - tc.z) < room.trampoline.radius + 0.05 && t.y < tc.y + 0.35;
    const hSpeed = Math.hypot(lv.x, lv.z);
    if ((onTramp || nearTramp) && (lv.y < -0.6 || hSpeed > 1) && this.trampCooldown <= 0) {
      // The mat sinks under the car and throws it back up; repeated bounces build height.
      const vy = Math.min(5.2, Math.max(-lv.y * 1.12 + 0.7, 0.45 * hSpeed + 1.0));
      // A sagging mat also nudges you toward its centre
      body.setLinvel({ x: lv.x * 0.4 + (tc.x - t.x) * 2.5, y: vy, z: lv.z * 0.4 + (tc.z - t.z) * 2.5 }, true);
      body.setAngvel({ x: 0, y: body.angvel().y, z: 0 }, true);
      this.trampCooldown = 0.25;
      g.stats.trampMaxY = t.y;
      this.trampRestY = tc.y + v.sim.halfExtents.y + v.spec.physics.rideClearance;
      g.audio.bounce();
      for (let i = 0; i < 12; i++) {
        g.effects.particles.emit(_v.set(t.x, tc.y + 0.01, t.z), { x: (Math.random() - 0.5), y: 0.3, z: (Math.random() - 0.5) }, { color: [1, 1, 1], alpha: 0.4, size: 0.04, life: 0.4 });
      }
    }
    const s = g.stats;
    if (s.trampMaxY !== null) {
      if (lv.y > -0.1) s.trampMaxY = Math.max(s.trampMaxY, t.y);
      s.trampHeight = Math.max(s.trampHeight, s.trampMaxY - this.trampRestY);
      if (v.grounded && !onTramp && !nearTramp) s.trampMaxY = null;
    }

    this.updateLoopRide(dt, onLoop);

    // Booster: spinning wheels fling the car forward along the track
    if (room.zones.booster.containsPoint(_v.set(t.x, t.y, t.z))) {
      const dir = room.zones.boosterDir;
      const along = lv.x * dir.x + lv.z * dir.z;
      if (along > 0.2 && along < 9) {
        const add = 9 - along;
        body.setLinvel({ x: lv.x + dir.x * add, y: lv.y, z: lv.z + dir.z * add }, true);
        if ((this.boosterSound ?? 0) <= 0) { g.audio.booster(); this.boosterSound = 1; }
      }
    }
    this.boosterSound = Math.max(0, (this.boosterSound ?? 0) - dt);

    const bed = room.bed;
    if (Math.abs(t.x - bed.cx) < bed.w / 2 && Math.abs(t.z - bed.cz) < bed.l / 2 && t.y > 0.55 && v.grounded >= 2) s.onBed = true;
  }

  /**
   * Loop guide. Inside the vertical loop the car follows the track centre-line;
   * its speed is integrated from gravity, motor force and drag along the
   * tangent, and it only stays attached while the track can still push on it
   * (v²κ ≥ gravity's pull away from the surface). Too slow → it falls off.
   */
  updateLoopRide(dt, onLoop) {
    const g = this.game;
    const v = g.vehicle;
    const body = v.sim.body;
    const path = this.room.loop.path;
    const ride = this.loopRide;
    const t = body.translation();
    if (!ride) {
      const start = path[0].p;
      const fwd = _v.set(1, 0, 0).applyQuaternion(_q.copy(v.root.quaternion));
      if (onLoop && Math.abs(t.x - start.x) < 0.15 && t.z < start.z + 0.05 && t.z > start.z - 0.25 && fwd.z < -0.85 && v.speed > 1.5) {
        this.loopRide = { s: path[0].s, speed: v.speed, idx: 0 };
      }
      return;
    }
    const p = v.spec.physics;
    const G = 9.81;
    while (ride.idx < path.length - 2 && path[ride.idx + 1].s < ride.s) ride.idx++;
    const a = path[ride.idx], b = path[ride.idx + 1];
    const f = THREE.MathUtils.clamp((ride.s - a.s) / (b.s - a.s), 0, 1);
    const T = _v.copy(a.t).lerp(b.t, f).normalize();
    const N = _up.copy(a.n).lerp(b.n, f).normalize();
    const k = a.k + (b.k - a.k) * f;
    const throttle = Math.max(0, g.input.state.throttle);
    const accel = -G * T.y + (throttle * p.engine * (v.boosting ? 1.45 : 1)) / p.mass - 0.012 * ride.speed * ride.speed / p.mass;
    ride.speed += accel * dt;
    // Normal force per unit mass the track must supply: v²κ + g·n_y (n points into the loop).
    const support = ride.speed * ride.speed * k + G * N.y;
    const detach = support < -0.3 || ride.speed < 0.3;
    if (detach || ride.s >= path[path.length - 1].s) {
      body.setLinvel({ x: T.x * ride.speed, y: T.y * ride.speed, z: T.z * ride.speed }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.loopRide = null;
      if (!detach) {
        g.stats.loopBest = 1;
        g.ui.stunt('➰ Loop the Loop!', 1000, '#ea580c');
        g.addScore(1000);
      }
      return;
    }
    ride.s += ride.speed * dt;
    const pt = a.p.clone().lerp(b.p, f).addScaledVector(N, v.sim.restHeight);
    const Z = new THREE.Vector3().crossVectors(T, N);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, N, Z));
    body.setTranslation(pt, true);
    body.setRotation(q, true);
    body.setLinvel({ x: T.x * ride.speed, y: T.y * ride.speed, z: T.z * ride.speed }, true);
    const w = ride.speed * k;
    body.setAngvel({ x: Z.x * w, y: Z.y * w, z: Z.z * w }, true);
    if (Math.abs(T.y) < 0.3 && N.y < -0.8) g.stats.loopBest = Math.max(g.stats.loopBest, 0.5);
  }

  /** Throttled (4 Hz) checks that read prop positions. */
  checkStats() {
    const g = this.game;
    const sb = this.props.soccerBall.body.translation();
    if (this.room.zones.goal.containsPoint(_v.set(sb.x, sb.y, sb.z))) {
      if (!g.stats.goal) g.ui.stunt('⚽ GOAL!', 0, '#16a34a');
      g.stats.goal = true;
    }
    const chair = this.props.groups.chair[0];
    const ct = chair.body.translation();
    g.stats.chairMoved = Math.max(g.stats.chairMoved, Math.hypot(ct.x - chair.home.p.x, ct.z - chair.home.p.z));
  }

  update(dt, elapsed) {
    this.room.update(dt, elapsed);
  }

  drawMap(ctx, X, Z, s) {
    const L = this.room.loop;
    ctx.strokeStyle = '#ff6a13';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(L.x0), Z(5.25));
    ctx.lineTo(X(L.x0), Z(L.z0));
    ctx.lineTo(X(L.x0 + L.off), Z(L.exitZ));
    ctx.lineTo(X(L.x0 + L.off), Z(1.0));
    ctx.stroke();
    const goal = this.room.zones.goal;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(X(goal.min.x), Z(goal.min.z), (goal.max.x - goal.min.x) * s, (goal.max.z - goal.min.z) * s);
  }
}
