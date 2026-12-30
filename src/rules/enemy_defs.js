// Enemies: base stats and traits.
// Split out of src/scene/iso.js; loaded right after it. Classic script: these names are shared globals.
'use strict';

// On-screen height of each enemy's sprite (logical px). The tank shares the grunt art, tinted.
const ENEMY_SPRITE_H = {
  grunt: 42,
  runner: 36,
  tank: 55,
  boss: 70,
  shield: 50,
  swarm: 28,
  healer: 46,
  flyer: 40,
  digger: 42,
  splitter: 46,
  slimelet: 26,
  herald: 52,
  sapper: 42,
  wraith: 46,
  thief: 40,
  hauler: 58,
}; // display heights of the canvas; 3D figures (enemy_render.js) have their own padding // scaled up ~6% to offset the transparent padding added to the PixelLab art
// ---------- enemies ----------
// speed is in grid tiles per second. lives: what a leak costs. armor: the share of physical damage turned aside.
// resist: per-element damage multipliers. slowResist / stunResist: the share of a slow's strength or a stun's length shrugged off.
const ENEMIES = {
  grunt: { hp: 30, speed: 1.25, reward: 5, lives: 1, color: 0xc0392b, r: 9, legs: 2 },
  runner: { hp: 15, speed: 2.3, reward: 4, lives: 1, color: 0xf1c40f, r: 7, legs: 2 },
  tank: { hp: 125, speed: 0.72, reward: 12, lives: 2, color: 0x6c3483, r: 13, legs: 2, armored: true, armor: 0.4 },
  boss: {
    hp: 3000,
    speed: 0.46,
    reward: 120,
    lives: 5,
    color: 0x1b1b1b,
    r: 18,
    legs: 2,
    horned: true,
    armor: 0.2,
    resist: { fire: 0.75 },
    slowResist: 0.5,
    stunResist: 0.75,
  },
  // shield: 40% of its HP is a blue shield; physical hits do half damage while it holds.
  shield: { hp: 42, speed: 1.0, reward: 7, lives: 1, color: 0xd4a017, r: 10, legs: 2, shielded: true },
  // swarm: small and fast, spawns in packs (see src/rules/waves.js).
  swarm: { hp: 9, speed: 2.6, reward: 1, lives: 1, color: 0x8e5a2b, r: 6, legs: 2 },
  // healer: every 2.5 s heals the nearest other enemy within 2.5 tiles by 4% max HP.
  healer: { hp: 28, speed: 0.95, reward: 8, lives: 1, color: 0x27ae60, r: 9, legs: 2, heal: true },
  // The numbers of each special foe's trick sit in one field of its own; src/rules/foes.js acts on them. Distances are tiles, times ms.
  // flyer (Gloomwing): flies along the road but cuts its corners (flightLine in combat.js). Cannon and thorn cannot reach it.
  flyer: { hp: 26, speed: 0.78, reward: 6, lives: 1, color: 0x7a6aa8, r: 9, legs: 0, fly: true },
  // digger (Burrower): walks `walk` tiles, digs in, and runs `under` tiles below ground. A chilled one cannot dig.
  digger: {
    hp: 46,
    speed: 1.05,
    reward: 8,
    lives: 1,
    color: 0x8a6a48,
    r: 10,
    legs: 2,
    dig: { first: 3, walk: 4.5, under: 3.4, windup: 520, rise: 350 },
  },
  // splitter (Tar Slime): bursts into `n` slimelets, or only `burnt` when fire kills it. Tar burns well.
  splitter: {
    hp: 66,
    speed: 0.8,
    reward: 7,
    lives: 2,
    color: 0x3a3244,
    r: 12,
    legs: 0,
    resist: { fire: 1.35 },
    split: { type: 'slimelet', n: 3, burnt: 1 },
  },
  slimelet: { hp: 14, speed: 1.5, reward: 1, lives: 1, color: 0x4a4058, r: 6, legs: 0, resist: { fire: 1.35 } },
  // herald (Standard-bearer): foes within `r` of its banner walk `haste` times as fast and shrug off `ward` of all damage.
  herald: {
    hp: 58,
    speed: 0.95,
    reward: 10,
    lives: 1,
    color: 0xb8472e,
    r: 10,
    legs: 2,
    banner: { r: 2.2, haste: 1.25, ward: 0.25 },
  },
  // sapper: hexes the nearest tower within `r`, which then stays silent for `ms`. A stun breaks the throw.
  sapper: {
    hp: 34,
    speed: 1.0,
    reward: 9,
    lives: 1,
    color: 0x4f7f8a,
    r: 9,
    legs: 2,
    hex: { r: 3.4, first: 1800, every: 7000, windup: 900, ms: 4000 },
  },
  // wraith (Hollow Shade): cannot be aimed at until it is within `r` of a frost or fire tower, or lit by a beacon.
  wraith: {
    hp: 42,
    speed: 1.0,
    reward: 9,
    lives: 1,
    color: 0x9aa4d8,
    r: 9,
    legs: 0,
    resist: { phys: 0.85, light: 1.6 },
    veil: { r: 2.4 },
  },
  // The two surprises (surprises.js). Nothing can reach them on their way in, so their health is for the way back.
  thief: { hp: 118, speed: 1.7, reward: 25, lives: 0, color: 0x8a7a34, r: 9, legs: 2 },
  hauler: { hp: 98, speed: 0.9, reward: 30, lives: 2, color: 0x2f7d98, r: 14, legs: 2 },
};

