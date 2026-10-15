import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export const FIXED_DT = 1 / 120;
const MAX_STEPS_PER_FRAME = 8;

/**
 * Thin wrapper around a Rapier world:
 *  - fixed-timestep stepping with render interpolation
 *  - registry that keeps Three.js meshes in sync with dynamic bodies
 *  - helpers for common static/dynamic shapes
 *  - collision event dispatch by collider handle
 */
export class PhysicsWorld {
  static async create() {
    PhysicsWorld.ready ??= RAPIER.init();
    await PhysicsWorld.ready;
    return new PhysicsWorld();
  }

  constructor() {
    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.world.integrationParameters.numSolverIterations = 6;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.accumulator = 0;
    this.synced = []; // { body, object3d, prev:{p,q}, curr:{p,q} }
    this.colliderTags = new Map(); // collider handle -> tag object
    this.onCollision = null; // (tagA, tagB, started, colliderA, colliderB) => void
    this.onContactForce = null; // (tagA, tagB, magnitude) => void
  }

  /**
   * Advance the simulation. `beforeStep(dt)` runs before each fixed step
   * (vehicle input, custom forces).
   */
  step(frameDt, beforeStep) {
    this.accumulator += Math.min(frameDt, 0.1);
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      for (const s of this.synced) s.savePrev();
      beforeStep?.(FIXED_DT);
      this.world.step(this.eventQueue);
      this.drainEvents();
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;
    const alpha = this.accumulator / FIXED_DT;
    for (const s of this.synced) s.apply(alpha);
    return alpha;
  }

  drainEvents() {
    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!this.onCollision) return;
      this.onCollision(this.colliderTags.get(h1), this.colliderTags.get(h2), started, h1, h2);
    });
    this.eventQueue.drainContactForceEvents((e) => {
      if (!this.onContactForce) return;
      this.onContactForce(
        this.colliderTags.get(e.collider1()),
        this.colliderTags.get(e.collider2()),
        e.totalForceMagnitude(),
      );
    });
  }

  tag(collider, tag) {
    this.colliderTags.set(collider.handle, tag);
    return collider;
  }

  /** Keep `object3d` following `body` with interpolation. */
  sync(body, object3d) {
    const entry = new SyncedBody(body, object3d);
    this.synced.push(entry);
    return entry;
  }

  unsync(body) {
    this.synced = this.synced.filter((s) => s.body !== body);
  }

  // ───────────── static helpers ─────────────

  fixedBody(position = { x: 0, y: 0, z: 0 }, quaternion = null) {
    const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z);
    if (quaternion) desc.setRotation(quaternion);
    return this.world.createRigidBody(desc);
  }

  /** Static box collider. `rot` is an optional THREE.Euler / quaternion. */
  staticBox(cx, cy, cz, sx, sy, sz, opts = {}) {
    const q = toQuat(opts.rotation);
    const desc = RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
      .setTranslation(cx, cy, cz)
      .setRotation(q)
      .setFriction(opts.friction ?? 0.8)
      .setRestitution(opts.restitution ?? 0.05);
    if (opts.sensor) desc.setSensor(true);
    if (opts.events) desc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const col = this.world.createCollider(desc);
    if (opts.tag) this.tag(col, opts.tag);
    return col;
  }

  staticCylinder(cx, cy, cz, radius, height, opts = {}) {
    const desc = RAPIER.ColliderDesc.cylinder(height / 2, radius)
      .setTranslation(cx, cy, cz)
      .setRotation(toQuat(opts.rotation))
      .setFriction(opts.friction ?? 0.8)
      .setRestitution(opts.restitution ?? 0.05);
    const col = this.world.createCollider(desc);
    if (opts.tag) this.tag(col, opts.tag);
    return col;
  }

  /** Static triangle mesh from a (world-space) BufferGeometry. */
  staticTrimesh(geometry, opts = {}) {
    const g = geometry.index ? geometry : mergeToIndexed(geometry);
    const pos = g.attributes.position.array;
    const vertices = new Float32Array(pos);
    const indices = new Uint32Array(g.index.array);
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(opts.friction ?? 0.8)
      .setRestitution(opts.restitution ?? 0.05);
    const col = this.world.createCollider(desc);
    if (opts.tag) this.tag(col, opts.tag);
    return col;
  }

  staticConvex(points, opts = {}) {
    const desc = RAPIER.ColliderDesc.convexHull(new Float32Array(points))
      .setFriction(opts.friction ?? 0.8)
      .setRestitution(opts.restitution ?? 0.05);
    const col = this.world.createCollider(desc);
    if (opts.tag) this.tag(col, opts.tag);
    return col;
  }

  // ───────────── dynamic helpers ─────────────

  /**
   * Create a dynamic body + collider and sync it to `mesh`.
   * shape: {type:'box', size:[x,y,z]} | {type:'sphere', r} | {type:'cylinder', r, h}
   *      | {type:'capsule', r, h} | {type:'convex', points:Float32Array}
   */
  dynamic(mesh, shape, opts = {}) {
    const p = mesh.position;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(p.x, p.y, p.z)
      .setRotation({ x: mesh.quaternion.x, y: mesh.quaternion.y, z: mesh.quaternion.z, w: mesh.quaternion.w })
      .setLinearDamping(opts.linearDamping ?? 0.05)
      .setAngularDamping(opts.angularDamping ?? 0.1)
      .setCanSleep(opts.canSleep ?? true);
    if (opts.ccd) desc.setCcdEnabled(true);
    const body = this.world.createRigidBody(desc);

    let cd;
    switch (shape.type) {
      case 'box': cd = RAPIER.ColliderDesc.cuboid(shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2); break;
      case 'sphere': cd = RAPIER.ColliderDesc.ball(shape.r); break;
      case 'cylinder': cd = RAPIER.ColliderDesc.cylinder(shape.h / 2, shape.r); break;
      case 'capsule': cd = RAPIER.ColliderDesc.capsule(shape.h / 2, shape.r); break;
      case 'convex': cd = RAPIER.ColliderDesc.convexHull(shape.points); break;
      default: throw new Error(`unknown shape ${shape.type}`);
    }
    if (shape.offset) cd.setTranslation(shape.offset[0], shape.offset[1], shape.offset[2]);
    cd.setDensity(opts.density ?? 500)
      .setFriction(opts.friction ?? 0.6)
      .setRestitution(opts.restitution ?? 0.2);
    cd.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS);
    // e.g. chair casters: low friction must win against the grippy floor
    if (opts.lowFriction) cd.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
    const collider = this.world.createCollider(cd, body);
    collider.setContactForceEventThreshold(Math.max(0.5, collider.mass() * 60));
    if (opts.tag) this.tag(collider, { ...opts.tag, body });
    if (shape.extra) {
      for (const ex of shape.extra) {
        const c2 = ex.type === 'sphere'
          ? RAPIER.ColliderDesc.ball(ex.r)
          : ex.type === 'cylinder'
            ? RAPIER.ColliderDesc.cylinder(ex.h / 2, ex.r)
            : RAPIER.ColliderDesc.cuboid(ex.size[0] / 2, ex.size[1] / 2, ex.size[2] / 2);
        c2.setTranslation(...ex.offset).setDensity(ex.density ?? opts.density ?? 500)
          .setFriction(opts.friction ?? 0.6).setRestitution(opts.restitution ?? 0.2);
        const extraCol = this.world.createCollider(c2, body);
        if (opts.tag) this.tag(extraCol, opts.tag);
      }
    }
    const synced = this.sync(body, mesh);
    return { body, collider, mesh, synced, home: snapshot(body) };
  }
}

