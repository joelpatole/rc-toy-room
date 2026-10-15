import * as THREE from 'three';

/** Procedural canvas textures (no external image downloads needed). */

const cache = new Map();

export function canvasTexture(key, w, h, draw, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = aniso;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function woodFloorTexture() {
  return canvasTexture('wood-floor', 1024, 1024, (ctx, w, h) => {
    const r = rand(7);
    const plankH = h / 8;
    const tones = ['#b07a4a', '#a56f40', '#bb8553', '#9c6639', '#b37d4c', '#a87443'];
    for (let row = 0; row < 8; row++) {
      let x = -r() * 400;
      while (x < w) {
        const len = 300 + r() * 300;
        ctx.fillStyle = tones[Math.floor(r() * tones.length)];
        ctx.fillRect(x, row * plankH, len, plankH);
        // grain
        for (let g = 0; g < 22; g++) {
          ctx.strokeStyle = `rgba(60,30,10,${0.04 + r() * 0.08})`;
          ctx.lineWidth = 1 + r() * 1.5;
          ctx.beginPath();
          const y0 = row * plankH + r() * plankH;
          ctx.moveTo(x, y0);
          ctx.bezierCurveTo(x + len * 0.3, y0 + (r() - 0.5) * 8, x + len * 0.6, y0 + (r() - 0.5) * 8, x + len, y0 + (r() - 0.5) * 6);
          ctx.stroke();
        }
        // knot
        if (r() < 0.3) {
          ctx.fillStyle = 'rgba(70,35,12,0.35)';
          ctx.beginPath();
          ctx.ellipse(x + r() * len, row * plankH + plankH / 2, 10 + r() * 8, 5 + r() * 3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(40,20,5,0.55)';
        ctx.fillRect(x, row * plankH, 3, plankH);
        x += len;
      }
      ctx.fillStyle = 'rgba(40,20,5,0.6)';
      ctx.fillRect(0, row * plankH, w, 3);
    }
  }, { repeat: [4, 4] });
}

export function rugTexture() {
  return canvasTexture('rug', 1024, 768, (ctx, w, h) => {
    ctx.fillStyle = '#25406b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 18;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.strokeStyle = '#e8eef7';
    ctx.lineWidth = 6;
    ctx.strokeRect(62, 62, w - 124, h - 124);
    // race-track print on the rug
    ctx.strokeStyle = '#4b5563';
    ctx.lineWidth = 90;
    ctx.beginPath();
    ctx.roundRect(170, 170, w - 340, h - 340, 160);
    ctx.stroke();
    ctx.setLineDash([30, 26]);
    ctx.strokeStyle = '#fafafa';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.setLineDash([]);
    // start line
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#111' : '#fff';
        ctx.fillRect(w / 2 - 15 + j * 15, 125 + i * 15, 15, 15);
      }
    }
    // fibres
    const r = rand(3);
    for (let i = 0; i < 18000; i++) {
      ctx.fillStyle = `rgba(255,255,255,${r() * 0.05})`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
  });
}

export function roundRugTexture() {
  return canvasTexture('round-rug', 512, 512, (ctx, w, h) => {
    const cols = ['#f472b6', '#fbbf24', '#34d399', '#60a5fa', '#a78bfa', '#f87171'];
    for (let i = 12; i > 0; i--) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, (i / 12) * (w / 2), 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function wallpaperTexture() {
  return canvasTexture('wallpaper', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#dbe7f3';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (let x = 0; x < w; x += 64) ctx.fillRect(x, 0, 22, h);
    const r = rand(11);
    for (let i = 0; i < 4000; i++) {
      ctx.fillStyle = `rgba(0,0,0,${r() * 0.025})`;
      ctx.fillRect(r() * w, r() * h, 2, 2);
    }
  }, { repeat: [10, 2] });
}

export function fabricTexture(base, key = base) {
  return canvasTexture(`fabric-${key}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, w, 2);
    }
    for (let x = 0; x < w; x += 4) {
      ctx.fillStyle = 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, 0, 2, h);
    }
  }, { repeat: [3, 3] });
}

export function checkerTexture(a = '#ffffff', b = '#111111', n = 8) {
  return canvasTexture(`checker-${a}-${b}-${n}`, 256, 256, (ctx, w, h) => {
    const s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      ctx.fillStyle = (i + j) % 2 ? a : b;
      ctx.fillRect(i * s, j * s, s, s);
    }
  });
}

export function stripeTexture(a, b, key) {
  return canvasTexture(`stripe-${key}`, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = b;
    for (let x = -h; x < w + h; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 32 - h, h);
      ctx.lineTo(x - h, h);
      ctx.fill();
    }
  });
}

export function letterBlockTexture(letter, bg, fg = '#ffffff') {
  return canvasTexture(`letter-${letter}-${bg}`, 128, 128, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = fg;
    ctx.font = 'bold 84px Arial Black, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, w / 2, h / 2 + 4);
  });
}

export function bookSpinesTexture(seed = 1) {
  return canvasTexture(`books-${seed}`, 512, 128, (ctx, w, h) => {
    const r = rand(seed);
    const cols = ['#b91c1c', '#1d4ed8', '#047857', '#7c3aed', '#c2410c', '#0f766e', '#be185d', '#374151', '#ca8a04'];
    let x = 0;
    while (x < w) {
      const bw = 14 + r() * 26;
      const bh = h * (0.7 + r() * 0.3);
      ctx.fillStyle = cols[Math.floor(r() * cols.length)];
      ctx.fillRect(x, h - bh, bw - 2, bh);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x + 3, h - bh + 12, bw - 8, 3);
      ctx.fillRect(x + 3, h - 20, bw - 8, 3);
      x += bw;
    }
  }, { repeat: [1, 1] });
}

export function posterTexture(kind) {
  return canvasTexture(`poster-${kind}`, 256, 360, (ctx, w, h) => {
    if (kind === 'race') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#f97316');
      g.addColorStop(1, '#7c2d12');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 44px Arial Black, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('GRAND', w / 2, 70);
      ctx.fillText('PRIX', w / 2, 118);
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.roundRect(40, 190, 176, 50, 20);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(80, 250, 24, 0, Math.PI * 2);
      ctx.arc(176, 250, 24, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'space') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      const r = rand(5);
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = `rgba(255,255,255,${r()})`;
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(150, 120, 60, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(150, 120, 100, 22, -0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e5e7eb';
      ctx.font = 'bold 34px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('EXPLORE', w / 2, 320);
    } else {
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 5;
      ctx.strokeRect(20, 20, w - 40, h - 40);
      ctx.beginPath();
      ctx.moveTo(20, h / 2);
      ctx.lineTo(w - 20, h / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 50, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, { repeat: [1, 1] });
}

export function tireTexture(knobby) {
  return canvasTexture(`tire-${knobby}`, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2c2c2c';
    const n = knobby ? 20 : 48;
    for (let i = 0; i < n; i++) {
      const x = (i / n) * w;
      if (knobby) {
        ctx.fillRect(x, 6 + (i % 2) * 10, w / n - 4, h / 2 - 8);
        ctx.fillRect(x + 4, h / 2 + 2 - (i % 2) * 10, w / n - 4, h / 2 - 8);
      } else {
        ctx.fillRect(x, 0, 2, h);
      }
    }
  }, { repeat: [1, 1] });
}

export function skyTexture() {
  return canvasTexture('sky', 512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5aa9e6');
    g.addColorStop(0.7, '#bfe3ff');
    g.addColorStop(1, '#d9f0d0');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const r = rand(9);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      const cx = r() * w, cy = r() * h * 0.5;
      for (let k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.arc(cx + k * 14, cy + Math.sin(k) * 6, 14 + r() * 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#4d7c0f';
    for (let x = 0; x < w; x += 18) {
      ctx.beginPath();
      ctx.arc(x, h - 10, 22 + r() * 18, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeat: [1, 1] });
}
