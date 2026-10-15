import * as THREE from 'three';
import { VehiclePhysics } from '../physics/VehiclePhysics.js';
import { buildProceduralCar } from './CarModel.js';
import { buildGlbCar } from './ModelLoader.js';
import { createBoostFlame } from './Effects.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _side = new THREE.Vector3();

/**
 * Player vehicle: Rapier ray-cast vehicle + Three.js model + effects.
 */
export class Vehicle {
  constructor({ physics, scene, spec, paint, spawn, effects, glb = null }) {
    this.physics = physics;
    this.scene = scene;
    this.spec = spec;
    this.effects = effects; // { skids, particles }

    // GLB cars carry a spec whose wheel geometry was measured from the model
    if (glb) this.spec = spec = glb.spec;
    this.sim = new VehiclePhysics(physics.RAPIER, physics.world, spec, spawn.position, spawn.yaw);
    this.resetTo(spawn);
    physics.tag(this.sim.collider, { name: 'car' });

    const chassisInfo = { halfY: this.sim.halfExtents.y, wheelLocal: this.sim.wheelLocal, restWheelY: this.sim.restWheelY };
    const model = glb ? buildGlbCar(glb, chassisInfo, paint) : buildProceduralCar(spec, chassisInfo, paint);
    this.model = model;
    this.root = model.root;
    scene.add(this.root);
    this.synced = physics.sync(this.sim.body, this.root);
    this.synced.apply(1);

    this.flames = model.exhaust.map((p) => {
      const f = createBoostFlame();
      f.position.copy(p);
      this.root.add(f);
      return f;
    });

    this.input = { throttle: 0, steer: 0, brake: false, boost: false };
    this.boostEnergy = 100;
    this.boosting = false;
    this.wheelPos = new THREE.Vector3();
    this.contactHistory = [true, true, true, true];
    this.landingImpact = 0;
    this.prevVy = 0;
  }

  setPaint(color) {
    for (const m of this.model.paintMats) m.color.set(color);
  }

  /** Fixed-step update (called before world.step). */
  fixedUpdate(input, dt) {
    const wantsBoost = input.boost && input.throttle > 0 && this.boostEnergy > 1;
    this.boosting = wantsBoost;
    this.boostEnergy = wantsBoost
      ? Math.max(0, this.boostEnergy - 28 * dt)
      : Math.min(100, this.boostEnergy + 11 * dt);
    this.input = { ...input, boost: wantsBoost };
    this.prevVy = this.sim.body.linvel().y;
    this.sim.update(this.input, dt);
  }

  get grounded() {
    return this.sim.wheelsInContact();
  }

  get speed() {
    return this.sim.speed;
  }

  position(out = new THREE.Vector3()) {
    const t = this.sim.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  quaternion(out = new THREE.Quaternion()) {
    const r = this.sim.body.rotation();
    return out.set(r.x, r.y, r.z, r.w);
  }

  /** Per-frame visual update (wheels, lights, effects). */
  render(dt) {
    const sim = this.sim;
    const wr = this.spec.wheel.radius;
    const speed = sim.speed;
    const absV = Math.abs(speed);
    const q = this.root.quaternion;
    const body = sim.body;
    const lv = body.linvel();
    const av = body.angvel();
    const bp = body.translation();

    for (let i = 0; i < 4; i++) {
      const w = this.model.wheels[i];
      sim.wheelLocalPosition(i, this.wheelPos);
      w.pivot.position.copy(this.wheelPos);
      w.pivot.rotation.y = sim.wheelSteer(i);
      const spin = sim.wheelSpin(i);
      w.spin.rotation.z = w.mirrored ? -spin : spin;

      // Contact effects
      const inContact = sim.controller.wheelIsInContact(i);
      if (!inContact) {
        this.effects.skids.lift(i);
        continue;
      }
      // World position of contact patch
      _w.copy(this.wheelPos).applyQuaternion(q).add(this.root.position);
      _w.y -= wr * 0.98;
      const cp = sim.controller.wheelContactPoint(i);
      if (cp) _w.set(cp.x, cp.y, cp.z);
      // Velocity of the chassis at the wheel → lateral slip
      _v.set(_w.x - bp.x, _w.y - bp.y, _w.z - bp.z);
      const pvx = lv.x + (av.y * _v.z - av.z * _v.y);
      const pvy = lv.y + (av.z * _v.x - av.x * _v.z);
      const pvz = lv.z + (av.x * _v.y - av.y * _v.x);
      _side.set(0, 0, 1).applyQuaternion(_q.copy(q));
      if (i < 2) _side.applyAxisAngle(_v.set(0, 1, 0).applyQuaternion(q), sim.wheelSteer(i));
      const lat = Math.abs(pvx * _side.x + pvy * _side.y + pvz * _side.z);
      const braking = this.input.brake && absV > 1.5;
      const spinning = this.boosting && absV < 2.5 && i >= 2;
      const slip = Math.max(lat > 0.9 ? Math.min(1, (lat - 0.9) / 2.5) : 0, braking ? 0.7 : 0, spinning ? 0.8 : 0);
      if (slip > 0.05) {
        this.effects.skids.add(i, _w, _side, this.spec.wheel.width * 0.9, Math.min(1, slip));
        if (Math.random() < slip * 0.6) {
          this.effects.particles.emit(_w, { x: (Math.random() - 0.5) * 0.3, y: 0.15 + Math.random() * 0.2, z: (Math.random() - 0.5) * 0.3 }, {
            color: [0.9, 0.9, 0.92], alpha: 0.35 * slip, size: 0.05, life: 0.9, grow: 2.2,
          });
        }
      } else {
        this.effects.skids.lift(i);
      }
    }

    // Brake / reverse lights
    const braking = this.input.brake || (this.input.throttle < 0 && speed > 0.3) || (this.input.throttle > 0 && speed < -0.3);
    for (const m of this.model.lights.tailMats) m.emissiveIntensity = braking ? 4 : 0.6;

    // Boost flames
    for (const f of this.flames) {
      f.visible = this.boosting;
      if (this.boosting) {
        const s = 0.8 + Math.random() * 0.5;
        f.scale.set(s, 0.9 + Math.random() * 0.3, 0.9 + Math.random() * 0.3);
      }
    }
    if (this.boosting && Math.random() < 0.5) {
      for (const f of this.flames) {
        f.getWorldPosition(_w);
        this.effects.particles.emit(_w, { x: -lv.x * 0.2, y: 0.05, z: -lv.z * 0.2 }, { color: [1, 0.6, 0.2], alpha: 0.6, size: 0.025, life: 0.25, grow: 0.5 });
      }
    }
  }

  /** Place the car on the floor at a spawn point ({position, yaw}, position.y = floor height). */
  resetTo(spawn) {
    const p = spawn.position;
    const pos = { x: p.x, y: p.y + this.sim.restHeight + 0.005, z: p.z };
    if (this.synced) this.reset(pos, spawn.yaw);
    else this.sim.reset(pos, spawn.yaw);
  }

  reset(position, yaw) {
    this.sim.reset(position, yaw);
    this.synced.savePrev();
    this.synced.apply(1);
    this.boosting = false;
    for (let i = 0; i < 4; i++) this.effects.skids.lift(i);
  }

  dispose() {
    this.physics.unsync(this.sim.body);
    this.sim.dispose();
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
      }
    });
  }
}
