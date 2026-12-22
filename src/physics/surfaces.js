/**
 * Ground surface behaviour, looked up from the `surface` field of the collider
 * tag a wheel is resting on (a name, or a function (x, z) → name for terrain).
 * grip scales tyre friction, drag is extra rolling resistance (m/s²), dust is
 * the particle colour kicked up by spinning tyres.
 */
export const SURFACES = {
  default: { grip: 1, drag: 0 },
  tiles: { grip: 1.1, drag: 0 },
  grass: { grip: 0.8, drag: 0.9, dust: [0.35, 0.55, 0.2] },
  tallgrass: { grip: 0.75, drag: 2.6, dust: [0.4, 0.62, 0.22] },
  sand: { grip: 0.55, drag: 3.6, dust: [0.86, 0.76, 0.55] },
  pool: { grip: 1.05, drag: 0 },
  mud: { grip: 0.6, drag: 1.5, dust: [0.45, 0.35, 0.25] },
  // kitchen
  flour: { grip: 0.55, drag: 1.4, dust: [0.97, 0.95, 0.9] },
  milk: { grip: 0.3, drag: 0.1, dust: [0.95, 0.97, 1] },
  // island
  beach: { grip: 0.75, drag: 1.1, dust: [0.9, 0.8, 0.58] },
  wetsand: { grip: 0.92, drag: 0.4, dust: [0.7, 0.6, 0.42] },
  // canyon rally
  dirt: { grip: 0.82, drag: 0.3, dust: [0.78, 0.5, 0.32] },
};
