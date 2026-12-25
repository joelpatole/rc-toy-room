/**
 * Headless race simulator, used to check tracks and tune bot difficulty.
 *   node tools/sim-race.mjs [track] [difficulty] [races] [playerCar]
 *   node tools/sim-race.mjs --plot > tracks.json
 * The "player" is a human proxy: on/off keys, 60 ms net lag, wobbly aim.
 * CASUAL=1 makes it a casual player instead: 170 ms late, key taps of at least
 * 90 ms, less nerve. Use it to judge how controllable the car is (wall = share
 * of the race spent touching a barrier). HANDSOFF=1 never steers at all, to
 * check that the steering aid does not drive the race by itself.
 * EXPERT=1 is a very good player: 40 ms late and close to the car's limit.
 * FIRST=n starts at race number n, so races can be split over processes.
 * TUNE='{"power":1.01}' overrides the difficulty preset without editing it.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { CARS, carById } from '../src/vehicles/carCatalog.js';
import { VehiclePhysics, drainBoost } from '../src/physics/VehiclePhysics.js';
import { Track } from '../src/race/Track.js';
import { TRACKS } from '../src/race/tracks.js';
import { RaceAI } from '../src/race/RaceAI.js';
import { SURFACES } from '../src/physics/surfaces.js';
import { Race, DIFFICULTIES, botSpec, raceSpec } from '../src/race/Race.js';

const DT = 1 / 120;
const IDLE = { throttle: 0, steer: 0, brake: false, boost: false };
const [, , a1, difficulty = 'pro', racesArg = '4', carId = 'koenigsegg'] = process.argv;

if (a1 === '--plot') {
  const out = {};
  for (const [id, def] of Object.entries(TRACKS)) {
    const t = new Track(def);
    const ai = new RaceAI(t, carById('koenigsegg'), { corner: 0.8 });
    const xz = (lat) => t.samples.map((s, i) => { const p = t.point(i, typeof lat === 'number' ? lat : lat[i]); return [p.x, p.z]; });
    out[id] = { length: t.length, minR: 1 / Math.max(...t.samples.map((s) => Math.abs(s.k))), left: xz(-t.halfWidth), right: xz(t.halfWidth), line: xz(t.line.lat), speed: ai.speeds };
  }
  console.log(JSON.stringify(out));
  process.exit();
}

await RAPIER.init();

class SimCar {
  constructor(world, spec) {
    this.sim = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 5, z: 0 }, 0);
    this.boostEnergy = 60;
    this.recovered = 0;
  }
  placeAt(p, yaw) { this.sim.reset({ x: p.x, y: p.y + this.sim.restHeight + 0.005, z: p.z }, yaw); }
  fixedUpdate(input, dt) { this.sim.surface = SURFACE; this.sim.update(drainBoost(this, input, dt), dt); }
}
let SURFACE = { grip: 1, drag: 0 };

/** Human proxy: keys are on or off, everything arrives REACTION late, and the aim slowly wanders. */
const REACTION = process.env.EXPERT ? 0.04 : 0.06; // net of anticipation
function humanise(ai, rnd) {
  const queue = [];
  const base = ai.drive.bind(ai);
  let wander = 0, owed = 0;
  ai.drive = (me, cars, dt) => {
    wander += (rnd() - 0.5) * 0.03 - wander * 0.004;
    ai.bias = wander * 2;
    const i = base(me, cars, dt);
    // Tapping a key: over ~50 ms the on/off taps average out to the wanted angle
    owed = Math.max(-6, Math.min(6, owed + i.steer));
    const steer = owed > 3 ? 1 : owed < -3 ? -1 : 0;
    owed -= steer;
    queue.push({ ...i, throttle: Math.sign(i.throttle), steer });
    return queue.length > REACTION / DT ? queue.shift() : IDLE;
  };
}

