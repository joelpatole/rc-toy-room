/**
 * RC car catalog.
 *
 * All units are SI (metres, kilograms, newtons, m/s). Cars are roughly 1:10
 * scale hobby RC models. Every car's local frame is: +X forward, +Y up,
 * +Z to the car's right.
 *
 * `body` drives the procedural model (used when no GLB is available) and
 * `model` optionally points at a GLB in /public/models/cars.
 */

export const CATEGORIES = [
  { id: 'speed', label: 'Speed', icon: '⚡', blurb: 'Low, light and blisteringly quick on smooth floors.' },
  { id: 'truck', label: 'Trucks', icon: '⛰', blurb: 'Big wheels, soft suspension. Climb books, crush toys.' },
];

export const CARS = [
  // ───────────────────────────── SPEED ─────────────────────────────
  {
    id: 'koenigsegg',
    category: 'speed',
    name: 'Koenigsegg One:1',
    tagline: 'Twin-turbo V8 — brutal acceleration',
    model: { url: 'models/cars/speed_koenigsegg.glb', paint: ['kg_body'] },
    paints: ['#ff6d00', '#1b1c1f', '#c9ced6', '#6fae1c', '#1e6fe0', '#fdd835'],
    body: {
      style: 'wedge',
      length: 0.46, width: 0.2, height: 0.12,
      cabin: { start: 0.38, end: 0.72, height: 0.045, taper: 0.55 },
      wing: false, scoop: true,
    },
    wheel: { radius: 0.048, width: 0.042, base: 0.27, track: 0.175, frontBias: 0.02 },
    physics: {
      mass: 1.55, engine: 12, maxSpeed: 7.6, reverseSpeed: 2.6, brake: 0.9,
      steer: 0.48, grip: 2.6, sideStiffness: 1.1,
      suspRest: 0.032, suspTravel: 0.022, stiffness: 260, compression: 12, relaxation: 14,
      comY: -0.03, rideClearance: 0.016,
    },
    stats: { speed: 95, accel: 100, handling: 80, offroad: 25 },
  },
  {
    id: 'r8',
    category: 'speed',
    name: 'Audi R8 V10',
    tagline: 'Quattro all-rounder — fast and planted',
    model: { url: 'models/cars/speed_r8.glb', paint: ['r8_body'] },
    paints: ['#c8102e', '#e8eaed', '#2f6fd6', '#ffb400', '#3a3f45', '#0f7a4f'],
    body: {
      style: 'wedge',
      length: 0.46, width: 0.2, height: 0.125,
      cabin: { start: 0.36, end: 0.74, height: 0.05, taper: 0.6 },
      wing: false, scoop: true,
    },
    wheel: { radius: 0.047, width: 0.042, base: 0.274, track: 0.17, frontBias: 0.01 },
    physics: {
      mass: 1.6, engine: 12, maxSpeed: 7.9, reverseSpeed: 2.6, brake: 1.0,
      steer: 0.49, grip: 2.6, sideStiffness: 1.15,
      suspRest: 0.032, suspTravel: 0.021, stiffness: 270, compression: 12, relaxation: 14,
      comY: -0.031, rideClearance: 0.016,
    },
    stats: { speed: 97, accel: 95, handling: 90, offroad: 28 },
  },
  {
    id: 'gtr',
    category: 'speed',
    name: 'Nissan GT-R Nismo',
    tagline: 'AWD Godzilla — razor-sharp handling',
    model: { url: 'models/cars/speed_gtr_nismo.glb', paint: ['gtr_body'] },
    paints: ['#e4e2dc', '#123fa8', '#c62828', '#ffb300', '#212121'],
    body: {
      style: 'fastback',
      length: 0.45, width: 0.19, height: 0.125,
      cabin: { start: 0.3, end: 0.8, height: 0.055, taper: 0.7 },
      wing: true, scoop: false,
    },
    wheel: { radius: 0.045, width: 0.04, base: 0.255, track: 0.152, frontBias: 0.0 },
    physics: {
      mass: 1.5, engine: 10.4, maxSpeed: 6.9, reverseSpeed: 2.6, brake: 1.0,
      steer: 0.55, grip: 3.5, sideStiffness: 1.25,
      suspRest: 0.032, suspTravel: 0.02, stiffness: 280, compression: 13, relaxation: 15,
      comY: -0.032, rideClearance: 0.016,
    },
    stats: { speed: 85, accel: 85, handling: 100, offroad: 30 },
  },
  {
    id: 'f12',
    category: 'speed',
    name: 'Ferrari F12 Berlinetta',
    tagline: 'Front-engined V12 — highest top speed',
    model: { url: 'models/cars/speed_f12.glb', paint: ['f12_body'] },
    paints: ['#c41a0c', '#ffd400', '#212121', '#1565c0', '#eeeeee'],
    body: {
      style: 'wedge',
      length: 0.47, width: 0.2, height: 0.12,
      cabin: { start: 0.35, end: 0.7, height: 0.048, taper: 0.6 },
      wing: false, scoop: true,
    },
    wheel: { radius: 0.049, width: 0.042, base: 0.275, track: 0.176, frontBias: 0.01 },
    physics: {
      mass: 1.6, engine: 11.2, maxSpeed: 8.3, reverseSpeed: 2.6, brake: 0.9,
      steer: 0.45, grip: 2.7, sideStiffness: 1.05,
      suspRest: 0.032, suspTravel: 0.02, stiffness: 260, compression: 12, relaxation: 14,
      comY: -0.03, rideClearance: 0.016,
    },
    stats: { speed: 100, accel: 90, handling: 75, offroad: 20 },
  },
  {
    id: 'mustang',
    category: 'speed',
    name: 'Ford Mustang GT',
    tagline: 'American V8 muscle — born to drift',
    model: { url: 'models/cars/speed_2.glb', paint: ['Carpaint_Flakes_Ruby'] },
    paints: ['#b0151b', '#1e88e5', '#ffb300', '#f5f5f5', '#212121'],
    body: {
      style: 'bubble',
      length: 0.45, width: 0.195, height: 0.118,
      cabin: { start: 0.33, end: 0.74, height: 0.052, taper: 0.62 },
      wing: true, scoop: false,
    },
    wheel: { radius: 0.047, width: 0.04, base: 0.265, track: 0.172, frontBias: 0.01 },
    physics: {
      mass: 1.35, engine: 10.4, maxSpeed: 7.3, reverseSpeed: 2.6, brake: 0.85,
      steer: 0.52, grip: 1.9, sideStiffness: 0.8,
      suspRest: 0.032, suspTravel: 0.022, stiffness: 250, compression: 12, relaxation: 14,
      comY: -0.028, rideClearance: 0.016,
    },
    stats: { speed: 88, accel: 92, handling: 78, offroad: 30 },
  },
  {
    id: 'porsche911',
    category: 'speed',
    name: 'Porsche 911 Turbo',
    tagline: 'Rear-engined icon — huge brakes',
    model: { url: 'models/cars/speed_911.glb', paint: ['p911_body'] },
    paints: ['#12a5c9', '#f2f2f0', '#d5001c', '#ffd100', '#1b1c1f', '#6b7075'],
    body: {
      style: 'fastback',
      length: 0.45, width: 0.19, height: 0.12,
      cabin: { start: 0.3, end: 0.78, height: 0.052, taper: 0.62 },
      wing: true, scoop: false,
    },
    wheel: { radius: 0.045, width: 0.04, base: 0.25, track: 0.153, frontBias: 0.0 },
    physics: {
      mass: 1.55, engine: 11.8, maxSpeed: 7.5, reverseSpeed: 2.6, brake: 1.1,
      steer: 0.52, grip: 2.8, sideStiffness: 1.15,
      suspRest: 0.032, suspTravel: 0.021, stiffness: 270, compression: 12, relaxation: 14,
      comY: -0.031, rideClearance: 0.016,
    },
    stats: { speed: 94, accel: 98, handling: 92, offroad: 28 },
  },

  // ───────────────────────────── TRUCKS ─────────────────────────────
  {
    id: 'l200',
    category: 'truck',
    name: 'Mitsubishi L200 Triton',
    tagline: 'Rugged double-cab — climbs anything',
    model: { url: 'models/cars/truck_l200.glb', paint: ['M_0136_Charcoal'], wheelScale: 1.35 },
    paints: ['#2b2b2b', '#b71c1c', '#eceff1', '#1565c0', '#556b2f'],
    body: {
      style: 'pickup',
      length: 0.46, width: 0.2, height: 0.2,
      cabin: { start: 0.28, end: 0.92, height: 0.075, taper: 0.97 },
      spare: true, roofRack: false, bed: false, roundLights: true,
    },
    wheel: { radius: 0.072, width: 0.055, base: 0.25, track: 0.2, frontBias: 0.0 },
    physics: {
      mass: 2.1, engine: 13.6, maxSpeed: 5, reverseSpeed: 2.4, brake: 1.2,
      steer: 0.55, grip: 3.2, sideStiffness: 1.3,
      suspRest: 0.06, suspTravel: 0.045, stiffness: 110, compression: 7, relaxation: 9,
      comY: -0.05, rideClearance: 0.04,
    },
    stats: { speed: 60, accel: 80, handling: 80, offroad: 100 },
  },
  {
    id: 'raptor',
    category: 'truck',
    name: 'Ford F-150 Raptor',
    tagline: 'Desert runner — fastest truck',
    model: { url: 'models/cars/truck_2.glb', wheelScale: 1.3 },
    paints: [],
    body: {
      style: 'pickup',
      length: 0.52, width: 0.215, height: 0.2,
      cabin: { start: 0.3, end: 0.62, height: 0.07, taper: 0.88 },
      bed: true, roofRack: false, roundLights: false,
    },
    wheel: { radius: 0.07, width: 0.055, base: 0.31, track: 0.205, frontBias: 0.01 },
    physics: {
      mass: 2.3, engine: 14.4, maxSpeed: 5.9, reverseSpeed: 2.4, brake: 1.1,
      steer: 0.48, grip: 2.9, sideStiffness: 1.15,
      suspRest: 0.065, suspTravel: 0.05, stiffness: 100, compression: 7, relaxation: 9,
      comY: -0.05, rideClearance: 0.04,
    },
    stats: { speed: 75, accel: 75, handling: 65, offroad: 90 },
  },
  {
    id: 'tucson',
    category: 'truck',
    name: 'Hyundai Tucson GT',
    tagline: 'Light and nimble — loves a tight corner',
    model: { url: 'models/cars/truck_tucson.glb', paint: ['tuc_body'], wheelScale: 1.15 },
    paints: ['#a9b0b7', '#f1f3f4', '#c21f2b', '#1d5fa8', '#0f4d46', '#26282c'],
    body: {
      style: 'boxy',
      length: 0.45, width: 0.19, height: 0.17,
      cabin: { start: 0.25, end: 0.92, height: 0.065, taper: 0.85 },
      spare: false, roofRack: false, bed: false, roundLights: false,
    },
    wheel: { radius: 0.042, width: 0.038, base: 0.268, track: 0.152, frontBias: 0.0 },
    physics: {
      mass: 1.95, engine: 12.9, maxSpeed: 5.6, reverseSpeed: 2.4, brake: 1.15,
      steer: 0.54, grip: 3.15, sideStiffness: 1.3,
      suspRest: 0.05, suspTravel: 0.036, stiffness: 130, compression: 8, relaxation: 10,
      comY: -0.05, rideClearance: 0.03,
    },
    stats: { speed: 71, accel: 80, handling: 84, offroad: 80 },
  },
  {
    id: 'rangerover',
    category: 'truck',
    name: 'Land Rover Range Rover',
    tagline: 'Heavy luxury tank — bulldozes everything',
    model: { url: 'models/cars/truck_4.glb', wheelScale: 1.35 },
    paints: [],
    body: {
      style: 'boxy',
      length: 0.48, width: 0.21, height: 0.21,
      cabin: { start: 0.22, end: 0.95, height: 0.08, taper: 0.98 },
      spare: true, roofRack: true, bed: false, roundLights: true,
    },
    wheel: { radius: 0.068, width: 0.055, base: 0.27, track: 0.205, frontBias: 0.0 },
    physics: {
      mass: 3.0, engine: 16.8, maxSpeed: 4.8, reverseSpeed: 2.4, brake: 1.3,
      steer: 0.5, grip: 3.1, sideStiffness: 1.3,
      suspRest: 0.06, suspTravel: 0.045, stiffness: 110, compression: 7, relaxation: 9,
      comY: -0.055, rideClearance: 0.04,
    },
    stats: { speed: 55, accel: 70, handling: 70, offroad: 95 },
  },
  {
    id: 'hilux',
    category: 'truck',
    name: 'Toyota Hilux GR',
    tagline: 'Unbreakable — quick and tough',
    model: { url: 'models/cars/truck_hilux.glb', paint: ['hilux_body'], wheelScale: 1.3 },
    paints: ['#eceff1', '#c62828', '#ef6c00', '#1e4e8c', '#2b2b2b', '#8d8468'],
    body: {
      style: 'pickup',
      length: 0.5, width: 0.2, height: 0.19,
      cabin: { start: 0.28, end: 0.66, height: 0.07, taper: 0.9 },
      bed: true, roofRack: false, roundLights: false,
    },
    wheel: { radius: 0.05, width: 0.035, base: 0.294, track: 0.143, frontBias: 0.0 },
    physics: {
      mass: 2.2, engine: 14.2, maxSpeed: 5.5, reverseSpeed: 2.4, brake: 1.2,
      steer: 0.53, grip: 3.1, sideStiffness: 1.25,
      suspRest: 0.062, suspTravel: 0.047, stiffness: 105, compression: 7, relaxation: 9,
      comY: -0.05, rideClearance: 0.04,
    },
    stats: { speed: 69, accel: 79, handling: 74, offroad: 96 },
  },
  {
    id: 'rrsport',
    category: 'truck',
    name: 'Range Rover Sport',
    tagline: 'Supercharged V8 — luxury with a launch',
    model: { url: 'models/cars/truck_rrsport.glb', paint: ['rrs_body'], wheelScale: 1.15 },
    paints: ['#b3121d', '#eceff1', '#23262b', '#1f4f8f', '#1f5a3a', '#c9a25a'],
    body: {
      style: 'boxy',
      length: 0.48, width: 0.2, height: 0.18,
      cabin: { start: 0.25, end: 0.95, height: 0.07, taper: 0.9 },
      spare: false, roofRack: false, bed: false, roundLights: false,
    },
    wheel: { radius: 0.044, width: 0.038, base: 0.288, track: 0.165, frontBias: 0.0 },
    physics: {
      mass: 2.4, engine: 16.4, maxSpeed: 5.8, reverseSpeed: 2.4, brake: 1.3,
      steer: 0.5, grip: 3.0, sideStiffness: 1.25,
      suspRest: 0.05, suspTravel: 0.036, stiffness: 140, compression: 8, relaxation: 10,
      comY: -0.05, rideClearance: 0.03,
    },
    stats: { speed: 74, accel: 84, handling: 78, offroad: 82 },
  },
];

export const carsByCategory = (cat) => CARS.filter((c) => c.category === cat);
/** Cars that were replaced: a saved choice of the old one selects the new one. */
export const REPLACED = { f40: 'f12', huracan: 'koenigsegg', bigfoot: 'tucson' };
export const carById = (id) => CARS.find((c) => c.id === (REPLACED[id] ?? id)) ?? CARS[0];
