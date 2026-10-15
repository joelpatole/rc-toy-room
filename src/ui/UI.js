import { CATEGORIES, CARS, carsByCategory } from '../vehicles/carCatalog.js';
import { ROOM } from '../world/Room.js';
import { CREDITS, CREDITS_NOTE } from './credits.js';

const $ = (id) => document.getElementById(id);

/** All DOM-side UI: loading, garage, HUD, missions, popups, minimap. */
export class UI {
  constructor() {
    this.el = {
      loading: $('loading'), loadBar: $('load-bar'), loadText: $('load-text'),
      garage: $('garage'), hud: $('hud'), pause: $('pause'),
      tabs: $('cat-tabs'), blurb: $('cat-blurb'), list: $('car-list'),
      carCat: $('car-cat'), carName: $('car-name'), carTag: $('car-tag'), stats: $('car-stats'), swatches: $('paint-swatches'),
      score: $('hud-score'), stars: $('hud-stars'), starsTotal: $('hud-stars-total'),
      missions: $('hud-missions'), missionsTotal: $('hud-missions-total'),
      missionsPanel: $('missions'), missionsList: $('missions-list'), missionsCount: $('missions-count'),
      speed: $('hud-speed'), gauge: $('g-speed'), boost: $('boost-fill'),
      feed: $('stunt-feed'), toast: $('toast'), air: $('air-tag'), camLabel: $('cam-label'),
      sound: $('btn-sound'), hint: $('hint'), flipHint: $('flip-hint'), minimap: $('minimap'),
    };
    this.gaugeLen = this.el.gauge.getTotalLength();
    this.el.gauge.style.strokeDasharray = `${this.gaugeLen}`;
    this.el.gauge.style.strokeDashoffset = `${this.gaugeLen}`;
    this.mapCtx = this.el.minimap.getContext('2d');
    this.missionRows = [];
    this.lastMissionRender = 0;
    this.el.missionsPanel.querySelector('#missions-toggle').addEventListener('click', () => {
      this.el.missionsPanel.classList.toggle('collapsed');
      localStorage.setItem('rc-missions-open', this.el.missionsPanel.classList.contains('collapsed') ? '0' : '1');
    });
    const saved = localStorage.getItem('rc-missions-open');
    const open = saved ? saved === '1' : !matchMedia('(pointer: coarse)').matches;
    if (open) this.el.missionsPanel.classList.remove('collapsed');
    $('credits-list').innerHTML = CREDITS.map((c) =>
      `<li><a href="${c.url}" target="_blank" rel="noopener">${c.what}</a> — ${c.who} (${c.license})</li>`).join('');
    $('credits-note').textContent = CREDITS_NOTE;
  }

  // ───────────── screens ─────────────

  setLoading(p, text) {
    this.el.loadBar.style.width = `${Math.round(p * 100)}%`;
    if (text) this.el.loadText.textContent = text;
  }

  show(screen) {
    for (const s of ['loading', 'garage', 'hud', 'pause']) this.el[s].classList.toggle('hidden', s !== screen && !(screen === 'pause' && s === 'hud'));
  }

  // ───────────── garage ─────────────

  /**
   * @param {{category:string, carId:string, paint:string}} sel
   * @param {{onCategory, onCar, onPaint, onDrive}} cb
   */
  buildGarage(sel, cb) {
    this.garageCb = cb;
    this.el.tabs.innerHTML = '';
    for (const c of CATEGORIES) {
      const b = document.createElement('button');
      b.className = 'tab';
      b.dataset.cat = c.id;
      b.textContent = `${c.icon} ${c.label}`;
      b.addEventListener('click', () => cb.onCategory(c.id));
      this.el.tabs.append(b);
    }
    $('btn-drive').onclick = () => cb.onDrive();
    this.renderGarage(sel);
  }

  renderGarage(sel) {
    const cb = this.garageCb;
    const cat = CATEGORIES.find((c) => c.id === sel.category);
    for (const t of this.el.tabs.children) t.classList.toggle('active', t.dataset.cat === sel.category);
    this.el.blurb.textContent = cat.blurb;
    this.el.list.innerHTML = '';
    for (const car of carsByCategory(sel.category)) {
      const li = document.createElement('li');
      li.className = 'car-item' + (car.id === sel.carId ? ' selected' : '');
      li.innerHTML = `<span class="swatch" style="background:${(car.id === sel.carId ? sel.paint : car.paints[0]) ?? 'linear-gradient(135deg,#94a3b8,#475569)'}"></span>
        <div><b>${car.name}</b><small>${car.tagline}</small></div>`;
      li.addEventListener('click', () => cb.onCar(car.id));
      this.el.list.append(li);
    }
    const car = CARS.find((c) => c.id === sel.carId);
    this.el.carCat.textContent = cat.label;
    this.el.carCat.className = `chip ${sel.category}`;
    this.el.carName.textContent = car.name;
    this.el.carTag.textContent = car.tagline;
    const labels = { speed: 'Top speed', accel: 'Acceleration', handling: 'Handling', offroad: 'Off-road' };
    this.el.stats.innerHTML = Object.entries(labels).map(([k, l]) =>
      `<div class="stat"><span>${l}</span><div class="track"><div class="fill" style="width:${car.stats[k]}%"></div></div><span>${car.stats[k]}</span></div>`,
    ).join('') +
      `<div class="stat"><span>Real speed</span><b style="grid-column: 2 / 4; color:#f8fafc">${Math.round(car.physics.maxSpeed * 3.6)} km/h · ${car.physics.mass.toFixed(2)} kg</b></div>`;
    this.el.swatches.innerHTML = car.paints.length ? '' : '<em style="color:#94a3b8">Factory finish</em>';
    for (const p of car.paints) {
      const b = document.createElement('button');
      b.className = 'swatch-btn' + (p === sel.paint ? ' active' : '');
      b.style.background = p;
      b.title = p;
      b.addEventListener('click', () => cb.onPaint(p));
      this.el.swatches.append(b);
    }
  }

