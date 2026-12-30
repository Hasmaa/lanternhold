// Ruins: three old buildings on every island that the player can repair, and then improve once. Each does one thing no
// tower does. Which ones an island has is fixed (RUIN_SETS), where they stand comes with the map (placeRuins in map_gen.js).
// Loaded after combat.js. Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
//   this.ruins            [{ key, kind, c, r, x, y, level }], level 0 ruined, 1 repaired, 2 improved
//   repairRuin(o)         pays for the next level; td:repair { o, kind, level, cost }
//   ruinPower(kind)       what that building gives now, 0 while it is ruined or not on this island
// Test hook: ?ruins=1 or 2 starts with every building at that level.
'use strict';

// v: what level 1 and level 2 give. cost: gold for each level. r: tiles it reaches, for those that help towers near them.
// text(v) is what the label says. tall: height of the model in world units, for picking it by its walls.
globalThis.RUIN_KINDS = {
  mill: {
    name: 'Windmill',
    cost: [50, 90],
    v: [16, 38],
    color: 0xf0d890,
    tall: 69,
    text: (v) => `Pays ${v} gold after every wave`,
  },
  mine: {
    name: 'Gold mine',
    cost: [50, 90],
    v: [0.2, 0.4],
    color: 0xffc94d,
    tall: 45,
    text: (v) => `Foes drop ${Math.round(v * 100)}% more gold`,
  },
  forge: {
    name: 'Forge',
    cost: [50, 90],
    v: [0.3, 0.5],
    r: 2.9,
    color: 0xff9a4a,
    tall: 54,
    text: (v) => `Upgrades cost ${Math.round(v * 100)}% less for towers near it`,
  },
  watch: {
    name: 'Watchtower',
    cost: [50, 90],
    v: [0.5, 1],
    r: 2.9,
    color: 0x9fd0ff,
    tall: 76,
    text: (v) => `Towers near it shoot ${v === 1 ? '1 tile' : 'half a tile'} further`,
  },
  shrine: {
    name: 'Shrine',
    cost: [45, 80],
    v: [0.3, 0.5],
    color: 0xc8a0ff,
    tall: 52,
    text: (v) => `Abilities are ready ${Math.round(v * 100)}% sooner`,
  },
  chapel: {
    name: 'Chapel',
    cost: [60, 100],
    v: [1, 2],
    color: 0xffe9b0,
    tall: 74,
    text: (v) => `Gives back ${v === 1 ? '1 lost life' : v + ' lost lives'} after every wave`,
  },
  ballista: {
    name: 'Old ballista',
    cost: [80, 130],
    v: [5000, 3200],
    color: 0xffb0a0,
    tall: 45,
    text: (v) => `Shoots the toughest foe on the island every ${v / 1000} s`,
  },
};
globalThis.RUIN_SETS = {
  hearthrock: ['forge', 'watch', 'mill'],
  saltmarsh: ['watch', 'mill', 'ballista'],
  cinderpeak: ['forge', 'mine', 'shrine'],
  thornwood: ['watch', 'shrine', 'chapel'],
  throne: ['forge', 'chapel', 'ballista'],
};
const BOLT_MS = 420; // flight of the ballista's bolt

