import * as THREE from 'three';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { RoomLevel } from '../levels/RoomLevel.js';
import { ParkLevel } from '../levels/ParkLevel.js';
import { KitchenLevel } from '../levels/KitchenLevel.js';
import { IslandLevel } from '../levels/IslandLevel.js';
import { SpeedwayLevel, NeonLevel, CanyonLevel, OrangeLevel } from '../levels/RaceLevel.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { CARS, REPLACED, carById } from '../vehicles/carCatalog.js';
import { loadCarModels } from '../vehicles/ModelLoader.js';
import { SkidMarks, Particles } from '../vehicles/Effects.js';
import { Collectibles } from '../gameplay/Collectibles.js';
import { Stunts } from '../gameplay/Stunts.js';
import { Missions, HUNT_MISSION } from '../gameplay/Missions.js';
import { TreasureHunt, HUNT_BONUS } from '../gameplay/TreasureHunt.js';
import { HUNTS } from '../gameplay/hunts.js';
import { DIFFICULTIES } from '../race/Race.js';
import { SURFACES } from '../physics/surfaces.js';
import { loadKit } from '../world/ModelKit.js';
import { Input } from './Input.js';
import { AudioEngine } from './Audio.js';
import { CameraRig } from './CameraRig.js';
import { UI } from '../ui/UI.js';

const IDLE = { throttle: 0, steer: 0, brake: false, boost: false };
const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();

export const LEVELS = [RoomLevel, ParkLevel, KitchenLevel, IslandLevel, SpeedwayLevel, NeonLevel, CanyonLevel, OrangeLevel];

export class Game {
  async init() {
    this.ui = new UI();
    this.ui.setLoading(0.05, 'Starting renderer…');
    this.setupRenderer();
    this.input = new Input();
    this.audio = new AudioEngine();
    this.cameraRig = new CameraRig(this.camera, this.renderer.domElement);
    this.stunts = new Stunts((title, pts, color, meta) => this.onStunt(title, pts, color, meta));
    this.score = 0;
    this.best = Number(localStorage.getItem('rc-best') ?? 0);
    this.selection = this.loadSelection();
    this.elapsed = 0;
    this.missionTimer = 0;
    this.upsideTimer = 0;
    this.state = 'loading';

    this.ui.setLoading(0.1, 'Loading car models…');
    this.glbs = await loadCarModels((p) => this.ui.setLoading(0.1 + p * 0.3, 'Loading car models…'));

    this.bindUi();
    this.clock = new THREE.Timer();
    this.clock.connect(document);
    await this.loadLevel(this.selection.level, 0.4);
    this.renderer.setAnimationLoop(() => this.frame());
    await new Promise((r) => setTimeout(r, 250));
    this.enterGarage();
  }

  // ─────────────────────────── setup ───────────────────────────

