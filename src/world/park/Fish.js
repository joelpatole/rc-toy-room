import * as THREE from 'three';

const { clamp, lerp } = THREE.MathUtils;
/** Height of the model relative to its length (see tools/blender/convert_fish.py). */
const TALL = 0.83;
/** Slight tints over the photo texture, so no two neighbours look identical. */
const TINTS = ['#ffffff', '#ffe9c9', '#ffd2b0', '#fff6e6', '#e6f0ff', '#ffc9a0'];

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YZX');
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * A shoal of discus fish in a pond, drawn with one instanced mesh.
 *
 * Behaviour: burst-and-glide swimming, loose shoaling (keep apart / keep
 * together / swim the same way), soft avoidance of banks and shallow ramps,
 * and a panic dash when the RC car gets close.
 * Animation: a wave travels down the body in the vertex shader and grows
 * towards the tail, the body curves into turns and the side fins scull.
 */
export class FishSchool {
  /**
   * @param {THREE.Object3D} parent
   * @param {{x0:number,x1:number,z0:number,z1:number, surfaceY:number, floorAt:(x:number)=>number}} pond
   * @param {THREE.Mesh} model  fish of length 1, nose along +x, y up
   * @param {{count?:number, seed?:number, minLen?:number, maxLen?:number, caustics?:THREE.Texture}} opts
   */
  constructor(parent, pond, model, { count = 9, seed = 1, minLen = 0.2, maxLen = 0.32, caustics = null } = {}) {
    this.pond = pond;
    this.fish = [];
    let s = seed * 9301;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

    const geo = model.geometry.clone();
    geo.setAttribute('aFin', finWeights(geo));
    this.swim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', this.swim);
    const mesh = new THREE.InstancedMesh(geo, fishMaterial(model.material, caustics), count);
    mesh.customDepthMaterial = swimming(new THREE.MeshDepthMaterial());
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    // The shoal never leaves the pond, so its bounds are the pond's
    mesh.boundingSphere = new THREE.Sphere(
      new THREE.Vector3((pond.x0 + pond.x1) / 2, pond.surfaceY - 0.3, (pond.z0 + pond.z1) / 2),
      Math.hypot(pond.x1 - pond.x0, pond.z1 - pond.z0) / 2 + 0.3,
    );
    parent.add(mesh);
    this.mesh = mesh;

    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const len = lerp(minLen, maxLen, rnd());
      const area = this.swimArea(len);
      const f = {
        len, area,
        pos: new THREE.Vector3(lerp(area.x0, area.x1, rnd()), 0, lerp(area.z0, area.z1, rnd())),
        heading: rnd() * Math.PI * 2,
        turn: 0, pitch: 0, speed: 0.12, effort: 0.3, fear: 0,
        cruise: 0.13 + rnd() * 0.1,
        depth: rnd(), depthTimer: rnd() * 6,
        burst: rnd() * 2, bursting: rnd() < 0.5,
        phase: rnd() * 6, fin: rnd() * 6, wander: rnd() * 100,
      };
      f.pos.y = this.swimY(f);
      this.fish.push(f);
      mesh.setColorAt(i, tint.set(TINTS[i % TINTS.length]));
    }
    this.write();
  }

  /** Where a fish this long fits without touching banks, ramps or the surface. */
  swimArea(len) {
    const P = this.pond;
    const need = len * TALL + 0.05;
    const deep = (x) => P.surfaceY - P.floorAt(x) >= need;
    let x0 = P.x0, x1 = P.x1;
    while (x0 < x1 && !deep(x0)) x0 += 0.05;
    while (x1 > x0 && !deep(x1)) x1 -= 0.05;
    const side = len * 0.5 + 0.04;
    return { x0: x0 + side, x1: x1 - side, z0: P.z0 + side, z1: P.z1 - side };
  }

  /** Height for the fish's preferred depth; also stores the lowest it may go here. */
  swimY(f) {
    const half = (f.len * TALL) / 2 + 0.02;
    const lo = Math.max(this.pond.floorAt(f.pos.x - f.len / 2), this.pond.floorAt(f.pos.x + f.len / 2), this.pond.floorAt(f.pos.x)) + half;
    f.minY = lo;
    return lerp(lo, Math.max(lo, this.pond.surfaceY - half), f.depth);
  }

  update(dt, elapsed, carPos) {
    dt = Math.min(dt, 0.05);
    for (const f of this.fish) this.steer(f, dt, carPos);
    this.write();
  }

  steer(f, dt, carPos) {
    const p = f.pos, A = f.area;
    f.wander += dt;
    // Direction the fish would like to go, as a sum of urges
    const w = f.heading + Math.sin(f.wander * 0.37) * 0.7 + Math.sin(f.wander * 0.83 + f.cruise * 40) * 0.5;
    let ux = Math.cos(w), uz = -Math.sin(w);

    let n = 0, cx = 0, cz = 0, hx = 0, hz = 0;
    for (const o of this.fish) {
      if (o === f) continue;
      const dx = p.x - o.pos.x, dz = p.z - o.pos.z;
      const d = Math.hypot(dx, dz) || 1e-4;
      if (d > 1.6) continue;
      n++;
      cx += o.pos.x; cz += o.pos.z;
      hx += Math.cos(o.heading); hz -= Math.sin(o.heading);
      const room = (f.len + o.len) * 0.75;
      if (d < room && Math.abs(p.y - o.pos.y) < room * 0.6) {
        const k = (1 - d / room) * 2.6;
        ux += (dx / d) * k; uz += (dz / d) * k;
      }
    }
    if (n) {
      ux += (hx / n) * 0.35 + clamp(cx / n - p.x, -1, 1) * 0.3;
      uz += (hz / n) * 0.35 + clamp(cz / n - p.z, -1, 1) * 0.3;
    }

    // Banks and ramps push back harder the closer they are
    const near = 0.45;
    const push = (d) => (d < near ? (1 - Math.max(d, 0) / near) ** 2 * 4 : 0);
    ux += push(p.x - A.x0) - push(A.x1 - p.x);
    uz += push(p.z - A.z0) - push(A.z1 - p.z);

    // The car: dash away, then calm down over a couple of seconds
    const dx = p.x - carPos.x, dz = p.z - carPos.z;
    const d = Math.hypot(dx, dz) || 1e-4;
    const scared = Math.abs(carPos.y - p.y) < 0.8 ? clamp((1.1 - d) / 0.6, 0, 1) : 0;
    if (scared > f.fear) f.fear = scared;
    else f.fear = Math.max(0, f.fear - dt * 0.6);
    if (scared) { ux += (dx / d) * 5 * scared; uz += (dz / d) * 5 * scared; }
    if (d < 0.3) { p.x += (dx / d) * (0.3 - d); p.z += (dz / d) * (0.3 - d); }

    // Turn smoothly; fish cannot snap round unless they are panicking
    const maxTurn = 1.5 + f.fear * 6;
    const wantTurn = clamp(angleDiff(f.heading, Math.atan2(-uz, ux)) * 2.2, -maxTurn, maxTurn);
    f.turn += (wantTurn - f.turn) * (1 - Math.exp(-dt * (3 + f.fear * 7)));
    f.heading = (f.heading + f.turn * dt) % (Math.PI * 2);

    // A few tail beats, then a glide
    f.burst -= dt;
    if (f.burst <= 0) {
      f.bursting = !f.bursting;
      f.burst = f.bursting ? 0.7 + Math.random() * 1.3 : 0.8 + Math.random() * 2;
    }
    const effort = Math.max(f.bursting ? 0.55 : 0.12, f.fear, Math.min(0.6, Math.abs(f.turn) * 0.3));
    f.effort += (effort - f.effort) * (1 - Math.exp(-dt * (effort > f.effort ? 6 : 2)));
    const speed = f.cruise * (f.bursting ? 1.35 : 0.55) + f.fear * 1.15;
    f.speed += (speed - f.speed) * (1 - Math.exp(-dt * (speed > f.speed ? 4 : 1.1)));
    p.x = clamp(p.x + Math.cos(f.heading) * f.speed * dt, A.x0, A.x1);
    p.z = clamp(p.z - Math.sin(f.heading) * f.speed * dt, A.z0, A.z1);

    // Drift up and down, tipping the nose a little
    f.depthTimer -= dt;
    if (f.depthTimer <= 0) { f.depth = Math.random(); f.depthTimer = 4 + Math.random() * 7; }
    let dy = (this.swimY(f) - p.y) * (1 - Math.exp(-dt * 0.8));
    dy = Math.max(dy, f.minY - p.y); // over a ramp the floor comes up faster than that
    p.y += dy;
    const pitch = clamp(Math.atan2(dy / Math.max(dt, 1e-3), f.speed + 0.1), -0.3, 0.3);
    f.pitch += (pitch - f.pitch) * (1 - Math.exp(-dt * 3));

    // Phases are accumulated so that changing the tempo never makes them jump
    f.phase = (f.phase + dt * (3.2 + f.effort * 15) * (0.26 / f.len) ** 0.5) % (Math.PI * 2);
    f.fin = (f.fin + dt * (5 + f.fear * 9)) % (Math.PI * 2);
  }

  write() {
    this.fish.forEach((f, i) => {
      _e.set(-f.turn * 0.07, f.heading, f.pitch);
      _m.compose(f.pos, _q.setFromEuler(_e), _s.setScalar(f.len));
      this.mesh.setMatrixAt(i, _m);
      this.swim.setXYZW(i, f.phase, 0.045 + f.effort * 0.15, clamp(f.turn * -0.16, -0.5, 0.5), f.fin);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.swim.needsUpdate = true;
  }
}

/**
 * Signed flap weight of the side fins (0 on the body, ±1 at the fin tips).
 * The fins are welded to the body but share the tail's patch of the texture.
 */
function finWeights(geo) {
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const isFin = (i) => pos.getX(i) > -0.25 && uv.getX(i) > 0.74 && uv.getX(i) < 0.94 && uv.getY(i) > 0.34 && uv.getY(i) < 0.61;
  let root = -Infinity, tip = Infinity;
  for (let i = 0; i < pos.count; i++) if (isFin(i)) { root = Math.max(root, pos.getX(i)); tip = Math.min(tip, pos.getX(i)); }
  const w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) if (isFin(i)) w[i] = (Math.sign(pos.getZ(i)) * (root - pos.getX(i))) / (root - tip);
  return new THREE.BufferAttribute(w, 1);
}

