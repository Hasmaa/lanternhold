// Special ground: three marked tiles beside the road of every island but the first. Each island has one kind with one rule, so
// what stands on the good tiles is a decision of its own there.
//   GROUND_KINDS, GROUND_OF     the kinds, and which island has which (Hearthrock, where players learn, has none)
//   GROUNDS                     'c,r' -> kind, made with the map (placeGrounds, called by genMap)
//   this.grounds                [{ key, kind, def, c, r, x, y }]     groundAt(c, r)
//   this.tideHigh               Saltmarsh: the sandbanks are under water (td:tide { high })
//   highTide(w)                 whether wave w comes with high tide: 5, 8, 11 and so on. Fixed by the wave number, so the forecast can tell it.
//   erupts(w)                   Cinderpeak: whether the hot vents burst in wave w (the same waves). this.erupting while they do
//                               (td:erupt { on, grounds }); one burst: td:vent { o, reach, hit }
//   darkens(w)                  Hollow Throne: whether the lights go out as wave w starts (the same waves). It changes no rule: only
//                               the forecast and the picture (world3d/island_events.js) read it
//   groundWorth(type, c, r)     how much a tower gains there, for the demo and the test bot (1: nothing)
// t.flooded: stands under water and does not shoot. t.grown: waves it has stood on deep soil.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

globalThis.GROUND_KINDS = {
  tide: {
    name: 'Sandbank',
    many: 'Sandbanks',
    color: 0x7fd8e8,
    low: 0.5, // more damage while it is dry
    text: 'At low tide, a tower here does 50% more damage. At high tide it cannot shoot.',
  },
  vent: {
    name: 'Hot vent',
    many: 'Hot vents',
    color: 0xff8a3a,
    burn: 0.2, // of the tower's damage, per second
    hotter: 0.3, // more burn for a tower that burns already
    text: 'A tower here also sets foes on fire. In some waves the vents erupt and burn the foes near them.',
    every: 4200, // ms between two bursts of a vent in a wave of eruption
    reach: 2.1, // tiles
    blast: 0.05, // of a foe's full health, as fire
    scorch: 0.012, // and this much a second
    scorchMs: 2000,
  },
  soil: {
    name: 'Deep soil',
    many: 'Deep soil',
    color: 0xa8e06a,
    grow: 0.04,
    most: 10, // waves
    text: 'A tower here does 4% more damage after every wave, up to 40%.',
  },
  plinth: {
    name: 'Black stone',
    many: 'Black stones',
    color: 0xb89aff,
    alone: 0.35,
    text: 'While no other tower stands next to it, a tower here does 35% more damage and cannot be silenced.',
  },
};
globalThis.GROUND_OF = { saltmarsh: 'tide', cinderpeak: 'vent', thornwood: 'soil', throne: 'plinth' };
const GROUND_N = 3;

const groundWave = (kind, w) => GROUND_OF[Waves.biome] === kind && w > 3 && w % 3 === 2;
globalThis.highTide = (w) => groundWave('tide', w);
globalThis.erupts = (w) => groundWave('vent', w);
globalThis.darkens = (w) => groundWave('plinth', w);

