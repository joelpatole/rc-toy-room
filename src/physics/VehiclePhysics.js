/**
 * Ray-cast vehicle built on Rapier's DynamicRayCastVehicleController.
 *
 * Pure physics — no Three.js — so it can be tuned headlessly
 * (see tools/sim-vehicle.mjs).
 *
 * Chassis local frame: +X forward, +Y up, +Z right.
 */

const GRAVITY = 9.81;
const LAT_ACCEL = 13; // m/s² per unit of tyre grip
const GRIP_SCALE = Number(globalThis.process?.env?.GRIP ?? 1);
const SIDE_SCALE = Number(globalThis.process?.env?.SIDE ?? 4);
export const CAR_GROUPS = (0x0002 << 16) | 0xffff;
export const NO_CAR_GROUPS = (0x0001 << 16) | 0xfffd;
const WHEEL_NAMES = ['FL', 'FR', 'RL', 'RR'];

export class VehiclePhysics {
  /**
   * @param {typeof import('@dimforge/rapier3d-compat')} RAPIER
   * @param {import('@dimforge/rapier3d-compat').World} world
   * @param {object} spec  car entry from carCatalog
   * @param {{x:number,y:number,z:number}} position  spawn position (chassis centre)
   * @param {number} yaw  spawn heading (radians, 0 = +X)
   */
  constructor(RAPIER, world, spec, position, yaw = 0) {
    this.RAPIER = RAPIER;
    this.world = world;
    this.spec = spec;
    const p = spec.physics;
    const b = spec.body;
    const w = spec.wheel;

    this.halfExtents = { x: b.length * 0.47, y: b.height * 0.3, z: b.width * 0.47 };

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(yawQuat(yaw))
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setLinearDamping(0.02)
      .setAngularDamping(0.4);
    this.body = world.createRigidBody(bodyDesc);

    // Box inertia, inflated a little for stability (RC cars feel planted).
    const m = p.mass;
    const L = b.length, H = b.height, W = b.width;
    const inertia = {
      x: (m / 12) * (H * H + W * W) * 1.6,
      y: (m / 12) * (L * L + W * W) * 1.3,
      z: (m / 12) * (L * L + H * H) * 1.6,
    };
    const border = 0.008;
    const colDesc = RAPIER.ColliderDesc.roundCuboid(
      this.halfExtents.x - border, this.halfExtents.y - border, this.halfExtents.z - border, border)
      .setMassProperties(m, { x: 0, y: p.comY, z: 0 }, inertia, { w: 1, x: 0, y: 0, z: 0 })
      .setFriction(0.35)
      .setRestitution(0.15)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(8);
    // Membership group 2: the toy loop track ignores the chassis (only the
    // wheel ray-casts ride on it), otherwise the overhang digs into the curve.
    colDesc.setCollisionGroups(CAR_GROUPS);
    this.collider = world.createCollider(colDesc, this.body);

    // Wheels. Connection height chosen so the chassis rests at `rideClearance`.
    const sag = GRAVITY / (4 * p.stiffness);
    const restLen = p.suspRest - sag;
    const connY = w.radius + restLen - this.halfExtents.y - p.rideClearance;

    this.restWheelY = connY - restLen;
    /** Chassis-centre height above the ground when settled. */
    this.restHeight = this.halfExtents.y + p.rideClearance;
    this.controller = world.createVehicleController(this.body);
    this.wheelLocal = [];
    const fx = w.base / 2 + (w.frontBias ?? 0);
    const rx = -w.base / 2 + (w.frontBias ?? 0);
    const tz = w.track / 2;
    const conns = [
      { x: fx, y: connY, z: -tz },
      { x: fx, y: connY, z: tz },
      { x: rx, y: connY, z: -tz },
      { x: rx, y: connY, z: tz },
    ];
    conns.forEach((c, i) => {
      this.controller.addWheel(c, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 }, p.suspRest, w.radius);
      this.controller.setWheelSuspensionStiffness(i, p.stiffness);
      this.controller.setWheelSuspensionCompression(i, p.compression);
      this.controller.setWheelSuspensionRelaxation(i, p.relaxation);
      this.controller.setWheelMaxSuspensionTravel(i, p.suspTravel);
      this.controller.setWheelMaxSuspensionForce(i, m * GRAVITY * 15);
      this.controller.setWheelFrictionSlip(i, p.grip * GRIP_SCALE);
      this.controller.setWheelSideFrictionStiffness(i, p.sideStiffness * SIDE_SCALE);
      this.wheelLocal.push({ name: WHEEL_NAMES[i], conn: c });
    });

