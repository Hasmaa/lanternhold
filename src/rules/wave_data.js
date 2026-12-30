// The waves of the five islands: who comes, when, and what each wave is about. How tough they are is one table at the top.
// waves.js turns this into spawn queues and forecasts, and applies difficulty and twists.
//
// Twelve waves an island, four seasons of three: a champion at 3 and 9, a younger boss at 6, the island's boss at 12.
// Each wave teaches one idea or tests one already taught (`idea`, for designers and the coach); `line` is the player's hint.
// A group is [type, n, gap, delay, more]: n entries `gap` ms apart, starting `delay` ms into the wave.
//   more: { pack: foes per entry (biters come in fives), lane: 0 or 1 on islands with two roads, affix: an AFFIXES id }
// champion: { type, name, hpMul, speedMul, lives, reward, at, affix }. boss: { id (bosses.js), name, at, lesser }.
'use strict';

// Health of each wave's foes: this x hpMul(wave) x their base health x the difficulty. Found with tools/balance.js,
// because how hard a wave is depends on its mix: packs melt under splash, brutes and menders do not.
// The very first wave is set by hand: somebody who starts it with a single Archer loses about two lives, with two none.
globalThis.WAVE_TOUGHNESS = {
  hearthrock: [0.7, 1.1, 0.7, 1.1, 1.6, 0.6, 1.4, 2.3, 0.95, 1.35, 1.75, 0.7],
  saltmarsh: [1.4, 1.2, 1.2, 2, 1.55, 1.15, 2.95, 2.45, 2.35, 3.05, 1.95, 1.65],
  cinderpeak: [1.05, 1.2, 1.25, 1.25, 2.4, 1.65, 2.6, 4, 1.65, 3.05, 3.8, 2],
  thornwood: [0.8, 0.9, 0.8, 1.4, 1.45, 0.7, 1.95, 2.2, 1.8, 1.6, 2.25, 1.1],
  throne: [0.6, 0.8, 0.6, 1.2, 1.2, 1.35, 1.8, 3.4, 1.05, 2.4, 3.35, 1.15],
};
// Health of the bosses at waves 6 and 12 (before the difficulty).
globalThis.BOSS_HP = {
  hearthrock: [1150, 3850],
  saltmarsh: [2200, 6450],
  cinderpeak: [3200, 14000],
  thornwood: [1500, 7000],
  throne: [2000, 10500],
};

