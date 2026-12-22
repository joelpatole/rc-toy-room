import * as THREE from 'three';
import { renderThumbnails } from '../world/ModelKit.js';

const PER_HUNT = 6;
const BASE = 1000;
const HINT_COST = 300;
const SPEED_BONUS = 500; // for an instant find, fading to 0 over 90 s
export const HUNT_BONUS = 2500;
const HEAT = [
  [0.86, '🔥 Burning hot!', '#ef4444'], [0.7, 'Hot', '#f97316'], [0.5, 'Warm', '#fbbf24'], [0.28, 'Cool', '#38bdf8'], [0, '❄ Freezing', '#93c5fd'],
];
const _v = new THREE.Vector3();

/**
 * Treasure hunt: one hidden object at a time. The player gets its picture, name and
 * a riddle; touching it scores and reveals the next clue. Extra hints cost points:
 * the first is a plainer clue, the second circles the area on the minimap.
 *
 * defs: [{ model, name, at: [x, y, z], hint, more, size? }]
 */
export class TreasureHunt {
  constructor({ scene, kit, particles, defs, span, onFound, onComplete }) {
    Object.assign(this, { kit, particles, defs, span, onFound, onComplete });
    this.thumbs = renderThumbnails(kit, defs.map((d) => d.model));
    this.group = new THREE.Group();
    this.group.name = 'treasure';
    scene.add(this.group);
    this.huntsDone = 0;
    this.found = 0;
    this.restart();
  }

  /** New random selection, avoiding an immediate repeat of the last object. */
  restart() {
    const last = this.current?.model;
    const pool = [...this.defs];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    if (pool[0].model === last) pool.push(pool.shift());
    this.list = pool.slice(0, Math.min(PER_HUNT, pool.length));
    this.index = 0;
    this.done = false;
    this.show();
  }

  get current() {
    return this.list?.[this.index];
  }

  get total() {
    return this.list.length;
  }

  show() {
    this.group.clear();
    this.hints = 0;
    this.time = 0;
    this.heat = 0;
    this.version = (this.version ?? 0) + 1; // lets the UI re-render only on change
    const d = this.current;
    if (!d || this.done) return;
    const m = this.kit.get(d.model, d.size ?? 0.24);
    m.position.set(...d.at);
    this.group.add(m);
    this.mesh = m;
    this.pos = new THREE.Vector3(d.at[0], d.at[1] + 0.12, d.at[2]);
    // The search circle is off-centre so it narrows the area without giving away the spot
    const a = Math.random() * Math.PI * 2;
    this.circle = { x: d.at[0] + Math.cos(a) * 0.8, z: d.at[2] + Math.sin(a) * 0.8, r: 1.5 };
  }

  /** H key: reveal the next hint (or start a new hunt when this one is finished). */
  useHint() {
    if (this.done) { this.restart(); return 'restart'; }
    if (this.hints >= 2) return null;
    this.hints++;
    this.version++;
    return 'hint';
  }

  get value() {
    return Math.max(200, BASE - this.hints * HINT_COST) + Math.round(SPEED_BONUS * Math.max(0, 1 - this.time / 90) / 10) * 10;
  }

  get heatLabel() {
    return HEAT.find(([min]) => this.heat >= min);
  }

  update(dt, elapsed, carPos, carRadius) {
    if (this.done || !this.mesh) return;
    this.time += dt;
    const d = _v.copy(carPos).sub(this.pos).length();
    this.heat = Math.max(0, 1 - Math.pow(d / this.span, 0.6));
    this.mesh.rotation.y = elapsed * 1.2;
    this.mesh.position.y = this.current.at[1] + 0.02 + Math.sin(elapsed * 2.4) * 0.012;
    // A faint glint now and then, so a sharp eye can spot it
    if (Math.random() < dt * 5) {
      const a = Math.random() * Math.PI * 2;
      this.particles.emit({ x: this.pos.x + Math.cos(a) * 0.12, y: this.pos.y + (Math.random() - 0.3) * 0.2, z: this.pos.z + Math.sin(a) * 0.12 }, { x: 0, y: 0.12, z: 0 },
        { color: [1, 0.95, 0.6], alpha: 0.95, size: 0.022, life: 0.6, grow: -0.8 });
    }
    if (d < carRadius + 0.12) this.collect();
  }

  collect() {
    const def = this.current, pts = this.value;
    for (let i = 0; i < 50; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.4 + Math.random();
      this.particles.emit(this.pos, { x: Math.cos(a) * s, y: 1 + Math.random() * 1.4, z: Math.sin(a) * s },
        { color: [[1, 0.8, 0.2], [0.4, 0.9, 1], [1, 0.45, 0.6]][i % 3], alpha: 1, size: 0.035, life: 1, grow: -0.4, gravity: 4 });
    }
    this.found++;
    this.index++;
    if (this.index >= this.list.length) {
      this.done = true;
      this.huntsDone++;
    }
    this.mesh = null;
    this.show();
    this.onFound(def, pts);
    if (this.done) this.onComplete();
  }
}
