// Extra foes: before every third wave the player may add a few foes that carry gold. More danger, more gold, never a must.
//   dareFor(w)          what is on offer for wave w: { w, type, n, gold }, or null. The same for the same seed.
//   this.dareOn         the wave the player has said yes for, or 0. toggleDare() switches it (td:dare { on, dare }).
//   withDare(w, queue)  the wave's spawn queue with the extra foes in it (called by startWave)
// The line on the forecast card and the coins are in src/ui/dare_ui.js.
// e.purse: the gold a foe carries, paid on top when it falls (td:purse { e, gold }). A foe that gets through keeps it.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

const DARE = {
  threat: (w) => 6 + 2 * w, // how much is added, in THREAT_COST
  gold: (w) => 22 + 4.5 * w, // in all, for the lot
  // Foes every defence can hurt, and that fall alone: no flyers, no packs, nothing that digs or splits.
  types: ['grunt', 'runner', 'shield', 'tank'],
};
// The offer keeps out of the waves with high tide or eruptions, on Hearthrock out of the first season.
// In a fight of a voyage it is always the second wave.
globalThis.dareWave = (w) => {
  if (Waves.leg) return w === 2;
  return (
    w % 3 === (['tide', 'vent'].includes(GROUND_OF[Waves.biome]) ? 1 : 2) && w > (Waves.biome === 'hearthrock' ? 3 : 1)
  );
};

Object.assign(IsoGame.prototype, {
  initDares() {
    this.dareOn = 0;
    this.dares = new Map();
    this.purses = 0; // gold carriers on the road
    this.listen('td:kill', ({ e }) => {
      if (!e || !e.purse) return;
      this.purses--;
      this.events.emit('td:purse', { e, gold: e.purse });
    });
    this.listen('td:leak', ({ e }) => {
      if (e && e.purse) this.purses--;
    });
    this.input?.keyboard?.on('keydown-W', () => {
      if (!this.uiBusy()) this.toggleDare();
    });
  },
  dareFor(w) {
    if (!(w <= TOTAL_WAVES) || !dareWave(w)) return null;
    if (!this.dares.has(w)) {
      const rnd = makeRng(((this.mapSeed || 1) * 131 + w * 7919) >>> 0),
        met = new Set();
      for (let i = 1; i <= w; i++) for (const u of waveSpec(i)) met.add(u.type);
      const list = DARE.types.filter((t) => met.has(t)),
        type = list[Math.floor(rnd() * list.length)];
      if (!type) this.dares.set(w, null);
      else {
        const far = w + (Waves.leg ? Waves.leg.from : 0),
          n = Math.min(16, Math.max(2, Math.round(DARE.threat(far) / THREAT_COST[type])));
        this.dares.set(w, { w, type, n, gold: Math.round(DARE.gold(far) / n) * n });
      }
    }
    return this.dares.get(w);
  },
  toggleDare() {
    const d = (!this.waveActive || this.canCall()) && !this.over && this.dareFor(this.wave + 1);
    if (!d) return false;
    this.dareOn = this.dareOn === d.w ? 0 : d.w;
    this.events.emit('td:dare', { on: !!this.dareOn, dare: d });
    return true;
  },
  // The extra foes walk in the middle of the wave, one road after the other.
  withDare(w, queue) {
    const d = this.dareOn === w && this.dareFor(w);
    this.dareOn = 0;
    if (!d) return queue;
    const last = queue.length ? queue[queue.length - 1].at : 0,
      roads = (this.path.lanes || [0]).length;
    for (let i = 0; i < d.n; i++)
      queue.push({ at: last * 0.3 + i * 900, type: d.type, lane: i % roads, purse: d.gold / d.n });
    return queue.sort((a, b) => a.at - b.at);
  },
});
