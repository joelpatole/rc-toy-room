# RC Toy Room — Real-Physics RC Racer

A WebGL (three.js) + Rapier physics game: drive 1:10-scale RC supercars and
off-road trucks around four maps to explore and four race circuits, picked from the garage.

**Explore** (stars, challenges and a treasure hunt on every map):

- **Toy Room** — a 14 × 11 m loft playroom full of real-life objects to climb, jump, knock over and smash.
- **Park** — a 36 × 28 m outdoor park with an empty swimming pool, a playground with slides, fish ponds you can drive into, sand, lawn and tall grass.
- **Kitchen** — worktops, a glowing hob, spilt milk and flour, a jump to the dining table, and a mouse hole you can drive into.
- **Treasure Island** — a beach with sea, a shipwreck, a spiral lighthouse, a pier, a sandcastle and crabs to chase.

**Race** (3 laps against 5 bots):

- **Toy Speedway** — fast asphalt bends on the lawn.
- **Neon Nights** — a night-time figure-eight with a flyover.
- **Canyon Rally** — loose dirt, crests and hairpins.
- **Orange Rush** — a 357 m toy track high above the sea: two loops, a corkscrew, a spiral
  around a volcano, booster gates and a jump over a shark.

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
| R | Reset / flip the car upright (in a race: back onto the racing line) |
| H | Treasure hunt: next hint, or a new hunt when all are found |
| Esc / P | Pause (settings, credits) |
| M | Mute |
| Mouse drag | Orbit the chase camera |

There is no jump: all air comes from ramps, kickers, the trampoline and the loop.
Touch controls appear automatically on phones and tablets. You can toggle them in the pause menu.

### Treasure hunt

Each hunt hides 6 objects, picked at random from the map's 10. The card shows a
picture, a riddle and a hot/cold meter. Touch the object with the car to collect it.

- A find is worth 1,000 points plus up to 500 for speed. Finishing the hunt adds 2,500.
- The first hint (H) is a plainer clue. The second circles the area on the minimap. Each costs 300 points.
- Stars and challenges carry on as normal alongside the hunt.

Hiding places live in `src/gameplay/hunts.js`.

### Racing

You start 4th of 6. Bots drive cars from your category, with power matched to your
car, so results come down to driving. They follow a computed racing line, brake for
corners, overtake and use turbo pads. Pick Rookie, Pro, Legend or Impossible in the garage.
On Impossible the rivals have cars as strong as yours and hardly lift for bends, but one
with you right on its tail sooner or later makes a mistake: that is your chance.
The settings are in `DIFFICULTIES` in `src/race/Race.js`. Lap records are saved in the browser.

Races use a calmer set-up than the explore maps (`raceSpec()` in the same file): lower
speed, steering that eases in, stability control, and a steering aid that stops on/off
keys from swinging the car from barrier to barrier. You still have to steer: touching a
barrier costs speed. Races also remember their own camera, starting with Chase Cam.

### Garage — 6 speed cars and 6 trucks

| Speed | Trucks |
| --- | --- |
| Koenigsegg One:1 | Mitsubishi L200 Triton |
| Audi R8 V10 | Ford F-150 Raptor-style pickup |
| Nissan GT-R Nismo | Hyundai Tucson GT |
| Ferrari F12 Berlinetta | Land Rover Range Rover |
| Ford Mustang GT | Toyota Hilux GR |
| Porsche 911 Turbo | Range Rover Sport |

Each car has its own mass, motor force, grip, steering, suspension and top
speed. The wheelbase, track, wheel radius and ride height are measured from
the 3D model, so the simulated wheels sit exactly where you see them. Trucks
get oversized RC tyres and soft long-travel suspension. Most cars are repaintable.

### Park & 16 challenges

- **Empty swimming pool:** skate-bowl style, with rounded wall-to-floor transitions, a shallow end, a deep end and an entry ramp. You can ride the walls and launch out above the deck.
- **Playground:** a sand pit with a tower and a ramp up to its platform, a straight slide and a wavy slide, swings, and a seesaw on a real physics hinge.
- **The cat:** it runs around the Park and likes to dash across right in front of the car.
  - Hit it and it goes tumbling with real physics, then gets up, sees stars for a moment and bolts. It is never hurt.
  - It climbs out by itself if you knock it into a pond or the pool. It is the 🐈 on the minimap.
