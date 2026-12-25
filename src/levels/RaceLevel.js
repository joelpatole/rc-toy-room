import * as THREE from 'three';
import { loadKit } from '../world/ModelKit.js';
import { Track } from '../race/Track.js';
import { TRACKS } from '../race/tracks.js';
import { TrackWorld, THEMES, skyMaterial } from '../race/TrackWorld.js';
import { OrangeWorld } from '../race/OrangeWorld.js';
import { Race, DIFFICULTIES, botSpec, raceSpec } from '../race/Race.js';
import { RaceAI } from '../race/RaceAI.js';
import { SURFACES } from '../physics/surfaces.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { CARS } from '../vehicles/carCatalog.js';
import { STAR_MISSION } from '../gameplay/Missions.js';

const BOTS = 5;
const PLAYER_SLOT = 3; // 4th on the grid: cars to chase, cars chasing you
const NAMES = ['Turbo Tina', 'Max Volt', 'Rusty', 'Pixel', 'Bolt'];
const COLORS = ['#f43f5e', '#a3e635', '#f59e0b', '#c084fc', '#2dd4bf'];
export const PRIZES = [3000, 1800, 1000, 500, 250, 100];
const NO_SKIDS = { add() {}, lift() {} };
const IDLE = { throttle: 0, steer: 0, brake: false, boost: false };

const raceMissions = (parLap) => [
  { id: 'finish', icon: '🏁', title: 'Chequered Flag', desc: 'Finish a race', reward: 300, progress: ({ stats }) => (stats.finished ? 1 : 0) },
  { id: 'podium', icon: '🥉', title: 'On the Podium', desc: 'Finish in the top 3', reward: 800, progress: ({ stats }) => (stats.bestPlace <= 3 ? 1 : 0) },
  { id: 'win', icon: '🏆', title: 'Winner!', desc: 'Win on Pro or harder', reward: 2500, progress: ({ stats }) => (stats.proWin ? 1 : 0) },
  { id: 'legend', icon: '👑', title: 'Living Legend', desc: 'Win on Legend or Impossible', reward: 5000, progress: ({ stats }) => (stats.legendWin ? 1 : 0) },
  { id: 'impossible', icon: '💀', title: 'Did the Impossible', desc: 'Win on Impossible. Tailgate rivals until they slip up', reward: 10000, progress: ({ stats }) => (stats.impossibleWin ? 1 : 0) },
  { id: 'lap', icon: '⏱', title: 'Hot Lap', desc: `Beat ${parLap.toFixed(1)} s for one lap`, reward: 1000,
    progress: ({ stats }) => (stats.bestLap <= parLap ? 1 : 0), label: ({ stats }) => (stats.bestLap < 999 ? `${stats.bestLap.toFixed(2)} s` : '—') },
  { id: 'pads', icon: '⚡', title: 'Turbo Hunter', desc: 'Hit 6 turbo pads in one race', reward: 500,
    progress: ({ stats }) => Math.min(1, stats.pads / 6), label: ({ stats }) => `${Math.min(6, stats.pads)}/6` },
  { id: 'lead', icon: '🥇', title: 'Front Runner', desc: 'Lead the race for 10 seconds', reward: 700,
    progress: ({ stats }) => Math.min(1, stats.lead / 10), label: ({ stats }) => `${stats.lead.toFixed(1)} s` },
];

/** A closed circuit with bot rivals. Subclasses only pick the track and its theme. */
class RaceLevel {
  static kind = 'race';

  constructor(game) {
    this.game = game;
    this.id = this.constructor.id;
    this.def = TRACKS[this.id];
    this.missions = [STAR_MISSION, ...raceMissions(this.constructor.parLap), ...(this.constructor.extraMissions ?? [])];
    this.cameraFar = this.constructor.cameraFar ?? 200;
    this.mapFloor = THEMES[this.id].map[0];
    this.bots = [];
  }

  async build(onProgress) {
    const { scene, physics } = this.game;
    onProgress(0.1, 'Laying the track…');
    this.kit = await loadKit('scenery');
    this.setupLighting();
    this.track = new Track(this.def);
    onProgress(0.4, 'Painting the kerbs…');
    const World = this.constructor.World ?? TrackWorld;
    this.world = new World(scene, physics, this.track, this.id, this.kit);
    this.bounds = this.world.bounds;
    this.mapShapes = [];
    this.props = null;
    const slot = this.track.gridSlot(PLAYER_SLOT);
    this.spawn = { position: slot.position, yaw: slot.yaw };
    // Stars sit off the racing line: worth a detour, not free
    const N = this.track.count;
    this.starSpots = Array.from({ length: 10 }, (_, i) => {
      let at = Math.round(((i + 0.55) / 10) * N);
      while (this.track.at(at).kind === 'gap') at++;
      const ideal = this.track.line.lat[at % N];
      return this.track.point(at, (ideal > 0 ? -1 : 1) * (this.track.halfWidth - 0.35), 0.12);
    });
  }

