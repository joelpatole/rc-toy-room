import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/**
 * Models built with tools/blender/build_models.py: `treasures` (hunt items)
 * and `scenery` (palms, ship, kitchen gear, …). Each file is loaded once and
 * every top-level node is one model standing on y = 0.
 */
const files = new Map();
const thumbs = new Map();
const _box = new THREE.Box3();
const _v = new THREE.Vector3();

export async function loadKit(name) {
  if (!files.has(name)) {
    files.set(name, new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).then((g) => new Kit(name, g.scene, g.animations))
      .catch((err) => { files.delete(name); throw err; }));
  }
  return files.get(name);
}

class Kit {
  constructor(name, scene, animations) {
    this.name = name;
    this.scene = scene;
    this.animations = animations;
  }

  /** Clone of one model, optionally scaled so its largest dimension is `size` metres. */
  get(id, size = null) {
    const src = this.scene.getObjectByName(id);
    if (!src) throw new Error(`No model "${id}" in ${this.name}.glb`);
    const m = src.clone(true);
    m.position.set(0, 0, 0);
    m.traverse((o) => {
      if (o.isMesh) { o.castShadow = !o.material.transparent; o.receiveShadow = true; }
    });
    const g = new THREE.Group();
    g.add(m);
    if (size) {
      _box.setFromObject(m).getSize(_v);
      m.scale.setScalar(size / Math.max(_v.x, _v.y, _v.z));
    }
    return g;
  }
}

/** Small transparent PNG (data URL) of each model for the HUD, rendered once. */
export function renderThumbnails(kit, ids, px = 128) {
  const todo = ids.filter((id) => !thumbs.has(id));
  if (todo.length) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(px, px);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    const room = new RoomEnvironment();
    scene.environment = pm.fromScene(room, 0.04).texture;
    const sun = new THREE.DirectionalLight('#fff', 2);
    sun.position.set(1, 2, 2);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 10);
    for (const id of todo) {
      const m = kit.get(id, 1);
      scene.add(m);
      _box.setFromObject(m).getCenter(_v);
      cam.position.set(_v.x + 0.7, _v.y + 0.6, _v.z + 2.2);
      cam.lookAt(_v);
      r.render(scene, cam);
      thumbs.set(id, r.domElement.toDataURL());
      scene.remove(m);
    }
    room.dispose();
    pm.dispose();
    r.dispose();
    r.forceContextLoss();
  }
  return Object.fromEntries(ids.map((id) => [id, thumbs.get(id)]));
}
