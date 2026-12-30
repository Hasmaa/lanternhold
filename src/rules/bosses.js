// Bosses: who they are, their phases, and every spell they cast.
// A spell has a wind-up (td:bossCast { e, spell, x, y, ms, radius, targets }): the boss stands still and the place it will
// strike is fixed, so the player can see it coming. Then it lands (td:bossSpell { e, spell, x, y, radius, targets, fizzled }).
// A phase begins when his health falls to its share (td:bossPhase { e, phase, kind }), once each.
// Every boss has one answer (BREAKS): give it while he winds up and the spell breaks. Then he is staggered: he stands still and
// takes more damage (td:bossBreak { e, spell, how, ms }). A wave's boss entry with lesser: true is a younger one that knows only phase 1.
'use strict';

// def: changes to ENEMIES.boss. phases[i]: { at: share of health, speed: x base, spells: { name: ms between casts } }.
globalThis.BOSSES = {
  warden: {
    name: 'The Warden',
    answer:
      'When he raises his shield, hit him with an ability, or with fire, frost and lightning towers. That breaks the attack.',
    towers: ['fire', 'lightning', 'frost'],
    def: { speed: 0.63, armor: 0.2, color: 0x4a4f63 },
    phases: [
      { at: 1, spells: { shieldwall: 13000 } },
      { at: 0.5, kind: 'summon', speed: 1.1, spells: { shieldwall: 14000, rally: 11000 } },
    ],
  },
  tidemother: {
    name: 'The Tidemother',
    answer: 'Fire breaks her attacks while she prepares them. She heals in the rain unless she is burning.',
    towers: ['fire', 'archer', 'lightning'],
    def: { speed: 0.55, armor: 0.05, color: 0x2f6f8f, resist: { fire: 1, ice: 0.6 }, tide: 0.007 },
    phases: [
      { at: 1, spells: { flood: 10000 } },
      { at: 0.65, kind: 'rain', spells: { raincall: 1e9, flood: 9500, spawnlings: 15000 } },
      { at: 0.3, kind: 'enrage', speed: 1.15, spells: { flood: 6500, spawnlings: 13000 } },
    ],
  },
  kiln: {
    name: 'The Kiln Giant',
    answer: 'Frost cracks his armour, and it breaks his attacks while he prepares them.',
    towers: ['frost', 'cannon', 'archer'],
    def: {
      speed: 0.49,
      armor: 0.65,
      color: 0x8a3a1c,
      resist: { fire: 0.35, ice: 1.2 },
      slowResist: 0.35,
      cracks: true,
    },
    phases: [
      { at: 1, spells: { eruption: 11000 } },
      { at: 0.55, kind: 'enrage', spells: { stoke: 12000, eruption: 9500 } },
    ],
  },
  briar: {
    name: 'The Briar Queen',
    answer: 'She roots your towers. Click them to cut them free. Use fire on her and on the tar slimes.',
    towers: ['fire', 'lightning', 'cannon'],
    def: { speed: 0.51, armor: 0.15, color: 0x3f6a34, resist: { fire: 1.3, nature: 0.4 } },
    phases: [
      { at: 1, spells: { entangle: 11000, brood: 17000 } },
      { at: 0.5, kind: 'summon', spells: { bramble: 16000, entangle: 9000, brood: 14000 } },
    ],
  },
  king: {
    name: 'The Hollow King',
    answer:
      'He darkens your towers so they cannot fire. Dawnlight, a meteor on him or a new Beacon in the dark circle breaks the attack.',
    towers: ['beacon', 'fire', 'thorn'],
    def: { speed: 0.55, armor: 0.2, color: 0x1b1b1b, resist: { fire: 0.75, light: 1.5 } },
    phases: [
      { at: 1, spells: { darken: 10000, court: 18000 } },
      { at: 0.66, kind: 'summon', spells: { shroud: 13000, darken: 9500 } },
      { at: 0.33, kind: 'enrage', speed: 1.3, spells: { snuff: 13000, court: 15000, darken: 9000 } },
    ],
  },
};
// What breaks a boss's spell during its wind-up. elems: hits from `need` different towers of these elements (one more after every
// break, one fewer against a lesser boss). casts: an ability that hits him does it alone (Dawnlight needs no aim). hands: a click
// on every tower he is holding. build: a new tower of this kind inside the circle. icons and line: what the interface shows;
// intro: the line on the card when the boss arrives.
globalThis.BREAKS = {
  warden: {
    elems: ['fire', 'ice', 'lightning'],
    need: 5,
    casts: ['meteor', 'nova', 'bloom'],
    icons: ['flame', 'frost', 'bolt'],
    line: 'Fire, frost or lightning breaks it',
    intro: 'Hit him with fire, frost or lightning when he raises his shield',
  },
  tidemother: {
    elems: ['fire'],
    need: 3,
    casts: ['meteor'],
    icons: ['flame'],
    line: 'Fire on her breaks it',
    intro: 'Hit her with fire when she raises the water',
  },
  kiln: {
    elems: ['ice'],
    need: 3,
    casts: ['nova'],
    icons: ['frost'],
    line: 'Frost on him breaks it',
    intro: 'Hit him with frost when he heats up',
  },
  briar: {
    hands: true,
    casts: [],
    icons: ['cut'],
    line: 'Click the held towers to cut them free',
    intro: 'Click your towers when her roots grab them',
  },
  king: {
    casts: ['dawn', 'meteor'],
    build: 'beacon',
    icons: ['dawn', 'meteor', 'lantern'],
    line: 'Dawnlight, a meteor or a new Beacon in the circle breaks it',
    intro: 'Stop his dark circle with Dawnlight or a meteor',
  },
  // Spells that go another way than the rest of their boss.
  bramble: { elems: ['fire'], need: 3, casts: ['meteor'], icons: ['flame'], line: 'Fire on her breaks it' },
  shroud: { casts: ['dawn', 'meteor'], icons: ['dawn', 'meteor'], line: 'Dawnlight or a meteor breaks it' },
  snuff: { casts: ['dawn', 'meteor'], icons: ['dawn', 'meteor'], line: 'Dawnlight or a meteor breaks it' },
};
globalThis.STAGGER = { ms: 3500, mul: 1.5, needMax: 7, refund: 0.5 }; // refund: the share of its cooldown an ability gets back for a break
const BOSS_TOUGH = 1.15; // x on the health of a full-grown boss: broken spells cost him about that much
const PIP_FROM = 700,
  PIP_EVERY = 330; // ms: so that everyone sees the towers at it, and a crowd of them does not end it at once
