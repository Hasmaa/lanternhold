// Bosses: who they are, their phases, and every spell they cast.
// A spell has a wind-up (td:bossCast { e, spell, x, y, ms, radius, targets }): the boss stands still and the place it will
// strike is fixed, so the player can see it coming. Then it lands (td:bossSpell { e, spell, x, y, radius, targets, fizzled }).
// A phase begins when his health falls to its share (td:bossPhase { e, phase, kind }), once each.
// Every boss has an answer: see `answer`. A wave's boss entry with lesser: true is a younger one that knows only phase 1.
'use strict';

// def: changes to ENEMIES.boss. phases[i]: { at: share of health, speed: x base, spells: { name: ms between casts } }.
globalThis.BOSSES = {
  warden: {
    name: 'The Warden',
    answer: 'His shield wall blocks arrows and shells. Fire, frost and lightning go straight through it.',
    towers: ['fire', 'lightning', 'frost'],
    def: { speed: 0.48, armor: 0.2, color: 0x4a4f63 },
    phases: [
      { at: 1, spells: { shieldwall: 13000 } },
      { at: 0.5, kind: 'summon', speed: 1.1, spells: { shieldwall: 14000, rally: 11000 } },
    ],
  },
  tidemother: {
    name: 'The Tidemother',
    answer: 'She heals in the rain unless she is burning. Keep fire on her, and spread your towers out.',
    towers: ['fire', 'archer', 'lightning'],
    def: { speed: 0.44, armor: 0.05, color: 0x2f6f8f, resist: { fire: 1, ice: 0.6 }, tide: 0.007 },
    phases: [
      { at: 1, spells: { flood: 10000 } },
      { at: 0.65, kind: 'rain', spells: { raincall: 1e9, flood: 9500, spawnlings: 15000 } },
      { at: 0.3, kind: 'enrage', speed: 1.15, spells: { flood: 6500, spawnlings: 13000 } },
    ],
  },
  kiln: {
    name: 'The Kiln Giant',
    answer: 'His armour stops most of the damage until frost cracks it. While chilled, he cannot repair it.',
    towers: ['frost', 'cannon', 'archer'],
    def: { speed: 0.4, armor: 0.65, color: 0x8a3a1c, resist: { fire: 0.35, ice: 1.2 }, slowResist: 0.35, cracks: true },
    phases: [
      { at: 1, spells: { eruption: 11000 } },
      { at: 0.55, kind: 'enrage', spells: { stoke: 12000, eruption: 9500 } },
    ],
  },
  briar: {
    name: 'The Briar Queen',
    answer: 'She roots towers and sends tar slimes. Use fire on both.',
    towers: ['fire', 'lightning', 'cannon'],
    def: { speed: 0.45, armor: 0.15, color: 0x3f6a34, resist: { fire: 1.3, nature: 0.4 } },
    phases: [
      { at: 1, spells: { entangle: 11000, brood: 17000 } },
      { at: 0.5, kind: 'summon', spells: { bramble: 16000, entangle: 9000, brood: 14000 } },
    ],
  },
  king: {
    name: 'The Hollow King',
    answer:
      'He silences towers. Spread them out, keep a Beacon among them, and have frost or fire near the road for his shades.',
    towers: ['beacon', 'fire', 'thorn'],
    def: { speed: 0.46, armor: 0.2, color: 0x1b1b1b, resist: { fire: 0.75, light: 1.5 } },
    phases: [
      { at: 1, spells: { darken: 10000, court: 18000 } },
      { at: 0.66, kind: 'summon', spells: { shroud: 13000, darken: 9500 } },
      { at: 0.33, kind: 'enrage', speed: 1.3, spells: { snuff: 13000, court: 15000, darken: 9000 } },
    ],
  },
};
const BOSS_REST = 2200; // the least time between the end of one spell and the start of the next
const BOSS_ENTRY = 1.5; // he walks this far before his first spell
const FIRST_CAST = 0.35; // a new spell is ready after this share of its interval

