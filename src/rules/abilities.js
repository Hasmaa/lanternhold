// The keeper's four abilities: meteor (Q), frost nova (E), Verdant Snare (R, kind 'bloom') and Dawnlight (T, 'dawn').
// Each has a cooldown field (meteorCd, novaCd, bloomCd, dawnCd: ms left on the game clock) and, if it is aimed, an armed
// flag (meteorArmed, novaArmed, bloomArmed). armX() arms or cancels; the next map click calls castArmed(c, r).
// Dawnlight needs no aim: armDawn() casts it at once.
// td:ability { kind, phase: 'arm' | 'cancel' | 'cast' | 'impact' | 'end', x, y, radius } with x, y in tiles. Cast comes
// before impact only for the meteor (fallMs); Dawnlight sends impact with ms, its length, and 'end' when it is over.
// Numbers: abilitySpec(kind, wave). Boons change them through this.mods.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

globalThis.ABILITIES = {
  meteor: {
    key: 'Q',
    name: 'Meteor',
    cd: 60000,
    aim: 'Click where the meteor falls (right-click cancels)',
    text: 'Heavy damage in a small area, and it leaves foes burning.',
  },
  nova: {
    key: 'E',
    name: 'Frost Nova',
    cd: 45000,
    aim: 'Click where the nova bursts (right-click cancels)',
    text: 'Slows everyone in a wide circle.',
  },
  bloom: {
    key: 'R',
    name: 'Verdant Snare',
    cd: 67000,
    aim: 'Click where the briars rise (right-click cancels)',
    text: 'Holds every walking foe in the circle.',
  },
  dawn: {
    key: 'T',
    name: 'Dawnlight',
    cd: 112000,
    aim: '',
    text: 'All towers fire at once, then fire 50% faster for a few seconds.',
  },
};
const ABILITY_KINDS = Object.keys(ABILITIES);