  // ───────────── HUD ─────────────

  setCameraLabel(label) {
    this.el.camLabel.textContent = label.replace(' Cam', '').replace(' View', '');
  }

  setMuted(m) {
    this.el.sound.textContent = m ? '🔇' : '🔊';
  }

  updateHud({ score, stars, starsTotal, missionsDone, missionsTotal, speedKmh, maxKmh, boost, boosting, airText, upsideDown }) {
    this.el.score.textContent = score.toLocaleString();
    this.el.stars.textContent = stars;
    this.el.starsTotal.textContent = `/${starsTotal}`;
    this.el.missions.textContent = missionsDone;
    this.el.missionsTotal.textContent = `/${missionsTotal}`;
    this.el.speed.textContent = Math.round(speedKmh);
    const frac = Math.min(1, speedKmh / maxKmh);
    this.el.gauge.style.strokeDashoffset = `${this.gaugeLen * (1 - frac)}`;
    this.el.gauge.style.stroke = boosting ? '#ef4444' : frac > 0.85 ? '#f97316' : '#fbbf24';
    this.el.boost.style.width = `${boost}%`;
    if (airText) {
      this.el.air.textContent = `✈ ${airText}`;
      this.el.air.classList.remove('hidden');
    } else this.el.air.classList.add('hidden');
    this.el.flipHint.classList.toggle('hidden', !upsideDown);
  }

  renderMissions(missions) {
    const list = this.el.missionsList;
    if (!this.missionRows.length) {
      list.innerHTML = '';
      for (const s of missions.state) {
        const li = document.createElement('li');
        li.className = 'mission';
        li.innerHTML = `<span class="mi">${s.def.icon}</span><b>${s.def.title}</b><span class="ml"></span><em>${s.def.desc}</em><div class="mbar"><div></div></div>`;
        list.append(li);
        this.missionRows.push({ li, label: li.querySelector('.ml'), bar: li.querySelector('.mbar div') });
      }
    }
    missions.state.forEach((s, i) => {
      const row = this.missionRows[i];
      row.li.classList.toggle('done', s.done);
      row.label.textContent = s.done ? '✔' : s.label;
      row.bar.style.width = `${Math.round(s.progress * 100)}%`;
    });
    this.el.missionsCount.textContent = `${missions.completed}/${missions.state.length}`;
  }

  stunt(title, points, color) {
    const d = document.createElement('div');
    d.className = 'stunt';
    d.style.background = color;
    d.innerHTML = `${title}${points ? `<small>+${points.toLocaleString()}</small>` : ''}`;
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 3) this.el.feed.lastChild.remove();
    setTimeout(() => d.remove(), 2400);
  }

  toast(title, sub) {
    const t = this.el.toast;
    t.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    t.classList.remove('hidden');
    t.style.animation = 'none';
    void t.offsetWidth;
    t.style.animation = '';
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  fadeHint() {
    setTimeout(() => this.el.hint.classList.add('fade'), 12000);
  }

  // ───────────── minimap ─────────────

  drawMinimap(room, carPos, carHeading, stars, extras) {
    const ctx = this.mapCtx;
    const W = this.el.minimap.width, H = this.el.minimap.height;
    const pad = 10;
    const sx = (W - pad * 2) / (ROOM.halfX * 2);
    const sz = (H - pad * 2) / (ROOM.halfZ * 2);
    const s = Math.min(sx, sz);
    const ox = W / 2, oz = H / 2;
    const X = (x) => ox + x * s;
    const Z = (z) => oz + z * s;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(176,122,74,0.35)';
    ctx.strokeStyle = 'rgba(226,232,240,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(X(-ROOM.halfX), Z(-ROOM.halfZ), ROOM.halfX * 2 * s, ROOM.halfZ * 2 * s);
    ctx.fill();
    ctx.stroke();
    for (const r of room.mapShapes) {
      ctx.fillStyle = r.color;
      ctx.globalAlpha = 0.75;
      if (r.type === 'circle') {
        ctx.beginPath();
        ctx.arc(X(r.x), Z(r.z), r.r * s, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(X(r.x - r.w / 2), Z(r.z - r.d / 2), r.w * s, r.d * s);
      }
    }
    ctx.globalAlpha = 1;
    // loop track
    ctx.strokeStyle = '#ff6a13';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(room.loop.x0), Z(5.25));
    ctx.lineTo(X(room.loop.x0), Z(room.loop.z0));
    ctx.lineTo(X(room.loop.x0 + room.loop.off), Z(room.loop.exitZ));
    ctx.lineTo(X(room.loop.x0 + room.loop.off), Z(1.0));
    ctx.stroke();
    // stars
    ctx.fillStyle = '#ffd23f';
    for (const st of stars) {
      ctx.beginPath();
      ctx.arc(X(st.base.x), Z(st.base.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (extras?.goal) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      const g = extras.goal;
      ctx.strokeRect(X(g.min.x), Z(g.min.z), (g.max.x - g.min.x) * s, (g.max.z - g.min.z) * s);
    }
    // car arrow
    ctx.save();
    ctx.translate(X(carPos.x), Z(carPos.z));
    ctx.rotate(-carHeading);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-6, -5);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 5);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}