// Elite affixes: one ordinary foe with a twist of its own (e.affix). reward multiplies its gold.
//   swift: faster. stout: far more health. warded: elements slide off, plain steel does not.
//   mending: heals itself while nobody hurts it. volatile: bursts when it dies and silences the towers beside it.
globalThis.AFFIXES = {
  swift: { name: 'Swift', color: 0xffe27a, text: 'Runs 35% faster.', speed: 1.35, hp: 1, reward: 1.5 },
  stout: {
    name: 'Stout',
    color: 0xd08a5a,
    text: 'Has 80% more health, but walks a little slower.',
    speed: 0.92,
    hp: 1.8,
    reward: 1.7,
  },
  warded: {
    name: 'Warded',
    color: 0x9fd0ff,
    text: 'Fire, frost, lightning and thorns do 45% less to it. Arrows and shells do full damage.',
    hp: 1.1,
    speed: 1,
    elemental: 0.55,
    reward: 1.6,
  },
  mending: {
    name: 'Mending',
    color: 0x8fe08a,
    text: 'Heals fast when nothing has hurt it for a second.',
    hp: 1.15,
    speed: 1,
    regen: 0.06,
    calm: 1000,
    reward: 1.6,
  },
  volatile: {
    name: 'Volatile',
    color: 0xff8a5a,
    text: 'Bursts when it dies. Towers right beside it cannot fire for 2.5 s.',
    hp: 1.1,
    speed: 1,
    burst: { r: 1.7, ms: 2500 },
    reward: 1.6,
  },
};

