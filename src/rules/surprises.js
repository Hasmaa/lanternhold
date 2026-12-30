// Surprises: one or two waves of a run bring a guest of their own, told on the forecast card (src/ui/surprise_ui.js).
//   thief    sneaks past everybody to the keep, takes a sack of the player's gold and runs back along the road. Whoever stops it
//            before the gate has the gold again, and what it carried of its own (its reward).
//   hauler   walks most of the way to the keep, picks up the tower nearest to it, and carries it back to the gate. When it falls, the tower
//            stands in its place again. When it gets away, the player has all the gold back that went into the tower.
//   surpriseFor(w)   { w, type, lane } for wave w, or null. The same for the same seed; nothing here takes from this.rng.
//   e.back           this foe walks from the keep to the gate (stepEnemies, paceOf). At the gate it is gone and costs no lives.
//   e.sneak          a thief on its way in. It counts as e.under too, so nothing can reach it.
//   e.loot           the gold in its sack          e.carry, t.carried   the tower on a hauler's shoulders, and who has it
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

globalThis.SURPRISE = {
  thief: { gold: (w) => 5 * Math.round((30 + 9 * w) / 5), sneak: 1.35, stop: 1.3, grab: 900 },
  // from: the share of the road it walks before it looks for a tower; gait: its pace with one on its shoulders
  hauler: { from: 0.6, reach: 2.2, lift: 1300, gait: 0.7, home: 650 },
};

Object.assign(IsoGame.prototype, {
  initSurprises() {
    this.surprises = []; // the plans, one for every twelve waves
    this.listen('td:spawn', ({ e }) => {
      if (!e || e.type !== 'thief' || e.back) return;
      e.sneak = e.under = true;
      e.veiled = 0.62;
      e.speedMul = SURPRISE.thief.sneak;
    });
    this.listen('td:kill', ({ e, reward }) => this.surpriseBeaten(e, reward));
  },

  // ---------- which waves ----------
  // Whoever is on Hearthrock for the first time learns the ordinary foes first. A challenge is the same for everybody.
  surprisesOff() {
    const R = globalThis.Run || {};
    return !!(
      this.firstRun ||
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
    const pick = (list) => {
      const bag = [];
      for (const k of list) {
        const w = 12 * b + k;
        if (w > TOTAL_WAVES || w % 6 === 0 || highTide(w) || erupts(w) || darkens(w)) continue;
        for (let i = dareWave(w) || waveAt(w).champion ? 1 : 2; i > 0; i--) bag.push(w);
      }
      return bag[Math.floor(rnd() * bag.length)] || 0;
    };
    const how = rnd(),
      early = how < 0.75 ? pick([3, 4, 5]) : 0,
      late = how >= 0.25 ? pick([7, 8, 9, 10, 11]) : 0;
    const add = (w, type) => {
      if (w) out.push({ w, type, lane: Math.floor(rnd() * roads) });
    };
    add(early, 'thief'); // a hauler would hurt too much while there are only a few towers
    add(late, early || rnd() < 0.5 ? 'hauler' : 'thief');
    return out;
  },
  withSurprise(w, queue) {
    const s = this.surpriseFor(w);
    if (!s) return queue;
    const last = queue.length ? queue[queue.length - 1].at : 0;
    queue.push({ at: last * (s.type === 'thief' ? 0.1 : 0.3) + 1200, type: s.type, lane: s.lane });
    return queue.sort((a, b) => a.at - b.at);
  },

  // ---------- every frame, after the foes have moved ----------
  stepSurprises(delta) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.hp <= 0 || e.leaked || e.travel < 0) continue;
      if (e.type === 'thief') this.stepThief(e, delta);
      else if (e.type === 'hauler') this.stepHauler(e);
    }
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
    e.sneak = e.under = false;
    e.back = true;
    e.walkedTo = e.travel;
    e.speedMul = e.type === 'hauler' ? SURPRISE.hauler.gait : 1;
  },
  stepHauler(e) {
    const S = SURPRISE.hauler,
      now = this.gameTime,
      t = e.lifting;
    if (e.back) return;
    if (t) {
      if (e.stunUntil > now || !this.towers.includes(t)) {
        e.lifting = null; // stunned, or the tower was sold: it lets go and tries again
        e.liftAt = now + S.lift;
        e.holdUntil = Math.min(e.holdUntil, now);
        this.events.emit('td:haulMiss', { e, t });
      } else if (now >= e.liftAt) {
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
    if (e.liftAt > now || e.stunUntil > now || e.travel < this.laneOf(e).total * S.from) return;
    let best = null,
      bd = S.reach * S.reach;
    for (const q of this.towers) {
      if (q.key === 'beacon' || q.carried) continue;
      const d = (q.x - e.x) * (q.x - e.x) + (q.y - e.y) * (q.y - e.y);
      if (d <= bd) {
        bd = d;
        best = q;
      }
    }
    if (!best) return;
    e.lifting = best;
    e.liftAt = e.holdUntil = now + S.lift;
    this.events.emit('td:haulStart', { e, t: best, ms: S.lift });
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
  // A run left while the guest still walked (bringBack): a thief keeps its sack, a hauler comes for a tower again.
  surpriseReturns(e, o) {
    if (e.type !== 'thief' || !o.back) return;
    e.loot = Math.max(0, Math.round(Number(o.loot) || 0));
    this.turnBack(e);
    e.veiled = 0;
  },
});