const BOSS_REST = 2200; // the least time between the end of one spell and the start of the next
const BOSS_ENTRY = 1.5; // he walks this far before his first spell
const FIRST_CAST = 0.35; // a new spell is ready after this share of its interval

// Each spell: { name, call: true when it only calls foes (short, nothing breaks it), ms: wind-up, radius, aim(g, e) -> { x, y, targets? }, land(g, e, c) }. c: { x, y, targets, radius }.
// land returning false means it fizzled.
const foeNear = (o, x, y, r) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) <= r * r;
const aimSelf = (g, e) => ({ x: e.x, y: e.y });
globalThis.BOSS_SPELLS = {
  shieldwall: {
    name: 'Shield Wall',
    text: 'Gives a shield to every foe around him, and calls three Shieldbearers.',
    ms: 3000,
    radius: 2.8,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies)
        if (o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) {
          const s = o.maxHp * (o === e ? 0.06 : 0.35);
          if (s > o.shield) {
            o.shield = s;
            o.shieldMax = Math.max(o.shieldMax, s);
          }
        }
      g.bossCall(e, 'shield', 3);
    },
  },
  rally: {
    name: 'Rally',
    text: 'Foes around him run for four seconds, and he calls four Runners.',
    ms: 2800,
    radius: 3.6,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies) if (o !== e && o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) g.hasten(o, 1.45, 4000);
      g.bossCall(e, 'runner', 4);
    },
  },
  flood: {
    name: 'Flood',
    text: 'A wave breaks over your towers, and they cannot fire for a while. It also puts out burning foes.',
    ms: 3200,
    radius: 1.8,
    aim: (g, e) => g.towerCluster(e, 4.6, 1.8),
    land(g, e, c) {
      for (const t of g.towers) if (foeNear(t, c.x, c.y, c.radius)) g.silenceTower(t, 3600, e, 'flood');
      for (const o of g.enemies)
        if (o !== e && foeNear(o, c.x, c.y, c.radius) && o.burns.length) {
          o.burns.length = 0;
          g.syncBurn(o);
        }
    },
  },
  raincall: {
    name: 'Raincall',
    text: 'She makes it rain, and the rain heals her.',
    again: 14000, // broken, she tries again after this long
    ms: 3000,
    radius: 0,
    aim: aimSelf,
    land(g) {
      if (g.weather.kind !== 'rain' && g.weather.kind !== 'storm') g.changeWeather('rain');
    },
  },
  spawnlings: {
    name: 'Spray',
    text: 'She calls three Gloomwings.',
    call: true,
    ms: 1000,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      g.bossCall(e, 'flyer', 3);
    },
  },
  eruption: {
    name: 'Eruption',
    text: 'Fire bursts from the ground under the nearest towers, and they cannot fire for a while.',
    ms: 3200,
    radius: 0.8,
    aim: (g, e) => g.nearTowers(e, 4.6, e.phaseNo > 0 ? 3 : 2),
    land(g, e, c) {
      for (const t of c.targets) if (g.towers.includes(t)) g.silenceTower(t, 3800, e, 'scorch');
    },
  },
  stoke: {
    name: 'Stoke',
    text: 'He repairs his armour and speeds up. He cannot do it while chilled.',
    ms: 3200,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.slowUntil > g.gameTime) {
        e.stunUntil = g.gameTime + 1400;
        return false;
      }
      e.crack = 0;
      g.hasten(e, 1.7, 5000);
      e.shield = Math.max(e.shield, e.maxHp * 0.06);
      e.shieldMax = Math.max(e.shieldMax, e.shield);
    },
  },
  entangle: {
    name: 'Entangle',
    text: 'Her roots grab the nearest towers, and they cannot fire.',
    ms: 3400,
    radius: 0.8,
    aim: (g, e) => g.nearTowers(e, 4.4, Math.min(6, 3 + (e.broken || 0))),
    land(g, e, c) {
      for (const t of c.targets)
        if (g.towers.includes(t) && !(c.cut && c.cut.includes(t))) g.silenceTower(t, 4200, e, 'root');
    },
  },
  brood: {
    name: 'Brood',
    text: 'She sends out two tar slimes.',
    call: true,
    ms: 1200,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      g.bossCall(e, 'splitter', 2, 0.4);
    },
  },
  bramble: {
    name: 'Bramble Mail',
    text: 'She grows a coat of thorns. Arrows and shells do half damage until it breaks.',
    ms: 3000,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.burn) return false;
      e.shield = Math.max(e.shield, e.maxHp * 0.12);
      e.shieldMax = Math.max(e.shieldMax, e.shield);
    },
  },
  darken: {
    name: 'Darken',
    text: 'He darkens one place, and the towers there cannot fire.',
    ms: 3200,
    radius: 2.1,
    aim: (g, e) => g.towerCluster(e, 5, 2.1, true),
    land(g, e, c) {
      for (const t of g.towers) if (foeNear(t, c.x, c.y, c.radius)) g.silenceTower(t, 4000, e, 'dark');
    },
  },
  court: {
    name: 'His Court',
    text: 'He calls more of his guards.',
    call: true,
    ms: 1200,
    radius: 0,
    aim: aimSelf,
    land(g, e) {
      if (e.phaseNo > 1) g.bossCall(e, 'swarm', 8);
      else {
        g.bossCall(e, 'shield', 2);
        g.bossCall(e, 'grunt', 3, 0.7);
      }
    },
  },
  shroud: {
    name: 'Shroud',
    text: 'Foes around him cannot be seen, and he calls three Hollow Shades.',
    ms: 3000,
    radius: 3.2,
    aim: aimSelf,
    land(g, e, c) {
      for (const o of g.enemies)
        if (o.hp > 0 && foeNear(o, e.x, e.y, c.radius)) o.hideUntil = g.gameTime + (o === e ? 3000 : 5500);
      g.bossCall(e, 'wraith', 3);
    },
  },
  snuff: {
    name: 'Snuff',
    text: 'Every tower on the island stops for 2.6 seconds. Beside a Beacon it is half as long.',
    ms: 3600,
    radius: 30,
    aim: aimSelf,
    land(g, e) {
      for (const t of g.towers) g.silenceTower(t, 2600, e, 'dark');
    },
  },
};

