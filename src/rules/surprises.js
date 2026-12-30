// Surprises: one or two waves of a run bring a guest of their own, told on the forecast card (src/ui/surprise_ui.js).
//   thief    sneaks past everybody to the keep, takes a sack of the player's gold and runs back along the road. Whoever stops it
//            before the gate has the gold again, and what it carried of its own (its reward).
//   hauler   digs its way to a tower (e.aim, marked from the start), comes up beside it, lifts it and carries it back to the gate.
//            Nothing can hit it before it has the tower. While it lifts, Wren beside it or a spell on it makes it run without.
//            When it falls, the tower stands in its place again. When it gets away, the player has all the gold back that
//            went into the tower.
//   dark     no guest: the whole wave comes at night. A foe outside the light (e.unlit) takes half damage. The keep, Fire towers,
//            Beacons and Wren's lantern give light; Dawnlight and burning show a foe too. So it matters where Wren stands.
//   darkNow()        whether it is night        darkLights()   [{ x, y, r, kind }] in tiles, what gives light now
//   surpriseFor(w)   { w, type, lane } for wave w, or null. The same for the same seed; nothing here takes from this.rng.
//   e.back           this foe walks from the keep to the gate (stepEnemies, paceOf). At the gate it is gone and costs no lives.
//   e.sneak          a thief on its way in. It counts as e.under too, so nothing can reach it.
//   e.up             a hauler that has come out of the ground (e.under holds until it runs, as with the thief)
//   e.loot           the gold in its sack          e.carry, t.carried   the tower on a hauler's shoulders, and who has it
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

globalThis.SURPRISE = {
  thief: { gold: (w) => 5 * Math.round((30 + 9 * w) / 5), sneak: 1.35, stop: 1.3, grab: 900, run: 1.8 },
  // mul: what a foe in the dark takes; the rest: how far each light reaches, in tiles (a Beacon as far as it helps towers)
  dark: { mul: 0.5, keep: 3.4, fire: 2.5, wren: 2.8, look: 100 },
  // from: the first share of the road where it takes no tower; reach: how far from the road; dig: its pace below ground;
  // lift: how long the player has to stop it; near: how close to it Wren must stand; gait: its pace with a tower
  hauler: { from: 0.35, reach: 2.2, dig: 1.5, lift: 2600, near: 1.5, gait: 1.2, flee: 1.3, home: 650 },
};

// Waves of the campaign that are hard enough by themselves: what would cost a keeper too much there stays away.
const APART = { throne: { thief: [4], hauler: [10], dark: [9] }, thornwood: { thief: [8] } };

