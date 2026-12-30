// Firing: how towers pick targets, shoot, and what a hit does (projectiles, splash, chains, pierce, on-hit effects).
// Split out of combat.js; loaded right after it. Part of the IsoGame scene.
'use strict';

if (SHOT_ARC.thorn === undefined) SHOT_ARC.thorn = 0.1;
const FULL_POISON = 10; // stacks a foe can carry (boons may raise it)
const NUMB_AT = 3; // Winterbloom: poison stacks that freeze a foe over

Object.assign(IsoGame.prototype, {
  // ---------- targeting ----------
  // The enemy a tower would shoot now, by its aim mode, or null. Enemies still climbing out of the hollow are out of
  // reach. Single-target towers skip enemies whose in-flight shots already cover their HP (no overkill).
  pickTarget(t, exclude) {
    const mode = t.target || 'first',
      R = t.eff.range,
      R2 = R * R;
    const single = !(t.eff.splash > 0) && !(t.eff.chain > 0);
    let best = null,
      bv = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.canHit(t, e)) continue; // flying, underground and veiled foes
      if (exclude && exclude.length && exclude.includes(e)) continue;
      const dx = e.x - t.x,
        dy = e.y - t.y,
        d2 = dx * dx + dy * dy;
      if (d2 > R2) continue;
      if (single && (e.pendingDmg || 0) >= e.hp) continue;
      const v =
        mode === 'first'
          ? e.back
            ? 1 // a thief or a hauler on its way out goes before all others
            : e.travel - this.laneOf(e).total // nearest the keep, on any road
          : mode === 'strong'
            ? e.hp
            : mode === 'weak'
              ? -e.hp
              : -d2;
      if (!best || v > bv) {
        best = e;
        bv = v;
      }
    }
    return best;
  },

  // Whether anything on the ground can touch this enemy: alive, on the road, not flying and not burrowed.
  onRoad(e) {
    return e.hp > 0 && !e.leaked && e.travel >= 0 && !e.def.fly && !e.under;
  },

  // Up to n targets in aim order, excluding `skip` (an enemy or a list).
  targetsInRange(t, n, skip) {
    const out = [];
    const ex = Array.isArray(skip) ? skip.slice() : skip ? [skip] : [];
    for (let i = 0; i < n; i++) {
      const e = this.pickTarget(t, ex);
      if (!e) break;
      out.push(e);
      ex.push(e);
    }
    return out;
  },

  // ---------- the towers' step ----------
  // Each tower counts down its cooldown, then fires at the enemy its aim mode picks. A silenced tower (t.silencedUntil)
  // does nothing at all. Dawnlight and some boons make every clock here run faster (fireRate).
  stepTowers(delta) {
    this.stepFields(delta);
    const now = this.gameTime,
      fast = delta * this.fireRate();
    for (let i = 0; i < this.towers.length; i++) {
      const t = this.towers[i],
        s = t.eff;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - delta / 180);
      if (t.silencedUntil > now || t.flooded) continue;
      t.cool -= fast;
      if (s.steam) this.stepSteam(t, delta);
      this.stepSpecials(t, fast);
      if (t.cool > 0) continue;
      const target = this.pickTarget(t, null);
      if (!target) continue;
      this.fire(t, target);
      let cd = t.eff.cooldown;
      if (s.stoke) cd /= 1 + s.stoke.per * t.heat;
      t.cool = (t.cool < -fast ? 0 : t.cool) + cd;
    }
  },

  // ---------- firing ----------
  // One volley, plus whatever this tower does on every nth shot (rains, sky bolts, pins, an answering bell).
  fire(t, first) {
    const s = t.eff,
      now = this.gameTime;
    t.aim = Math.atan2(first.y - t.y, first.x - t.x);
    t.recoil = 1;
    t.fireAt = now;
    const n = (t.shotCount = (t.shotCount || 0) + 1);
    if (s.stoke) t.heat = Math.min(s.stoke.max, (t.heat || 0) + 1);
    Sfx.play(SHOT_SFX[t.key]);
    this.volley(t, first);
    if (s.rain && n % s.rain.every === 0) this.addRain(t, first);
    if (s.sky && n % s.sky.every === 0)
      this.skyBolt(t, this.strongestNear(t, s.range * 2) || first, s.damage * s.sky.mul, s.sky.r, s.sky.ms);
    if (s.special === 'static' && n % 5 === 0) this.skyBolt(t, first, s.damage * 2.2, 0.7, 400);
    if (t.buffs && t.buffs.echo && n % t.buffs.echo === 0) {
      this.defer(150, () => {
        const next = first.hp > 0 && !first.leaked ? first : this.pickTarget(t, null);
        if (!next || !this.towers.includes(t)) return;
        t.recoil = 1;
        this.volley(t, next);
      });
    }
  },

  // Looses the projectiles. Each is a shot in this.shots that deals its damage when it lands (resolveShot); lightning and
  // light land at once, and lightning's chain hops follow CHAIN_HOP_MS apart. td:shot carries the shots so renderers can
  // draw the flights; td:impact fires on each landing.
  volley(t, first) {
    const s = t.eff;
    const targets = s.multishot > 1 ? [first].concat(this.targetsInRange(t, s.multishot - 1, first)) : [first];
    const shots = [];
    for (let i = 0; i < targets.length; i++) shots.push(this.makeShot(t, targets[i], i));
    this.events.emit('td:shot', { t, target: first, targets, shots });
    if (t.def.type === 'lightning' || t.def.type === 'light') {
      // the main bolt (legacy fx; renderers can also draw it from the td:shot shots)
      const a1 = proj(t.x, t.y),
        a2 = proj(first.x, first.y);
      this.zapFx?.(t.def.color, a1.sx, a1.sy - 40, a2.sx, a2.sy - 10, false);
    }
    for (const shot of shots) {
      if (shot.flight <= 0) this.resolveShot(shot);
      else {
        this.shots.push(shot);
        shot.target.pendingDmg = (shot.target.pendingDmg || 0) + shot.est;
      }
    }
  },

  // The Hunt: a free arrow at a marked foe that somebody else has just hit.
  answerShot(t, e) {
    t.huntAt = this.gameTime + t.eff.hunt;
    t.aim = Math.atan2(e.y - t.y, e.x - t.x);
    t.recoil = Math.max(t.recoil, 0.6);
    const shot = this.makeShot(t, e, 0);
    shot.dmg *= 0.6;
    shot.est *= 0.6;
    this.events.emit('td:shot', { t, target: e, targets: [e], shots: [shot] });
    this.shots.push(shot);
    e.pendingDmg = (e.pendingDmg || 0) + shot.est;
  },

  // How long a tower's projectile flies to a target, in ms (0 = instant).
  flightFor(t, target) {
    switch (t.key) {
      case 'archer':
        return Math.max(180, Math.min(260, (Math.hypot(target.x - t.x, target.y - t.y) / 14) * 1000));
      case 'cannon':
        return 520;
      case 'frost':
        return 300;
      case 'fire':
        return 240;
      case 'thorn':
        return 260;
      default:
        return 0;
    }
  },

  // A projectile aimed with lead: (tx, ty) is where the target will be when it lands. Splash shots land there;
  // single-target shots follow the target and land on it.
  makeShot(t, target, i) {
    const s = t.eff;
    let dmg = s.damage * (i > 0 ? s.multiDmg : 1);
    let crit = !!s.crit && this.rng() < s.crit.chance;
    if (s.special === 'kindled' && target.burn) crit = true;
    if (crit) dmg *= Math.max(s.crit ? s.crit.mult : 0, s.special === 'kindled' ? 2.8 : 1.7);
    const flight = this.flightFor(t, target);
    let tx = target.x,
      ty = target.y;
    if (flight > 0) {
      SCRATCH_POS.seg = target.seg | 0;
      this.posInto(target.travel + (this.paceOf(target) * flight) / 1000, SCRATCH_POS, target.lane | 0);
      tx = SCRATCH_POS.x;
      ty = SCRATCH_POS.y;
    }
    const m = this.muzzleOf?.(t); // [ws/towers-and-landmarks] the muzzle tip in world px
    const p = proj(t.x, t.y);
    const splash = s.splash || (s.hotSplash && t.heat >= s.stoke.max ? s.hotSplash : 0),
      nth = t.shotCount || 0;
    return {
      id: ++this.shotSeq,
      t,
      target,
      elem: t.def.type,
      kind: t.key,
      x0: t.x,
      y0: t.y,
      sx0: m ? m.sx : p.sx,
      sy0: m ? m.sy : p.sy - 30,
      tx,
      ty,
      x: tx,
      y: ty,
      born: this.gameTime,
      flight,
      at: this.gameTime + flight,
      dmg,
      crit,
      quake: !!s.quake && nth % s.quake.every === 0,
      bounce: s.bounce,
      gift: i > 0 && i === s.multishot - 1 && this.hasBoon('extraQuiver') && t.key === 'archer' ? 'extraQuiver' : null,
      nth, // nth: which of the tower's shots this is
      splash,
      splashPct: s.splashPct,
      arc: SHOT_ARC[t.key] || 0,
      homing: !(splash > 0),
      est: splash > 0 ? 0 : dmg * this.resistMul(target, t.def.type),
    };
  },

  // Lands every shot whose flight is over. A shot can queue more (chain hops); they land on a later frame.
  stepShots() {
    const list = this.shots;
    if (!list.length) return;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (this.gameTime >= s.at) {
        this.resolveShot(s);
        continue;
      }
      if (s.homing && s.target && s.target.hp > 0 && !s.target.leaked) {
        s.tx = s.target.x;
        s.ty = s.target.y;
      }
      list[w++] = s;
    }
    list.length = w;
  },

  // A projectile lands: td:impact, then the damage. A single-target shot whose target is gone lands at the target's
  // last position and hits nothing; a splash shot always bursts where it lands.
  resolveShot(shot) {
    if (shot.gift) this.asGift(shot.gift, () => this.landShot(shot));
    else this.landShot(shot);
  },
  landShot(shot) {
    if (shot.hop) {
      this.resolveHop(shot);
      return;
    }
    const tg = shot.target,
      t = shot.t;
    if (shot.est) tg.pendingDmg = Math.max(0, (tg.pendingDmg || 0) - shot.est);
    const alive = tg.hp > 0 && !tg.leaked;
    let x = shot.tx,
      y = shot.ty;
    if (shot.homing && alive) {
      x = tg.x;
      y = tg.y;
    }
    shot.x = x;
    shot.y = y;
    const p = proj(x, y);
    this.events.emit('td:impact', {
      t,
      target: tg,
      sx: p.sx,
      sy: p.sy,
      crit: shot.crit,
      splash: shot.splash,
      shot,
      x,
      y,
      elem: shot.elem,
    });
    const s = t.eff;
    if (shot.splash > 0) {
      const R2 = shot.splash * shot.splash;
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (!this.canHit(t, o)) continue;
        const dx = o.x - x,
          dy = o.y - y;
        if (dx * dx + dy * dy > R2) continue;
        const main = o === tg;
        this.hitWith(
          t,
          o,
          main ? shot.dmg : shot.dmg * shot.splashPct,
          main && shot.crit,
          main ? t.x : x,
          main ? t.y : y,
          shot.elem,
          shot,
        );
        if (shot.quake) this.stunEnemy(o, s.quake.ms);
        if (s.special === 'frostbomb') this.chillOver(o, 450);
      }
      if (s.pool) this.addPool(t, x, y, shot.splash);
      if (s.special === 'seeds') this.addField('briar', t, x, y, 0.65, 3000);
      if (shot.quake) {
        this.addShock?.(p.sx, p.sy, 0xffe2a8, Math.round(shot.splash * TW), 420);
        this.addShock?.(p.sx, p.sy, 0xc89a5a, Math.round(shot.splash * TW * 0.6), 300);
      }
      if (shot.bounce > 0) this.skipOn(shot, x, y);
    } else {
      if (!alive || tg.under) return; // gone, or it dug in under the shot
      this.hitWith(t, tg, shot.dmg, shot.crit, t.x, t.y, shot.elem, shot);
    }
    if (s.pierce > 0) this.pierceFrom(t, tg, shot.dmg * 0.7);
    if (s.chain > 0 && !shot.skip) this.queueHop(t, shot.dmg, tg, 1, [tg]);
    if (s.breath) this.breathe(t, tg, shot.dmg * s.breath.pct);
    if (s.ice && !(shot.nth % (s.ice.every || 1))) {
      this.addField('ice', t, x, y, s.ice.r, s.ice.ms);
      if (s.ice.gift) this.giftDid(s.ice.gift);
    }
  },

  // Skipping Shell: the shell bounces on to the next foe within two tiles (else a tile further along its flight).
  skipOn(from, x, y) {
    const t = from.t,
      last = from.bounce === 1 && t.eff.lastBounce; // the one Bouncing Shells adds
    let next = null,
      best = 4;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (!this.onRoad(o)) continue;
      const d2 = (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y);
      if (d2 > 0.5 && d2 < best) {
        best = d2;
        next = o;
      }
    }
    const L = Math.hypot(x - from.x0, y - from.y0) || 1;
    let tx = x + (x - from.x0) / L,
      ty = y + (y - from.y0) / L;
    if (next) {
      SCRATCH_POS.seg = next.seg | 0;
      this.posInto(next.travel + this.paceOf(next) * 0.26, SCRATCH_POS, next.lane | 0);
      tx = SCRATCH_POS.x;
      ty = SCRATCH_POS.y;
    }
    const p = proj(x, y);
    const shot = {
      id: ++this.shotSeq,
      t,
      target: next || from.target,
      elem: from.elem,
      kind: 'skip',
      x0: x,
      y0: y,
      sx0: p.sx,
      sy0: p.sy,
      tx,
      ty,
      x: tx,
      y: ty,
      born: this.gameTime,
      flight: 260,
      at: this.gameTime + 260,
      dmg: from.dmg * (last || t.eff.bounceMul),
      gift: last ? 'ironRain' : null,
      crit: false,
      skip: true,
      quake: false,
      nth: from.nth,
      bounce: from.bounce - 1,
      splash: from.splash * 0.9,
      splashPct: from.splashPct,
      arc: 0.4,
      homing: false,
      est: 0,
    };
    this.shots.push(shot);
    this.events.emit('td:skip', { t, shot });
  },

  // Dragon Breath: everything in a cone ahead of the tower, out to its range, takes a share of the hit.
  breathe(t, main, dmg) {
    const s = t.eff,
      ca = Math.cos(t.aim),
      sa = Math.sin(t.aim),
      R2 = s.range * s.range;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === main || !this.canHit(t, o)) continue;
      const dx = o.x - t.x,
        dy = o.y - t.y,
        d2 = dx * dx + dy * dy;
      if (d2 > R2 || dx * ca + dy * sa < s.breath.cos * Math.sqrt(d2)) continue;
      this.hitWith(t, o, dmg, false, t.x, t.y);
    }
  },

  // A bolt from the sky on one foe and those next to it (Skybreaker, Spark Bow, the Storm Crown boon). t may be null.
  skyBolt(t, e, dmg, r, stunMs) {
    if (!e || e.hp <= 0) return;
    const x = e.x,
      y = e.y,
      p = proj(x, y),
      color = TOWERS.lightning.color;
    this.zapFx?.(color, p.sx - 14, p.sy - 190, p.sx, p.sy - 8, false);
    this.addShock?.(p.sx, p.sy, color, Math.round(r * TW * 0.8), 320);
    this.events.emit('td:field', { kind: 'sky', phase: 'burst', x, y, r, t, f: null });
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o.hp <= 0 || o.leaked || o.travel < 0 || o.under) continue;
      const dx = o.x - x,
        dy = o.y - y;
      if (dx * dx + dy * dy > r * r) continue;
      this.damageEnemy(o, o === e ? dmg : dmg * 0.5, 'lightning', { src: t, direct: true, crit: o === e });
      this.stunEnemy(o, stunMs);
    }
  },

  // The enemy with the most health within R of a tower, or anywhere (t null).
  strongestNear(t, R) {
    let best = null;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o.hp <= 0 || o.leaked || o.travel < 0 || o.under || o.veiled > 0.5) continue;
      if (t && (o.x - t.x) * (o.x - t.x) + (o.y - t.y) * (o.y - t.y) > R * R) continue;
      if (!best || o.hp > best.hp) best = o;
    }
    return best;
  },

  // One hit from a tower, with its on-hit effects. from (x, y) is where the blow came from, for the knock direction;
  // shot is the projectile, when there is one.
  hitWith(t, e, dmg, crit, fromX, fromY, elem, shot = null, arc = false) {
    if (e.hp <= 0 || e.leaked) return null;
    const s = t.eff,
      now = this.gameTime,
      dx = e.x - fromX,
      dy = e.y - fromY;
    const dir = Math.atan2(((dx + dy) * TH) / 2, ((dx - dy) * TW) / 2);
    if (s.special === 'pin' && e.rootUntil > now) dmg *= 2;
    const res = this.damageEnemy(e, dmg, elem || t.def.type, {
      src: t,
      crit,
      direct: true,
      dir,
      aura2: arc ? null : s.aura2,
    }); // an arc's later hops leave only their own aura
    this.flashHit?.(e, t.def.color);
    if (e.hp > 0) this.applyOnHit(t, e, res.reaction, shot);
    if (s.special) this.fusionHit(t, e, dmg, shot);
    const hunter = e.markUntil > now ? e.markBy : null; // The Hunt answers other towers' hits
    if (
      hunter &&
      hunter !== t &&
      hunter.eff.hunt &&
      e.hp > 0 &&
      now >= (hunter.huntAt || 0) &&
      !(hunter.silencedUntil > now) &&
      !hunter.flooded &&
      this.towers.includes(hunter)
    )
      this.answerShot(hunter, e);
    return res;
  },

  // A tower's status effects on a hit: chill (and Blizzard's chill around it), Glacier freezes, burn stacks, stuns,
  // poison and roots, marks, cracked armour, and the archer's finishing blow. A Melt thaws the target, so that hit
  // leaves no chill.
  applyOnHit(t, e, reaction, shot) {
    const s = t.eff,
      nth = shot ? shot.nth : 0;
    if (s.slow > 0 && reaction !== 'melt') {
      this.applySlow(e, t, s.slow, s.slowDur);
      if (s.aoeSlow > 0) {
        const R2 = s.aoeSlow * s.aoeSlow;
        for (let i = 0; i < this.enemies.length; i++) {
          const o = this.enemies[i];
          if (o === e || !this.canHit(t, o)) continue;
          if ((o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) <= R2) this.applySlow(o, t, s.slow, s.slowDur);
        }
      }
    }
    if (s.freezeEvery > 0 && (shot ? nth : t.shotCount) % s.freezeEvery === 0) {
      this.stunEnemy(e, s.freezeMs);
      if (s.iceBurst) {
        e.frozenBy = t;
        e.frozenUntil = e.stunUntil;
      }
    }
    if (s.burnDps > 0) this.applyBurn(e, s.burnDps, s.burnDur, s.spreadBurn, t, s.burnRamp);
    if (s.stun && this.rng() < s.stun.chance) this.stunEnemy(e, s.stun.ms);
    if (s.poison > 0) this.applyPoison(e, s.poison, s.poisonDps, s.poisonDur, t);
    if (s.rootEvery > 0 && shot && nth % s.rootEvery === 0) this.rootAround(t, e, s.rootMs, s.rootR);
    if (s.mark) this.markEnemy(e, t);
    if (s.crack > 0) {
      e.dent = Math.min(0.3, (e.dentUntil > this.gameTime ? e.dent : 0) + s.crack);
      e.dentUntil = this.gameTime + 5000;
    }
    if (s.exec > 0 && shot && e.hp < e.maxHp * (e.type === 'boss' ? s.exec * 0.25 : s.exec)) {
      this.damageEnemy(e, e.hp + e.maxHp, 'phys', { src: t, crit: true });
      const p = proj(e.x, e.y);
      this.addShock?.(p.sx, p.sy - 14, 0xffd34d, 26, 260);
    }
  },

  // What a fused tower does on top, for the pairs that act on a hit (see MERGE_DEFS).
  fusionHit(t, e, dmg, shot) {
    const s = t.eff,
      now = this.gameTime;
    switch (s.special) {
      case 'splinter':
        if (shot) this.shardsFrom(t, e, dmg * 0.4);
        break;
      case 'conduct':
        if (shot) this.conductFrom(t, e, dmg * 0.35);
        break;
      case 'pin':
        if (shot && shot.nth % 3 === 0 && e.hp > 0) {
          this.rootAround(t, e, 1300, 1.1);
          this.applyPoison(e, 3, t.eff.poisonDps, t.eff.poisonDur, t);
        }
        break;
      case 'numb':
        if (e.hp > 0 && e.poison && e.poison.stacks >= NUMB_AT) this.numbAround(t, e);
        break;
      case 'quicken':
        if (e.hp > 0 && e.poison && e.poison.stacks)
          this.damageEnemy(e, e.poison.stacks * e.poison.dps, 'nature', { src: t, tick: true });
        break;
      case 'scatter':
        e.scatterBy = t;
        e.scatterUntil = now + 4000;
        break;
    }
  },

  // Winterbloom: a foe that freezes over chills everyone within a tile to the bone, and passes on two stacks of poison.
  numbAround(t, e) {
    if (e.chillAt > this.gameTime) return;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (o === e || !this.canHit(t, o) || (o.x - e.x) * (o.x - e.x) + (o.y - e.y) * (o.y - e.y) > 1.44) continue;
      this.applyPoison(o, 2, t.eff.poisonDps, t.eff.poisonDur, t);
      this.chillOver(o, 900);
    }
    this.chillOver(e, 1300);
  },

  // Frost Bow: three shards fly from the target to the nearest foes within 1.2 tiles.
  shardsFrom(t, from, dmg) {
    const a = proj(from.x, from.y);
    let n = 0;
    for (let i = 0; i < this.enemies.length && n < 3; i++) {
      const o = this.enemies[i];
      if (o === from || !this.canHit(t, o)) continue;
      if ((o.x - from.x) * (o.x - from.x) + (o.y - from.y) * (o.y - from.y) > 1.44) continue;
      n++;
      const b = proj(o.x, o.y);
      this.zapFx?.(TOWERS.frost.color, a.sx, a.sy - 12, b.sx, b.sy - 10, true);
      this.damageEnemy(o, dmg, 'ice', { src: t });
      this.applySlow(o, t, t.eff.slow, t.eff.slowDur);
    }
  },

  // Storm Conduit: up to four chilled foes within 1.8 tiles of a chilled target take a share of the hit; the rest are chilled.
  conductFrom(t, from, dmg) {
    const now = this.gameTime;
    if (!(from.slowUntil > now) && from.hp > 0) return;
    const a = proj(from.x, from.y);
    let n = 0;
    for (let i = 0; i < this.enemies.length && n < 4; i++) {
      const o = this.enemies[i];
      if (o === from || !this.canHit(t, o)) continue;
      if ((o.x - from.x) * (o.x - from.x) + (o.y - from.y) * (o.y - from.y) > 3.24) continue;
      n++;
      if (!(o.slowUntil > now)) {
        this.applySlow(o, t, t.eff.slow, t.eff.slowDur);
        continue;
      } // the cold creeps on first
      const b = proj(o.x, o.y);
      this.zapFx?.(TOWERS.lightning.color, a.sx, a.sy - 10, b.sx, b.sy - 10, true);
      this.damageEnemy(o, dmg, 'lightning', { src: t });
    }
  },

  // Siege Bow: the bolt runs on through the target and hits up to s.pierce enemies behind it, in a line.
  pierceFrom(t, first, dmg) {
    const dx = first.x - t.x,
      dy = first.y - t.y,
      L = Math.hypot(dx, dy) || 1,
      ux = dx / L,
      uy = dy / L;
    let from = first,
      hits = 0;
    const done = [first];
    while (hits < t.eff.pierce) {
      let best = null,
        ba = Infinity;
      for (let i = 0; i < this.enemies.length; i++) {
        const o = this.enemies[i];
        if (!this.canHit(t, o) || done.includes(o)) continue;
        const rx = o.x - from.x,
          ry = o.y - from.y,
          along = rx * ux + ry * uy;
        if (along <= 0 || along > 1.6 || Math.abs(rx * uy - ry * ux) > 0.45) continue;
        if (along < ba) {
          ba = along;
          best = o;
        }
      }
      if (!best) break;
      this.hitWith(t, best, dmg, false, from.x, from.y);
      done.push(best);
      from = best;
      hits++;
    }
  },

  // Chain lightning: hop i lands CHAIN_HOP_MS after hop i-1 on the nearest enemy not yet struck.
  queueHop(t, dmg, from, i, hit) {
    this.shots.push({
      id: ++this.shotSeq,
      hop: i,
      t,
      dmg,
      from,
      fromX: from.x,
      fromY: from.y,
      hit,
      elem: 'lightning',
      kind: 'hop',
      born: this.gameTime,
      at: this.gameTime + CHAIN_HOP_MS,
      flight: CHAIN_HOP_MS,
      target: null,
      crit: false,
      splash: 0,
      gift: t.eff.moreHops && i > t.eff.chain - t.eff.moreHops ? 'stormglass' : null,
    });
  },

  resolveHop(h) {
    const t = h.t,
      s = t.eff;
    const fx = h.from.hp > 0 && !h.from.leaked ? h.from.x : h.fromX,
      fy = h.from.hp > 0 && !h.from.leaked ? h.from.y : h.fromY;
    let next = null,
      best = s.chainRange || 2.2;
    for (let i = 0; i < this.enemies.length; i++) {
      const o = this.enemies[i];
      if (!this.canHit(t, o) || (s.chainBack ? o === h.from : h.hit.includes(o))) continue;
      const d = Math.hypot(o.x - fx, o.y - fy);
      if (d < best) {
        best = d;
        next = o;
      }
    }
    if (!next) return;
    const dmg = h.dmg * Math.pow(s.chainFalloff || 0.75, h.hop);
    const a = proj(fx, fy),
      b = proj(next.x, next.y);
    this.zapFx?.(TOWERS.lightning.color, a.sx, a.sy - 10, b.sx, b.sy - 10, true);
    h.target = next;
    h.x = next.x;
    h.y = next.y;
    this.events.emit('td:impact', {
      t,
      target: next,
      sx: b.sx,
      sy: b.sy,
      crit: false,
      splash: 0,
      shot: h,
      x: next.x,
      y: next.y,
      elem: 'lightning',
      hop: h.hop,
      fromX: fx,
      fromY: fy,
    });
    this.hitWith(t, next, dmg, false, fx, fy, 'lightning', null, true);
    if (s.plasma && next.hp > 0) this.applyBurn(next, s.plasma.dps, s.plasma.ms, false, t);
    h.hit.push(next);
    if (h.hop < s.chain) this.queueHop(t, h.dmg, next, h.hop + 1, h.hit);
  },
});
// Who a tower can hit (canHit) and the road a foe walks (laneOf) are in foes.js.