const bossDefs = {};
function bossDef(id, lesser) {
  const B = BOSSES[id],
    key = lesser ? id + '-' : id;
  if (!B) return ENEMIES.boss;
  if (!bossDefs[key]) {
    bossDefs[key] = Object.assign({}, ENEMIES.boss, B.def);
    if (lesser) bossDefs[key].speed *= 0.9;
  }
  return bossDefs[key];
}

Object.assign(IsoGame.prototype, {
  // One boss, one frame: his phase, the spell he is winding up or picks next, and what he does all the time.
  stepBoss(e, delta) {
    const B = BOSSES[e.boss.id] || BOSSES.warden,
      now = this.gameTime,
      frac = e.hp / e.maxHp;
    if (e.phaseNo === undefined) {
      e.phaseNo = 0;
      e.ready = {};
      e.restUntil = 0;
      e.crack = 0;
      this.learnSpells(e, B.phases[0]);
    }
    const next = B.phases[e.phaseNo + 1];
    if (next && !e.boss.lesser && frac <= next.at) this.enterPhase(e, next, e.phaseNo + 1);
    if (e.def.tide) this.stepTide(e, delta);
    if (e.def.cracks) {
      // chilled plates crack over 2.5 s, and heal over 7
      if (e.slowUntil > now) e.crack = Math.min(1, e.crack + delta / 2500);
      else if (e.crack > 0) e.crack = Math.max(0, e.crack - delta / 7000);
    }
    const c = e.cast;
    if (c) {
      // The last tower in her roots was sold or fused, and all others are cut free: that counts as well.
      if (c.cut.length && !this.rootsLeft(c)) {
        this.breakSpell(e, 'hands');
        return;
      }
      if (now < c.at) return;
      e.cast = null;
      e.restUntil = now + BOSS_REST;
      const fizzled = BOSS_SPELLS[c.spell].land(this, e, c) === false;
      this.events.emit('td:bossSpell', {
        e,
        spell: c.spell,
        x: c.x,
        y: c.y,
        radius: c.radius,
        targets: c.targets,
        fizzled,
      });
      return;
    }
    if (e.travel < BOSS_ENTRY || now < e.restUntil || e.stunUntil > now) return;
    let pick = null;
    for (const s in e.ready) if (e.ready[s] <= now && (!pick || e.ready[s] < e.ready[pick])) pick = s;
    if (pick) this.castSpell(e, pick);
  },

  learnSpells(e, phase) {
    const old = e.ready;
    e.ready = {};
    for (const s in phase.spells)
      e.ready[s] = Math.min(
        old[s] ?? Infinity,
        this.gameTime + (phase.spells[s] > 1e8 ? 0 : phase.spells[s] * FIRST_CAST),
      );
  },

  enterPhase(e, phase, n) {
    e.phaseNo = n;
    if (phase.speed) e.speedMul = phase.speed;
    if (phase.kind === 'summon') e.summoned = true;
    if (phase.kind === 'enrage') e.enraged = true;
    this.learnSpells(e, phase);
    this.bossPhase(e, n + 1, phase.kind || '');
  },

  // Starts a wind-up. Where it will land is fixed now: this is the tell. With nothing to aim at he tries again soon.
  castSpell(e, id) {
    const s = BOSS_SPELLS[id],
      a = s.aim(this, e),
      phase = (BOSSES[e.boss.id] || BOSSES.warden).phases[e.phaseNo || 0],
      every = (phase && phase.spells[id]) || 10000;
    if (!e.ready) e.ready = {};
    e.ready[id] = this.gameTime + (a ? every * this.foeMods.castEvery : 1500);
    if (!a) return;
    const ms = s.ms * this.foeMods.windup;
    const answer = s.call ? null : BREAKS[id] || BREAKS[e.boss.id] || null;
    e.cast = {
      spell: id,
      answer,
      need: answer && answer.elems ? this.breakNeed(e, answer) : 0,
      by: [], // the towers that have hit him with it
      next: this.gameTime + PIP_FROM, // hits count from here on, one at a time
      cut: [], // the towers cut free
      x: a.x,
      y: a.y,
      targets: a.targets || null,
      radius: s.radius,
      from: this.gameTime,
      at: this.gameTime + ms,
    };
    e.holdUntil = Math.max(e.holdUntil, this.gameTime + ms);
    this.events.emit('td:bossCast', {
      e,
      spell: id,
      x: a.x,
      y: a.y,
      ms,
      radius: s.radius,
      targets: e.cast.targets,
      answer,
      need: e.cast.need,
    });
  },

  // ---------- the player's answer ----------
  breakNeed: (e, answer) => Math.min(STAGGER.needMax, answer.need - (e.boss.lesser ? 1 : 0) + (e.broken || 0)),

  // A hit on a boss who is winding up (damageEnemy). src: the tower, cast: the ability, if one of them did it.
  answerHit(e, src, cast) {
    const c = e.cast,
      a = c && c.answer;
    if (!a || e.hp <= 0) return;
    if (cast) {
      if (a.casts.includes(cast)) this.breakSpell(e, cast);
      return;
    }
    if (!src || !a.elems || c.by.includes(src) || !a.elems.some((k) => this.elemOf(src, k))) return;
    if (this.gameTime < c.next) return;
    c.by.push(src);
    c.next = this.gameTime + PIP_EVERY;
    this.events.emit('td:bossAnswer', { e, t: src, n: c.by.length, need: c.need });
    if (c.by.length >= c.need) this.breakSpell(e, 'towers');
  },

  // An ability without a target, or a new tower, answers every boss it can.
  answerAll(cast, t) {
    for (const e of this.enemies) {
      const c = e.cast,
        a = c && c.answer;
      if (!a || e.hp <= 0) continue;
      if (cast ? a.casts.includes(cast) : a.build === t.key && foeNear(t, c.x, c.y, c.radius))
        this.breakSpell(e, cast || 'build');
    }
  },

  // A meteor that is on its way when the wind-up ends still counts: he waits for it.
  awaitAnswer(cast, x, y, radius, ms) {
    for (const e of this.enemies) {
      const c = e.boss && e.cast;
      if (c && c.answer && c.answer.casts.includes(cast) && foeNear(e, x, y, radius)) {
        c.at = Math.max(c.at, this.gameTime + ms + 40);
        e.holdUntil = Math.max(e.holdUntil, c.at);
      }
    }
  },

  // How many of a spell's towers still stand and are not cut free.
  rootsLeft(c) {
    return c.targets.filter((o) => this.towers.includes(o) && !c.cut.includes(o)).length;
  },

  // A click on tower t cuts the roots that hold it, or that are growing round it (td:cut { t, e, left }). True when there were any.
  cutRoots(t) {
    for (const e of this.enemies) {
      const c = e.boss && e.cast;
      if (!c || !c.answer || !c.answer.hands || !c.targets || !c.targets.includes(t) || c.cut.includes(t)) continue;
      c.cut.push(t);
      const left = this.rootsLeft(c);
      this.events.emit('td:cut', { t, e, left });
      if (!left) this.breakSpell(e, 'hands');
      return true;
    }
    if (t.quiet !== 'root' || !(t.silencedUntil > this.gameTime)) return false;
    t.silencedUntil = this.gameTime;
    this.events.emit('td:cut', { t, e: null, left: 0 });
    return true;
  },

  // The spell comes to nothing, and for a while he is open: he stands still and takes more damage (foeMul).
  breakSpell(e, how) {
    const c = e.cast,
      now = this.gameTime;
    e.cast = null;
    e.broken = (e.broken || 0) + 1;
    e.holdUntil = now;
    e.stunUntil = e.staggerUntil = now + STAGGER.ms;
    e.restUntil = e.staggerUntil + BOSS_REST;
    if (BOSS_SPELLS[c.spell].again) e.ready[c.spell] = now + BOSS_SPELLS[c.spell].again;
    if (ABILITIES[how]) this[how + 'Cd'] *= STAGGER.refund;
    this.events.emit('td:bossSpell', {
      e,
      spell: c.spell,
      x: c.x,
      y: c.y,
      radius: c.radius,
      targets: c.targets,
      fizzled: true,
      broken: true,
    });
    this.events.emit('td:bossBreak', { e, spell: c.spell, how, ms: STAGGER.ms });
  },

  // Whether the player has something in hand right now that would break this spell.
  canAnswer(e) {
    const c = e.cast,
      a = c && c.answer;
    if (!a) return false;
    if (a.hands) return true;
    const left = c.at - this.gameTime;
    if (a.casts.some((k) => this.hasAbility(k) && this[k + 'Cd'] < left)) return true;
    return !!a.build && this.demoMay(a.build) && this.gold >= TOWERS[a.build].cost;
  },

  // td:bossPhase { e, phase: 2 or 3, kind }. A small label is the fallback tell when nothing listens.
  bossPhase(e, phase, kind) {
    if (this.events.emit('td:bossPhase', { e, phase, kind })) return;
    const p = proj(e.x, e.y);
    this.floatText?.(
      p.sx,
      p.sy - 70,
      kind === 'summon' ? 'CALLS FOR HELP' : kind === 'rain' ? 'CALLS THE RAIN' : 'ENRAGED',
      '#ff8a6b',
    );
  },

  // The Tidemother mends in rain and storm; a burning one cannot. She pulses once a second (td:heal).
  stepTide(e, delta) {
    const k = this.weather.kind;
    if ((k !== 'rain' && k !== 'storm') || e.burn) {
      e.tideAcc = 0;
      return;
    }
    e.tideAcc = (e.tideAcc || 0) + delta;
    if (e.tideAcc < 1000) return;
    e.tideAcc -= 1000;
    const amount = Math.min(e.maxHp - e.hp, e.maxHp * e.def.tide);
    if (amount <= 0) return;
    e.hp += amount;
    this.events.emit('td:heal', { e, target: e, amount, amt: amount });
  },

  // ---------- what the spells use ----------
  // n foes of a type step out behind the boss, on his road.
  bossCall(e, type, n, back = 0) {
    for (let k = 0; k < n; k++) {
      const at = Math.max(0, e.travel - 0.35 - back - 0.28 * k),
        d = ENEMIES[type];
      // A flyer starts as far along its own line as he is along the road.
      const o = this.spawnEnemy(type, {
        travel: d.fly ? (at / this.laneOf(e).total) * roadLane(this.path, AIR_LANE + e.lane).total : at,
        lane: e.lane,
      });
      if (d.fly) {
        o.rise = { dx: e.x - o.x, dy: e.y - o.y, at: this.gameTime + 180 * k, ms: 2600 };
        this.stepRise(o);
      } // it rises where he stands and swings out to its line
    }
  },

  // A flyer a boss called up is on its way from him to its own line (e.rise).
  stepRise(o) {
    const r = o.rise,
      u = Math.max(0, (this.gameTime - r.at) / r.ms),
      k = 1 - u * u * (3 - 2 * u);
    if (u >= 1) {
      o.rise = null;
      return;
    }
    o.x += r.dx * k;
    o.y += r.dy * k;
  },

  hasten(e, mul, ms) {
    e.haste = e.hasteUntil > this.gameTime ? Math.max(e.haste, mul) : mul;
    e.hasteUntil = this.gameTime + ms;
  },

  // Where a circle of `radius` within `reach` of the boss covers the most towers, or null when none is that near.
  // dark: towers that have a Beacon near them count for less.
  towerCluster(e, reach, radius, dark = false) {
    let best = null,
      top = 0;
    for (const a of this.towers) {
      if (!foeNear(a, e.x, e.y, reach)) continue;
      let n = 0;
      for (const b of this.towers) if (foeNear(b, a.x, a.y, radius)) n += dark && this.besideBeacon(b) ? 0.4 : 1;
      n -= Math.hypot(a.x - e.x, a.y - e.y) * 0.01; // the nearer of two equal ones
      if (n > top) {
        top = n;
        best = a;
      }
    }
    return best && { x: best.x, y: best.y };
  },

  besideBeacon(t) {
    return this.towers.some((b) => b.key === 'beacon' && foeNear(b, t.x, t.y, b.eff.range));
  },

  nearTowers(e, reach, n) {
    const l = this.towers
      .filter((t) => t.key !== 'beacon' && foeNear(t, e.x, e.y, reach))
      .sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))
      .slice(0, n);
    return l.length ? { x: l[0].x, y: l[0].y, targets: l } : null;
  },

  // The weather turns in the middle of a wave (td:weather { weather, key }).
  changeWeather(key) {
    this.weather = WEATHER[key] || WEATHER.clear;
    for (const t of this.towers) this.refreshEff(t);
    this.events.emit('td:weather', { weather: this.weather, key });
  },
});
