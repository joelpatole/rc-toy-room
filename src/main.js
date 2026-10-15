import './ui/styles.css';
import { Game } from './core/Game.js';

const game = new Game();
game.init().catch((err) => {
  console.error(err);
  const t = document.getElementById('load-text');
  if (t) t.textContent = `Failed to start: ${err.message}. WebGL2 + WebAssembly are required.`;
});

// Handy for debugging in the browser console
window.__game = game;