class SyncedBody {
  constructor(body, object3d) {
    this.body = body;
    this.object3d = object3d;
    this.prevP = new THREE.Vector3();
    this.prevQ = new THREE.Quaternion();
    this.currP = new THREE.Vector3();
    this.currQ = new THREE.Quaternion();
    this.savePrev();
  }

  savePrev() {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.prevP.set(t.x, t.y, t.z);
    this.prevQ.set(r.x, r.y, r.z, r.w);
  }

  apply(alpha) {
    if (this.body.isSleeping() && this.slept) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.currP.set(t.x, t.y, t.z);
    this.currQ.set(r.x, r.y, r.z, r.w);
    this.object3d.position.lerpVectors(this.prevP, this.currP, alpha);
    this.object3d.quaternion.slerpQuaternions(this.prevQ, this.currQ, alpha);
    this.slept = this.body.isSleeping();
  }
}

function snapshot(body) {
  const t = body.translation();
  const r = body.rotation();
  return { p: { x: t.x, y: t.y, z: t.z }, q: { x: r.x, y: r.y, z: r.z, w: r.w } };
}

export function resetBody(body, home) {
  body.setTranslation(home.p, true);
  body.setRotation(home.q, true);
  body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}

const _q = new THREE.Quaternion();
function toQuat(rot) {
  if (!rot) return { x: 0, y: 0, z: 0, w: 1 };
  if (rot.isQuaternion) return { x: rot.x, y: rot.y, z: rot.z, w: rot.w };
  if (rot.isEuler) _q.setFromEuler(rot);
  else _q.setFromEuler(new THREE.Euler(rot[0] ?? 0, rot[1] ?? 0, rot[2] ?? 0));
  return { x: _q.x, y: _q.y, z: _q.z, w: _q.w };
}

function mergeToIndexed(geometry) {
  const g = geometry.clone();
  const count = g.attributes.position.count;
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
