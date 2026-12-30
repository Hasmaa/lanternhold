// Rules: elemental auras and reactions, burn stacks, slows and stuns, fusion, the damage readout, ability numbers,
// the run's seeded random stream and the combat test hooks. Owner: ws/combat-depth. See docs/CONTRACT.md.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// ---------- reactions ----------
// A direct hit leaves its element's aura on the enemy for AURA_MS. A hit of a different element on an aura reacts
// (at most once per REACT_CD per enemy), consumes that aura and leaves none of its own.
globalThis.REACTIONS = {
  melt: {
    name: 'Melt',
    color: 0xffb070,
    mul: 1.5,
    text: 'Fire on a chilled foe: the hit does x1.5, and the chill is gone.',
  },
  superconduct: {
    name: 'Superconduct',
    color: 0xb8a6ff,
    mul: 1,
    ms: 4000,
    armor: 0.25,
    text: 'Frost and lightning on one foe: everything does 25% more damage to it for 4 s.',
  },
  overload: {
    name: 'Overload',
    color: 0xffd34d,
    mul: 1,
    radius: 0.9,
    text: 'Fire and lightning on one foe: an explosion that also hits the foes around it.',
  },
  shatter: {
    name: 'Shatter',
    color: 0xdff6ff,
    mul: 1.6,
    text: 'An arrow or shell on a foe chilled by Shatterfrost does x1.6.',
  },
  wildfire: {
    name: 'Wildfire',
    color: 0xb8e04a,
    mul: 1,
    radius: 1.1,
    text: 'Fire on a poisoned foe: all the poison does its damage at once, and the fire spreads to foes close by.',
  },
  photosynth: {
    name: 'Photosynth',
    color: 0xd8f58a,
    mul: 1,
    rootMs: 500,
    text: 'Light on a foe held by roots: they hurt it and hold it a little longer.',
  },
  prism: {
    name: 'Prism',
    color: 0xfff0c8,
    mul: 1,
    radius: 1.8,
    targets: 3,
    text: 'Light on a chilled foe: the ray splits and hits three more foes close by.',
  },
};
const AURA_MS = 3000,
  REACT_CD = 300;
const AURA_LABEL = { fire: 'fire', ice: 'frost', shock: 'shock', poison: 'poison', light: 'light' };
// For the aura a hit carries: which held aura it reacts with, and the reaction, in priority order.
const REACT_WITH = {
  fire: [
    ['ice', 'melt'],
    ['shock', 'overload'],
    ['poison', 'wildfire'],
  ],
  ice: [
    ['fire', 'melt'],
    ['shock', 'superconduct'],
  ],
  shock: [
    ['ice', 'superconduct'],
    ['fire', 'overload'],
  ],
  light: [['ice', 'prism']], // and photosynth, which needs a rooted foe rather than an aura
};
const WILDFIRE_MIN = 3; // poison stacks a foe must carry before fire sets them off
if (typeof ELEM_NOTE !== 'undefined') {
  ELEM_NOTE.thorn ??= 'poison and roots';
  ELEM_NOTE.beacon ??= 'helps its neighbours';
}
const BURN_TICK = 250,
  POISON_TICK = 250,
  FIELD_TICK = 200,
  POOL_CAP = 12,
  POOLS_PER_TOWER = 3;

// One options object for every damage-over-time tick, so burns and poison allocate nothing.
const DOT_HIT = {
  src: null,
  tick: true,
  to(t) {
    this.src = t;
    return this;
  },
};

// Theoretical damage per second of a tower against n grouped enemies (1 = a single target), counting crits, extra
// arrows, splash, chains, its own burn stack and its fusion special. Reactions and armour are left out.
globalThis.towerDps = function towerDps(t, n = 1) {
  const s = t.eff || computeStats(t.def, t.nodes || []);
  const rate = 1000 / s.cooldown;
  const hit = s.damage * (s.crit ? 1 + s.crit.chance * (s.crit.mult - 1) : 1);
  let per = hit;
  if (s.multishot > 1) per += hit * s.multiDmg * (Math.min(n, s.multishot) - 1);
  if (s.splash > 0) per += hit * s.splashPct * (n - 1);
  if (s.pierce > 0) per += hit * 0.7 * Math.min(s.pierce, n - 1);
  if (s.chain > 0) {
    let f = 1;
    for (let i = 1; i <= Math.min(s.chain, n - 1); i++) {
      f *= s.chainFalloff;
      per += hit * f;
    }
  }
  let dps = per * rate;
  if (s.burnDps > 0) dps += s.burnDps * Math.min(n, s.multishot || 1);
  if (s.plasma) dps += s.plasma.dps * Math.min(n - 1, s.chain);
  if (s.steam) dps += s.steam.dps * n;
  if (s.rain) dps += hit * s.rain.mul * n * Math.min(1, s.rain.ms / (s.cooldown * s.rain.every));
  if (s.sky) dps += ((hit * s.sky.mul * (1 + 0.5 * (n - 1))) / s.sky.every) * rate;
  if (s.breath) dps += hit * s.breath.pct * (n - 1) * rate;
  if (s.bounce) dps += per * rate * (s.bounceMul + (s.bounce > 1 ? s.bounceMul * s.bounceMul : 0));
  if (s.mine) dps += (s.damage * s.mine.mul * n * 1000) / s.mine.every;
  if (s.whiteout) dps += s.damage * s.whiteout.mul * n;
  if (s.wire) dps += ((s.wire.dps * s.damage) / 18) * s.wire.n * 0.6 * n;
  if (s.beam) dps += ((s.beam.dps * s.damage) / 5) * (s.beam.lock ? 2.5 : 0.25 * n);
  if (s.stoke) dps *= 1 + s.stoke.per * s.stoke.max * 0.7;
  if (s.poison > 0)
    dps += s.poisonDps * Math.min(FULL_POISON, 1 + (s.poison * s.poisonDur) / s.cooldown / 2) * Math.min(n, 2);
  if (s.pool) dps += s.pool.dps * n * Math.min(1, s.pool.ms / s.cooldown);
  return dps;
};

