import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { wedgePoints, transformPoints } from './geometry.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Shared "mesh + matching static collider + minimap shape" helpers for the newer maps. */
export class Builder {
  constructor(scene, physics, name) {
    this.scene = scene;
    this.physics = physics;
    this.group = new THREE.Group();
    this.group.name = name;
    scene.add(this.group);
    this.mapShapes = [];
  }

  mesh(geo, mat, { cast = true, receive = true } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    this.group.add(m);
    return m;
  }

  /** opts: rotation (Euler), collide, tag, friction, restitution, map (minimap colour) */
  box(cx, cy, cz, sx, sy, sz, mat, opts = {}) {
    const m = this.mesh(new THREE.BoxGeometry(sx, sy, sz), mat, opts);
    m.position.set(cx, cy, cz);
    if (opts.rotation) m.rotation.copy(opts.rotation);
    if (opts.collide !== false) this.physics.staticBox(cx, cy, cz, sx, sy, sz, opts);
    if (opts.map) this.mapShapes.push({ type: 'rect', x: cx, z: cz, w: sx, d: sz, color: opts.map });
    return m;
  }

  cylinder(x, y, z, r, h, mat, { collide = true, seg = 20, r2 = r, map, tag } = {}) {
    const m = this.mesh(new THREE.CylinderGeometry(r2, r, h, seg), mat);
    m.position.set(x, y, z);
    if (collide) this.physics.staticCylinder(x, y, z, Math.max(r, r2), h, { tag });
    if (map) this.mapShapes.push({ type: 'circle', x, z, r, color: map });
    return m;
  }

  /** Flat plank whose top surface runs exactly from `from` to `to`. */
  plank(from, to, width, thickness, mat, tag = { name: 'ramp' }) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = dir.length();
    const x = dir.normalize();
    const z = new THREE.Vector3().crossVectors(x, UP).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    const c = from.clone().add(to).multiplyScalar(0.5).addScaledVector(y, -thickness / 2);
    const m = this.mesh(new THREE.BoxGeometry(length + 0.02, thickness, width), mat);
    m.position.copy(c);
    m.quaternion.copy(q);
    this.physics.staticBox(c.x, c.y, c.z, length + 0.02, thickness, width, { rotation: q, friction: 1, tag });
    this.mapShapes.push({ type: 'poly', color: '#facc15', pts: [[from, -1], [from, 1], [to, 1], [to, -1]].map(([p, s]) => [p.x + z.x * s * width / 2, p.z + z.z * s * width / 2]) });
    return { mesh: m, q, length, side: z, normal: y };
  }

  /** Kicker ramp rising along its local +X (yaw 0 = towards +X). */
  wedge(cx, cz, length, width, height, yaw, mat, baseY = 0) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const pts = transformPoints(wedgePoints(length, width, height), new THREE.Vector3(cx, baseY, cz), q);
    const vecs = [];
    for (let i = 0; i < pts.length; i += 3) vecs.push(new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]));
    const geo = new ConvexGeometry(vecs);
    const p = geo.attributes.position;
    const uv = [];
    for (let i = 0; i < p.count; i++) uv.push(p.getX(i) * 2 + p.getZ(i) * 2, p.getY(i) * 4 + p.getZ(i));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh(geo, mat);
    this.physics.staticConvex(pts, { friction: 1, tag: { name: 'ramp' } });
    this.mapShapes.push({ type: 'rect', x: cx, z: cz, w: Math.abs(Math.cos(yaw)) > 0.7 ? length : width, d: Math.abs(Math.cos(yaw)) > 0.7 ? width : length, color: '#facc15' });
  }

  /** Many copies of one small static mesh in a single draw call. items: [[x, y, z, scale = 1], …] */
  instances(geo, mat, items) {
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    const mx = new THREE.Matrix4();
    items.forEach(([x, y, z, s = 1], i) => m.setMatrixAt(i, mx.makeScale(s, s, s).setPosition(x, y, z)));
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  /** Place a kit model. */
  model(kit, id, x, y, z, { size = null, yaw = 0, scale = 1 } = {}) {
    const m = kit.get(id, size);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.scale.setScalar(scale);
    this.group.add(m);
    return m;
  }

  /** Flat visual patch lying on the ground (rugs, puddles) with an optional thin surface collider. */
  patch(shape, x, z, mat, surface = null, y = 0.004) {
    const m = this.mesh(shape, mat, { cast: false });
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    if (surface) {
      shape.computeBoundingBox();
      const b = shape.boundingBox;
      const r = Math.min(b.max.x - b.min.x, b.max.y - b.min.y) / 2;
      this.physics.staticCylinder(x, y - 0.05, z, r, 0.1, { friction: 0.95, tag: { name: 'ground', surface } });
    }
    return m;
  }
}

/** Irregular puddle outline of mean radius r. */
export function blobShape(r, seed = 1, wobble = 0.16) {
  const s = new THREE.Shape();
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = r * (1 + wobble * (Math.sin(a * 3 + seed) * 0.5 + Math.sin(a * 5 + seed * 2.3) * 0.35 + Math.sin(a * 2 + seed * 4) * 0.4));
    if (i) s.lineTo(Math.cos(a) * k, Math.sin(a) * k);
    else s.moveTo(Math.cos(a) * k, Math.sin(a) * k);
  }
  return new THREE.ShapeGeometry(s);
}
