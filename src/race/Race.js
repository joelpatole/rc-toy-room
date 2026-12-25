import { cornerAccel } from './RaceAI.js';

const COUNTDOWN = 3.4;
/** Share of its speed a car loses per second (as a decay rate) while touching a barrier. */
const SCRAPE = 0.9;
/** Most steering the self-centring may add (1 = full lock); bends still need the driver. */
const ASSIST = 0.16;

/**
 * Race set-up of the player's car. The explore-mode cars are quick and twitchy,
 * which is fun in a big room but not between two barriers with on/off keys:
 * here they are slower, the steering eases in, never asks for more than the
 * tyres hold, and stability control keeps the tail in line.
 */
export function raceSpec(spec) {
  const s = { ...spec, physics: { ...spec.physics } };
  const p = s.physics;
  p.maxSpeed = 5.4 * Math.sqrt(p.maxSpeed / 7.6); // also brings fast cars and trucks closer together
  p.engine *= 0.72;
  p.boostPower = 1.3;
  p.boostTop = 1.18;
  p.grip = Math.max(p.grip, 2.6);
  p.sideStiffness = Math.max(p.sideStiffness, 1.15);
  p.latAccel = cornerAccel(s) * 0.85;
  p.maxYaw = 2.9;
  p.steerTime = 0.2;
  p.stability = 10;
  return s;
}

/**
 * Bot pace presets: `power` scales the motor against the player's car, `corner` is cornering nerve.
 * `nerve` (optional) lets rivals crack: after about that many seconds with the
 * player right behind it, a bot lifts off for a moment.
 */
export const DIFFICULTIES = {
  easy: { label: 'Rookie', power: 0.865, corner: 0.6, spread: 0.02, catchUp: 0.02, ease: 0.25 },
  pro: { label: 'Pro', power: 0.94, corner: 0.72, spread: 0.014, catchUp: 0.03, ease: 0.18 },
  legend: { label: 'Legend', power: 0.985, corner: 0.9, spread: 0.01, catchUp: 0.03, ease: 0.06 },
  impossible: { label: 'Impossible', power: 1, corner: 0.92, spread: 0.006, catchUp: 0.04, ease: 0.12, nerve: 3.5 },
};

/** Pressure: how close behind (m) the player must be, and how long (s) a rattled bot lifts off. */
const TAILGATE = 2.5;
const SLIP = 1.1;

/**
 * Bots drive the same kind of car as the player with a matched power-to-weight
 * ratio, so the race is about driving, not about which model you picked.
 * `playerSpec` is the player's raceSpec().
 */
export function botSpec(spec, playerSpec, difficulty, i) {
  const d = DIFFICULTIES[difficulty];
  const P = playerSpec.physics;
  const f = d.power - i * d.spread;
  const s = { ...spec, physics: { ...spec.physics } };
  s.physics.engine = (P.engine / P.mass) * spec.physics.mass * f;
  s.physics.maxSpeed = P.maxSpeed * f;
  s.physics.boostPower = P.boostPower;
  s.physics.boostTop = P.boostTop;
  s.physics.grip = Math.max(spec.physics.grip, 2.4);
  s.physics.sideStiffness = Math.max(spec.physics.sideStiffness, 1.1);
  return s;
}

/**
 * Race rules: countdown, laps, positions, turbo pads, recovery, results.
 * Racers need { sim, boostEnergy, fixedUpdate(input, dt), placeAt(position, yaw) }.
 */
export class Race {
  constructor(track, laps, difficulty = 'pro', events = {}) {
    this.difficulty = DIFFICULTIES[difficulty];
    this.track = track;
    this.laps = laps;
    this.events = events; // { onCount(n), onGo(), onLap(racer, time, best), onFinish(racer), onPad(racer), onRecover(racer), onSlip(racer) }
    this.racers = [];
    this.state = 'grid';
    this.time = 0;
    this.random = Math.random;
  }

  add(car, { name, isPlayer = false, ai = null, color = '#fff' }) {
    car.racer = { name, isPlayer, color };
    this.racers.push(Object.assign(car, { ai, isPlayer }));
    return car;
  }

