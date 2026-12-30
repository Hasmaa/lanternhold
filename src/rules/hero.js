// Wren, captain of the archers: the one figure on the island the player moves. Wren walks where they are sent, shoots at foes in
// reach while they stand still, and stops one ordinary foe at a time when they stand on the road.
//   this.hero           null, or { x, y, aim, hp, maxHp, level, helped, way, goal, foe, downUntil, fanCd, ... }
//   heroUp()            whether Wren is on the island and on their feet
//   heroGo(x, y)        sends Wren to that place, or to the nearest one they can reach (td:heroGo)
//   heroFan()           Arrow Fan: an arrow at every foe in reach at once (td:heroFan)
//   heroSave(), heroBack(s)   what a saved run keeps of Wren (saga.js); a run saved without them starts with Wren at the keep
// Wren is not a tower: beacons and tower upgrades do not change them. Weather does, as it does for towers, and so do the three
// gifts that name them: Extra Quiver, Cold Iron (through resistMul) and Warm Hands.
// Everything runs on the game clock and nothing is rolled, so a seed plays out the same as long as the orders are the same.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

globalThis.HERO = {
  name: 'Wren',
  speed: 2.7, // tiles a second
  range: 2.6,
  damage: 12,
  every: 700, // ms between two shots
  flight: 230,
  hp: 100,
  heal: 0.06, // share of the full health a second, once nothing has hurt them for `calm` ms
  calm: 2500,
  away: 12000, // ms from falling to coming back at the keep
  helped: 15, // foes Wren has hit and that fell, for each level
  levels: 10,
  gain: 0.2, // more damage and health for each level after the first
  hold: { r: 0.62, ms: 6000 }, // one foe on foot is stopped within r, for so long at most, and once each
  bite: { ms: 900, dmg: 9, perWave: 0.08 }, // what a held foe does to Wren, times the lives it costs
  shove: { ms: 1200, dmg: 32 }, // what a boss or a champion does who walks past Wren on the road
  fan: { name: 'Arrow Fan', cd: 20000, mul: 2.5, most: 10 },
};

