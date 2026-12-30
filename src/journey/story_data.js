// The story: who speaks, what they say and when. Words and a small picker; nothing here draws or knows the rules.
// Owner: saga. saga.js listens to the game and asks Story.next(); the shell shows what comes back.
//
// Story.next(trigger, ctx)  picks what to say, remembers it (Profile.story) and returns it, or null for silence:
//        { id, kind, trigger, lines: [{ who, name, text }] }
//        kind 'scene'  before or after a run: full dialogue, the player steps through it
//        kind 'aside'  a short exchange during play: shown at the edge, never stops the game
//        kind 'bark'   one line during play
//        Unseen once-only entries come first, the most exact match first. Then the repeatable ones, never one of those
//        said lately. ctx may hold island, mode, difficulty, wave, lives, season, boss, foe, tower, ... : island, mode and
//        difficulty default to the current Run.
// Story.peek(trigger, ctx)  the same without remembering.   Story.fresh(trigger, ctx)  is there something unseen?
// Story.get(id)             one entry in the same shape (to replay a scene from the codex).
// Story.told()              ids of the scenes already seen, in the order of the tale.
// Story.CAST                { id: { name, role, color } }.   Story.ENTRIES  everything below.   Story.TRIGGERS  every `when`.
//
// Asked for by the shell itself: 'title' (a greeting for the title screen), 'chart' (the sea chart opens), 'almanac'
// (the perk screen opens), 'prologue' (before the first run; if the shell does not ask, saga.js plays it on the island. Its
// other two parts, 'prologueKing' and 'prologueSpring', follow in the first wave and after the first gift),
// and 'unlock' with { kind: 'tower' | 'ability' | 'island' | 'daily', id } for the end screen. The rest arrive as td:story.
//
// An entry: { id, when, is: { field: value or [values] }, once, kind, lines: [[who, text, mood?], ...] }. The mood
// (glad, sad, stern, wonder, worry, calm) is for the portrait; without one it is read from the words. Lines stay under 140 characters.
'use strict';

