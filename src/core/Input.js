/**
 * Keyboard + touch input.
 *
 *  ↑ / W        throttle
 *  ↓ / S        reverse
 *  ← → / A D    steer (also roll in the air)
 *  SPACE        brake
 *  SHIFT        turbo boost
 *  C            cycle camera
 *  H            treasure hunt hint
 *  R            reset car
 *  ESC / P      pause
 *  M            mute
 */
export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, rev: false, brake: false, boost: false };
    this.handlers = {};
    this.enabled = true;

    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const action = ACTIONS[e.code];
      if (action) this.handlers[action]?.();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  on(action, fn) {
    this.handlers[action] = fn;
  }

  bindTouchButton(el, key) {
    const set = (v) => (e) => {
      e.preventDefault();
      this.touch[key] = v;
      el.classList.toggle('pressed', v);
    };
    el.addEventListener('pointerdown', set(true));
    el.addEventListener('pointerup', set(false));
    el.addEventListener('pointercancel', set(false));
    el.addEventListener('pointerleave', set(false));
  }

  get state() {
    if (!this.enabled) return { throttle: 0, steer: 0, brake: false, boost: false };
    const k = this.keys;
    const t = this.touch;
    const up = k.has('ArrowUp') || k.has('KeyW') || t.gas;
    const down = k.has('ArrowDown') || k.has('KeyS') || t.rev;
    const left = k.has('ArrowLeft') || k.has('KeyA') || t.left;
    const right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    return {
      throttle: (up ? 1 : 0) - (down ? 1 : 0),
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      brake: k.has('Space') || t.brake,
      boost: k.has('ShiftLeft') || k.has('ShiftRight') || t.boost,
    };
  }
}

const ACTIONS = {
  KeyC: 'camera',
  KeyR: 'reset',
  Escape: 'pause',
  KeyP: 'pause',
  KeyM: 'mute',
  KeyH: 'hint',
};

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
}
