# RC Toy Room — Real-Physics RC Racer

A WebGL (three.js) + Rapier physics game: drive 1:10-scale RC supercars and
off-road trucks around a 14 × 11 m loft playroom full of real-life objects to
climb, jump, knock over and smash.

The original single-file prototype is kept in `legacy/original.html`.

## Play

| Key | Action |
| --- | --- |
| ↑ / W | Throttle (in the air: nose down / front flip) |
| ↓ / S | Reverse (in the air: nose up / backflip) |
| ← → / A D | Steer (in the air: barrel roll) |
| **Space** | **Brake** (brake in a turn to drift) |
| Shift | Turbo boost (battery recharges) |
| C | Cycle camera: Chase / Far chase / Bumper / RC pilot view |
| R | Reset / flip the car upright |
| Esc / P | Pause (settings, credits) |
| M | Mute |
| Mouse drag | Orbit the chase camera |

There is no jump: all air comes from ramps, kickers, the trampoline and the loop.
Touch controls appear automatically on phones and tablets. You can toggle them in the pause menu.

### Garage — 2 categories × 4 cars

| Speed | Trucks |
| --- | --- |
| Lamborghini Huracán | Mitsubishi L200 Triton |
| Nissan Skyline GT-R | Ford F-150 Raptor-style pickup |
| Ferrari F40 | Monster Jeep |
| Ford Mustang GT | Land Rover Range Rover |

Each car has its own mass, motor force, grip, steering, suspension and top
speed. The wheelbase, track, wheel radius and ride height are measured from
the 3D model, so the simulated wheels sit exactly where you see them. Trucks
get oversized RC tyres and soft long-travel suspension. Most cars are repaintable.

### The room & 17 challenges

Areas: the bed (with a plank ramp up), the study desk (with a cardboard ramp up), a
bookshelf, the TV corner, a sofa and a coffee table you can drive under, a quarter-pipe,
an orange toy-track loop with a spinning-wheel booster and kicker, a trampoline,
a gap jump, and kicker ramps.

Dynamic objects: 10 bowling pins, a ~40-piece domino trail, a 36-block wooden
tower, an ABC block pyramid, a soda-can pyramid, cardboard boxes, a soccer ball and goal,
a basketball, a beach ball, tennis balls, pillows, a teddy bear, an office chair on casters,
and desk items (laptop, mug, pencils, books, puzzle cube, can).

Challenges: collect 20 stars, Strike!, Domino Effect, Timber!, ABC Smash, Can
Knockdown, Box Crusher, Desk Sweep, Goal!, Loop the Loop, Bed Climber,
Trampoline Pro, Frequent Flyer, Flip Master, Speed Demon, Drift King, Office
Bumper Cars. Stunts (flips, rolls, spins, big air, drifts, wheelies,
two-wheelers) score points with combo multipliers.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build → dist/
npm run preview    # serve dist/ locally
node tools/sim-vehicle.mjs [carId]   # headless vehicle-physics tuning harness
```

Requirements: Node 18+, and a browser with WebGL2 and WebAssembly support.

## Deploy

`npm run build` produces a fully static `dist/` folder (about 18 MB, mostly car
models, plus about 0.8 MB gzipped Rapier WASM). `base: './'` is set, so it works
from any path:

- **Netlify / Vercel / Cloudflare Pages:** build command `npm run build`, output directory `dist`.
- **GitHub Pages:** publish `dist/`, either via an Actions workflow or a `gh-pages` branch.
- **Any web server or S3 bucket:** upload the contents of `dist/`.

## Project structure

```
index.html                 UI markup (loading, garage, HUD, pause)
vite.config.js             build config (relative base, three/rapier chunks)
public/
  models/cars/*.glb        normalised car models (see CREDITS.md)
  models/props/*.glb       Kenney decor
src/
  main.js                  entry
  core/
    Game.js                game loop, states, world rules (booster, trampoline, loop guide, stats)
    CameraRig.js           chase / bumper / pilot cameras, occlusion avoidance
    Input.js               keyboard + touch
    Audio.js               procedural WebAudio (motor whine, tyres, impacts, jingles)
  physics/
    PhysicsWorld.js        Rapier world, fixed 120 Hz step + interpolation, helpers, events
    VehiclePhysics.js      ray-cast vehicle: engine, brakes, steering, aero, air control
  vehicles/
    carCatalog.js          the 8 cars, categories, tuning
    ModelLoader.js         GLB loading, measurement → physics wheel geometry, repainting
    CarModel.js            procedural fallback car bodies and wheels
    Vehicle.js             physics + visuals + effects glue
    Effects.js             skid marks, particles, boost flames
  world/
    Room.js                static room, furniture, ramps, loop track, colliders
    Props.js               dynamic physics objects
    Decor.js               Kenney GLB decor
    textures.js            procedural canvas textures
    geometry.js            sweep / wedge helpers
  gameplay/
    Stunts.js              airtime / flip / roll / spin / drift detection
    Missions.js            the 17 room challenges
    Collectibles.js        stars
  ui/
    UI.js, styles.css, credits.js
tools/                     headless physics tuning scripts
assets/unused-models/      downloaded models not shipped in the build
legacy/original.html       the original prototype
```

## Physics notes

- Rapier 3D runs at a fixed 120 Hz step with render interpolation, in SI units (metres, kg, N) and real gravity.
- Cars use Rapier's `DynamicRayCastVehicleController` with per-car spring, damper, travel and tyre friction. On top of that:
  - Steering is speed-sensitive, with the angle capped by tyre grip.
  - Aerodynamic drag and downforce act on the car.
  - Arrow keys apply air-control torque.
- The chassis is a rounded box with a lowered centre of mass.
- The toy-track loop uses a guide. Inside the loop the car follows the track centre-line, and its speed is integrated from gravity, motor force and drag. It falls off when v²κ + g·n<sub>y</sub> < 0, so it needs enough speed.
- The trampoline mat returns about 112 % of the impact speed, so repeated bounces build height up to a cap.

## Credits

See `CREDITS.md`. The credits are also in-game under Pause → Credits & licences.
Real car names only describe the look of the models. No endorsement by the
manufacturers is implied. If you deploy publicly, consider renaming the cars to
avoid trademark issues.
