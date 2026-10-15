import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Kenney Furniture Kit decor (CC0, see CREDITS.md). Each entry is scaled to a
 * target height, centred on its footprint and dropped at `pos` (floor level y).
 * When a model loads it replaces the matching procedural fallback in Room.
 */
const DECOR = [
  { file: 'pottedPlant', pos: [6.45, 0, -4.95], rotY: 0.4, height: 1.25, collider: true, replaces: 'plantNE' },
  { file: 'pottedPlant', pos: [-6.55, 0, 1.1], rotY: -0.8, height: 1.05, collider: true, replaces: 'plantW' },
  { file: 'lampRoundFloor', pos: [5.2, 0, 5.1], rotY: Math.PI, height: 1.75, collider: false, replaces: 'floorLamp' },
  { file: 'lampSquareTable', pos: [-4.95, 0.5, -5.25], rotY: 0, height: 0.5, collider: false, replaces: 'nightLamp' },
  { file: 'computerScreen', pos: [4.6, 0.78, -5.35], rotY: 0, height: 0.36, collider: true },
  { file: 'plantSmall1', pos: [6.62, 0.5, 2.45], rotY: 0, height: 0.32, collider: false },
  { file: 'plantSmall1', pos: [3.55, 1.465, -5.36], rotY: 1, height: 0.2, collider: false },
  { file: 'books', pos: [6.75, 2.0, -1.6], rotY: Math.PI / 2, height: 0.16, collider: false },
  { file: 'books', pos: [6.75, 2.0, -0.7], rotY: -Math.PI / 2, height: 0.14, collider: false },
];

export async function loadDecor(room, physics, onProgress) {
  const loader = new GLTFLoader();
  const files = [...new Set(DECOR.filter((d) => !d.skip).map((d) => d.file))];
  const cache = {};
  let done = 0;
  await Promise.all(files.map(async (f) => {
    try {
      cache[f] = (await loader.loadAsync(`${import.meta.env.BASE_URL}models/props/${f}.glb`)).scene;
    } catch (err) {
      console.warn(`Decor ${f} failed to load`, err);
    }
    onProgress?.(++done / files.length);
  }));

  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  for (const d of DECOR) {
    if (d.skip || !cache[d.file]) continue;
    const model = cache[d.file].clone(true);
    model.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    box.setFromObject(model);
    box.getSize(size);
    box.getCenter(center);
    const s = d.height / size.y;
    const inner = new THREE.Group();
    model.position.set(-center.x, -box.min.y, -center.z);
    inner.add(model);
    inner.scale.setScalar(s);
    const holder = new THREE.Group();
    holder.add(inner);
    holder.position.set(d.pos[0], d.pos[1], d.pos[2]);
    holder.rotation.y = d.rotY;
    room.group.add(holder);
    if (d.collider) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.rotY);
      physics.staticBox(d.pos[0], d.pos[1] + (size.y * s) / 2, d.pos[2], size.x * s * 0.8, size.y * s, size.z * s * 0.8, { rotation: q });
    }
    if (d.replaces && room.fallbacks[d.replaces]) {
      for (const m of room.fallbacks[d.replaces]) m.visible = false;
    }
  }
}