- **Fish ponds:** two rectangular ponds with discus fish and koi that glide, shoal with their own kind and scatter from the car.
  - The long pond has drive-in and drive-out ramps, so you can drive along the bottom with the fish.
  - In the water you get buoyancy, drag, splashes, bubbles, a blue underwater fog view, and fish that swim away from the car.
- **Surfaces:** each has its own grip and rolling resistance.
  - Tiles are grippy.
  - Lawn is slightly slippery.
  - Sand is loose and draggy.
  - Tall grass is draggy, and its blades sway and bend around the car.
  - Pond mud is slippery.
- **Plaza:** a cone slalom, kickers, a funbox, a jump next to the pond, benches, lamps, trees and a fence.

Challenges: Treasure Hunter, Pool Party, Bowl Rider, Slide Down, Deep Diver, Swim With Fish, Sand Drifter, Lawn Mower, Cone Crusher, See-Saw, Crate Smash, plus stars, air, flips, speed and drifts.

### The room & 18 challenges

Areas: the bed (with a plank ramp up), the study desk (with a cardboard ramp up), a
bookshelf, the TV corner, a sofa and a coffee table you can drive under, a quarter-pipe,
an orange toy-track loop with a spinning-wheel booster and kicker, a trampoline,
a gap jump, and kicker ramps.

Dynamic objects: 10 bowling pins, a ~40-piece domino trail, a 36-block wooden
tower, an ABC block pyramid, a soda-can pyramid, cardboard boxes, a soccer ball and goal,
a basketball, a beach ball, tennis balls, pillows, a teddy bear, a figure on a stand, an office chair on casters,
and desk items (laptop, mug, pencils, books, puzzle cube, can).

Challenges: collect 20 stars, Treasure Hunter, Strike!, Domino Effect, Timber!, ABC Smash, Can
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
node tools/sim-race.mjs [track] [easy|pro|legend|impossible] [races] [carId]   # headless races, to tune the bots
node tools/plot-track.mjs <track> <out.svg>   # draws a track and checks its bends, slopes and clearances
CASUAL=1 node tools/sim-race.mjs     # same with a slow-reacting key-tapping driver, to check the handling