Object.assign(IsoGame.prototype, {
  initRuins() {
    const m = typeof location !== 'undefined' && /[?&]ruins=([12])/.exec(location.search || ''),
      start = m ? +m[1] : 0;
    this.ruins = [...RUINS].map(([key, kind]) => {
      const [c, r] = key.split(',').map(Number);
      return { key, kind, def: RUIN_KINDS[kind], c, r, x: c + 0.5, y: r + 0.5, level: start, at: -1e9 };
    });
    this.ruinOffer = null;
    this.boltCool = 0;
    this.listen('td:waveClear', () => {
      const life = this.ruinPower('chapel');
      if (life) this.lives = Math.max(this.lives, Math.min(this.maxLives || 20, this.lives + life));
    });
  },

  ruinAt(c, r) {
    return (this.ruins || []).find((o) => o.c === c && o.r === r) || null;
  },
  ruinPower(kind) {
    let v = 0;
    for (const o of this.ruins || []) if (o.kind === kind && o.level) v = Math.max(v, o.def.v[o.level - 1]);
    return v;
  },
  // Price of the next level, or 0 when there is none.
  ruinCost(o) {
    return o.level > 1 ? 0 : Math.round(o.def.cost[o.level] * COSTS.repair);
  },
  repairRuin(o) {
    const cost = this.ruinCost(o);
    if (!cost || this.over) return false;
    if (this.gold < cost) {
      this.showMsg(`${cost - this.gold} more gold needed`, 900, 'error');
      return false;
    }
    this.gold -= cost;
    o.level++;
    o.at = this.gameTime;
    this.ruinOffer = null;
    if (o.kind === 'ballista') this.boltCool = Math.min(this.boltCool, 900);
    this.refreshBuffs();
    if (!W3.on) this.redrawMap(); // the 3D world looks at the levels itself
    this.events.emit('td:repair', { o, kind: o.kind, level: o.level, cost, c: o.c, r: o.r });
    if (!this.labelled(o)) this.showMsg(o.def.text(o.def.v[o.level - 1]), 2200);
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
    return true;
  },
  // The label under the mouse already says it all about this ruin.
  labelled(o) {
    return !!(this.live && !byFinger() && this.hover && this.hover.c === o.c && this.hover.r === o.r);
  },
  // Two clicks repair, so a slip of the hand costs nothing: the first says what it costs, the second pays.
  useRuin(o) {
    const cost = this.ruinCost(o),
      offer = this.ruinOffer,
      name = o.def.name.toLowerCase();
    this.ruinOffer = null;
    if (!cost) {
      this.showMsg(`${o.def.name}: ${o.def.text(o.def.v[1])}`, 1600);
      return;
    }
    if (this.gold < cost) {
      this.flashBad(o.c, o.r);
      this.showMsg(`${cost - this.gold} more gold needed for the ${name}`, 1200, 'error');
      return;
    }
    if (offer && offer.o === o && this.time.now < offer.until) {
      this.repairRuin(o);
      return;
    }
    this.ruinOffer = { o, until: this.time.now + 4000 };
    if (!this.labelled(o))
      this.showMsg(handWords(`Click again to ${o.level ? 'improve' : 'repair'} the ${name} for ${cost} gold`), 2400);
  },

  // ---------- what they do ----------
  // Called by effectiveStats: a watchtower lends its view to the towers near it.
  ruinStats(s, t) {
    for (const o of this.ruins || [])
      if (o.kind === 'watch' && o.level && this.nearRuin(o, t)) s.range += o.def.v[o.level - 1];
  },
  nearRuin(o, t) {
    return Math.hypot(t.x - o.x, t.y - o.y) <= o.def.r;
  },
  // What an upgrade costs this tower: less beside a forge.
  upgradeCost(t, id) {
    let k = 1;
    for (const o of this.ruins || [])
      if (o.kind === 'forge' && o.level && this.nearRuin(o, t)) k = Math.min(k, 1 - o.def.v[o.level - 1]);
    return Math.round(nodeCost(t.def, id) * k);
  },
  // The ballista: one heavy bolt at the foe with the most health left, wherever it is. Hidden foes are safe from it.
  boltDamage(wave = this.depth()) {
    return 26 + 10 * Math.max(1, wave);
  },
  stepRuins(delta) {
    const every = this.ruinPower('ballista');
    if (!every || !(delta > 0)) return;
    this.boltCool = Math.max(0, this.boltCool - delta);
    if (this.boltCool > 0) return;
    let e = null;
    for (const q of this.enemies)
      if (this.canHit(null, q) && !(q.veiled > HIDDEN_AT && !(q.revealUntil > this.gameTime)) && (!e || q.hp > e.hp))
        e = q;
    if (!e) return;
    this.boltCool = every;
    const o = this.ruins.find((q) => q.kind === 'ballista');
    this.events.emit('td:ruinShot', { o, e, ms: BOLT_MS });
    this.defer(BOLT_MS, () => {
      if (!this.canHit(null, e)) return;
      this.events.emit('td:ruinHit', { o, e });
      const a = proj(o.x, o.y),
        b = proj(e.x, e.y);
      this.damageEnemy(e, this.boltDamage(), 'phys', { direct: true, dir: Math.atan2(b.sy - a.sy, b.sx - a.sx) });
    });
  },
});
