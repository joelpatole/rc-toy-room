/**
 * Challenges. Each mission reports progress 0…1 from live world state.
 * `ctx` = { props, stars, stats } provided by the Game every check.
 * Levels compose their list from STAR_MISSION + their own + COMMON_MISSIONS.
 */
export const STAR_MISSION = { id: 'stars', icon: '⭐', title: 'Star Collector', desc: 'Collect every star', reward: 2000,
  progress: ({ stars }) => stars.collected / stars.total, label: ({ stars }) => `${stars.collected}/${stars.total}` };

/** Added to every map that has hidden treasures. */
export const HUNT_MISSION = { id: 'hunt', icon: '💎', title: 'Treasure Hunter', desc: 'Find 3 hidden treasures', reward: 1000,
  progress: ({ stats }) => Math.min(1, stats.treasures / 3), label: ({ stats }) => `${Math.min(3, stats.treasures)}/3` };

/** Room-specific challenges. */
export const ROOM_MISSIONS = [
  { id: 'strike', icon: '🎳', title: 'Strike!', desc: 'Knock down all 10 bowling pins', reward: 800,
    progress: ({ props }) => props.countToppled('pins') / 10, label: ({ props }) => `${props.countToppled('pins')}/10` },
  { id: 'dominoes', icon: '🁢', title: 'Domino Effect', desc: 'Topple the whole domino trail', reward: 800,
    progress: ({ props }) => Math.min(1, props.countToppled('dominoes') / (props.groups.dominoes.length * 0.8)),
    label: ({ props }) => `${props.countToppled('dominoes')}/${props.groups.dominoes.length}` },
  { id: 'jenga', icon: '🧱', title: 'Timber!', desc: 'Bring down the wooden block tower', reward: 600,
    progress: ({ props }) => Math.min(1, props.countDisplaced('jenga', 0.15) / (props.groups.jenga.length * 0.6)) },
  { id: 'blocks', icon: '🔤', title: 'ABC Smash', desc: 'Smash the alphabet block pyramid', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('blocks', 0.12) / (props.groups.blocks.length * 0.8)) },
  { id: 'cans', icon: '🥫', title: 'Can Knockdown', desc: 'Knock over the soda can pyramid', reward: 500,
    progress: ({ props }) => props.countDisplaced('cans', 0.1) / props.groups.cans.length },
  { id: 'boxes', icon: '📦', title: 'Box Crusher', desc: 'Topple the cardboard box stack', reward: 500,
    progress: ({ props }) => Math.min(1, props.countDisplaced('boxes', 0.2) / props.groups.boxes.length) },
  { id: 'desk', icon: '💻', title: 'Desk Sweep', desc: 'Drive up the ramp & push everything off the desk', reward: 1000,
    progress: ({ props }) => props.countBelow('desk', 0.5) / props.groups.desk.length,
    label: ({ props }) => `${props.countBelow('desk', 0.5)}/${props.groups.desk.length}` },
  { id: 'goal', icon: '⚽', title: 'Goal!', desc: 'Push the soccer ball into the goal', reward: 700,
    progress: ({ stats }) => (stats.goal ? 1 : 0) },
  { id: 'loop', icon: '➰', title: 'Loop the Loop', desc: 'Hit the booster & complete the orange loop', reward: 1000,
    progress: ({ stats }) => stats.loopBest },
  { id: 'bed', icon: '🛏', title: 'Bed Climber', desc: 'Drive up the plank onto the bed', reward: 400,
    progress: ({ stats }) => (stats.onBed ? 1 : 0) },
  { id: 'tramp', icon: '🤸', title: 'Trampoline Pro', desc: 'Bounce 1.2 m high on the trampoline', reward: 800,
    progress: ({ stats }) => Math.min(1, stats.trampHeight / 1.2), label: ({ stats }) => `${stats.trampHeight.toFixed(2)} m` },
  { id: 'chair', icon: '🪑', title: 'Office Bumper Cars', desc: 'Shove the desk chair 1 m', reward: 400,
    progress: ({ stats }) => Math.min(1, stats.chairMoved / 1.0) },
];

/** Shared by every level. */
export const COMMON_MISSIONS = [
  { id: 'air', icon: '🛫', title: 'Frequent Flyer', desc: 'Stay airborne for 1.2 seconds', reward: 600,
    progress: ({ stats }) => Math.min(1, stats.bestAir / 1.2), label: ({ stats }) => `${stats.bestAir.toFixed(1)} s` },
  { id: 'flip', icon: '🔄', title: 'Flip Master', desc: 'Land a flip or barrel roll', reward: 900,
    progress: ({ stats }) => (stats.flips > 0 ? 1 : 0) },
  { id: 'speed', icon: '💨', title: 'Speed Demon', desc: 'Hit 22 km/h (use SHIFT turbo)', reward: 400,
    progress: ({ stats }) => Math.min(1, stats.topSpeed / 22), label: ({ stats }) => `${Math.round(stats.topSpeed)} km/h` },
  { id: 'drift', icon: '🌀', title: 'Drift King', desc: 'Hold a 2.5 second drift (tap SPACE in a turn)', reward: 600,
    progress: ({ stats }) => Math.min(1, stats.bestDrift / 2.5), label: ({ stats }) => `${stats.bestDrift.toFixed(1)} s` },
];

export class Missions {
  constructor(defs, onComplete) {
    this.onComplete = onComplete;
    this.state = defs.map((m) => ({ def: m, progress: 0, done: false, label: '' }));
  }

  reset() {
    for (const s of this.state) {
      s.progress = 0;
      s.done = false;
      s.label = '';
    }
  }

  get completed() {
    return this.state.filter((s) => s.done).length;
  }

  update(ctx) {
    for (const s of this.state) {
      if (s.done) continue;
      const p = Math.max(0, Math.min(1, s.def.progress(ctx) || 0));
      s.progress = Math.max(s.progress, p);
      s.label = s.def.label ? s.def.label(ctx) : `${Math.round(s.progress * 100)}%`;
      if (s.progress >= 0.999) {
        s.done = true;
        s.label = 'Done!';
        this.onComplete(s.def);
      }
    }
  }
}