  /** Put everyone on the grid; `order[slot]` = racer. */
  start(order) {
    this.order = order;
    this.time = 0;
    this.countdown = COUNTDOWN;
    this.lastCount = 4;
    this.state = 'countdown';
    this.finishers = [];
    order.forEach((car, slot) => {
      const g = this.track.gridSlot(slot);
      car.placeAt(g.position, g.yaw);
      car.boostEnergy = 60;
      car.sim.power = 1;
      Object.assign(car, { index: g.index, progress: g.index, lat: 0, lapStart: 0, lap: 0, best: Infinity, laps: [], finished: false, finishTime: 0, stuck: 0, off: 0, wrongWay: 0, place: slot + 1, padTime: 0, maxProgress: g.index, slip: 0, heat: 0, nerve: this.newNerve() });
      car.ai && (car.ai.time = 0);
    });
    this.rank();
  }

  get player() {
    return this.racers.find((r) => r.isPlayer);
  }

  /** One physics step. `playerInput` is ignored until the lights go green. */
  fixedStep(playerInput, dt, idle) {
    if (this.state === 'grid') return;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount && n >= 1 && n <= 3) { this.lastCount = n; this.events.onCount?.(n); }
      if (this.countdown <= 0) { this.state = 'racing'; this.events.onGo?.(); }
    } else this.time += dt;
    const go = this.state !== 'countdown';
    for (const car of this.racers) {
      if (go) this.track_(car, dt);
      let input = idle;
      if (go && car.ai) {
        input = car.ai.drive(car, this.racers, dt);
        if (car.finished) input = { ...input, boost: false, throttle: Math.min(input.throttle, 0.45) };
      } else if (go && car.isPlayer && !car.finished) input = this.assist(car, playerInput);
      if (go && car.ai && !car.isPlayer) {
        this.balance(car);
        if (this.pressure(car, dt)) input = { ...input, throttle: Math.min(input.throttle, 0), boost: false };
      }
      car.fixedUpdate(input, dt);
      if (!go) this.hold(car);
    }
    if (go) this.rank();
  }

  /**
   * Steering aid for on/off keys. Late corrections on a narrow track otherwise
   * grow into a zigzag from barrier to barrier. Hands off, the car straightens
   * itself along the track and eases away from the barriers; with a key held,
   * steering across the track fades out as the car turns sideways.
   */
  assist(car, input) {
    const v = car.sim.speed;
    if (input.throttle < 0 || v < 0.8) return input;
    const T = this.track;
    const t = T.at(car.index + Math.round((v * 0.15) / T.step)).t, f = car.sim.forward();
    const off = Math.atan2(f.x * t.z - f.z * t.x, f.x * t.x + f.z * t.z); // + = the track heads off to the driver's right
    if (Math.abs(off) > 1.6) return input; // facing backwards: the driver sorts it out
    let steer = input.steer;
    if (!steer) {
      const edge = Math.max(0, Math.abs(car.lat) - (T.halfWidth - 0.55)) * Math.sign(car.lat);
      steer = clamp(off * 1.2 - edge * 0.6, -ASSIST, ASSIST);
    } else {
      if (steer * off < 0) steer *= Math.max(0, 1 - Math.abs(off) / 0.6);
      if (Math.abs(off) > 0.35) steer += Math.sign(off) * Math.min(1, (Math.abs(off) - 0.35) * 2);
    }
    return { ...input, steer: clamp(steer, -1, 1) };
  }

  /** Keep the car on its grid slot during the countdown. */
  hold(car) {
    const v = car.sim.body.linvel();
    car.sim.body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
  }

  /**
   * Keep the pack together: bots that fall behind the player find a little
   * extra power (`catchUp`), and a runaway leader eases off (`ease`).
   */
  balance(car) {
    const p = this.player;
    if (!p || car.finished) { car.sim.power = 1; return; }
    const D = this.difficulty;
    const gap = (p.progress - car.progress) * this.track.step; // + = the bot is behind
    car.sim.power = 1 + (gap > 0 ? Math.min(D.catchUp, gap * 0.006) : -Math.min(D.ease, Math.max(0, -gap - 2) * 0.009));
  }

  newNerve() {
    return (this.difficulty.nerve ?? Infinity) * (0.6 + 0.8 * this.random());
  }

  /** The player's chance on the hardest level: a bot with the player on its tail makes a mistake. True while it does. */
  pressure(car, dt) {
    const p = this.player;
    if (!this.difficulty.nerve || !p || car.finished) return false;
    if (car.slip > 0) { car.slip -= dt; return true; }
    const lead = (car.progress - p.progress) * this.track.step;
    if (lead > 0 && lead < TAILGATE && this.time > 3) car.heat += dt;
    if (car.heat < car.nerve) return false;
    car.heat = 0;
    car.nerve = this.newNerve();
    car.slip = SLIP;
    this.events.onSlip?.(car);
    return true;
  }

  track_(car, dt) {
    const T = this.track;
    const pos = car.sim.body.translation();
    const near = T.nearest(pos, car.index);
    car.progress += near.i - car.index;
    car.index = near.i;
    car.lat = near.lat;
    car.maxProgress = Math.max(car.maxProgress, car.progress);

    // Turbo pads fling the car along the track
    car.padTime = Math.max(0, car.padTime - dt);
    if (car.sim.wheelsInContact() > 0 && T.padAt(near.i, near.lat)) {
      const t = T.at(near.i).t, v = car.sim.body.linvel();
      const along = v.x * t.x + v.y * t.y + v.z * t.z;
      const cap = car.sim.spec.physics.maxSpeed * 1.25;
      if (along > 0.5 && along < cap) {
        const add = Math.min(cap - along, 16 * dt);
        car.sim.body.setLinvel({ x: v.x + t.x * add, y: v.y + t.y * add, z: v.z + t.z * add }, true);
      }
      if (car.padTime <= 0 && along > 0.5) this.events.onPad?.(car);
      car.padTime = 0.6;
    }

    // Scraping along a barrier costs speed, so leaning on it is no way round a bend
    if (Math.abs(near.lat) > T.halfWidth - car.sim.halfExtents.z - 0.05 && car.sim.wheelsInContact() > 0) {
      const v = car.sim.body.linvel(), k = Math.exp(-SCRAPE * dt);
      car.sim.body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
    }

    // Barrier glance-off: a car nosing into the wall is turned back along the track instead of sticking
    const fw = car.sim.forward(), tg = T.at(near.i).t;
    const cross = fw.z * tg.x - fw.x * tg.z; // + = pointing to the driver's right of the track direction
    if (Math.abs(near.lat) > T.halfWidth - 0.36 && cross * near.lat > 0.03 && fw.x * tg.x + fw.z * tg.z > -0.2 && car.sim.wheelsInContact() > 1) {
      const w = car.sim.body.angvel();
      car.sim.body.setAngvel({ x: w.x, y: w.y + Math.sign(cross) * 40 * dt * Math.min(1, Math.abs(cross) + 0.3), z: w.z }, true);
    }

    // Laps
    const lap = Math.floor(car.maxProgress / T.count);
    if (lap > car.lap && !car.finished) {
      const lt = this.time - car.lapStart;
      car.lap = lap;
      car.lapStart = this.time;
      car.laps.push(lt);
      const best = lt < car.best;
      car.best = Math.min(car.best, lt);
      if (lap >= this.laps) {
        car.finished = true;
        car.finishTime = this.time;
        this.finishers.push(car);
        car.place = this.finishers.length;
        this.events.onFinish?.(car);
      } else this.events.onLap?.(car, lt, best);
    }

    // Wrong way / off the track / stuck
    const f = car.sim.forward(), t = T.at(near.i).t;
    const facing = f.x * t.x + f.y * t.y + f.z * t.z;
    car.wrongWay = facing < -0.3 && car.sim.speed > 0.8 ? car.wrongWay + dt : 0;
    car.off = near.dist > T.halfWidth + 1 || pos.y < -0.6 ? car.off + dt : 0;
    const flipped = car.sim.up().y < 0.3;
    const still = Math.abs(car.sim.speed) < 0.5;
    car.stuck = !car.finished && still && (car.ai || flipped) ? car.stuck + dt : 0;
    if (car.off > 0.7 || car.stuck > (car.isPlayer ? 2.5 : 1.4)) this.recover(car);
  }

  /** Put a car back on the racing line where it left it. */
  recover(car) {
    const T = this.track;
    // Pick the lane with the most room so nobody is dropped on top of another car
    let best = 0, bestRoom = -1;
    for (const lat of [0, -0.5, 0.5]) {
      const p = T.point(car.index, lat);
      let room = 9;
      for (const o of this.racers) if (o !== car) { const q = o.sim.body.translation(); room = Math.min(room, Math.hypot(q.x - p.x, q.z - p.z)); }
      if (room > bestRoom + 0.1) { bestRoom = room; best = lat; }
    }
    const p = T.point(car.index, best, 0.02);
    car.placeAt(p, T.yawAt(car.index));
    car.stuck = car.off = car.wrongWay = 0;
    this.events.onRecover?.(car);
  }

  rank() {
    const F = this.finishers.length;
    this.standings = [...this.finishers, ...this.racers.filter((r) => !r.finished).sort((a, b) => b.progress - a.progress)];
    this.standings.forEach((c, i) => { if (i >= F) c.place = i + 1; });
  }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
