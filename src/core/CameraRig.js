import * as THREE from 'three';

const MODES = [
  { id: 'chase', label: 'Chase Cam' },
  { id: 'far', label: 'Far Chase' },
  { id: 'hood', label: 'Bumper Cam' },
  { id: 'pilot', label: 'RC Pilot View' },
];

const _target = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _dir = new THREE.Vector3();

/**
 * Third-person / first-person / pilot camera with mouse-drag orbit and
 * physics ray-cast occlusion avoidance.
 */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.bounds = { minX: -7, maxX: 7, minZ: -5.5, maxZ: 5.5, maxY: 3.2 };
    this.useSetting('rc-cam');
    this.orbit = { yaw: 0, pitch: 0, dragging: false, lastX: 0, lastY: 0, idle: 0 };
    this.heading = 0;
    this.pos = new THREE.Vector3(0, 1, 4);
    this.look = new THREE.Vector3();
    this.pilotPos = new THREE.Vector3(0, 1.55, 4.6);
    this.garageAngle = 0;
    this.shake = 0;
    this.up = new THREE.Vector3(0, 1, 0);

    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.orbit.dragging = true;
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
    });
    window.addEventListener('pointerup', () => (this.orbit.dragging = false));
    window.addEventListener('pointermove', (e) => {
      if (!this.orbit.dragging) return;
      this.orbit.yaw -= (e.clientX - this.orbit.lastX) * 0.006;
      this.orbit.pitch = THREE.MathUtils.clamp(this.orbit.pitch + (e.clientY - this.orbit.lastY) * 0.004, -0.35, 1.0);
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
      this.orbit.idle = 0;
    });
  }

  /** Races remember their own view: the fixed RC Pilot View is hard to race with. */
  useSetting(key) {
    this.settingKey = key;
    this.modeIndex = Number(localStorage.getItem(key) ?? 0) % MODES.length;
  }

  /** Point the rig at a (new) level's physics world and bounds. */
  setWorld(physics, bounds, isRace = false) {
    this.useSetting(isRace ? 'rc-cam-race' : 'rc-cam');
    this.physics = physics;
    this.bounds = bounds;
    this.pilotPos.set((bounds.minX + bounds.maxX) / 2, 1.55, Math.min(bounds.maxZ - 0.5, 4.6));
  }

  get mode() {
    return MODES[this.modeIndex];
  }

  cycle() {
    this.modeIndex = (this.modeIndex + 1) % MODES.length;
    localStorage.setItem(this.settingKey, String(this.modeIndex));
    this.orbit.yaw = 0;
    this.orbit.pitch = 0;
    return this.mode;
  }

  addShake(amount) {
    this.shake = Math.min(0.05, this.shake + amount);
  }

  snap(vehicle) {
    this.heading = headingOf(vehicle.root.quaternion);
    this.update(vehicle, 1, true);
  }

  update(vehicle, dt, snap = false) {
    const car = vehicle.root;
    const size = vehicle.spec.body.length;
    const k = snap ? 1 : 1 - Math.exp(-dt * 8);

    // Heading follows the car yaw only (flips don't whip the camera around)
    const carHeading = headingOf(car.quaternion);
    const grounded = vehicle.grounded > 0;
    const hk = snap ? 1 : 1 - Math.exp(-dt * (grounded ? 5 : 1.2));
    this.heading = lerpAngle(this.heading, carHeading, hk);

    // Orbit offset relaxes back when not dragging
    if (!this.orbit.dragging) {
      this.orbit.idle += dt;
      if (this.orbit.idle > 1.5) {
        this.orbit.yaw *= Math.exp(-dt * 2);
        this.orbit.pitch *= Math.exp(-dt * 2);
      }
    }

    const mode = this.mode.id;
    // In a loop or corkscrew the whole view turns with the road
    const ride = mode === 'pilot' ? null : vehicle.ride;
    _dir.set(0, 1, 0);
    if (ride) _dir.applyQuaternion(car.quaternion);
    this.up.lerp(_dir, snap ? 1 : 1 - Math.exp(-dt * (ride ? 12 : 6))).normalize();
    this.camera.up.copy(this.up);
    _target.copy(car.position);
    if (ride && mode !== 'hood') {
      const far = mode === 'far', T = ride.track;
      const back = size * (far ? 4.6 : 2.6) + 0.35;
      // Follow along the road itself, so the camera never cuts through the loop
      const i = ride.i - back / T.step, n = Math.floor(i);
      T.point(n, ride.lat * 0.7, size * (far ? 1.7 : 1) + 0.05, _desired).lerp(T.point(n + 1, ride.lat * 0.7, size * (far ? 1.7 : 1) + 0.05, _fwd), i - n);
      this.pos.lerp(_desired, snap ? 1 : 1 - Math.exp(-dt * 16));
      _fwd.set(size * 0.6, vehicle.spec.body.height * 0.6, 0).applyQuaternion(car.quaternion).add(_target);
      this.look.lerp(_fwd, snap ? 1 : 1 - Math.exp(-dt * 20));
      this.heading = T.yawAt(ride.g.b + 2);
      this.camera.fov = 74;
    } else if (mode === 'hood') {
      _q.copy(car.quaternion);
      _desired.set(size * 0.32, vehicle.spec.body.height * 0.55, 0).applyQuaternion(_q).add(car.position);
      _fwd.set(1, 0.02, 0).applyQuaternion(_q);
      this.pos.copy(_desired);
      this.look.copy(_desired).addScaledVector(_fwd, 2);
      this.camera.fov = 75;
    } else if (mode === 'pilot') {
      // Stand like a person with a transmitter, walking slowly to keep the car in range
      const flat = _dir.set(car.position.x - this.pilotPos.x, 0, car.position.z - this.pilotPos.z);
      const d = flat.length();
      const maxD = 3.2, minD = 1.4;
      if (d > maxD) this.pilotPos.addScaledVector(flat.normalize(), (d - maxD) * Math.min(1, dt * 1.5));
      else if (d < minD && d > 0.01) this.pilotPos.addScaledVector(flat.normalize(), -(minD - d) * Math.min(1, dt * 1.5));
      const B = this.bounds;
      this.pilotPos.x = THREE.MathUtils.clamp(this.pilotPos.x, B.minX + 0.4, B.maxX - 0.4);
      this.pilotPos.z = THREE.MathUtils.clamp(this.pilotPos.z, B.minZ + 0.4, B.maxZ - 0.4);
      this.pilotPos.y = 1.55 + Math.max(0, B.groundAt?.(this.pilotPos.x, this.pilotPos.z) ?? 0);
      this.pos.lerp(this.pilotPos, snap ? 1 : 1 - Math.exp(-dt * 4));
      this.look.lerp(_target, snap ? 1 : 1 - Math.exp(-dt * 10));
      this.camera.fov = 50;
    } else {
      const far = mode === 'far';
      const dist = size * (far ? 4.6 : 2.3) + (far ? 0.4 : 0.2);
      const height = size * (far ? 2.2 : 0.85) + 0.05;
      const yaw = this.heading + Math.PI + this.orbit.yaw;
      const pitch = Math.atan2(height, dist) + this.orbit.pitch;
      _desired.set(
        Math.cos(yaw) * Math.cos(pitch) * dist,
        Math.sin(pitch) * dist,
        -Math.sin(yaw) * Math.cos(pitch) * dist,
      );
      // Speed pull-back
      const sp = Math.min(1, Math.abs(vehicle.speed) / 10);
      _desired.multiplyScalar(1 + sp * 0.25);
      _desired.add(_target);
      this.avoidOcclusion(_target, _desired, vehicle);
      this.clampToRoom(_desired);
      this.pos.lerp(_desired, k);
      _fwd.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
      const lookAhead = _target.clone().addScaledVector(_fwd, size * 0.6);
      lookAhead.y += vehicle.spec.body.height * 0.6;
      this.look.lerp(lookAhead, snap ? 1 : 1 - Math.exp(-dt * 12));
      this.camera.fov = 62 + sp * 10;
    }

    this.camera.position.copy(this.pos);
    if (this.shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 10);
    }
    this.camera.lookAt(this.look);
    this.camera.updateProjectionMatrix();
  }

  /** Slow turntable orbit around the car for the garage screen. */
  updateGarage(vehicle, dt) {
    this.garageAngle += dt * 0.35;
    const size = vehicle.spec.body.length;
    const r = size * 2.4 + 0.25;
    const c = vehicle.root.position;
    this.pos.set(c.x + Math.cos(this.garageAngle) * r, c.y + size * 0.7 + 0.05, c.z + Math.sin(this.garageAngle) * r);
    this.camera.position.copy(this.pos);
    this.camera.up.copy(this.up.set(0, 1, 0));
    this.look.set(c.x, c.y + 0.02, c.z);
    this.camera.lookAt(this.look);
    this.camera.fov = 45;
    this.camera.updateProjectionMatrix();
  }

  avoidOcclusion(from, to, vehicle) {
    const RAPIER = this.physics.RAPIER;
    _dir.subVectors(to, from);
    const len = _dir.length();
    if (len < 1e-3) return;
    _dir.divideScalar(len);
    const origin = { x: from.x, y: from.y + 0.05, z: from.z };
    const ray = new RAPIER.Ray(origin, { x: _dir.x, y: _dir.y, z: _dir.z });
    const hit = this.physics.world.castRay(ray, len, true, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, undefined, vehicle.sim.body,
      (c) => !this.physics.colliderTags.get(c.handle)?.noCamera);
    if (hit) {
      const t = Math.max(0.12, hit.timeOfImpact - 0.06);
      to.set(origin.x + _dir.x * t, origin.y + _dir.y * t, origin.z + _dir.z * t);
    }
  }

  clampToRoom(v) {
    const B = this.bounds;
    v.x = THREE.MathUtils.clamp(v.x, B.minX + 0.08, B.maxX - 0.08);
    v.z = THREE.MathUtils.clamp(v.z, B.minZ + 0.08, B.maxZ - 0.08);
    v.y = THREE.MathUtils.clamp(v.y, B.camMinY ?? 0.04, B.maxY - 0.1);
  }
}

function headingOf(q) {
  _fwd.set(1, 0, 0).applyQuaternion(q);
  // If the car is pointing straight up/down, fall back to its up vector
  if (_fwd.x * _fwd.x + _fwd.z * _fwd.z < 0.04) _fwd.set(0, 1, 0).applyQuaternion(q).negate();
  return Math.atan2(-_fwd.z, _fwd.x);
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