// Each spell: { name, ms: wind-up, radius, aim(g, e) -> { x, y, targets? }, land(g, e, c) }. c: { x, y, targets, radius }.
// land returning false means it fizzled.
const foeNear = (o, x, y, r) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) <= r * r;
const aimSelf = (g, e) => ({ x: e.x, y: e.y });
globalThis.BOSS_SPELLS = {
  shieldwall: {
    name: 'Shield Wall',
    text: 'Raises shields on every foe around him and calls three bearers.',
    ms: 1200,
    radius: 2.8,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies)
        if (o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) {
          const s = o.maxHp * (o === e ? 0.06 : 0.35);
          if (s > o.shield) {
            o.shield = s;
            o.shieldMax = Math.max(o.shieldMax, s);
          }
        }
      g.bossCall(e, 'shield', 3);
    },
  },
  rally: {
    name: 'Rally',
    text: 'Foes around him run for four seconds, and four runners answer his call.',
    ms: 1000,
    radius: 3.6,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies) if (o !== e && o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) g.hasten(o, 1.45, 4000);
      g.bossCall(e, 'runner', 4);
    },
  },
  flood: {
    name: 'Flood',
    text: 'A wave breaks over your towers and silences them. It puts out burning foes.',
    ms: 1500,
    radius: 1.8,
    aim: (g, e) => g.towerCluster(e, 4.6, 1.8),
    land(g, e, c) {
      for (const t of g.towers) if (foeNear(t, c.x, c.y, c.radius)) g.silenceTower(t, 3600, e, 'flood');
      for (const o of g.enemies)
        if (o !== e && foeNear(o, c.x, c.y, c.radius) && o.burns.length) {
          o.burns.length = 0;
          g.syncBurn(o);
        }
    },
  },
  raincall: {
    name: 'Raincall',
    text: 'The rain comes, and in the rain she mends.',
    ms: 1600,
    radius: 0,
    aim: aimSelf,
    land(g) {
      if (g.weather.kind !== 'rain' && g.weather.kind !== 'storm') g.changeWeather('rain');
    },
  },
  spawnlings: {
    name: 'Spray',
    text: 'Three Gloomwings rise from the spray.',
    ms: 1000,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      g.bossCall(e, 'flyer', 3);
    },
  },
  eruption: {
    name: 'Eruption',
    text: 'Fire bursts from the ground under the nearest towers and silences them.',
    ms: 1600,
    radius: 0.8,
    aim: (g, e) => g.nearTowers(e, 4.6, e.phaseNo > 0 ? 3 : 2),
    land(g, e, c) {
      for (const t of c.targets) if (g.towers.includes(t)) g.silenceTower(t, 3800, e, 'scorch');
    },
  },
  stoke: {
    name: 'Stoke',
    text: 'He repairs his armour and speeds up. He cannot do it while chilled.',
    ms: 1900,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.slowUntil > g.gameTime) {
        e.stunUntil = g.gameTime + 1400;
        return false;
      }
      e.crack = 0;
      g.hasten(e, 1.7, 5000);
      e.shield = Math.max(e.shield, e.maxHp * 0.06);
      e.shieldMax = Math.max(e.shieldMax, e.shield);
    },
  },
  entangle: {
    name: 'Entangle',
    text: 'Roots hold the three nearest towers.',
    ms: 1400,
    radius: 0.8,
    aim: (g, e) => g.nearTowers(e, 4.4, 3),
    land(g, e, c) {
      for (const t of c.targets) if (g.towers.includes(t)) g.silenceTower(t, 4200, e, 'root');
    },
  },
  brood: {
    name: 'Brood',
    text: 'She sends out two tar slimes.',
    ms: 1200,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      g.bossCall(e, 'splitter', 2, 0.4);
    },
  },
  bramble: {
    name: 'Bramble Mail',
    text: 'She grows a mail of thorns. Physical hits do half until it breaks.',
    ms: 1300,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.burn) return false;
      e.shield = Math.max(e.shield, e.maxHp * 0.12);
      e.shieldMax = Math.max(e.shieldMax, e.shield);
    },
  },
  darken: {
    name: 'Darken',
    text: 'He puts out the lights in one place. Towers there fall silent.',
    ms: 1700,
    radius: 2.1,
    aim: (g, e) => g.towerCluster(e, 5, 2.1),
    land(g, e, c) {
      for (const t of g.towers) if (foeNear(t, c.x, c.y, c.radius)) g.silenceTower(t, 4000, e, 'dark');
    },
  },
  court: {
    name: 'His Court',
    text: 'Old guards join him.',
    ms: 1200,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.phaseNo > 1) g.bossCall(e, 'swarm', 8);
      else {
        g.bossCall(e, 'shield', 2);
        g.bossCall(e, 'grunt', 3, 0.7);
      }
    },
  },
  shroud: {
    name: 'Shroud',
    text: 'Foes around him fade from sight, and three shades rise.',
    ms: 1500,
    radius: 3.2,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies)
        if (o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) o.hideUntil = g.gameTime + (o === e ? 3000 : 5500);
      g.bossCall(e, 'wraith', 3);
    },
  },
  snuff: {
    name: 'Snuff',
    text: 'Every tower on the island stops working for a moment, except those beside a Beacon.',
    ms: 3000,
    radius: 30,
    aim: aimSelf,
    land(g, e) {
      for (const t of g.towers) g.silenceTower(t, 2600, e, 'dark');
    },
  },
};