  setupRenderer() {
    const canvas = document.getElementById('scene');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.02, 60);
    this.camera.position.set(0, 1, 4);
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  /**
   * Build a level from scratch: fresh scene, fresh physics world, props,
   * stars, missions and the player's car.
   */
  async loadLevel(id, p0 = 0) {
    const prevState = this.state;
    this.state = 'loading';
    this.ui.show('loading');
    const progress = (p, text) => this.ui.setLoading(p0 + p * (1 - p0), text);
    progress(0, 'Loading physics engine…');
    this.disposeLevel();

    this.scene = new THREE.Scene();
    this.physics = await PhysicsWorld.create();
    const Level = LEVELS.find((L) => L.id === id) ?? LEVELS[0];
    this.level = new Level(this);
    await this.level.build(progress);
    await nextFrame();

    this.camera.far = this.level.cameraFar ?? 60;
    this.camera.updateProjectionMatrix();
    this.setShadowQuality(localStorage.getItem('rc-shadows') !== 'low');
    this.effects = { skids: new SkidMarks(this.scene), particles: new Particles(this.scene) };
    this.effects.particles.setViewportHeight(window.innerHeight);
    this.stars = new Collectibles(this.scene, this.level.starSpots, this.effects.particles);
    this.hunt = null;
    if (HUNTS[Level.id]) {
      const B = this.level.bounds;
      this.hunt = new TreasureHunt({
        scene: this.scene, kit: await loadKit('treasures'), particles: this.effects.particles,
        defs: HUNTS[Level.id].map((d) => ({ ...d, at: this.level.resolveSpot?.(d) ?? d.at })),
        span: Math.hypot(B.maxX - B.minX, B.maxZ - B.minZ) * 0.7,
        onFound: (def, pts) => this.onTreasure(def, pts), onComplete: () => this.onHuntComplete(),
      });
    }
    this.ui.setMode(Level.kind === 'race' ? 'race' : 'explore');
    const [first, ...rest] = this.level.missions;
    this.missions = new Missions(this.hunt ? [first, HUNT_MISSION, ...rest] : this.level.missions, (def) => this.onMission(def));
    this.stats = this.freshStats();
    this.score = 0;
    this.cameraRig.setWorld(this.physics, this.level.bounds, this.level.constructor.kind === 'race');
    this.ui.setCameraLabel(this.cameraRig.mode.label);
    this.physics.onContactForce = (a, b, f) => this.onContactForce(a, b, f);
    this.spawnVehicle();
    this.stunts.reset();
    this.ui.resetMissions();
    this.ui.renderMissions(this.missions);
    progress(1, 'Ready!');
    this.state = prevState === 'loading' ? 'loading' : 'garage';
  }

  disposeLevel() {
    if (!this.scene) return;
    this.vehicle = null;
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.physics.eventQueue.free();
    this.physics.world.free();
    this.level = null;
  }

