import * as THREE from 'three';
import { tireTexture } from '../world/textures.js';

/**
 * Procedural RC car models. Each body style has a hand-tuned side silhouette
 * (normalised u = rear→front, v = bottom→top) that is extruded across the
 * car's width, with wheel arches cut out, a tapered glass greenhouse and
 * style-specific details (wings, light bars, spare wheels, beds …).
 *
 * Local frame: +X forward, +Y up, +Z right. Origin = physics chassis centre.
 */

const STYLES = {
  wedge: {
    lower: [[0, 0.2], [0, 0.5], [0.03, 0.56], [0.3, 0.6], [0.7, 0.58], [0.88, 0.47], [0.98, 0.33], [1, 0.2], [0.985, 0.06]],
    cabin: [[0.3, 0.58], [0.46, 0.96], [0.58, 0.97], [0.75, 0.56]],
    belt: 0.56, taper: 0.62, tumble: 0.1,
  },
  fastback: {
    lower: [[0, 0.2], [0, 0.45], [0.04, 0.57], [0.15, 0.64], [0.62, 0.62], [0.8, 0.55], [0.95, 0.42], [1, 0.28], [0.99, 0.08]],
    cabin: [[0.13, 0.63], [0.36, 0.97], [0.55, 1.0], [0.65, 0.97], [0.79, 0.57]],
    belt: 0.57, taper: 0.72, tumble: 0.12,
  },
  bubble: {
    lower: [[0, 0.2], [0, 0.52], [0.05, 0.6], [0.3, 0.62], [0.68, 0.6], [0.88, 0.46], [0.99, 0.3], [1, 0.18], [0.98, 0.06]],
    cabin: [[0.26, 0.6], [0.45, 0.98], [0.6, 0.99], [0.78, 0.57]],
    belt: 0.57, taper: 0.66, tumble: 0.1,
  },
  boxy: {
    lower: [[0, 0.1], [0, 0.6], [0.7, 0.6], [0.74, 0.58], [1, 0.57], [1, 0.1]],
    cabin: [[0.02, 0.58], [0.02, 0.99], [0.66, 0.99], [0.72, 0.58]],
    belt: 0.58, taper: 0.95, tumble: 0.03,
  },
  pickup: {
    lower: [[0, 0.12], [0, 0.6], [0.72, 0.6], [0.76, 0.58], [1, 0.55], [1, 0.1]],
    cabin: [[0.38, 0.58], [0.41, 0.99], [0.62, 0.99], [0.73, 0.58]],
    belt: 0.58, taper: 0.93, tumble: 0.04,
  },
};

export function createPaintMaterial(color) {
  return new THREE.MeshPhysicalMaterial({
    color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06,
  });
}

const shared = {};
function sharedMats() {
  if (shared.glass) return shared;
  shared.glass = new THREE.MeshPhysicalMaterial({ color: '#0d1724', metalness: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 });
  shared.black = new THREE.MeshStandardMaterial({ color: '#16181d', roughness: 0.55 });
  shared.carbon = new THREE.MeshStandardMaterial({ color: '#23262d', roughness: 0.35, metalness: 0.3 });
  shared.chrome = new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.15, metalness: 1 });
  shared.rimDark = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.3, metalness: 0.8 });
  shared.head = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6d5', emissiveIntensity: 1.6, roughness: 0.2 });
  shared.plate = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 });
  shared.antennaTip = new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.4 });
  shared.caliperY = new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 });
  shared.caliperR = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.4 });
  shared.tireSlick = new THREE.MeshStandardMaterial({ map: tireTexture(false), roughness: 0.85 });
  shared.tireKnobby = new THREE.MeshStandardMaterial({ map: tireTexture(true), roughness: 0.95 });
  return shared;
}

/**
 * @param {object} spec  car catalog entry
 * @param {object} chassis  { halfY, wheelLocal:[{conn}], restWheelY }
 * @param {string} paint  hex colour
 */
