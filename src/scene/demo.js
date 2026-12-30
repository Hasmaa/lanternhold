// Demo player: plays the game by itself on ?autoplay pages. It reads the forecast and builds what answers the next wave,
// on the spots that see the most road, upgrades along one branch per tower up to the mastery, fuses, repairs the
// ruins, takes boons, uses every ability it has, and starts the waves. The first click or key hands the game over to the
// person at the screen. ?autoplay&idle builds the opening and then leaves it alone.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const DEMO = {
  thinkMs: 700, // game time between decisions
  waveGapMs: 4200, // breath between two waves
  boonMs: 2600, // real time it looks at the cards before it picks
  replayMs: 14000, // the end screen stays this long before the next run
  opening: ['archer', 'lightning', 'frost', 'fire'],
  order: ['cannon', 'archer', 'lightning', 'fire', 'frost', 'thorn', 'beacon'],
};

Object.assign(IsoGame.prototype, {
  initDemo() {
    const D = (this.demo = { on: true, next: 0, clearAt: 0, picks: 0, saving: 0, offerAt: 0 });
    for (const type of DEMO.opening) this.demoBuild(type);
    if (/[?&]idle/.test(location.search)) {
      D.on = false;
      return;
    }
    const hand = () => {
      D.on = false;
    };
    this.input.on('pointerdown', hand);
    this.input.keyboard.on('keydown', hand);
    this.listen('td:waveClear', () => {
      D.clearAt = this.gameTime;
    });
    this.listen('td:bossCast', ({ e, ms }) => {
      if (D.on) this.defer(ms * 0.55, () => D.on && !this.over && this.demoAnswer(e));
    });
    this.listen('td:end', () => {
      this.time.delayedCall(DEMO.replayMs, () => {
        if (D.on) this.scene.restart();
      });
    });
    this.listen('postupdate', () => this.demoTick(D));
  },

  // Points along every road, half a tile apart, made once per run: what towers are placed to see.
  roadSamples() {
    if (this.demoRoad && this.demoRoad.path === this.path) return this.demoRoad;
    const out = [],
      lanes = this.path.lanes ? this.path.lanes.length : 1;
    for (let l = 0; l < lanes; l++)
      for (let d = 0.25; d < roadLane(this.path, l).total; d += 0.5) out.push(this.posAt(d, l));
    out.path = this.path;
    return (this.demoRoad = out);
  },

  // How much road a tower with this range would cover from (c, r), with a small pull away from other towers. A beacon
  // wants the opposite: towers around it.
  demoScore(c, r, range, type) {
    const x = c + 0.5,
      y = r + 0.5;
    let n = 0;
    if (type === 'beacon') {
      for (const t of this.towers) {
        const d = Math.hypot(t.x - x, t.y - y);
        if (d <= range) n += t.key === 'beacon' ? -4 : 2;
      }
      return n;
    }
    for (const p of this.roadSamples()) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= range) n += 0.5 + 0.1 * (range - d);
    }
    for (const t of this.towers) {
      const d = Math.hypot(t.c - c, t.r - r);
      if (d < 2) n -= 2.2 - d;
    }
    return n * this.groundWorth(type, c, r);
  },

  demoMay(type) {
    const list = globalThis.Run && Run.towers;
    return !!TOWERS[type] && (!Array.isArray(list) || !list.length || list.includes(type));
  },

  demoBuild(type) {
    if (!this.demoMay(type) || this.gold < TOWERS[type].cost) return false;
    let best = null,
      top = 2.5; // a spot that sees almost no road is not worth the gold
    for (const key of this.owned) {
      const i = key.indexOf(','),
        c = +key.slice(0, i),
        r = +key.slice(i + 1);
      if (!this.canPlace(c, r)) continue;
      const s = this.demoScore(c, r, TOWERS[type].base.range, type);
      if (s > top) {
        top = s;
        best = [c, r];
      }
    }
    return best ? !!this.buildTower(type, best[0], best[1]) : false;
  },

  // What to build next: the best answer to the coming wave it does not have enough of, else the next in its order.
  demoChoice(D) {
    const def = this.waveDef(this.wave + (this.waveActive ? 0 : 1)) || this.waveDef(this.wave),
      have = (k) => this.towers.reduce((n, t) => n + (t.key === k ? 1 : 0), 0);
    if (def)
      for (const a of def.answers)
        if (
          this.demoMay(a.tower) &&
          have(a.tower) < (a.tower === 'beacon' ? 1 : 2) &&
          (a.tower !== 'beacon' || this.towers.length >= 5)
        )
          return a.tower;
    const order = DEMO.order.filter(
      (k) => this.demoMay(k) && (k !== 'beacon' || (this.towers.length >= 6 && have(k) < 2)),
    );
    return order[(D.picks >> 1) % order.length];
  },

  // One branch per tower, by where it stands, so that every branch gets shown.
  demoUpgrade() {
    let pick = null;
    for (const t of this.towers) {
      const ids = availableNodes(t);
      if (!ids.length) continue;
      const id = ids[(t.c * 3 + t.r + t.key.length) % ids.length],
        cost = this.upgradeCost(t, id);
      if (cost <= this.gold && (!pick || t.nodes.length < pick.t.nodes.length)) pick = { t, id };
    }
    if (!pick) return false;
    const was = this.selTower;
    this.selTower = pick.t;
    this.purchaseId(pick.id);
    this.selTower = was || null;
    this.refreshPanel();
    return true;
  },

  // The cheapest repair it can pay for; the second level only once every building stands. spare: how many times the price it wants in hand.
  demoRepair(spare = 1) {
    const o = this.ruins
      .filter((q) => this.ruinCost(q))
      .sort((a, b) => a.level - b.level || this.ruinCost(a) - this.ruinCost(b))[0];
    return !!o && this.gold >= this.ruinCost(o) * spare && this.repairRuin(o);
  },

  // The tile with the most enemies within reach, when there are at least `least` of them.
  demoCrowd(radius, least) {
    let best = null,
      top = least - 1;
    for (const a of this.enemies) {
      if (a.travel < 1.5 || !this.canHit(null, a)) continue;
      let n = a.type === 'boss' ? least : 0;
      for (const b of this.enemies) if (b.hp > 0 && Math.hypot(a.x - b.x, a.y - b.y) <= radius) n++;
      if (n > top) {
        top = n;
        best = a;
      }
    }
    return best && [Math.floor(best.x), Math.floor(best.y)];
  },

  // Answers the spell a boss is winding up (bosses.js): an ability on him, a cut at every tower he holds, or a new tower in his circle.
  // build: whether it may place a tower for it.
  demoAnswer(e, build = true) {
    const c = e.hp > 0 && e.cast,
      a = c && c.answer;
    if (!a) return false;
    if (a.hands) {
      for (const t of c.targets.slice()) if (this.towers.includes(t)) this.cutRoots(t);
      return true;
    }
    const k = a.casts.find((q) => this.hasAbility(q) && !(this[q + 'Cd'] > 0));
    if (k) {
      this[k + 'At'](Math.floor(e.x), Math.floor(e.y));
      return true;
    }
    if (!build || !a.build || !this.demoMay(a.build) || this.gold < TOWERS[a.build].cost) return false;
    for (let r = Math.floor(c.y - c.radius); r <= c.y + c.radius; r++)
      for (let q = Math.floor(c.x - c.radius); q <= c.x + c.radius; q++)
        if (Math.hypot(q + 0.5 - c.x, r + 0.5 - c.y) <= c.radius && this.canPlace(q, r))
          return !!this.buildTower(a.build, q, r);
    return false;
  },

  // Whether ability `kind` is worth keeping for the wind-ups of a boss who is on the road.
  demoKeeps(kind) {
    return this.enemies.some(
      (e) =>
        e.boss &&
        e.hp > 0 &&
        BOSSES[e.boss.id] &&
        BOSSES[e.boss.id].phases.some((p) =>
          Object.keys(p.spells).some(
            (s) => !BOSS_SPELLS[s].call && (BREAKS[s] || BREAKS[e.boss.id]).casts.includes(kind),
          ),
        ),
    );
  },

  // One ability, if one is ready and worth it now. Abilities this build or this run lacks are passed over.
  demoCast() {
    const may = globalThis.Run && Array.isArray(Run.abilities) && Run.abilities.length ? Run.abilities : null,
      ready = (k) => this[k + 'Cd'] <= 0 && (!may || may.includes(k));
    for (const [kind, radius, least] of [
      ['meteor', 1.6, 4],
      ['nova', 2.2, 5],
      ['bloom', 2, 5],
    ]) {
      if (!ready(kind) || !this[kind + 'At'] || this.demoKeeps(kind)) continue;
      const at = this.demoCrowd(radius, least);
      if (at) {
        this[kind + 'At'](at[0], at[1]);
        return true;
      }
    }
    if (ready('dawn') && !this.demoKeeps('dawn')) {
      let near = 0,
        hidden = 0;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.travel < 0) continue;
        if (e.veiled > 0.5) hidden++;
        if (e.travel > this.laneOf(e).total * 0.4) near++;
      }
      if (hidden >= 3 || near >= 8) {
        const cast = this.dawnNow || this.castDawn || this.dawnAt;
        if (cast) {
          cast.call(this, 0, 0);
          return true;
        }
      }
    }
    return false;
  },

  // Takes the card a sensible player would (boons.js).
  demoBoon() {
    const list = this.choosing;
    return !!(list && list.length) && this.takeBoon(this.likeliestBoon(list).id);
  },

  // Wren meets the foe that has come furthest, a little ahead of it on the road, and goes back to the keep when hurt.
  demoHero() {
    const h = this.hero;
    if (!h || !this.heroUp()) return;
    if (this.heroFoes().length >= 3) this.heroFan();
    if (h.way.length || h.foe) return;
    if (h.hp < h.maxHp * 0.4) {
      const at = this.heroHome();
      if (Math.hypot(at.x - h.x, at.y - h.y) > 1) this.heroGo(at.x, at.y);
      return;
    }
    let first = null,
      least = 1e9;
    for (const e of this.enemies) {
      const left = this.laneOf(e).total - e.travel;
      if (this.heroHolds(e) && left < least) {
        least = left;
        first = e;
      }
    }
    if (!first) return;
    const p = this.posAt(Math.min(this.laneOf(first).total - 2, first.travel + 1.6), first.lane);
    if (Math.hypot(p.x - h.x, p.y - h.y) > 1.2) this.heroGo(p.x, p.y);
  },

  demoTick(D) {
    if (!D.on || this.over || this.paused) return;
    if (this.choosing) {
      // the game holds still, so this runs on the wall clock
      if (!D.offerAt) D.offerAt = this.time.now + DEMO.boonMs;
      else if (this.time.now >= D.offerAt) {
        D.offerAt = 0;
        this.demoBoon();
      }
      return;
    }
    D.offerAt = 0;
    if (this.gameTime < D.next) return;
    D.next = this.gameTime + DEMO.thinkMs;
    if (!this.waveActive) {
      if (this.wave < TOTAL_WAVES && this.gameTime - D.clearAt > DEMO.waveGapMs) this.startWave();
    } else {
      this.demoHero();
      if (this.demoCast()) return;
    }
    // A fusion every third wave from wave 3 on: it saves up for it rather than building.
    if (this.wave >= 3 && this.towers.filter((t) => t.fused).length < Math.min(4, Math.floor(this.wave / 3))) {
      for (const a of this.towers)
        for (const b of this.towers) {
          if (!this.canMerge(a, b)) continue;
          if (this.gold >= this.mergeInfo(a, b).cost) {
            this.mergeTowers(a, b);
            this.selTower = null;
            this.refreshPanel();
          }
          return;
        }
    }
    const step = D.picks % 4;
    const done =
      step === 1 || step === 2
        ? this.demoUpgrade()
        : step === 3
          ? this.demoRepair()
          : this.demoBuild(this.demoChoice(D));
    if (done) {
      D.picks++;
      D.saving = 0;
    } else if (++D.saving > 8) {
      D.picks++;
      D.saving = 0;
    } // too dear for now: think of something else
  },
});