Object.assign(IsoGame.prototype, {
  initSurprises() {
    this.wasDark = false;
    this.darkLook = 0;
    this.surprises = []; // the plans, one for every twelve waves
    this.listen('td:spawn', ({ e }) => {
      if (e && e.type === 'hauler') {
        e.under = true;
        e.speedMul = SURPRISE.hauler.dig;
      }
      if (!e || e.type !== 'thief' || e.back) return;
      e.sneak = e.under = true;
      e.veiled = 0.62;
      e.speedMul = SURPRISE.thief.sneak;
    });
    this.listen('td:ability', ({ kind, phase, x, y, radius }) => {
      if (phase !== 'impact' || kind === 'dawn') return;
      for (const e of this.enemies) if (e.lifting && Math.hypot(e.x - x, e.y - y) <= radius + 0.6) this.haulStopped(e);
    });
    this.listen('td:kill', ({ e, reward }) => this.surpriseBeaten(e, reward));
  },

  // ---------- which waves ----------
  // Whoever is on Hearthrock for the first time learns the ordinary foes first. A challenge is the same for everybody.
  // None in a voyage: its fights have three or four waves each, so nearly every one would bring a thief.
  surprisesOff() {
    const R = globalThis.Run || {};
    return !!(
      this.firstRun ||
      Waves.mode === 'voyage' ||
      (Waves.mode === 'campaign' &&
        Waves.island === 'hearthrock' &&
        !R.vs &&
        !(globalThis.Profile && Profile.stars('hearthrock') > 0))
    );
  },
  surpriseFor(w) {
    if (!(w > 2) || w > TOTAL_WAVES || this.surprisesOff()) return null;
    const b = Math.floor((w - 1) / 12);
    return (this.surprises[b] || (this.surprises[b] = this.planSurprises(b))).find((o) => o.w === w) || null;
  },
  // Twelve waves: one early, one late, or both, and then never the same guest twice. Waves with a boss or special ground stay
  // as they are, and those with extra foes or a champion are taken less often.
  planSurprises(b) {
    const rnd = makeRng(((this.mapSeed || 1) * 977 + b * 7919 + 31) >>> 0),
      roads = (this.path.lanes || [0]).length,
      out = [];
    const apart = (Waves.mode === 'campaign' && APART[Waves.island]) || {};
    const add = (type, list) => {
      const bag = [];
      for (const k of list) {
        const w = 12 * b + k;
        if (w > TOTAL_WAVES || w % 6 === 0 || highTide(w) || erupts(w) || darkens(w)) continue;
        if (apart[type] && apart[type].includes(w)) continue;
        for (let i = dareWave(w) || waveAt(w).champion ? 1 : 2; i > 0; i--) bag.push(w);
      }
      const w = bag[Math.floor(rnd() * bag.length)];
      if (w) out.push({ w, type, lane: Math.floor(rnd() * roads) });
    };
    const how = rnd(),
      late = rnd();
    if (how < 0.75) add('thief', [3, 4, 5]); // a hauler would hurt too much while there are only a few towers
    if (how >= 0.25 || !out.length)
      add(late < 0.5 ? 'hauler' : late < 0.8 || out.length ? 'dark' : 'thief', [7, 8, 9, 10, 11]);
    return out;
  },
  withSurprise(w, queue) {
    const s = this.surpriseFor(w);
    if (!s || s.type === 'dark') return queue;
    const last = queue.length ? queue[queue.length - 1].at : 0;
    queue.push({ at: last * (s.type === 'thief' ? 0.1 : 0.3) + 1200, type: s.type, lane: s.lane });
    return queue.sort((a, b) => a.at - b.at);
  },

  // ---------- every frame, after the foes have moved ----------
  stepSurprises(delta) {
    const list = this.enemies;
    this.stepDark();
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.hp <= 0 || e.leaked || e.travel < 0) continue;
      if (e.type === 'thief') this.stepThief(e, delta);
      else if (e.type === 'hauler') this.stepHauler(e);
    }
  },
  darkNow() {
    if (!this.waveActive || this.over) return false;
    const s = this.surpriseFor(this.wave);
    return !!s && s.type === 'dark';
  },
  darkLights() {
    const S = SURPRISE.dark,
      out = [],
      p = { x: 0, y: 0 };
    const seen = new Set();
    for (let i = 0; i < (this.path.lanes || [0]).length; i++) {
      this.posInto(this.laneOf({ lane: i }).total, p, i);
      const at = p.x.toFixed(1) + ',' + p.y.toFixed(1);
      if (!seen.has(at)) out.push({ x: p.x, y: p.y, r: S.keep, kind: 'keep' }); // roads that end at one door share its light
      seen.add(at);
    }
    for (const t of this.towers) {
      if (t.carried || t.flooded || t.silencedUntil > this.gameTime) continue; // a silenced tower is dark
      if (t.key === 'beacon') out.push({ x: t.x, y: t.y, r: Math.max(S.fire, t.eff.range), kind: 'beacon' });
      else if (this.elemOf(t, 'fire')) out.push({ x: t.x, y: t.y, r: S.fire, kind: 'fire' });
    }
    if (this.heroUp()) out.push({ x: this.hero.x, y: this.hero.y, r: S.wren, kind: 'wren' });
    return out;
  },
  stepDark() {
    const now = this.gameTime,
      dark = this.darkNow();
    if (!dark && !this.wasDark) return;
    if (dark && now < this.darkLook) return; // ten times a second is enough
    this.darkLook = now + SURPRISE.dark.look;
    this.wasDark = dark;
    const lights = dark && !(this.revealUntil > now) ? this.darkLights() : null; // Dawnlight shows everything
    for (const e of this.enemies)
      e.unlit =
        !!lights && !e.burn && !lights.some((l) => (l.x - e.x) * (l.x - e.x) + (l.y - e.y) * (l.y - e.y) <= l.r * l.r);
  },
  stepThief(e, delta) {
    const S = SURPRISE.thief;
    if (e.back) {
      e.veiled = Math.max(0, e.veiled - delta / 300);
      return;
    }
    if (this.laneOf(e).total - e.travel > S.stop) return;
    e.loot = Math.max(0, Math.min(Math.floor(this.gold), S.gold(this.wave)));
    this.gold -= e.loot;
    this.turnBack(e);
    e.holdUntil = this.gameTime + S.grab;
    this.events.emit('td:steal', { e, gold: e.loot, ms: S.grab });
  },
  // From here on it walks to the gate. walkedTo: where it turned (the drawing needs it).
  turnBack(e) {
    e.sneak = e.under = e.up = false;
    e.back = true;
    e.walkedTo = e.travel;
    e.speedMul = e.type !== 'hauler' ? SURPRISE.thief.run : e.carry ? SURPRISE.hauler.gait : SURPRISE.hauler.flee;
  },
  stepHauler(e) {
    const S = SURPRISE.hauler,
      now = this.gameTime;
    if (e.back) return;
    const t = e.lifting;
    if (t) {
      const h = this.heroUp() && this.hero;
      if (!this.towers.includes(t) || (h && Math.hypot(h.x - e.x, h.y - e.y) <= S.near)) this.haulStopped(e);
      else if (now >= e.liftAt) {
        e.lifting = null;
        e.carry = t;
        t.carried = e;
        t.hauledAt = now;
        t.silencedUntil = Infinity;
        t.cool = 0;
        this.turnBack(e);
        if (this.selTower === t) this.selTower = null;
        this.refreshPanel();
        this.events.emit('td:haul', { e, t });
      }
      return;
    }
    if (!e.aim || !this.towers.includes(e.aim)) {
      e.aim = this.haulAim(e);
      if (e.aim) this.events.emit('td:haulAim', { e, t: e.aim });
    }
    if (e.travel < (e.aim ? e.aimAt : this.laneOf(e).total * 0.6)) return;
    e.up = true;
    this.events.emit('td:burrow', { e, under: false });
    if (!e.aim) {
      this.haulStopped(e); // nothing to take: it runs home
      return;
    }
    e.lifting = e.aim;
    e.liftAt = e.holdUntil = now + S.lift;
    this.events.emit('td:haulStart', { e, t: e.aim, ms: S.lift });
  },
  // The tower it goes for: of those near the road ahead, the one with the most gold in it, and of equals the one nearest to
  // the keep. Never a Beacon, never the only tower, and with four or more never the best of all. e.aimAt: where on the road it comes up.
  haulAim(e) {
    const S = SURPRISE.hauler,
      list = this.towers.filter((t) => t.key !== 'beacon' && !t.carried),
      total = this.laneOf(e).total,
      p = { x: 0, y: 0 };
    let best = null;
    if (list.length < 2) return null;
    if (list.length > 3) list.splice(list.indexOf(list.reduce((a, b) => (b.spent > a.spent ? b : a))), 1);
    for (const t of list) {
      let bd = S.reach * S.reach,
        at = -1;
      for (let d = Math.max(e.travel, total * S.from); d < total - 1; d += 0.25) {
        this.posInto(d, p, e.lane);
        const q = (t.x - p.x) * (t.x - p.x) + (t.y - p.y) * (t.y - p.y);
        if (q < bd - 1e-6) {
          bd = q;
          at = d;
        }
      }
      if (at < 0 || (best && (t.spent < best.spent || (t.spent === best.spent && at <= e.aimAt)))) continue;
      best = t;
      e.aimAt = at;
    }
    return best;
  },
  // Wren stood in its way, a spell hit it, or the tower was sold: it runs back to the gate with empty hands.
  haulStopped(e) {
    const t = e.lifting || null;
    e.lifting = null;
    e.holdUntil = this.gameTime + 500;
    this.turnBack(e);
    this.events.emit('td:haulMiss', { e, t });
  },

  // ---------- how it ends ----------
  surpriseBeaten(e, reward) {
    if (!e) return;
    if (e.type === 'thief') {
      const gold = e.loot || 0;
      e.loot = 0;
      this.gold += gold;
      this.events.emit('td:stealBack', { e, gold, reward });
    }
    const t = e.carry;
    if (!t) return;
    e.carry = null;
    t.carried = null;
    t.silencedUntil = t.homeUntil = this.gameTime + SURPRISE.hauler.home; // it flies home, and works again once it stands
    this.events.emit('td:haulBack', { e, t, ms: SURPRISE.hauler.home });
  },
  // It has reached the gate (stepEnemies).
  surpriseGone(e) {
    if (e.type === 'thief') {
      this.events.emit('td:stealGone', { e, gold: e.loot || 0 });
      return;
    }
    const t = e.carry;
    if (!t) return;
    e.carry = t.carried = null;
    const gold = t.spent;
    this.sellTower(t, true);
    this.events.emit('td:haulGone', { e, t, gold });
  },
  // A run left while the guest still walked (bringBack): a thief keeps its sack, a hauler digs for a tower again.
  surpriseReturns(e, o) {
    if (e.type !== 'thief' || !o.back) return;
    e.loot = Math.max(0, Math.round(Number(o.loot) || 0));
    this.turnBack(e);
    e.veiled = 0;
  },
});