  setupLighting() {
    const { scene, renderer } = this.game;
    const T = THEMES[this.id];
    scene.background = new THREE.Color(T.fog[0]);
    scene.fog = new THREE.Fog(...T.fog);
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(T.sky)));
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.02).texture;
    pmrem.dispose();
    scene.environmentIntensity = this.id === 'neon' ? 3.2 : 0.7;
    scene.add(new THREE.HemisphereLight(...T.hemi));
    const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9;
    sc.near = 0.5; sc.far = 45;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.sunOffset = new THREE.Vector3(...T.sun[2]);
    sun.position.copy(this.sunOffset);
    scene.add(sun, sun.target);
    this.sun = sun;
  }

  freshStats() {
    return { finished: false, bestPlace: 99, proWin: false, legendWin: false, impossibleWin: false, bestLap: 999, pads: 0, lead: 0, tricks: 0 };
  }

  // ───────────────────────── race lifecycle ─────────────────────────

  /** Called when the player presses Drive, and for every rematch. */
  onDrive() {
    const g = this.game;
    this.removeBots();
    const level = g.selection.difficulty;
    const surfaceGrip = SURFACES[this.def.surface ?? 'default'].grip;
    this.race = new Race(this.track, this.def.laps, level, {
      onCount: (n) => { this.world.setLights(4 - n); g.ui.countdown(String(n)); g.audio.countBeep(false); },
      onGo: () => { this.world.setLights('go'); g.ui.countdown('GO!'); g.audio.countBeep(true); },
      onLap: (car, t, best) => this.onLap(car, t, best),
      onFinish: (car) => this.onFinish(car),
      onPad: (car) => { if (car.isPlayer) { g.stats.pads++; g.audio.booster(); g.cameraRig.addShake(0.01); } },
      onRecover: (car) => { if (car.isPlayer) g.cameraRig.snap(car); },
      onSlip: (car) => g.ui.stunt(`😬 ${car.racer.name} slipped up!`, 0, '#7c3aed'),
      onStunt: (car, type) => this.onTrick(car, type),
    });
    const mine = g.vehicle.sim.spec = raceSpec(g.vehicle.spec);
    const rivals = CARS.filter((c) => c.category === mine.category && c.id !== mine.id);
    // Lightest models first keeps the draw cost down when a rival has to appear twice
    for (let i = 0; i < BOTS; i++) {
      const base = rivals[i % rivals.length];
      const glb = g.glbs[base.id];
      const spec = botSpec(glb?.spec ?? base, mine, level, i);
      const paint = base.paints.length ? base.paints[(i + 1) % base.paints.length] : null;
      const slot = this.track.gridSlot(i < PLAYER_SLOT ? i : i + 1);
      const car = new Vehicle({
        physics: g.physics, scene: g.scene, spec, paint, spawn: slot, tag: 'bot',
        effects: { skids: NO_SKIDS, particles: g.effects.particles }, glb: glb ? { ...glb, spec } : null,
      });
      const ai = new RaceAI(this.track, spec, { corner: DIFFICULTIES[level].corner - i * 0.02, bias: (i % 3 - 1) * 0.08, seed: i + Math.random() * 9, surfaceGrip });
      this.race.add(car, { name: NAMES[i], color: COLORS[i], ai });
      this.bots.push(car);
    }
    this.race.add(g.vehicle, { name: 'You', isPlayer: true, color: '#38bdf8' });
    g.vehicle.ai = null;
    g.stats.pads = 0;
    this.leadRun = 0;
    this.tricks = 0;
    this.resultsAt = null;
    this.world.setLights(0);
    this.race.start([...this.bots.slice(0, PLAYER_SLOT), g.vehicle, ...this.bots.slice(PLAYER_SLOT)]);
    g.ui.showRace(this.race);
  }

  /** Back to the garage. */
  onLeave() {
    this.removeBots();
    this.race = null;
    this.game.vehicle.ride = null;
    this.game.ui.hideRace();
  }

  removeBots() {
    for (const b of this.bots) b.dispose();
    this.bots = [];
  }

  onLap(car, time) {
    if (!car.isPlayer) return;
    const g = this.game;
    this.noteLap(time);
    const left = this.race.laps - car.lap;
    g.ui.stunt(left === 1 ? '🔔 Final lap!' : `Lap ${car.lap}: ${time.toFixed(2)} s`, 0, left === 1 ? '#dc2626' : '#0ea5e9');
    g.audio.countBeep(left === 1);
  }

  /** The player cleared a loop, corkscrew or jump. */
  onTrick(car, type) {
    if (!car.isPlayer || car.finished) return;
    const g = this.game;
    const [title, points] = { loop: ['➰ Loop the Loop!', 500], cork: ['🌀 Corkscrew!', 500], jump: ['🦈 Over the shark!', 400] }[type];
    g.stats.tricks = Math.max(g.stats.tricks, ++this.tricks);
    g.ui.stunt(title, points, '#ea580c');
    g.addScore(points);
    g.audio.stunt();
  }

  /** v2: laps from before the race cars were slowed down could never be beaten. */
  get recordKey() {
    return `rc-lap-v2-${this.id}`;
  }

  noteLap(time) {
    const g = this.game;
    g.stats.bestLap = Math.min(g.stats.bestLap, time);
    const key = this.recordKey;
    const record = Number(localStorage.getItem(key)) || Infinity;
    if (time < record) localStorage.setItem(key, time.toFixed(3));
    return time < record;
  }

  onFinish(car) {
    if (!car.isPlayer) return;
    const g = this.game;
    const s = g.stats;
    this.newRecord = this.noteLap(car.laps.at(-1)) || car.best <= Number(localStorage.getItem(this.recordKey));
    s.finished = true;
    s.bestPlace = Math.min(s.bestPlace, car.place);
    if (car.place === 1) {
      const level = Object.keys(DIFFICULTIES).indexOf(g.selection.difficulty); // a win also counts for the easier levels
      s.proWin ||= level >= 1;
      s.legendWin ||= level >= 2;
      s.impossibleWin ||= level >= 3;
    }
    this.prize = PRIZES[car.place - 1];
    g.addScore(this.prize);
    if (car.place <= 3) { g.audio.mission(); g.confetti(car.root.position); } else g.audio.stunt();
    g.ui.countdown(['1ST!', '2ND!', '3RD!'][car.place - 1] ?? `${car.place}TH`);
    this.resultsAt = g.elapsed + 2.2;
  }

  // ───────────────────────── hooks from the game loop ─────────────────────────

  /** Replaces the plain "drive the player's car" step. */
  raceStep(input, dt) {
    const surf = SURFACES[this.def.surface ?? 'default'];
    for (const b of this.bots) b.sim.surface = surf;
    this.race.fixedStep(input, dt, IDLE);
  }

  fixedStep(dt) {
    if (this.race?.state !== 'racing') return;
    const me = this.race.player;
    if (me.place === 1 && !me.finished && this.race.time > 1) this.leadRun += dt;
    this.game.stats.lead = Math.max(this.game.stats.lead, this.leadRun);
  }

  /** Reset button: back onto the racing line. */
  resetCar() {
    if (this.race && this.race.state === 'racing') this.race.recover(this.game.vehicle);
    return true;
  }

  reset() {
    this.onDrive();
  }

  checkStats() {}

  update(dt, elapsed) {
    const g = this.game;
    const car = g.vehicle.root.position;
    this.world.update(dt, elapsed);
    for (const b of this.bots) b.render(dt);
    this.sun.target.position.copy(car);
    this.sun.position.copy(car).add(this.sunOffset);
    if (this.race) g.ui.updateRace(this.race, dt);
    if (this.resultsAt && elapsed > this.resultsAt) {
      this.resultsAt = null;
      g.ui.showResults(this.race, { prize: this.prize, record: Number(localStorage.getItem(this.recordKey)), newRecord: this.newRecord });
    }
  }

  drawMap(ctx, X, Z, s) {
    this.world.drawMap(ctx, X, Z, s);
    for (const b of this.bots) {
      const p = b.root.position;
      ctx.fillStyle = b.racer.color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(X(p.x), Z(p.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

export class SpeedwayLevel extends RaceLevel {
  static id = 'speedway';
  static label = 'Toy Speedway';
  static icon = '🏁';
  static blurb = 'Fast banked bends on the lawn. The place to learn racing.';
  static parLap = 20.4;
}
export class NeonLevel extends RaceLevel {
  static id = 'neon';
  static label = 'Neon Nights';
  static icon = '🌃';
  static blurb = 'A glowing figure-eight with a flyover and four turbo pads.';
  static parLap = 19.9;
}
export class CanyonLevel extends RaceLevel {
  static id = 'canyon';
  static label = 'Canyon Rally';
  static icon = '🌵';
  static blurb = 'Loose dirt, crests that throw you in the air, long hairpins.';
  static parLap = 28.0;
}
/** Loops, a corkscrew and a jump, high above the sea. */
export class OrangeLevel extends RaceLevel {
  static id = 'orange';
  static label = 'Orange Rush';
  static icon = '➰';
  static blurb = 'A giant toy track over the sea: loops, a corkscrew and a shark to jump.';
  static parLap = 56;
  static cameraFar = 420;
  static World = OrangeWorld;
  static extraMissions = [
    { id: 'tricks', icon: '🎪', title: 'Stunt Show', desc: 'Clear all 8 stunts in one race', reward: 2000,
      progress: ({ stats }) => Math.min(1, stats.tricks / 8), label: ({ stats }) => `${Math.min(8, stats.tricks)}/8` },
  ];
}
