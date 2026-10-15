// Headless tuning harness: node tools/sim-vehicle.mjs [carId]
import RAPIER from '@dimforge/rapier3d-compat';
import { CARS } from '../src/vehicles/carCatalog.js';
import { VehiclePhysics } from '../src/physics/VehiclePhysics.js';

await RAPIER.init();
const DT = 1 / 120;
const only = process.argv[2];

function makeWorld() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0).setFriction(0.9));
  return world;
}

function run(world, car, steps, input) {
  for (let i = 0; i < steps; i++) {
    car.update(typeof input === 'function' ? input(i) : input, DT);
    world.step();
  }
}

const fmt = (v) => `(${v.x.toFixed(2)}, ${v.y.toFixed(3)}, ${v.z.toFixed(2)})`;
const idle = { throttle: 0, steer: 0, brake: false, boost: false };

for (const spec of CARS) {
  if (only && spec.id !== only) continue;
  const out = [spec.id];

  // Settle
  let world = makeWorld();
  let car = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 0.3, z: 0 }, 0);
  run(world, car, 240, idle);
  const settled = car.body.translation().y;
  out.push(`rest y=${settled.toFixed(3)} clear=${(settled - car.halfExtents.y).toFixed(3)} contact=${car.wheelsInContact()}`);

  // Accelerate 3 s
  run(world, car, 120, { ...idle, throttle: 1 });
  out.push(`v@1s=${car.speed.toFixed(2)}`);
  run(world, car, 240, { ...idle, throttle: 1 });
  out.push(`v@3s=${car.speed.toFixed(2)} pos=${fmt(car.body.translation())}`);
  // Brake
  const p0 = car.body.translation();
  let t = 0;
  while (car.speed > 0.1 && t < 600) { run(world, car, 1, { ...idle, brake: true }); t++; }
  const p1 = car.body.translation();
  out.push(`brake ${(t * DT).toFixed(2)}s ${(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toFixed(2)}m`);

  // Steering: right input from rest, 2 s
  world = makeWorld();
  car = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 0.3, z: 0 }, 0);
  run(world, car, 120, idle);
  run(world, car, 120, { ...idle, throttle: 1 });
  run(world, car, 240, { ...idle, throttle: 1, steer: 1 });
  const up = car.up();
  out.push(`steerR pos=${fmt(car.body.translation())} upY=${up.y.toFixed(2)}`);

  // Full-speed hard turn: does it roll over?
  world = makeWorld();
  car = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 0.3, z: 0 }, 0);
  run(world, car, 120, idle);
  run(world, car, 480, { ...idle, throttle: 1, boost: true });
  const vMax = car.speed;
  let minUp = 1;
  run(world, car, 360, (i) => { minUp = Math.min(minUp, car.up().y); return { ...idle, throttle: 1, steer: 1, boost: true }; });
  out.push(`vmax(boost)=${vMax.toFixed(2)} hardturn minUpY=${minUp.toFixed(2)}`);

  // Reverse
  world = makeWorld();
  car = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 0.3, z: 0 }, 0);
  run(world, car, 120, idle);
  run(world, car, 240, { ...idle, throttle: -1 });
  out.push(`reverse v=${car.speed.toFixed(2)}`);

  console.log(out.join(' | '));
}
