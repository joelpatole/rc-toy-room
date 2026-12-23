import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);

/** Half size of the cat's body box, and where its centre sits in the model (nose +x, paws y = 0). */
const HALF = { x: 0.21, y: 0.148, z: 0.07 };
const CENTRE = { x: 0.05, y: 0.15 };
const MASS = 1.3;
/** Speeds (m/s) at which the paws of each clip do not slide, see tools/blender/convert_cat.py. */
const TROT = 0.89, RUN = 2.41;
/** Slower bumps than this only startle the cat. */
const KNOCK_SPEED = 0.9;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * The Park's cat. It runs about (often right across the car's path), rests now and then,
 * and goes tumbling when a car hits it. It always gets up again: dizzy for a moment, then it bolts.
 *
 * One dynamic body does everything. On its feet its rotation is locked and its velocity steered;
 * when hit, the lock comes off and the physics engine rolls it around.
 */
export class Cat {
  /**
   * @param {import('../../core/Game.js').Game} game
   * @param {{scene:THREE.Object3D, animations:THREE.AnimationClip[]}} model
   * @param {{home:{x:number,z:number}, bounds:object, avoid:object[], holes:object[], water:object[]}} world
   *   `avoid`: rectangles it does not walk into; `holes`: pits it has to jump out of
   */
  constructor(game, model, world) {
    this.game = game;
    this.physics = game.physics;
    this.world = world;
    const { RAPIER } = this.physics;

    this.root = new THREE.Group();
    const mesh = cloneSkinned(model.scene);
    mesh.position.set(-CENTRE.x, -CENTRE.y, 0);
    mesh.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    this.root.add(mesh);
    game.scene.add(this.root);
    this.headBone = mesh.getObjectByName('head');

    this.mixer = new THREE.AnimationMixer(mesh);
    this.clips = {};
    for (const clip of model.animations) {
      const a = this.mixer.clipAction(clip);
      a.play().setEffectiveWeight(0);
      this.clips[clip.name] = a;
    }

    this.body = this.physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(world.home.x, CENTRE.y, world.home.z).setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.35));
    const r = 0.05;
    this.collider = this.physics.world.createCollider(RAPIER.ColliderDesc.roundCuboid(HALF.x - r, HALF.y - r, HALF.z - r, r)
      .setMass(MASS).setRestitution(0.25).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(4), this.body);
    this.tag = { name: 'cat', sound: 'soft', body: this.body };
    this.physics.tag(this.collider, this.tag);
    this.physics.sync(this.body, this.root);
    this.probe = new RAPIER.Ball(0.3);
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    this.carVel = new THREE.Vector3();
    this.reset();
  }

  get position() { return this.root.position; }

  reset() {
    const { x, z } = this.world.home;
    this.heading = 0;
    this.speed = 0;
    this.sinceHit = 9;
    this.fleeing = 0;
    this.standUp(x, z, CENTRE.y);
    this.rest(1);
  }

  // ─────────────────────────── states ───────────────────────────

  enter(state) {
    this.state = state;
    this.time = 0;
  }

  rest(seconds) {
    this.enter('rest');
    this.pause = seconds;
  }

  /** Back on its feet: upright, only able to turn left and right. */
  standUp(x, z, y) {
    const b = this.body;
    b.setTranslation({ x, y, z }, true);
    b.setRotation(yawQuat(this.heading), true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    b.setEnabledRotations(false, true, false, true);
    b.setGravityScale(1, true);
    this.setFriction(0);
  }

  setFriction(f) {
    const { Min, Average } = this.physics.RAPIER.CoefficientCombineRule;
    this.collider.setFriction(f);
    this.collider.setFrictionCombineRule(f ? Average : Min);
  }

  /** The car touched the cat (contact event, right after the physics step). */
  onCar() {
    if (this.sinceHit < 0.5) return;
    const lv = this.body.linvel();
    const push = _v.set(this.carVel.x - this.wantX, 0, this.carVel.z - this.wantZ);
    if (this.state === 'tumble') push.set(this.carVel.x - lv.x, 0, this.carVel.z - lv.z);
    const speed = push.length();
    if (speed < KNOCK_SPEED) {
      if (this.state === 'move' || this.state === 'rest') this.flee(1.5);
      return;
    }
    this.sinceHit = 0;
    this.knock(push.divideScalar(speed), Math.min(speed, 8));
  }

  knock(dir, power) {
    const b = this.body, rnd = () => Math.random() * 2 - 1;
    b.setEnabledRotations(true, true, true, true);
    b.setGravityScale(1, true);
    this.setFriction(0.6);
    b.setLinvel({ x: dir.x * power * 0.78, y: 0.9 + power * 0.27, z: dir.z * power * 0.78 }, true);
    // Head over heels in the direction it was thrown, plus a bit of chaos
    const spin = 4 + power * 2.8;
    b.setAngvel({ x: dir.z * spin + rnd() * 2, y: rnd() * 5, z: -dir.x * spin + rnd() * 2 }, true);
    this.enter('tumble');
    this.still = 0;
    this.game.level.onCatHit(power);
  }

  flee(seconds) {
    this.fleeing = seconds;
    this.target = null;
    this.enter('move');
    this.pace = RUN * 1.45;
  }

  // ─────────────────────────── physics steps ───────────────────────────

  /** Before every physics step. `car` is the player's rigid body. */
  step(dt, car, driving) {
    const b = this.body, p = b.translation(), c = car.translation(), cv = car.linvel();
    this.carVel.set(cv.x, cv.y, cv.z);
    this.carPos = c;
    this.carSpeed = Math.hypot(cv.x, cv.z);
    this.driving = driving;
    this.time += dt;
    this.sinceHit += dt;
    this.fleeing = Math.max(0, this.fleeing - dt);
    this.wantX = this.wantZ = 0;

    const B = this.world.bounds;
    if (!(p.y > -4 && p.x > B.minX - 1 && p.x < B.maxX + 1 && p.z > B.minZ - 1 && p.z < B.maxZ + 1)) return this.reset();

    const pond = this.world.water.find((w) => inRect(w, p.x, p.z) && p.y < w.surfaceY + 0.05);
    if (pond && !this.wet) this.game.level.splash(p, clamp(Math.abs(b.linvel().y) / 3, 0.2, 1));
    this.wet = !!pond;

    if (this.state === 'tumble') this.tumble(dt, p, pond);
    else if (this.state === 'getup') this.getUp(p);
    else if (this.state === 'leap') this.leap();
    else if (this.world.holes.some((h) => inRect(h, p.x, p.z)) && p.y < CENTRE.y - 0.1) this.startLeap(p);
    else if (this.state === 'dazed') { this.hold(dt); if (this.time > 1.4) this.flee(3); }
    else if (this.state === 'rest') { this.hold(dt); if (this.time > this.pause) this.wander(p); }
    else this.move(dt, p);
  }

  tumble(dt, p, pond) {
    const b = this.body, v = b.linvel(), w = b.angvel();
    if (pond) { // floats, and the water slows it down
      const sub = clamp((pond.surfaceY - p.y + 0.08) / 0.16, 0, 1), k = Math.exp(-3 * sub * dt);
      b.setLinvel({ x: v.x * k, y: v.y * k + 9.81 * 1.5 * sub * dt, z: v.z * k }, true);
      b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
    }
    const quiet = Math.hypot(v.x, v.y, v.z) < 0.4 && Math.hypot(w.x, w.y, w.z) < 1.5;
    this.still = quiet ? this.still + dt : 0;
    if ((this.still < 0.35 && this.time < 5) || this.time < 0.8) return;
    // Gets up facing the way its nose points
    const r = b.rotation();
    this.fromQ = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const nose = _v.set(1, 0, 0).applyQuaternion(this.fromQ);
    if (Math.hypot(nose.x, nose.z) > 0.2) this.heading = Math.atan2(-nose.z, nose.x);
    this.fromY = p.y;
    this.toY = pond ? pond.surfaceY + 0.02 : this.groundAt(p) + CENTRE.y;
    b.setGravityScale(0, true);
    this.enter('getup');
  }

  getUp(p) {
    const t = smoothstep(this.time, 0, 0.55), b = this.body;
    const to = yawQuat(this.heading);
    b.setRotation(_q.copy(this.fromQ).slerp(to, t), true);
    b.setTranslation({ x: p.x, y: lerp(this.fromY, this.toY, t), z: p.z }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (t < 1) return;
    this.standUp(p.x, p.z, this.toY);
    if (this.wet) this.startLeap(p);
    else this.enter('dazed');
  }

  /** Out of a pond or the pool in one bound, over the nearest edge. */
  startLeap(p) {
    const h = this.world.holes.find((r) => inRect(r, p.x, p.z));
    if (!h) return this.enter('dazed');
    const out = 0.75;
    const spots = [[h.x0 - out, p.z], [h.x1 + out, p.z], [p.x, h.z0 - out], [p.x, h.z1 + out]]
      .sort((a, z) => Math.hypot(a[0] - p.x, a[1] - p.z) - Math.hypot(z[0] - p.x, z[1] - p.z));
    const [x, z] = spots.find(([sx, sz]) => this.isFree(sx, sz)) ?? spots[0];
    this.jump = { from: { ...p }, to: { x, y: CENTRE.y + 0.02, z }, height: 0.45 - Math.min(0, p.y) * 0.3 };
    this.heading = Math.atan2(-(z - p.z), x - p.x);
    this.standUp(p.x, p.z, p.y);
    this.enter('leap');
  }

  leap() {
    const J = this.jump, t = Math.min(1, this.time / 0.7), b = this.body;
    b.setTranslation({ x: lerp(J.from.x, J.to.x, t), y: lerp(J.from.y, J.to.y, smoothstep(t, 0, 0.75)) + J.height * 4 * t * (1 - t), z: lerp(J.from.z, J.to.z, t) }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
    if (t === 1) this.enter('dazed');
  }

  hold(dt) {
    const v = this.body.linvel();
    this.speed = Math.max(0, this.speed - 9 * dt);
    this.wantX = Math.cos(this.heading) * this.speed;
    this.wantZ = -Math.sin(this.heading) * this.speed;
    this.body.setLinvel({ x: this.wantX, y: v.y, z: this.wantZ }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  move(dt, p) {
    if (!this.target) this.pickTarget(p);
    const T = this.target;
    const dx = T.x - p.x, dz = T.z - p.z, dist = Math.hypot(dx, dz);
    if (dist < 0.35) {
      if (this.fleeing || Math.random() < (this.driving ? 0.8 : 0.6)) return this.wander(p);
      return this.rest(0.8 + Math.random() * 1.8);
    }
    // Look ahead for props, benches and a parked car, and swerve around them
    let want = Math.atan2(-dz, dx);
    this.lookTimer = (this.lookTimer ?? 0) - dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.08;
      const reach = Math.min(dist, 0.5 + this.speed * 0.35);
      const seen = [0.45, 0, -0.45].map((a) => this.look(p, this.heading + a, reach));
      this.swerve = seen.some((d) => d < reach) ? (seen[0] > seen[2] ? 1 : -1) * (seen[1] < reach ? 1.3 : 0.6) : 0;
    }
    if (this.swerve) want = this.heading + this.swerve;
    const turn = clamp(angleDiff(this.heading, want) * 9, -7, 7);
    this.heading += turn * dt;
    const pace = this.pace * (Math.abs(turn) > 4 ? 0.5 : 1);
    this.speed += clamp(pace - this.speed, -9 * dt, 7 * dt);
    this.wantX = Math.cos(this.heading) * this.speed;
    this.wantZ = -Math.sin(this.heading) * this.speed;
    const v = this.body.linvel();
    this.body.setLinvel({ x: this.wantX, y: v.y, z: this.wantZ }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setRotation(yawQuat(this.heading), true);

    // Not getting anywhere: go somewhere else
    this.checkTimer = (this.checkTimer ?? 0) + dt;
    if (this.checkTimer > 0.8) {
      const moved = Math.hypot(p.x - (this.checkX ?? 99), p.z - (this.checkZ ?? 99));
      if (moved < this.pace * 0.15 || this.time > 12) this.wander(p);
      this.checkTimer = 0; this.checkX = p.x; this.checkZ = p.z;
    }
  }

  // ─────────────────────────── finding its way ───────────────────────────

  wander(p) {
    this.enter('move');
    this.target = null;
    this.pace = this.fleeing ? RUN * 1.45 : Math.random() < 0.25 ? TROT : RUN * (0.95 + Math.random() * 0.3);
    this.pickTarget(p);
  }

  /** A spot it can reach in a straight line. */
  pickTarget(p) {
    const car = this.carPos, near = this.driving ? car : this.world.home;
    const try_ = (x, z) => this.isFree(x, z) && this.isClear(p, x, z) && (this.target = { x, z });
    if (this.fleeing) {
      const away = Math.atan2(p.z - car.z, p.x - car.x);
      for (let i = 0; i < 14; i++) {
        const a = away + (i % 2 ? 1 : -1) * i * 0.17, d = 5 - i * 0.2;
        if (try_(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d)) return;
      }
    } else if (this.driving && this.carSpeed > 1 && Math.random() < 0.85) {
      // Dash across, just in front of the car
      this.pace = RUN * 1.15;
      const lead = clamp(Math.hypot(car.x - p.x, car.z - p.z) / this.pace, 0.6, 2);
      const ax = car.x + this.carVel.x * lead, az = car.z + this.carVel.z * lead;
      const d = Math.hypot(ax - p.x, az - p.z) || 1;
      for (const past of [2.5, 1.2, 0]) if (d < 12 && try_(ax + ((ax - p.x) / d) * past, az + ((az - p.z) / d) * past)) return;
    }
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2, d = i < 15 ? 2 + Math.random() * 5 : 1 + Math.random() * 3;
      const o = i < 15 ? near : p;
      if (Math.hypot(o.x + Math.cos(a) * d - p.x, o.z + Math.sin(a) * d - p.z) > 1 && try_(o.x + Math.cos(a) * d, o.z + Math.sin(a) * d)) return;
    }
    // Boxed in: any direction will do for a moment
    const a = Math.random() * Math.PI * 2;
    this.target = { x: p.x + Math.cos(a), z: p.z + Math.sin(a) };
  }

  isFree(x, z) {
    const B = this.world.bounds, m = 0.7;
    if (x < B.minX + m || x > B.maxX - m || z < B.minZ + m || z > B.maxZ - m) return false;
    if (this.world.avoid.some((r) => inRect(r, x, z, 0.4))) return false;
    const { world, RAPIER } = this.physics;
    return !world.intersectionWithShape({ x, y: 0.36, z }, yawQuat(0), this.probe, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
  }

  /** Nothing solid and no pond on the straight line to x, z? */
  isClear(p, x, z) {
    const d = Math.hypot(x - p.x, z - p.z), n = Math.ceil(d / 0.25);
    let inside = this.world.avoid.filter((r) => inRect(r, p.x, p.z, 0.3)); // may walk out of a zone it was thrown into
    for (let i = 1; i <= n; i++) {
      const px = lerp(p.x, x, i / n), pz = lerp(p.z, z, i / n);
      inside = inside.filter((r) => inRect(r, px, pz, 0.3));
      if (this.world.avoid.some((r) => !inside.includes(r) && inRect(r, px, pz, 0.3))) return false;
    }
    const a = Math.atan2(-(z - p.z), x - p.x);
    const { EXCLUDE_DYNAMIC } = this.physics.RAPIER.QueryFilterFlags;
    return [-0.16, 0.16].every((s) => this.look({ x: p.x + Math.sin(a) * s, y: p.y, z: p.z + Math.cos(a) * s }, a, d, EXCLUDE_DYNAMIC) >= d);
  }

  /** Distance to the first obstacle in a direction, at belly height. A moving car is not seen coming. */
  look(p, angle, reach, flags = undefined) {
    const r = this.ray;
    r.origin = { x: p.x, y: Math.max(p.y, CENTRE.y) + 0.02, z: p.z };
    r.dir = { x: Math.cos(angle), y: 0, z: -Math.sin(angle) };
    const careless = this.driving && this.carSpeed > 0.5;
    const hit = this.physics.world.castRay(r, reach, true, flags, undefined, undefined, this.body,
      (c) => !careless || this.physics.colliderTags.get(c.handle)?.name !== 'car');
    return hit ? hit.timeOfImpact : reach;
  }

  groundAt(p) {
    const r = this.ray;
    r.origin = { x: p.x, y: p.y + 0.1, z: p.z };
    r.dir = { x: 0, y: -1, z: 0 };
    const hit = this.physics.world.castRay(r, 3, true, this.physics.RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, undefined, this.body);
    return hit ? r.origin.y - hit.timeOfImpact : 0;
  }

  // ─────────────────────────── every frame ───────────────────────────

  update(dt) {
    const s = this.state, speed = this.speed;
    let clip = 'idle', rate = 1;
    if (s === 'tumble') { clip = 'tumble'; const w = this.body.angvel(); rate = clamp(Math.hypot(w.x, w.y, w.z) / 8, 0.15, 1.4); }
    else if (s === 'leap') { clip = 'run'; rate = 0.6; }
    else if (s === 'move' && speed > 1.5) { clip = 'run'; rate = speed / RUN; }
    else if (s === 'move' && speed > 0.1) { clip = 'trot'; rate = speed / TROT; }
    const k = 1 - Math.exp(-dt * (s === 'tumble' ? 25 : 10));
    for (const [name, a] of Object.entries(this.clips)) {
      a.setEffectiveWeight(a.getEffectiveWeight() + ((name === clip ? 1 : 0) - a.getEffectiveWeight()) * k);
      if (name === clip) a.setEffectiveTimeScale(rate);
    }
    this.mixer.update(dt);
    if (s === 'dazed' || s === 'getup') this.dizzyStars(dt);
  }

  dizzyStars(dt) {
    this.starTimer = (this.starTimer ?? 0) - dt;
    if (this.starTimer > 0) return;
    this.starTimer = 0.05;
    const h = this.headBone.getWorldPosition(_v), a = this.time * 9;
    for (const o of [0, Math.PI]) {
      this.game.effects.particles.emit({ x: h.x + Math.cos(a + o) * 0.1, y: h.y + 0.13, z: h.z + Math.sin(a + o) * 0.1 }, { x: 0, y: 0.03, z: 0 },
        { color: [1, 0.85, 0.2], alpha: 1, size: 0.028, life: 0.3, grow: 0 });
    }
  }
}

const inRect = (r, x, z, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
const yawQuat = (a) => new THREE.Quaternion().setFromAxisAngle(UP, a);
const angleDiff = (a, b) => THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
