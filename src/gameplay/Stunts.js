import * as THREE from 'three';

const TWO_PI = Math.PI * 2;
const _q = new THREE.Quaternion();
const _ax = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * Detects airtime, flips, barrel rolls, spins, drifts and wheelies from the
 * vehicle's real rigid-body motion and reports them via `onStunt`.
 */
export class Stunts {
  constructor(onStunt) {
    this.onStunt = onStunt; // (title, points, color, meta)
    this.reset();
  }

  reset() {
    this.air = false;
    this.airTime = 0;
    this.groundTime = 1;
    this.pitch = 0;
    this.roll = 0;
    this.yaw = 0;
    this.maxHeight = 0;
    this.startY = 0;
    this.drift = 0;
    this.driftPoints = 0;
    this.twoWheel = 0;
    this.bestAir = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.lastFlip = false;
  }

  /** Fixed-step update. */
  update(vehicle, dt) {
    const body = vehicle.sim.body;
    const grounded = vehicle.grounded;
    const r = body.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    const av = body.angvel();
    const t = body.translation();

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }

    if (grounded === 0) {
      this.groundTime = 0;
      if (!this.air) {
        this.airTime += dt;
        if (this.airTime > 0.12) {
          this.air = true;
          this.pitch = this.roll = this.yaw = 0;
          this.startY = t.y;
          this.maxHeight = t.y;
        }
      } else {
        this.airTime += dt;
      }
      if (this.air) {
        // Angular velocity projected onto the car's own axes
        const pitchRate = _ax.set(0, 0, 1).applyQuaternion(_q).dot(av);
        const rollRate = _ax.set(1, 0, 0).applyQuaternion(_q).dot(av);
        this.pitch += pitchRate * dt;
        this.roll += rollRate * dt;
        this.yaw += av.y * dt;
        this.maxHeight = Math.max(this.maxHeight, t.y);
      }
    } else {
      this.groundTime += dt;
      if (this.air && this.groundTime > 0.05) this.land(vehicle);
      else if (!this.air) this.airTime = 0;
      this.updateGroundStunts(vehicle, dt);
    }
  }

  land(vehicle) {
    this.air = false;
    const time = this.airTime;
    this.airTime = 0;
    _up.set(0, 1, 0).applyQuaternion(_q);
    if (_up.y < 0.3) {
      this.onStunt('Wipeout!', 0, '#94a3b8', { crash: true });
      this.combo = 1;
      return;
    }
    const tricks = [];
    let pts = 0;
    const flips = Math.floor((Math.abs(this.pitch) + 0.6) / TWO_PI);
    const rolls = Math.floor((Math.abs(this.roll) + 0.6) / TWO_PI);
    const spins = Math.floor((Math.abs(this.yaw) + 0.5) / TWO_PI);
    if (flips > 0) {
      const name = this.pitch > 0 ? 'Backflip' : 'Frontflip';
      tricks.push(flips > 1 ? `${flips}x ${name}` : name);
      pts += 600 * flips;
    }
    if (rolls > 0) {
      tricks.push(rolls > 1 ? `${rolls}x Barrel Roll` : 'Barrel Roll');
      pts += 500 * rolls;
    }
    if (spins > 0) {
      tricks.push(`${spins * 360}° Spin`);
      pts += 350 * spins;
    }
    if (time > 0.45) {
      const air = Math.round(time * 200);
      pts += air;
      if (!tricks.length) tricks.push(time > 1.2 ? 'Huge Air!' : 'Big Air');
    }
    this.bestAir = Math.max(this.bestAir, time);
    if (!tricks.length) return;
    const clean = _up.y > 0.85;
    if (clean && (flips || rolls)) {
      pts = Math.round(pts * 1.25);
      tricks.push('Clean Landing');
    }
    pts = Math.round(pts * this.combo);
    const label = tricks.join(' + ') + (this.combo > 1 ? `  ×${this.combo.toFixed(1)}` : '');
    this.onStunt(label, pts, flips || rolls ? '#a855f7' : '#0ea5e9', { airTime: time, flips, rolls, spins, height: this.maxHeight - this.startY });
    this.combo = Math.min(4, this.combo + 0.5);
    this.comboTimer = 3;
  }

  updateGroundStunts(vehicle, dt) {
    const sim = vehicle.sim;
    const body = sim.body;
    const v = body.linvel();
    const speed = Math.hypot(v.x, v.z);
    // Drift: angle between velocity and heading
    const fwd = _ax.set(1, 0, 0).applyQuaternion(_q);
    const fwdFlat = Math.hypot(fwd.x, fwd.z) || 1;
    const cos = (fwd.x * v.x + fwd.z * v.z) / (fwdFlat * (speed || 1));
    const angle = Math.acos(THREE.MathUtils.clamp(cos, -1, 1));
    if (speed > 2.5 && angle > 0.3 && angle < 2.2 && vehicle.grounded >= 3) {
      this.drift += dt;
      this.driftPoints += dt * speed * 25;
    } else if (this.drift > 0) {
      if (this.drift > 0.8) {
        const pts = Math.round(this.driftPoints * this.combo);
        this.onStunt(this.drift > 2.5 ? 'Mega Drift!' : 'Drift', pts, '#f97316', { drift: this.drift });
        this.combo = Math.min(4, this.combo + 0.25);
        this.comboTimer = 3;
      }
      this.drift = 0;
      this.driftPoints = 0;
    }
    // Two-wheeler: only one side touching, car tilted
    const c = sim.controller;
    const left = (c.wheelIsInContact(0) ? 1 : 0) + (c.wheelIsInContact(2) ? 1 : 0);
    const right = (c.wheelIsInContact(1) ? 1 : 0) + (c.wheelIsInContact(3) ? 1 : 0);
    const front = (c.wheelIsInContact(0) ? 1 : 0) + (c.wheelIsInContact(1) ? 1 : 0);
    const rear = (c.wheelIsInContact(2) ? 1 : 0) + (c.wheelIsInContact(3) ? 1 : 0);
    const twoSide = speed > 1 && ((left === 0 && right === 2) || (right === 0 && left === 2)); // parked on a ledge doesn't count
    const wheelie = front === 0 && rear === 2 && speed > 1;
    if (twoSide || wheelie) {
      this.twoWheel += dt;
      this.wheelieKind = wheelie ? 'Wheelie' : 'Two-Wheeler';
    } else if (this.twoWheel > 0) {
      if (this.twoWheel > 0.6) this.onStunt(this.wheelieKind, Math.round(this.twoWheel * 400), '#22c55e', {});
      this.twoWheel = 0;
    }
  }

  /** Live in-air rotation summary for the HUD. */
  get liveStatus() {
    if (!this.air) return null;
    const f = Math.abs(this.pitch) / TWO_PI;
    const r = Math.abs(this.roll) / TWO_PI;
    if (f > 0.4) return `Flip ${Math.round(f * 360)}°`;
    if (r > 0.4) return `Roll ${Math.round(r * 360)}°`;
    return `Air ${this.airTime.toFixed(1)}s`;
  }
}