# rebuild the treasure and scenery models, or the R8 (needs Blender 4.x)
blender -b --factory-startup -P tools/blender/build_models.py -- public/models
# Ferrari F12, from the original .blend (-Y blocks scripts stored in the file)
blender -b --factory-startup -Y ferrari.blend -P tools/blender/convert_f12.py -- public/models/cars/speed_f12.glb
# Nissan GT-R Nismo, the same way
blender -b --factory-startup -Y Nissan_GTR_nismo_2022.blend -P tools/blender/convert_gtr.py -- public/models/cars/speed_gtr_nismo.glb
# Koenigsegg, the same way
blender -b --factory-startup -Y Koenigsegg_alterado.blend -P tools/blender/convert_koenigsegg.py -- public/models/cars/speed_koenigsegg.glb
# Porsche 911, which also needs its texture folder
blender -b --factory-startup -Y porsche_blend.blend -P tools/blender/convert_porsche.py -- textures public/models/cars/speed_911.glb
# Toyota Hilux (an STL: only a shape, so the script works out the materials)
blender -b --factory-startup -P tools/blender/convert_hilux.py -- hilux.stl public/models/cars/truck_hilux.glb
# Range Rover Sport, from the .obj
blender -b --factory-startup -P tools/blender/convert_rrsport.py -- "2016 Custom Range Rover Sport.obj" public/models/cars/truck_rrsport.glb
# Hyundai Tucson GT, from the .blend
blender -b --factory-startup -Y "HYUNDAI TUCSON GT.blend" -P tools/blender/convert_tucson.py -- public/models/cars/truck_tucson.glb
# Park cat: simplifies the statue, adds a skeleton and the running and tumbling animations
blender -b --factory-startup -P tools/blender/convert_cat.py -- "Cat Curious Pose.glb" public/models/cat.glb
# Toy Room figure: doll size, on a stand
blender -b --factory-startup -P tools/blender/convert_figure.py -- woman_63_5K.glb public/models/figure.glb
# pond fish: see the examples at the top of tools/blender/convert_fish.py
```

Requirements: Node 18+, and a browser with WebGL2 and WebAssembly support.

## Deploy

`npm run build` produces a fully static `dist/` folder (about 19 MB, mostly car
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
  models/treasures.glb     hunt objects (made in Blender by tools/blender/build_models.py)
  models/scenery.glb       palms, ship, lighthouse, kitchen gear… (same script)
src/
  main.js                  entry
  levels/
    RoomLevel.js           toy room rules (trampoline, booster, loop guide, goal…) + lighting
    ParkLevel.js           park rules (water physics, pool/slide/pond stats, seesaw) + lighting
    KitchenLevel.js        kitchen map and rules
    IslandLevel.js         island terrain, sea, landmarks, crabs
    RaceLevel.js           the four race levels: bots, prizes, records
  race/
    tracks.js, Track.js    circuit layouts → racing line, road and wall geometry
    stuntPath.js           loops, corkscrews and jumps as pieces of a circuit
    TrackWorld.js          visuals and theme of each circuit
    OrangeWorld.js         the orange toy track: road, stands, boosters, volcano, shark, islands
    Race.js                rules: countdown, laps, positions, recovery, difficulty
    RaceAI.js              bot driver
  core/
    Game.js                game loop, states, level loading, surface grip, scoring
    CameraRig.js           chase / bumper / pilot cameras, occlusion avoidance
    Input.js               keyboard + touch
    Audio.js               procedural WebAudio (motor whine, tyres, impacts, jingles)
  physics/
    PhysicsWorld.js        Rapier world, fixed 120 Hz step + interpolation, helpers, events
    surfaces.js            grip and drag of every ground type
    VehiclePhysics.js      ray-cast vehicle: engine, brakes, steering, aero, air control
  vehicles/
    carCatalog.js          the 11 cars, categories, tuning
    ModelLoader.js         GLB loading, measurement → physics wheel geometry, repainting
    CarModel.js            procedural fallback car bodies and wheels
    Vehicle.js             physics + visuals + effects glue
    Effects.js             skid marks, particles, boost flames
  world/
    Room.js                static room, furniture, ramps, loop track, colliders
    Props.js               dynamic physics objects
    Decor.js               Kenney GLB decor
    ModelKit.js            loads treasures.glb / scenery.glb, renders thumbnails
    Builder.js             mesh + collider + minimap helpers for new maps
    park/Park.js           park world: ground with holes, surfaces, pool bowl, ponds, playground, trees
    park/Cat.js            the cat: wandering, crossing the road, being knocked over, getting up
    park/Fish.js           discus and koi: swimming animation, shoaling, flee from the car
    park/TallGrass.js      instanced grass blades with wind + push-aside shader
    park/parkTextures.js   lawn, sand, tiles, pool tiles, pebbles, caustics, sky
    textures.js            procedural canvas textures
    geometry.js            sweep / wedge helpers
  gameplay/
    Stunts.js              airtime / flip / roll / spin / drift detection
    Missions.js            challenge tracking, room and shared challenges
    TreasureHunt.js        hunt rules, hints, scoring
    hunts.js               hidden objects and riddles per map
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
- Each wheel's suspension force is applied back onto dynamic bodies it stands on. Rapier's controller doesn't do this itself, and it's what lets the seesaw tip under the car.
- Water applies buoyancy of about 40 % of the car's weight, plus drag on its motion and spin. Grip and rolling resistance come from the `surface` tag on the collider each wheel is resting on (see `src/physics/surfaces.js`).

## Credits

See `CREDITS.md`. The credits are also in-game under Pause → Credits & licences.
Real car names only describe the look of the models. No endorsement by the
manufacturers is implied. If you deploy publicly, consider renaming the cars to
avoid trademark issues.