Object.assign(IsoGame.prototype, {
  initHero() {
    const at = this.heroHome();
    this.hero = {
      x: at.x,
      y: at.y,
      aim: Math.PI / 2, // the way Wren looks, as t.aim of a tower
      hp: HERO.hp,
      maxHp: HERO.hp,
      level: 1,
      helped: 0,
      way: [], // the points still to walk, the last one is the goal
      moving: false,
      foe: null, // the foe being held
      target: null, // the foe shot at last
      cool: 0,
      shotAt: -1e9,
      hurtAt: -1e9,
      downAt: 0,
      downUntil: 0,
      backAt: -1e9,
      shoveAt: 0,
      fanCd: 0,
      dealt: 0, // damage done in this run
      fanAt: -1e9,
      here: true,
    };
    this.heroStrikes = false; // true while a blow of Wren's is worked out, for whoever listens to td:hit
    this.listen('td:kill', ({ e }) => {
      if (e.wren) this.heroHelped();
    });
    this.listen('td:build', () => this.heroMakeRoom());
  },

  heroUp() {
    const h = this.hero;
    return !!h && h.here && !h.downUntil;
  },
  heroDamage() {
    const wx = (this.weather && this.weather.dmg && this.weather.dmg.phys) || 1;
    let n = HERO.damage * (1 + HERO.gain * (this.hero.level - 1)) * wx;
    for (const b of this.boons) if (b.wren) n *= b.wren;
    return n;
  },
  heroRange() {
    return HERO.range * ((this.weather && this.weather.rangeMul) || 1);
  },

  // ---------- where Wren can walk ----------
  // Lawn, wild ground and road. Not water, rocks, trees, towers and old buildings, nor the last step into the gate and the keep.
  heroCan(c, r) {
    if (c < 0 || c >= MAP_C || r < 0 || r >= MAP_R || this.occupied[r][c]) return false;
    const key = c + ',' + r;
    if (BLOCKS[key] || RUINS.has(key)) return false;
    for (const L of this.path.lanes || [this.path]) {
      const a = L.points[0],
        b = L.points[L.points.length - 1];
      if (Math.hypot(a.x - c - 0.5, a.y - r - 0.5) < 1.2 || Math.hypot(b.x - c - 0.5, b.y - r - 0.5) < 1.2)
        return false;
    }
    return true;
  },
  heroOnRoad(x, y) {
    return this.path.cells.has(Math.floor(x) + ',' + Math.floor(y));
  },
  // A place beside the road, close to the keep.
  heroHome() {
    const p = this.posAt(this.path.total - 2.4);
    let best = null,
      top = 1e9;
    for (let r = 0; r < MAP_R; r++)
      for (let c = 0; c < MAP_C; c++) {
        if (!this.heroCan(c, r) || this.path.cells.has(c + ',' + r)) continue;
        // In front of the road, as the player sees it, rather than behind it; and a place that costs no room for a tower.
        const d = Math.hypot(c + 0.5 - p.x, r + 0.5 - p.y) - 0.02 * (c + r);
        if (d < top) {
          top = d;
          best = { x: c + 0.5, y: r + 0.5 };
        }
      }
    return best || p;
  },
  // The way from where Wren stands to (x, y): points to walk to, one after the other. A place nobody can stand on is taken as
  // the nearest one Wren can get to.
  heroWay(x, y) {
    const h = this.hero,
      N = MAP_C * MAP_R,
      dist = new Float64Array(N).fill(Infinity),
      from = new Int32Array(N).fill(-1),
      can = (c, r) => this.heroCan(c, r),
      s = Math.min(MAP_R - 1, Math.max(0, Math.floor(h.y))) * MAP_C + Math.min(MAP_C - 1, Math.max(0, Math.floor(h.x))),
      open = [s];
    dist[s] = 0;
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[k]]) k = i;
      const n = open[k];
      open[k] = open[open.length - 1];
      open.pop();
      const c = n % MAP_C,
        r = (n / MAP_C) | 0;
      for (let dc = -1; dc < 2; dc++)
        for (let dr = -1; dr < 2; dr++) {
          if ((!dc && !dr) || !can(c + dc, r + dr)) continue;
          if (dc && dr && !(can(c + dc, r) && can(c, r + dr))) continue; // no squeezing past a corner
          const m = (r + dr) * MAP_C + c + dc,
            d = dist[n] + (dc && dr ? Math.SQRT2 : 1);
          if (d >= dist[m] - 1e-9) continue;
          if (dist[m] === Infinity) open.push(m);
          dist[m] = d;
          from[m] = n;
        }
    }
    let goal = -1,
      top = Infinity;
    for (let n = 0; n < N; n++) {
      if (dist[n] === Infinity || (n === s && !can(n % MAP_C, (n / MAP_C) | 0))) continue;
      const c = n % MAP_C,
        r = (n / MAP_C) | 0,
        d = Math.hypot(Math.max(c - x, 0, x - c - 1), Math.max(r - y, 0, y - r - 1)) + dist[n] * 1e-4;
      if (d < top) {
        top = d;
        goal = n;
      }
    }
    if (goal < 0) return [];
    const inside = (v, at) => Math.min(at + 0.75, Math.max(at + 0.25, v)),
      cells = [];
    for (let n = goal; n !== s && n >= 0; n = from[n])
      cells.unshift({ x: (n % MAP_C) + 0.5, y: ((n / MAP_C) | 0) + 0.5 });
    const end = { x: inside(x, goal % MAP_C), y: inside(y, (goal / MAP_C) | 0) };
    if (cells.length) cells[cells.length - 1] = end;
    else cells.push(end);
    // Straight lines wherever nothing is in the way.
    const out = [];
    let at = { x: h.x, y: h.y },
      i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.heroSees(at, cells[j])) j--;
      out.push((at = cells[j]));
      i = j + 1;
    }
    return out;
  },
  // Whether Wren can walk straight from a to b, with room for the shoulders.
  heroSees(a, b) {
    const l = Math.hypot(b.x - a.x, b.y - a.y),
      n = Math.ceil(l / 0.12),
      ox = (-(b.y - a.y) / (l || 1)) * 0.22,
      oy = ((b.x - a.x) / (l || 1)) * 0.22;
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n,
        y = a.y + ((b.y - a.y) * i) / n;
      for (const k of [-1, 1]) if (!this.heroCan(Math.floor(x + k * ox), Math.floor(y + k * oy))) return false;
    }
    return true;
  },

  // ---------- orders ----------
  heroGo(x, y) {
    const h = this.hero;
    if (!this.heroUp() || this.over) return false;
    const way = this.heroWay(x, y);
    if (!way.length) return false;
    h.way = way;
    this.heroLetGo();
    const g = way[way.length - 1];
    this.events.emit('td:heroGo', { x: g.x, y: g.y, road: this.heroOnRoad(g.x, g.y) });
    return true;
  },
  // A tower was built where Wren stands or walks: they step aside, or look for another way.
  heroMakeRoom() {
    const h = this.hero;
    if (!h || h.downUntil) return;
    const goal = h.way[h.way.length - 1];
    if (goal) h.way = this.heroWay(goal.x, goal.y);
    else if (!this.heroCan(Math.floor(h.x), Math.floor(h.y))) h.way = this.heroWay(h.x, h.y);
  },
  heroLetGo() {
    this.hero.foe = null;
  },

  // Foes in reach that Wren can see, the nearest to the keep first.
  heroFoes() {
    const h = this.hero,
      R = this.heroRange(),
      out = [];
    for (const e of this.enemies)
      if (
        this.canHit(null, e) &&
        !(e.veiled > HIDDEN_AT && !(e.revealUntil > this.gameTime)) &&
        Math.hypot(e.x - h.x, e.y - h.y) <= R
      )
        out.push(e);
    const left = (e) => (e.back ? -1 : this.laneOf(e).total - e.travel); // a thief on its way out comes first
    return out.sort((a, b) => left(a) - left(b) || a.id - b.id);
  },
  heroShoot(e, mul = 1, i = 0) {
    const h = this.hero,
      melee = e === h.foe, // with the sword: no arrow flies
      ms = melee ? 120 : HERO.flight + i * 35,
      dmg = this.heroDamage() * mul,
      x0 = h.x,
      y0 = h.y,
      est = dmg * this.resistMul(e, 'phys');
    e.pendingDmg = (e.pendingDmg || 0) + est; // towers do not waste a shot on a foe this arrow kills
    this.events.emit('td:heroShot', { h, e, ms, melee, fan: mul > 1, i });
    this.defer(ms, () => {
      e.pendingDmg = Math.max(0, (e.pendingDmg || 0) - est);
      if (!this.canHit(null, e)) return;
      this.events.emit('td:heroHit', { h, e, melee, fan: mul > 1 });
      const a = proj(x0, y0),
        b = proj(e.x, e.y);
      e.wren = true;
      this.heroStrikes = true;
      try {
        const dir = Math.atan2(b.sy - a.sy, b.sx - a.sx),
          hit = this.damageEnemy(e, dmg, 'phys', { direct: true, dir });
        h.dealt += hit.dealt;
        if (hit.killed) e.byWren = true;
      } finally {
        this.heroStrikes = false;
      }
    });
  },
  heroFan() {
    const h = this.hero;
    if (!this.heroUp() || this.over || h.fanCd > 0) return false;
    const list = this.heroFoes().slice(0, HERO.fan.most);
    if (!list.length) return false;
    h.fanCd = HERO.fan.cd;
    h.fanAt = this.gameTime;
    h.aim = Math.atan2(list[0].y - h.y, list[0].x - h.x);
    h.cool = Math.max(h.cool, 450);
    list.forEach((e, i) => this.heroShoot(e, HERO.fan.mul, i));
    this.events.emit('td:heroFan', { h, n: list.length });
    return true;
  },

  // ---------- strength ----------
  heroFit(level) {
    const h = this.hero;
    h.level = level;
    h.maxHp = Math.round(HERO.hp * (1 + HERO.gain * (level - 1)));
  },
  heroHelped() {
    const h = this.hero,
      level = Math.min(HERO.levels, 1 + Math.floor(++h.helped / HERO.helped));
    if (level <= h.level) return;
    this.heroFit(level);
    if (!h.downUntil) h.hp = h.maxHp;
    this.events.emit('td:heroLevel', { h, level });
  },
  heroHurt(dmg, e) {
    const h = this.hero;
    h.hp -= dmg;
    h.hurtAt = this.gameTime;
    if (h.hp > 0) return;
    h.hp = 0;
    h.way = [];
    h.moving = false;
    h.downAt = this.gameTime;
    h.downUntil = this.gameTime + HERO.away;
    this.heroLetGo();
    this.events.emit('td:heroDown', { h, e, ms: HERO.away });
  },

  // ---------- every frame ----------
  stepHero(delta) {
    const h = this.hero;
    if (!h || !(delta > 0)) return;
    const now = this.gameTime;
    // In the very first run Wren introduces themself after the first wave (saga.js), and joins in from then on.
    const here = !(this.firstRun && (this.wave < 1 || (this.wave === 1 && this.waveActive)));
    if (here !== h.here) {
      h.here = here;
      h.backAt = now;
      if (here) this.events.emit('td:heroUp', { h, first: true });
    }
    if (!here) return;
    h.fanCd = Math.max(0, h.fanCd - delta);
    if (h.downUntil) {
      if (now < h.downUntil) return;
      const at = this.heroHome();
      h.x = at.x;
      h.y = at.y;
      h.hp = h.maxHp;
      h.downUntil = 0;
      h.backAt = now;
      h.aim = Math.PI / 2;
      this.events.emit('td:heroUp', { h, first: false });
    }
    if (h.hp < h.maxHp && now - h.hurtAt > HERO.calm)
      h.hp = Math.min(h.maxHp, h.hp + (h.maxHp * HERO.heal * delta) / 1000);
    this.heroWalk(delta);
    if (!h.moving) this.heroHold(now, delta);
    this.heroShoved(now);
    if (h.downUntil) return;
    h.cool = Math.max(0, h.cool - delta);
    if (h.moving || h.cool > 0) return;
    let e = h.foe;
    if (!e) e = this.heroFoes().find((q) => (q.pendingDmg || 0) < q.hp) || null;
    if (!e) return;
    h.cool = HERO.every;
    h.shotAt = now;
    h.target = e;
    h.aim = Math.atan2(e.y - h.y, e.x - h.x);
    this.heroShoot(e);
    if (e !== h.foe && this.hasBoon('extraQuiver')) {
      const o = this.heroFoes().find((q) => q !== e);
      if (o) this.heroShoot(o, 1, 1);
    }
  },
  heroWalk(delta) {
    const h = this.hero;
    let left = (HERO.speed * delta) / 1000;
    h.moving = h.way.length > 0;
    while (h.way.length && left > 0) {
      const p = h.way[0],
        dx = p.x - h.x,
        dy = p.y - h.y,
        d = Math.hypot(dx, dy);
      if (d > 1e-6) h.aim = Math.atan2(dy, dx);
      if (d > left) {
        h.x += (dx / d) * left;
        h.y += (dy / d) * left;
        return;
      }
      h.x = p.x;
      h.y = p.y;
      left -= d;
      h.way.shift();
    }
  },
  // Whether this foe can be stopped at all: on foot, on the road, and neither a boss nor a champion.
  heroHolds(e) {
    return this.onRoad(e) && !this.heroYields(e) && !(e.wrenHeld > HERO.hold.ms);
  },
  heroYields(e) {
    return e.type === 'boss' || !!e.boss || !!e.elite;
  },
  heroHold(now, delta) {
    const h = this.hero;
    let e = h.foe;
    if (e && (!this.heroHolds(e) || Math.hypot(e.x - h.x, e.y - h.y) > HERO.hold.r + 0.25)) e = h.foe = null;
    if (!e && this.heroOnRoad(h.x, h.y)) {
      let best = HERO.hold.r;
      for (const q of this.enemies) {
        if (!this.heroHolds(q)) continue;
        const d = Math.hypot(q.x - h.x, q.y - h.y);
        if (d < best) {
          best = d;
          e = q;
        }
      }
      if (e) {
        h.foe = e;
        h.biteAt = now + HERO.bite.ms * 0.6;
        this.events.emit('td:heroHold', { h, e });
      }
    }
    if (!e) return;
    e.wrenHeld = (e.wrenHeld || 0) + delta;
    e.holdUntil = Math.max(e.holdUntil, now + 2 * delta + 40); // it stands still until the next look, whatever the frame rate
    if (now < h.biteAt) return;
    h.biteAt = now + HERO.bite.ms;
    this.events.emit('td:heroBite', { h, e });
    this.heroHurt(HERO.bite.dmg * (e.lives || 1) * (1 + HERO.bite.perWave * Math.max(0, this.depth() - 1)), e);
  },
  // Bosses and champions cannot be stopped. They push whoever stands in their way.
  heroShoved(now) {
    const h = this.hero;
    if (h.downUntil || h.moving || now < h.shoveAt || !this.heroOnRoad(h.x, h.y)) return;
    for (const e of this.enemies) {
      if (!this.heroYields(e) || !this.onRoad(e) || Math.hypot(e.x - h.x, e.y - h.y) > 0.8) continue;
      h.shoveAt = now + HERO.shove.ms;
      this.events.emit('td:heroBite', { h, e });
      this.heroHurt(HERO.shove.dmg * (1 + HERO.bite.perWave * Math.max(0, this.depth() - 1)), e);
      return;
    }
  },

  // ---------- saved runs ----------
  heroSave() {
    const h = this.hero;
    if (!h) return null;
    const at = h.way.length ? h.way[h.way.length - 1] : h;
    return { x: at.x, y: at.y, n: h.helped, cd: Math.round(h.fanCd) };
  },
  heroBack(s) {
    const h = this.hero,
      num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    if (!h || !s || typeof s !== 'object') return;
    h.helped = Math.floor(num(s.n));
    this.heroFit(Math.min(HERO.levels, 1 + Math.floor(h.helped / HERO.helped)));
    h.hp = h.maxHp;
    h.fanCd = Math.min(HERO.fan.cd, num(s.cd));
    h.way = [];
    h.foe = null;
    if (this.heroCan(Math.floor(num(s.x)), Math.floor(num(s.y)))) {
      h.x = s.x;
      h.y = s.y;
    } else {
      const at = this.heroHome();
      h.x = at.x;
      h.y = at.y;
    }
  },
});