const bossDefs = {};
function bossDef(id) {
  const B = BOSSES[id];
  if (!B) return ENEMIES.boss;
  return bossDefs[id] || (bossDefs[id] = Object.assign({}, ENEMIES.boss, B.def));
}

Object.assign(IsoGame.prototype, {
  // One boss, one frame: his phase, the spell he is winding up or picks next, and what he does all the time.
  stepBoss(e, delta) {
    const B = BOSSES[e.boss.id] || BOSSES.warden,
      now = this.gameTime,
      frac = e.hp / e.maxHp;
    if (e.phaseNo === undefined) {
      e.phaseNo = 0;
      e.ready = {};
      e.restUntil = 0;
      e.crack = 0;
      this.learnSpells(e, B.phases[0]);
    }
    const next = B.phases[e.phaseNo + 1];
    if (next && !e.boss.lesser && frac <= next.at) this.enterPhase(e, next, e.phaseNo + 1);
    if (e.def.tide) this.stepTide(e, delta);
    if (e.def.cracks) {
      // chilled plates crack over 2.5 s, and heal over 7
      if (e.slowUntil > now) e.crack = Math.min(1, e.crack + delta / 2500);
      else if (e.crack > 0) e.crack = Math.max(0, e.crack - delta / 7000);
    }
    const c = e.cast;
    if (c) {
      if (now < c.at) return;
      e.cast = null;
      e.restUntil = now + BOSS_REST;
      const fizzled = BOSS_SPELLS[c.spell].land(this, e, c) === false;
      this.events.emit('td:bossSpell', {
        e,
        spell: c.spell,
        x: c.x,
        y: c.y,
        radius: c.radius,
        targets: c.targets,
        fizzled,
      });
      return;
    }
    if (e.travel < BOSS_ENTRY || now < e.restUntil || e.stunUntil > now) return;
    let pick = null;
    for (const s in e.ready) if (e.ready[s] <= now && (!pick || e.ready[s] < e.ready[pick])) pick = s;
    if (pick) this.castSpell(e, pick);
  },

  learnSpells(e, phase) {
    const old = e.ready;
    e.ready = {};
    for (const s in phase.spells)
      e.ready[s] = Math.min(
        old[s] ?? Infinity,
        this.gameTime + (phase.spells[s] > 1e8 ? 0 : phase.spells[s] * FIRST_CAST),
      );
  },

  enterPhase(e, phase, n) {
    e.phaseNo = n;
    if (phase.speed) e.speedMul = phase.speed;
    if (phase.kind === 'summon') e.summoned = true;
    if (phase.kind === 'enrage') e.enraged = true;
    this.learnSpells(e, phase);
    this.bossPhase(e, n + 1, phase.kind || '');
  },

  // Starts a wind-up. Where it will land is fixed now: this is the tell. With nothing to aim at he tries again soon.
  castSpell(e, id) {
    const s = BOSS_SPELLS[id],
      a = s.aim(this, e),
      phase = (BOSSES[e.boss.id] || BOSSES.warden).phases[e.phaseNo || 0],
      every = (phase && phase.spells[id]) || 10000;
    if (!e.ready) e.ready = {};
    e.ready[id] = this.gameTime + (a ? every * this.foeMods.castEvery : 1500);
    if (!a) return;
    const ms = s.ms * this.foeMods.windup;
    e.cast = {
      spell: id,
      x: a.x,
      y: a.y,
      targets: a.targets || null,
      radius: s.radius,
      from: this.gameTime,
      at: this.gameTime + ms,
    };
    e.holdUntil = Math.max(e.holdUntil, this.gameTime + ms);
    this.events.emit('td:bossCast', { e, spell: id, x: a.x, y: a.y, ms, radius: s.radius, targets: e.cast.targets });
  },

  // td:bossPhase { e, phase: 2 or 3, kind }. A small label is the fallback tell when nothing listens.
  bossPhase(e, phase, kind) {
    if (this.events.emit('td:bossPhase', { e, phase, kind })) return;
    const p = proj(e.x, e.y);
    this.floatText?.(
      p.sx,
      p.sy - 70,
      kind === 'summon' ? 'CALLS FOR HELP' : kind === 'rain' ? 'CALLS THE RAIN' : 'ENRAGED',
      '#ff8a6b',
    );
  },

  // The Tidemother mends in rain and storm; a burning one cannot. She pulses once a second (td:heal).
  stepTide(e, delta) {
    const k = this.weather.kind;
    if ((k !== 'rain' && k !== 'storm') || e.burn) {
      e.tideAcc = 0;
      return;
    }
    e.tideAcc = (e.tideAcc || 0) + delta;
    if (e.tideAcc < 1000) return;
    e.tideAcc -= 1000;
    const amount = Math.min(e.maxHp - e.hp, e.maxHp * e.def.tide);
    if (amount <= 0) return;
    e.hp += amount;
    this.events.emit('td:heal', { e, target: e, amount, amt: amount });
  },

  // ---------- what the spells use ----------
  // n foes of a type step out behind the boss, on his road.
  bossCall(e, type, n, back = 0) {
    for (let k = 0; k < n; k++) {
      const at = Math.max(0, e.travel - 0.35 - back - 0.28 * k),
        d = ENEMIES[type];
      // A flyer starts as far along its own line as he is along the road.
      const o = this.spawnEnemy(type, {
        travel: d.fly ? (at / this.laneOf(e).total) * roadLane(this.path, AIR_LANE + e.lane).total : at,
        lane: e.lane,
      });
      if (d.fly) {
        o.rise = { dx: e.x - o.x, dy: e.y - o.y, at: this.gameTime + 180 * k, ms: 2600 };
        this.stepRise(o);
      } // it rises where he stands and swings out to its line
    }
  },

  // A flyer a boss called up is on its way from him to its own line (e.rise).
  stepRise(o) {
    const r = o.rise,
      u = Math.max(0, (this.gameTime - r.at) / r.ms),
      k = 1 - u * u * (3 - 2 * u);
    if (u >= 1) {
      o.rise = null;
      return;
    }
    o.x += r.dx * k;
    o.y += r.dy * k;
  },

  hasten(e, mul, ms) {
    e.haste = e.hasteUntil > this.gameTime ? Math.max(e.haste, mul) : mul;
    e.hasteUntil = this.gameTime + ms;
  },

  // Where a circle of `radius` within `reach` of the boss covers the most towers, or null when none is that near.
  towerCluster(e, reach, radius) {
    let best = null,
      top = 0;
    for (const a of this.towers) {
      if (!foeNear(a, e.x, e.y, reach)) continue;
      let n = 0;
      for (const b of this.towers) if (foeNear(b, a.x, a.y, radius)) n++;
      n -= Math.hypot(a.x - e.x, a.y - e.y) * 0.01; // the nearer of two equal ones
      if (n > top) {
        top = n;
        best = a;
      }
    }
    return best && { x: best.x, y: best.y };
  },

  nearTowers(e, reach, n) {
    const l = this.towers
      .filter((t) => t.key !== 'beacon' && foeNear(t, e.x, e.y, reach))
      .sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))
      .slice(0, n);
    return l.length ? { x: l[0].x, y: l[0].y, targets: l } : null;
  },

  // The weather turns in the middle of a wave (td:weather { weather, key }).
  changeWeather(key) {
    this.weather = WEATHER[key] || WEATHER.clear;
    for (const t of this.towers) this.refreshEff(t);
    this.events.emit('td:weather', { weather: this.weather, key });
  },
});
