import * as THREE from 'three';

const KOI = [
  { body: '#ff7a1a', fin: '#ffd2a8' },
  { body: '#f8f8f4', fin: '#ff8a3d' },
  { body: '#ffc93c', fin: '#fff1c1' },
  { body: '#e8452c', fin: '#f8f8f4' },
  { body: '#2b2b2b', fin: '#ff9c33' },
];

/**
 * A school of koi swimming inside a pond volume. Steering: wander + keep
 * inside the basin + stay off the floor/surface + flee when the RC car gets close.
 */
export class FishSchool {
  /**
   * @param {THREE.Object3D} parent
   * @param {{x0:number,x1:number,z0:number,z1:number, surfaceY:number, floorAt:(x:number)=>number}} pond
   */
  constructor(parent, pond, count = 9, seed = 1) {
    this.pond = pond;
    this.fish = [];
    let s = seed * 9301;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const bodyGeo = new THREE.SphereGeometry(1, 14, 10);
    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, 0);
    tailShape.lineTo(-1, 0.7);
    tailShape.quadraticCurveTo(-0.75, 0, -1, -0.7);
    tailShape.closePath();
    const tailGeo = new THREE.ShapeGeometry(tailShape);
    const finGeo = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(-0.6, 0.5), new THREE.Vector2(-0.8, 0)]));
    const eyeGeo = new THREE.SphereGeometry(1, 8, 6);
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#111' });

    for (let i = 0; i < count; i++) {
      const c = KOI[i % KOI.length];
      const len = 0.16 + rnd() * 0.14;
      const bodyMat = new THREE.MeshStandardMaterial({ color: c.body, roughness: 0.35, metalness: 0.1 });
      const finMat = new THREE.MeshStandardMaterial({ color: c.fin, roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.scale.set(len * 0.5, len * 0.17, len * 0.14);
      g.add(body);
      // patches on white/gold koi
      if (i % 3 === 1) {
        const spot = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.4 }));
        spot.scale.set(len * 0.18, len * 0.08, len * 0.145);
        spot.position.set(len * 0.1, len * 0.06, 0);
        g.add(spot);
      }
      const tailPivot = new THREE.Group();
      tailPivot.position.x = -len * 0.45;
      const tail = new THREE.Mesh(tailGeo, finMat);
      tail.scale.set(len * 0.35, len * 0.3, 1);
      tail.rotation.x = Math.PI / 2;
      tailPivot.add(tail);
      g.add(tailPivot);
      const dorsal = new THREE.Mesh(finGeo, finMat);
      dorsal.scale.set(len * 0.35, len * 0.2, 1);
      dorsal.position.set(len * 0.05, len * 0.15, 0);
      g.add(dorsal);
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(eyeGeo, eyeMat);
        eye.scale.setScalar(len * 0.025);
        eye.position.set(len * 0.38, len * 0.04, side * len * 0.07);
        g.add(eye);
        const pec = new THREE.Mesh(finGeo, finMat);
        pec.scale.set(len * 0.25, len * 0.15, 1);
        pec.position.set(len * 0.15, -len * 0.05, side * len * 0.1);
        pec.rotation.x = side * 1.2;
        g.add(pec);
      }
      const x = pond.x0 + 0.5 + rnd() * (pond.x1 - pond.x0 - 1);
      const z = pond.z0 + 0.3 + rnd() * (pond.z1 - pond.z0 - 0.6);
      const y = this.depthRange(x, 0.5);
      g.position.set(x, y, z);
      parent.add(g);
      this.fish.push({
        mesh: g, tail: tailPivot, len, heading: rnd() * Math.PI * 2, speed: 0.2, wander: rnd() * 100,
        targetY: 0.5, phase: rnd() * 10, cruise: 0.16 + rnd() * 0.12,
      });
    }
  }

  depthRange(x, t) {
    const lo = this.pond.floorAt(x) + 0.08;
    const hi = this.pond.surfaceY - 0.07;
    return lo + (hi - lo) * t;
  }

  update(dt, elapsed, carPos) {
    const P = this.pond;
    for (const f of this.fish) {
      const p = f.mesh.position;
      f.wander += dt * 0.7;
      let turn = Math.sin(f.wander * 1.3 + f.phase) * 0.9;
      let speed = f.cruise;
      // Keep inside the basin (look ahead)
      const ahead = 0.45;
      const ax = p.x + Math.cos(f.heading) * ahead;
      const az = p.z - Math.sin(f.heading) * ahead;
      const out = ax < P.x0 + 0.25 || ax > P.x1 - 0.25 || az < P.z0 + 0.2 || az > P.z1 - 0.2 || P.floorAt(ax) > P.surfaceY - 0.18;
      if (out) {
        const cx = (P.x0 + P.x1) / 2 - p.x, cz = (P.z0 + P.z1) / 2 - p.z;
        const want = Math.atan2(-cz, cx);
        turn += angleDiff(f.heading, want) * 4;
      }
      // Flee from the car
      const dx = p.x - carPos.x, dz = p.z - carPos.z, dy = p.y - carPos.y;
      const d = Math.hypot(dx, dz, dy * 2);
      if (d < 0.9) {
        const away = Math.atan2(-dz, dx);
        turn += angleDiff(f.heading, away) * 6;
        speed = 0.9;
        if (Math.random() < 0.01) f.targetY = Math.random();
      }
      f.heading += turn * dt;
      f.speed += (speed - f.speed) * Math.min(1, dt * 3);
      p.x += Math.cos(f.heading) * f.speed * dt;
      p.z -= Math.sin(f.heading) * f.speed * dt;
      p.x = THREE.MathUtils.clamp(p.x, P.x0 + 0.1, P.x1 - 0.1);
      p.z = THREE.MathUtils.clamp(p.z, P.z0 + 0.1, P.z1 - 0.1);
      if (Math.random() < dt * 0.15) f.targetY = Math.random();
      const ty = this.depthRange(p.x, f.targetY);
      p.y += (ty - p.y) * Math.min(1, dt * 1.2);
      f.mesh.rotation.y = f.heading;
      f.mesh.rotation.z = (ty - p.y) * 1.5;
      const wag = Math.sin(elapsed * (6 + f.speed * 20) + f.phase);
      f.tail.rotation.y = wag * 0.45;
      f.mesh.children[0].rotation.y = wag * 0.06;
    }
  }
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