/** Casual player: reacts late, holds each key for a while, looks further ahead. */
function casual(ai, rnd) {
  const TAP = 0.09, LAG = 0.17;
  const queue = [];
  const base = ai.drive.bind(ai);
  let wander = 0, owed = 0, clock = 0, held = IDLE;
  ai.drive = (me, cars, dt) => {
    wander += (rnd() - 0.5) * 0.04 - wander * 0.004;
    ai.bias = wander * 2;
    const i = base(me, cars, dt);
    owed += i.steer * dt;
    clock -= dt;
    if (clock <= 0) {
      clock = TAP * (0.85 + rnd() * 0.5);
      const steer = owed > TAP * 0.5 ? 1 : owed < -TAP * 0.5 ? -1 : 0;
      owed = Math.max(-TAP, Math.min(TAP, owed - steer * clock));
      held = { ...i, throttle: Math.sign(i.throttle), steer };
    }
    queue.push(held);
    return queue.length > LAG / DT ? queue.shift() : IDLE;
  };
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

Object.assign(DIFFICULTIES[difficulty], JSON.parse(process.env.TUNE ?? '{}'));
const FIRST = Number(process.env.FIRST ?? 0);
const ids = a1 && a1 !== 'all' ? [a1] : Object.keys(TRACKS);
for (const id of ids) {
  const def = TRACKS[id];
  const track = new Track(def);
  SURFACE = SURFACES[def.surface ?? 'default'];
  let wins = 0, places = 0;
  const rows = [];
  for (let n = FIRST; n < FIRST + Number(racesArg); n++) {
    const rnd = mulberry(n * 977 + 13);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = DT;
    world.createCollider(RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(0.9));
    track.addColliders(RAPIER, world);
    let slips = 0;
    const stunts = {};
    const race = new Race(track, def.laps, difficulty, { onSlip: () => slips++, onStunt: (c, type) => { if (c.isPlayer) stunts[type] = (stunts[type] ?? 0) + 1; }, onRecover: (c) => { c.recovered++; if (process.env.TRACE) console.log(`  recover ${c.racer.name} t=${race.time.toFixed(1)} at=${((c.index % track.count) / track.count).toFixed(2)} lat=${c.lat.toFixed(2)} up=${c.sim.up().y.toFixed(2)}`); } });
    race.random = mulberry(n * 31 + 7);
    const D = DIFFICULTIES[difficulty];
    const pspec = raceSpec(carById(carId));
    const player = race.add(new SimCar(world, pspec), { name: 'YOU', isPlayer: true });
    player.ai = new RaceAI(track, pspec, { corner: (process.env.CASUAL ? 0.55 : process.env.EXPERT ? 0.86 : 0.74) + 0.1 * rnd(), seed: n, surfaceGrip: SURFACE.grip, look: process.env.CASUAL ? 0.2 : 0.09 });
    if (process.env.HANDSOFF) player.ai.drive = () => ({ throttle: 1, steer: 0, brake: false, boost: false });
    else if (process.env.CASUAL) casual(player.ai, rnd);
    else if (!process.env.ROBOT) humanise(player.ai, rnd); // ROBOT=1: same driver as the bots, to compare the cars alone
    const pool = CARS.filter((c) => c.category === pspec.category && c.id !== carId);
    for (let i = 0; i < 5; i++) {
      const spec = botSpec(pool[i % pool.length], pspec, difficulty, i);
      const ai = new RaceAI(track, spec, { corner: D.corner - i * 0.02, bias: (i % 3 - 1) * 0.08, seed: i + n * 5, surfaceGrip: SURFACE.grip });
      race.add(new SimCar(world, spec), { name: pool[i % pool.length].id + i, ai });
    }
    const bots = race.racers.slice(1);
    // Let the test driver use the same steering aid as the game
    const drive = player.ai.drive.bind(player.ai);
    player.ai.drive = (me, cars, dt) => race.assist(me, drive(me, cars, dt));
    race.start([...bots.slice(0, 3), player, ...bots.slice(3)]);
    let t = 0, wall = 0;
    while (t < 180 && !player.finished && !(race.finishers.length && race.time > race.finishers[0].finishTime + 6)) { race.fixedStep(IDLE, DT, IDLE); world.step(); t += DT; if (Math.abs(player.lat) > track.halfWidth - 0.2) wall += DT; }
    if (player.place === 1) wins++;
    places += player.place;
    const bot = race.standings.find((r) => !r.isPlayer);
    rows.push(`P${player.place} you ${player.finished ? player.finishTime.toFixed(1) + 's' : `${((track.count * def.laps - player.progress) * track.step).toFixed(0)} m short`} (best ${player.best.toFixed(2)}, rec ${player.recovered}, wall ${((wall / t) * 100).toFixed(0)}%) | best bot ${bot.finished ? bot.finishTime.toFixed(1) : '…'}s (best ${bot.best.toFixed(2)}) | slips ${slips} | ${Object.entries(stunts).map(([k, n]) => `${k} ${n}`).join(' ')} | bot rec ${bots.map((b) => b.recovered).join('')}`);
    world.free();
  }
  console.log(`${id} ${difficulty} ${carId} ${track.length.toFixed(0)}m: proxy wins ${wins}/${racesArg}, average place ${(places / racesArg).toFixed(1)}\n  ${rows.join('\n  ')}`);
}
