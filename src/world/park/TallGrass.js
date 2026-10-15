import * as THREE from 'three';

/**
 * A meadow of tall instanced grass blades (taller than the RC cars). Blades
 * sway in the wind and are pushed aside around the car in the vertex shader.
 */
export class TallGrass {
  constructor(parent, rect, density = 300, seed = 3) {
    const area = (rect.x1 - rect.x0) * (rect.z1 - rect.z0);
    const count = Math.min(26000, Math.floor(area * density));
    const geo = bladeGeometry();
    this.uniforms = {
      uTime: { value: 0 },
      uCar: { value: new THREE.Vector3(999, 0, 999) },
      uRadius: { value: 0.45 },
    };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = 'uniform float uTime; uniform vec3 uCar; uniform float uRadius;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec4 root = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
         float hgt = length((instanceMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
         float h = clamp(position.y, 0.0, 1.0);
         float bend = h * h;
         float gust = sin(uTime * 1.6 + root.x * 0.7 + root.z * 0.5) * 0.6 + sin(uTime * 3.1 + root.x * 2.3) * 0.25;
         wp.x += gust * 0.06 * bend * hgt * 2.5;
         wp.z += cos(uTime * 1.3 + root.z * 0.9) * 0.025 * bend * hgt * 2.5;
         vec2 d = root.xz - uCar.xz;
         float dist = length(d);
         float push = (1.0 - smoothstep(0.0, uRadius, dist)) * step(abs(root.y - uCar.y), 0.6);
         vec2 dir = dist > 0.001 ? d / dist : vec2(1.0, 0.0);
         wp.xz += dir * push * bend * hgt * 0.9;
         wp.y -= push * bend * hgt * 0.55;
         vec4 mvPosition = viewMatrix * wp;
         gl_Position = projectionMatrix * mvPosition;`,
      );
    };
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    let s = seed * 7919;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      pos.set(rect.x0 + rnd() * (rect.x1 - rect.x0), 0, rect.z0 + rnd() * (rect.z1 - rect.z0));
      // feather the edges: shorter blades near the border
      const edge = Math.min(pos.x - rect.x0, rect.x1 - pos.x, pos.z - rect.z0, rect.z1 - pos.z);
      const k = Math.min(1, edge / 0.6);
      const h = (0.22 + rnd() * 0.28) * (0.35 + 0.65 * k);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
      scl.set(0.7 + rnd() * 0.8, h, 1);
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      col.setHSL(0.24 + rnd() * 0.06, 0.55 + rnd() * 0.2, 0.32 + rnd() * 0.16);
      mesh.setColorAt(i, col);
    }
    parent.add(mesh);
    this.mesh = mesh;
  }

  update(elapsed, carPos) {
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uCar.value.copy(carPos);
  }
}

/** Single tapered, slightly curved blade, height 1 (scaled per instance). */
function bladeGeometry() {
  const seg = 4;
  const pos = [];
  const colors = [];
  const idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const w = 0.012 * (1 - t * 0.9);
    const curve = t * t * 0.12;
    pos.push(-w, t, curve, w, t, curve);
    const c = 0.45 + 0.55 * t;
    colors.push(c, c, c, c, c, c);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