// Display names, for cards, the codex and the wave preview.
globalThis.ENEMY_NAMES = {
  grunt: 'Goblin',
  runner: 'Runner',
  tank: 'Brute',
  shield: 'Shieldbearer',
  swarm: 'Biter',
  healer: 'Mender',
  boss: 'Boss',
  flyer: 'Gloomwing',
  digger: 'Burrower',
  splitter: 'Tar Slime',
  slimelet: 'Slimelet',
  herald: 'Standard-bearer',
  sapper: 'Sapper',
  wraith: 'Hollow Shade',
  thief: 'Thief',
  hauler: 'Hauler',
};
// What each enemy is about, for previews and first-sighting cards.
globalThis.ENEMY_TRAITS = {
  grunt: 'An ordinary foot soldier.',
  runner: 'Fast, with little health.',
  tank: 'Armoured: arrows and shells do 40% less. It costs 2 lives if it gets through.',
  shield: 'Its shield halves the damage of arrows and shells until it breaks.',
  swarm: 'They come in packs of five. Hit several at once.',
  healer: 'Heals the nearest other foe every 2.5 s.',
  flyer: 'Flies along the road and cuts the corners. Cannon and Thorn cannot reach it.',
  digger: 'Goes underground, where nothing can hit it. A chilled Burrower cannot dig.',
  splitter: 'Bursts into three slimelets, or just one if fire finishes it.',
  slimelet: 'What is left of a Tar Slime. Small and quick.',
  herald: 'Foes near its banner walk faster and take 25% less damage. Bring the banner down first.',
  sapper: 'Silences the nearest tower: it cannot fire for 4 s. Kill the Sapper from far away, or stun it as it throws.',
  wraith:
    'Towers cannot aim at it until a Frost, Fire or Beacon tower is close. While chilled or burning, it stays visible.',
  thief:
    'Nothing can hit it on its way in. At the keep it takes a sack of your gold and runs back. Stop it before the gate: Wren can hold it.',
  hauler:
    'It digs to one of your best towers and carries it off. Nothing can hit it until then, but Wren beside it or a spell on it stops the lift. Kill it before the gate, and the tower stands again.',
  boss: 'Armoured, and slows are only half as strong on it. It costs 5 lives if it gets through.',
};
// The towers that answer each foe best, strongest answer first (the wave preview and the test player read it).
globalThis.ENEMY_ANSWERS = {
  grunt: ['archer', 'cannon'],
  runner: ['frost', 'archer'],
  tank: ['fire', 'thorn', 'lightning'],
  shield: ['fire', 'lightning', 'frost'],
  swarm: ['cannon', 'lightning'],
  healer: ['archer', 'lightning'],
  flyer: ['archer', 'lightning'],
  digger: ['frost', 'fire'],
  splitter: ['fire', 'cannon'],
  slimelet: ['cannon', 'lightning'],
  herald: ['archer', 'cannon'],
  sapper: ['archer', 'beacon'],
  wraith: ['beacon', 'frost', 'fire'],
  thief: ['frost', 'archer'],
  hauler: ['fire', 'thorn', 'archer'],
  boss: ['thorn', 'fire', 'archer'],
};
// What a foe tests, in one word, for badges.
globalThis.ENEMY_THREAT = {
  runner: 'fast',
  tank: 'armour',
  shield: 'shield',
  swarm: 'pack',
  healer: 'heals',
  flyer: 'flies',
  digger: 'burrows',
  splitter: 'splits',
  herald: 'banner',
  sapper: 'silences',
  wraith: 'hidden',
  thief: 'steals',
  hauler: 'takes a tower',
  boss: 'boss',
};
// Per-enemy look (drawing only): derived from the enemy's own spawn phase, so one enemy keeps its look as it walks.
// variant picks one of three hats or markings for its type; sc is a +-8% size jitter, base a small colour jitter,
// limp marks the few enemies that favour one leg.
function enemyLook(e) {
  const s = ((e.phase || 0) * 0.6180339) % 1;
  const s2 = (s * 7.31) % 1,
    s3 = (s * 13.7) % 1;
  return {
    variant: Math.floor(s2 * 3),
    sc: 0.92 + s * 0.16,
    base: shade(e.def.color, (s2 - 0.5) * 0.18),
    limp: s3 < 0.22,
  };
}
// Headgear and markings for the enemy's variant (see enemyLook). Drawn over the body and before the eyes.
function drawEnemyTrim(g, e, look, X, cy, r, time) {
  const v = look.variant,
    f = e.face || 1,
    d = e.def;
  const dome = (k) => {
    // a steel helmet dome; k scales it
    g.fillStyle(0x3a424d, 1).fillEllipse(X, cy - r * 0.8, r * 1.8 * k, r * 0.86 * k);
    g.fillStyle(0xaab3bd, 1).fillEllipse(X, cy - r * 0.84, r * 1.62 * k, r * 0.74 * k);
    g.fillStyle(0xe6ecf2, 0.8).fillEllipse(X - r * 0.35, cy - r * 1.0, r * 0.45 * k, r * 0.2 * k);
  };
  if (d === ENEMIES.grunt) {
    if (v === 0) dome(1);
    else if (v === 1) {
      // small bone horns
      g.fillStyle(0xf2ecd8, 1).fillTriangle(
        X - r * 0.55,
        cy - r * 0.6,
        X - r * 0.85,
        cy - r * 1.35,
        X - r * 0.15,
        cy - r * 0.85,
      );
      g.fillTriangle(X + r * 0.55, cy - r * 0.6, X + r * 0.85, cy - r * 1.35, X + r * 0.15, cy - r * 0.85);
    } else {
      // a plume with a red stripe
      g.fillStyle(0xe8e2d0, 1).fillTriangle(
        X - f * r * 0.2,
        cy - r * 0.75,
        X - f * r * 1.0,
        cy - r * 1.5,
        X - f * r * 0.75,
        cy - r * 0.55,
      );
      g.lineStyle(1.2, 0xc0392b, 1).lineBetween(X - f * r * 0.25, cy - r * 0.7, X - f * r * 0.8, cy - r * 1.25);
    }
  } else if (d === ENEMIES.runner) {
    if (v === 0) {
      // a scarf that trails behind and flutters
      const wv = Math.sin(time * 16 + e.phase) * 1.6;
      g.fillStyle(0xd6402f, 1).fillPoints(
        [
          { x: X - f * r * 0.2, y: cy + r * 0.25 },
          { x: X - f * r * 1.5, y: cy + r * 0.2 + wv },
          { x: X - f * r * 1.7, y: cy + r * 0.55 + wv * 1.3 },
          { x: X - f * r * 0.3, y: cy + r * 0.6 },
        ],
        true,
      );
    } else if (v === 1) {
      // a headband with a feather
      g.fillStyle(0x2c3e50, 1).fillRect(X - r * 0.95, cy - r * 0.55, r * 1.9, r * 0.2);
      g.fillStyle(0x27ae60, 1).fillTriangle(
        X - f * r * 0.2,
        cy - r * 0.55,
        X - f * r * 0.75,
        cy - r * 1.55,
        X + f * r * 0.1,
        cy - r * 0.6,
      );
    } else {
      // a red crest
      g.fillStyle(0xc0392b, 1).fillTriangle(
        X - r * 0.12,
        cy - r * 0.75,
        X + r * 0.02,
        cy - r * 1.5,
        X + r * 0.3,
        cy - r * 0.7,
      );
    }
  } else if (d === ENEMIES.tank) {
    if (v === 0) dome(1.1);
    else if (v === 1) {
      // shoulder spikes
      g.fillStyle(0xd0c8dc, 1).fillTriangle(
        X - r * 0.85,
        cy - r * 0.1,
        X - r * 1.35,
        cy - r * 0.6,
        X - r * 0.7,
        cy - r * 0.55,
      );
      g.fillTriangle(X + r * 0.85, cy - r * 0.1, X + r * 1.35, cy - r * 0.6, X + r * 0.7, cy - r * 0.55);
    } else {
      // rivets along the top of the armour ring
      g.fillStyle(0xe4dcf0, 1);
      for (let k = 0; k < 5; k++) {
        const a = Math.PI + ((k + 0.5) * Math.PI) / 5;
        g.fillCircle(X + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1), 1.2);
      }
    }
  } else if (d === ENEMIES.shield) {
    // a gold helm
    dome(0.9);
  } else if (d === ENEMIES.healer) {
    // a white cross on the head
    g.fillStyle(0xf4fff4, 1)
      .fillRect(X - r * 0.1, cy - r * 1.35, r * 0.2, r * 0.6)
      .fillRect(X - r * 0.3, cy - r * 1.15, r * 0.6, r * 0.2);
  } else if (d === ENEMIES.swarm) {
    // two thin antennae
    g.lineStyle(1, 0x3b2410, 1)
      .lineBetween(X - r * 0.3, cy - r * 0.7, X - r * 0.6, cy - r * 1.5)
      .lineBetween(X + r * 0.3, cy - r * 0.7, X + r * 0.6, cy - r * 1.5);
  } else if (d.horned && v === 1) {
    // boss: a gold crown in place of the horns (drawn by drawEnemy)
    g.fillStyle(0xd4a017, 1)
      .fillTriangle(X - r * 0.7, cy - r * 0.7, X - r * 0.6, cy - r * 1.35, X - r * 0.4, cy - r * 0.8)
      .fillTriangle(X - r * 0.15, cy - r * 0.85, X, cy - r * 1.5, X + r * 0.15, cy - r * 0.85)
      .fillTriangle(X + r * 0.4, cy - r * 0.8, X + r * 0.6, cy - r * 1.35, X + r * 0.7, cy - r * 0.7);
  } else if (d.horned && v === 2) {
    // boss: a scar across the face
    g.lineStyle(1.6, 0xb03a2e, 0.9).lineBetween(X + r * 0.15, cy - r * 0.6, X + r * 0.55, cy + r * 0.2);
  }
}