export function buildProceduralCar(spec, chassis, paint) {
  const S = sharedMats();
  const style = STYLES[spec.body.style];
  const L = spec.body.length, W = spec.body.width, H = spec.body.height;
  const yb = -chassis.halfY; // body bottom
  const root = new THREE.Group();
  root.name = `car-${spec.id}`;
  const paintMat = createPaintMaterial(paint);
  const isTruck = spec.category === 'truck';

  const X = (u) => (u - 0.5) * L;
  const Y = (v) => yb + v * H;

  // ── Lower body (paint) with wheel arches ──
  const wr = spec.wheel.radius;
  const archR = wr * (spec.body.monster ? 1.05 : 1.14);
  const wheelX = chassis.wheelLocal.map((w) => w.conn.x);
  const frontX = Math.max(...wheelX), rearX = Math.min(...wheelX);
  const wheelCY = chassis.restWheelY;
  const shape = new THREE.Shape();
  const lower = style.lower;
  shape.moveTo(X(lower[0][0]), Y(lower[0][1]));
  for (let i = 1; i < lower.length; i++) shape.lineTo(X(lower[i][0]), Y(lower[i][1]));
  // bottom edge, front → rear with arches
  const addArch = (cx) => {
    const s = THREE.MathUtils.clamp((yb - wheelCY) / archR, -1, 1);
    const a0 = Math.asin(s);
    shape.lineTo(cx + Math.cos(a0) * archR, yb);
    for (let k = 0; k <= 14; k++) {
      const a = a0 + (k / 14) * (Math.PI - 2 * a0);
      shape.lineTo(cx + Math.cos(a) * archR, wheelCY + Math.sin(a) * archR);
    }
  };
  addArch(frontX);
  addArch(rearX);
  shape.lineTo(X(lower[0][0]), yb);
  shape.closePath();

  const bevel = Math.min(0.012, W * 0.06);
  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: W - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 3, curveSegments: 4,
  });
  bodyGeo.translate(0, 0, -(W - bevel * 2) / 2);
  tumblehome(bodyGeo, Y(style.belt * 0.55), Y(style.belt), style.tumble);
  const body = mesh(bodyGeo, paintMat);
  root.add(body);

  // ── Greenhouse (glass) + roof ──
  const cabinShape = new THREE.Shape();
  const cab = style.cabin;
  cabinShape.moveTo(X(cab[0][0]), Y(cab[0][1]) - 0.004);
  for (const [u, v] of cab) cabinShape.lineTo(X(u), Y(v));
  cabinShape.lineTo(X(cab[cab.length - 1][0]), Y(cab[cab.length - 1][1]) - 0.004);
  cabinShape.closePath();
  const cabW = W * style.taper;
  const cabBevel = Math.min(0.01, cabW * 0.08);
  const cabGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: cabW - cabBevel * 2, bevelEnabled: true, bevelThickness: cabBevel, bevelSize: cabBevel * 0.8, bevelSegments: 3, curveSegments: 4,
  });
  cabGeo.translate(0, 0, -(cabW - cabBevel * 2) / 2);
  tumblehome(cabGeo, Y(style.belt), Y(1), 0.12);
  root.add(mesh(cabGeo, S.glass));

  // Roof panel in body colour (top edge of the greenhouse)
  const roofPts = cab.slice(1, -1);
  if (roofPts.length >= 2) {
    const r0 = roofPts[0], r1 = roofPts[roofPts.length - 1];
    const roofLen = Math.abs(X(r1[0]) - X(r0[0])) + 0.01;
    const roof = mesh(new THREE.BoxGeometry(roofLen * 0.92, 0.006, cabW * 0.82), paintMat);
    roof.position.set((X(r0[0]) + X(r1[0])) / 2, Y((r0[1] + r1[1]) / 2) + 0.0035, 0);
    roof.rotation.z = Math.atan2(Y(r1[1]) - Y(r0[1]), X(r1[0]) - X(r0[0]));
    root.add(roof);
  }

  // ── Lights ──
  const lights = { tail: [], head: [] };
  const tailMat = new THREE.MeshStandardMaterial({ color: '#7f1d1d', emissive: '#ff1a1a', emissiveIntensity: 0.6, roughness: 0.3 });
  lights.tailMat = tailMat;
  const front = lower.reduce((a, p) => (p[0] > a[0] ? p : a));
  const headV = isTruck ? 0.42 : 0.36;
  const headX = X(1) - (isTruck ? 0.0 : 0.012);
  for (const side of [-1, 1]) {
    let head;
    if (spec.body.roundLights) {
      head = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16), S.head);
      head.rotation.z = Math.PI / 2;
      head.position.set(headX + 0.003, Y(headV), side * W * 0.33);
      const ring = mesh(new THREE.TorusGeometry(0.015, 0.003, 6, 16), S.chrome);
      ring.rotation.y = Math.PI / 2;
      ring.position.copy(head.position);
      root.add(ring);
    } else {
      head = mesh(new THREE.BoxGeometry(0.01, isTruck ? 0.016 : 0.01, isTruck ? 0.045 : 0.04), S.head);
      head.position.set(headX - (isTruck ? 0 : 0.01), Y(headV), side * W * 0.34);
      if (!isTruck) head.rotation.z = -0.5;
    }
    root.add(head);
    lights.head.push(head);
    const tail = mesh(new THREE.BoxGeometry(0.008, 0.012, isTruck ? 0.03 : 0.05), tailMat);
    tail.position.set(X(0) - 0.002, Y(isTruck ? 0.48 : 0.42), side * W * 0.34);
    root.add(tail);
    lights.tail.push(tail);
  }
  void front;

  // ── Style details ──
  const exhaust = [];
  if (!isTruck) {
    // Front splitter + rear diffuser
    const splitter = mesh(new THREE.BoxGeometry(0.03, 0.004, W * 0.9), S.carbon);
    splitter.position.set(X(0.98), Y(0.04), 0);
    root.add(splitter);
    const diff = mesh(new THREE.BoxGeometry(0.03, 0.02, W * 0.7), S.carbon);
    diff.position.set(X(0.02), Y(0.12), 0);
    root.add(diff);
    // Side intakes
    if (spec.body.scoop) {
      for (const side of [-1, 1]) {
        const intake = mesh(new THREE.BoxGeometry(0.06, 0.022, 0.004), S.black);
        intake.position.set(X(0.3), Y(0.42), side * (W / 2 - 0.004));
        intake.rotation.z = 0.15;
        root.add(intake);
      }
    }
    // Rear wing
    if (spec.body.wing) {
      const wing = mesh(new THREE.BoxGeometry(0.05, 0.004, W * 0.92), S.carbon);
      wing.position.set(X(0.04), Y(0.86), 0);
      wing.rotation.z = 0.08;
      root.add(wing);
      for (const side of [-1, 1]) {
        const post = mesh(new THREE.BoxGeometry(0.012, Y(0.86) - Y(0.6), 0.004), S.carbon);
        post.position.set(X(0.06), (Y(0.86) + Y(0.6)) / 2, side * W * 0.3);
        root.add(post);
        const plate = mesh(new THREE.BoxGeometry(0.06, 0.03, 0.003), S.carbon);
        plate.position.set(X(0.04), Y(0.86), side * W * 0.46);
        root.add(plate);
      }
    }
    // Twin / quad exhausts
    for (const side of [-1, 1]) {
      const pipe = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 12), S.chrome);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(X(0) - 0.006, Y(0.2), side * W * 0.12);
      root.add(pipe);
      exhaust.push(pipe.position.clone().add(new THREE.Vector3(-0.012, 0, 0)));
    }
    // Mirrors
    for (const side of [-1, 1]) {
      const mirror = mesh(new THREE.BoxGeometry(0.014, 0.01, 0.018), paintMat);
      mirror.position.set(X(cab[cab.length - 1][0]) - 0.01, Y(style.belt + 0.06), side * (W * 0.5 + 0.004));
      root.add(mirror);
    }
  } else {
    // Grille + bumpers
    const grille = mesh(new THREE.BoxGeometry(0.006, H * 0.22, W * 0.5), S.black);
    grille.position.set(X(1) + 0.002, Y(0.42), 0);
    root.add(grille);
    for (let i = 0; i < (spec.body.roundLights ? 7 : 4); i++) {
      const slat = mesh(new THREE.BoxGeometry(0.004, H * 0.2, 0.004), S.chrome);
      slat.position.set(X(1) + 0.005, Y(0.42), (i - (spec.body.roundLights ? 3 : 1.5)) * (W * 0.07));
      root.add(slat);
    }
    const bumperF = mesh(new THREE.BoxGeometry(0.03, H * 0.13, W * 1.02), S.black);
    bumperF.position.set(X(1) + 0.01, Y(0.17), 0);
    root.add(bumperF);
    const bumperR = mesh(new THREE.BoxGeometry(0.02, H * 0.12, W * 1.0), S.black);
    bumperR.position.set(X(0) - 0.008, Y(0.16), 0);
    root.add(bumperR);
    // Fender flares
    for (const cx of [frontX, rearX]) {
      for (const side of [-1, 1]) {
        const flare = mesh(new THREE.TorusGeometry(archR + 0.004, 0.006, 6, 18, Math.PI), S.black);
        flare.position.set(cx, wheelCY, side * (W / 2 + 0.002));
        root.add(flare);
      }
    }
    if (spec.body.bed) {
      const bedGeo = new THREE.BoxGeometry(L * 0.34, 0.006, W * 0.84);
      const bed = mesh(bedGeo, S.black);
      bed.position.set(X(0.2), Y(0.6) + 0.001, 0);
      root.add(bed);
      const bar = mesh(new THREE.BoxGeometry(0.01, 0.04, W * 0.88), S.black);
      bar.position.set(X(0.37), Y(0.6) + 0.02, 0);
      root.add(bar);
    }
    if (spec.body.spare) {
      const spare = buildWheel(spec.wheel.radius * 0.85, spec.wheel.width * 0.8, true, S, false).group;
      spare.rotation.y = Math.PI / 2;
      spare.position.set(X(0) - spec.wheel.width * 0.45, Y(0.6), 0);
      root.add(spare);
    }
    if (spec.body.roofRack) {
      const rack = mesh(new THREE.BoxGeometry(L * 0.55, 0.006, W * 0.8), S.black);
      rack.position.set(X(0.35), Y(1) + 0.016, 0);
      root.add(rack);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = mesh(new THREE.BoxGeometry(0.006, 0.016, 0.006), S.black);
        leg.position.set(X(0.35) + sx * L * 0.25, Y(1) + 0.008, sz * W * 0.38);
        root.add(leg);
      }
      const box = mesh(new THREE.BoxGeometry(0.06, 0.03, 0.08), S.black);
      box.position.set(X(0.3), Y(1) + 0.035, 0);
      root.add(box);
    }
    if (spec.body.style === 'pickup' && !spec.body.monster) {
      // Light bar on the roof (Raptor)
      const lb = mesh(new THREE.BoxGeometry(0.012, 0.01, W * 0.7), S.head);
      lb.position.set(X(0.6), Y(1) + 0.008, 0);
      root.add(lb);
    }
    if (spec.body.monster) {
      // Exposed chassis rails + shocks
      for (const side of [-1, 1]) {
        const rail = mesh(new THREE.BoxGeometry(L * 0.9, 0.012, 0.012), S.chrome);
        rail.position.set(0, yb - 0.005, side * W * 0.3);
        root.add(rail);
      }
    }
    exhaust.push(new THREE.Vector3(X(0) - 0.01, Y(0.12), W * 0.3));
  }

  // Number plate
  const plate = mesh(new THREE.BoxGeometry(0.003, 0.016, 0.05), S.plate);
  plate.position.set(X(0) - 0.003, Y(isTruck ? 0.3 : 0.28), 0);
  root.add(plate);

  // RC antenna
  const antH = 0.12;
  const antenna = mesh(new THREE.CylinderGeometry(0.0015, 0.0015, antH, 6), S.black);
  antenna.position.set(X(0.12), Y(style.belt) + antH / 2, -W * 0.3);
  antenna.rotation.z = 0.12;
  root.add(antenna);
  const tip = mesh(new THREE.SphereGeometry(0.004, 8, 6), S.antennaTip);
  tip.position.set(X(0.12) - 0.007, Y(style.belt) + antH, -W * 0.3);
  root.add(tip);

  // ── Wheels ──
  const knobby = isTruck;
  const wheels = chassis.wheelLocal.map((w, i) => {
    const wheel = buildWheel(spec.wheel.radius, spec.wheel.width, knobby, S, !isTruck, i);
    const steerPivot = new THREE.Group();
    steerPivot.position.set(w.conn.x, chassis.restWheelY, w.conn.z);
    steerPivot.add(wheel.group);
    // Mirror left wheels so rims face outward
    if (w.conn.z < 0) wheel.group.rotation.y = Math.PI;
    root.add(steerPivot);
    return { pivot: steerPivot, spin: wheel.spin, mirrored: w.conn.z < 0 };
  });

  lights.tailMats = [tailMat];
  return { root, wheels, paintMats: [paintMat], lights, exhaust };
}