(function () {
  // The plot, for whoever writes the next line. A lantern does not end winter, it pushes it on to the islands whose lanterns are
  // out. Forty years ago the five Keepers signed an agreement: each year one island puts out its lantern and takes the winter
  // for all five, and the other four feed it. The King's island went first. Hearthrock was second, and its Keeper, Orrin, wrote
  // "one more year" every autumn. After forty winters the King's island was empty, and he set out to put out every lantern, so
  // that each island gets its own winter back. He is right about what happened. He is wrong that it works: five short harvests
  // feed nobody, four good ones can carry a fifth island. What is missing is a reason to trust Hearthrock, so Hearthrock goes next.
  // Clues in order: spring comes early at home (1), the snow clouds go east (2), Lumen admits it (3), the letters (4).
  // Orrin died in the autumn before the first run. A run is one year, winter to winter. Lumen travels along and keeps winter off
  // the island while they fight; when the year is held, that island's own lantern is lit and stays lit.
  // A line about a foe is said as it walks in, before it has done anything. A line after a defeat cannot know how it happened.
  const CAST = {
    lumen: { name: 'Lumen', role: 'The light in your lantern', color: 0xffe2a0 },
    wren: { name: 'Wren', role: 'Captain of the archers', color: 0xd8f0b0 },
    bram: { name: 'Bram', role: 'Gunner', color: 0xffb347 },
    isolde: { name: 'Isolde', role: 'Scholar of frost', color: 0x9fe3ff },
    cinder: { name: 'Cinder', role: 'Fire-tender', color: 0xff7a3d },
    tamsin: { name: 'Tamsin', role: 'Weather forecaster', color: 0xfff06b },
    moss: { name: 'Old Moss', role: 'Gardener', color: 0x8fd06a },
    king: { name: 'The Hollow King', role: 'Keeper of the fifth lantern', color: 0xb48cff },
  };

  const ENTRIES = [];
  const add = (kind, once, id, when, is, lines) => ENTRIES.push({ id, when, is: is || {}, once, kind, lines });
  const CAMPAIGN = 'campaign';
  const scene = (id, when, is, lines) => add('scene', true, id, when, { mode: CAMPAIGN, ...is }, lines);
  const aside = (id, when, is, lines) => add('aside', true, id, when, is, lines);
  // Repeatable one-liners: each [who, text] becomes an entry of its own.
  const barks = (when, is, list) => {
    const tag =
      when +
      Object.values(is || {})
        .map((v) => '.' + [].concat(v)[0])
        .join('');
    list.forEach((l, i) => add('bark', false, tag + '#' + (i + 1), when, is, [l]));
  };

  // ==================================================================================================================
  // The tale
  // ==================================================================================================================
  scene('prologue', 'prologue', {}, [
    [
      'lumen',
      "You're the new Keeper. I'm Lumen, the light in this lantern. Orrin looked after me for forty years. He died this autumn.",
    ],
    ['wren', "I'm Wren. I run the archers. I'd give you a week to settle in, but there's an army on our road."],
  ]);
  // Said in the corner while the first wave walks in, so that the first tower comes within half a minute.
  scene('prologue.king', 'prologueKing', {}, [
    [
      'wren',
      'This army belongs to the Hollow King. There are five islands with one lantern each, and he goes from island to island putting them out.',
    ],
    [
      'wren',
      "His own is dark. Three years ago he put out Saltmarsh, Cinderpeak and Thornwood. It's been winter there ever since. We're the last.",
    ],
  ]);
  // After the first gift, just before the first spring.
  scene('prologue.spring', 'prologueSpring', {}, [
    ['lumen', 'While a lantern burns, its island gets a spring. The islands without one are stuck in winter.'],
    ['wren', 'How does a lantern stop a winter?'],
    ['lumen', "It's a long story. I'll tell you once we've got through this year."],
    ['lumen', "His army will keep coming all year. If I'm still lit when it snows again, we've won."],
  ]);

  // ---------- Hearthrock ----------
  scene('hearthrock.arrive', 'arrive', { island: 'hearthrock' }, [
    ['wren', "That was only the first wave. While it's quiet, Keeper, you should meet the others."],
    [
      'bram',
      'Bram, cannons. I worked for Orrin the whole forty years. If you want to know how he did something, ask me.',
    ],
    [
      'isolde',
      'Isolde. I came to study the lantern. It burns far too little oil to melt that much snow, and nobody can tell me why.',
    ],
    ['cinder', "Cinder. I do fire. I'm from Cinderpeak, so I've seen what happens when the lantern goes out."],
  ]);
  aside('hearthrock.spring', 'season', { island: 'hearthrock', season: 1, mode: CAMPAIGN }, [
    ['isolde', "Deep snow on Monday, mud by Thursday. Snow doesn't melt that fast."],
    ['lumen', 'It does here.'],
  ]);
  aside('hearthrock.summer', 'season', { island: 'hearthrock', season: 2, mode: CAMPAIGN }, [
    ['cinder', "I'd forgotten what warm feels like. The year I left home, it was still snowing at midsummer."],
    ['wren', "We'll get your lantern lit again. This one first."],
  ]);
  aside('hearthrock.autumn', 'season', { island: 'hearthrock', season: 3, mode: CAMPAIGN }, [
    ['wren', "They walked past every farm on the way up and didn't touch one."],
    ['bram', "So they're not after food."],
    ['wren', 'No. Only the lantern.'],
  ]);
  aside('warden.arrive', 'bossArrive', { boss: 'warden' }, [
    [
      'wren',
      "That's the Warden, who leads the King's army. He sent a note yesterday, so we'd have a day to get the families out of the keep.",
    ],
    ['lumen', 'At least he warned us first.'],
  ]);
  aside('warden.defeat', 'bossDefeat', { boss: 'warden' }, [
    ['wren', "He's down. There's a notebook in his coat. I'll read it when this is over."],
  ]);
  scene('hearthrock.victory', 'victory', { island: 'hearthrock' }, [
    ['lumen', "It's snowing again. That's a whole year, and I'm still lit. Thank you, Keeper."],
    ['wren', "I've read the Warden's notebook. It covers forty years, with one line for each year."],
    ['isolde', "They're dates. The first day of spring on Hearthrock, every year since Orrin took over."],
    ['wren', 'The King used to be a Keeper, too. But why would he want to know when our snow melts?'],
    ['isolde', "I don't know. But it melts weeks too early, every single year. I'd assumed that was normal here."],
    ['lumen', 'We should go to Saltmarsh. Theirs is the nearest dark lantern.'],
    ['wren', 'You know something about this, Lumen.', 'stern'],
    [
      'lumen',
      "I do, and I'll tell you. But Saltmarsh has been dark for three years, so let's light that lantern first.",
      'sad',
    ],
  ]);
  scene('hearthrock.defeat', 'defeat', { island: 'hearthrock' }, [
    ['lumen', "I'm still lit, Keeper. Only just."],
    ['wren', 'They reached the keep. Look at where they got past us, and put more towers there.'],
    ['lumen', "Then we start again from winter. I'm ready when you are."],
  ]);

  // ---------- Saltmarsh ----------
  scene('saltmarsh.arrive', 'arrive', { island: 'saltmarsh' }, [
    [
      'lumen',
      "I left a flame burning at home. I'll keep winter off this island while we're here. After a year, its own lantern can take over.",
    ],
    [
      'tamsin',
      "I'm Tamsin. I sell weather forecasts to ships. For three years the forecast has been snow, so nobody buys one.",
    ],
    [
      'tamsin',
      "The tide has been wrong, too, since our lantern went out. Something in the bay won't let the water go back out.",
    ],
    ['isolde', 'Does the harbour write things like that down?'],
    ['tamsin', "Tides and weather, every day for a hundred years. Nobody's ever asked to read it."],
    ['isolde', "I'm asking."],
    [
      'wren',
      "Some of the King's army can fly. Bram's cannons can't aim that high, Keeper, so we'll need archers here.",
    ],
  ]);
  aside('saltmarsh.spring', 'season', { island: 'saltmarsh', season: 1, mode: CAMPAIGN }, [
    ['tamsin', "The ice is breaking up! I get to change my forecast. I haven't done that in three years.", 'glad'],
    ['isolde', "Tamsin, try your lightning on something I've chilled. It jumps further."],
  ]);
  aside('saltmarsh.summer', 'season', { island: 'saltmarsh', season: 2, mode: CAMPAIGN }, [
    [
      'isolde',
      'The harbour book says snow clouds used to pass over from Hearthrock every autumn. They never dropped anything here.',
    ],
    ['tamsin', 'No, they always kept going east.'],
    ['isolde', "What's east?"],
    ['tamsin', "The King's island. Nobody sails there."],
  ]);
  aside('saltmarsh.autumn', 'season', { island: 'saltmarsh', season: 3, mode: CAMPAIGN }, [
    ['tamsin', 'There they go. Snow clouds from your island, and not one flake is landing here.'],
    ['wren', 'Did they land here last year?'],
    ['tamsin', 'Yes. Last year there was no lantern burning here.'],
  ]);
  aside('tidemother.arrive', 'bossArrive', { boss: 'tidemother' }, [
    [
      'tamsin',
      "That's the Tidemother. She's the one holding the water in. If the bay gets shallow, it freezes to the bottom, and her young live down there.",
    ],
    ['wren', "So she's been keeping them alive. Then why is she coming for us?"],
    ['tamsin', 'She thinks your island sent the ice.'],
  ]);
  aside('tidemother.defeat', 'bossDefeat', { boss: 'tidemother' }, [
    ['tamsin', "She's turning back, and she's letting the water go. I think she's seen that the ice is gone."],
  ]);
  scene('saltmarsh.victory', 'victory', { island: 'saltmarsh' }, [
    [
      'tamsin',
      "Our lantern's lit and the tide's going out. Half the town is on the pier, looking at mud. They're thrilled.",
      'glad',
    ],
    [
      'isolde',
      "I put the Warden's notebook next to the harbour book. When Hearthrock has an early spring, the King's island has a longer winter.",
    ],
    ['isolde', "That's why you burn so little oil, Lumen. You don't melt the snow. You send it to somebody else."],
    ['wren', 'Lumen, is that true?'],
    ['lumen', "Yes. Cinderpeak is next. When that one is lit, I'll tell you all of it."],
    ['wren', "You'll tell all of us, then. Cinder, too.", 'stern'],
  ]);
  scene('saltmarsh.defeat', 'defeat', { island: 'saltmarsh' }, [
    ['tamsin', "I'd forecast a win. I'll be giving some money back."],
    ['wren', 'The ones on the road and the ones in the air need different towers. Check that we have enough of both.'],
    ['lumen', "I'm still lit. We can go again."],
  ]);

  // ---------- Cinderpeak ----------
  scene('cinderpeak.arrive', 'arrive', { island: 'cinderpeak' }, [
    ['cinder', "That's my street. You can still see the roofs."],
    [
      'cinder',
      'The mountain went cold when the lantern went out. We got through one winter, and then everyone took the boats.',
    ],
    [
      'moss',
      "I took a boat the other way. I'm Moss. My garden on Thornwood froze, and here the ground is still a little warm, deep down.",
    ],
    ['moss', 'You got my thorn cuttings, then? Plant them next to the road. They poison whoever walks through.'],
    ['wren', 'We did, thank you. Cinder, are you all right to do this?'],
    ['cinder', "I've been waiting three years to do this."],
  ]);
  aside('cinderpeak.spring', 'season', { island: 'cinderpeak', season: 1, mode: CAMPAIGN }, [
    ['cinder', "There's steam coming up through the street again. People could move back."],
    ['moss', 'Next year, maybe. Let the ground dry out first.'],
  ]);
  aside('cinderpeak.summer', 'season', { island: 'cinderpeak', season: 2, mode: CAMPAIGN }, [
    ['isolde', 'My ice keeps melting before I can measure it.'],
    ['cinder', 'Good.'],
  ]);
  aside('cinderpeak.autumn', 'season', { island: 'cinderpeak', season: 3, mode: CAMPAIGN }, [
    ['cinder', 'So when our lantern went out, the winter that Hearthrock sends away started landing on us.'],
    ['isolde', 'Yes.'],
    ['cinder', 'And Hearthrock kept sending it.', 'stern'],
    ['isolde', 'Every year.'],
  ]);
  aside('kiln.arrive', 'bossArrive', { boss: 'kiln' }, [
    [
      'cinder',
      "The Kiln Giant. After the lantern went out he heated the whole town for a winter. We'd all be dead without him.",
    ],
    ['wren', 'Then why is he fighting us?'],
    ['cinder', 'Because he knows which island the snow came from.', 'stern'],
    ['isolde', "Frost cracks his armour. He's had enough cold from us already, so I'm sorry about this."],
  ]);
  aside('kiln.defeat', 'bossDefeat', { boss: 'kiln' }, [
    ['cinder', "He's still warm. Leave him there. He'll be up again by morning, and the lantern will be lit."],
  ]);
  scene('cinderpeak.victory', 'victory', { island: 'cinderpeak' }, [
    [
      'lumen',
      "You've worked out most of it. I push winter off the island I'm on, and it lands wherever there's no lantern burning.",
    ],
    ['bram', 'Orrin told me it blew out to sea.'],
    ['lumen', 'Orrin asked me not to bring it up.', 'worry'],
    [
      'isolde',
      "For three years, some of it landed here. Before that, all of it went to the King's island. Four islands' winters and his own.",
    ],
    ['cinder', 'Then we should put all of the lanterns out.', 'stern'],
    ['isolde', 'Then every island gets half a year of snow, and none of them can grow enough food in the other half.'],
    [
      'moss',
      'There was an agreement about this once. I was there when the Keepers signed it. The paper is on Thornwood.',
    ],
    ['cinder', 'Fine. We read it first. Then we decide about the lanterns.', 'stern'],
  ]);
  scene('cinderpeak.defeat', 'defeat', { island: 'cinderpeak' }, [
    ['cinder', "I left this island once already. I'm not doing it again.", 'worry'],
    ['moss', "Then sit down for a minute, and we'll look at where they got through."],
    ['cinder', 'One minute.'],
  ]);

  // ---------- Thornwood ----------
  scene('thornwood.arrive', 'arrive', { island: 'thornwood' }, [
    ['moss', 'The agreement was signed in the rose garden, in the middle of the forest. Five Keepers at one table.'],
    ['bram', 'Was Orrin there?'],
    ['moss', 'He was the youngest of the five. He made a good speech.'],
    ['wren', 'There are two roads here. They join before the keep, so build there and you cover both.'],
    [
      'lumen',
      "There are Hollow Shades here. Your towers can't see them in the dark, so build a Beacon or two by the road.",
    ],
  ]);
  aside('thornwood.spring', 'season', { island: 'thornwood', season: 1, mode: CAMPAIGN }, [
    ['moss', "The roses have buds. I'd given up on those.", 'wonder'],
    ['cinder', 'And who got the winter we just sent off?'],
    ['isolde', "The King's island. It's the only one still dark."],
  ]);
  aside('thornwood.summer', 'season', { island: 'thornwood', season: 2, mode: CAMPAIGN }, [
    ['bram', 'I rowed a letter to the King every autumn. Orrin said it was to wish him well.'],
    ['wren', 'Every autumn? What did the King write back?'],
    ['bram', "He didn't. I thought that was rude of him."],
  ]);
  aside('thornwood.autumn', 'season', { island: 'thornwood', season: 3, mode: CAMPAIGN }, [
    ['wren', 'The hedge around the garden is taller than the keep. Someone wants that paper left alone.'],
    ['moss', "That's the Briar Queen. The Keepers asked her to guard it. They didn't trust each other to."],
  ]);
  aside('briar.arrive', 'bossArrive', { boss: 'briar' }, [
    ['wren', "Can't you talk to her, Moss?"],
    ['moss', 'I did. She asked if I was one of the five Keepers. I said no. She takes the job seriously.'],
  ]);
  aside('briar.defeat', 'bossDefeat', { boss: 'briar' }, [
    ['moss', 'We only want to read it, Your Majesty. You can have it back afterwards.'],
  ]);
  scene('thornwood.victory', 'victory', { island: 'thornwood' }, [
    [
      'moss',
      'Here it is. "Each year one island puts out its lantern and takes the winter for all five. The other four feed it."',
    ],
    ['isolde', 'Four good harvests can carry one bad year. That would work.'],
    ['moss', "It did, for one year. The King's island went first. He offered to."],
    ['wren', 'Whose turn was it after that?'],
    ['moss', "Hearthrock's."],
    [
      'isolde',
      'There are letters pinned to it. The King must have left them. "Poor harvest this year. Could you manage one more winter? Orrin."',
    ],
    ['isolde', 'There are thirty-nine of them, one a year. After the first few he stopped changing the wording.'],
    ['bram', 'I rowed every one of those over.', 'sad'],
    ['wren', "The King took everyone's winter for a year, as agreed. Then it was our turn, and we never took it."],
  ]);
  scene('thornwood.defeat', 'defeat', { island: 'thornwood' }, [
    ['wren', 'Two roads, and we have to hold both of them.'],
    ['moss', 'Build where they join next time. One tower there does the work of two.'],
    ['lumen', 'And put a Beacon by the road, so the Shades have nowhere to hide.'],
  ]);

  // ---------- The Hollow Throne ----------
  scene('throne.arrive', 'arrive', { island: 'throne' }, [
    ['king', "You've read the letters. Good, that saves time.", 'stern'],
    [
      'king',
      "When the last lantern is out, every island gets its own winter and nobody else's. It's fair, and I don't have to trust anyone.",
    ],
    ['isolde', "It's fair, and it won't work. Five short harvests won't feed anybody."],
    ['king', 'Nobody minded when only one island was starving.', 'stern'],
    ['wren', 'How many people lived here?'],
    ['king', 'Nine hundred. The last of them left three years ago. After that I started putting out your lanterns.'],
  ]);
  aside('throne.spring', 'season', { island: 'throne', season: 1, mode: CAMPAIGN }, [
    ['king', 'Snow, melting. I waited forty years to see that. I had pictured fewer archers.'],
    ['bram', "I brought you the letters. I didn't know what was in them."],
    ['king', 'I know. You always asked if I wanted to send a reply.'],
  ]);
  aside('throne.summer', 'season', { island: 'throne', season: 2, mode: CAMPAIGN }, [
    ['king', 'There was an orchard behind the house. We burned it in the ninth winter, to stay warm.'],
    ['cinder', 'We burned ours in the first.'],
    ['king', "Yes. Your lantern was my doing. I haven't forgotten."],
  ]);
  aside('throne.autumn', 'season', { island: 'throne', season: 3, mode: CAMPAIGN }, [
    ['king', 'This is when the letter from Hearthrock usually comes.'],
    ['wren', "There won't be one this year.", 'stern'],
  ]);
  aside('king.arrive', 'bossArrive', { boss: 'king', island: 'throne', mode: CAMPAIGN }, [
    [
      'king',
      "Say you win. You'll light my lantern, tell me how sorry you are, and go home. Next autumn there will be a letter.",
    ],
    ['wren', 'Not this time. Archers, ready.'],
  ]);
  aside('king.phase1', 'bossPhase', { boss: 'king', nth: 1, mode: CAMPAIGN }, [
    ['king', 'I agreed to one winter. I was never angry about that one.', 'stern'],
  ]);
  aside('king.phase2', 'bossPhase', { boss: 'king', nth: 2, mode: CAMPAIGN }, [
    ['king', 'I took my turn. Then I took yours, thirty-nine times.', 'stern'],
  ]);
  aside('king.defeat', 'bossDefeat', { boss: 'king', island: 'throne', mode: CAMPAIGN }, [
    ['wren', "Hold your fire. He's done."],
    ['bram', 'Somebody help him up.'],
  ]);
  scene('throne.victory', 'victory', { island: 'throne' }, [
    ['king', 'Well, you won. This is where you promise me something.', 'calm'],
    ['lumen', 'No promises. We light your lantern now. And when we get home, Keeper, you put me out.'],
    ['wren', 'Lumen?', 'wonder'],
    ['lumen', "It was Hearthrock's turn thirty-nine years ago. We're late."],
    ['king', "You'll have snow until next autumn. You have no idea what that's like."],
    ['cinder', "I do. I'll show them how to get through it.", 'glad'],
    ['isolde', "We'll need food from the other four islands, yours too. It's in the agreement."],
    ['king', 'Nothing has grown here for forty years.'],
    ['moss', 'Then we start with beans. I brought some.'],
    ['king', 'And if you light your own lantern again after a month?'],
    ['bram', "Come and check, whenever you like. I'll row you over myself."],
  ]);
  scene('throne.defeat', 'defeat', { island: 'throne' }, [
    ['king', 'Your lantern goes out tonight. You only have to live with your own winter. I had five.'],
    ['wren', "Get up, Keeper. He's right about the letters. He's wrong about what to do next."],
    ['lumen', "I'm not out yet. We try again."],
  ]);
  scene('epilogue', 'epilogue', { island: 'throne' }, [
    ['lumen', "You've lit me again, so that must have been a year. What did I miss?"],
    ['wren', 'Snow. Then more snow. Saltmarsh sent fish every week, and I never want to see a fish again.'],
    ['cinder', 'Cinderpeak sent coal. My aunt wrote "loan" on every sack.'],
    [
      'tamsin',
      "I forecast snow for Hearthrock every morning, and I was right every time. It's been my best year.",
      'glad',
    ],
    ['bram', 'The King came over once a month to look at the lantern.'],
    ['wren', 'He was checking that it was still out.'],
    ['bram', 'At first. After a while he stayed for dinner.'],
    ['moss', "He has eleven bean plants. He'll tell you about each of them.", 'glad'],
    [
      'isolde',
      "It's Saltmarsh's turn now. Their mayor wrote that they aren't quite ready, and asked us to wait one more year.",
    ],
    ['lumen', 'What did you tell them?'],
    ['wren', "We sent them Orrin's letters, all thirty-nine. They put their lantern out the same evening."],
  ]);

  // ==================================================================================================================
  // First times
  // ==================================================================================================================
  const FIRST_FOE = {
    grunt: [['wren', 'Goblins. One is easy, but they never come alone.']],
    runner: [['wren', "Runners. They don't have much health, but they're fast. Hit them early, or slow them down."]],
    tank: [
      ['bram', "That one's wearing a stove. Arrows and my shells won't hurt it much."],
      ['isolde', 'Fire and frost will. They go straight through armour.'],
    ],
    shield: [
      ['isolde', 'Shieldbearers. That shield stops half of every arrow and shell. Fire and frost go straight through.'],
    ],
    swarm: [['cinder', "Biters, a whole pack of them. Hit several at once, or you'll never keep up."]],
    healer: [['wren', "The one that's humming is a Mender. It heals the others, so it goes first."]],
    flyer: [
      ['wren', 'Gloomwings. They fly, and they cut every corner of the road.'],
      ['bram', "I can't aim that high. They're yours."],
    ],
    digger: [['moss', "That's a Burrower. Nothing can hit it once it's underground. Frost stops it from digging."]],
    splitter: [
      ['cinder', "A Tar Slime. When it dies it bursts into three small ones. If fire kills it, there's only one."],
    ],
    herald: [
      [
        'isolde',
        'The one with the flag is a Standard-bearer. Everyone near it walks faster and is harder to hurt. Get it first.',
      ],
    ],
    sapper: [
      ['bram', "That one has a bag full of something, and it's looking at my cannon."],
      ['isolde', 'Hexes. A tower that gets hit stops working for a few seconds. Kill it before it throws.'],
    ],
    wraith: [
      [
        'lumen',
        "There's a Hollow Shade on the road. Towers can only see it when a Frost, Fire or Beacon tower is close to it.",
      ],
    ],
  };
  for (const foe in FIRST_FOE) aside('foe.' + foe, 'foe', { foe }, FIRST_FOE[foe]);

  const FIRST_TOWER = {
    archer: [['wren', 'Good spot. We can see the road from here.']],
    cannon: [['bram', "She's slow to load, but one shell hits everyone who's standing close together."]],
    frost: [['isolde', "My bolts don't hurt much. They slow foes down, so your other towers get more shots."]],
    fire: [['cinder', 'Whatever I hit keeps burning after it walks away.']],
    lightning: [['tamsin', 'It hits one, then jumps to the next. The bigger the crowd, the better.']],
    thorn: [['moss', "It doesn't look like much yet. Wait until something tries to walk through it."]],
    beacon: [['lumen', "That's lit from my flame. It barely fights, but the towers beside it hit harder."]],
  };
  for (const tower in FIRST_TOWER) aside('tower.' + tower, 'tower', { tower }, FIRST_TOWER[tower]);

  const FIRST_REACTION = {
    melt: [
      ['cinder', 'Chill it first, then burn it. That did a lot more damage.'],
      ['isolde', 'I was too busy watching to write anything down. Do it again, please.'],
    ],
    superconduct: [['tamsin', 'I hit a chilled one with lightning, and now everything hurts it more. Worth knowing.']],
    overload: [['bram', 'Fire and lightning together explode? And nobody told me?']],
    shatter: [['isolde', 'That frost made it brittle, so the next hit did a lot more. Arrows and shells both work.']],
    wildfire: [
      ['moss', 'Careful, my poison burns.'],
      ['cinder', "I noticed. It's very good."],
    ],
    photosynth: [['moss', 'Light makes my roots stronger. They hurt that one now, and hold it for longer.']],
    prism: [['lumen', 'My light hit a chilled one and split, and it burned the ones next to it. We can use that.']],
  };
  for (const reaction in FIRST_REACTION)
    aside('reaction.' + reaction, 'reaction', { reaction }, FIRST_REACTION[reaction]);

  aside('fusion.first', 'fusion', {}, [
    ['isolde', "Two towers on one foundation. On paper it shouldn't hold."],
    ['cinder', "Well, it's holding. Let's use it."],
  ]);
  aside('mastery.first', 'mastery', {}, [['wren', 'That tower is as good as it gets. Build the defence around it.']]);
  aside('boon.first', 'boon', {}, [
    ['lumen', "When a season ends, I can give you a gift. It lasts until we're done here."],
  ]);
  aside('repair.first', 'repair', { island: 'hearthrock' }, [
    ['bram', 'Orrin always meant to fix that one. He never found the time.'],
  ]);
  aside('secondWind.first', 'secondWind', {}, [
    ['lumen', "I went out for a second there. That was the spare wick, so it won't work twice."],
  ]);

  const FIRST_AFFIX = {
    swift: [['wren', "That one's faster than the rest. Slow it down."]],
    stout: [['bram', "That one's been eating well. It'll take a few more shots."]],
    warded: [
      ['isolde', 'That one is warded. Fire, frost, lightning and thorns only do about half. Use arrows and shells.'],
    ],
    mending: [['isolde', "That one heals if you leave it alone. So don't leave it alone."]],
    volatile: [
      [
        'cinder',
        'That one bursts when it dies, and the towers next to it stop firing for a moment. Kill it further out.',
      ],
    ],
  };
  for (const affix in FIRST_AFFIX) aside('affix.' + affix, 'affix', { affix }, FIRST_AFFIX[affix]);

  const FIRST_CAST = {
    meteor: [['cinder', 'It takes a moment to land, so always aim a little ahead of them.']],
    nova: [['isolde', "That slows everyone in the circle. It won't last, so shoot."]],
    bloom: [['moss', "They're held. Now would be a good time to hit them."]],
    dawn: [['lumen', 'Cover your eyes. Every tower fires faster while I do this.']],
  };
  for (const ability in FIRST_CAST) aside('ability.' + ability, 'ability', { ability }, FIRST_CAST[ability]);

  // ---------- the shell asks for these ----------
  scene('chart.first', 'chart', {}, [
    ['wren', 'Five islands, five lanterns. The dark ones are where the King has been.'],
    ['lumen', "Each island gets its seasons back when its lantern is lit. We'll go in order, nearest first."],
  ]);
  scene('almanac.first', 'almanac', {}, [
    ['lumen', "This is the Keeper's Almanac. Every Keeper wrote down what worked, so the next one could use it."],
    ['lumen', 'You buy its pages with embers. If you change your mind, you can have them all back.'],
  ]);
  const UNLOCK = {
    'tower.lightning': [
      'wren',
      'A forecaster on Saltmarsh sent us plans for a lightning tower, and a letter asking us to come and help.',
    ],
    'tower.thorn': [
      'wren',
      'A gardener on Cinderpeak has sent us thorn cuttings, and a note that says to wear gloves.',
    ],
    'tower.beacon': ['lumen', 'You can build Beacons now, and I will light them. Put them close to your other towers.'],
    'ability.bloom': ['moss', 'Point at a stretch of road, and my roots will hold whatever is standing on it.'],
    'ability.dawn': ['lumen', 'I can shine as bright as morning for a few seconds. Tell me when you need it.'],
    'daily.daily': ['wren', 'There are more islands out there than the five. We can look at a new one every day.'],
  };
  for (const key in UNLOCK) {
    const [kind, id] = key.split('.');
    add('bark', false, 'unlock.' + key, 'unlock', { kind, id }, [UNLOCK[key]]);
  }
  barks('unlock', { kind: 'island' }, [
    ['wren', 'The boat is ready. We can leave tonight.'],
    ['lumen', "There's another lantern out there, and it's dark."],
  ]);
  barks('title', {}, [
    ['wren', "You're back. Good, they're on the road again."],
    ['lumen', "I'm still lit. Shall we?"],
    ['wren', 'There you are, Keeper. The archers asked where you were.'],
    ['bram', 'Cannons are clean, Keeper.'],
    ['isolde', "You're just in time. I was about to start without you."],
    ['moss', 'Evening, Keeper.'],
    ['tamsin', 'Forecast for today: goblins.'],
  ]);

  // ==================================================================================================================
  // Said again and again, so there are many, and none leans on a number or a plot point
  // ==================================================================================================================
  barks('arrive', { island: 'hearthrock' }, [
    ['wren', 'Home ground. We know every bend of this road.'],
    ['lumen', 'Hearthrock again. I prefer it here. The view is good.'],
    ['bram', "I've lived on this hill for forty years. My knees still complain about it."],
  ]);
  barks('arrive', { island: 'saltmarsh' }, [
    ['tamsin', 'Forecast for Saltmarsh: wet.'],
    ['wren', 'Not much dry ground here. Think before you build.'],
    ['isolde', 'I wore better boots this time.'],
  ]);
  barks('arrive', { island: 'cinderpeak' }, [
    ['cinder', 'Someone has put curtains up in my street.'],
    ['isolde', "I brought extra ice. It's already water."],
    ['moss', "Good soil, this. You could grow anything here, now that it's warm."],
  ]);
  barks('arrive', { island: 'thornwood' }, [
    ['moss', 'Stay on the path. Some of these plants bite.'],
    ['wren', 'Two roads again. Watch both of them.'],
    ['tamsin', "There's no wind in here at all. I can't work like this."],
  ]);
  barks('arrive', { island: 'throne' }, [
    ['king', 'You again. You know the way.', 'calm'],
    ['wren', 'He can stop several towers at once. Spread them out.'],
    ['lumen', 'Even I find it cold in here.'],
  ]);
  barks('arrive', { mode: 'daily' }, [
    ['lumen', "I don't know this island. It isn't on any of our charts."],
    ['wren', "We've never been here before, and tomorrow it's a different island again."],
    ['tamsin', "I have no forecast for this place. We'll find out together."],
    ['isolde', 'A new island. Try not to break it before I have measured it.'],
    ['bram', "There's a road and a keep. That's all I need to know."],
  ]);
  barks('arrive', { mode: 'endless' }, [
    ['lumen', "There's no last wave this time, Keeper. We hold out for as long as we can."],
    ['wren', "They'll keep coming until they get in. Build for a long stay."],
    ['moss', 'Could be a long one. I brought a chair.'],
  ]);

  barks('waveStart', {}, [
    ['wren', 'I can hear boots. A lot of them.'],
    ['wren', 'Movement at the gate. Wait until they reach the bend.'],
    ['wren', 'Archers, ready. Pick your targets.'],
    ['bram', "Loaded. Don't stand behind the cannon, it kicks."],
    ['bram', 'I can feel them through my boots. That means a lot of feet.'],
    ['isolde', "Frost first, Keeper. Everything is easier to hit when it's slow."],
    ['isolde', "I've been counting them. There are more than I'd like."],
    ['cinder', "The fire's hot. Say when."],
    ['cinder', "Here they come. I'll try to leave some for the rest of you."],
    ['moss', "The birds just flew off. Someone's coming."],
    ['moss', 'No hurry. They have to come to us.'],
    ['tamsin', 'Forecast: goblins, heavy at times.'],
    ['lumen', "They're on the road. I can see them from up here."],
    ['lumen', 'Another wave, Keeper. Have you built everything you wanted?'],
  ]);
  // The King speaks on his own island, and on Hollow he is heard everywhere else too.
  const FAR = [
    ['king', 'You take good care of that lantern. I took good care of mine.'],
    ['king', "You could put the lantern out yourself, and I'd call them back."],
    ['king', "I don't want your island. I only want that light out."],
  ];
  barks('waveStart', { island: 'throne' }, [
    ['king', "You could still turn around. I'd have someone clear the road for you."],
    ['king', "These soldiers used to clear snow. That's all I ever needed them for."],
    ['king', 'The gold in one of those towers would have fed a family here for a winter.'],
    ['king', 'You put that tower where the bakery was.'],
  ]);
  barks('waveStart', { difficulty: 'hollow', island: ['hearthrock', 'saltmarsh', 'cinderpeak', 'thornwood'] }, FAR);

  barks('early', {}, [
    ['wren', 'Early? Fine by me.'],
    ['bram', 'Now? Right. Now.'],
    ['isolde', "That's early. I'd only just finished writing the schedule."],
    ['lumen', 'They were still lining up. Good.'],
    ['cinder', 'Finally. I hate the waiting.'],
    ['moss', 'Bit early, but all right.'],
  ]);
  barks('cleared', {}, [
    ['wren', "That's the last of them. Get some water, and check your bowstrings."],
    ['bram', 'Clear. Let the barrels cool.'],
    ['lumen', 'Quiet again. It never lasts, so use it.'],
    ['isolde', 'The wall will take an hour to repair. Two, if Bram helps.'],
    ['cinder', "That's all of them? I still have coals left."],
    ['moss', "Now's a good time to build, while the road is empty."],
    ['tamsin', 'Forecast: quiet for a bit, then more goblins.'],
    ['wren', 'Messy, but it worked.'],
  ]);
  barks('flawless', {}, [
    ['wren', 'Nothing got past us.', 'glad'],
    ['wren', 'Perfect. Do that again.', 'glad'],
    ['isolde', "None got through. I had expected one. I'm happy to be wrong."],
    ['isolde', 'Not one got past. I counted twice.'],
    ['bram', "Got every one of them. I'll admit the archers helped."],
    ['cinder', 'We got all of them.'],
    ['moss', 'Nobody got through. Lovely.'],
    ['tamsin', "Not one got through. I'd have bet against that."],
    ['lumen', 'Nobody even touched the door.'],
    ['lumen', 'I worried the whole time, and there was no need to.'],
  ]);
  barks('leak', {}, [
    ['wren', 'One got past.'],
    ['lumen', 'One got inside. I felt that.'],
    ['bram', 'Missed one. That was my side.'],
    ['isolde', 'One got in. I wrote down where, so we can fix it.'],
    ['cinder', 'Sorry. I was watching the other one.'],
    ['moss', 'One got through. It walked right over my seedlings, too.'],
    ['tamsin', 'One got through. I did not see that coming, and seeing things coming is my job.'],
    ['wren', 'I saw it. Too late, but I saw it.'],
  ]);
  barks('lowLives', {}, [
    ['lumen', "I'm nearly out, Keeper. Be careful."],
    ['wren', "They're at the door. If you were saving gold, spend it now."],
    ['moss', "We've been in worse spots than this. Not many."],
    ['isolde', "We can't let many more through. Ideally none."],
    ['lumen', "I'm still lit. Don't let another one through."],
    ['cinder', "We're not losing this. Build something."],
    ['bram', "I'll hold the door myself if I have to."],
    ['tamsin', "It doesn't look good, but I've been wrong before."],
  ]);
  barks('secondWind', {}, [
    ['lumen', 'There goes the spare wick. Thank you for keeping one in the drawer, Orrin.'],
    ['lumen', "That was my last spare, Keeper. There isn't another."],
  ]);

  const WEATHER = {
    rain: [
      ['tamsin', 'Rain, as promised. Good weather for lightning.'],
      ['cinder', "The rain weakens my fires. Don't count on me until it stops."],
      ['isolde', 'Fire is weaker in the rain. Frost works the same as ever.'],
    ],
    fog: [
      ['wren', "I can't see the second bend. We'll have to let them come close."],
      ['lumen', "I'm burning as bright as I can. I still can't see through this fog."],
      ['isolde', 'Build closer to the road today. Nobody can see far.'],
    ],
    wind: [
      ['wren', 'Crosswind. Our arrows and shells will do less damage until it drops.'],
      ['tamsin', "Strong wind until evening. Fire, frost and lightning won't mind it."],
      ['moss', "The wind's behind them. They'll be quicker than usual."],
    ],
    storm: [
      ['tamsin', 'Storm overhead. Lightning will do more damage. Everything we have will fire a bit slower.'],
      ['bram', 'Was that thunder, or one of mine?'],
      ['lumen', 'That was close. I felt it through the glass.'],
    ],
    snow: [
      ['isolde', 'The cold lasts longer in the snow. That helps me a lot.'],
      ['lumen', "There's snow on my glass. Could someone wipe it?"],
      ['moss', "Everybody's slow in the snow. Including them."],
    ],
    heat: [
      ['cinder', 'This heat is good for fire. Use it.'],
      ['bram', 'The barrels are too hot to touch, and we have not fired yet.'],
      ['isolde', 'They walk faster in the heat. Slow them early.'],
    ],
  };
  for (const weather in WEATHER) barks('weather', { weather }, WEATHER[weather]);

  barks('season', { season: 0 }, [
    ['lumen', 'Winter again. More work for me.'],
    ['tamsin', "Snow from here on. I'm fairly confident."],
    ['moss', 'Nothing to plant until spring. I can help with the walls.'],
  ]);
  barks('season', { season: 1 }, [
    ['lumen', 'The ice is melting. Spring at last.'],
    ['moss', "Everything's growing. So are the slugs."],
    ['bram', "Mud season. I've put planks under the cannons."],
    ['wren', 'Spring. My archers have wet boots already.'],
  ]);
  barks('season', { season: 2 }, [
    ['cinder', 'Dry grass, long days. My favourite time of the year.'],
    ['lumen', 'The days are so long now that you hardly need me.'],
    ['wren', "Summer. It stays light so late that we'll see them coming from miles off."],
    ['tamsin', "Not a cloud. I've got nothing to sell."],
  ]);
  barks('season', { season: 3 }, [
    ['moss', 'Harvest time. Whatever we have now has to last.'],
    ['lumen', 'The leaves are coming down. Winter is next.'],
    ['isolde', 'The nights are getting colder. I like that. Nobody else does.'],
    ['tamsin', "Wind or fog from now on. I'll let you know which."],
  ]);

  barks('boon', {}, [
    ['lumen', 'I was hoping you would take that one.'],
    ['lumen', 'Good choice. You keep that until we leave the island.'],
    ['moss', 'Good pick. I had my eye on that one.'],
    ['isolde', "Interesting choice. I'm writing it down."],
    ['cinder', "I'd have taken the same one."],
    ['tamsin', "I'd have bet on one of the others. Prove me wrong."],
  ]);
  barks('fusion', {}, [
    ['isolde', 'Two towers on one foundation again. My sums still say it should fall over.'],
    ['bram', "Two towers' worth of trouble in one place. I like it."],
    ['cinder', "It held. I'll go and take a closer look."],
    ['lumen', "Two towers in one. Let's see what it can do."],
    ['moss', 'You can grow two apple trees into one like that. It works nearly every time.'],
  ]);
  barks('mastery', {}, [
    ['wren', "That one's fully upgraded. I wouldn't want to walk past it."],
    ['bram', 'I carried most of those stones, for the record.'],
    ['moss', 'Fully grown, that one.'],
    ['lumen', 'I can see that one from the top of the keep.'],
  ]);
  barks('champion', {}, [
    ['wren', 'See the big one? The others are keeping out of its way.'],
    ['isolde', 'This one has a lot more health than the rest. It will take a while.'],
    ['bram', 'Big one coming. Save a shell for it.'],
    ['moss', 'Look at the size of that. What do they feed it?'],
  ]);
  barks('affix', {}, [
    ['wren', "One of these isn't like the others. Watch it."],
    ['isolde', "There's another odd one. Check what it does before it gets close."],
  ]);
  barks('ability', { ability: 'meteor' }, [
    ['cinder', 'Right on top of them.'],
    ['bram', "That's one way to do my job."],
    ['lumen', 'That left a big hole in the road. It worked, though.'],
  ]);
  barks('ability', { ability: 'nova' }, [
    ['isolde', "Good. That's slowed the whole lot."],
    ['wren', "They've slowed down. Everyone, shoot."],
  ]);
  barks('ability', { ability: 'bloom' }, [
    ['moss', 'Let them pull. The roots only get tighter.'],
    ['moss', "Nobody's going anywhere for a while."],
  ]);
  barks('ability', { ability: 'dawn' }, [
    ['wren', 'I can see every one of them now. Thank you.'],
    ['lumen', "That's all the light I had saved. Give me some time."],
  ]);
  barks('repair', {}, [
    ['moss', 'There was a bird nesting in there. I moved the nest to the roof.'],
    ['bram', 'Good as new. That will last another hundred years.'],
    ['wren', 'Good. We can use that.'],
  ]);

  // ---------- bosses met again ----------
  barks('bossArrive', { boss: 'warden' }, [
    ['wren', 'The Warden again. Same shield, more dents.'],
    ['lumen', 'He sent a note first. He always does.'],
  ]);
  barks('bossArrive', { boss: 'tidemother' }, [
    ['tamsin', "The Tidemother again. She heals in the rain, but not while she's burning."],
    ['wren', "The water's rising. That'll be the Tidemother."],
  ]);
  barks('bossArrive', { boss: 'kiln' }, [
    ['cinder', "The Kiln Giant again. Make it quick, please. He's been through enough."],
    ['isolde', "The Kiln Giant. Frost cracks his armour, so use everything we've got."],
  ]);
  barks('bossArrive', { boss: 'briar' }, [
    ['moss', "Here's the Briar Queen. Her roots will hold some of our towers. Keep her burning."],
    ['wren', 'Is that hedge walking?'],
  ]);
  barks('bossArrive', { boss: 'king' }, [
    ['king', "You again. Let's get on with it."],
    ['wren', 'He never hurries. I hate that.'],
  ]);
  barks('bossArrive', { boss: 'boss' }, [
    ['wren', "That's a big one. Everyone on it."],
    ['lumen', 'Even the goblins are getting out of its way.'],
  ]);
  aside('lesser.warden', 'bossArrive', { lesser: 'warden' }, [
    [
      'wren',
      "That's one of the Warden's captains. The Warden leads the King's army. He'll come himself before the year is out.",
    ],
  ]);
  aside('lesser.tidemother', 'bossArrive', { lesser: 'tidemother' }, [
    ['tamsin', "That's the Tidemother's daughter. Her mother lives in the bay, and she's a lot bigger."],
  ]);
  aside('lesser.kiln', 'bossArrive', { lesser: 'kiln' }, [
    ['cinder', "That's a young giant. The old one lives in the mountain, and he's a lot bigger."],
  ]);
  aside('lesser.briar', 'bossArrive', { lesser: 'briar' }, [
    ['moss', "That's only a shoot of the Briar Queen. She guards the rose garden, and she'll have noticed us now."],
  ]);
  aside('lesser.king', 'bossArrive', { lesser: 'king' }, [
    ['lumen', "That isn't the King. It's a copy of him, and a weaker one."],
  ]);
  aside('warden.phase', 'bossPhase', { boss: 'warden' }, [
    ['wren', "He's calling for runners. Get ready for the fast ones."],
  ]);
  aside('tidemother.phase', 'bossPhase', { boss: 'tidemother' }, [
    ['tamsin', "She's making it rain so she can heal. Set her on fire."],
  ]);
  aside('kiln.phase', 'bossPhase', { boss: 'kiln' }, [['isolde', "He's about to repair his armour. Chill him now."]]);
  aside('briar.phase', 'bossPhase', { boss: 'briar' }, [
    ['moss', "She's growing thorns like armour. Fire stops that."],
  ]);
  barks('bossPhase', {}, [
    ['wren', 'Careful, that was new. Keep shooting.'],
    ['isolde', "That's a new trick. I'm writing it down."],
    ['lumen', "It's working. Keep going, all of you."],
    ['bram', "Still standing? Right. I'll load another one."],
  ]);
  barks('bossDefeat', {}, [
    ['wren', "That's the big one down. Stay behind the wall until I say so."],
    ['bram', 'I felt the ground shake from here.'],
    ['lumen', "It's over. Is everyone all right?"],
    ['isolde', 'Finished. My hands are shaking. How interesting.'],
    ['moss', "That's done. I need to sit down for a minute."],
    ['cinder', 'We won that? With what we had?'],
  ]);

  // Every sixth wave: the start of a winter (13, 25, ...) or of a summer (19, 31, ...).
  barks('endless', {}, [
    ['wren', "They're still coming. We're still here."],
    ['king', 'Tiring, is it? Year after year?'],
    ['isolde', "I've filled a whole notebook. I need another notebook."],
  ]);
  barks('endless', { season: 0 }, [
    ['lumen', "Another winter. I've lost count of how many that is."],
    ['tamsin', 'Winter again already? That went fast.'],
    ['king', 'Another winter. I did forty of these.'],
  ]);
  barks('endless', { season: 2 }, [
    ['moss', "Another summer. The beans are doing well, if anyone's interested."],
    ['cinder', 'Halfway through another year. I could do this for a while.'],
  ]);

  const again = (when, list) =>
    list.forEach((l, i) =>
      add('scene', false, when + '.again#' + (i + 1), when, {}, [].concat(Array.isArray(l[0]) ? l : [l])),
    );
  again('victory', [
    ['lumen', "We're still here. All of us."],
    ['wren', 'We won. Get some sleep, all of you.'],
    [
      ['bram', 'That went well.'],
      ['wren', 'You nearly hit the keep with that last one.'],
      ['bram', 'Nearly.'],
    ],
    ['moss', "That's a good day's work."],
    ['isolde', 'I wrote "we won" in the book and underlined it.'],
    ['cinder', "I'd do that again. Tomorrow, though."],
    ['tamsin', 'I forecast a win this morning. I just want that written down.'],
  ]);
  again('defeat', [
    ['lumen', "I'm still lit. Give me a minute, and we'll try again."],
    ['wren', "We know where they broke through now. Let's fix that."],
    ['moss', 'I lost my whole garden to frost once, and I started again. We can do that here, too.'],
    ['isolde', "I've marked where they got through. We can fix that."],
    ['bram', 'I still had shells left. Next time I load faster.'],
    ['cinder', "I'll get more wood. We're going again."],
    ['tamsin', "I forecast a win. I'll have another look at my numbers."],
    [
      ['lumen', "Nobody's badly hurt, Keeper."],
      ['wren', 'Good. Then we can go again.'],
    ],
  ]);

  // ==================================================================================================================
  // The picker
  // ==================================================================================================================
  const byWhen = {},
    byId = {};
  for (const e of ENTRIES) {
    (byWhen[e.when] || (byWhen[e.when] = [])).push(e);
    byId[e.id] = e;
  }
  const loose = { story: {}, storyTick: 0 }; // stands in when there is no Profile
  const memory = () => (globalThis.Profile ? Profile.get() : loose);
  const timesOf = (m, e) => (m.story[e.id] ? m.story[e.id][0] : 0);
  const lastOf = (m, e) => (m.story[e.id] ? m.story[e.id][1] : 0);

  function fits(e, ctx) {
    for (const k in e.is) {
      const want = e.is[k],
        got = ctx[k];
      if (Array.isArray(want) ? !want.includes(got) : want !== got) return false;
    }
    return true;
  }
  function context(ctx) {
    const R = globalThis.Run || {};
    return { island: R.island, mode: R.mode, difficulty: R.difficulty, ...ctx };
  }
  // Nobody chats before the player has met them: the crew after the first wave, Tamsin on Saltmarsh, Moss on Cinderpeak.
  const LATER = ['bram', 'isolde', 'cinder', 'tamsin', 'moss'];
  function strangers() {
    const m = memory(),
      out = new Set(LATER);
    for (const e of ENTRIES)
      if (e.kind === 'scene' && e.once && timesOf(m, e)) for (const [who] of e.lines) out.delete(who);
    return out;
  }
  const speakable = (e, out) => (e.kind === 'scene' && e.once) || !e.lines.some(([who]) => out.has(who));

  function choose(trigger, given) {
    const list = byWhen[trigger];
    if (!list) return null;
    const ctx = context(given),
      m = memory();
    let best = null,
      exact = -1;
    const pool = [],
      out = strangers();
    for (const e of list) {
      if (!fits(e, ctx) || !speakable(e, out)) continue;
      if (!e.once) {
        pool.push(e);
        continue;
      }
      const n = Object.keys(e.is).length;
      if (!timesOf(m, e) && n > exact) {
        best = e;
        exact = n;
      }
    }
    if (best || !pool.length) return best;
    // Of the lines not heard for longest, take one that cannot be guessed. Half the pool rests at any time.
    pool.sort((a, b) => lastOf(m, a) - lastOf(m, b) || list.indexOf(a) - list.indexOf(b));
    const open = Math.max(1, Math.ceil(pool.length / 2));
    return pool[(Math.imul((m.storyTick || 0) + 7, 2654435761) >>> 8) % open];
  }
  const shape = (e) => ({
    id: e.id,
    kind: e.kind,
    trigger: e.when,
    lines: e.lines.map(([who, text, mood]) => ({ who, name: CAST[who].name, text, ...(mood ? { mood } : {}) })),
  });

  globalThis.Story = {
    CAST,
    ENTRIES,
    TRIGGERS: Object.keys(byWhen),
    MAX_LINE: 140,
    next(trigger, ctx) {
      const e = choose(trigger, ctx);
      if (!e) return null;
      const m = memory();
      m.storyTick = (m.storyTick || 0) + 1;
      m.story[e.id] = [timesOf(m, e) + 1, m.storyTick];
      globalThis.Saga?.touched(e.kind === 'scene'); // a scene is written down at once: the tab may be closed after it
      return shape(e);
    },
    peek(trigger, ctx) {
      const e = choose(trigger, ctx);
      return e ? shape(e) : null;
    },
    fresh(trigger, ctx) {
      const c = context(ctx),
        m = memory(),
        out = strangers();
      return (byWhen[trigger] || []).some((e) => e.once && !timesOf(m, e) && fits(e, c) && speakable(e, out));
    },
    get(id) {
      return byId[id] ? shape(byId[id]) : null;
    },
    told() {
      const m = memory();
      return ENTRIES.filter((e) => e.once && e.kind === 'scene' && timesOf(m, e)).map((e) => e.id);
    },
  };
})();