  setShadowQuality(high) {
    const sun = this.level?.sun;
    if (sun) {
      const size = high ? 4096 : 1536;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 2 : 1.25));
    localStorage.setItem('rc-shadows', high ? 'high' : 'low');
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.effects?.particles.setViewportHeight(h);
  }

  freshStats() {
    return { treasures: 0, bestAir: 0, flips: 0, topSpeed: 0, bestDrift: 0, ...this.level.freshStats() };
  }

  loadSelection() {
    const level = LEVELS.some((L) => L.id === localStorage.getItem('rc-level')) ? localStorage.getItem('rc-level') : LEVELS[0].id;
    const saved = localStorage.getItem('rc-difficulty');
    const difficulty = DIFFICULTIES[saved] ? saved : 'pro';
    try {
      const s = JSON.parse(localStorage.getItem('rc-selection'));
      const car = carById(s?.carId);
      if (s && (car.id === s.carId || REPLACED[s.carId])) return { level, difficulty, category: car.category, carId: car.id, paint: car.paints.includes(s.paint) ? s.paint : car.paints[0] };
    } catch { /* ignore */ }
    return { level, difficulty, category: 'speed', carId: CARS[0].id, paint: CARS[0].paints[0] };
  }

  saveSelection() {
    localStorage.setItem('rc-selection', JSON.stringify(this.selection));
    localStorage.setItem('rc-level', this.selection.level);
    localStorage.setItem('rc-difficulty', this.selection.difficulty);
  }

  bindUi() {
    const ui = this.ui;
    ui.buildGarage(this.selection, LEVELS.map((L) => ({ id: L.id, label: L.label, icon: L.icon, blurb: L.blurb, kind: L.kind ?? 'explore' })), {
      onLevel: async (id) => {
        if (id === this.selection.level || this.state === 'loading') return;
        this.audio.click();
        this.selection.level = id;
        this.saveSelection();
        await this.loadLevel(id);
        this.enterGarage();
      },
      onDifficulty: (d) => {
        this.selection.difficulty = d;
        this.saveSelection();
        ui.renderGarage(this.selection);
        this.audio.click();
      },
      onCategory: (cat) => {
        if (cat === this.selection.category) return;
        const car = CARS.find((c) => c.category === cat);
        this.selectCar(car.id);
        this.audio.click();
      },
      onCar: (id) => { this.selectCar(id); this.audio.click(); },
      onPaint: (p) => {
        this.selection.paint = p;
        this.vehicle.setPaint(p);
        ui.renderGarage(this.selection);
        this.saveSelection();
        this.audio.click();
      },
      onDrive: () => this.startDriving(),
    });

    document.getElementById('btn-garage').onclick = () => this.enterGarage();
    document.getElementById('btn-camera').onclick = () => this.cycleCamera();
    document.getElementById('btn-reset').onclick = () => this.resetCar();
    document.getElementById('btn-sound').onclick = () => this.toggleMute();
    document.getElementById('btn-pause').onclick = () => this.togglePause();
    document.getElementById('p-resume').onclick = () => this.togglePause();
    document.getElementById('p-garage').onclick = () => { this.togglePause(); this.enterGarage(); };
    document.getElementById('p-reset-room').onclick = () => { this.resetLevel(); this.togglePause(); };
    document.getElementById('clue-hint').onclick = () => this.useHint();
    document.getElementById('r-again').onclick = () => this.raceAgain();
    document.getElementById('r-garage').onclick = () => this.enterGarage();
    const shadows = document.getElementById('p-shadows');
    shadows.checked = localStorage.getItem('rc-shadows') !== 'low';
    shadows.onchange = () => this.setShadowQuality(shadows.checked);
    const touchBox = document.getElementById('p-touch');
    const touchDefault = matchMedia('(pointer: coarse)').matches;
    const touchOn = localStorage.getItem('rc-touch') ? localStorage.getItem('rc-touch') === '1' : touchDefault;
    touchBox.checked = touchOn;
    document.body.classList.toggle('touch-on', touchOn);
    touchBox.onchange = () => {
      document.body.classList.toggle('touch-on', touchBox.checked);
      localStorage.setItem('rc-touch', touchBox.checked ? '1' : '0');
    };
    for (const btn of document.querySelectorAll('[data-touch]')) this.input.bindTouchButton(btn, btn.dataset.touch);
    ui.setMuted(this.audio.muted);
    ui.setCameraLabel(this.cameraRig.mode.label);

    this.input.on('camera', () => this.state === 'drive' && this.cycleCamera());
    this.input.on('reset', () => this.state === 'drive' && this.resetCar());
    this.input.on('pause', () => (this.state === 'drive' || this.state === 'paused') && this.togglePause());
    this.input.on('mute', () => this.toggleMute());
    this.input.on('hint', () => this.state === 'drive' && this.useHint());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.state === 'drive' && ui.resultsOpen) {
        e.preventDefault();
        this.raceAgain();
        return;
      }
      if (this.state !== 'garage') return;
      if (e.code === 'Enter') this.startDriving();
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') this.cycleCar(e.code === 'ArrowRight' ? 1 : -1);
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') this.cycleCar(e.code === 'ArrowDown' ? 1 : -1);
      if (e.code === 'Tab') {
        e.preventDefault();
        const cat = this.selection.category === 'speed' ? 'truck' : 'speed';
        this.selectCar(CARS.find((c) => c.category === cat).id);
      }
    });
    window.addEventListener('pointerdown', () => this.audio.unlock());
    window.addEventListener('keydown', () => this.audio.unlock());
  }

  // ─────────────────────────── vehicle ───────────────────────────

  spawnVehicle() {
    if (this.vehicle) this.vehicle.dispose();
    const spec = carById(this.selection.carId);
    this.vehicle = new Vehicle({
      physics: this.physics, scene: this.scene, spec, paint: this.selection.paint,
      spawn: this.level.spawn, effects: this.effects, glb: this.glbs[spec.id] ?? null,
    });
    const real = this.vehicle.spec;
    this.carRadius = Math.max(real.body.length, real.wheel.track + real.wheel.width) * 0.5;
  }

  selectCar(id) {
    const car = carById(id);
    this.selection = { ...this.selection, category: car.category, carId: car.id, paint: car.paints[0] };
    this.spawnVehicle();
    this.ui.renderGarage(this.selection);
    this.saveSelection();
  }

  cycleCar(dir) {
    const list = CARS.filter((c) => c.category === this.selection.category);
    const i = list.findIndex((c) => c.id === this.selection.carId);
    this.selectCar(list[(i + dir + list.length) % list.length].id);
    this.audio.click();
  }

  resetCar(toSpawn = false) {
    const v = this.vehicle;
    if (this.level.resetCar?.()) { // races put the car back on the racing line themselves
      this.stunts.reset();
      this.cameraRig.snap(v);
      return;
    }
    const p = v.position();
    const b = this.level.bounds;
    const outside = p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ || p.y < (b.minY ?? -0.2) || p.y > b.maxY;
    if (toSpawn || outside) {
      v.resetTo(this.level.spawn);
    } else {
      const fwd = _v.set(1, 0, 0).applyQuaternion(v.quaternion(_q));
      const yaw = Math.atan2(-fwd.z, fwd.x);
      v.reset({ x: p.x, y: p.y + 0.25, z: p.z }, yaw);
    }
    this.stunts.reset();
    this.level.onCarReset?.();
    this.cameraRig.snap(v);
  }

  // ─────────────────────────── states ───────────────────────────

  enterGarage() {
    this.level.onLeave?.();
    this.state = 'garage';
    this.input.enabled = false;
    this.vehicle.resetTo(this.level.spawn);
    this.vehicle.synced.savePrev();
    this.ui.renderGarage(this.selection);
    this.ui.show('garage');
  }

  startDriving() {
    if (this.state !== 'garage') return;
    this.audio.unlock();
    this.state = 'drive';
    this.input.enabled = true;
    this.ui.show('hud');
    this.ui.fadeHint();
    this.stunts.reset();
    this.level.onDrive?.();
    this.cameraRig.snap(this.vehicle);
  }

  /** Rematch from the results screen. */
  raceAgain() {
    this.audio.click();
    this.stunts.reset();
    this.level.onDrive();
    this.cameraRig.snap(this.vehicle);
  }

  useHint() {
    const r = this.hunt?.useHint();
    if (r) this.audio.click();
  }

  togglePause() {
    if (this.state === 'drive') {
      this.state = 'paused';
      this.ui.show('pause');
    } else if (this.state === 'paused') {
      this.state = 'drive';
      this.ui.show('hud');
      this.clock.update();
    }
  }

  cycleCamera() {
    const m = this.cameraRig.cycle();
    this.ui.setCameraLabel(m.label);
    this.cameraRig.snap(this.vehicle);
  }

  toggleMute() {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.ui.setMuted(this.audio.muted);
  }

  resetLevel() {
    this.stars.reset();
    this.missions.reset();
    this.stats = this.freshStats();
    this.score = 0;
    this.effects.skids.clear();
    this.hunt?.restart();
    this.level.reset();
    if (this.level.race) this.cameraRig.snap(this.vehicle);
    else this.resetCar(true);
    this.ui.renderMissions(this.missions);
  }

  // ─────────────────────────── events ───────────────────────────

  addScore(pts) {
    this.score += pts;
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem('rc-best', String(this.best));
    }
  }

  onStunt(title, pts, color, meta) {
    if (this.state !== 'drive') return;
    if (meta.flips || meta.rolls) this.stats.flips++;
    if (meta.airTime) this.stats.bestAir = Math.max(this.stats.bestAir, meta.airTime);
    if (meta.drift) this.stats.bestDrift = Math.max(this.stats.bestDrift, meta.drift);
    this.level.onStunt?.(meta);
    this.addScore(pts);
    this.ui.stunt(title, pts, color);
    if (pts) this.audio.stunt();
  }

  onMission(def) {
    this.addScore(def.reward);
    this.ui.toast(`${def.icon} ${def.title} complete!`, `+${def.reward.toLocaleString()} points`);
    this.audio.mission();
  }

  onTreasure(def, pts) {
    this.stats.treasures++;
    this.addScore(pts);
    this.ui.stunt(`💎 ${def.name}!`, pts, '#0891b2');
    this.audio.star();
  }

  onHuntComplete() {
    this.addScore(HUNT_BONUS);
    this.ui.toast('🗺 Treasure hunt complete!', `+${HUNT_BONUS.toLocaleString()} points · press H for a new hunt`);
    this.audio.mission();
    this.confetti(this.vehicle.root.position);
  }

  confetti(p) {
    const colors = [[1, 0.35, 0.35], [1, 0.82, 0.2], [0.3, 0.8, 1], [0.45, 0.95, 0.45], [0.85, 0.5, 1]];
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 1.6;
      this.effects.particles.emit({ x: p.x, y: p.y + 0.2, z: p.z }, { x: Math.cos(a) * s, y: 1.5 + Math.random() * 2.2, z: Math.sin(a) * s },
        { color: colors[i % 5], alpha: 1, size: 0.035, life: 1.6, grow: 0, gravity: 4 });
    }
  }

  onContactForce(a, b, force) {
    if (this.state !== 'drive') return;
    this.level.onContact?.(a, b);
    const car = a?.name === 'car' ? a : b?.name === 'car' ? b : null;
    const other = car === a ? b : a;
    let kind = 'thud';
    let strength;
    if (car) {
      strength = force / (this.vehicle.spec.physics.mass * 60);
      kind = other?.sound ?? (other?.name === 'wall' ? 'wall' : 'thud');
      if (strength > 2) this.cameraRig.addShake(Math.min(0.02, strength * 0.003));
    } else {
      const prop = a?.body ? a : b?.body ? b : null;
      if (!prop) return;
      const bp = prop.body.translation();
      const dist = this.camera.position.distanceTo(_v.set(bp.x, bp.y, bp.z));
      if (dist > 4) return;
      strength = (force / (prop.body.mass() * 60)) / (1 + dist);
      kind = prop.sound ?? 'thud';
    }
    if (strength > 0.4) this.audio.impact(Math.min(4, strength), kind);
  }

  // ─────────────────────────── per-step world logic ───────────────────────────

  fixedStep(dt) {
    const v = this.vehicle;
    const driving = this.state === 'drive';

    // What is under each wheel? → surface grip / drag, and a handle set for level rules
    const c = v.sim.controller;
    const ground = new Set();
    let grip = 0, drag = 0, n = 0;
    this.surfaceDust = null;
    for (let i = 0; i < 4; i++) {
      const gObj = c.wheelGroundObject(i);
      if (!gObj) continue;
      ground.add(gObj.handle);
      let name = this.physics.colliderTags.get(gObj.handle)?.surface;
      if (typeof name === 'function') {
        const p = c.wheelContactPoint(i) ?? v.position();
        name = name(p.x, p.z);
      }
      const surf = SURFACES[name] ?? SURFACES.default;
      grip += surf.grip;
      drag += surf.drag;
      if (surf.dust) this.surfaceDust = surf.dust;
      n++;
    }
    v.sim.surface = n ? { grip: grip / n, drag: drag / n } : { grip: 1, drag: 0 };

    const input = driving ? this.input.state : IDLE;
    if (driving && this.level.race) this.level.raceStep(input, dt);
    else v.fixedUpdate(input, dt);
    this.level.worldStep?.(dt, driving);
    if (!driving) return;
    this.stunts.update(v, dt);
    this.level.fixedStep(dt, ground);
    this.stats.topSpeed = Math.max(this.stats.topSpeed, Math.abs(v.speed) * 3.6);
    this.stats.bestDrift = Math.max(this.stats.bestDrift, this.stunts.drift);
  }

  // ─────────────────────────── frame ───────────────────────────

  frame() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.state === 'loading' || !this.vehicle) return;
    if (this.state !== 'paused') {
      this.elapsed += dt;
      this.physics.step(dt, (h) => this.fixedStep(h));
    }
    const v = this.vehicle;
    v.render(dt);
    this.emitSurfaceDust();
    this.effects.particles.update(this.state === 'paused' ? 0 : dt);
    this.effects.skids.update();
    this.level.update(dt, this.elapsed, this.state === 'paused');

    if (this.state === 'garage') {
      this.cameraRig.updateGarage(v, dt);
      this.audio.updateCar({ speedRatio: 0, throttle: 0, slip: 0, grounded: true, active: false });
    } else {
      this.cameraRig.update(v, dt);
      this.updateGameplay(dt);
    }
    this.level.afterCamera?.(this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  /** Sand / grass flying off the tyres. */
  emitSurfaceDust() {
    const dust = this.surfaceDust;
    if (!dust || this.state !== 'drive') return;
    const v = this.vehicle;
    const sp = Math.abs(v.speed);
    if (sp < 1 || Math.random() > Math.min(0.8, sp / 8)) return;
    const p = v.root.position;
    const back = _v.set(-1, 0, 0).applyQuaternion(v.root.quaternion);
    const pos = { x: p.x + back.x * v.spec.body.length * 0.45, y: p.y - 0.02, z: p.z + back.z * v.spec.body.length * 0.45 };
    this.effects.particles.emit(pos, { x: back.x * sp * 0.15 + (Math.random() - 0.5) * 0.4, y: 0.4 + Math.random() * 0.5, z: back.z * sp * 0.15 + (Math.random() - 0.5) * 0.4 }, {
      color: dust, alpha: 0.55, size: 0.035, life: 0.6, grow: 1.2, gravity: 3,
    });
  }

  updateGameplay(dt) {
    const v = this.vehicle;
    const pos = v.root.position;
    if (this.state === 'drive') {
      const got = this.stars.update(dt, this.elapsed, pos, this.carRadius);
      if (got) {
        this.addScore(250 * got);
        this.audio.star();
        this.ui.stunt('⭐ Star!', 250 * got, '#eab308');
      }
    }

    if (this.hunt) {
      if (this.state === 'drive') this.hunt.update(dt, this.elapsed, pos, this.carRadius);
      this.ui.updateClue(this.hunt);
    }

    // Missions (throttled)
    this.missionTimer -= dt;
    if (this.missionTimer <= 0) {
      this.missionTimer = 0.25;
      this.level.checkStats();
      if (this.state === 'drive') this.missions.update({ props: this.level.props, stars: this.stars, stats: this.stats });
      this.ui.renderMissions(this.missions);
    }

    // Upside-down detection
    _up.set(0, 1, 0).applyQuaternion(v.root.quaternion);
    if (_up.y < 0.3 && Math.abs(v.speed) < 0.6 && v.grounded < 2) this.upsideTimer += dt;
    else this.upsideTimer = 0;

    const kmh = Math.abs(v.speed) * 3.6;
    const fwd = _v.set(1, 0, 0).applyQuaternion(v.root.quaternion);
    this.ui.updateHud({
      score: this.score, stars: this.stars.collected, starsTotal: this.stars.total,
      missionsDone: this.missions.completed, missionsTotal: this.missions.state.length,
      speedKmh: kmh, maxKmh: v.sim.spec.physics.maxSpeed * 3.6 * 1.3, boost: v.boostEnergy, boosting: v.boosting,
      airText: this.stunts.liveStatus, upsideDown: this.upsideTimer > 1.2,
    });
    this.ui.drawMinimap(this.level, pos, Math.atan2(-fwd.z, fwd.x), this.stars.remaining(), this.hunt);

    // Audio
    const input = this.state === 'drive' ? this.input.state : IDLE;
    const slip = (input.brake && kmh > 6 ? 0.8 : 0) + (this.stunts.drift > 0 ? 0.7 : 0);
    this.audio.updateCar({
      speedRatio: v.speed / v.sim.spec.physics.maxSpeed, throttle: input.throttle, slip, grounded: v.grounded > 0,
      boosting: v.boosting, truck: v.spec.category === 'truck', active: this.state === 'drive',
    });
  }
}

function nextFrame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
