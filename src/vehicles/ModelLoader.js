import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CARS } from './carCatalog.js';

/**
 * GLB car bodies (see CREDITS.md). Every file is normalised the same way:
 * metres, +Y up, front = +Z, +X = the car's left, lowest point at y=0,
 * nodes `body`, `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` with hub-centred
 * wheel origins.
 *
 * The model is scaled to the catalog's RC length and the physics wheel
 * geometry (wheelbase, track, radius, ride height) is derived from it, so the
 * simulated wheels sit exactly where the visual wheels are.
 */

const WHEELS = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
const _box = new THREE.Box3();
const _v = new THREE.Vector3();

export async function loadCarModels(onProgress) {
  const loader = new GLTFLoader();
  const withModels = CARS.filter((c) => c.model?.url);
  const out = {};
  let done = 0;
  await Promise.all(withModels.map(async (spec) => {
    try {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${spec.model.url}`);
      out[spec.id] = prepare(spec, gltf.scene);
    } catch (err) {
      console.warn(`Model for ${spec.id} failed to load, using procedural body`, err);
    }
    onProgress?.(++done / withModels.length);
  }));
  return out;
}

/** Measure the GLB and derive an adjusted spec. GLB (x,y,z) → car (z, y, -x). */
function prepare(spec, scene) {
  scene.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(scene);
  const glbLen = all.max.z - all.min.z;
  const s = spec.body.length / glbLen;
  const body = scene.getObjectByName('body');
  const bodyBox = new THREE.Box3().setFromObject(body);

  const wheels = WHEELS.map((n) => {
    const w = scene.getObjectByName(n);
    _box.setFromObject(w);
    w.getWorldPosition(_v);
    return {
      x: _v.z * s, y: _v.y * s, z: -_v.x * s,
      radius: ((_box.max.y - _box.min.y) / 2) * s,
      width: (_box.max.x - _box.min.x) * s,
    };
  });
  const frontX = (wheels[0].x + wheels[1].x) / 2;
  const rearX = (wheels[2].x + wheels[3].x) / 2;
  const track = (Math.abs(wheels[0].z - wheels[1].z) + Math.abs(wheels[2].z - wheels[3].z)) / 2;
  // RC trucks get chunky oversized tyres (wheelScale) — the body rides higher
  const ws = spec.model.wheelScale ?? 1;
  const baseRadius = wheels.reduce((a, w) => a + w.radius, 0) / 4;
  const radius = baseRadius * ws;
  const hubY = wheels.reduce((a, w) => a + w.y, 0) / 4;

  const derived = structuredClone({ ...spec, model: { ...spec.model } });
  derived.wheel = {
    ...spec.wheel,
    radius,
    width: (wheels.reduce((a, w) => a + w.width, 0) / 4) * ws,
    base: frontX - rearX,
    track,
    frontBias: (frontX + rearX) / 2,
  };
  derived.body = {
    ...spec.body,
    width: (all.max.x - all.min.x) * s * 0.92,
    height: (bodyBox.max.y - bodyBox.min.y) * s,
  };
  derived.physics = { ...spec.physics, rideClearance: Math.max(0.006, bodyBox.min.y * s + (radius - baseRadius)) };
  return { spec: derived, scene, scale: s, hubY, wheels, wheelScale: ws };
}

/**
 * Build the visual for a GLB car in the vehicle's chassis frame.
 * Returns the same shape as buildProceduralCar().
 */
export function buildGlbCar(glb, chassis, paint) {
  const spec = glb.spec;
  const s = glb.scale;
  const root = new THREE.Group();
  root.name = `car-${spec.id}`;
  const src = glb.scene.clone(true);

  // Per-instance materials so paint / brake lights don't leak between cars
  const paintNames = spec.model.paint ?? [];
  const paintMats = [];
  const tailMats = [];
  const matCache = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const swap = (m) => {
      if (matCache.has(m)) return matCache.get(m);
      const c = m.clone();
      const n = (m.name || '').toLowerCase();
      if (paintNames.includes(m.name)) {
        if (paint) c.color.set(paint);
        if ('clearcoat' in c) { c.clearcoat = 1; c.clearcoatRoughness = 0.06; }
        c.metalness = Math.max(c.metalness ?? 0, 0.35);
        c.roughness = Math.min(c.roughness ?? 1, 0.35);
        paintMats.push(c);
      }
      if (/brake.?light|back.?light|tail|back_lights|redlight/.test(n)) {
        c.emissive = new THREE.Color('#ff1a1a');
        c.emissiveIntensity = 0.6;
        tailMats.push(c);
      } else if (/head.?light|front.?light/.test(n)) {
        c.emissive = new THREE.Color('#fff6d5');
        c.emissiveIntensity = 1.2;
      }
      matCache.set(m, c);
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });

  // hubY is already in RC scale; the body keeps its position relative to the hubs
  const yOffset = chassis.restWheelY - glb.hubY;

  // Body (everything except wheels), rotated so GLB +Z → car +X
  const wheelNodes = WHEELS.map((n) => src.getObjectByName(n));
  for (const w of wheelNodes) w.parent.remove(w);
  const bodyHolder = new THREE.Group();
  bodyHolder.rotation.y = Math.PI / 2;
  bodyHolder.scale.setScalar(s);
  bodyHolder.position.y = yOffset;
  bodyHolder.add(src);
  root.add(bodyHolder);

  // Wheels: pivot (steer, suspension) → spin → orient (GLB frame) → wheel mesh
  const wheels = chassis.wheelLocal.map((wl, i) => {
    const node = wheelNodes[i];
    node.position.set(0, 0, 0);
    const pivot = new THREE.Group();
    pivot.position.set(wl.conn.x, chassis.restWheelY, wl.conn.z);
    const spin = new THREE.Group();
    const orient = new THREE.Group();
    orient.rotation.y = Math.PI / 2;
    orient.scale.setScalar(s * glb.wheelScale);
    orient.add(node);
    spin.add(orient);
    pivot.add(spin);
    root.add(pivot);
    return { pivot, spin, mirrored: false };
  });

  const L = spec.body.length, W = spec.body.width;
  const exhaust = spec.category === 'speed'
    ? [-1, 1].map((side) => new THREE.Vector3(-L / 2 + 0.01, -chassis.halfY + 0.02, side * W * 0.15))
    : [new THREE.Vector3(-L / 2 + 0.01, -chassis.halfY + 0.01, W * 0.3)];

  return { root, wheels, paintMats, lights: { tailMats }, exhaust };
}