const BURST_REACH = 4; // how many others one Nightshade burst splashes
const BURST_REST = 2500; // ms before Nightshade can burst on the same foe again, however many Thorns feed it
Object.assign(IsoGame.prototype, {
  // Sets up the rules for a run: the seeded random stream, combat state, the weather plan and the test hooks.
  initRules() {
    const seed = this.mapSeed >>> 0 || 1;
    this.rng = makeRng(seed ^ 0x9e3779b9);
    this.shots = [];
    this.pools = [];
    this.shotSeq = 0;
    this.enemySeq = 0;
    this.killsThisWave = 0;
    this.leaksThisWave = 0;
    this.ending = false;
    this.finalBossDeathAt = undefined;
    this.wordsTold = {};
    this.words = [];
    this.wordAt = -1e9; // reaction names shown (fx.js)
    Object.assign(this.runStats, {
      kills: 0,
      leaks: 0,
      reactions: { melt: 0, superconduct: 0, overload: 0, shatter: 0, wildfire: 0, photosynth: 0, prism: 0 },
      fusions: 0,
    });
    this.initFields();
    this.initBoons();
    this.initRuins(); // after the boons: they reset the costs
    this.initGrounds();
    this.initDares();
    this.initSurprises();
    this.initRoad();
    this.initAbilities();
    this.listen('td:kill', this.onKillRules);
    this.listen('td:waveClear', this.onClearRules);
    this.weatherPlan = rollWeatherPlan(makeRng(seed ^ 0x5ea5), this.seasonBase || 0);
    Waves.plan = this.weatherPlan;
    this.weather = WEATHER.clear;
    // Burning pools and steam cones: a ground layer under the units, and an air layer for flames and puffs.
    this.combatGround = this.add.graphics().setDepth(-60);
    this.combatAir = this.add.graphics().setDepth(297);
    this.combatDrawn = false;
    this.listen('postupdate', this.drawCombat);
    this.applyRuleHooks();
  },

  // ?wave=N starts at wave N (with a fair purse), ?gold=N sets the purse, ?fuse=a+b builds and fuses a pair,
  // ?defend spends a fair purse on a mixed defence. They apply on the first frame, after any autoplay setup in create().
  applyRuleHooks() {
    const q = typeof location !== 'undefined' ? location.search || '' : '';
    if (!q) return;
    const num = (k) => {
      const m = new RegExp('[?&]' + k + '=(\\d+)').exec(q);
      return m ? Number(m[1]) : null;
    };
    const w = num('wave'),
      gold = num('gold'),
      fuse = /[?&]fuse=(\w+)\+(\w+)/.exec(q),
      defend = /[?&]defend\b/.test(q);
    if (w && w > 1) {
      this.wave = Math.min(TOTAL_WAVES, w) - 1;
      this.gold = this.parGold(w);
      this.onWaveSeason?.(this.wave + 1); // [ws/terrain-diorama] paint the season of the wave about to start
    }
    if (gold !== null) this.gold = gold;
    if (gold === null && !fuse && !defend && !(w > 1)) return;
    let done = false;
    this.listen('update', () => {
      if (done) return;
      done = true;
      if (fuse) this.hookFuse(fuse[1], fuse[2]);
      if (defend) this.hookDefend(this.parGold(Math.max(2, w || 1)));
      if (gold !== null) this.gold = gold;
      else if (w > 1 && !defend) this.gold = Math.max(this.gold, Math.round(this.parGold(w) * 0.25));
      this.refreshHud?.();
    });
  },

  // A fair purse for starting at wave w: the gold an average player has earned by then.
  parGold(w) {
    return Math.round(150 + 95 * (w - 1) + 9 * (w - 1) * (w - 1));
  },

  // Test hook: builds a pair of towers next to the road, buys R on both and fuses b into a.
  hookFuse(ka, kb) {
    if (!TOWERS[ka] || !TOWERS[kb] || ka === kb) return;
    const spots = [];
    for (let r = 0; r < MAP_R; r++)
      for (let c = 0; c < MAP_C - 1; c++) {
        if (!this.canPlace(c, r) || !this.canPlace(c + 1, r)) continue;
        spots.push({ c, r, d: this.pathDistance(c + 0.5, r + 0.5) + this.pathDistance(c + 1.5, r + 0.5) });
      }
    spots.sort((p, q) => p.d - q.d);
    const s = spots[0];
    if (!s || !mergeDef(ka, kb)) return;
    const keep = this.gold;
    this.gold = 100000;
    const a = this.buildTower(ka, s.c, s.r),
      b = this.buildTower(kb, s.c + 1, s.r);
    if (a && b) {
      const prev = this.selTower;
      for (const t of [a, b]) {
        this.selTower = t;
        this.purchaseId('R');
      }
      this.mergeTowers(a, b);
      this.selTower = prev && this.towers.includes(prev) ? prev : a;
    }
    this.gold = keep;
  },

  // Test hook: spends `purse` on towers of every kind, each with R, on the free tiles that see the most road.
  hookDefend(purse) {
    const order = ['archer', 'frost', 'cannon', 'fire', 'lightning', 'archer', 'cannon', 'frost'];
    const pts = [];
    (this.path.lanes || [this.path]).forEach((road, l) => {
      for (let d = 0; d < road.total; d += 0.5) pts.push(this.posAt(d, l));
    });
    const spots = [];
    for (let r = 0; r < MAP_R; r++)
      for (let c = 0; c < MAP_C; c++) {
        if (!this.canPlace(c, r)) continue;
        let cover = 0;
        for (const p of pts) if (Math.hypot(p.x - c - 0.5, p.y - r - 0.5) <= 2.7) cover++;
        if (cover) spots.push({ c, r, cover });
      }
    spots.sort((a, b) => b.cover - a.cover);
    this.gold = Math.max(this.gold, purse);
    let i = 0;
    for (const s of spots) {
      const def = TOWERS[order[i % order.length]];
      if (this.gold < def.cost + nodeCost(def, 'R')) break;
      if (!this.canPlace(s.c, s.r)) continue;
      const t = this.buildTower(def.key, s.c, s.r);
      if (!t) continue;
      this.selTower = t;
      this.purchaseId('R');
      i++;
    }
    this.selTower = null;
  },

  // Distance in tiles from (x, y) to the nearest point of the road.
  pathDistance(x, y) {
    let best = Infinity;
    for (const { points: pts } of this.path.lanes || [this.path])
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i].x,
          ay = pts[i].y,
          bx = pts[i + 1].x,
          by = pts[i + 1].y;
        const dx = bx - ax,
          dy = by - ay,
          L = dx * dx + dy * dy || 1;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        const d = Math.hypot(x - ax - dx * u, y - ay - dy * u);
        if (d < best) best = d;
      }
    return best;
  },

  // ---------- damage modifiers ----------
  // What an enemy lets through of `type` damage: armour (physical only, lowered by Superconduct), elemental
  // resists, and the shield, which halves physical hits while it holds.
  resistMul(e, type) {
    const d = e.def;
    let armor = type === 'phys' ? d.armor || 0 : 0;
    if (e.scUntil > this.gameTime) armor -= REACTIONS.superconduct.armor;
    let m = 1 - armor;
    if (d.resist && d.resist[type] !== undefined) m *= d.resist[type];
    if (e.shield > 0 && type === 'phys') m *= 0.5;
    // What towers have done to it: cracked armour, the archer's mark, blight, and the boons that prey on weakened foes.
    const now = this.gameTime,
      M = this.mods;
    if (type === 'phys') {
      if (e.dentUntil > now) m *= 1 + e.dent;
      if (M.coldIron && e.slowUntil > now) m *= 1 + M.coldIron;
    }
    if (e.markUntil > now) m *= e.markMul;
    const ps = e.poison;
    if (ps && ps.blight && ps.stacks) m *= 1 + ps.blight * Math.min(ps.stacks, FULL_POISON);
    if (e.unlit) m *= SURPRISE.dark.mul; // a night wave, surprises.js
    if (M.midwinter) m *= 1 + (e.stunUntil > now || e.rootUntil > now ? M.midwinter : 0);
    return m * this.foeMul(e, type); // [foes-rules] banners, affixes, boss armour, twists
  },

  // Auras and reactions for one direct hit of `type`. Returns the reaction kind, or null. A hit that reacts consumes
  // the aura it met and leaves none; any other hit leaves its own aura and the fused tower's second aura (opts.aura2).
  react(e, type, opts) {
    const now = this.gameTime;
    const au = e.auras || (e.auras = { fire: 0, ice: 0, shock: 0 });
    let kind = null;
    if (now - (e.reactAt ?? -1e9) >= REACT_CD) {
      if (type === 'phys') {
        if (e.shatterUntil > now && e.slowUntil > now) {
          kind = 'shatter';
          e.shatterUntil = 0;
        }
      } else {
        const list = REACT_WITH[AURA_OF[type]];
        if (type === 'light' && e.rootUntil > now) kind = 'photosynth';
        else if (list)
          for (let i = 0; i < list.length; i++) {
            if (
              !(au[list[i][0]] > now) ||
              (list[i][1] === 'wildfire' && !(e.poison && e.poison.stacks >= WILDFIRE_MIN))
            )
              continue;
            kind = list[i][1];
            au[list[i][0]] = 0;
            break;
          }
      }
    }
    if (kind) {
      e.reactAt = now;
      if (kind === 'superconduct') e.scUntil = now + REACTIONS.superconduct.ms;
      else if (kind === 'melt') {
        e.slowUntil = 0;
        e.slowFactor = 1;
        e.shatterUntil = 0;
      }
      return kind;
    }
    const own = AURA_OF[type];
    if (own) au[own] = now + AURA_MS;
    if (opts && opts.aura2) au[opts.aura2] = now + AURA_MS;
    return null;
  },

  // A reaction landed: count it, tell everyone (td:reaction), and do its area part (Overload).
  // If nothing renders reactions yet (no td:reaction listener), a small label floats up as the readable tell.
  afterReaction(e, kind, type, src) {
    this.runStats.reactions[kind] = (this.runStats.reactions[kind] || 0) + 1;
    const p = proj(e.x, e.y);
    const heard = this.events.emit('td:reaction', { e, kind, x: e.x, y: e.y, sx: p.sx, sy: p.sy, elem: type, src });
    if (!heard) this.reactionTell(e, kind, p);
    if (this.mods.reactBurst && e.hp > 0) {
      const more = GIFT.react.base + GIFT.react.wave * this.depth();
      this.asGift('alchemistsHour', () => this.damageEnemy(e, more, type, { src, reactionHit: true }));
    }
    if (kind === 'wildfire') this.wildfire(e, src);
    else if (kind === 'photosynth') {
      this.rootEnemy(e, REACTIONS.photosynth.rootMs, src);
      this.damageEnemy(e, 14 + 4 * this.depth(), 'nature', { src, reactionHit: true });
    } else if (kind === 'prism') this.prism(e, src);
    if (kind === 'overload') {
      const R = REACTIONS.overload.radius,
        dmg = 20 + 4 * this.depth();
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (!this.canHit(null, o)) continue;
        if (Math.hypot(o.x - e.x, o.y - e.y) <= R) this.damageEnemy(o, dmg, 'fire', { src, reactionHit: true });
      }
    }
  },

  // Wildfire: the poison left on a foe burns off in one flash (half as much again), and foes close by catch fire.
  wildfire(e, src) {
    const ps = e.poison;
    if (!ps || !ps.stacks) return;
    // ps.own: Everburning makes it last for hours, but only what a dose holds goes off.
    const left = ps.stacks * ps.dps * Math.max(0.5, (ps.own - this.gameTime) / 1000) * 1.5,
      R = REACTIONS.wildfire.radius;
    const burn = 4 + this.depth();
    ps.stacks = 0;
    this.applyBurn(e, burn, 2000, false, src);
    if (e.hp > 0) this.damageEnemy(e, left, 'fire', { src, reactionHit: true });
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || o.hp <= 0 || o.leaked || o.travel < 0) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) <= R) this.applyBurn(o, burn, 2000, false, src);
    }
  },

  // Prism: the ray splits to the three nearest foes in reach.
  prism(e, src) {
    const spec = REACTIONS.prism,
      dmg = 12 + 3 * this.depth(),
      a = proj(e.x, e.y);
    let n = 0;
    for (let i = 0; i < this.enemies.length && n < spec.targets; i++) {
      const o = this.enemies[i];
      if (o === e || o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) > spec.radius) continue;
      n++;
      const b = proj(o.x, o.y);
      this.zapFx?.(spec.color, a.sx, a.sy - 12, b.sx, b.sy - 10, true);
      this.damageEnemy(o, dmg, 'light', { src, reactionHit: true });
    }
  },

  // The reaction's name over the foe. How many may show, and for how long, is reactionWord's business (fx.js).
  reactionTell(e, kind, p) {
    const r = REACTIONS[kind],
      // Over a boss each word shows once in 4 seconds and beside him, also when it belongs to a foe at his feet: his face
      // and the medal over it stay free.
      lord = this.enemies.find((o) => {
        if (!o.boss || o.hp <= 0) return false;
        const dy = p.sy - projY(o.x, o.y);
        return o === e || (Math.abs(p.sx - projX(o.x, o.y)) < o.def.r * 2 + 24 && dy > -100 && dy < 30);
      });
    let x = p.sx,
      y = p.sy - e.def.r * 2 - 16;
    if (lord) {
      const told = lord.words || (lord.words = {});
      if (this.gameTime - (told[kind] ?? -1e9) < 4000) return;
      told[kind] = this.gameTime;
      lord.wordSide = -(lord.wordSide || 1);
      const off = lord.def.r * 2 + 50,
        view = this.cameras?.main?.worldView;
      x = projX(lord.x, lord.y);
      if (view && view.width && x + off + 50 > view.x + view.width)
        lord.wordSide = -1; // not cut off by the edge of the screen
      else if (view && view.width && x - off - 50 < view.x) lord.wordSide = 1;
      x += lord.wordSide * off;
      y = projY(lord.x, lord.y) - 34;
    }
    this.reactionWord?.(x, y, r.name.toUpperCase(), '#' + r.color.toString(16).padStart(6, '0'), kind);
  },

  // ---------- status effects ----------
  // A slow keeps the strongest factor; an equal one extends it. The boss shrugs off part of the strength.
  // A Shatterfrost tower also marks the enemy, so the next physical hit shatters.
  applySlow(e, t, factor, dur) {
    if (e.hp <= 0 || factor <= 0) return;
    const now = this.gameTime;
    const f = factor * (1 - (e.def.slowResist || 0));
    const nf = 1 - f;
    dur *= this.mods.slowDur;
    if (t) e.slowBy = t;
    if (!(e.slowUntil > now)) {
      e.slowFactor = nf;
      e.slowUntil = now + dur;
    } else if (nf < e.slowFactor - 1e-6) {
      e.slowFactor = nf;
      e.slowUntil = Math.max(e.slowUntil, now + dur);
    } else if (nf <= e.slowFactor + 1e-6) e.slowUntil = Math.max(e.slowUntil, now + dur);
    if (t && t.eff && t.eff.shatter) e.shatterUntil = e.slowUntil;
  },

  // A stun (or freeze) for ms; the boss shrugs off most of its length. Like roots, each one within 6 s of the last holds a
  // shorter time, so that no number of towers can hold a foe for good. full: this one does not shrink (the Frost Nova).
  stunEnemy(e, ms, full = false) {
    const now = this.gameTime,
      n = now < e.stunAgain ? (e.stunN || 0) + 1 : 0,
      d = (ms * (1 - (e.def.stunResist || 0))) / (full ? 1 : 1 + 0.4 * n);
    if (!(d > 0) || now + d <= (e.stunUntil || 0)) return;
    e.stunN = n;
    e.stunAgain = now + 6000;
    e.stunUntil = now + d;
  },

  // A freeze that a foe can only suffer now and then (Shatter Shell blasts, Winterbloom), so packs are never held for good.
  chillOver(e, ms) {
    if (e.hp <= 0 || e.chillAt > this.gameTime) return;
    e.chillAt = this.gameTime + 4000;
    this.stunEnemy(e, ms);
    e.auras.ice = this.gameTime + AURA_MS;
  },

  // Roots hold a walking foe where it stands, but do not stop it from acting. Each root within 6 s of the last holds a
  // shorter time; bosses shrug off most of it, like a stun, and nothing in the air or under the ground can be rooted.
  rootEnemy(e, ms, src = null) {
    if (e.hp <= 0 || e.def.fly || e.under) return;
    const now = this.gameTime;
    e.rootN = now < e.rootAgain ? (e.rootN || 0) + 1 : 0;
    e.rootAgain = now + 6000;
    const d = (ms * (1 - (e.def.stunResist || 0)) * this.mods.rootDur) / (1 + 0.4 * e.rootN);
    if (!(now + d > (e.rootUntil || 0))) return;
    e.rootUntil = now + d;
    if (this.mods.rootDur > 1) this.giftDid('deepRoots');
    if (src) e.slowBy = src;
    this.events.emit('td:root', { e, ms: d });
  },

  // Roots e, and with a radius everyone around it.
  rootAround(t, e, ms, r) {
    this.rootEnemy(e, ms, t);
    if (!(r > 0)) return;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o !== e && this.onRoad(o) && (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) <= r * r)
        this.rootEnemy(o, ms * 0.8, t);
    }
  },

  // Poison is one pool of stacks per enemy, ten at most (boons may raise it). Every new stack renews the whole pool, and
  // the strongest thorn sets its strength. e.poison: { stacks, dps (each), until, src, blight }.
  applyPoison(e, n, dps, dur, src = null) {
    if (e.hp <= 0 || !(dps > 0)) return;
    const now = this.gameTime,
      p = e.poison || (e.poison = { stacks: 0, dps: 0, until: 0, src: null, blight: 0 });
    if (!(p.until > now) || !p.stacks) {
      p.stacks = 0;
      p.dps = 0;
      p.blight = 0;
      p.gift = this.giftNow; // begun by a gift: the damage of these doses is its doing
      p.lent = n;
    }
    const cap = this.mods.poisonCap,
      s = src && src.eff;
    p.stacks = Math.min(cap, p.stacks + n);
    p.dps = Math.max(p.dps, dps);
    p.until = Math.max(p.until, now + dur * this.mods.dotDur);
    p.own = Math.max(p.own || 0, now + dur); // how long it would last without Everburning
    p.src = src;
    if (s && s.blight) p.blight = Math.max(p.blight, s.blight);
    if (e.auras) e.auras.poison = p.until;
    this.events.emit('td:poison', { e, stacks: p.stacks, src });
    if (s && s.burstPoison && p.stacks >= Math.min(cap, FULL_POISON) && !(e.burstAt > now)) {
      e.burstAt = now + BURST_REST;
      this.burstPoison(e, src);
    }
  },

  // Nightshade: a full load of poison goes off at once, on the foe and half as hard on those beside it.
  burstPoison(e, src) {
    const p = e.poison,
      b = src.eff.burstPoison,
      dmg = p.stacks * p.dps * 5 * b.mul,
      c = proj(e.x, e.y);
    p.stacks = 0;
    this.events.emit('td:field', { kind: 'nightshade', phase: 'burst', x: e.x, y: e.y, r: b.r, t: src, f: null });
    this.addShock?.(c.sx, c.sy - 6, 0x8fd06a, Math.round(b.r * TW * 0.8), 360);
    this.burst?.(c.sx, c.sy - 10, 0xb48cff, 12, 2, 'spark');
    this.damageEnemy(e, dmg, 'nature', { src });
    for (let i = 0, n = 0; i < this.enemies.length && n < BURST_REACH; i++) {
      const o = this.enemies[i];
      if (o === e || o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
      if ((o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) <= b.r * b.r) {
        n++;
        this.damageEnemy(o, dmg * 0.5, 'nature', { src });
      }
    }
  },

  // The archer's mark: everything that hits a marked foe hits harder. The stronger mark wins; an equal one is renewed.
  markEnemy(e, t, left = 0) {
    const m = t.eff.mark,
      now = this.gameTime;
    if (!m || e.hp <= 0) return;
    if (e.markUntil > now && e.markMul > m.mul) return;
    e.markMul = m.mul;
    e.markUntil = now + (left || m.ms);
    e.markBy = t;
  },

  // Burns stack once per source tower, up to three stacks an enemy. A full enemy swaps its weakest stack for a
  // stronger one. e.burns holds the stacks; e.burn is their sum { dps, until, spread, stacks } for readers.
  applyBurn(e, dps, dur, spread = false, src = null, ramp = 0) {
    if (e.hp <= 0 || !(dps > 0) || !(dur > 0)) return;
    const own = this.gameTime + dur,
      gift = this.giftNow;
    dur *= this.mods.dotDur;
    spread = !!spread || this.mods.emberWind;
    const now = this.gameTime,
      until = now + dur;
    const list = e.burns || (e.burns = []);
    let slot = null;
    for (let i = 0; i < list.length; i++)
      if (list[i].src === src) {
        slot = list[i];
        break;
      }
    if (slot) {
      if (dps > slot.dps) slot.dps = dps;
      if (until > slot.until) slot.until = until;
      slot.spread = slot.spread || !!spread;
      slot.ramp = ramp;
      if (own > slot.own) slot.own = own;
      if (!gift) slot.gift = null;
    } else if (list.length < this.mods.burnStacks) {
      list.push({ src, dps, until, spread: !!spread, ramp, from: now, own, gift });
    } else {
      let weak = list[0];
      for (let i = 1; i < list.length; i++)
        if (list[i].dps * (list[i].until - now) < weak.dps * (weak.until - now)) weak = list[i];
      if (dps * dur > weak.dps * (weak.until - now)) {
        weak.src = src;
        weak.dps = dps;
        weak.until = until;
        weak.spread = !!spread;
        weak.ramp = ramp;
        weak.from = now;
        weak.own = own;
        weak.gift = gift;
      }
    }
    this.syncBurn(e);
    if (this.mods.tinder && list.length > 1 && !(e.tinderAt > now)) this.tinderBlast(e, src);
  },

  // Dry Tinder: the fires of two towers meet on a foe and go up at once, on it and on everyone close by.
  tinderBlast(e, src) {
    const T = GIFT.tinder,
      dmg = e.burn.dps * this.mods.tinder,
      { x, y } = e;
    e.tinderAt = this.gameTime + T.rest;
    this.events.emit('td:field', { kind: 'tinder', phase: 'burst', x, y, r: T.r, t: src, f: null });
    this.asGift('dryTinder', () => {
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
        if ((o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) <= T.r * T.r) this.damageEnemy(o, dmg, 'fire', { src });
      }
    });
    this.giftDid('dryTinder');
  },

  syncBurn(e) {
    const list = e.burns;
    if (!list || !list.length) {
      e.burn = null;
      return;
    }
    let dps = 0,
      until = 0,
      spread = false;
    for (let i = 0; i < list.length; i++) {
      dps += list[i].dps;
      if (list[i].until > until) until = list[i].until;
      spread = spread || list[i].spread;
    }
    const b = e.burn || (e.burn = { dps: 0, until: 0, spread: false, stacks: 0 });
    b.dps = dps;
    b.until = until;
    b.spread = spread;
    b.stacks = list.length;
  },

  // Deals the burn stacks' damage every BURN_TICK ms, each stack credited to its tower; expired stacks drop.
  // A growing burn (Undying Flame: ramp) gains that share of itself every second, up to three times its strength.
  // Runs once a frame for every live enemy, so it also ticks poison and slides a pushed enemy back.
  tickBurns(e, delta) {
    if (e.pushLeft > 0) {
      const k = Math.min(e.pushLeft, delta * 0.006);
      e.travel = e.back ? Math.min(e.walkedTo, e.travel + k) : Math.max(0.1, e.travel - k); // away from where it wants to go
      e.pushLeft -= k;
    }
    if (e.poison) this.tickPoison(e, delta);
    const list = e.burns;
    if (!list || !list.length) return;
    e.burnAcc = (e.burnAcc || 0) + delta;
    if (e.burnAcc < BURN_TICK) return;
    const span = e.burnAcc,
      now = this.gameTime,
      from = now - span;
    e.burnAcc = 0;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const ms = Math.min(span, b.until - from);
      if (ms > 0 && e.hp > 0) {
        this.giftNow = b.gift || (now > b.own ? 'everburning' : null);
        this.damageEnemy(
          e,
          (b.dps * (b.ramp ? Math.min(3, 1 + (b.ramp * (now - b.from)) / 1000) : 1) * ms) / 1000,
          'fire',
          DOT_HIT.to(b.src),
        );
        this.giftNow = null;
      }
      if (b.until > now) list[w++] = b;
    }
    list.length = w;
    this.syncBurn(e);
  },

  tickPoison(e, delta) {
    const p = e.poison,
      now = this.gameTime;
    if (!p.stacks) return;
    p.acc = (p.acc || 0) + delta;
    if (p.acc < POISON_TICK) return;
    const ms = Math.min(p.acc, p.until - (now - p.acc));
    p.acc = 0;
    if (ms > 0 && e.hp > 0) {
      if (p.gift) {
        this.giftNow = p.gift;
        this.giftPart = Math.min(1, p.lent / p.stacks);
      } else if (now > p.own) this.giftNow = 'everburning';
      this.damageEnemy(e, (p.stacks * p.dps * ms) / 1000, 'nature', DOT_HIT.to(p.src));
      this.giftNow = null;
      this.giftPart = 1;
    }
    if (now >= p.until) p.stacks = 0;
  },

  // ---------- what a kill sets off ----------
  // Marks that leap on, sprouts, bursts of frost, seeds of fire and poison, tolls, and experience for the towers.
  onKillRules({ e, src, reward }) {
    const now = this.gameTime;
    this.gainXp(src, 1);
    if (e.slowBy !== src) this.gainXp(e.slowBy, 0.5);
    if (e.markUntil > now && e.markBy !== src) this.gainXp(e.markBy, 0.5);
    if (src && src.buffs) for (const b of src.buffs.from) this.gainXp(b, 0.25);
    if (e.markUntil > now && e.markBy && e.markBy.eff.markLeap) {
      const o = this.nearestFoe(e, 2);
      if (o) this.markEnemy(o, e.markBy);
    }
    const ps = e.poison && e.poison.stacks ? e.poison : null,
      gr = ps && ps.src;
    if (gr && gr.eff.sprout && !e.def.fly && this.towers.includes(gr)) {
      const sp = gr.eff.sprout;
      let n = 0,
        old = null;
      for (let i = 0; i < this.fields.length; i++)
        if (this.fields[i].kind === 'sprout' && this.fields[i].t === gr) {
          n++;
          if (!old) old = this.fields[i];
        }
      if (n < sp.max || old.until - now < sp.ms * 0.3) {
        if (n >= sp.max) old.until = 0;
        this.addField('sprout', gr, e.x + (this.rng() - 0.5) * 0.5, e.y + (this.rng() - 0.5) * 0.5, sp.r, sp.ms).cool =
          400;
      }
    }
    const ice = e.frozenUntil > now ? e.frozenBy : null;
    if (ice && ice.eff.iceBurst) this.iceBurst(e, ice);
    const sc = e.scatterUntil > now ? e.scatterBy : null;
    if (sc)
      for (let i = 0, n = 0; i < this.enemies.length && n < 5; i++) {
        const o = this.enemies[i];
        if (o === e || o.hp <= 0 || o.leaked || o.travel < 0 || Math.hypot(o.x - e.x, o.y - e.y) > 1.8) continue;
        n++;
        this.applyPoison(o, ps ? Math.max(2, ps.stacks) : 1, sc.eff.poisonDps, sc.eff.poisonDur, sc);
        this.applyBurn(o, sc.eff.burnDps, sc.eff.burnDur, false, sc);
        o.scatterBy = sc;
        o.scatterUntil = now + 4000;
      }
    this.payToll(e, reward);
  },

  // Heart of Winter: a foe that falls while frozen bursts, and frost runs into those around it.
  iceBurst(e, t) {
    const b = t.eff.iceBurst,
      c = proj(e.x, e.y),
      dmg = Math.min(b.pct * e.maxHp, 12 * t.eff.damage);
    this.events.emit('td:field', { kind: 'iceburst', phase: 'burst', x: e.x, y: e.y, r: b.r, t, f: null });
    this.addShock?.(c.sx, c.sy, 0x9fe3ff, Math.round(b.r * TW * 0.8), 360);
    this.burst?.(c.sx, c.sy - 8, 0xdff6ff, 12, 2.4, 'shard');
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
      if ((o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) > b.r * b.r) continue;
      this.damageEnemy(o, dmg, 'ice', { src: t });
      this.chillOver(o, b.ms);
      if (o.stunUntil > this.gameTime) {
        o.frozenBy = t;
        o.frozenUntil = o.stunUntil;
      }
    }
  },

  nearestFoe(e, R) {
    let best = null,
      bd = R * R;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
      const d2 = (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y);
      if (d2 < bd) {
        bd = d2;
        best = o;
      }
    }
    return best;
  },

  // Gold from the rules: added to the purse and the run's earnings. Shares of a coin wait in goldAcc.
  addGold(n) {
    this.goldAcc = (this.goldAcc || 0) + n;
    const whole = Math.floor(this.goldAcc + 1e-9);
    if (whole <= 0) return 0;
    this.goldAcc -= whole;
    this.gold += whole;
    this.runStats.earned += whole;
    return whole;
  },

  // Toll Lamps: a foe that falls in a lamp's light pays a share more. The best lamp counts.
  payToll(e, reward) {
    let best = null;
    for (const t of this.towers) {
      const s = t.eff;
      if (
        s.toll > 0 &&
        (!best || s.toll > best.eff.toll) &&
        (e.x - t.x) * (e.x - t.x) + (e.y - t.y) * (e.y - t.y) <= s.reach * s.reach
      )
        best = t;
    }
    if (!best) return;
    const got = this.addGold(reward * best.eff.toll);
    best.goldMade = (best.goldMade || 0) + got;
  },

  // Beacons pay at the end of a wave: the Night Market a fixed sum each, Golden Hour one interest payment on the purse.
  onClearRules() {
    let paid = 0,
      best = null;
    for (const t of this.towers) {
      if (t.eff.market) {
        paid += t.eff.market;
        t.goldMade = (t.goldMade || 0) + t.eff.market;
      }
      if (t.eff.interest && (!best || t.eff.interest.max > best.eff.interest.max)) best = t;
    }
    if (best) {
      const i = best.eff.interest,
        sum = Math.min(i.max, Math.round(this.gold * i.pct));
      paid += sum;
      best.goldMade = (best.goldMade || 0) + sum;
    }
    if (paid) {
      this.addGold(paid);
      this.showMsg(`Your Beacons earned ${paid} gold`, 1500);
    }
  },

  // ---------- veterancy ----------
  // Kills (and half of those a tower only helped with) raise its rank, 0 to 3: more damage, then a little range. td:rank.
  gainXp(t, n) {
    if (!t || t.xp === undefined) return;
    t.xp += n * this.mods.xpMul;
    this.checkRank(t);
  },

  checkRank(t) {
    let r = t.rank;
    while (r < 3 && t.xp >= RANKS[r + 1].xp) r++;
    if (r === t.rank) return;
    t.rank = r;
    if (!this.towers.includes(t)) return;
    this.refreshBuffs();
    this.events.emit('td:rank', { t, rank: r });
    const p = proj(t.x, t.y);
    this.addShock?.(p.sx, p.sy - 20, 0xffd34d, 34, 420);
  },

  // ---------- fusion ----------
  // Whether b can fuse into a, and what it would make: { ok, cost, name, desc, reason, valid }. valid ignores gold.
  mergeInfo(a, b) {
    const cost = Math.round(MERGE_COST * COSTS.merge);
    const out = { ok: false, valid: false, cost, name: '', desc: '', reason: '' };
    if (!a || !b || a === b) {
      out.reason = 'Pick a neighbouring tower to fuse with';
      return out;
    }
    out.name = mergeName(a.key, b.key);
    out.desc = this.fusionText(a, b);
    if (a.key === b.key) out.reason = 'Fusion needs two different towers';
    else if (a.key === 'beacon' || b.key === 'beacon') out.reason = 'A Beacon cannot fuse';
    else if (a.carried || b.carried)
      out.reason = 'A Hauler has that tower'; // surprises.js
    else if (a.fused || b.fused) out.reason = 'A tower can fuse only once';
    else if (Math.abs(a.c - b.c) + Math.abs(a.r - b.r) !== 1) out.reason = 'Towers must share an edge to fuse';
    else if (!a.nodes.includes('R') || !b.nodes.includes('R')) out.reason = 'Both towers need their first upgrade';
    else out.valid = true;
    if (out.valid && this.gold < cost) out.reason = `Fusing costs ${cost} gold (${cost - this.gold} more needed)`;
    out.ok = out.valid && this.gold >= cost;
    return out;
  },

  // One sentence on what fusing b into a does.
  fusionText(a, b) {
    const md = mergeDef(a.key, b.key);
    const add = Math.round(this.mods.fuseShare * computeStats(b.def, b.nodes).damage);
    const aura = AURA_OF[b.def.type];
    let s = `${a.def.name} keeps its upgrades and gains +${add} damage`;
    s += aura ? `. Its hits also leave ${AURA_LABEL[aura]}` : '';
    if (b.def.type === 'fire' && a.def.type !== 'fire') s += ' and a small burn';
    if (b.def.type === 'ice' && a.def.type !== 'ice') s += ' and a light chill';
    if (b.def.type === 'nature' && a.def.type !== 'nature') s += ' and a drop of poison';
    s += '.';
    if (md && md.text) s += ' ' + md.text + '.';
    return s + ' ' + this.fusionLoss(b) + '.';
  },

  // What the player gives up: the second tower goes, and so does everything bought for it.
  fusionLoss(b) {
    const n = b.nodes.length;
    return `Uses up the ${b.def.name} tower and its ${n > 1 ? n + ' upgrades' : 'upgrade'}`;
  },

  canMerge(a, b) {
    return this.mergeInfo(a, b).valid;
  },

  // Fuses b into a (a is the primary). Emits td:merge before b's sprites are freed.
  mergeTowers(a, b) {
    const info = this.mergeInfo(a, b);
    if (!info.ok) {
      this.showMsg(info.reason, 1100, 'error');
      this.flashBad?.(b.c, b.r);
      return false;
    }
    this.gold -= info.cost;
    const md = mergeDef(a.key, b.key);
    a.fused = {
      with: b.key,
      name: info.name,
      elem: b.def.type,
      aura: AURA_OF[b.def.type] || null,
      addDmg: this.mods.fuseShare * computeStats(b.def, b.nodes).damage,
      special: (md && md.special) || null,
    };
    a.merge = { key: b.key, name: info.name, type: b.def.type }; // what the 3D models, effects and interface read
    a.spent += b.spent + info.cost; // the secondary's investment carries over into the primary's sell value
    a.dmgTotal = (a.dmgTotal || 0) + (b.dmgTotal || 0);
    a.kills = (a.kills || 0) + (b.kills || 0);
    a.xp += b.xp;
    for (const f of this.fields) if (f.t === b) f.until = 0;
    this.runStats.fusions++;
    this.lastBuild = null; // undo would pay back all of an old tower that is in it now
    this.events.emit('td:merge', { a, b, result: a });
    this.releaseTower?.(b);
    this.towers = this.towers.filter((o) => o !== b);
    this.occupied[b.r][b.c] = false;
    for (const s of this.shots) if (s.t === b) s.t = a; // shots in flight now belong to the fused tower
    this.refreshBuffs();
    this.checkRank(a);
    this.selTower = a;
    Sfx.play('upgrade');
    this.showMsg(`Fused: ${info.name}`, 1300);
    this.refreshHud?.();
    return true;
  },

  // ---------- fusion fields: steam cones and burning pools ----------
  // Steam Vent: every FIELD_TICK ms, enemies in a 80-degree cone in front of the tower are slowed and scalded.
  stepSteam(t, delta) {
    const st = t.eff.steam;
    t.steamAcc = (t.steamAcc || 0) + delta;
    if (t.steamAcc < FIELD_TICK) return;
    const span = t.steamAcc;
    t.steamAcc = 0;
    const reach = 0.5 + st.reach,
      ca = Math.cos(t.aim),
      sa = Math.sin(t.aim);
    let any = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.canHit(t, e)) continue;
      const dx = e.x - t.x,
        dy = e.y - t.y,
        d = Math.hypot(dx, dy);
      if (d > reach + 0.3 || d < 1e-6) continue;
      if ((dx * ca + dy * sa) / d < 0.766) continue; // cos 40 degrees
      any = true;
      this.applySlow(e, t, st.slow, 450);
      this.damageEnemy(e, (st.dps * span) / 1000, 'fire', { src: t, tick: true });
    }
    if (any) t.steamHot = this.gameTime;
  },

  // Firebomb: a burning pool where a blast lands. Pools tick with stepPools; each tower keeps its three newest.
  addPool(t, x, y, radius) {
    const pl = t.eff.pool;
    let mine = 0,
      oldest = -1;
    for (let i = 0; i < this.pools.length; i++)
      if (this.pools[i].src === t) {
        mine++;
        if (oldest < 0) oldest = i;
      }
    if (mine >= POOLS_PER_TOWER && oldest >= 0) this.pools.splice(oldest, 1);
    if (this.pools.length >= POOL_CAP) this.pools.shift();
    this.pools.push({
      x,
      y,
      r: Math.max(0.55, Math.min(1.1, radius * 0.85)),
      dps: pl.dps,
      born: this.gameTime,
      until: this.gameTime + pl.ms,
      src: t,
      acc: 0,
      seed: (this.shotSeq * 7) % 97,
    });
  },

  stepPools(delta) {
    if (!this.pools.length) return;
    const now = this.gameTime;
    let w = 0;
    for (let i = 0; i < this.pools.length; i++) {
      const p = this.pools[i];
      p.acc += delta;
      if (p.acc >= BURN_TICK || now >= p.until) {
        const span = Math.min(p.acc, p.until - (now - p.acc));
        p.acc = 0;
        if (span > 0) {
          for (let k = 0; k < this.enemies.length; k++) {
            const e = this.enemies[k];
            if (!this.canHit(p.src, e)) continue;
            if (Math.hypot(e.x - p.x, e.y - p.y) <= p.r)
              this.damageEnemy(e, (p.dps * span) / 1000, 'fire', { src: p.src, tick: true });
          }
        }
      }
      if (now < p.until) this.pools[w++] = p;
    }
    this.pools.length = w;
  },

  // Draws the pools and steam cones (postupdate). Nothing is drawn, and nothing cleared twice, while there are none.
  drawCombat() {
    const g = this.combatGround,
      a = this.combatAir;
    if (!g || !a || W3.on) return; // the 3D world draws pools and steam itself (src/world3d/fx_magic.js)
    let steam = 0;
    for (const t of this.towers) if (t.eff && t.eff.steam) steam++;
    let extra = false;
    if (!(typeof W3 !== 'undefined' && W3.fields)) {
      extra = this.fields.length > 0;
      for (const t of this.towers) if ((t.wires && t.wires.length) || t.beam) extra = true;
    }
    if (!this.pools.length && !steam && !extra) {
      if (this.combatDrawn) {
        g.clear();
        a.clear();
        this.combatDrawn = false;
      }
      return;
    }
    this.combatDrawn = true;
    g.clear();
    a.clear();
    if (extra) this.drawFields(g, a);
    const now = this.gameTime,
      tt = now / 1000,
      k2 = Math.SQRT2;
    for (const p of this.pools) {
      const fade = Math.min(1, (now - p.born) / 140) * Math.min(1, (p.until - now) / 420);
      const c = proj(p.x, p.y),
        rx = ((p.r * TW) / 2) * k2,
        ry = ((p.r * TH) / 2) * k2;
      const fl = 0.85 + 0.15 * Math.sin(tt * 17 + p.seed);
      g.fillStyle(0x2a1208, 0.32 * fade).fillEllipse(c.sx, c.sy + 1, rx * 2.1, ry * 2.1); // the scorched rim
      g.fillStyle(0xe2552a, 0.34 * fade * fl).fillEllipse(c.sx, c.sy, rx * 1.9, ry * 1.9);
      g.fillStyle(0xffa040, 0.36 * fade * fl).fillEllipse(c.sx - rx * 0.08, c.sy - ry * 0.06, rx * 1.25, ry * 1.2);
      g.fillStyle(0xffe08a, 0.4 * fade * fl).fillEllipse(c.sx - rx * 0.12, c.sy - ry * 0.1, rx * 0.55, ry * 0.5);
      // Flame tongues licking up from the pool, on the air layer.
      for (let i = 0; i < 5; i++) {
        const u = hash(i, p.seed, 3),
          v = hash(i, p.seed, 4);
        const ang = u * Math.PI * 2,
          rr = 0.25 + 0.6 * v;
        const fx = c.sx + Math.cos(ang) * rx * rr,
          fy = c.sy + Math.sin(ang) * ry * rr;
        const life = (tt * (1.6 + v) + u) % 1,
          hgt = (5 + 7 * v) * (0.6 + 0.4 * Math.sin(life * Math.PI));
        const al = fade * (1 - life) * 0.9;
        a.fillStyle(0xff7a3d, al).fillTriangle(fx - 2.2, fy, fx + 2.2, fy, fx + Math.sin(tt * 9 + i) * 1.5, fy - hgt);
        a.fillStyle(0xffd27a, al).fillTriangle(
          fx - 1,
          fy,
          fx + 1,
          fy,
          fx + Math.sin(tt * 9 + i) * 0.8,
          fy - hgt * 0.55,
        );
      }
    }
    for (const t of this.towers) {
      if (!t.eff || !t.eff.steam) continue;
      const hot = Math.max(0, 1 - (now - (t.steamHot ?? -1e9)) / 600);
      const base = 0.18 + 0.82 * hot;
      const reach = 0.5 + t.eff.steam.reach,
        ca = Math.cos(t.aim),
        sa = Math.sin(t.aim);
      // A pale wash on the ground under the cone.
      const tip = proj(t.x + ca * reach * 0.62, t.y + sa * reach * 0.62);
      g.fillStyle(0xeaf4ff, 0.12 * base).fillEllipse(tip.sx, tip.sy, reach * TW * 0.9, reach * TH * 0.9);
      // Puffs that roll out along the cone, swell and fade.
      for (let i = 0; i < 7; i++) {
        const life = (tt * 0.9 + i / 7) % 1;
        const spread = (hash(i, t.c, t.r) - 0.5) * 1.3 * life;
        const d = 0.45 + reach * 0.85 * life;
        const px = t.x + (ca - sa * spread) * d,
          py = t.y + (sa + ca * spread) * d;
        const q = proj(px, py),
          rad = 3 + 9 * life;
        const al = (life < 0.15 ? life / 0.15 : 1 - (life - 0.15) / 0.85) * 0.42 * base;
        a.fillStyle(0xf6fbff, al).fillCircle(q.sx, q.sy - 10 - 10 * life, rad);
        a.fillStyle(0xcfe2f2, al * 0.6).fillCircle(q.sx + rad * 0.35, q.sy - 8 - 10 * life, rad * 0.7);
      }
    }
  },

  // ---------- readout and ability numbers ----------
  towerDps(t, n = 1) {
    return towerDps(t, n);
  },
});
