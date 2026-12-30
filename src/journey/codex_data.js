// The codex: a page for everything in the game, written by Keepers past and present. Words only; nothing here draws.
// Owner: saga. The codex screen reads Codex; saga.js notes in Profile.seen what the player has met.
//
// Codex.KINDS           [{ id, name }] the chapters, in order
// Codex.list(kind)      [{ kind, id, name, text, tip, known }]: known is false until it has been met (show a blank page)
// Codex.get(kind, id)   one page in the same shape, or null
// Codex.progress(kind?) { have, all }
//
// Ids: towers 'archer'; branches 'archer.A' (its text is about the whole branch); masteries 'archer.A4'; fusions
// 'archer+cannon' (both keys, sorted); reactions 'melt'; the rest by their game id. A page's name comes from the game's
// own tables where there is one, so renaming an upgrade there renames it here. The texts hold no numbers, on purpose.
'use strict';

(function () {
  const page = (name, text, tip) => ({ name, text, tip });

  const PAGES = {
    towers: {
      archer: page(
        'Archer',
        'Quick, accurate and cheap. Wren picks the archers for their eyesight and trains them on moving targets.',
        'The cheapest way to stop anything that flies. Keep one near the gate and one near the keep.',
      ),
      cannon: page(
        'Cannon',
        'Fires heavy shells into the thickest part of a crowd. Slow to load, so Bram does not like to waste one.',
        'Best at a bend, where foes bunch up. It cannot hit flyers, so build something next to it that can.',
      ),
      frost: page(
        'Frost',
        'Its cold bolts do little damage, but they slow whatever they hit. That gives your other towers more time to shoot.',
        'Build it early on the road, so that every tower after it has slow targets.',
      ),
      fire: page(
        'Fire',
        'Throws burning coals. Whatever it hits keeps burning after it has walked out of reach.',
        'Burns do the most to foes that still have a long way to walk. Shields and armour do not stop them.',
      ),
      lightning: page(
        'Lightning',
        'Lightning strikes one foe, then jumps to the ones next to it. Tamsin built the first rod to keep ships safe.',
        'It needs a crowd to jump through. It jumps further between chilled foes.',
      ),
      thorn: page(
        'Thorn',
        'Old Moss grows briars across the road. They poison foes that walk through and sometimes hold them in place.',
        'Works best on slow, heavy foes, who stay in the briars longest. It cannot reach flyers and does little to packs.',
      ),
      beacon: page(
        'Beacon',
        'A small lantern lit from Lumen. It hardly fights, but the towers beside it do more damage, and it shows hidden foes.',
        'Put it in the middle of your best towers, and near the road when Shades are about.',
      ),
    },

    branches: {
      'archer.A': page(
        'The Marksman',
        'A single archer who takes time to aim. Longer range, and some shots do far more damage.',
        'Set it to the strongest foe, and give it a long straight stretch of road to aim along.',
      ),
      'archer.B': page(
        'The Volley',
        'Fires several arrows at once at different foes.',
        'Several weak foes at once suit it better than one tough one.',
      ),
      'archer.C': page(
        'The Red Feather',
        'Marks a foe with a red feather. Every tower does more damage to a marked foe.',
        'Build it beside your hardest-hitting towers. They gain the most from the mark.',
      ),
      'cannon.A': page(
        'The Heavy Shot',
        'A bigger ball with more powder behind it. It cracks armour, so later hits do more.',
        'Choose it when armour is the problem. Slow the target first, so the shell does not miss.',
      ),
      'cannon.B': page(
        'The Cluster',
        'The shell breaks apart in the air and covers a wider area. Less damage to each foe, but to more of them.',
        'Aim it at a bend, where a pack walks close together.',
      ),
      'cannon.C': page(
        'The Powder Keg',
        'Lays mines on the road that go off when a foe steps on them. Bram keeps a map of where they are.',
        'It fills the road with mines between waves. Give it a moment before you call the next one.',
      ),
      'frost.A': page(
        'The Deep Freeze',
        'Slows foes more and for longer, and freezes some of them completely.',
        'A frozen foe is an easy target. Put a cannon nearby.',
      ),
      'frost.B': page(
        'The Blizzard',
        'Each bolt also chills the foes next to its target. After Shatterfrost, the next arrow or shell on them does more.',
        'Once it has Shatterfrost, put archers or cannons beside it.',
      ),
      'frost.C': page(
        'Black Ice',
        'Leaves patches of ice on the road. Foes that step on them slow down.',
        'Put it near the gate, so foes are slow from the start.',
      ),
      'fire.A': page(
        'The Inferno',
        'The fire spreads from one foe to the next when the first one dies.',
        'Let it burn the front of a pack. The fire spreads to the rest.',
      ),
      'fire.B': page(
        'The Ember',
        'Throws faster and hits harder, one foe at a time.',
        'Take this when the target is large and you need it dead soon.',
      ),
      'fire.C': page(
        'The Stoker',
        'Fires faster the longer it keeps firing. At full heat the coals turn white.',
        'It cools down when it has nothing to shoot, so build it where the whole column walks past.',
      ),
      'lightning.A': page(
        'The Forked Bolt',
        'The bolt jumps to more foes each time. It is wasted on a single goblin and very good against forty.',
        'Made for swarms: the more foes, the more jumps.',
      ),
      'lightning.B': page(
        'The Conductor',
        'Some of its strikes stun, so the foe stops for a moment.',
        'Put it in front of a slow cannon, so the cannon gets a still target. Each new stun on the same foe is shorter.',
      ),
      'lightning.C': page(
        'The Live Wire',
        'Strings a live wire to a nearby tower. Anything that walks under the wire gets burned.',
        'The wire does the damage, so build it across the road from another tower.',
      ),
      'thorn.A': page(
        'Nettle Sap',
        'A stronger poison that builds up with every hit. Moss wears gloves and will not say which plant it is.',
        'Poison needs time. Build it near the start of the road, for foes too big to kill quickly.',
      ),
      'thorn.B': page(
        'The Grasping Vines',
        'Roots grab foes by the ankles and hold them in place.',
        'A held foe is a still target. Follow up with a cannon or a meteor.',
      ),
      'thorn.C': page(
        'The Seedlings',
        'When a poisoned foe dies, a small plant grows there and attacks the next ones.',
        'It starts slowly and gets stronger through a wave. Give it plenty of small foes early on.',
      ),
      'beacon.A': page(
        'The Quick Flame',
        'The towers beside it fire faster. Later its light reaches further, too.',
        'The more towers around it, the more it is worth. Leave room for them.',
      ),
      'beacon.B': page(
        'The Toll Lamp',
        'Foes that die near it drop more gold. Nobody has worked out why.',
        'Build it early. The sooner it earns, the more you can buy with it.',
      ),
      'beacon.C': page(
        'The Lighthouse',
        'A narrow beam that turns in a circle and burns whatever it crosses.',
        'Put it where the road curves around it, so the beam always has something to hit.',
      ),
    },

    masteries: {
      'archer.A4': page(
        'Last Word',
        'One arrow that kills any badly wounded foe outright.',
        'Let other towers wear foes down. This one finishes them.',
      ),
      'archer.B4': page(
        'Black Sky',
        'Every few volleys, the archers fire so many arrows that the sky goes dark for a second.',
        'The arrows land on an area. Slow the crowd that is standing in it.',
      ),
      'archer.C4': page(
        'The Hunt',
        'When another tower hits the marked foe, this one shoots it too.',
        'It answers every hit on its mark, so surround it with fast towers.',
      ),
      'cannon.A4': page(
        'Earthshaker',
        'Some of its shells shake the ground and stun everyone nearby. Plates fall off shelves in the keep, too.',
        'It stops a whole crowd at once. Have something slow and heavy ready to use the pause.',
      ),
      'cannon.B4': page(
        'Skipping Shell',
        'The shell bounces down the road like a flat stone on water, and explodes at each bounce.',
        'Point it down a long straight road, so every bounce hits someone.',
      ),
      'cannon.C4': page(
        'Chain Fuse',
        'When one mine goes off, it sets off the ones beside it.',
        'Good against a crowd. Only mines with a foe near them go off, so none are wasted.',
      ),
      'frost.A4': page(
        'Heart of Winter',
        'Foes frozen by this tower burst when they die, and the splinters hurt the ones beside them.',
        'Freeze the middle of a crowd, so the bursts hit as many foes as possible.',
      ),
      'frost.B4': page(
        'Whiteout',
        'A snowstorm around the tower. Everything inside it is chilled all the time.',
        'Its reach is what counts, so build it at a bend.',
      ),
      'frost.C4': page(
        'Avalanche',
        'Now and then a wall of snow slides down the road and carries foes back with it.',
        'It pushes foes backwards, so your other towers get to shoot them twice.',
      ),
      'fire.A4': page(
        'Undying Flame',
        'Its fire gets hotter the longer a foe burns. Cinder lit it from the lantern.',
        'Use it on tough foes. Weak ones die before the fire gets hot.',
      ),
      'fire.B4': page(
        'Dragon Breath',
        'A huge breath of flame. There is no dragon, only a bellows, a funnel and Cinder.',
        'It burns everyone in front of it. Point it along the road, not across.',
      ),
      'fire.C4': page(
        'Phoenix',
        'At full heat a bird made of fire flies out, attacks, and comes back to its perch.',
        'The bird only comes while the tower stays at full heat. Keep targets in front of it.',
      ),
      'lightning.A4': page(
        'Endless Arc',
        'The lightning can hit the same foe more than once before it runs out.',
        'It needs at least two foes close together, so that the bolt can jump back and forth.',
      ),
      'lightning.B4': page(
        'Skybreaker',
        'Every few shots, one great bolt drops straight from the sky.',
        'The great bolt goes for the strongest foe nearby, so use it against champions and bosses.',
      ),
      'lightning.C4': page(
        'Storm Grid',
        'Wires run to several towers at once and stun whatever walks under them.',
        'It needs other towers to hold its wires. Spread them out on both sides of the road.',
      ),
      'thorn.A4': page(
        'Nightshade',
        'When a foe has taken as much poison as it can hold, all of it goes off at once.',
        'Fill one foe with poison, and the burst hurts the ones beside it too.',
      ),
      'thorn.B4': page(
        'Old Hedge',
        'A thick hedge grows right across the road. Foes have to stop and cut their way through.',
        'Foes stop at the hedge. Put everything with a wide blast within reach of it.',
      ),
      'thorn.C4': page(
        'Old Grove',
        'The small plants grow into trees. They live longer, hit harder and hold foes in place.',
        'A tree grows where a poisoned foe dies, so plenty of small foes make plenty of trees.',
      ),
      'beacon.A4': page(
        'Answering Bell',
        'Every few shots, a tower beside it fires the same shot twice.',
        'Repeating a heavy shot is worth more, so put your hardest-hitting tower beside it.',
      ),
      'beacon.B4': page(
        'Golden Hour',
        'Pays interest on the gold you have saved. Isolde has checked the sums twice.',
        'The more gold you hold, the more it pays. Save up before you spend.',
      ),
      'beacon.C4': page(
        'Sunlance',
        'The beam stops turning and stays on one foe until it is dead.',
        'The longer it stays on a foe, the more it burns, so give it something big.',
      ),
    },

    fusions: {
      'archer+cannon': page(
        'Siege Bow',
        'A huge crossbow loaded with gunpowder. The bolt goes straight through the first foe and hits the ones behind.',
        'It passes through foes in a line. Point it down the road, not across.',
      ),
      'archer+frost': page(
        'Frost Bow',
        'Arrows tipped with ice. They shatter on impact, and the pieces hit other foes.',
        'Good for a road that is crowded but not armoured.',
      ),
      'archer+fire': page(
        'Fire Arrow',
        'Arrows wrapped in burning cloth. Wren insists that they are lit after they are drawn, not before.',
        'It hits hardest when the foe is already burning. Let another fire tower go first.',
      ),
      'archer+lightning': page(
        'Spark Bow',
        'Each arrow carries a charge. After a few hits, lightning strikes the target.',
        'It rewards steady shooting. Keep it where there is always something to aim at.',
      ),
      'archer+thorn': page(
        'Briar Bow',
        'Arrows cut from living briar. They take root where they hit and hold the foe there.',
        'It holds one foe still at a time. Set it to the strongest.',
      ),
      'cannon+frost': page(
        'Shatter Shell',
        'A shell packed with ice. Everyone near the blast freezes for a moment.',
        'The freeze is short. Put a heavy tower nearby that can use it.',
      ),
      'cannon+fire': page(
        'Firebomb',
        'The shell bursts and leaves a burning pool on the road.',
        'Foes should walk through the fire slowly. Put frost just before it.',
      ),
      'cannon+lightning': page(
        'Thunder Mortar',
        'Every blast throws sparks that jump to foes further away.',
        'The sparks hit what the blast missed. A good choice almost anywhere.',
      ),
      'cannon+thorn': page(
        'Seed Mortar',
        'Fires seeds. Briars grow where they land. Bram aims, Moss chooses the seeds.',
        'It plants the road where it hits, so let it fire at the front of the column.',
      ),
      'fire+frost': page(
        'Steam Vent',
        'Fire and ice in one boiler. It blows out steam that burns and slows. Isolde drew it, Cinder built it, and both claim it.',
        'It only reaches what is close. Build it right at the edge of the road.',
      ),
      'frost+lightning': page(
        'Storm Conduit',
        'When it hits one chilled foe, every other chilled foe nearby takes damage too.',
        'Chill as many foes as you can first. They all share the hit.',
      ),
      'frost+thorn': page(
        'Winterbloom',
        'A flower that grows through snow. Its poison freezes a foe once there is enough of it.',
        'It takes several hits to freeze a foe, so use it on big targets.',
      ),
      'fire+lightning': page(
        'Plasma Coil',
        'Fire and lightning wound into one coil. Everything the lightning jumps to starts burning.',
        'Every jump sets another foe on fire. Use it against crowds that walk close together.',
      ),
      'fire+thorn': page(
        'Ember Briar',
        'Burning thorns. When a foe dies, its fire and poison pass to the ones beside it.',
        'Start with the weakest foe in a thick crowd, and let it spread.',
      ),
      'lightning+thorn': page(
        'Thunder Vine',
        'A vine that has grown up a lightning rod. Each hit makes a poisoned foe take some of its poison damage right away.',
        'Put a Thorn earlier on the road, so foes arrive already poisoned.',
      ),
    },

    reactions: {
      melt: page(
        'Melt',
        'Fire hits a chilled foe. That one hit does much more damage, and the chill is gone.',
        'Slow, heavy fire hits gain the most. Let a frost tower hit the foe first.',
      ),
      superconduct: page(
        'Superconduct',
        'Lightning on a chilled foe weakens it. For a few seconds, everything does more damage to it.',
        'Build frost and lightning where they hit the same foes. All your other towers gain from it.',
      ),
      overload: page(
        'Overload',
        'Fire and lightning on the same foe cause an explosion.',
        'The blast hits everyone nearby, so set it off in the middle of a pack.',
      ),
      shatter: page(
        'Shatter',
        'Frost from a tower with the Shatterfrost upgrade makes a foe brittle. The next arrow or shell does much more damage.',
        'Put archers or cannons beside a frost tower that has Shatterfrost.',
      ),
      wildfire: page(
        'Wildfire',
        'Poison sap burns. Set a poisoned foe on fire and all the poison goes up at once, and the fire jumps to foes close by.',
        'Poison the whole crowd, then set one of them on fire.',
      ),
      photosynth: page(
        'Sunlit Roots',
        'Light makes roots grow. They hurt the foes they hold, and hold them for longer.',
        'Use it on rooted foes, with a Beacon beam or the Dawnlight.',
      ),
      prism: page(
        'Prism',
        'Light hits a chilled foe, splits, and strikes others close by. Isolde drew the angles on the wall to work it out.',
        'Chill the crowd before the light reaches it. It needs neighbours to jump to.',
      ),
    },

    abilities: {
      meteor: page(
        'Meteor',
        'Calls a rock down from the sky. It does heavy damage where it lands and leaves foes burning.',
        'It takes a moment to fall. Aim ahead of them, or hold them in place first.',
      ),
      nova: page(
        'Frost Nova',
        'A burst of cold that slows everyone in a wide circle.',
        'Use it just before the crowd reaches your best towers, not after.',
      ),
      bloom: page(
        'Verdant Snare',
        'Moss puts one hand on the ground, and briars come up and hold everyone in the circle.',
        'It holds everyone who walks, but not flyers. Drop a meteor on them while they stand still.',
      ),
      dawn: page(
        'Dawnlight',
        'Lumen shines as bright as morning for a few seconds. All towers fire at once and then keep firing faster. Hidden foes can be seen, and silenced towers work again.',
        'It speeds up every tower at once, so save it for when they all have something to shoot.',
      ),
    },

    foes: {
      grunt: page(
        'Goblin',
        'Ordinary foot soldiers. The King has forbidden them to touch the farms.',
        'One is easy to stop. They come in groups, so build something that hits several at once.',
      ),
      runner: page(
        'Runner',
        'Fast, with little health. It wants to be the first one at your keep.',
        'Slow it down near the start of the road. It also helps to have a quick tower close to the keep.',
      ),
      tank: page(
        'Brute',
        "A goblin wearing a stove, a gate and part of someone's fence. The plates turn arrows and shells aside.",
        'Arrows and shells do less to it. Fire, frost, lightning and thorns ignore the armour.',
      ),
      shield: page(
        'Shieldbearer',
        'Carries a big shield. The Warden trained these himself, and they still march in step.',
        'The shield blocks half of every arrow and shell. Break it with fire, frost or lightning, then use your bows.',
      ),
      swarm: page(
        'Biter',
        'Small, green and mostly legs. They run in packs of five.',
        'Anything that hits several at once works. Single arrows are wasted on them.',
      ),
      healer: page(
        'Mender',
        'It hums while it walks, and the foes around it heal.',
        'Kill it first. Until it is dead, the others take much longer to kill.',
      ),
      flyer: page(
        'Gloomwing',
        'A giant moth. It flies towards the brightest light it can see, and that is your lantern.',
        'It flies along the road and cuts the corners. A dotted line in the sky shows its way before the wave. Cannons and thorns cannot reach it, so keep bows or lightning near that line.',
      ),
      digger: page(
        'Burrower',
        'It walks for a bit, digs down, and comes up further along the road.',
        'Nothing can hit it underground. Hit it before it digs, or build where it comes up.',
      ),
      splitter: page(
        'Tar Slime',
        'A big ball of tar. When it dies it splits into three smaller ones.',
        'Finish it with fire, and only one small slime is left.',
      ),
      slimelet: page(
        'Slimelet',
        'What is left after a Tar Slime bursts. Smaller and faster.',
        'They appear wherever the big one dies. Try not to let that be next to your keep.',
      ),
      herald: page(
        'Standard-bearer',
        'Carries the flag of the fifth island. The foes around it walk faster and take less damage.',
        'Bring it down before you fight the rest.',
      ),
      sapper: page(
        'Sapper',
        'Carries a bag of hexes and throws them at towers. A tower that is hit stops working for a few seconds.',
        'It throws at the nearest tower. Make that a cheap one.',
      ),
      wraith: page(
        'Hollow Shade',
        'A shadow in the shape of a person. Your towers cannot see it until something lights it up.',
        'Frost, fire and Beacons show it. Keep one of them close to the road.',
      ),
      thief: page(
        'Thief',
        'It creeps past everybody to the keep, fills a sack with your gold and runs back to the gate. It comes in one wave of some runs, and the forecast card says so.',
        'Send Wren onto the road: Wren can hold it for six seconds. If it falls before the gate, all the gold is yours again.',
      ),
      hauler: page(
        'Hauler',
        'A troll that collects towers. It digs its way to one that much gold went into, lifts it onto its shoulders and carries it back to the gate. A blue ring marks the tower it is after. It never takes a Beacon, nor your only tower.',
        'While it lifts, Wren beside it or a spell on it makes it run off without the tower. If it has the tower, kill it before the gate and the tower stands again.',
      ),
    },

    affixes: {
      swift: page(
        'Swift',
        'Longer legs than the rest. It walks much faster.',
        'Slow it down. Look for it at the front.',
      ),
      stout: page(
        'Stout',
        'Bigger and better fed. It has more health and walks a little slower.',
        'It takes longer to kill, so burns and poison have time to work.',
      ),
      warded: page(
        'Warded',
        'Somebody chalked a protective sign on its back. Fire, frost, lightning and thorns do much less to it.',
        'Use arrows and shells instead.',
      ),
      mending: page(
        'Mending',
        'It heals quickly. You can watch its wounds close as it walks.',
        'It heals when nothing has hit it for a moment, so keep hitting it.',
      ),
      volatile: page(
        'Volatile',
        'It fizzes when it walks, and the others keep their distance.',
        'It bursts when it dies and silences the towers beside it. Kill it from far away.',
      ),
    },

    bosses: {
      warden: page(
        'The Warden',
        "He leads the King's army. For forty years he wrote down the day spring came to Hearthrock, and it was always too early. Before an attack he sends a note, so that people can leave the keep in time.",
        'When he raises his shield, hit him with an ability, or with several fire, frost and lightning towers. The attack breaks, and for a moment he stands still and takes more damage.',
      ),
      tidemother: page(
        'The Tidemother',
        'She lives in the bay of Saltmarsh. When the ice came she held the tide in, because shallow water freezes to the bottom and her young would have frozen with it. She believes Hearthrock sent the ice, and she is right.',
        'A meteor on her, or hits from several fire towers, breaks the wave before it falls. She heals in the rain unless she is burning.',
      ),
      kiln: page(
        'The Kiln Giant',
        'When the mountain went cold he heated the whole town for one winter, until the last boat had left. He knows which island the snow came from.',
        'Frost cracks his armour, and while he is chilled he cannot repair it. A frost nova, or hits from several frost towers, breaks his attacks.',
      ),
      briar: page(
        'The Briar Queen',
        'Five Keepers asked her to guard the paper they had signed, because they did not trust each other with it. She still does. The hedge around her garden is taller than the keep.',
        'When her roots grab your towers, click each of them to cut it free. Do it in time, and she stands still for a moment and takes more damage. Use fire on her thorns and on the tar slimes.',
      ),
      king: page(
        'The Hollow King',
        "His island took the winter for all five, for one year. Then it was Hearthrock's turn, and Hearthrock asked for one more year, every year. When his last neighbour left, he decided to put out every lantern, so that each island would get its own winter back.",
        'He darkens towers, and they stop firing. Dawnlight, a meteor on him or a new Beacon in the dark circle breaks the attack. Towers beside a Beacon come back in half the time.',
      ),
    },

    ruins: {
      mill: page(
        'Windmill',
        'It ground flour for the whole island until the roof fell in.',
        'Repair it early. The sooner it turns, the more waves it pays for.',
      ),
      mine: page(
        'Gold mine',
        'The miners stopped when the hill started to move. The gold is still there, and so is their cart.',
        'It raises the gold from every foe, so it pays most in long waves.',
      ),
      forge: page(
        'Forge',
        'The smith kept the fire going day and night. The tools are still hanging where they were left.',
        'Repair it before you upgrade the towers next to it. The top upgrades save you the most.',
      ),
      watch: page(
        'Watchtower',
        'From the top you can see the whole road. The stairs have collapsed, so nobody has been up there for years.',
        'Build towers around it, best of all those that shoot slowly and hit hard.',
      ),
      shrine: page(
        'Shrine',
        'Older than the keep. The crystal in the middle stores light the way a jar stores water.',
        'It helps every ability at once, so it is worth more the more often you use them.',
      ),
      chapel: page(
        'Chapel',
        'People rang the bell when a boat came home. The tower fell, and the bell has been lying in the grass since.',
        'It gives back lives you have lost, never more than you started with.',
      ),
      ballista: page(
        'Old ballista',
        'A crossbow the size of a rowing boat. All it needs is a new rope.',
        'It hits flying foes too, and it always picks the one with the most health.',
      ),
    },
    islands: {
      hearthrock: page(
        'Hearthrock',
        'One hill with a keep on top and farms on the sides. Spring comes weeks earlier here than anywhere else, and the harvests are good. People say it is the soil.',
        'Build at the bends. A tower inside a curve gets to shoot the same foes twice.',
      ),
      saltmarsh: page(
        'Saltmarsh',
        'Half land, half water, with a town on stilts. The harbour has written down the weather every day for a hundred years. The tide has been wrong since the lantern went out.',
        'There is less ground to build on, and more foes that fly. Keep something that can hit them.',
      ),
      cinderpeak: page(
        'Cinderpeak',
        'A volcano with a town on it. The ground used to be hot enough to bake bread in. When the lantern went out the mountain went cold, and everyone took the boats.',
        'Repair the gold mine early. It adds to the gold from every foe you kill afterwards.',
      ),
      thornwood: page(
        'Thornwood',
        'An old, dark forest with a rose garden in the middle. The five Keepers signed their agreement there.',
        'Two roads become one. Build where they meet, and you guard both.',
      ),
      throne: page(
        'The Hollow Throne',
        "The King's island. Nine hundred people lived here once. It has had the winters of the other islands on top of its own, and now there is one house left with a light in it.",
        'The King can stop several towers at once, so do not build them all in one place.',
      ),
    },

    seasons: {
      winter: page(
        'Winter',
        'The year starts here, with snow on the ground and long nights.',
        'Cold lasts longer in the snow. A good time to rely on Frost.',
      ),
      spring: page(
        'Spring',
        'The snow melts and the streams fill up. On Hearthrock it takes three days.',
        'Expect rain: bad for fire, very good for lightning.',
      ),
      summer: page(
        'Summer',
        'Long days and dry grass. It stays light so late that Lumen has little to do.',
        'Heat makes your fires burn hotter, and makes the foes walk faster.',
      ),
      autumn: page(
        'Autumn',
        'The harvest comes in. What is in the barn now has to last until spring.',
        'Fog and wind take turns. Do not rely on one long-range tower.',
      ),
    },

    weather: {
      clear: page(
        'Clear',
        'No rain, no wind, nothing. Nobody pays for a forecast on a day like this.',
        'It helps nobody and slows nobody. A fair test of what you have built.',
      ),
      rain: page(
        'Rain',
        'It comes in from the west and usually stays for a while.',
        'It weakens fire and helps lightning. Lead with lightning.',
      ),
      fog: page(
        'Fog',
        'Thick fog from the sea. You can hardly see the second bend.',
        'Every tower sees less far. The ones close to the road will not mind.',
      ),
      wind: page(
        'Wind',
        'Strong enough to slam doors and take hats.',
        'It blows arrows and shells off course and pushes the foes along. Rely on fire, frost and lightning.',
      ),
      storm: page(
        'Storm',
        'Thunder and lightning. Tamsin forecast it, and is outside making sure.',
        'Lightning does more damage, but every tower fires a little slower.',
      ),
      snow: page(
        'Snow',
        'Deep snow on the road. Everybody walks slower, foes included.',
        'Foes are slower and the cold lasts longer. Good weather for frost towers.',
      ),
      heat: page(
        'Heatwave',
        'So hot that the air shimmers. The archers have asked for a roof.',
        'Fire burns hotter, but the foes walk faster. Slow them down early.',
      ),
      night: page(
        'Night wave',
        'In some runs one wave comes at night, and the forecast card says so. A foe outside the light takes half damage.',
        'The keep, Fire towers and Beacons give light, and Wren carries a lantern. Send Wren to the towers that have no light. Dawnlight shows every foe.',
      ),
    },

    road: {
      wall: page(
        'Barricade',
        'Sharpened stakes on the road. Foes on foot stop there and strike it until it breaks, and your towers shoot at them all that time. Bosses smash it at once. Flyers pass over it, and a Burrower that is under the ground passes below. A Thief and a Hauler are stopped on their way back to the gate.',
        'Put it where many towers shoot. Wren mends it while standing next to it, slowed foes strike it less often, and a Thorn tower in reach poisons those who strike.',
      ),
      rock: page(
        'Boulder',
        'It stands at a bend of the road. Let it go in a wave: it rolls along the road towards the keep, hits every foe on foot in its way and stuns them, then breaks. The next wave brings a new one.',
        'It stops at a barricade and hits the foes who wait there twice. If it hits a burning foe, it sets everybody after that on fire.',
      ),
    },

    cast: {
      lumen: page(
        'Lumen',
        'The light in your lantern. Orrin looked after Lumen for forty years. Now it is your turn.',
        'Lumen gives you a gift when a season ends.',
      ),
      wren: page(
        'Wren',
        'Captain of the archers. Wren says what everyone else is only thinking.',
        'Archers are the cheapest towers that can hit flyers.',
      ),
      bram: page(
        'Bram',
        'Gunner on Hearthrock for forty years. Bram trusted the last Keeper, Orrin, and rowed his letters over every autumn without asking what was in them.',
        'Cannons cannot hit anything that flies. Bram has tried.',
      ),
      isolde: page(
        'Isolde',
        'Studies ice. Isolde came for one winter to find out why the lantern burns so little oil, and stayed until the numbers added up.',
        'Build frost near fire or lightning. Together they set off a reaction.',
      ),
      cinder: page(
        'Cinder',
        'Grew up on Cinderpeak and left on the last boat, when the mountain went cold. Cinder wants the lantern there lit again, and wants to know who is to blame.',
        'Fire and ice work well together, even when Cinder and Isolde do not.',
      ),
      tamsin: page(
        'Tamsin',
        'Sells weather forecasts to ships from the pier on Saltmarsh. Tamsin noticed years ago that the snow clouds all go east, and assumed that someone else had, too.',
        'Lightning does more damage in the rain, and jumps further between chilled foes.',
      ),
      moss: page(
        'Old Moss',
        'A gardener from Thornwood, who carried the chairs out on the day the five Keepers signed. Moss remembers who sat where.',
        'Thorns work best on big, slow foes.',
      ),
      king: page(
        'The Hollow King',
        'Keeper of the fifth lantern. His island went first because he offered. They call him Hollow because there is nobody left there for him to rule.',
        'Keep a Beacon beside your best towers. When he stops them, they start again in half the time.',
      ),
    },
  };

  const KINDS = [
    { id: 'towers', name: 'Towers' },
    { id: 'branches', name: 'Paths' },
    { id: 'masteries', name: 'Masteries' },
    { id: 'fusions', name: 'Fusions' },
    { id: 'reactions', name: 'Reactions' },
    { id: 'abilities', name: 'Abilities' },
    { id: 'foes', name: 'Foes' },
    { id: 'affixes', name: 'Traits' },
    { id: 'bosses', name: 'Bosses' },
    { id: 'ruins', name: 'Ruins' },
    { id: 'road', name: 'The road' },
    { id: 'islands', name: 'Islands' },
    { id: 'seasons', name: 'Seasons' },
    { id: 'weather', name: 'Weather' },
    { id: 'cast', name: 'People' },
  ];

  // The names used in play win over the ones above. Read when asked for: the tables load after this file.
  function liveName(kind, id) {
    try {
      if (kind === 'towers') return TOWERS[id] && TOWERS[id].name;
      if (kind === 'masteries') {
        const [t, n] = id.split('.');
        return TREES[t] && TREES[t][n] && TREES[t][n].name;
      }
      if (kind === 'fusions') return MERGE_DEFS[id] && MERGE_DEFS[id].name;
      if (kind === 'reactions') return REACTIONS[id] && REACTIONS[id].name;
      if (kind === 'weather') return WEATHER[id] && WEATHER[id].name;
      if (kind === 'bosses') return globalThis.BOSSES && BOSSES[id] && BOSSES[id].name;
    } catch (_) {
      /* a table that is not there: the name above will do */
    }
    return null;
  }
  // A person is known once they have spoken in the story.
  const met = (who) => !!globalThis.Story && Story.told().some((id) => Story.get(id).lines.some((l) => l.who === who));
  const make = (kind, id) => {
    const p = PAGES[kind][id],
      seen = globalThis.Profile ? Profile.seen[kind] : null;
    return {
      kind,
      id,
      name: liveName(kind, id) || p.name,
      text: p.text,
      tip: p.tip,
      known: kind === 'road' ? true : kind === 'cast' ? met(id) : !!(seen && seen[id]),
    };
  };

  globalThis.Codex = {
    KINDS,
    PAGES,
    list(kind) {
      return PAGES[kind] ? Object.keys(PAGES[kind]).map((id) => make(kind, id)) : [];
    },
    get(kind, id) {
      return PAGES[kind] && PAGES[kind][id] ? make(kind, id) : null;
    },
    progress(kind) {
      let have = 0,
        all = 0;
      for (const k of kind ? [kind] : Object.keys(PAGES))
        for (const p of this.list(k)) {
          all++;
          if (p.known) have++;
        }
      return { have, all };
    },
  };
})();