    this.steer = 0;
    this.steerInput = 0; // eased driver input, see `steerTime`
    this.boosting = false;
    /** Motor output multiplier (race bots use it to keep the pack together). */
    this.power = 1;
    /** Ground surface under the wheels (set by the game each step). */
    this.surface = { grip: 1, drag: 0 };
    this.lastDt = 1 / 120;
  }

  /** Forward speed in m/s (signed, + is forward). */
  get speed() {
    const v = this.body.linvel();
    const f = this.forward();
    return v.x * f.x + v.y * f.y + v.z * f.z;
  }

  forward() {
    return rotate(this.body.rotation(), { x: 1, y: 0, z: 0 });
  }

  up() {
    return rotate(this.body.rotation(), { x: 0, y: 1, z: 0 });
  }

  wheelsInContact() {
    let n = 0;
    for (let i = 0; i < 4; i++) if (this.controller.wheelIsInContact(i)) n++;
    return n;
  }

  /**
   * Apply driver input and advance the controller. Call once per physics
   * step, *before* world.step().
   * @param {{throttle:number, steer:number, brake:boolean, boost:boolean}} input
   */
  update(input, dt) {
    const p = this.spec.physics;
    const c = this.controller;
    const m = p.mass;
    const v = this.speed;
    const absV = Math.abs(v);
    const grounded = this.wheelsInContact();

    // ── Steering: speed sensitive, rate limited ──
    // Cap the angle so lateral acceleration stays near what the tyres can hold
    // (δ ≈ atan(L·a / v²)); keeps the car carving instead of scrubbing speed.
    const steerLimit = steerLimitAt(this.spec, absV);
    // Race set-ups ease on/off keys in over `steerTime` seconds (twice as fast back to centre)
    if (p.steerTime) {
      const easing = input.steer * this.steerInput < 0 || Math.abs(input.steer) < Math.abs(this.steerInput) ? 2 : 1;
      const step = (easing * dt) / p.steerTime;
      this.steerInput += clamp(input.steer - this.steerInput, -step, step);
    } else this.steerInput = input.steer;
    const target = -this.steerInput * steerLimit;
    const rate = 5 * dt;
    this.steer += clamp(target - this.steer, -rate, rate);
    c.setWheelSteering(0, this.steer);
    c.setWheelSteering(1, this.steer);

    // ── Throttle / brake / reverse ──
    const boostMul = input.boost ? p.boostPower ?? 1.45 : 1;
    const top = p.maxSpeed * (input.boost ? p.boostTop ?? 1.3 : 1) * this.power;
    let engine = 0;
    let brake = 0;
    const brakeImpulse = (decel) => (m * decel * dt) / 4;

    if (input.brake) {
      brake = brakeImpulse(14 * p.brake);
    } else if (input.throttle > 0) {
      if (v < -0.4) brake = brakeImpulse(10 * p.brake);
      else engine = p.engine * this.power * input.throttle * boostMul * taper(v / top);
    } else if (input.throttle < 0) {
      if (v > 0.4) brake = brakeImpulse(10 * p.brake);
      else engine = p.engine * 0.7 * input.throttle * taper(-v / p.reverseSpeed);
    } else {
      brake = brakeImpulse(1.2); // rolling resistance / motor drag
    }
    // Soft ground (sand, tall grass) adds rolling resistance
    if (this.surface.drag > 0 && grounded) brake += brakeImpulse(this.surface.drag);

    for (let i = 0; i < 4; i++) {
      c.setWheelEngineForce(i, engine / 4);
      c.setWheelBrake(i, brake);
    }
    // Handbrake-ish: lighter rear grip while braking hard makes the tail step out.
    const sg = this.surface.grip;
    const rearGrip = (input.brake && absV > 2 ? p.grip * 0.55 : p.grip) * GRIP_SCALE * sg;
    c.setWheelFrictionSlip(0, p.grip * GRIP_SCALE * sg);
    c.setWheelFrictionSlip(1, p.grip * GRIP_SCALE * sg);
    c.setWheelFrictionSlip(2, rearGrip);
    c.setWheelFrictionSlip(3, rearGrip);
    for (let i = 0; i < 4; i++) c.setWheelSideFrictionStiffness(i, p.sideStiffness * SIDE_SCALE * Math.min(1, sg + 0.15));

    c.updateVehicle(dt);

    // Stability control: nudge the real yaw rate towards the one the front wheels ask for
    if (p.stability && grounded >= 2 && absV > 0.5) {
      const u = this.up();
      const av = this.body.angvel();
      const want = (v * Math.tan(this.steer)) / this.spec.wheel.base;
      const fix = (want - (av.x * u.x + av.y * u.y + av.z * u.z)) * Math.min(1, p.stability * dt);
      this.body.setAngvel({ x: av.x + u.x * fix, y: av.y + u.y * fix, z: av.z + u.z * fix }, true);
    }

    // Newton's third law: Rapier's ray-cast controller doesn't push back on what
    // the wheels stand on, so apply each wheel's suspension force to dynamic
    // ground bodies (seesaws, planks, boxes you drive onto).
    for (let i = 0; i < 4; i++) {
      if (!c.wheelIsInContact(i)) continue;
      const col = c.wheelGroundObject(i);
      const gb = col?.parent();
      if (!gb || !gb.isDynamic()) continue;
      const f = (c.wheelSuspensionForce(i) ?? 0) * dt;
      const n = c.wheelContactNormal(i);
      const pt = c.wheelContactPoint(i);
      if (!n || !pt || f <= 0) continue;
      gb.applyImpulseAtPoint({ x: -n.x * f, y: -n.y * f, z: -n.z * f }, pt, true);
    }

    // ── Aerodynamics: drag + downforce (helps speed cars stay planted) ──
    const lv = this.body.linvel();
    const sp2 = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z;
    if (sp2 > 0.01) {
      const sp = Math.sqrt(sp2);
      const dragK = 0.012;
      const drag = dragK * sp2 * dt;
      this.body.applyImpulse({ x: (-lv.x / sp) * drag, y: (-lv.y / sp) * drag, z: (-lv.z / sp) * drag }, true);
    }
    if (grounded > 0) {
      const down = 0.25 * m * GRAVITY * Math.min(1, sp2 / (p.maxSpeed * p.maxSpeed)) * dt;
      const u = this.up();
      this.body.applyImpulse({ x: -u.x * down, y: -u.y * down, z: -u.z * down }, true);
    }

    // ── Air control: arrows pitch/roll the car mid-air for flips ──
    if (grounded === 0) {
      const av = this.body.angvel();
      const q = this.body.rotation();
      const pitchAxis = rotate(q, { x: 0, y: 0, z: 1 });
      const rollAxis = rotate(q, { x: 1, y: 0, z: 0 });
      const pitch = -input.throttle * 6 * dt; // up arrow = nose down (front flip)
      const roll = input.steer * 9 * dt;
      this.body.setAngvel({
        x: av.x + pitchAxis.x * pitch + rollAxis.x * roll,
        y: av.y + pitchAxis.y * pitch + rollAxis.y * roll,
        z: av.z + pitchAxis.z * pitch + rollAxis.z * roll,
      }, true);
    }
    this.lastDt = dt;
  }

  /** Wheel centre in chassis-local space (for rendering). */
  wheelLocalPosition(i, out) {
    const conn = this.wheelLocal[i].conn;
    const len = this.controller.wheelSuspensionLength(i) ?? this.spec.physics.suspRest;
    out.x = conn.x;
    out.y = conn.y - len;
    out.z = conn.z;
    return out;
  }

  wheelSpin(i) {
    return this.controller.wheelRotation(i) ?? 0;
  }

  wheelSteer(i) {
    return this.controller.wheelSteering(i) ?? 0;
  }

  reset(position, yaw) {
    this.body.setTranslation(position, true);
    this.body.setRotation(yawQuat(yaw), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.steer = this.steerInput = 0;
  }

  dispose() {
    this.world.removeVehicleController(this.controller);
    this.world.removeRigidBody(this.body);
  }
}

