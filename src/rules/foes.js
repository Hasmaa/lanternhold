// Foes: who can be hit by what, and what each special foe does (numbers in enemy_defs.js, bosses in bosses.js).
//   canHit(t, e)       the one targeting rule: every tower loop asks it
//   stepFoes(delta)    digging, veils, hexes, banners, mending and boss spells, once per frame after the foes moved
//   foeDied(e)         slimes split, volatile foes burst
//   silenceTower(...)  everything that shuts a tower up goes through here (beacons resist it)
//   this.foeMods       the run's modifiers on foes and gold: difficulty x twists x FOE_TUNING. Boons may change them.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// Towers whose shots stay on the ground.
globalThis.GROUND_ONLY = { cannon: true, thorn: true };
const HIDDEN_AT = 0.5; // a foe veiled more than this cannot be aimed at
const REVEAL_MS = 250,
  VEIL_MS = 900; // how long a shade takes to come into sight, and to fade again
const BANNER_TICK = 120,
  LOOK_TICK = 120; // banners and shades look around this often

Object.assign(IsoGame.prototype, {
  initFoes() {
    const d = Waves.scale;
    this.foeMods = Object.assign({}, Waves.mods);
    this.lives = this.maxLives = Math.max(1, Math.round(d.lives * (this.foeMods.lives || 1)));
    this.gold = Math.round(d.gold0 * (this.foeMods.purse || 1));
    this.roadHp = Math.pow(this.roadGuard() / ROAD_GUARD.usual[Waves.biome], ROAD_GUARD.pull[Waves.biome]);
    this.goldCarry = 0;
    this.flawlessStreak = 0;
    this.lastClearAt = undefined;
    this.autoStartAt = undefined;
    this.stragglers = null;
    this.revealUntil = 0; // game time until which every hidden foe is in sight (Dawnlight sets it: revealFoes)
    this.bannerAcc = 0;
  },

  // How well this road can be guarded: the road in reach (2.7 tiles, in half tiles) of the six best free tiles.
  // A road that crosses or folds back on itself is far easier to hold than a plain bend.
  roadGuard() {
    const near = [],
      road = this.roadSamples();
    for (const k of this.owned) {
      if (this.path.cells.has(k) || BLOCKS[k] || RUINS.has(k)) continue;
      const [c, r] = k.split(',').map(Number);
      let n = 0;
      for (const p of road) if (Math.hypot(p.x - c - 0.5, p.y - r - 0.5) <= 2.7) n++;
      near.push(n);
    }
    return (
      near
        .sort((a, b) => b - a)
        .slice(0, 6)
        .reduce((a, n) => a + n, 0) / 6
    );
  },

  // ---------- who can be hit ----------
  // Whether tower t (or null for the keeper's own spells and reactions) can hit foe e now. Underground foes are out of
  // everyone's reach. Towers cannot aim at a veiled foe, and cannon and thorn cannot reach a flying one (but a Briar Bow can: eff.air).
  canHit(t, e) {
    if (e.hp <= 0 || e.leaked || e.travel < 0 || e.under) return false;
    if (!t) return true;
    if (e.veiled > HIDDEN_AT && !(e.revealUntil > this.gameTime)) return false;
    return !(e.def && e.def.fly && GROUND_ONLY[t.key] && !t.eff.air);
  },

  // The def a foe fights with. Affixes, champions and bosses change the base numbers; shared defs are built once.
  foeDef(type, affix, elite, boss) {
    const base = ENEMIES[type];
    if (boss) return bossDef(boss.id, boss.lesser);
    if (!affix && !elite) return base;
    const store = foeDefs,
      key = type + '+' + affix;
    let def = affix ? store[key] : base;
    if (!def) {
      const a = AFFIXES[affix];
      def = store[key] = Object.assign({}, base, {
        hp: base.hp * a.hp,
        speed: base.speed * a.speed,
        reward: Math.max(base.reward + 1, Math.round(base.reward * a.reward)),
      });
      if (affix === 'stout') def.r = base.r * 1.15;
    }
    if (!elite) return def;
    return Object.assign({}, def, {
      speed: def.speed * (elite.speedMul || 1),
      lives: elite.lives || base.lives,
      reward: elite.reward || base.reward,
      r: elite.r || base.r * 1.35,
      armor: elite.armor ?? base.armor,
    });
  },

  // Damage multiplier from what a foe is doing or carrying, on top of its armour and resists (rules.js resistMul).
  foeMul(e, type) {
    let m = 1;
    if (e.bannerUntil > this.gameTime) m *= 1 - e.bannerWard;
    if (e.affix === 'warded' && type !== 'phys') m *= AFFIXES.warded.elemental;
    if (type === 'phys' && this.foeMods.armor) m *= 1 - this.foeMods.armor;
    if (e.staggerUntil > this.gameTime) m *= STAGGER.mul; // his spell was broken (bosses.js)
    if (e.crack > 0 && type === 'phys') m *= (1 - e.def.armor * (1 - e.crack)) / (1 - e.def.armor);
    return m;
  },

  // ---------- every frame ----------
  stepFoes(delta) {
    const list = this.enemies,
      n = list.length,
      now = this.gameTime;
    if (!n || !delta) return;
    this.bannerAcc += delta;
    const look = this.bannerAcc >= BANNER_TICK;
    if (look) this.bannerAcc = 0;
    for (let i = 0; i < n; i++) {
      const e = list[i],
        d = e.def;
      if (e.hp <= 0 || e.leaked || e.travel < 0) continue;
      if (d.dig) this.stepDig(e, d.dig);
      if (d.veil || e.hideUntil) this.stepVeil(e, delta);
      if (d.hex) this.stepHex(e, d.hex);
      if (look && d.banner) this.stepBanner(e, d.banner);
      if (e.affix === 'mending' && e.hp < e.maxHp && now - (e.hitAt ?? -1e9) > AFFIXES.mending.calm)
        e.hp = Math.min(e.maxHp, e.hp + (e.maxHp * AFFIXES.mending.regen * delta) / 1000);
      if (e.boss) this.stepBoss(e, delta);
    }
  },

  // Burrower: it stops, digs in (td:burrow), runs below ground and comes up again. Chilled ground holds it up.
  stepDig(e, dig) {
    const now = this.gameTime;
    if (e.under) {
      if (e.travel < e.upAt) return;
      e.under = false;
      e.digAt = e.travel + dig.walk;
      e.holdUntil = now + dig.rise;
      this.events.emit('td:burrow', { e, under: false });
      return;
    }
    if (e.digAt === undefined) e.digAt = dig.first;
    const cold = e.slowUntil > now || e.stunUntil > now || e.rootUntil > now;
    if (e.digWind) {
      if (cold) {
        e.digWind = 0;
        e.holdUntil = 0;
        e.digAt = e.travel + 1;
      } // frozen ground: it gives up and walks on
      else if (now >= e.digWind) {
        e.digWind = 0;
        e.under = true;
        e.upAt = e.travel + dig.under;
        this.events.emit('td:burrow', { e, under: true });
      }
    } else if (!cold && e.travel >= e.digAt && this.laneOf(e).total - e.travel > dig.under + 2) {
      e.digWind = e.holdUntil = now + dig.windup;
    }
  },

  // Hollow Shade: e.veiled runs 1 (hidden) to 0 (in sight). Light, fire, frost and wounds that glow give it away.
  // hideUntil veils any foe for a while (the King's shroud).
  stepVeil(e, delta) {
    const now = this.gameTime,
      natural = !!e.def.veil;
    if (now >= (e.lookAt || 0)) {
      e.lookAt = now + LOOK_TICK;
      e.lit = this.litUp(e);
    }
    const hide = !e.lit && (natural || e.hideUntil > now),
      was = e.veiled;
    e.veiled = hide ? Math.min(1, was + delta / VEIL_MS) : Math.max(0, was - delta / REVEAL_MS);
    if (was > HIDDEN_AT && e.veiled <= HIDDEN_AT) this.events.emit('td:reveal', { e });
    if (!natural && !(e.hideUntil > now) && e.veiled <= 0) e.hideUntil = 0;
  },

  litUp(e) {
    const now = this.gameTime;
    if (this.revealUntil > now || e.revealUntil > now || e.slowUntil > now || e.burn) return true;
    const r = (e.def.veil || ENEMIES.wraith.veil).r;
    for (let i = 0; i < this.towers.length; i++) {
      const t = this.towers[i];
      if (t.silencedUntil > now) continue; // a darkened tower gives no light
      const reach =
        t.key === 'beacon' ? Math.max(r, t.eff.range) : this.elemOf(t, 'ice') || this.elemOf(t, 'fire') ? r : 0;
      if (reach && (t.x - e.x) * (t.x - e.x) + (t.y - e.y) * (t.y - e.y) <= reach * reach) return true;
    }
    return false;
  },

  // Shows every hidden foe for ms (Dawnlight). One foe alone: set e.revealUntil.
  revealFoes(ms) {
    this.revealUntil = Math.max(this.revealUntil, this.gameTime + ms);
  },

  // Sapper: a wind-up (td:hexCast { e, t, ms }), then the tower falls silent. A stun during the wind-up breaks it.
  stepHex(e, hex) {
    const now = this.gameTime;
    if (e.hexAt === undefined) e.hexAt = now + hex.first;
    if (e.hexing) {
      const t = e.hexing;
      if (e.stunUntil > now) {
        e.hexing = null;
        t.hexUntil = 0;
        e.hexAt = now + hex.every * 0.5;
      } else if (now >= e.hexLands) {
        e.hexing = null;
        if (this.towers.includes(t)) this.silenceTower(t, hex.ms, e, 'hex');
      }
      return;
    }
    if (now < e.hexAt || e.stunUntil > now) return;
    let best = null,
      bd = hex.r * hex.r;
    for (let i = 0; i < this.towers.length; i++) {
      const t = this.towers[i];
      if (t.key === 'beacon' || t.hexUntil > now || t.silencedUntil > now) continue;
      const d = (t.x - e.x) * (t.x - e.x) + (t.y - e.y) * (t.y - e.y);
      if (d <= bd) {
        bd = d;
        best = t;
      }
    }
    if (!best) {
      e.hexAt = now + 300;
      return;
    }
    e.hexing = best;
    e.hexLands = e.holdUntil = now + hex.windup;
    e.hexAt = now + hex.every;
    best.hexUntil = now + hex.windup + hex.ms; // no two sappers on one tower
    this.events.emit('td:hexCast', { e, t: best, ms: hex.windup });
  },

  // Standard-bearer: the foes around the banner are quicker and tougher until it falls or they leave it behind.
  stepBanner(e, b) {
    const until = this.gameTime + BANNER_TICK * 2.5,
      r2 = b.r * b.r;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || o.def.banner || o.hp <= 0 || (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) > r2) continue;
      o.bannerUntil = until;
      o.bannerHaste = b.haste;
      o.bannerWard = b.ward;
    }
  },

  // Shuts tower t up for ms (td:silence { t, ms, e, kind }). A beacon never falls silent, and one nearby halves it.
  // kind: 'hex' 'burst' 'flood' 'scorch' 'root' 'dark'. Returns the real length, 0 when it did not take.
  silenceTower(t, ms, e = null, kind = 'hex') {
    if (t.key === 'beacon' || t.eff.steadfast || t.carried) return 0;
    ms *= this.foeMods.silence;
    for (let i = 0; i < this.towers.length; i++) {
      const b = this.towers[i];
      if (b.key === 'beacon' && Math.hypot(b.x - t.x, b.y - t.y) <= b.eff.range) {
        ms *= 0.5;
        break;
      }
    }
    if (!(ms > 0)) return 0;
    t.silencedUntil = Math.max(t.silencedUntil || 0, this.gameTime + ms);
    t.quiet = kind;
    this.events.emit('td:silence', { t, ms, e, kind });
    return ms;
  },

  // ---------- when a foe falls ----------
  foeDied(e) {
    const s = e.def.split;
    if (s) {
      const into = [],
        n = e.killType === 'fire' ? s.burnt : s.n,
        end = this.laneOf(e).total - 0.05;
      for (let k = 0; k < n; k++)
        into.push(
          this.spawnEnemy(s.type, {
            travel: Math.min(end, Math.max(0, e.travel + (k - (n - 1) / 2) * 0.3)),
            lane: e.lane,
          }),
        );
      this.events.emit('td:split', { e, into });
    }
    if (e.affix === 'volatile') {
      const b = AFFIXES.volatile.burst;
      this.events.emit('td:volatile', { e, x: e.x, y: e.y, radius: b.r });
      for (const t of this.towers) if (Math.hypot(t.x - e.x, t.y - e.y) <= b.r) this.silenceTower(t, b.ms, e, 'burst');
    }
  },
});
const foeDefs = {};
