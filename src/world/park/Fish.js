import * as THREE from 'three';

const { clamp, lerp } = THREE.MathUtils;
/**
 * Species, by model name (see tools/blender/convert_fish.py).
 * `tall`: height relative to length. `wave`: how strongly the body undulates.
 * `finAxis`: way the side fins flap; `fins(geometry)` returns their weights.
 * `tints`: slight tints over the photo texture, so neighbours don't look identical.
 */
const SPECIES = {
  fish: { tall: 0.83, wave: 1, finAxis: 'z', fins: discusFins, tints: ['#ffffff', '#ffe9c9', '#ffd2b0', '#fff6e6', '#e6f0ff', '#ffc9a0'] },
  koi: { tall: 0.464, wave: 1.1, finAxis: 'y', fins: koiFins, tints: ['#ffffff', '#fff0dc', '#f2f6ff', '#ffe2d0'] },
};

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YZX');
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * The fish of one pond: one or more species, each drawn with one instanced mesh.
 *
 * Behaviour: burst-and-glide swimming, loose shoaling with their own kind (keep
 * together / swim the same way), keeping apart from everybody, soft avoidance of banks and shallow ramps,
 * and a panic dash when the RC car gets close.
 * Animation: a wave travels down the body in the vertex shader and grows
 * towards the tail, the body curves into turns and the side fins scull.
 */
export class FishSchool {
  /**
   * @param {THREE.Object3D} parent
   * @param {{x0:number,x1:number,z0:number,z1:number, surfaceY:number, floorAt:(x:number)=>number}} pond
   * @param {Record<string, THREE.Mesh>} models  by species: length 1, nose along +x, y up
   * @param {{kind:string, count:number, minLen:number, maxLen:number}[]} groups
   * @param {{seed?:number, caustics?:THREE.Texture}} opts
   */
  constructor(parent, pond, models, groups, { seed = 1, caustics = null } = {}) {
    this.pond = pond;
    this.fish = [];
    let s = seed * 9301;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

    for (const g of groups) this.addGroup(parent, models[g.kind], g, caustics, rnd);
    this.write();
  }

  addGroup(parent, model, { kind, count, minLen, maxLen }, caustics, rnd) {
    const pond = this.pond;
    const { tall, wave, finAxis, fins, tints } = SPECIES[kind];
    const geo = model.geometry.clone();
    geo.setAttribute('aFin', fins(geo));
    const swim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSwim', swim);
    const mesh = new THREE.InstancedMesh(geo, fishMaterial(model.material, caustics, finAxis), count);
    mesh.customDepthMaterial = swimming(new THREE.MeshDepthMaterial(), finAxis);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    // The shoal never leaves the pond, so its bounds are the pond's
    mesh.boundingSphere = new THREE.Sphere(
      new THREE.Vector3((pond.x0 + pond.x1) / 2, pond.surfaceY - 0.3, (pond.z0 + pond.z1) / 2),
      Math.hypot(pond.x1 - pond.x0, pond.z1 - pond.z0) / 2 + 0.3,
    );
    parent.add(mesh);

    const tint = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const len = lerp(minLen, maxLen, rnd());
      const area = this.swimArea(len, tall);
      const f = {
        kind, tall, wave, mesh, swim, slot: i, len, area,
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
      mesh.setColorAt(i, tint.set(tints[i % tints.length]));
    }
  }

  /** Where a fish this long fits without touching banks, ramps or the surface. */
  swimArea(len, tall) {
    const P = this.pond;
    const need = len * tall + 0.05;
    const deep = (x) => P.surfaceY - P.floorAt(x) >= need;
    let x0 = P.x0, x1 = P.x1;
    while (x0 < x1 && !deep(x0)) x0 += 0.05;
    while (x1 > x0 && !deep(x1)) x1 -= 0.05;
    const side = len * 0.5 + 0.04;
    return { x0: x0 + side, x1: x1 - side, z0: P.z0 + side, z1: P.z1 - side };
  }

  /** Height for the fish's preferred depth; also stores the lowest it may go here. */
  swimY(f) {
    const half = (f.len * f.tall) / 2 + 0.02;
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
      if (o.kind === f.kind) {
        n++;
        cx += o.pos.x; cz += o.pos.z;
        hx += Math.cos(o.heading); hz -= Math.sin(o.heading);
      }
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
    for (const f of this.fish) {
      _e.set(-f.turn * 0.07, f.heading, f.pitch);
      _m.compose(f.pos, _q.setFromEuler(_e), _s.setScalar(f.len));
      f.mesh.setMatrixAt(f.slot, _m);
      f.swim.setXYZW(f.slot, f.phase, (0.045 + f.effort * 0.15) * f.wave, clamp(f.turn * -0.16, -0.5, 0.5), f.fin);
      f.mesh.instanceMatrix.needsUpdate = f.swim.needsUpdate = true;
    }
  }
}

/**
 * Flap weight of the discus' side fins: 0 on the body, ±1 (left / right) at the tips.
 * The fins are welded to the body but share the tail's patch of the texture.
 */
function discusFins(geo) {
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const isFin = (i) => pos.getX(i) > -0.25 && uv.getX(i) > 0.74 && uv.getX(i) < 0.94 && uv.getY(i) > 0.34 && uv.getY(i) < 0.61;
  let root = -Infinity, tip = Infinity;
  for (let i = 0; i < pos.count; i++) if (isFin(i)) { root = Math.max(root, pos.getX(i)); tip = Math.min(tip, pos.getX(i)); }
  const w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) if (isFin(i)) w[i] = (Math.sign(pos.getZ(i)) * (root - pos.getX(i))) / (root - tip);
  return new THREE.BufferAttribute(w, 1);
}

/** The koi's side fins stick out level behind the head, wider than the body: they beat up and down. */
function koiFins(geo) {
  const pos = geo.attributes.position, w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    if (x > -0.03 && x < 0.36) w[i] = clamp((Math.abs(pos.getZ(i)) - 0.115) / 0.07, 0, 1);
  }
  return new THREE.BufferAttribute(w, 1);
}

/** Adds the swimming motion to a material's vertex shader. */
function swimming(mat, finAxis, extra = null) {
  mat.customProgramCacheKey = () => `swim-${finAxis}-${!!extra}`;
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
        transformed.${finAxis} += aFin * (${finAxis === 'z' ? '0.035' : '0.0'} + 0.05 * sin(aSwim.w + abs(aFin) * -1.2));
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

function fishMaterial(source, caustics, finAxis) {
  const mat = source.clone();
  mat.roughness = 0.42;
  mat.metalness = 0;
  if (mat.map) mat.map.anisotropy = 4;
  return swimming(mat, finAxis, caustics && ((shader) => {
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
