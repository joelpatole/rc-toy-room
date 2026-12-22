import * as THREE from 'three';
import { canvasTexture, rand } from '../textures.js';

/** Procedural textures for the park (all world-space tiled via repeat/UVs). */

export function lawnTexture() {
  return canvasTexture('park-lawn', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5f9e3a';
    ctx.fillRect(0, 0, w, h);
    const r = rand(21);
    // mowing stripes
    for (let y = 0; y < h; y += 128) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, w, 64);
    }
    for (let i = 0; i < 26000; i++) {
      const g = 80 + r() * 90;
      ctx.fillStyle = `rgba(${40 + r() * 40},${g},${20 + r() * 30},${0.35 + r() * 0.4})`;
      ctx.fillRect(r() * w, r() * h, 1.5, 3 + r() * 4);
    }
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.8)' : 'rgba(250,220,60,0.8)';
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function meadowTexture() {
  return canvasTexture('park-meadow', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#4d7f2a';
    ctx.fillRect(0, 0, w, h);
    const r = rand(5);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = `rgba(${50 + r() * 50},${90 + r() * 70},${20 + r() * 30},0.6)`;
      ctx.fillRect(r() * w, r() * h, 1.5, 4);
    }
  });
}

export function sandTexture() {
  return canvasTexture('park-sand', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#e3c68b';
    ctx.fillRect(0, 0, w, h);
    const r = rand(8);
    for (let i = 0; i < 40000; i++) {
      const v = r();
      ctx.fillStyle = v < 0.5 ? `rgba(160,120,70,${r() * 0.25})` : `rgba(255,245,220,${r() * 0.3})`;
      ctx.fillRect(r() * w, r() * h, 1.5, 1.5);
    }
    // little ripples / footprints
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = 'rgba(150,110,60,0.12)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 8 + r() * 20, r() * 6, r() * 6 + 2);
      ctx.stroke();
    }
  });
}

export function plazaTileTexture() {
  return canvasTexture('park-tiles', 512, 512, (ctx, w, h) => {
    const n = 4;
    const s = w / n;
    const r = rand(13);
    const cols = ['#cfc6b8', '#d9d1c4', '#c4baa9', '#d3cbbd'];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      ctx.fillStyle = cols[Math.floor(r() * cols.length)];
      ctx.fillRect(i * s, j * s, s, s);
      for (let k = 0; k < 300; k++) {
        ctx.fillStyle = `rgba(0,0,0,${r() * 0.06})`;
        ctx.fillRect(i * s + r() * s, j * s + r() * s, 2, 2);
      }
    }
    ctx.strokeStyle = '#8f877a';
    ctx.lineWidth = 4;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
    }
  });
}

export function poolTileTexture() {
  return canvasTexture('park-pooltiles', 256, 256, (ctx, w, h) => {
    const n = 8;
    const s = w / n;
    const r = rand(17);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const l = 70 + r() * 12;
      ctx.fillStyle = `hsl(195, 70%, ${l}%)`;
      ctx.fillRect(i * s, j * s, s, s);
    }
    ctx.strokeStyle = '#e8f4f8';
    ctx.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * s); ctx.lineTo(w, i * s); ctx.stroke();
    }
    // a few grimy spots — it's been empty a while
    for (let i = 0; i < 25; i++) {
      ctx.fillStyle = `rgba(90,80,60,${r() * 0.15})`;
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 4 + r() * 14, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function stoneTexture() {
  return canvasTexture('park-stone', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9b9a93';
    ctx.fillRect(0, 0, w, h);
    const r = rand(31);
    for (let y = 0; y < h; y += 32) {
      let x = (y / 32) % 2 ? -24 : 0;
      while (x < w) {
        const bw = 40 + r() * 30;
        ctx.fillStyle = `hsl(40, 6%, ${50 + r() * 15}%)`;
        ctx.fillRect(x + 2, y + 2, bw - 4, 28);
        x += bw;
      }
    }
  });
}

export function pebbleTexture() {
  return canvasTexture('park-pebbles', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#5c6b5a';
    ctx.fillRect(0, 0, w, h);
    const r = rand(41);
    for (let i = 0; i < 1600; i++) {
      const g = 90 + r() * 90;
      ctx.fillStyle = `rgb(${g},${g - 10 + r() * 20},${g - 20})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 3 + r() * 7, 2 + r() * 5, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = 'rgba(60,110,40,0.35)';
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 6 + r() * 16, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Tileable bright web pattern used as animated underwater caustics. */
/** Web of light on a pond floor: bright where two Voronoi cells meet (tileable). */
export function causticsTexture() {
  return canvasTexture('park-caustics', 256, 256, (ctx, w, h) => {
    const r = rand(55);
    const cells = Array.from({ length: 34 }, () => [r() * w, r() * h]);
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Bend the grid a little so the web has curved strands
        const px = x + Math.sin((y / h) * Math.PI * 4) * 6 + Math.sin((y / h) * Math.PI * 10 + 1) * 2.5;
        const py = y + Math.sin((x / w) * Math.PI * 4 + 2) * 6 + Math.sin((x / w) * Math.PI * 8) * 2.5;
        let f1 = 1e9, f2 = 1e9;
        for (const c of cells) {
          let dx = Math.abs(px - c[0]) % w, dy = Math.abs(py - c[1]) % h;
          if (dx > w / 2) dx = w - dx;
          if (dy > h / 2) dy = h - dy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
        const e = Math.max(0, 1 - (f2 - f1) / 15);
        const v = e * e * e * 0.85 + e * 0.12;
        const i = (y * w + x) * 4;
        img.data[i] = v * 235; img.data[i + 1] = v * 250; img.data[i + 2] = v * 240; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, { srgb: false });
}

export function waterTexture() {
  return canvasTexture('park-water', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    const r = rand(61);
    for (let i = 0; i < 160; i++) {
      ctx.strokeStyle = `rgba(120,170,200,${0.15 + r() * 0.25})`;
      ctx.lineWidth = 1 + r() * 2;
      const x = r() * w, y = r() * h;
      for (const dx of [-w, 0, w]) {
        ctx.beginPath();
        ctx.moveTo(x + dx - 12, y);
        ctx.quadraticCurveTo(x + dx, y - 4, x + dx + 12, y);
        ctx.stroke();
      }
    }
  });
}

export function barkTexture() {
  return canvasTexture('park-bark', 128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(0, 0, w, h);
    const r = rand(71);
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(40,25,10,${0.3 + r() * 0.4})`;
      ctx.lineWidth = 1 + r() * 3;
      const x = r() * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (r() - 0.5) * 20, h / 3, x + (r() - 0.5) * 20, (2 * h) / 3, x, h);
      ctx.stroke();
    }
  });
}

/** Vertical sky gradient used for the dome + environment map. */
export function skyGradientMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#3f8fe0') },
      horizon: { value: new THREE.Color('#cfe8ff') },
      bottom: { value: new THREE.Color('#9fc4a0') },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, min(1.0, -h * 4.0));
      gl_FragColor = vec4(c, 1.0); }`,
  });
}
