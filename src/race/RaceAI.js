import { steerLimitAt } from '../physics/VehiclePhysics.js';

const G = 9.81;

/**
 * Bot driver: follows the track's racing line with a braking-aware speed
 * plan, uses turbo on the straights, and picks a side to overtake.
 * Pure logic over the same inputs a player has: throttle, steer, brake, boost.
 */
export class RaceAI {
  /** opts: { corner: cornering nerve (1 = the car's limit), bias: preferred lateral offset, seed } */
  constructor(track, spec, opts = {}) {
    this.track = track;
    this.spec = spec;
    this.corner = opts.corner ?? 0.9;
    this.bias = opts.bias ?? 0;
    this.phase = (opts.seed ?? 0) * 1.7;
    this.surfaceGrip = opts.surfaceGrip ?? 1;
    this.look = opts.look ?? 0; // extra seconds of anticipation
    this.offset = this.bias;
    this.time = 0;
    this.plan();
  }

  /** Target speed per sample: cornering limit, then a backward pass so the car can brake in time. */
  plan() {
    const { track, spec } = this;
    const p = spec.physics;
    const N = track.count;
    const lat = cornerAccel(spec) * this.surfaceGrip * this.corner;
    const decel = 7 * p.brake * this.surfaceGrip;
    // On a sky track the boosters throw cars far past their top speed: only bends slow them down.
    // A steep bank carries part of the cornering force (only counted where a track asks for one)
    const bank = (i) => (track.def.maxBank ? Math.abs(track.samples[i].b.y) * G * 0.8 : 0);
    const v = track.line.k.map((k, i) => Math.min(track.def.sky ? 20 : p.maxSpeed * 1.6, Math.sqrt((lat + bank(i)) / Math.max(1e-3, k))));
    for (let pass = 0; pass < 2; pass++) {
      for (let i = N - 1; i >= 0; i--) {
        const next = v[(i + 1) % N];
        v[i] = Math.min(v[i], Math.sqrt(next * next + 2 * decel * track.step));
      }
    }
    this.speeds = v;
  }

  /**
   * @param {object} me      { sim, boostEnergy, index, lat }
   * @param {object[]} cars  every racer, same shape
   */
  drive(me, cars, dt) {
    const { track, spec } = this;
    this.time += dt;
    const N = track.count;
    const at = (i) => ((i % N) + N) % N;
    const v = Math.max(0, me.sim.speed);
    const lookSteps = Math.round((0.5 + (0.13 + this.look) * v) / track.step);
    const lineLat = track.line.lat[at(me.index + lookSteps)];

    // ── Traffic: find the closest car ahead and pass on the roomier side ──
    let want = this.bias + Math.sin(this.time * 0.6 + this.phase) * 0.05;
    let gapAhead = Infinity;
    for (const o of cars) {
      if (o === me) continue;
      const ds = (o.progress - me.progress) * track.step;
      if (ds < -0.35 || ds > 0.6 + v * 0.32) continue;
      const dl = o.lat - me.lat;
      if (Math.abs(dl) > 0.42) continue;
      if (ds > 0.2 && o.sim.speed > v + 0.4) continue;
      const room = track.halfWidth - 0.2;
      const side = dl > 0.03 ? -1 : dl < -0.03 ? 1 : (o.lat > 0 ? -1 : 1);
      let goal = o.lat + side * 0.42;
      if (Math.abs(goal) > room) goal = o.lat - side * 0.42;
      want = goal - lineLat;
      if (ds > 0) gapAhead = Math.min(gapAhead, ds);
    }
    this.offset += (want - this.offset) * Math.min(1, dt * 4);
    const room = track.halfWidth - 0.2;
    const aimLat = Math.max(-room, Math.min(room, lineLat + this.offset));

    // ── Pure pursuit towards the aim point ──
    const a = track.at(me.index + lookSteps), s = me.ride ? a : a.flat ?? a;
    const pos = me.sim.body.translation();
    const dx = s.p.x + s.b.x * aimLat - pos.x;
    const dz = s.p.z + s.b.z * aimLat - pos.z;
    const f = me.sim.forward();
    const flat = Math.hypot(f.x, f.z) || 1;
    const fx = f.x / flat, fz = f.z / flat;
    const ahead = dx * fx + dz * fz;
    const right = -dx * fz + dz * fx;
    const dist = Math.hypot(dx, dz) || 1;
    const alpha = Math.atan2(right, ahead);
    const angle = Math.atan((2 * spec.wheel.base * Math.sin(alpha)) / dist);
    let steer = angle / steerLimitAt(spec, v);
    if (Math.abs(alpha) > 1.4) steer = Math.sign(alpha);
    steer = Math.max(-1, Math.min(1, steer));

    // ── Speed ──
    const target = this.speeds[at(me.index + Math.round((v * (0.06 + this.look)) / track.step))];
    let throttle = 1;
    if (v > target * 1.1) throttle = -1; // the ESC brakes when you pull reverse
    else if (v > target) throttle = 0;
    if (gapAhead < 0.45 && v > 2) throttle = Math.min(throttle, 0.4);

    // Turbo when the next stretch is fast enough to use it
    const fast = this.speeds[at(me.index + Math.round((v * 0.5) / track.step))] > spec.physics.maxSpeed * 0.98;
    if (me.boostEnergy > 55) this.boosting = true;
    if (me.boostEnergy < 4) this.boosting = false;
    const boost = !!this.boosting && throttle === 1 && fast && target > v && Math.abs(steer) < 0.75;
    return { throttle, steer, brake: false, boost };
  }
}

/** Lateral acceleration (m/s²) the car really holds before sliding or tipping. */
export function cornerAccel(spec) {
  const grip = spec.physics.grip * 0.8 * G;
  const comH = spec.wheel.radius + 0.02;
  const tip = (spec.wheel.track / 2 / comH) * G * 0.95;
  return Math.min(grip, tip);
}
