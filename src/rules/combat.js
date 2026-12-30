// Combat: building, selling, upgrading, waves, spawning, movement, targeting, projectiles, damage, rewards and
// the end of the game, plus the per-frame simulation step (stepSim). Emits the sim td:* events (docs/CONTRACT.md).
// Reactions, burns, slows and fusion live in rules.js; what makes each foe special in foes.js and bosses.js; the waves
// in wave_data.js (who comes) and waves.js (difficulty, twists, endless).
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// Projectile flight in ms by tower (lightning is instant; its chain hops land CHAIN_HOP_MS apart), and the arc each
// one flies (as a share of its flight distance, for the renderers).
const CHAIN_HOP_MS = 60;
const SHOT_ARC = { archer: 0.12, cannon: 0.35, frost: 0.06, fire: 0.22, lightning: 0 };
const NO_OPTS = Object.freeze({});
const SCRATCH_POS = { x: 0, y: 0, seg: 0 };

// Gold outside of kills. clear: every wave pays base + perWave x wave (and the windmill).
// flawless: a share of the clear bonus on top, more for each flawless wave in a row, up to max.
// early: calling the next wave pays in full for fullMs after a clear, then fades to nothing over fadeMs.
globalThis.ECONOMY = {
  clear: { base: 15, perWave: 3 },
  flawless: { share: 0.5, streak: 0.1, max: 1 },
  early: { base: 12, perWave: 3, fullMs: 4000, fadeMs: 14000 },
  call: { times: 2.2, left: 1 }, // while foes still walk: x the early pay, and the share of their own worth
};

// Roads. A path holds one road, or several in path.lanes (each { points, lens, total }). Lane numbers from AIR_LANE up are
// the lines flyers take: AIR_LANE + i runs from road i's gate to its keep, a smooth curve along the road that cuts its corners.
const AIR_LANE = 100;
// How long a flyer's line is at least, as a share of its road. A straight line would be over in a moment where the gate
// stands beside the keep.
const AIR_SHARE = 0.6;
function flightLine(road) {
  const N = 60,
    X = new Float64Array(N + 1),
    Y = new Float64Array(N + 1),
    p = road.points;
  for (let i = 0, k = 1; i <= N; i++) {
    const d = (road.total * i) / N;
    while (k < p.length - 1 && road.lens[k] < d) k++;
    const t = Math.min(1, (d - road.lens[k - 1]) / (road.lens[k] - road.lens[k - 1] || 1));
    X[i] = p[k - 1].x + (p[k].x - p[k - 1].x) * t;
    Y[i] = p[k - 1].y + (p[k].y - p[k - 1].y) * t;
  }
  const length = () => {
    let l = 0;
    for (let i = 1; i <= N; i++) l += Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    return l;
  };
  // Every round moves each point towards the middle of its neighbours: the bends get rounder and the line shorter.
  const goal = Math.max(road.total * AIR_SHARE, Math.hypot(X[N] - X[0], Y[N] - Y[0]) * 1.02);
  for (let round = 0; round < 3000 && (round < 6 || length() > goal); round++) {
    let x = X[0],
      y = Y[0];
    for (let i = 1; i < N; i++) {
      const a = X[i],
        b = Y[i];
      X[i] = (x + 2 * a + X[i + 1]) / 4;
      Y[i] = (y + 2 * b + Y[i + 1]) / 4;
      x = a;
      y = b;
    }
  }
  const points = [],
    lens = [];
  let total = 0;
  for (let i = 0; i <= N; i++) {
    if (i) total += Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    points.push({ x: X[i], y: Y[i] });
    lens.push(total);
  }
  return { points, lens, total };
}
function roadLane(path, i) {
  if (i < AIR_LANE) return (path.lanes && path.lanes[i % path.lanes.length]) || path;
  const air = path.air || (path.air = []),
    k = i - AIR_LANE;
  return air[k] || (air[k] = flightLine(roadLane(path, k)));
}

