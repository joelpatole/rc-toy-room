import * as THREE from 'three';

/**
 * Sweep a 2D cross-section along a path of frames.
 * frames: [{ p:Vector3, n:Vector3 (surface normal), b:Vector3 (lateral) }]
 * section: [[lateral, normal], ...] polyline
 * Returns an indexed BufferGeometry (world space) with UVs (u across, v along).
 */
export function sweepGeometry(frames, section) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const cols = section.length;
  let along = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (i > 0) along += f.p.distanceTo(frames[i - 1].p);
    for (let j = 0; j < cols; j++) {
      const [s, t] = section[j];
      positions.push(
        f.p.x + f.b.x * s + f.n.x * t,
        f.p.y + f.b.y * s + f.n.y * t,
        f.p.z + f.b.z * s + f.n.z * t,
      );
      uvs.push(j / (cols - 1), along * 2);
    }
  }
  for (let i = 0; i < frames.length - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Triangular prism ("wedge") points for convex hull colliders + geometry. */
export function wedgePoints(length, width, height) {
  // Rises along +X from 0 to `height`, centred on origin in X/Z, base at y=0.
  const l = length / 2, w = width / 2;
  return [
    [-l, 0, -w], [-l, 0, w], [l, 0, -w], [l, 0, w],
    [l, height, -w], [l, height, w],
  ];
}

export function wedgeGeometry(length, width, height) {
  const shape = new THREE.Shape();
  shape.moveTo(-length / 2, 0);
  shape.lineTo(length / 2, 0);
  shape.lineTo(length / 2, height);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2);
  return g;
}

/** Apply a transform (position + quaternion) to an array of [x,y,z] points → flat array. */
export function transformPoints(points, position, quaternion) {
  const v = new THREE.Vector3();
  const out = [];
  for (const p of points) {
    v.set(p[0], p[1], p[2]).applyQuaternion(quaternion).add(position);
    out.push(v.x, v.y, v.z);
  }
  return out;
}
