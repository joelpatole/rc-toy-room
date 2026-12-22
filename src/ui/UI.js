import { CATEGORIES, CARS, carsByCategory } from '../vehicles/carCatalog.js';
import { DIFFICULTIES, raceSpec } from '../race/Race.js';
import { CREDITS, CREDITS_NOTE } from './credits.js';

const $ = (id) => document.getElementById(id);
const SUFFIX = ['st', 'nd', 'rd'];
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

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
      clue: $('clue'), race: $('race'), results: $('results'), countdown: $('countdown'), wrongWay: $('wrong-way'),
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
    if (screen !== 'hud' && screen !== 'pause') this.hideResults();
    for (const s of ['loading', 'garage', 'hud', 'pause']) this.el[s].classList.toggle('hidden', s !== screen && !(screen === 'pause' && s === 'hud'));
  }

  // ───────────── garage ─────────────

  /**
   * @param {{category:string, carId:string, paint:string}} sel
   * @param {{onCategory, onCar, onPaint, onDrive}} cb
   */
  buildGarage(sel, levels, cb) {
    this.garageCb = cb;
    this.levels = levels;
    const lastOf = {}; // the map to return to when switching between Explore and Race
    for (const b of $('mode-tabs').children) {
      b.addEventListener('click', () => {
        const mode = b.dataset.mode;
        const now = levels.find((L) => L.id === this.sel.level);
        if (now.kind === mode) return;
        lastOf[now.kind] = now.id;
        cb.onLevel(lastOf[mode] ?? levels.find((L) => L.kind === mode).id);
      });
    }
    for (const [id, d] of Object.entries(DIFFICULTIES)) {
      const b = document.createElement('button');
      b.className = 'tab';
      b.dataset.diff = id;
      b.textContent = d.label;
      b.addEventListener('click', () => cb.onDifficulty(id));
      $('diff-tabs').append(b);
    }
    const lt = $('level-tabs');
    lt.innerHTML = '';
    for (const L of levels) {
      const b = document.createElement('button');
      b.className = 'tab level';
      b.dataset.level = L.id;
      b.dataset.kind = L.kind;
      b.textContent = `${L.icon ?? ''} ${L.label}`;
      b.addEventListener('click', () => cb.onLevel(L.id));
      lt.append(b);
    }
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
    this.sel = sel;
    const level = this.levels.find((L) => L.id === sel.level);
    for (const t of $('mode-tabs').children) t.classList.toggle('active', t.dataset.mode === level.kind);
    for (const t of $('diff-tabs').children) t.classList.toggle('active', t.dataset.diff === sel.difficulty);
    $('diff-tabs').classList.toggle('hidden', level.kind !== 'race');
    $('level-blurb').textContent = level.blurb;
    $('btn-drive').firstChild.textContent = level.kind === 'race' ? 'Race ' : 'Drive ';
    const cat = CATEGORIES.find((c) => c.id === sel.category);
    for (const t of this.el.tabs.children) t.classList.toggle('active', t.dataset.cat === sel.category);
    for (const t of $('level-tabs').children) {
      t.classList.toggle('active', t.dataset.level === sel.level);
      t.classList.toggle('hidden', t.dataset.kind !== level.kind);
    }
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
      `<div class="stat"><span>${level.kind === 'race' ? 'Race speed' : 'Real speed'}</span><b style="grid-column: 2 / 4; color:#f8fafc">${Math.round((level.kind === 'race' ? raceSpec(car) : car).physics.maxSpeed * 3.6)} km/h · ${car.physics.mass.toFixed(2)} kg</b></div>`;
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

  resetMissions() {
    this.missionRows = [];
    this.el.missionsList.innerHTML = '';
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

  // ───────────── treasure hunt ─────────────

  /** Show the panels that belong to this kind of map. */
  setMode(kind) {
    document.body.classList.toggle('mode-race', kind === 'race');
    this.el.clue.classList.toggle('hidden', kind === 'race');
    this.clueKey = null;
    this.el.feed.innerHTML = '';
    this.el.toast.classList.add('hidden');
    this.hideRace();
  }

  updateClue(hunt) {
    const key = `${hunt.version}|${hunt.found}`;
    if (key !== this.clueKey) {
      this.clueKey = key;
      const d = hunt.current;
      this.el.clue.classList.toggle('done', hunt.done);
      $('clue-count').textContent = `${hunt.index}/${hunt.total}`;
      $('clue-more').classList.toggle('hidden', hunt.done || !hunt.hints);
      if (hunt.done) {
        $('clue-name').textContent = 'All treasures found!';
        $('clue-text').textContent = 'The magpies are already hiding new ones. Ready for another round?';
        $('clue-img').removeAttribute('src');
        $('clue-hint').innerHTML = 'New hunt <kbd>H</kbd>';
        $('clue-hint').disabled = false;
        $('clue-value').textContent = '';
        $('heat-label').textContent = '';
        $('heat-fill').style.width = '0';
      } else {
        $('clue-img').src = hunt.thumbs[d.model];
        $('clue-img').alt = d.name;
        $('clue-name').textContent = d.name;
        $('clue-text').textContent = `“${d.hint}”`;
        $('clue-more').textContent = hunt.hints > 1 ? `👉 ${d.more} Circled on the minimap.` : `👉 ${d.more}`;
        $('clue-hint').innerHTML = ['Hint −300 <kbd>H</kbd>', 'Show area −300 <kbd>H</kbd>', 'No more hints'][hunt.hints];
        $('clue-hint').disabled = hunt.hints >= 2;
      }
    }
    if (hunt.done) return;
    const [, label, color] = hunt.heatLabel;
    $('heat-fill').style.width = `${Math.round(hunt.heat * 100)}%`;
    $('heat-fill').style.background = color;
    if (this.heatText !== label || !$('heat-label').textContent) {
      this.heatText = label;
      $('heat-label').textContent = label;
      $('heat-label').style.color = color;
    }
    $('clue-value').textContent = `+${hunt.value.toLocaleString()}`;
  }

  // ───────────── racing ─────────────

  countdown(text) {
    const c = this.el.countdown;
    c.textContent = text;
    c.classList.remove('hidden');
    c.classList.toggle('go', !/^\d$/.test(text));
    c.style.animation = 'none';
    void c.offsetWidth;
    c.style.animation = '';
    clearTimeout(this.countTimer);
    this.countTimer = setTimeout(() => c.classList.add('hidden'), 1000);
  }

  showRace(race) {
    this.hideResults();
    this.el.race.classList.remove('hidden');
    this.raceTick = 0;
    const list = $('race-list');
    list.innerHTML = '';
    this.raceRows = new Map(race.racers.map((r) => {
      const li = document.createElement('li');
      li.innerHTML = `<i style="background:${r.racer.color}"></i><span>${r.racer.name}</span><em></em>`;
      li.classList.toggle('me', r.isPlayer);
      list.append(li);
      return [r, li];
    }));
  }

  hideRace() {
    this.el.race.classList.add('hidden');
    this.el.wrongWay.classList.add('hidden');
    this.el.countdown.classList.add('hidden');
    this.hideResults();
  }

  updateRace(race, dt) {
    $('race-time').textContent = clock(race.player.finished ? race.player.finishTime : race.time);
    this.el.wrongWay.classList.toggle('hidden', !(race.player.wrongWay > 0.8) || race.player.finished);
    this.raceTick -= dt;
    if (this.raceTick > 0) return;
    this.raceTick = 0.2;
    const me = race.player;
    $('race-place').textContent = me.place;
    $('race-suffix').textContent = SUFFIX[me.place - 1] ?? 'th';
    $('race-of').textContent = `/${race.racers.length}`;
    $('race-lap').textContent = `${Math.min(race.laps, me.lap + 1)}/${race.laps}`;
    $('race-best').textContent = me.best < 999 ? `${me.best.toFixed(2)}` : '—';
    if (this.resultsOpen) this.renderResults(race);
    race.standings.forEach((r, i) => {
      const li = this.raceRows.get(r);
      li.style.transform = `translateY(${i * 24}px)`;
      const gap = (r.progress - me.progress) * race.track.step;
      li.lastChild.textContent = r.finished ? clock(r.finishTime) : r === me ? '' : `${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(0)} m`;
    });
  }

  get resultsOpen() {
    return !this.el.results.classList.contains('hidden');
  }

  hideResults() {
    this.el.results.classList.add('hidden');
  }

  showResults(race, { prize, record, newRecord }) {
    const me = race.player;
    $('r-title').textContent = me.place === 1 ? '🏆 You won!' : me.place <= 3 ? `${['', '🥈 Second', '🥉 Third'][me.place - 1]} place!` : `You finished ${me.place}${SUFFIX[me.place - 1] ?? 'th'}`;
    $('r-sub').textContent = `+${prize.toLocaleString()} points · best lap ${me.best.toFixed(2)} s${newRecord ? ' · new track record!' : ` · record ${record.toFixed(2)} s`}`;
    this.renderResults(race);
    this.el.results.classList.remove('hidden');
  }

  /** Rivals keep racing behind the results card, so their times fill in live. */
  renderResults(race) {
    $('r-table').innerHTML = race.standings.map((r, i) =>
      `<tr class="${r.isPlayer ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${r.racer.color}"></i>${r.racer.name}</td><td>${r.finished ? clock(r.finishTime) : 'still racing'}</td></tr>`).join('');
  }

  // ───────────── minimap ─────────────

  drawMinimap(level, carPos, carHeading, stars, hunt = null) {
    const ctx = this.mapCtx;
    const W = this.el.minimap.width, H = this.el.minimap.height;
    const B = level.bounds;
    const pad = 10;
    const s = Math.min((W - pad * 2) / (B.maxX - B.minX), (H - pad * 2) / (B.maxZ - B.minZ));
    const ox = W / 2 - ((B.minX + B.maxX) / 2) * s, oz = H / 2 - ((B.minZ + B.maxZ) / 2) * s;
    const X = (x) => ox + x * s;
    const Z = (z) => oz + z * s;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = level.mapFloor ?? 'rgba(176,122,74,0.35)';
    ctx.strokeStyle = 'rgba(226,232,240,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(X(B.minX), Z(B.minZ), (B.maxX - B.minX) * s, (B.maxZ - B.minZ) * s);
    ctx.fill();
    ctx.stroke();
    for (const r of level.mapShapes) {
      ctx.fillStyle = r.color;
      ctx.globalAlpha = r.alpha ?? 0.75;
      if (r.type === 'circle') {
        ctx.beginPath();
        ctx.arc(X(r.x), Z(r.z), r.r * s, 0, Math.PI * 2);
        ctx.fill();
      } else if (r.type === 'poly') {
        ctx.beginPath();
        for (const [x, z] of r.pts) ctx.lineTo(X(x), Z(z));
        ctx.fill();
      } else {
        ctx.fillRect(X(r.x - r.w / 2), Z(r.z - r.d / 2), r.w * s, r.d * s);
      }
    }
    ctx.globalAlpha = 1;
    level.drawMap?.(ctx, X, Z, s);
    // stars
    ctx.fillStyle = '#ffd23f';
    for (const st of stars) {
      ctx.beginPath();
      ctx.arc(X(st.base.x), Z(st.base.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // search area bought with the second hint
    if (hunt && !hunt.done && hunt.hints >= 2) {
      const c = hunt.circle, pulse = 0.5 + Math.sin(performance.now() / 250) * 0.25;
      ctx.beginPath();
      ctx.arc(X(c.x), Z(c.z), Math.max(9, c.r * s), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(34,211,238,${pulse * 0.6})`;
      ctx.strokeStyle = '#22d3ee';
      ctx.fill();
      ctx.stroke();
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