Object.assign(IsoGame.prototype, {
  // Ctrl/Cmd+Z: sell the last tower built, with a full refund, while no wave is running.
  undoBuild() {
    const t = this.lastBuild;
    if (!t || this.waveActive || !this.towers.includes(t)) {
      this.showMsg('Nothing to undo', 900, 'error');
      return;
    }
    this.sellTower(t, true);
    this.lastBuild = null;
    this.showMsg('Undone: full refund', 900);
  },

  selectTower(type) {
    this.selected = type;
    this.refreshHud();
    this.refreshPanel();
  },

  // Starts the next authored wave: its season, weather, HP scale and spawn queue (td:waveStart).
  startWave() {
    const calling = this.canCall();
    if (
      this.over ||
      this.ending ||
      this.choosing ||
      (this.waveActive && !calling) ||
      this.wave >= TOTAL_WAVES ||
      this.settingsOpen
    )
      return;
    const early = this.autoCalling ? 0 : this.earlyBonus(), // read it before the clock and the wave number move on
      closed = calling ? this.closeWave(true) : 0;
    this.events.emit('td:waveLeave', { wave: this.wave, early, called: calling }); // the run is saved here (saga.js)
    this.leaksThisWave = 0; // reset only when a wave really starts (calling early mid-wave must not wipe the leak count)
    this.killsThisWave = 0;
    this.wave++;
    this.onWaveSeason?.(this.wave); // [ws/terrain-diorama] a new season repaints the map and the light
    this.waveActive = true;
    this.waveElapsed = 0;
    this.lastBuild = null;
    this.autoStartAt = undefined;
    if (early > 0) {
      this.gold += early;
      this.runStats.earned += early;
      // The button has named the sum and its coins fly. Only the pay for the old wave, which gets no banner, is news.
      if (closed) this.showMsg(`Wave ${this.wave - 1}: +${closed} gold. Called early: +${early} gold`, 1200);
    }
    const def = this.waveDef(this.wave);
    this.waveHpScale = hpMul(this.wave) * (def ? def.toughness : 1) * this.foeMods.hp * this.roadHp;
    this.queue = this.withSurprise(this.wave, this.withDare(this.wave, waveSpec(this.wave)));
    this.weather = weatherForWave(this.wave);
    for (const t of this.towers) {
      this.refreshEff(t);
      t.dmgWave = 0;
    }
    const final = this.wave === TOTAL_WAVES;
    this.events.emit('td:waveStart', { wave: this.wave, weather: this.weather, final, early, def });
    if (!this.waveUI) {
      // [ws/ux-shell-onboarding] the wave UI replaces these toasts when it is present
      this.showMsg(`Wave ${this.wave}: ${def ? def.name : ''}  |  ${this.weather.name}: ${this.weather.desc}`, 2000);
      if (def && def.boss) this.showBanner(def.boss.name.toUpperCase(), '#ff6b5b');
    }
    if (this.stragglers) this.bringBack();
    Sfx.play('wave');
    if (final && !Sfx.off.horns) Sfx.horn(110, 1.2, 0.14);
    this.refreshHud();
  },

  // Whether the next wave may be called while this one still walks: everything has come out, and it is not the last wave of a
  // season (then a gift, a new season or a boss is due, and those want an empty road).
  canCall() {
    return (
      this.waveActive &&
      !this.over &&
      !this.ending &&
      !this.choosing &&
      !this.queue.length &&
      this.enemies.length > 0 &&
      this.wave % 3 !== 0 &&
      !(this.wave <= 3 && this.firstRun) && // in the very first run it opens after the first gift, when Lumen explains it (coach.js)
      this.wave < TOTAL_WAVES &&
      !this.enemies.some((e) => e.type === 'boss')
    );
  },

  // A run left after an early call goes on just before that call's wave (saga.js). this.stragglers = { early, foes } are then the
  // foes that still walked: they come back where they were, as hurt as they were, when the wave starts, and the call pays what it paid.
  walkers() {
    return this.enemies
      .filter((e) => e.hp > 0 && !e.leaked && !e.boss)
      .map((e) => ({
        type: e.type,
        travel: e.travel,
        lane: e.lane,
        hp: e.hp,
        max: e.maxHp,
        shield: e.shield,
        guard: e.shieldMax,
        affix: e.affix,
        elite: e.elite,
        purse: e.purse || 0,
        back: !!e.back,
        loot: e.loot || 0,
      }));
  },
  bringBack() {
    const list = this.stragglers.foes;
    this.stragglers = null;
    for (const o of list) {
      const e = this.spawnEnemy(o.type, { travel: o.travel, lane: o.lane, affix: o.affix, elite: o.elite });
      e.maxHp = o.max;
      e.hp = Math.min(o.hp, o.max);
      e.shieldMax = o.guard;
      e.shield = Math.min(o.shield, o.guard);
      if (o.purse > 0) {
        e.purse = o.purse;
        this.purses++;
      }
      this.surpriseReturns(e, o);
    }
  },

  // How far the run is, for everything that grows with the waves: the wave, or in a voyage the wave plus those of the stops before.
  depth() {
    return Math.max(1, this.wave) + (Waves.leg ? Waves.leg.from : 0);
  },

  // What calling the next wave right now would pay, in gold: all of it at first, then less and less until it is gone.
  // With foes still on the road it pays more (ECONOMY.call), and on top what those foes are worth, as far as they are unhurt.
  earlyBonus() {
    if (this.stragglers) return this.stragglers.early;
    if (this.canCall()) {
      let left = 0;
      for (const e of this.enemies)
        if (e.hp > 0 && !e.leaked) left += (e.reward ?? e.def.reward) * Math.min(1, e.hp / e.maxHp) * ECONOMY.call.left;
      const E = ECONOMY.early;
      return (
        5 *
        Math.round((((E.base + E.perWave * (this.depth() + 1)) * ECONOMY.call.times + left) * this.foeMods.early) / 5)
      ); // in steps, so the button stays readable
    }
    if (this.waveActive || this.wave < 1 || this.lastClearAt === undefined) return 0;
    const E = ECONOMY.early,
      u = (this.gameTime - this.lastClearAt - E.fullMs) / E.fadeMs;
    return Math.round((E.base + E.perWave * (this.depth() + 1)) * Math.min(1, Math.max(0, 1 - u)) * this.foeMods.early);
  },

  refreshEff(t) {
    t.eff = effectiveStats(t, this.weather, this);
  },

  // ---------- towers ----------
  elemOf(t, type) {
    return t.def.type === type || (!!t.fused && t.fused.elem === type);
  },

  towerAt(c, r) {
    return this.towers.find((t) => t.c === c && t.r === r) || null;
  },

  canPlace(c, r) {
    if (c < 0 || c >= MAP_C || r < 0 || r >= MAP_R) return false;
    const key = c + ',' + r;
    if (this.isReserved?.(c, r)) return false; // [ws/terrain-diorama] landmark cells (the spawn hollow, the keep)
    return !this.path.cells.has(key) && !BLOCKS[key] && !RUINS.has(key) && !this.occupied[r][c];
  },

  buildTower(type, c, r) {
    const def = TOWERS[type];
    if (!def || !this.canPlace(c, r)) return false;
    if (this.gold < def.cost) {
      this.showMsg(`Not enough gold for ${def.name} (${def.cost} gold)`, 900, 'error');
      return false;
    }
    this.gold -= def.cost;
    this.runStats.built++;
    this.occupied[r][c] = true;
    if (!this.owned.has(c + ',' + r)) {
      this.owned.add(c + ',' + r); // wild ground is cleared for its first tower
      this.cleared++;
      if (W3.on) W3.dirty.owned = true;
      else this.redrawMap();
    }
    const gfx = this.add.graphics();
    const t = {
      key: type,
      def,
      c,
      r,
      x: c + 0.5,
      y: r + 0.5,
      cool: 0,
      gfx,
      nodes: [],
      spent: def.cost,
      stats: computeStats(def, []),
      aim: Math.PI / 2,
      recoil: 0,
      born: this.gameTime,
      fireAt: -1e9,
      shotCount: 0,
      dmgWave: 0,
      dmgTotal: 0,
      kills: 0,
      fused: null,
      xp: 0,
      rank: 0,
      buffs: null,
      silencedUntil: 0,
      heat: 0,
    };
    this.refreshEff(t);
    this.towers.push(t);
    this.refreshBuffs();
    this.lastBuild = t;
    this.events.emit('td:build', { t });
    this.answerAll(null, t); // bosses.js
    Sfx.play('build');
    this.refreshHud();
    return t;
  },

  // What selling a tower pays back.
  sellValue(t) {
    return Math.round(t.spent * (this.mods.sellAll ? 1 : this.sagaMod('sellBack') || 0.5));
  },

  sellTower(t, full = false) {
    if (t.carried) return; // on a hauler's shoulders
    const refund = full ? t.spent : this.sellValue(t);
    this.gold += refund;
    Sfx.play('sell');
    this.events.emit('td:sell', { t, refund, full });
    this.releaseTower?.(t);
    this.towers = this.towers.filter((o) => o !== t);
    this.occupied[t.r][t.c] = false;
    this.refreshBuffs();
    if (this.selTower === t) this.selTower = null;
    this.showMsg(`Sold for ${refund} gold`, 900);
    this.refreshPanel();
  },

  // Cycles which enemy the selected tower shoots first. The default is the one nearest the exit.
  cycleTarget() {
    const t = this.selTower;
    if (!t || !this.towers.includes(t)) return;
    const order = Object.keys(TARGET_LABEL);
    t.target = order[(order.indexOf(t.target || 'first') + 1) % order.length];
    this.showMsg(TARGET_TIP[t.target], 1100);
    this.refreshPanel();
  },

  sellSelected() {
    if (this.selTower) this.sellTower(this.selTower);
  },

  purchaseId(id) {
    const t = this.selTower;
    if (!t || t.carried || !availableNodes(t).includes(id)) return;
    const cost = this.upgradeCost(t, id);
    if (this.gold < cost) {
      this.showMsg(`${TREES[t.key][id].name} needs ${cost}g`, 900, 'error');
      return;
    }
    this.gold -= cost;
    t.spent += cost;
    t.nodes.push(id);
    t.stats = computeStats(t.def, t.nodes);
    this.refreshEff(t);
    this.refreshBuffs();
    if (!this.live) this.showMsg(`${t.def.name}: ${TREES[t.key][id].name}`, 900); // the panel shows it
    Sfx.play('upgrade');
    this.events.emit('td:upgrade', { t, id, cost, node: TREES[t.key][id] });
    if (NODE_TIER[id] === 4) this.events.emit('td:mastery', { t, id });
    this.refreshHud();
    this.refreshPanel();
  },

  // ---------- enemies ----------
  // An enemy enters at travel -1 (default): it climbs out of the spawn hollow and cannot be targeted until travel 0.
  // opts: { travel, hp, lane (0 by default), affix (an AFFIXES id), elite (a champion from the wave), boss (the wave's boss) }.
  spawnEnemy(type, opts = NO_OPTS) {
    const base = ENEMIES[type];
    if (!base) return null;
    const elite = opts.elite || null,
      boss = opts.boss || null,
      affix = AFFIXES[opts.affix] ? opts.affix : null;
    const def = this.foeDef(type, affix, elite, boss);
    let hp = opts.hp;
    if (boss) hp = boss.hp * (boss.lesser ? 1 : BOSS_TOUGH) * this.foeMods.hp * this.foeMods.bossHp * this.roadHp;
    else if (hp === undefined || elite)
      hp = def.hp * (type === 'boss' ? 1 : this.waveHpScale) * (elite ? elite.hpMul || 1 : 1);
    const gfx = this.add.graphics().setDepth(0);
    const travel = opts.travel ?? -1,
      road = ((opts.lane | 0) % AIR_LANE) % (this.path.lanes ? this.path.lanes.length : 1); // an island with one road takes every lane
    const guard = def.shielded ? hp * 0.4 : 0;
    const e = {
      id: ++this.enemySeq,
      def,
      type,
      hp,
      maxHp: hp,
      travel,
      lane: base.fly ? AIR_LANE + road : road,
      x: 0,
      y: 0,
      seg: 0,
      prevIso: 0,
      face: 1,
      shield: guard,
      shieldMax: guard,
      healAt: this.gameTime + 2500,
      slowUntil: 0,
      slowFactor: 1,
      stunUntil: 0,
      burn: null,
      burns: [],
      burnAcc: 0,
      speedMul: 1,
      auras: { fire: 0, ice: 0, shock: 0 },
      reactAt: -1e9,
      scUntil: 0,
      shatterUntil: 0,
      pendingDmg: 0,
      lives: def.lives || 1,
      reward: def.reward,
      elite,
      boss,
      title: (elite && elite.name) || (boss && boss.name) || null,
      affix,
      under: false,
      veiled: def.veil ? 1 : 0,
      cast: null,
      holdUntil: 0,
      hasteUntil: 0,
      haste: 1,
      bannerUntil: 0,
      bannerHaste: 1,
      bannerWard: 0,
      rewarded: false,
      leaked: false,
      gfx,
      spr: null,
      phase: this.rng() * 6,
    };
    this.posInto(travel, e, e.lane);
    e.prevIso = e.x - e.y;
    this.enemies.push(e);
    this.events.emit('td:spawn', { e });
    if (type === 'boss') this.events.emit('td:bossSpawn', { e });
    return e;
  },

  // The road an enemy walks: { points, lens, total }. For a flyer it is its line through the air (flightLine).
  laneOf(e) {
    return roadLane(this.path, e.lane | 0);
  },

  // Distance d of road `lane`, measured along the road that foe e walks: d itself on its own road, the matching distance on the
  // stretch the two roads share before the keep, and -1 where they are apart.
  sameSpot(e, d, lane) {
    const own = e.lane | 0,
      L = this.path.lanes;
    if (own === lane) return d;
    if (!L || !L[own] || !L[lane]) return -1;
    const last = L[Math.max(own, lane)],
      left = L[lane].total - d;
    return left <= last.total - last.join ? L[own].total - left : -1;
  },

  // The point at distance d along a road. Before the road (d < 0) it runs back out of the start, into the hollow.
  posAt(d, lane = 0) {
    return IsoGame.prototype.posInto.call(this, d, { x: 0, y: 0, seg: 0 }, lane);
  }, // the title screen borrows posAt alone

  // posAt without allocating: writes x, y (and a segment hint, seg) into out.
  posInto(d, out, lane = 0) {
    const road = roadLane(this.path, lane),
      pts = road.points,
      lens = road.lens,
      total = road.total;
    if (d <= 0) {
      const a = pts[0],
        b = pts[1],
        L = lens[1] || 1;
      out.x = a.x + ((b.x - a.x) / L) * d;
      out.y = a.y + ((b.y - a.y) / L) * d;
      return out;
    }
    if (d >= total) {
      const p = pts[pts.length - 1];
      out.x = p.x;
      out.y = p.y;
      return out;
    }
    let i = out.seg | 0;
    if (i < 0 || i >= lens.length - 1 || lens[i] > d) i = 0;
    while (lens[i + 1] < d) i++;
    out.seg = i;
    const u = (d - lens[i]) / (lens[i + 1] - lens[i]);
    out.x = pts[i].x + (pts[i + 1].x - pts[i].x) * u;
    out.y = pts[i].y + (pts[i + 1].y - pts[i].y) * u;
    return out;
  },

  // The same with its direction: below 0 for one that walks back to the gate (surprises.js).
  paceOf(e) {
    return e.back ? -this.speedOf(e) : this.speedOf(e);
  },
  // How fast an enemy moves right now, in tiles per second: stuns, slows, banners, haste, boss rage, the weather and the
  // run's modifiers. It stands still while it digs, throws or winds up a spell (holdUntil).
  speedOf(e) {
    const now = this.gameTime;
    if (now < e.stunUntil || now < e.holdUntil || e.rootUntil > now) return 0;
    let v = e.def.speed * (e.speedMul || 1) * (e.slowUntil > now ? e.slowFactor : 1);
    if (e.bannerUntil > now) v *= e.bannerHaste;
    if (e.hasteUntil > now) v *= e.haste;
    return v * this.weather.enemySpeed * this.foeMods.speed;
  },

  // ---------- damage ----------
  // Central damage. opts: { src (the tower, or null), crit, direct (a tower or ability hit that can react),
  // dir (screen angle the blow travelled), aura2 (a fused tower's second aura), tick (a damage-over-time tick) }.
  // A tower passed as the 4th argument still works. Applies reactions, armour, resists and the shield, credits the
  // tower's readout, and emits td:hit, td:shieldBreak and td:reaction. Returns { dealt, killed, shieldBroke, reaction }.
  damageEnemy(e, amount, type, opts) {
    if (!opts) opts = NO_OPTS;
    else if (opts.def && opts.nodes) opts = { src: opts };
    if (e.hp <= 0 || e.leaked) return { dealt: 0, killed: false, shieldBroke: false, reaction: null };
    const src = opts.src || null;
    let reaction = null,
      mul = 1;
    if (opts.direct) {
      reaction = this.react(e, type, opts);
      if (reaction) mul = REACTIONS[reaction].mul;
    }
    const dmg = amount * mul * this.resistMul(e, type);
    const before = e.hp,
      hadShield = e.shield > 0;
    e.hp -= dmg;
    if (e.shield > 0) e.shield = Math.max(0, e.shield - dmg);
    const dealt = Math.min(dmg, before);
    const killed = e.hp <= 0;
    e.hitAt = this.gameTime;
    e.hitElem = type;
    e.hitCrit = !!opts.crit;
    e.kick = 1;
    if (opts.dir !== undefined) {
      e.hitDir = opts.dir;
      e.hitW = Math.min(1, 0.3 + (2.5 * dealt) / e.maxHp);
    }
    if (src) {
      src.dmgWave = (src.dmgWave || 0) + dealt;
      src.dmgTotal = (src.dmgTotal || 0) + dealt;
      if (killed) src.kills = (src.kills || 0) + 1;
    }
    if (killed) {
      e.killType = type;
      e.killedBy = src;
      e.killDir = e.hitDir ?? 0;
    }
    this.events.emit('td:hit', {
      e,
      dmg,
      type,
      src,
      killed,
      dealt,
      elem: type,
      crit: !!opts.crit,
      reaction,
      tick: !!opts.tick,
    });
    if (e.cast) this.answerHit(e, src, opts.cast); // bosses.js
    const shieldBroke = hadShield && e.shield <= 0;
    if (shieldBroke) this.events.emit('td:shieldBreak', { e, src });
    if (reaction) this.afterReaction(e, reaction, type, src);
    if (killed) Sfx.play('kill');
    else if (!opts.tick && amount >= 2) Sfx.play('hit');
    return { dealt, killed, shieldBroke, reaction };
  },

  // Runs effects queued for later on the game clock.
  defer(ms, fn) {
    this.deferred.push({ at: this.gameTime + ms, fn });
  },

  runDeferred() {
    const list = this.deferred;
    if (!list.length) return;
    let due = null,
      w = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (this.gameTime >= d.at) (due || (due = [])).push(d);
      else list[w++] = d;
    }
    list.length = w;
    if (due) for (const d of due) d.fn();
  },

  // The run is over: score it, save a best run, emit td:end and show the end screen.
  endGame(won) {
    if (this.over) return;
    this.over = true;
    this.won = won;
    this.ending = false;
    this.waveActive = false;
    if (this.lives < 0) this.lives = 0;
    Sfx.play(won ? 'win' : 'lose');
    // Stars: three for keeping 75% of the lives (15 of 20), two for 40%, one for surviving.
    const kept = this.lives / (this.maxLives || 20),
      stars = won ? (kept >= 0.75 ? 3 : kept >= 0.4 ? 2 : 1) : 0;
    const ms = Math.round(this.gameTime);
    const best = loadBest();
    const isBest = won && !Waves.leg && (!best || stars > best.stars || (stars === best.stars && ms < best.ms));
    if (isBest) saveBest({ stars, ms, lives: this.lives });
    let mvp = null;
    for (const t of this.towers)
      if (!mvp || (t.dmgTotal || 0) > mvp.dmg)
        mvp = {
          key: t.key,
          name: t.fused ? t.fused.name : t.def.name,
          dmg: Math.round(t.dmgTotal || 0),
          kills: t.kills || 0,
        };
    const rs = this.runStats;
    const stats = {
      won,
      stars,
      ms,
      lives: this.lives,
      wave: this.wave,
      best,
      isBest,
      built: rs.built,
      earned: rs.earned,
      kills: rs.kills,
      leaks: rs.leaks,
      reactions: Object.assign({}, rs.reactions),
      fusions: rs.fusions,
      mvp,
      mode: Waves.mode,
      island: Waves.island,
      difficulty: Waves.difficulty,
      twists: Waves.twists.slice(),
    };
    this.events.emit('td:end', stats);
    this.showEndScreen?.(stats);
  },

  // ---------- the simulation step ----------
  // update() calls stepSim once per frame while the game is not over, with delta in game-time ms (0 while paused).
  stepSim(delta) {
    this.runDeferred();
    this.stepSpawns(delta);
    this.stepEnemies(delta);
    this.stepFoes(delta); // foes.js: digging, veils, hexes, banners, affixes and bosses
    this.stepSurprises(delta); // surprises.js: the thief and the hauler
    this.stepRoad(delta); // road.js: barricades and the boulder
    this.stepShots(delta);
    this.stepPools(delta);
    this.stepHealers();
    this.stepTowers(delta);
    this.stepRuins(delta); // ruins.js: the old ballista
    this.stepHero?.(delta); // hero.js: Wren
    this.stepKills();
    this.stepDying();
    this.stepWaveEnd();
    if (this.autoStartAt !== undefined && !this.waveActive && !this.over && this.gameTime >= this.autoStartAt) {
      this.autoCalling = true;
      this.startWave();
      this.autoCalling = false;
    }
    if (this.lives <= 0 && !this.over) {
      this.lives = 0;
      this.endGame(false);
    }
  },

  // Releases the wave's queued enemies on schedule. A pack spawns its members a step apart in the hollow.
  stepSpawns(delta) {
    if (!this.waveActive) return;
    this.waveElapsed += delta;
    while (this.queue.length && this.queue[0].at <= this.waveElapsed) {
      const u = this.queue.shift(),
        n = u.n || 1;
      for (let k = 0; k < n; k++) {
        const e = this.spawnEnemy(u.type, {
          travel: u.boss || u.elite ? -1 : -1 - k * 0.22,
          lane: u.lane,
          affix: u.affix,
          elite: u.elite,
          boss: u.boss,
        });
        if (u.purse) {
          e.purse = u.purse; // dares.js
          this.purses++;
        }
      }
    }
  },

  // Moves enemies along their road (stuns, slows and weather apply), ticks their burns and takes lives for leaks.
  stepEnemies(delta) {
    const list = this.enemies;
    let gone = false;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.hp <= 0 || e.leaked) continue;
      e.travel += (this.paceOf(e) * delta) / 1000;
      if (e.back && e.travel <= 0.05) {
        e.leaked = gone = true; // back at the gate: it is gone, and costs no lives
        this.surpriseGone(e);
        continue;
      }
      if (e.travel >= this.laneOf(e).total) {
        e.leaked = gone = true;
        const cost = e.lives || 1;
        this.lives -= cost;
        this.leaksThisWave = (this.leaksThisWave || 0) + 1;
        this.runStats.leaks++;
        Sfx.play('leak');
        this.leakEffect?.(e);
        this.events.emit('td:leak', { e, cost });
        continue;
      }
      this.posInto(e.travel, e, e.lane);
      if (e.rise) this.stepRise(e);
      const iso = e.x - e.y;
      if (Math.abs(iso - e.prevIso) > 1e-6) e.face = Math.sign(iso - e.prevIso);
      e.prevIso = iso;
      this.tickBurns(e, delta);
    }
    if (!gone) return;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.leaked) this.releaseEnemy?.(e);
      else list[w++] = e;
    }
    list.length = w;
  },

  // Gold for a kill after the run's gold modifier. The fraction is carried to the next kill, so the purse stays whole.
  payFor(reward) {
    this.goldCarry += reward * this.foeMods.gold * (1 + this.ruinPower('mine'));
    const pay = Math.floor(this.goldCarry + 1e-9);
    this.goldCarry -= pay;
    return pay;
  },

  // Healers mend the nearest other enemy within 2.5 tiles by 4% of its health every 2.5 s (td:heal).
  stepHealers() {
    for (const e of this.enemies) {
      if (!e.def.heal || e.hp <= 0 || this.gameTime < e.healAt) continue;
      e.healAt = this.gameTime + 2500;
      let best = null,
        bd = 2.5;
      for (const o of this.enemies) {
        if (o === e || o.hp <= 0) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        if (d <= bd) {
          bd = d;
          best = o;
        }
      }
      let amount = 0;
      if (best) {
        amount = Math.min(best.maxHp - best.hp, 0.04 * best.maxHp);
        best.hp += amount;
      }
      this.events.emit('td:heal', { e, target: best, amount, amt: amount });
    }
  },

  // Pays out once for each enemy killed (td:kill, td:bossDeath), and passes a spreading burn to its neighbours.
  // A death can kill foes earlier in the list (Dry Tinder, Storm Crown, a burst of frost), so it looks again until all are paid.
  stepKills() {
    let again = false;
    for (const e of this.enemies) {
      if (e.hp > 0 || e.rewarded) continue;
      e.rewarded = again = true;
      const reward = this.payFor(e.reward ?? e.def.reward) + (e.purse || 0);
      this.gold += reward;
      this.runStats.earned += reward;
      this.runStats.kills++;
      this.killsThisWave++;
      this.events.emit('td:kill', {
        e,
        reward,
        type: e.killType,
        src: e.killedBy || null,
        elem: e.killType,
        x: e.x,
        y: e.y,
      });
      if (e.type === 'boss') {
        this.events.emit('td:bossDeath', { e });
        if (this.wave >= TOTAL_WAVES) this.finalBossDeathAt = this.gameTime;
      }
      this.foeDied(e); // foes.js: slimes split, volatile foes burst
      if (e.burns && e.burn && e.burn.spread) {
        const wind = this.mods.emberWind; // every fire spreads then, further and for longer
        for (const b of e.burns) {
          if (!b.spread) continue;
          const own = b.src && b.src.eff.spreadBurn;
          for (const o of this.enemies) {
            if (o === e || !(o.hp > 0) || Math.hypot(o.x - e.x, o.y - e.y) > (wind ? GIFT.ember.r : 1.2)) continue;
            if (own || !wind) this.applyBurn(o, b.dps, wind ? GIFT.ember.ms : 1500, false, b.src);
            else this.asGift('emberWind', () => this.applyBurn(o, b.dps, GIFT.ember.ms, false, b.src));
          }
        }
      }
    }
    if (again) this.stepKills();
  },

  // Dead enemies leave play but are still drawn for their death animation: e.deathMs if set, else DEATH_MS.
  stepDying() {
    const list = this.enemies;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.hp <= 0) {
        if (e.deadAt === undefined) {
          e.deadAt = this.gameTime;
          this.dying.push(e);
        }
      } else list[w++] = e;
    }
    list.length = w;
    const dl = this.dying;
    if (!dl.length) return;
    let k = 0;
    for (let i = 0; i < dl.length; i++) {
      const e = dl[i];
      if (this.gameTime - e.deadAt > (e.deathMs ?? DEATH_MS)) this.releaseEnemy?.(e);
      else dl[k++] = e;
    }
    dl.length = k;
  },

  // A wave is cleared when its queue is empty and no enemy is left: pay the bonus (td:waveClear), then end or go on.
  // Flawless needs no leak and at least one kill. The last wave ends the run 1.6 s after the final boss falls.
  stepWaveEnd() {
    if (!this.waveActive || this.ending || this.queue.length || this.enemies.length) return;
    if (this.lives <= 0) return; // the last foe took the last life: that is a loss, with no pay and no chapel to undo it
    this.closeWave(false);
  },
  // Pays for the wave, sends td:waveClear and returns the gold. called: the next one was called while foes still walk. They belong to the next
  // wave from here on: one that gets through spoils that wave's flawless bonus.
  closeWave(called) {
    const final = this.wave >= TOTAL_WAVES;
    this.waveActive = final; // the last wave stays active through its closing beat; endGame ends it
    const C = ECONOMY.clear,
      bonus = C.base + C.perWave * this.depth() + this.ruinPower('mill');
    this.lastClearAt = this.gameTime;
    const flawless = !this.leaksThisWave && this.killsThisWave > 0;
    this.flawlessStreak = flawless ? (this.flawlessStreak || 0) + 1 : 0;
    const F = ECONOMY.flawless,
      extra = flawless ? Math.round(bonus * Math.min(F.max, F.share + F.streak * (this.flawlessStreak - 1))) : 0;
    this.gold += bonus + extra;
    this.runStats.earned += bonus + extra;
    this.events.emit('td:waveClear', {
      wave: this.wave,
      bonus,
      extra,
      streak: this.flawlessStreak,
      flawless,
      final,
      leaks: this.leaksThisWave,
      kills: this.killsThisWave,
      called,
    });
    if (called) return bonus + extra;
    if (flawless) Sfx.play('upgrade');
    if (!this.waveUI) {
      // [ws/ux-shell-onboarding] the wave UI replaces these toasts when it is present
      if (flawless) this.showMsg(`FLAWLESS wave ${this.wave}: +${extra} gold bonus`, 2000);
      if (!final) this.showMsg(`Wave ${this.wave} cleared (+${bonus} gold)`, 1800);
    }
    if (final) {
      this.ending = true;
      const at = Math.max(this.gameTime + 600, (this.finalBossDeathAt ?? -1e9) + 1600);
      this.defer(at - this.gameTime, () => this.endGame(true));
    } else if (autoWave || this.foeMods.restless) {
      const ms = autoWave ? 3000 : this.foeMods.restless;
      this.autoStartAt = this.gameTime + ms;
      if (!this.waveUI) this.showMsg(`Next wave in ${Math.round(ms / 1000)}s`, 2600);
    }
    return bonus + extra;
  },
});