globalThis.ISLAND_WAVES = {
  // Home. Every ordinary foe, one at a time, then together.
  hearthrock: [
    {
      name: 'Scouts on the Road',
      idea: 'build by a bend',
      line: 'A few goblins test the road. Build along the first bend.',
      groups: [['grunt', 8, 1150]],
    },
    {
      name: 'Quick Feet',
      idea: 'cover the whole road',
      line: 'Runners come in behind the goblins. Cover the whole road, not just the start.',
      groups: [
        ['grunt', 7, 950],
        ['runner', 7, 600, 5200],
      ],
    },
    {
      name: 'Shieldbearers',
      idea: 'elements beat shields',
      line: 'Shields block half of every arrow and shell. Use fire and frost.',
      groups: [
        ['grunt', 8, 800],
        ['shield', 5, 1300, 2600],
      ],
      champion: { type: 'shield', name: 'Oathkeeper', hpMul: 7, speedMul: 0.85, lives: 3, reward: 30, at: 10500 },
    },
    {
      name: 'Iron March',
      idea: 'armour',
      line: 'Armoured brutes lead the column. Arrows and shells do less to them. Fire does full damage.',
      groups: [
        ['grunt', 9, 750],
        ['tank', 4, 2200, 1500],
      ],
    },
    {
      name: 'The Swarm',
      idea: 'splash',
      line: 'Biters in packs of five. Use cannons to hit many at once.',
      groups: [
        ['swarm', 5, 1700, 0],
        ['runner', 6, 520, 3200],
        ['grunt', 6, 900, 6000],
      ],
    },
    {
      name: 'Captain of the Pass',
      idea: 'read a wind-up',
      line: "One of the Warden's captains. He puts shields on the foes around him. Fire goes through them.",
      groups: [
        ['shield', 6, 1000],
        ['grunt', 8, 700, 1800],
      ],
      boss: { id: 'warden', name: 'Captain of the Pass', at: 9500, lesser: true },
    },
    {
      name: 'Field Menders',
      idea: 'pick a target',
      line: 'Menders heal the others as they walk. Kill them first.',
      groups: [
        ['tank', 5, 2000],
        ['healer', 5, 2000, 900],
        ['grunt', 10, 600, 2500],
      ],
    },
    {
      name: 'Locust Dusk',
      idea: 'slow, then sweep',
      line: 'Biters and runners, all at once. Slow them, then hit many at a time.',
      groups: [
        ['swarm', 7, 1250, 0],
        ['runner', 10, 430, 3600],
      ],
    },
    {
      name: 'Bulwark',
      idea: 'shields and armour',
      line: 'A wall of shields and brutes, with a champion at the rear.',
      groups: [
        ['shield', 9, 850],
        ['tank', 5, 1800, 1200],
        ['healer', 3, 2600, 3000],
      ],
      champion: { type: 'tank', name: 'Ironhide', hpMul: 6, speedMul: 0.9, lives: 4, reward: 45, at: 13500 },
    },
    {
      name: 'Vanguard',
      idea: 'mix your towers',
      line: 'Goblins, shields, brutes and menders together. You need more than one kind of tower.',
      groups: [
        ['tank', 6, 1800],
        ['shield', 8, 1000, 800],
        ['healer', 4, 2200, 2000],
        ['grunt', 10, 550, 4000],
        ['grunt', 2, 3000, 5000, { affix: 'stout' }],
      ],
    },
    {
      name: 'Last Harvest',
      idea: 'everything at speed',
      line: 'The last push before the Warden: packs, runners and brutes at once.',
      groups: [
        ['swarm', 8, 1150, 0],
        ['runner', 12, 400, 2500],
        ['tank', 6, 1700, 1000],
      ],
    },
    {
      name: 'The Warden',
      idea: 'the island boss',
      line: 'The Warden walks the road himself. At half health he calls runners.',
      groups: [
        ['grunt', 8, 650],
        ['shield', 6, 1100, 1200],
        ['tank', 4, 2000, 3000],
      ],
      boss: { id: 'warden', name: 'The Warden', at: 10000 },
    },
  ],
  // Wide water. The sky is a road too, and towers get drenched.
  saltmarsh: [
    {
      name: 'Low Tide',
      idea: 'a warm-up',
      line: 'Goblins wade in through the marsh, runners close behind.',
      groups: [
        ['grunt', 9, 950],
        ['runner', 4, 700, 6000],
      ],
    },
    {
      name: 'Wings over Water',
      idea: 'flyers cut the corners',
      line: 'Gloomwings fly along the dotted line in the sky. Cannons cannot reach them.',
      groups: [
        ['grunt', 8, 900],
        ['flyer', 2, 1800, 2500],
      ],
    },
    {
      name: 'Salt and Iron',
      idea: 'ground and sky at once',
      line: 'Shieldbearers on the road, Gloomwings above it.',
      groups: [
        ['shield', 6, 1100],
        ['flyer', 3, 1500, 3000],
      ],
      champion: { type: 'flyer', name: 'Old Stormcrow', hpMul: 7, speedMul: 0.8, lives: 3, reward: 32, at: 9500 },
    },
    {
      name: 'Tar on the Shore',
      idea: 'splitters and fire',
      line: 'Tar Slimes burst into three. Finish them with fire and only one is left.',
      groups: [
        ['splitter', 5, 1900],
        ['grunt', 8, 700, 1500],
      ],
    },
    {
      name: 'Gull Storm',
      idea: 'many small flyers',
      line: 'Many Gloomwings, with biters below. Lightning can hit both.',
      groups: [
        ['flyer', 11, 650, 1000],
        ['swarm', 4, 1900, 0],
      ],
    },
    {
      name: "The Tidemother's Daughter",
      idea: 'spread your towers',
      line: 'She floods the place with the most towers, and they stop working for a while. Spread them out.',
      groups: [
        ['splitter', 3, 2200],
        ['runner', 8, 500, 2500],
        ['grunt', 6, 800, 1000],
      ],
      boss: { id: 'tidemother', name: "The Tidemother's Daughter", at: 9000, lesser: true },
    },
    {
      name: 'Mending Mist',
      idea: 'menders behind slimes',
      line: 'Menders walk behind the slimes and heal them. Use towers with a long range.',
      groups: [
        ['splitter', 6, 1700],
        ['healer', 5, 1900, 1200],
        ['shield', 5, 1200, 3000],
      ],
    },
    {
      name: 'Black Wings',
      idea: 'tougher flyers',
      line: 'Some of these Gloomwings are warded: fire, frost and lightning do less to them. Use arrows.',
      groups: [
        ['flyer', 7, 950],
        ['flyer', 3, 2000, 1500, { affix: 'warded' }],
        ['runner', 10, 450, 4000],
      ],
    },
    {
      name: 'Dredgers',
      idea: 'heavy ground, champion',
      line: 'Brutes, and a champion at the back.',
      groups: [
        ['tank', 6, 1700],
        ['splitter', 4, 2100, 1500],
        ['healer', 3, 2500, 3000],
      ],
      champion: { type: 'splitter', name: 'The Bogmaw', hpMul: 6, speedMul: 0.85, lives: 4, reward: 48, at: 12500 },
    },
    {
      name: 'Cross Winds',
      idea: 'three speeds',
      line: 'Slow brutes, quick runners and flyers, all at the same time.',
      groups: [
        ['tank', 5, 1900],
        ['runner', 12, 420, 2500],
        ['flyer', 8, 850, 1500],
      ],
    },
    {
      name: 'High Water',
      idea: 'everything the marsh has',
      line: 'Biters, Tar Slimes, shields and Gloomwings, all at once.',
      groups: [
        ['swarm', 7, 1200, 0],
        ['splitter', 6, 1500, 1500],
        ['flyer', 9, 750, 3000],
        ['shield', 5, 1200, 1000],
      ],
    },
    {
      name: 'The Tidemother',
      idea: 'the island boss',
      line: 'She makes it rain, and the rain heals her. While she burns, it does not.',
      groups: [
        ['shield', 6, 1000],
        ['flyer', 6, 1000, 1500],
        ['splitter', 3, 2200, 3000],
      ],
      boss: { id: 'tidemother', name: 'The Tidemother', at: 10000 },
    },
  ],
  // Basalt and fire. Foes come from below, and towers get silenced.
  cinderpeak: [
    {
      name: 'Ash Walkers',
      idea: 'a warm-up',
      line: 'Goblins again, with a few shields among them.',
      groups: [
        ['grunt', 8, 900],
        ['shield', 3, 1500, 3500],
      ],
    },
    {
      name: 'Something Below',
      idea: 'burrowers',
      line: 'Burrowers dig past your towers and come up further along the road. A chilled one cannot dig.',
      groups: [
        ['grunt', 7, 850],
        ['digger', 5, 1500, 2500],
      ],
    },
    {
      name: 'Molefolk',
      idea: 'depth of defence',
      line: 'More Burrowers. Put towers where they come up, not only where they dig down.',
      groups: [
        ['digger', 7, 1200],
        ['runner', 6, 550, 3500],
      ],
      champion: { type: 'digger', name: 'Undermine', hpMul: 7, speedMul: 0.85, lives: 3, reward: 32, at: 9500 },
    },
    {
      name: 'Hexes',
      idea: 'sappers',
      line: 'Sappers silence the nearest tower. Kill them before they get close.',
      groups: [
        ['grunt', 9, 700],
        ['sapper', 4, 2200, 1500],
        ['tank', 2, 3500, 2500],
      ],
    },
    {
      name: 'Hot Iron',
      idea: 'armour behind hexes',
      line: 'Brutes behind, sappers in front. Do not rely on one big tower.',
      groups: [
        ['tank', 5, 1700, 800],
        ['sapper', 4, 2400],
        ['swarm', 3, 2300, 3000],
      ],
    },
    {
      name: 'The Young Giant',
      idea: 'frost cracks plates',
      line: 'His armour stops most of every arrow and shell until frost cracks it.',
      groups: [
        ['digger', 5, 1300],
        ['shield', 6, 1000, 1500],
      ],
      boss: { id: 'kiln', name: 'The Young Giant', at: 9000, lesser: true },
    },
    {
      name: 'Under and Over',
      idea: 'below and above',
      line: 'Burrowers under the road, Gloomwings over it.',
      groups: [
        ['digger', 8, 1100],
        ['flyer', 8, 950, 1500],
        ['grunt', 6, 700, 4000],
      ],
    },
    {
      name: 'Ember Rush',
      idea: 'speed with elites',
      line: 'Runners and biters, and some of the runners are swift. Slow them down.',
      groups: [
        ['runner', 12, 420],
        ['swarm', 5, 1500, 1500],
        ['runner', 4, 1500, 3000, { affix: 'swift' }],
      ],
    },
    {
      name: 'The Siege Line',
      idea: 'sappers and brutes, champion',
      line: 'Sappers silence your towers while brutes walk through.',
      groups: [
        ['tank', 6, 1600],
        ['sapper', 6, 1700, 1000],
        ['healer', 3, 2500, 3000],
      ],
      champion: { type: 'sapper', name: 'Hexwright', hpMul: 9, speedMul: 0.85, lives: 4, reward: 48, at: 11500 },
    },
    {
      name: 'Volatile Company',
      idea: 'kill them away from towers',
      line: 'The volatile ones burst when they die, and towers beside them cannot fire for a moment.',
      groups: [
        ['grunt', 8, 700],
        ['grunt', 6, 1300, 1500, { affix: 'volatile' }],
        ['tank', 5, 1700, 2000],
        ['digger', 6, 1300, 3500],
      ],
    },
    {
      name: 'The Mountain Moves',
      idea: 'everything the peak has',
      line: 'Burrowers, brutes, sappers and biters, all at once.',
      groups: [
        ['digger', 9, 950],
        ['tank', 6, 1500, 1500],
        ['sapper', 5, 1900, 2500],
        ['swarm', 5, 1500, 3500],
      ],
    },
    {
      name: 'The Kiln Giant',
      idea: 'the island boss',
      line: 'Crack his plates with frost. While he is chilled he cannot repair them.',
      groups: [
        ['shield', 7, 900],
        ['sapper', 4, 2300, 1500],
        ['digger', 5, 1500, 3000],
      ],
      boss: { id: 'kiln', name: 'The Kiln Giant', at: 10000 },
    },
  ],
  // Two roads that join. Banners, shades and tar in the deep forest.
  thornwood: [
    {
      name: 'Two Paths',
      idea: 'two roads',
      line: 'They come down both roads. Build where the roads meet to cover both.',
      groups: [
        ['grunt', 6, 1000, 0, { lane: 0 }],
        ['grunt', 6, 1000, 1500, { lane: 1 }],
      ],
    },
    {
      name: 'Forked Tongue',
      idea: 'one road at a time',
      line: 'Runners take one road, shields the other.',
      groups: [
        ['runner', 8, 600, 1500, { lane: 0 }],
        ['shield', 5, 1200, 0, { lane: 1 }],
      ],
    },
    {
      name: 'The Banner',
      idea: 'standard-bearers',
      line: 'Foes near a banner are faster and tougher. Bring the Standard-bearer down first.',
      groups: [
        ['grunt', 8, 700, 0, { lane: 0 }],
        ['herald', 2, 3500, 1500, { lane: 0 }],
        ['runner', 6, 600, 4000, { lane: 1 }],
      ],
      champion: { type: 'herald', name: 'Bannerlord Osk', hpMul: 6, speedMul: 0.9, lives: 3, reward: 34, at: 9000 },
    },
    {
      name: 'Shapes in the Mist',
      idea: 'shades',
      line: 'You cannot aim at a Hollow Shade until frost, fire or a Beacon shows it.',
      groups: [
        ['wraith', 4, 1700, 0, { lane: 0 }],
        ['wraith', 3, 1700, 2500, { lane: 1 }],
        ['grunt', 8, 700, 1500, { lane: 1 }],
      ],
    },
    {
      name: 'Sap and Tar',
      idea: 'splash on two roads',
      line: 'Slimes on one road, biters on the other.',
      groups: [
        ['splitter', 5, 1700, 0, { lane: 1 }],
        ['swarm', 5, 1500, 1000, { lane: 0 }],
      ],
    },
    {
      name: 'The First Thorn',
      idea: 'rooted towers',
      line: 'A young Briar Queen. Her roots hold your towers, so have more than one that can reach her.',
      groups: [
        ['grunt', 8, 700, 0, { lane: 1 }],
        ['splitter', 3, 2200, 1500, { lane: 0 }],
        ['herald', 1, 0, 4000, { lane: 0 }],
      ],
      boss: { id: 'briar', name: 'The First Thorn', at: 9000, lesser: true },
    },
    {
      name: 'Night March',
      idea: 'banners over shades',
      line: 'Hollow Shades with a banner, so they walk faster. You need something that shows them.',
      groups: [
        ['wraith', 9, 900, 0, { lane: 0 }],
        ['herald', 2, 3500, 1500, { lane: 0 }],
        ['tank', 4, 1900, 1000, { lane: 1 }],
      ],
    },
    {
      name: 'Canopy',
      idea: 'from everywhere',
      line: 'Gloomwings above the road, Burrowers below it.',
      groups: [
        ['flyer', 10, 750, 0, { lane: 0 }],
        ['digger', 8, 1000, 1500, { lane: 1 }],
        ['runner', 6, 600, 4500, { lane: 0 }],
      ],
    },
    {
      name: 'The Old Guard',
      idea: 'mending elites, champion',
      line: 'Some of these heal when nothing hits them. Keep hitting them.',
      groups: [
        ['shield', 7, 900, 0, { lane: 0 }],
        ['tank', 3, 2400, 1500, { lane: 1, affix: 'mending' }],
        ['tank', 3, 2400, 2700, { lane: 1 }],
        ['healer', 3, 2500, 3500, { lane: 1 }],
      ],
      champion: { type: 'wraith', name: 'The Pale Hart', hpMul: 9, speedMul: 0.8, lives: 4, reward: 50, at: 12000 },
    },
    {
      name: 'Crossroads',
      idea: 'pressure on the join',
      line: 'Both roads at once, banners on each.',
      groups: [
        ['grunt', 10, 500, 0, { lane: 0 }],
        ['tank', 5, 1700, 800, { lane: 1 }],
        ['herald', 2, 4000, 1200, { lane: 0 }],
        ['herald', 2, 4000, 2500, { lane: 1 }],
        ['sapper', 4, 2200, 3000, { lane: 1 }],
      ],
    },
    {
      name: 'The Wood Walks',
      idea: 'everything the forest has',
      line: 'Slimes, shades and flyers on both roads.',
      groups: [
        ['splitter', 6, 1400, 0, { lane: 0 }],
        ['wraith', 7, 1100, 1000, { lane: 1 }],
        ['flyer', 7, 900, 3000, { lane: 1 }],
        ['swarm', 5, 1500, 4000, { lane: 0 }],
      ],
    },
    {
      name: 'The Briar Queen',
      idea: 'the island boss',
      line: 'Her roots grab your towers, and she sends out tar slimes. Use fire.',
      groups: [
        ['shield', 6, 950, 0, { lane: 0 }],
        ['wraith', 5, 1400, 1500, { lane: 1 }],
        ['splitter', 3, 2200, 3000, { lane: 0 }],
      ],
      boss: { id: 'briar', name: 'The Briar Queen', at: 10000 },
    },
  ],
  // The King's own island. Everything you have learned, in the dark.
  throne: [
    {
      name: 'The Quiet Gate',
      idea: 'both gates',
      line: 'Foes come from two gates at once.',
      groups: [
        ['grunt', 7, 850, 0, { lane: 0 }],
        ['shield', 4, 1400, 1500, { lane: 1 }],
      ],
    },
    {
      name: 'Forgotten Watch',
      idea: 'shades early',
      line: 'Hollow Shades from the start. Frost, fire or a Beacon shows them.',
      groups: [
        ['wraith', 6, 1200, 0, { lane: 1 }],
        ['runner', 7, 600, 2500, { lane: 0 }],
      ],
    },
    {
      name: 'Colours of the King',
      idea: 'banner and wall',
      line: 'A banner behind a wall of shields. Use towers with a long range.',
      groups: [
        ['shield', 7, 900, 0, { lane: 0 }],
        ['herald', 2, 3000, 1200, { lane: 0 }],
        ['flyer', 3, 1400, 3000, { lane: 1 }],
      ],
      champion: {
        type: 'shield',
        name: 'The Unsleeping',
        hpMul: 6.5,
        speedMul: 0.85,
        lives: 3,
        reward: 36,
        at: 10000,
        affix: 'mending',
      },
    },
    {
      name: 'Undercroft',
      idea: 'burrowers on two roads',
      line: 'Burrowers on both roads. A chilled one cannot dig.',
      groups: [
        ['digger', 6, 1200, 0, { lane: 0 }],
        ['digger', 5, 1200, 1500, { lane: 1 }],
        ['sapper', 3, 2500, 2500, { lane: 1 }],
      ],
    },
    {
      name: 'Hollow Choir',
      idea: 'support in depth',
      line: 'Menders and banners walk behind the brutes. Kill the menders and banners first.',
      groups: [
        ['tank', 5, 1700, 0, { lane: 0 }],
        ['healer', 4, 1900, 1000, { lane: 0 }],
        ['herald', 2, 3000, 1600, { lane: 0 }],
        ['swarm', 4, 1800, 2500, { lane: 1 }],
      ],
    },
    {
      name: "The King's Echo",
      idea: 'he silences towers',
      line: 'A weaker copy of the King. He silences towers. A Beacon protects the ones beside it.',
      groups: [
        ['wraith', 6, 1100, 0, { lane: 1 }],
        ['grunt', 9, 650, 1000, { lane: 0 }],
      ],
      boss: { id: 'king', name: "The King's Echo", at: 9500, lesser: true },
    },
    {
      name: 'Tar and Feathers',
      idea: 'ground and sky, tougher',
      line: 'Tar Slimes on the road, Gloomwings above, some of them warded. Use fire on the slimes and arrows on the rest.',
      groups: [
        ['splitter', 7, 1400, 0, { lane: 0 }],
        ['flyer', 4, 1300, 1000, { lane: 1, affix: 'warded' }],
        ['flyer', 5, 1200, 1500, { lane: 0 }],
      ],
    },
    {
      name: 'The Long Night',
      idea: 'silence and dark',
      line: 'Sappers in front, shades behind. Keep a Beacon among your towers.',
      groups: [
        ['sapper', 6, 1700, 0, { lane: 0 }],
        ['wraith', 9, 900, 1500, { lane: 0 }],
        ['runner', 9, 500, 3000, { lane: 1 }],
      ],
    },
    {
      name: 'Household Knights',
      idea: 'elite column, champion',
      line: "The King's own guard. The brutes are either warded or stout.",
      groups: [
        ['tank', 3, 2200, 0, { lane: 0, affix: 'warded' }],
        ['tank', 3, 2200, 1100, { lane: 1, affix: 'stout' }],
        ['shield', 7, 900, 1500, { lane: 1 }],
        ['healer', 3, 2500, 3500, { lane: 0 }],
      ],
      champion: {
        type: 'tank',
        name: 'Ser Emberless',
        hpMul: 7,
        speedMul: 0.9,
        lives: 4,
        reward: 55,
        at: 12500,
        affix: 'warded',
      },
    },
    {
      name: 'All His Banners',
      idea: 'banners on everything',
      line: 'Every banner he has left, on both roads.',
      groups: [
        ['herald', 3, 3000, 800, { lane: 0 }],
        ['herald', 3, 3000, 1800, { lane: 1 }],
        ['grunt', 12, 480, 0, { lane: 0 }],
        ['digger', 7, 1000, 1500, { lane: 1 }],
        ['tank', 4, 1900, 2000, { lane: 0 }],
      ],
    },
    {
      name: 'The Last Watch',
      idea: 'everything at once',
      line: 'His last soldiers. After this wave there is only him.',
      groups: [
        ['swarm', 7, 1150, 0, { lane: 0 }],
        ['wraith', 8, 950, 1000, { lane: 1 }],
        ['splitter', 5, 1600, 2000, { lane: 0 }],
        ['sapper', 4, 2200, 1500, { lane: 1 }],
        ['runner', 8, 500, 5000, { lane: 1 }],
      ],
    },
    {
      name: 'The Hollow King',
      idea: 'the last boss',
      line: 'The fight has three stages. Keep Beacons near your towers.',
      groups: [
        ['shield', 6, 950, 0, { lane: 0 }],
        ['tank', 4, 1900, 1500, { lane: 1 }],
        ['wraith', 4, 1500, 3000, { lane: 1 }],
      ],
      boss: { id: 'king', name: 'The Hollow King', at: 10000 },
    },
  ],
};

// Weather by season (winter first), three waves each, shuffled by the run's seed (waves.js rollWeatherPlan).
globalThis.ISLAND_WEATHER = {
  hearthrock: [
    ['snow', 'clear', 'fog'],
    ['rain', 'clear', 'wind'],
    ['heat', 'clear', 'storm'],
    ['wind', 'fog', 'rain'],
  ],
  saltmarsh: [
    ['snow', 'fog', 'clear'],
    ['rain', 'wind', 'storm'],
    ['clear', 'storm', 'rain'],
    ['fog', 'rain', 'wind'],
  ],
  cinderpeak: [
    ['snow', 'clear', 'wind'],
    ['heat', 'clear', 'fog'],
    ['heat', 'storm', 'wind'],
    ['heat', 'wind', 'clear'],
  ],
  thornwood: [
    ['snow', 'fog', 'clear'],
    ['rain', 'fog', 'clear'],
    ['clear', 'heat', 'storm'],
    ['fog', 'wind', 'rain'],
  ],
  throne: [
    ['snow', 'fog', 'wind'],
    ['fog', 'storm', 'clear'],
    ['storm', 'heat', 'fog'],
    ['snow', 'storm', 'wind'],
  ],
};
