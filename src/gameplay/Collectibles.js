import * as THREE from 'three';

/** Spinning golden stars hidden around the room. */
export class Collectibles {
  constructor(scene, spots, particles) {
    this.scene = scene;
    this.particles = particles;
    this.group = new THREE.Group();
    scene.add(this.group);

    const shape = new THREE.Shape();
    const outer = 0.07, inner = 0.032;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 === 0 ? outer : inner;
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 });
    geo.center();
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb300', emissiveIntensity: 0.65, metalness: 0.6, roughness: 0.25 });
    const glowTex = makeGlowTexture();
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: '#ffd166', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });

    this.stars = spots.map((p, i) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.position.copy(p);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.setScalar(0.32);
      m.add(glow);
      this.group.add(m);
      return { mesh: m, base: p.clone(), collected: false, phase: i * 0.7 };
    });
  }

  get total() {
    return this.stars.length;
  }

  get collected() {
    return this.stars.filter((s) => s.collected).length;
  }

  reset() {
    for (const s of this.stars) {
      s.collected = false;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
    }
  }

  /** Returns number of newly collected stars this frame. */
  update(dt, elapsed, carPos, carRadius) {
    let got = 0;
    for (const s of this.stars) {
      if (s.collected) {
        if (s.mesh.visible) {
          s.mesh.scale.multiplyScalar(1 + dt * 8);
          s.mesh.position.y += dt * 1.5;
          if (s.mesh.scale.x > 2.5) s.mesh.visible = false;
        }
        continue;
      }
      s.mesh.rotation.y = elapsed * 2.2 + s.phase;
      s.mesh.position.y = s.base.y + Math.sin(elapsed * 3 + s.phase) * 0.02;
      if (s.mesh.position.distanceTo(carPos) < carRadius + 0.08) {
        s.collected = true;
        got++;
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * Math.PI * 2;
          this.particles.emit(s.mesh.position, { x: Math.cos(a) * 0.8, y: 0.6 + Math.random() * 0.8, z: Math.sin(a) * 0.8 }, {
            color: [1, 0.85, 0.25], alpha: 0.9, size: 0.03, life: 0.7, grow: -0.5, gravity: 3,
          });
        }
      }
    }
    return got;
  }

  /** Nearest uncollected star (for the minimap / hint). */
  remaining() {
    return this.stars.filter((s) => !s.collected);
  }
}

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,220,120,0.5)');
  g.addColorStop(1, 'rgba(255,200,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
