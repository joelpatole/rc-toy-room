import RAPIER from '@dimforge/rapier3d-compat';
import { CARS } from '../src/vehicles/carCatalog.js';
import { VehiclePhysics } from '../src/physics/VehiclePhysics.js';
await RAPIER.init();
const DT = 1/120;
for (const spec of CARS) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0).setFriction(0.9));
  const car = new VehiclePhysics(RAPIER, world, spec, { x: 0, y: 0.3, z: 0 }, 0);
  const idle = { throttle: 0, steer: 0, brake: false, boost: false };
  for (let i=0;i<120;i++){car.update(idle,DT);world.step();}
  const res=[];
  for (const thr of [0.3, 0.6, 1]) {
    for (let i=0;i<240;i++){car.update({...idle,throttle:thr},DT);world.step();}
    let yaw=0; for (let i=0;i<120;i++){car.update({...idle,throttle:thr,steer:1},DT);world.step(); yaw+=car.body.angvel().y*DT;}
    const v=car.speed; const r = Math.abs(v/(yaw/1)); 
    res.push(`v=${v.toFixed(1)} yawrate=${yaw.toFixed(2)} R=${r.toFixed(2)}m steer=${car.steer.toFixed(2)} upY=${car.up().y.toFixed(2)}`);
  }
  console.log(spec.id, res.join(' | '));
}