/** Adds the swimming motion to a material's vertex shader. */
function swimming(mat, extra = null) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      attribute vec4 aSwim; // phase, amplitude, bend, fin phase
      attribute float aFin;
      float swimAt(float x) {
        float t = clamp(0.5 - x, 0.0, 1.0);
        return aSwim.y * (0.10 + 0.9 * t * t) * sin(aSwim.x - t * 4.2) + aSwim.z * x * x;
      }
      ${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float swimA = atan((swimAt(position.x + 0.01) - swimAt(position.x - 0.01)) * 50.0);
        float swimS = sin(swimA), swimC = cos(swimA);
        objectNormal.xz = vec2(objectNormal.x * swimC - objectNormal.z * swimS, objectNormal.x * swimS + objectNormal.z * swimC);`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        transformed.z += aFin * (0.035 + 0.05 * sin(aSwim.w + abs(aFin) * -1.2));
        {
          // bend about the spine, so thickness is kept
          float a = atan((swimAt(position.x + 0.01) - swimAt(position.x - 0.01)) * 50.0);
          float side = transformed.z;
          transformed.x -= sin(a) * side;
          transformed.z = swimAt(position.x) + cos(a) * side;
        }`);
    extra?.(shader);
  };
  return mat;
}

function fishMaterial(source, caustics) {
  const mat = source.clone();
  mat.roughness = 0.42;
  mat.metalness = 0;
  if (mat.map) mat.map.anisotropy = 4;
  return swimming(mat, caustics && ((shader) => {
    // Sunlight rippling over the backs, in step with the pattern on the pond floor
    shader.uniforms.uCaustics = { value: caustics };
    shader.uniforms.uCausticsOffset = { value: caustics.offset };
    shader.vertexShader = shader.vertexShader
      .replace('attribute float aFin;', 'attribute float aFin;\nvarying vec2 vCaustic;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vCaustic = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz / 1.5;`);
    shader.fragmentShader = `uniform sampler2D uCaustics;\nuniform vec2 uCausticsOffset;\nvarying vec2 vCaustic;\n${shader.fragmentShader}`
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float lit = max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)) * 0.7 + 0.3, 0.0);
        totalEmissiveRadiance += diffuseColor.rgb * texture2D(uCaustics, vCaustic + uCausticsOffset).rgb * lit * 0.6;`);
  }));
}

function angleDiff(a, b) {
  return THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
}