function buildWheel(radius, width, knobby, S, sporty, index = 0) {
  const group = new THREE.Group();
  const spin = new THREE.Group();
  group.add(spin);
  // Tyre: lathe of a rounded rectangle, axis along Z
  const r = radius, hw = width / 2, rr = Math.min(width * 0.3, r * 0.25);
  const rim = r * (sporty ? 0.68 : 0.58);
  const pts = [];
  pts.push(new THREE.Vector2(rim, -hw));
  for (let i = 0; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - rr + Math.cos(a) * rr, -hw + rr + Math.sin(a) * rr));
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - rr + Math.cos(a) * rr, hw - rr + Math.sin(a) * rr));
  }
  pts.push(new THREE.Vector2(rim, hw));
  const tyreGeo = new THREE.LatheGeometry(pts, 28);
  tyreGeo.rotateX(Math.PI / 2);
  const tyre = mesh(tyreGeo, knobby ? S.tireKnobby : S.tireSlick);
  spin.add(tyre);
  if (knobby) {
    // Tread blocks for chunky off-road look
    const blockGeo = new THREE.BoxGeometry(r * 0.16, r * 0.08, width * 0.42);
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(blockGeo, S.black);
        b.position.set(Math.cos(a + (s > 0 ? 0.1 : 0)) * (r - r * 0.02), Math.sin(a + (s > 0 ? 0.1 : 0)) * (r - r * 0.02), s * width * 0.24);
        b.rotation.z = a;
        b.castShadow = true;
        spin.add(b);
      }
    }
  }
  // Rim face + spokes (outer side = +Z)
  const rimMat = sporty ? S.chrome : S.rimDark;
  const disc = mesh(new THREE.CylinderGeometry(rim, rim, width * 0.6, 24), S.rimDark);
  disc.rotation.x = Math.PI / 2;
  spin.add(disc);
  const spokes = sporty ? 5 : 6;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const spoke = mesh(new THREE.BoxGeometry(rim * 0.95, rim * 0.22, 0.004), rimMat);
    spoke.position.set(Math.cos(a) * rim * 0.48, Math.sin(a) * rim * 0.48, width * 0.31);
    spoke.rotation.z = a;
    spin.add(spoke);
  }
  const lip = mesh(new THREE.TorusGeometry(rim, rim * 0.06, 6, 24), rimMat);
  lip.position.z = width * 0.31;
  spin.add(lip);
  const hub = mesh(new THREE.CylinderGeometry(rim * 0.2, rim * 0.2, 0.006, 12), S.chrome);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = width * 0.32;
  spin.add(hub);
  // Brake caliper (does not spin)
  if (sporty) {
    const cal = mesh(new THREE.BoxGeometry(rim * 0.5, rim * 0.35, width * 0.25), index % 2 ? S.caliperR : S.caliperY);
    cal.position.set(rim * 0.45, rim * 0.35, width * 0.12);
    group.add(cal);
  }
  return { group, spin };
}

/** Pull vertices above y0 inward (tumblehome) so bodies look rounded. */
function tumblehome(geo, y0, y1, amount) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y <= y0) continue;
    const t = Math.min(1, (y - y0) / Math.max(1e-4, y1 - y0));
    pos.setZ(i, pos.getZ(i) * (1 - amount * t * t));
  }
  geo.computeVertexNormals();
}

function mesh(geo, mat) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