Object.assign(IsoGame.prototype, {
  initAbilities() {
    for (const k of ABILITY_KINDS) {
      this[k + 'Cd'] = 0;
      this[k + 'Armed'] = false;
    }
    this.dawnUntil = 0;
    this.dawnMore = 0; // ms that kills have added to this Dawnlight (Long Morning)
  },

  // Whether this run has an ability (Run.abilities; everything when there is no list).
  hasAbility(kind) {
    const own = globalThis.Run && Array.isArray(Run.abilities) && Run.abilities.length ? Run.abilities : null;
    return !!ABILITIES[kind] && (!own || own.includes(kind));
  },
  // The full cooldown of an ability in ms, for a dial: boons shorten it.
  abilityCooldown(kind) {
    return ABILITIES[kind].cd * this.mods.abilityCd * (1 - this.ruinPower('shrine'));
  },

  // Damage of an ability at wave w. All of them scale with the run.
  abilityDamage(kind, wave = this.wave) {
    const w = Math.max(1, wave || 1);
    if (kind === 'meteor') return 36 + 12 * w;
    if (kind === 'nova') return 12 + 4 * w;
    if (kind === 'bloom') return 6 + 2 * w;
    return 0;
  },
  // The full numbers for an ability: damage, radius and its status effect.
  abilitySpec(kind, wave = this.wave) {
    const dmg = this.abilityDamage(kind, wave),
      M = this.mods;
    if (kind === 'meteor')
      return { dmg, radius: 1.6, burnDps: 6 + 2 * Math.max(1, wave || 1), burnMs: 2000, falls: M.meteors };
    if (kind === 'nova') return { dmg, radius: 2.2, slow: 0.5, slowMs: 3500, freezeMs: M.novaFreeze };
    if (kind === 'bloom') return { dmg, radius: 1.9, rootMs: 3000, poison: M.bloomPoison };
    if (kind === 'dawn') return { dmg: 0, radius: 0, rate: 1.5, ms: 5000 };
    return { dmg: 0 };
  },

  // What an ability does right now, in numbers, for its dial: always read from the rules above, so boons and waves are in it.
  abilityFacts(kind) {
    const s = this.abilitySpec(kind),
      sec = (ms) => `${Math.round(ms / 100) / 10} s`,
      out = [];
    if (kind === 'meteor')
      out.push(`${s.falls > 1 ? s.falls + ' x ' : ''}${s.dmg} damage, then ${s.burnDps} a second for ${sec(s.burnMs)}`);
    if (kind === 'nova')
      out.push(
        `${s.dmg} damage, ${s.freezeMs ? `freezes ${sec(s.freezeMs)}, ` : ''}slows ${s.slow * 100}% for ${sec(s.slowMs * this.mods.slowDur)}`,
      );
    if (kind === 'bloom')
      out.push(
        `${s.dmg} damage, holds walkers for ${sec(s.rootMs * this.mods.rootDur)}${s.poison ? `, ${s.poison} poison` : ''}`,
      );
    if (kind === 'dawn') out.push(`Lasts ${sec(s.ms)}. Silenced towers work again, hidden foes show`);
    out.push(`Ready again after ${Math.round(this.abilityCooldown(kind) / 1000)} s`);
    return out.join('\n');
  },

  // Ability cooldowns run on the game clock, so they pause and speed up with the game.
  tickAbilities(delta) {
    if (!(delta > 0)) return;
    if (this.meteorCd > 0) this.meteorCd = Math.max(0, this.meteorCd - delta);
    if (this.novaCd > 0) this.novaCd = Math.max(0, this.novaCd - delta);
    if (this.bloomCd > 0) this.bloomCd = Math.max(0, this.bloomCd - delta);
    if (this.dawnCd > 0) this.dawnCd = Math.max(0, this.dawnCd - delta);
    if (this.dawnUntil && this.gameTime >= this.dawnUntil) {
      this.dawnUntil = this.dawnMore = 0;
      this.events.emit('td:ability', { kind: 'dawn', phase: 'end', x: MAP_C / 2, y: MAP_R / 2, radius: 0 });
    }
  },

  // ---------- arming ----------
  armMeteor() {
    this.armAbility('meteor');
  },
  armNova() {
    this.armAbility('nova');
  },
  armBloom() {
    this.armAbility('bloom');
  },
  armDawn() {
    this.armAbility('dawn');
  },

  armAbility(kind) {
    const A = ABILITIES[kind];
    if (!A || this.over || this.choosing) return;
    if (!this.hasAbility(kind)) {
      this.showMsg(`${A.name} is not unlocked yet`, 900, 'error');
      return;
    }
    const cd = this[kind + 'Cd'];
    if (cd > 0) {
      this.showMsg(`${A.name} ready in ${Math.ceil(cd / 1000)}s`, 800, 'error');
      return;
    }
    if (!A.aim) {
      this.dawnNow();
      return;
    }
    const on = !this[kind + 'Armed'];
    for (const k of ABILITY_KINDS) this[k + 'Armed'] = false;
    this[kind + 'Armed'] = on;
    this.events.emit('td:ability', { kind, phase: on ? 'arm' : 'cancel' });
    this.showMsg(on ? A.aim : `${A.name} cancelled`, 900);
  },

  // The kind waiting for a map click, or null.
  armedAbility() {
    for (const k of ABILITY_KINDS) if (this[k + 'Armed']) return k;
    return null;
  },
  cancelArmed() {
    const kind = this.armedAbility();
    if (!kind) return false;
    this[kind + 'Armed'] = false;
    this.events.emit('td:ability', { kind, phase: 'cancel' });
    return true;
  },
  // Casts the armed ability on tile (c, r). Returns whether there was one.
  castArmed(c, r) {
    const kind = this.armedAbility();
    if (!kind) return false;
    this[kind + 'At'](c, r);
    return true;
  },
  spendAbility(kind) {
    this[kind + 'Armed'] = false;
    this[kind + 'Cd'] = this.abilityCooldown(kind);
  },

  // ---------- the four ----------
  novaAt(c, r) {
    this.spendAbility('nova');
    const s = this.abilitySpec('nova'),
      x = c + 0.5,
      y = r + 0.5,
      p = proj(x, y),
      R = s.radius;
    for (const e of this.enemies) {
      if (!this.canHit(null, e) || Math.hypot(e.x - x, e.y - y) > R) continue;
      const hit = this.damageEnemy(e, s.dmg, 'ice', { direct: true, cast: 'nova' });
      if (hit.reaction !== 'melt') this.applySlow(e, null, s.slow, s.slowMs);
      if (s.freezeMs) {
        this.stunEnemy(e, s.freezeMs, true);
        this.giftDid('longNight');
      }
    }
    this.events.emit('td:ability', { kind: 'nova', phase: 'impact', x, y, radius: R });
    this.addShock(p.sx, p.sy, 0x9fe3ff, Math.round(R * TW * 0.5), 480);
    this.addShock(p.sx, p.sy, 0xffffff, 26, 260);
    this.burst(p.sx, p.sy, 0xbfe9ff, 24, 3, 'shard');
    this.burst(p.sx, p.sy, 0xe6f8ff, 6, 1, 'glow');
    this.flashScreen(0x9fe3ff, 0.12);
    Sfx.play('frost');
  },

  // Meteor: a warning ring shows, then the impact hits the enemies inside it. With Twin Stars a second one follows.
  meteorAt(c, r) {
    this.spendAbility('meteor');
    const s = this.abilitySpec('meteor'),
      x = c + 0.5,
      y = r + 0.5;
    this.meteorFall(x, y, s.radius);
    for (let i = 1; i < s.falls; i++) {
      this.defer(700 * i, () => {
        if (this.over) return;
        const e = this.thickest(x, y, 3) || { x, y }; // it follows the crowd the first one has moved
        this.meteorFall(e.x, e.y, s.radius, 'twinStars');
      });
    }
  },
  // gift: whose doing this one is, for the tally of the gifts.
  meteorFall(x, y, radius, gift = null) {
    const p = proj(x, y);
    this.events.emit('td:ability', { kind: 'meteor', phase: 'cast', x, y, radius, fallMs: 550 });
    this.awaitAnswer('meteor', x, y, radius, 550); // bosses.js
    this.addShock(p.sx, p.sy, 0xff5a4a, 40, 550); // the warning ring, for the length of the fall
    this.defer(550, () => (gift ? this.asGift(gift, () => this.meteorImpact(x, y)) : this.meteorImpact(x, y))); // game time, so a pause holds the meteor in the air
  },
  meteorImpact(x, y) {
    if (this.over) return;
    const s = this.abilitySpec('meteor'),
      p = proj(x, y),
      R = s.radius;
    for (const e of this.enemies.slice()) {
      if (!this.canHit(null, e) || Math.hypot(e.x - x, e.y - y) > R) continue;
      this.damageEnemy(e, s.dmg, 'fire', { direct: true, cast: 'meteor' });
      this.applyBurn(e, s.burnDps, s.burnMs, false);
    }
    this.events.emit('td:ability', { kind: 'meteor', phase: 'impact', x, y, radius: R });
    this.addShock(p.sx, p.sy, 0xffe9a0, 70, 420);
    this.addShock(p.sx, p.sy, 0xff7a3d, 44, 300);
    this.burst(p.sx, p.sy, 0xffd34d, 40, 4, 'spark');
    this.burst(p.sx, p.sy, 0x8a6a4a, 22, 2.2, 'smoke');
    this.burst(p.sx, p.sy, 0xffb060, 20, 2.6, 'ember');
    this.burst(p.sx, p.sy, 0xffffff, 4, 0.8, 'glow');
    this.flashScreen(0xff8a3d, 0.2);
    Sfx.play('shell');
  },

  // Verdant Snare: briars burst from the ground and hold every walker in the ring. It leaves the smell of poison on them,
  // so fire and light react with whoever is caught.
  bloomAt(c, r) {
    this.spendAbility('bloom');
    const s = this.abilitySpec('bloom'),
      x = c + 0.5,
      y = r + 0.5,
      p = proj(x, y);
    for (const e of this.enemies) {
      if (!this.onRoad(e) || Math.hypot(e.x - x, e.y - y) > s.radius) continue;
      this.damageEnemy(e, s.dmg, 'nature', { direct: true, cast: 'bloom' });
      this.rootEnemy(e, s.rootMs);
      if (s.poison)
        this.asGift('wildGarden', () => this.applyPoison(e, s.poison, 3 + 0.5 * Math.max(1, this.wave), 5000));
    }
    this.events.emit('td:ability', { kind: 'bloom', phase: 'impact', x, y, radius: s.radius, ms: s.rootMs });
    this.addShock(p.sx, p.sy, 0x8fd06a, Math.round(s.radius * TW * 0.5), 520);
    this.burst(p.sx, p.sy, 0xa8dc78, 24, 2.8, 'shard');
    this.burst(p.sx, p.sy, 0xffd0e0, 10, 1.6, 'ember');
    Sfx.play('build');
  },

  // Dawnlight: for a while every tower's clock runs faster and hidden foes are in sight.
  dawnAt() {
    this.dawnNow();
  },
  dawnNow() {
    this.spendAbility('dawn');
    // The light runs over the island: silenced towers wake, and every tower that is still loading fires, one after the other.
    for (const t of this.towers) {
      if (t.carried) continue; // on a hauler's shoulders
      t.silencedUntil = Math.min(t.silencedUntil || 0, this.gameTime);
      t.cool = Math.min(t.cool, ((t.c + t.r) % 5) * 50);
    }
    this.shineDawn(this.abilitySpec('dawn').ms);
    this.answerAll('dawn'); // bosses.js
    Sfx.play('upgrade');
  },
  shineDawn(ms) {
    this.dawnMore = 0;
    this.dawnUntil = Math.max(this.dawnUntil, this.gameTime + ms);
    this.revealFoes?.(ms); // foes.js
    this.events.emit('td:ability', { kind: 'dawn', phase: 'impact', x: MAP_C / 2, y: MAP_R / 2, radius: 0, ms });
    this.flashScreen(0xffd98a, 0.12);
  },

  // How fast every tower's clock runs right now: Dawnlight, and boons that depend on the moment.
  fireRate() {
    let k = this.dawnUntil > this.gameTime ? 1.5 : 1;
    if (this.mods.lastStand) k *= this.lastStandRate();
    return k;
  },
  // Last Stand: faster for every life lost, up to a limit.
  lastStandRate() {
    return 1 + Math.min(GIFT.stand.max, this.mods.lastStand * Math.max(0, (this.maxLives || 20) - this.lives));
  },

  // The foe within R of (x, y) with the most others around it, or null.
  thickest(x, y, R) {
    let best = null,
      top = 0;
    for (const a of this.enemies) {
      if (!this.canHit(null, a) || Math.hypot(a.x - x, a.y - y) > R) continue;
      let n = 0;
      for (const b of this.enemies) if (b.hp > 0 && Math.hypot(a.x - b.x, a.y - b.y) <= 1.6) n++;
      if (n > top) {
        top = n;
        best = a;
      }
    }
    return best;
  },
});