// Three tiles that see a good deal of road, well apart, away from the gate and the keep. rnd is the map's own stream.
globalThis.placeGrounds = function placeGrounds(rnd, biome, map) {
  const kind = GROUND_OF[biome],
    out = new Map();
  if (!kind) return out;
  const lanes = map.path.lanes || [map.path],
    cells = new Set(lanes.flatMap((l) => [...l.cells])),
    ends = lanes.flatMap((l) => [l.points[0], l.points[l.points.length - 1]]),
    spots = [];
  for (let r = OFF_R; r < OFF_R + 10; r++)
    for (let c = OFF_C; c < OFF_C + 14; c++) {
      const key = c + ',' + r;
      if (cells.has(key) || map.blocks[key] || map.ruins.has(key)) continue;
      if (ends.some((p) => Math.hypot(p.x - c - 0.5, p.y - r - 0.5) < 2.3)) continue;
      let near = 0,
        side = false;
      for (let a = -3; a <= 3; a++)
        for (let b = -3; b <= 3; b++)
          if (cells.has(c + a + ',' + (r + b))) {
            if (Math.hypot(a, b) <= 2.7) near++;
            if (Math.abs(a) + Math.abs(b) === 1) side = true;
          }
      if (side) spots.push({ c, r, key, s: near + rnd() * 3 });
    }
  spots.sort((a, b) => b.s - a.s);
  for (let apart = 4; out.size < GROUND_N && apart > 1; apart -= 0.5)
    for (const s of spots) {
      if (out.size >= GROUND_N) break;
      if (![...out.values()].some((q) => Math.hypot(q.c - s.c, q.r - s.r) < apart)) out.set(s.key, s);
    }
  return new Map([...out.keys()].map((k) => [k, kind]));
};

