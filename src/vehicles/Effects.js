import * as THREE from 'three';

/** Tyre skid marks: a ring buffer of thin quads laid on whatever surface the wheel touches. */
export class SkidMarks {
  constructor(scene, maxSegments = 1600) {
    this.max = maxSegments;
    this.positions = new Float32Array(maxSegments * 4 * 3);
    this.alphas = new Float32Array(maxSegments * 4);
    const indices = new Uint32Array(maxSegments * 6);
    for (let i = 0; i < maxSegments; i++) {
      const v = i * 4;
      indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: `attribute float alpha; varying float vA;
        void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.05,0.05,0.05, vA * 0.55); }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.cursor = 0;
    this.last = [null, null, null, null];
  }

  /** Add a segment for wheel `i` at contact point `p` (Vector3), lateral `side` (unit Vector3). */
  add(i, p, side, width, strength) {
    const prev = this.last[i];
    const halfW = width / 2;
    const l = p.clone().addScaledVector(side, -halfW);
    const r = p.clone().addScaledVector(side, halfW);
    l.y += 0.002;
    r.y += 0.002;
    if (prev && prev.l.distanceToSquared(l) < 0.25) {
      const k = this.cursor;
      const o = k * 12;
      this.positions.set([prev.l.x, prev.l.y, prev.l.z, prev.r.x, prev.r.y, prev.r.z, l.x, l.y, l.z, r.x, r.y, r.z], o);
      this.alphas.set([prev.a, prev.a, strength, strength], k * 4);
      this.cursor = (k + 1) % this.max;
      this.dirty = true;
    }
    this.last[i] = { l, r, a: strength };
  }

  lift(i) {
    this.last[i] = null;
  }

  clear() {
    this.positions.fill(0);
    this.alphas.fill(0);
    this.dirty = true;
    this.last = [null, null, null, null];
  }

  update() {
    if (!this.dirty) return;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
    this.dirty = false;
  }
}

/** Simple GPU point-sprite particle system for tyre smoke, dust and sparkles. */
export class Particles {
  constructor(scene, max = 500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.base = new Float32Array(max * 4);
    this.gravity = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = dot(d,d);
          if (r > 0.25) discard; gl_FragColor = vec4(vC.rgb, vC.a * smoothstep(0.25, 0.0, r)); }`,
    });
    this.material = mat;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
    this.cursor = 0;
  }

  emit(p, v, { color = [0.85, 0.85, 0.85], alpha = 0.5, size = 0.06, life = 0.8, grow = 1.5, gravity = 0 } = {}) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.base.set([color[0], color[1], color[2], alpha], i * 4);
    this.size[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grow[i] = grow;
    this.gravity[i] = gravity;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.col[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      this.vel[i * 3 + 1] -= this.gravity[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= 0.97;
      this.vel[i * 3 + 2] *= 0.97;
      this.size[i] *= 1 + this.grow[i] * dt;
      this.col[i * 4] = this.base[i * 4];
      this.col[i * 4 + 1] = this.base[i * 4 + 1];
      this.col[i * 4 + 2] = this.base[i * 4 + 2];
      this.col[i * 4 + 3] = this.base[i * 4 + 3] * (1 - t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
  }

  setViewportHeight(h) {
    this.material.uniforms.scale.value = h * 0.9;
  }
}

/** Additive cone flames for the turbo boost. */
export function createBoostFlame() {
  const group = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(0.012, 0.07, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ff7a18', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const inner = new THREE.Mesh(
    new THREE.ConeGeometry(0.006, 0.045, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  for (const m of [outer, inner]) {
    m.rotation.z = Math.PI / 2;
    m.geometry.translate(0, m.geometry.parameters.height / 2, 0);
    group.add(m);
  }
  group.visible = false;
  return group;
}
