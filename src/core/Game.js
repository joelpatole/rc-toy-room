import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { Room, ROOM } from '../world/Room.js';
import { Props } from '../world/Props.js';
import { loadDecor } from '../world/Decor.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { CARS, carById } from '../vehicles/carCatalog.js';
import { loadCarModels } from '../vehicles/ModelLoader.js';
import { SkidMarks, Particles } from '../vehicles/Effects.js';
import { Collectibles } from '../gameplay/Collectibles.js';
import { Stunts } from '../gameplay/Stunts.js';
import { Missions } from '../gameplay/Missions.js';
import { Input } from './Input.js';
import { AudioEngine } from './Audio.js';
import { CameraRig } from './CameraRig.js';
import { UI } from '../ui/UI.js';

const IDLE = { throttle: 0, steer: 0, brake: false, boost: false };
const _v = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Game {
  async init() {
    this.ui = new UI();
    this.ui.setLoading(0.05, 'Starting renderer…');
    this.setupRenderer();
    this.ui.setLoading(0.15, 'Loading physics engine…');
    this.physics = await PhysicsWorld.create();
    this.ui.setLoading(0.35, 'Building the room…');
    await nextFrame();
    this.room = new Room(this.scene, this.physics);
    this.ui.setLoading(0.5, 'Placing toys…');
    await nextFrame();
    this.props = new Props(this.scene, this.physics, this.room);
    this.effects = { skids: new SkidMarks(this.scene), particles: new Particles(this.scene) };
    this.stars = new Collectibles(this.scene, this.room.starSpots, this.effects.particles);
    this.ui.setLoading(0.55, 'Loading furniture…');
    await loadDecor(this.room, this.physics, (p) => this.ui.setLoading(0.55 + p * 0.1, 'Loading furniture…'));
    this.ui.setLoading(0.65, 'Loading car models…');
    this.glbs = await loadCarModels((p) => this.ui.setLoading(0.65 + p * 0.3, 'Loading car models…'));

    this.input = new Input();
    this.audio = new AudioEngine();
    this.cameraRig = new CameraRig(this.camera, this.renderer.domElement, this.physics);
    this.stunts = new Stunts((title, pts, color, meta) => this.onStunt(title, pts, color, meta));
    this.missions = new Missions((def) => this.onMission(def));

    this.score = 0;
    this.best = Number(localStorage.getItem('rc-best') ?? 0);
    this.stats = this.freshStats();
    this.selection = this.loadSelection();
    this.state = 'loading';
    this.elapsed = 0;
    this.missionTimer = 0;
    this.upsideTimer = 0;

    this.bindUi();
    this.spawnVehicle();
    this.physics.onContactForce = (a, b, f) => this.onContactForce(a, b, f);

    this.ui.setLoading(1, 'Ready!');
    this.ui.renderMissions(this.missions);
    this.clock = new THREE.Timer();
    this.clock.connect(document);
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

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#cfe3f5');
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.02, 60);
    this.camera.position.set(0, 1, 4);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    const hemi = new THREE.HemisphereLight('#eef6ff', '#8b5a2b', 0.75);
    this.scene.add(hemi);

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
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.setShadowQuality(localStorage.getItem('rc-shadows') !== 'low');

    const ceiling = new THREE.PointLight('#ffe8c2', 6, 12, 1.4);
    ceiling.position.set(0, 3.0, 0);
    this.scene.add(ceiling);

    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  setShadowQuality(high) {
    const size = high ? 4096 : 1536;
    this.sun.shadow.mapSize.set(size, size);
    if (this.sun.shadow.map) {
      this.sun.shadow.map.dispose();
      this.sun.shadow.map = null;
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
    return { goal: false, loopBest: 0, onBed: false, trampHeight: 0, trampMaxY: null,
      bestAir: 0, flips: 0, topSpeed: 0, bestDrift: 0, chairMoved: 0 };
  }

  loadSelection() {
    try {
      const s = JSON.parse(localStorage.getItem('rc-selection'));
      const car = carById(s?.carId);
      if (s && car) return { category: car.category, carId: car.id, paint: car.paints.includes(s.paint) ? s.paint : car.paints[0] };
    } catch { /* ignore */ }
    return { category: 'speed', carId: CARS[0].id, paint: CARS[0].paints[0] };
  }

  saveSelection() {
    localStorage.setItem('rc-selection', JSON.stringify(this.selection));
  }

  bindUi() {
    const ui = this.ui;
    ui.buildGarage(this.selection, {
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
    document.getElementById('p-reset-room').onclick = () => { this.resetRoom(); this.togglePause(); };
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
    window.addEventListener('keydown', (e) => {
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
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: false });
    window.addEventListener('keydown', () => this.audio.unlock());
  }

  // ─────────────────────────── vehicle ───────────────────────────

  spawnVehicle() {
    if (this.vehicle) this.vehicle.dispose();
    const spec = carById(this.selection.carId);
    this.vehicle = new Vehicle({
      physics: this.physics, scene: this.scene, spec, paint: this.selection.paint,
      spawn: this.room.spawn, effects: this.effects, glb: this.glbs[spec.id] ?? null,
    });
    const real = this.vehicle.spec;
    this.carRadius = Math.max(real.body.length, real.wheel.track + real.wheel.width) * 0.5;
  }

  selectCar(id) {
    const car = carById(id);
    this.selection = { category: car.category, carId: car.id, paint: car.paints[0] };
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
    const p = v.position();
    const outside = Math.abs(p.x) > ROOM.halfX || Math.abs(p.z) > ROOM.halfZ || p.y < -0.2 || p.y > ROOM.height;
    if (toSpawn || outside) {
      v.resetTo(this.room.spawn);
      this.cameraRig.snap(v);
    } else {
      const fwd = _v.set(1, 0, 0).applyQuaternion(v.quaternion(_q));
      const yaw = Math.atan2(-fwd.z, fwd.x);
      v.reset({ x: p.x, y: p.y + 0.25, z: p.z }, yaw);
    }
    this.stunts.reset();
    this.loopRide = null;
    this.cameraRig.snap(v);
  }

  // ─────────────────────────── states ───────────────────────────

  enterGarage() {
    this.state = 'garage';
    this.input.enabled = false;
    this.vehicle.resetTo(this.room.spawn);
    this.vehicle.synced.savePrev();
    this.ui.renderGarage(this.selection);
    this.ui.show('garage');
  }

  startDriving() {
    this.audio.unlock();
    this.state = 'drive';
    this.input.enabled = true;
    this.ui.show('hud');
    this.ui.fadeHint();
    this.stunts.reset();
    this.cameraRig.snap(this.vehicle);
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

  resetRoom() {
    this.props.reset();
    this.stars.reset();
    this.missions.reset();
    this.stats = this.freshStats();
    this.score = 0;
    this.effects.skids.clear();
    this.resetCar(true);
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
    this.addScore(pts);
    this.ui.stunt(title, pts, color);
    if (pts) this.audio.stunt();
  }

  onMission(def) {
    this.addScore(def.reward);
    this.ui.toast(`${def.icon} ${def.title} complete!`, `+${def.reward.toLocaleString()} points`);
    this.audio.mission();
  }

  onContactForce(a, b, force) {
    if (this.state !== 'drive') return;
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
    v.fixedUpdate(driving ? this.input.state : IDLE, dt);
    if (!driving) return;
    this.stunts.update(v, dt);

    const body = v.sim.body;
    const c = v.sim.controller;
    const lv = body.linvel();
    const t = body.translation();
    const room = this.room;
    let onTramp = false, onLoop = false;
    for (let i = 0; i < 4; i++) {
      const g = c.wheelGroundObject(i);
      if (!g) continue;
      if (g.handle === room.colliders.trampoline.handle) onTramp = true;
      else if (g.handle === room.colliders.loop.handle) onLoop = true;
    }

    // Trampoline: springy mat returns more energy than it absorbs (it's a toy trampoline!)
    this.trampCooldown = Math.max(0, (this.trampCooldown ?? 0) - dt);
    const nearTramp = Math.hypot(t.x - room.trampoline.center.x, t.z - room.trampoline.center.z) < room.trampoline.radius + 0.05
      && t.y < room.trampoline.center.y + 0.35;
    const hSpeed = Math.hypot(lv.x, lv.z);
    if ((onTramp || nearTramp) && (lv.y < -0.6 || hSpeed > 1) && this.trampCooldown <= 0) {
      // The mat sinks under the car and throws it back up; repeated bounces build height.
      const vy = Math.min(5.2, Math.max(-lv.y * 1.12 + 0.7, 0.45 * hSpeed + 1.0));
      // A sagging mat also nudges you toward its centre
      const c = room.trampoline.center;
      body.setLinvel({ x: lv.x * 0.4 + (c.x - t.x) * 2.5, y: vy, z: lv.z * 0.4 + (c.z - t.z) * 2.5 }, true);
      body.setAngvel({ x: 0, y: body.angvel().y, z: 0 }, true);
      this.trampCooldown = 0.25;
      this.stats.trampMaxY = t.y;
      this.trampRestY = room.trampoline.center.y + v.sim.halfExtents.y + v.spec.physics.rideClearance;
      this.audio.bounce();
      for (let i = 0; i < 12; i++) {
        this.effects.particles.emit(_v.set(t.x, room.trampoline.center.y + 0.01, t.z), { x: (Math.random() - 0.5), y: 0.3, z: (Math.random() - 0.5) }, { color: [1, 1, 1], alpha: 0.4, size: 0.04, life: 0.4 });
      }
    }
    if (this.stats.trampMaxY !== null) {
      if (lv.y > -0.1) this.stats.trampMaxY = Math.max(this.stats.trampMaxY, t.y);
      this.stats.trampHeight = Math.max(this.stats.trampHeight, this.stats.trampMaxY - this.trampRestY);
      if (v.grounded && !onTramp && !nearTramp) this.stats.trampMaxY = null;
    }

    // Loop: a little Hot-Wheels "magnet" keeps a fast car glued to the track
    const up = _up.set(0, 1, 0).applyQuaternion(_q.set(body.rotation().x, body.rotation().y, body.rotation().z, body.rotation().w));
    this.updateLoopRide(dt, onLoop);

    // Booster: spinning wheels fling the car forward along the track
    if (room.zones.booster.containsPoint(_v.set(t.x, t.y, t.z))) {
      const dir = room.zones.boosterDir;
      const along = lv.x * dir.x + lv.z * dir.z;
      if (along > 0.2 && along < 9) {
        const add = 9 - along;
        body.setLinvel({ x: lv.x + dir.x * add, y: lv.y, z: lv.z + dir.z * add }, true);
        if ((this.boosterSound ?? 0) <= 0) { this.audio.booster(); this.boosterSound = 1; }
      }
    }
    this.boosterSound = Math.max(0, (this.boosterSound ?? 0) - dt);

    // Stats
    this.stats.topSpeed = Math.max(this.stats.topSpeed, Math.abs(v.speed) * 3.6);
    this.stats.bestDrift = Math.max(this.stats.bestDrift, this.stunts.drift);
    const bed = room.bed;
    if (Math.abs(t.x - bed.cx) < bed.w / 2 && Math.abs(t.z - bed.cz) < bed.l / 2 && t.y > 0.55 && v.grounded >= 2) this.stats.onBed = true;
  }

  /**
   * Loop guide. Inside the vertical loop the car follows the track centre-line;
   * its speed is integrated from gravity, motor force and drag along the
   * tangent, and it only stays attached while the track can still push on it
   * (v²κ ≥ gravity's pull away from the surface). Too slow → it falls off.
   */
  updateLoopRide(dt, onLoop) {
    const v = this.vehicle;
    const body = v.sim.body;
    const L = this.room.loop;
    const path = L.path;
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
    const g = 9.81;
    // Find segment
    while (ride.idx < path.length - 2 && path[ride.idx + 1].s < ride.s) ride.idx++;
    const a = path[ride.idx], b = path[ride.idx + 1];
    const f = THREE.MathUtils.clamp((ride.s - a.s) / (b.s - a.s), 0, 1);
    const T = _v.copy(a.t).lerp(b.t, f).normalize();
    const N = _up.copy(a.n).lerp(b.n, f).normalize();
    const k = a.k + (b.k - a.k) * f;
    const throttle = Math.max(0, this.input.state.throttle);
    const accel = -g * T.y + (throttle * p.engine * (v.boosting ? 1.45 : 1)) / p.mass - 0.012 * ride.speed * ride.speed / p.mass;
    ride.speed += accel * dt;
    // Normal force per unit mass the track must supply: v²κ + g·n_y (n points into the loop).
    const support = ride.speed * ride.speed * k + g * N.y;
    const detach = support < -0.3 || ride.speed < 0.3;
    if (detach || ride.s >= path[path.length - 1].s) {
      const done = !detach;
      body.setLinvel({ x: T.x * ride.speed, y: T.y * ride.speed, z: T.z * ride.speed }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.loopRide = null;
      if (done) {
        this.stats.loopBest = 1;
        this.ui.stunt('➰ Loop the Loop!', 1000, '#ea580c');
        this.addScore(1000);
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
    const w = ride.speed * k; // pitching around the lateral axis
    body.setAngvel({ x: Z.x * w, y: Z.y * w, z: Z.z * w }, true);
    if (Math.abs(T.y) < 0.3 && N.y < -0.8) this.stats.loopBest = Math.max(this.stats.loopBest, 0.5);
  }

  // ─────────────────────────── frame ───────────────────────────

  frame() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.state !== 'paused') {
      this.elapsed += dt;
      this.physics.step(dt, (h) => this.fixedStep(h));
    }
    const v = this.vehicle;
    v.render(dt);
    this.effects.particles.update(this.state === 'paused' ? 0 : dt);
    this.effects.skids.update();
    this.room.update(dt, this.elapsed);

    if (this.state === 'garage' || this.state === 'loading') {
      this.cameraRig.updateGarage(v, dt);
      this.audio.updateCar({ speedRatio: 0, throttle: 0, slip: 0, grounded: true, active: false });
    } else {
      this.cameraRig.update(v, dt);
      this.updateGameplay(dt);
    }
    this.renderer.render(this.scene, this.camera);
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

    // Missions (throttled)
    this.missionTimer -= dt;
    if (this.missionTimer <= 0) {
      this.missionTimer = 0.25;
      const sb = this.props.soccerBall.body.translation();
      if (this.room.zones.goal.containsPoint(_v.set(sb.x, sb.y, sb.z))) {
        if (!this.stats.goal) this.ui.stunt('⚽ GOAL!', 0, '#16a34a');
        this.stats.goal = true;
      }
      const chair = this.props.groups.chair[0];
      const ct = chair.body.translation();
      this.stats.chairMoved = Math.max(this.stats.chairMoved, Math.hypot(ct.x - chair.home.p.x, ct.z - chair.home.p.z));
      if (this.state === 'drive') this.missions.update({ props: this.props, stars: this.stars, stats: this.stats });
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
      speedKmh: kmh, maxKmh: v.spec.physics.maxSpeed * 3.6 * 1.3, boost: v.boostEnergy, boosting: v.boosting,
      airText: this.stunts.liveStatus, upsideDown: this.upsideTimer > 1.2,
    });
    this.ui.drawMinimap(this.room, pos, Math.atan2(-fwd.z, fwd.x), this.stars.remaining(), { goal: this.room.zones.goal });

    // Audio
    const input = this.state === 'drive' ? this.input.state : IDLE;
    const slip = (input.brake && kmh > 6 ? 0.8 : 0) + (this.stunts.drift > 0 ? 0.7 : 0);
    this.audio.updateCar({
      speedRatio: v.speed / v.spec.physics.maxSpeed, throttle: input.throttle, slip, grounded: v.grounded > 0,
      boosting: v.boosting, truck: v.spec.category === 'truck', active: this.state === 'drive',
    });
  }
}

function nextFrame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}