Object.assign(IsoGame.prototype, {
  initGrounds() {
    this.grounds = [...GROUNDS].map(([key, kind]) => {
      const [c, r] = key.split(',').map(Number);
      return { key, kind, def: GROUND_KINDS[kind], c, r, x: c + 0.5, y: r + 0.5 };
    });
    this.tideHigh = false;
    this.erupting = 0; // the wave
    if (!this.grounds.length) return;
    this.listen('td:waveStart', ({ wave }) => {
      this.setTide(highTide(wave));
      this.setEruption(erupts(wave) ? wave : 0);
    });
    this.listen('td:waveClear', () => {
      this.setTide(false);
      this.setEruption(0);
      this.growOnSoil();
    });
    this.listen('td:build', ({ t }) => {
      if (this.tideHigh) this.setTide(true, true);
      else if (this.groundAt(t.c, t.r)) this.refreshHud();
    });
  },
  groundAt(c, r) {
    return this.grounds && this.grounds.length ? this.grounds.find((o) => o.c === c && o.r === r) || null : null;
  },

  // ---------- the tide ----------
  setTide(high, again) {
    if (high === this.tideHigh && !again) return;
    const was = this.tideHigh;
    this.tideHigh = high;
    for (const t of this.towers) {
      const o = this.groundAt(t.c, t.r);
      if (o && o.kind === 'tide') {
        t.flooded = high;
        this.refreshEff(t);
      }
    }
    if (was !== high) this.events.emit('td:tide', { high, grounds: this.grounds });
  },
  // The next wave from w on that floods the sandbanks (or, with erupts, in which the vents burst), or 0.
  nextFlood(w = this.wave + (this.waveActive ? 0 : 1), is = highTide) {
    for (let i = w; i < w + 5 && i <= TOTAL_WAVES; i++) if (is(i)) return i;
    return 0;
  },

  // ---------- the vents ----------
  // They burst one after another for as long as the wave lasts, also those with a tower on them.
  setEruption(w) {
    if (w === this.erupting) return;
    this.erupting = w;
    this.events.emit('td:erupt', { on: !!w, grounds: this.grounds });
    if (!w) return;
    const d = GROUND_KINDS.vent;
    this.grounds.forEach((o, i) => {
      const burst = () => {
        if (this.over || this.erupting !== w) return;
        this.ventBurst(o);
        this.defer(d.every, burst);
      };
      this.defer(1500 + (d.every / this.grounds.length) * i, burst);
    });
  },
  ventBurst(o) {
    const d = o.def;
    let hit = 0;
    for (const e of this.enemies.slice()) {
      if (e.travel < 0 || !this.canHit(null, e) || Math.hypot(e.x - o.x, e.y - o.y) > d.reach) continue;
      hit++;
      this.damageEnemy(e, e.maxHp * d.blast, 'fire', { direct: true });
      this.applyBurn(e, e.maxHp * d.scorch, d.scorchMs);
    }
    this.events.emit('td:vent', { o, reach: d.reach, hit });
  },

  // ---------- deep soil ----------
  growOnSoil() {
    for (const o of this.grounds) {
      const t = o.kind === 'soil' && this.towerAt(o.c, o.r);
      if (!t || t.key === 'beacon' || (t.grown || 0) >= o.def.most) continue;
      t.grown = (t.grown || 0) + 1;
      this.refreshEff(t);
      this.events.emit('td:grow', { t, o, n: t.grown });
    }
  },

  // ---------- what a tower gets ----------
  loneAt(c, r) {
    return !this.towers.some((o) => (o.c !== c || o.r !== r) && Math.abs(o.c - c) <= 1 && Math.abs(o.r - r) <= 1);
  },
  // Called by effectiveStats.
  groundStats(s, t) {
    const o = this.groundAt(t.c, t.r);
    if (!o) return;
    const d = o.def;
    if (o.kind === 'tide') {
      if (!this.tideHigh) boonLift(s, 1 + d.low);
    } else if (o.kind === 'soil') boonLift(s, 1 + d.grow * Math.min(d.most, t.grown || 0));
    else if (o.kind === 'plinth') {
      if (this.loneAt(t.c, t.r)) {
        boonLift(s, 1 + d.alone);
        s.steadfast = true; // silenceTower: no hex, and not the King's darkness either
      }
    } else if (o.kind === 'vent' && s.damage > 0 && t.def.key !== 'beacon') {
      if (s.burnDps > 0) s.burnDps *= 1 + d.hotter;
      else {
        s.burnDps = Math.max(3, s.damage * d.burn);
        s.burnDur = 2000;
      }
      if (!s.aura2 && AURA_OF[t.def.type] !== 'fire') s.aura2 = 'fire';
    }
  },
  groundWorth(type, c, r) {
    const o = this.groundAt(c, r);
    if (!o) {
      // building right beside a plinth in use takes its strength away
      const by = (this.grounds || []).some(
        (q) => q.kind === 'plinth' && Math.abs(q.c - c) <= 1 && Math.abs(q.r - r) <= 1 && this.towerAt(q.c, q.r),
      );
      return by ? 0.7 : 1;
    }
    if (type === 'beacon') return 1;
    if (o.kind === 'plinth') return this.loneAt(c, r) ? 1.35 : 1;
    if (o.kind === 'vent') return 1.2;
    if (o.kind === 'soil') return 1 + 0.02 * Math.min(10, Math.max(0, Math.min(TOTAL_WAVES, 30) - this.wave));
    return 1.1;
  },

  // ---------- words ----------
  // What the ground at (c, r) does for this kind of tower (or for any, without one), in one or two short lines.
  groundText(o, type, t) {
    const d = o.def;
    if (type === 'beacon') return 'Does nothing for a Beacon';
    if (o.kind === 'tide') {
      if (this.tideHigh) return 'High tide: a tower here cannot shoot';
      const w = this.nextFlood();
      return `Low tide: 50% more damage${w ? `\nHigh tide in wave ${w}: cannot shoot` : ''}`;
    }
    if (o.kind === 'vent') {
      const w = this.nextFlood(undefined, erupts);
      return (
        (type && AURA_OF[TOWERS[type].type] === 'fire' ? 'Its fire burns 30% stronger' : 'Also sets foes on fire') +
        (this.erupting ? '\nErupting: burns every foe near it' : w ? `\nErupts in wave ${w}: burns foes near it` : '')
      );
    }
    if (o.kind === 'soil')
      return t
        ? `${Math.round(100 * d.grow * (t.grown || 0))}% more damage so far${(t.grown || 0) < d.most ? ', 4% more after this wave' : ''}`
        : '4% more damage after every wave, up to 40%';
    return this.loneAt(o.c, o.r)
      ? '35% more damage and no silence while it stands alone'
      : 'No bonus: a tower stands next to it';
  },
});