/**
 * Turbo battery shared by the player and the race bots. `car` carries
 * `boostEnergy` (0…100) and `boosting`; returns the input the motor really gets.
 */
export function drainBoost(car, input, dt) {
  const on = input.boost && input.throttle > 0 && car.boostEnergy > 1;
  car.boosting = on;
  car.boostEnergy = on ? Math.max(0, car.boostEnergy - 28 * dt) : Math.min(100, car.boostEnergy + 11 * dt);
  return { ...input, boost: on };
}

/** Largest steering angle the car allows itself at speed `v` (see update()). */
export function steerLimitAt(spec, v) {
  const p = spec.physics;
  const gripAngle = Math.atan((spec.wheel.base * (p.latAccel ?? LAT_ACCEL * p.grip)) / Math.max(0.01, v * v));
  const yawAngle = p.maxYaw ? Math.atan((spec.wheel.base * p.maxYaw) / Math.max(0.01, v)) : Infinity;
  return Math.min(p.steer, Math.max(0.06, gripAngle), yawAngle);
}

// ── helpers ──
function taper(ratio) {
  if (ratio <= 0) return 1;
  if (ratio >= 1) return 0;
  return 1 - ratio * ratio * ratio;
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function yawQuat(yaw) {
  return { w: Math.cos(yaw / 2), x: 0, y: Math.sin(yaw / 2), z: 0 };
}

export function rotate(q, v) {
  // v' = q * v * q^-1
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}
