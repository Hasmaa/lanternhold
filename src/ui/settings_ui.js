// Settings, the pause menu, the keys page and the sound test. Owner: shell.
//   SettingsUI.open(tab?)   SettingsUI.pause()   SettingsUI.help()      from the title, the chart or a run
// A run opens them with S or the gear button, Esc and H. Any module's TDSettings.register(...) shows up here by its group:
// 'audio' under Sound, 'screen' under Graphics, 'controls' under Controls, 'game' or 'general' under Game, 'dev' under Developer.
'use strict';

globalThis.SettingsUI = (() => {
  const { h, icon, btn } = Shell,
    get = (k) => TDSettings.get(k),
    set = (k, v) => TDSettings.set(k, v);
  const TABS = [
    ['sound', 'Sound', 'sound'],
    ['screen', 'Graphics', 'screen'],
    ['controls', 'Controls', 'keys'],
    ['game', 'Game', 'lantern'],
    ['dev', 'Developer', 'gear'],
  ];
  const HOME = {
    audio: 'sound',
    screen: 'screen',
    video: 'screen',
    controls: 'controls',
    game: 'game',
    gameplay: 'game',
    general: 'game',
    dev: 'dev',
  };
  const VOL = ['masterVolume', 'musicVolume', 'sfxVolume', 'uiVolume', 'ambienceVolume'],
    DONE = new Set([
      ...VOL,
      'coachTips',
      'storyScenes',
      'pauseOnBlur',
      'unlockAll',
      'reduceMotion',
      'quality',
      'devOptions',
    ]);
  const LAYERS = [
    ['rain', 'Rain'],
    ['drops', 'Drops'],
    ['thunder', 'Thunder'],
    ['wind', 'Wind'],
    ['hush', 'Fog'],
    ['crickets', 'Crickets'],
    ['birds', 'Birds'],
    ['leaves', 'Leaves'],
    ['bells', 'Bells'],
  ];
  const GROUPS = [
    ['archer', 'Archer'],
    ['cannon', 'Cannon'],
    ['frost', 'Frost'],
    ['fire', 'Fire'],
    ['zap', 'Lightning'],
    ['combat', 'Combat'],
    ['horns', 'Wave calls'],
    ['ui', 'Interface'],
  ];
  const KEYS = [
    [
      'Build',
      [
        ['1-7', 'Pick a tower'],
        ['Click', 'Build, or open a tower'],
        ['Shift Click', 'Build, and keep placing the same tower'],
        ['Enter', 'Build without the mouse: arrows move, Enter acts'],
        ['Ctrl Z', 'Undo the last tower'],
        ['G', 'New map, before you build'],
      ],
    ],
    [
      'An open tower',
      [
        ['Z X C', 'Upgrade: left, middle or right path'],
        ['Tab', 'Next tower'],
        ['Del', 'Twice: sell it'],
        ['Right-click', 'Twice on any tower: sell it'],
      ],
    ],
    [
      'Fight',
      [
        ['Space', 'Call the next wave'],
        ['W', 'Add the extra foes, or leave them out'],
        ['Q', 'Meteor'],
        ['E', 'Frost Nova'],
        ['R', 'Verdant Snare'],
        ['T', 'Dawnlight'],
        ['Y', 'Wren: then click where to go'],
        ['Right-click', 'On open ground: Wren goes there'],
        ['U', 'Arrow Fan: Wren shoots at every foe in reach'],
        ['J', 'Barricade: then click a road tile'],
        ['O', 'Twice: roll the boulder'],
        ['A', 'Start waves automatically'],
        ['V', 'Game speed'],
        ['P', 'Pause'],
      ],
    ],
    [
      'Look',
      [
        ['Wheel', 'Zoom in and out'],
        ['+ -', 'The same, with keys'],
        ['Drag', 'Move the view'],
        ['Arrows', 'Move the view'],
        ['F', 'Back to the start'],
        ['B', 'Glow on or off'],
        ['D', 'Depth of field on or off'],
        ['K', 'FPS counter on or off'],
      ],
    ],
    [
      'Go to',
      [
        ['Esc', 'Cancel, or open the menu'],
        ['S', 'Settings'],
        ['H', 'This page'],
        ['N', 'Sound on or off'],
        ['M', 'Twice: back to the title'],
      ],
    ],
  ];

  // The same for a finger.
  const touch = () => [
    [
      'Build',
      [
        ['Tap', 'A tower card, then a tile beside the road'],
        ...(UPRIGHT ? [['Tap again', 'Build it there. Tap another tile to move it']] : []),
        ['Tap', 'A tower to upgrade or sell it, a ruin to repair it'],
        ['Hold', 'A tower card, to read about the tower'],
      ],
    ],
    [
      'Look',
      [
        ['Drag', 'Move the view'],
        ['Two fingers', 'Zoom in and out'],
      ],
    ],
    ['Fight', [['Tap', 'An ability, then the place where it should land']]],
  ];

  // A touch screen with a keyboard: under each heading first the finger, then the keys. There is no mouse.
  const both = () => {
    const by = new Map(touch().map(([t, rows]) => [t, [...rows]]));
    for (const [t, rows] of KEYS)
      by.set(t, [...(by.get(t) || []), ...rows.filter(([k]) => !/Click|click|Wheel|Drag/.test(k))]);
    return [...by];
  };

  // ---------- controls ----------
  function slider(label, value, fn, tip) {
    const out = h('output', null, Math.round(value * 100) + '%'),
      inp = h('input', {
        type: 'range',
        min: 0,
        max: 100,
        step: 5,
        value: Math.round(value * 100),
        'aria-label': label,
        style: { '--v': value },
      });
    inp.addEventListener('input', () => {
      const v = inp.value / 100;
      out.textContent = inp.value + '%';
      inp.style.setProperty('--v', v);
      fn(v);
    });
    inp.addEventListener('change', () => Shell.cue('click'));
    return h('label.set.slide', { title: tip }, h('span.nm', null, label), inp, out);
  }
  function toggle(label, value, fn, tip, small) {
    const b = h(
      'button.set.sw',
      { type: 'button', role: 'switch', 'aria-checked': String(!!value), cls: small && 'chip' },
      h('span.nm', null, label, tip && !small && h('small', null, tip)),
      h('i.lamp'),
    );
    b.addEventListener('click', () => {
      const v = b.getAttribute('aria-checked') !== 'true',
        kept = fn(v);
      b.setAttribute('aria-checked', String(kept === undefined ? v : !!kept));
    });
    return b;
  }
  const keyed = (d) =>
    d.kind === 'slider'
      ? slider(
          d.label,
          (d.value - (d.min || 0)) / ((d.max === undefined ? 1 : d.max) - (d.min || 0)),
          (v) => set(d.key, (d.min || 0) + v * ((d.max === undefined ? 1 : d.max) - (d.min || 0))),
          d.tip,
        )
      : d.kind === 'toggle'
        ? toggle(d.label, d.value, (v) => set(d.key, v), d.tip)
        : h(
            'div.set',
            null,
            h('span.nm', null, d.label, d.tip && h('small', null, d.tip)),
            h(
              'span.pick',
              null,
              (d.options || []).map((o) => {
                const b = h('button', { type: 'button', 'aria-pressed': String(o.value === d.value) }, o.label);
                b.addEventListener('click', () => {
                  set(d.key, o.value);
                  b.parentNode
                    .querySelectorAll('button')
                    .forEach((q) => q.setAttribute('aria-pressed', String(q === b)));
                });
                return b;
              }),
            ),
          );
  const rest = (tab) =>
    TDSettings.list()
      .filter((d) => !DONE.has(d.key) && HOME[d.group] === tab && !(d.key === 'hoverSfx' && byFinger()))
      .map(keyed);
  const head = (t) => h('h3', null, t),
    keysPage = () =>
      h(
        'div.keys',
        null,
        (noKeys() ? touch() : byFinger() ? both() : KEYS).map(([t, rows]) =>
          h(
            'section',
            null,
            head(t),
            rows.map(([k, l]) =>
              h(
                'p',
                null,
                h(
                  'span',
                  null,
                  k.split(' ').map((q) => h('kbd', null, q)),
                ),
                l,
              ),
            ),
          ),
        ),
      );

  // The Developer page is there when it is switched on, or when something on it is set already.
  const muted = () => [
    ...Object.entries((typeof Ambience !== 'undefined' && Ambience.layers) || {}).filter(([, v]) => !v),
    ...Object.entries(Sfx.off || {}).filter(([, v]) => v),
  ];
  const dev = () => !!(get('devOptions') || get('unlockAll') || muted().length);
  // Without the page nothing on it may stay changed, or nobody could find it again.
  function devOff() {
    set('devOptions', false);
    set('unlockAll', false);
    set('perfBox', false);
    TDSettings.reset('towerSize');
    TDSettings.reset('foeSize');
    set('hoverSfx', false);
    if (typeof Ambience !== 'undefined' && Ambience.layers) {
      for (const k in Ambience.layers) Ambience.layers[k] = true;
      Ambience.apply(false);
    }
    for (const k in Sfx.off || {}) Sfx.off[k] = false;
    W3.setQuality(get('quality'));
    saveSettings();
  }
  const LEVELS = {
    best: 'The sharpest picture with every effect.',
    balanced: 'Every effect except sea reflections. A little less sharp, and runs faster.',
    fast: 'For slower devices. Less sharp, without grass, reflections, light beams and glow.',
  };
  const EFFECTS = [
    ['ao', 'Shading in corners'],
    ['con', 'Contact shadows'],
    ['soft', 'Soft shadow edges'],
    ['air', 'Light beams and mist'],
    ['mirror', 'Sea reflections'],
    ['grass', 'Grass'],
  ];
  const chips = (list, on, fn) =>
    h(
      'div.chips',
      null,
      list.map(([k, l]) => toggle(l, on(k), (v) => fn(k, v), '', true)),
    );

  const PAGE = {
    sound: () => [
      toggle(
        'Sound',
        !Sfx.muted,
        (v) => {
          Sfx.muted = !v;
          saveSettings();
        },
        noKeys() ? 'Turns all sound on or off' : 'Turns all sound on or off. N does the same during a run',
      ),
      VOL.filter((k) => TDSettings.has(k)).map((k) => {
        const d = TDSettings.list().find((q) => q.key === k);
        return slider(d.label, get(k) / (d.max || 1), (v) => set(k, v * (d.max || 1)), d.tip);
      }),
      rest('sound'),
    ],
    screen: (s) => {
      const q = TDSettings.list().find((d) => d.key === 'quality');
      return [
        h(
          'div.set.quality',
          null,
          h('span.nm', null, q.label, h('small', null, LEVELS[q.value] || LEVELS.best)),
          h(
            'span.pick',
            null,
            q.options.map((o) =>
              h(
                'button',
                {
                  type: 'button',
                  'aria-pressed': String(o.value === q.value),
                  onclick: () => {
                    dofOn = bloomOn = W3.QUALITY[o.value].lens;
                    saveSettings();
                    set('quality', o.value);
                    s.redraw();
                    Shell.focus(document.querySelector('.quality [aria-pressed=true]'));
                  },
                },
                o.label,
              ),
            ),
          ),
        ),
        toggle(
          'Depth of field',
          dofOn,
          (v) => {
            dofOn = v;
            saveSettings();
          },
          'Blurs what is near and far, like a photo of a model',
        ),
        toggle(
          'Glow',
          bloomOn,
          (v) => {
            bloomOn = v;
            saveSettings();
          },
          'Light spreads around fire, windows and spells',
        ),
        document.fullscreenEnabled &&
          toggle(
            'Full screen',
            !!document.fullscreenElement,
            (v) => {
              const p = v ? document.documentElement.requestFullscreen() : document.exitFullscreen();
              if (p && p.catch) p.catch(() => Shell.note('The browser did not allow full screen'));
            },
            'Play on the whole screen',
          ),
        rest('screen'),
      ];
    },
    controls: () => [rest('controls'), keysPage()],
    game: (s) => [
      toggle(
        'Start waves automatically',
        autoWave,
        (v) => {
          autoWave = v;
          saveSettings();
          Shell.game && Shell.game.refreshHud();
        },
        'The next wave starts 3 seconds after the last',
      ),
      toggle(
        'Pause in the background',
        get('pauseOnBlur') !== false,
        (v) => set('pauseOnBlur', v),
        'The game pauses when you switch to another window',
      ),
      toggle(
        'Tips from Lumen',
        get('coachTips') !== false,
        (v) => set('coachTips', v),
        'Turning them on starts the tips from the beginning',
      ),
      toggle(
        'Story scenes',
        get('storyScenes') !== false,
        (v) => set('storyScenes', v),
        'Conversations before and after an island. The codex keeps those you have seen',
      ),
      rest('game'),
      h(
        'div.reset',
        null,
        h(
          'span.nm',
          null,
          'Start from the beginning',
          h('small', null, 'Deletes stars, embers, the codex and the story on this device'),
        ),
        btn(
          'Reset progress',
          async () => {
            if (
              !(await Shell.ask(
                'Delete everything?',
                'Every star, ember, codex page and story scene on this device will be gone. This cannot be undone.',
                'Delete everything',
                'Cancel',
                true,
              ))
            )
              return;
            SagaLink.reset();
            globalThis.TDCoach?.reset();
            Shell.note('Progress reset');
            s.close();
            if (Shell.game) Shell.game.scene.start('IsoMenu');
            else globalThis.TitleUI?.refresh();
          },
          { cls: 'danger' },
        ),
      ),
      !SagaLink.keeps() &&
        h('p.dim', null, 'This browser does not let the game save. Progress lasts until you close the page.'),
      toggle(
        'Developer options',
        dev(),
        (v) => {
          if (v) set('devOptions', true);
          else devOff();
          s.redraw();
        },
        'Adds a page for testing the game. Turning it off sets everything on that page back',
      ),
      h(
        'div.set',
        null,
        h('span.nm', null, 'Lanternhold', h('small', null, 'Version ' + GAME.version)),
        btn('Credits', () => credits()),
      ),
    ],
    dev: () => [
      toggle(
        'Everything unlocked',
        !!get('unlockAll'),
        (v) => set('unlockAll', v),
        'Opens every island, tower and ability. Stars and embers still count',
      ),
      rest('dev'),
      head('Graphics effects, until the page is closed'),
      chips(
        EFFECTS,
        (k) => W3.gfx[k],
        (k, v) => {
          W3.gfx[k] = v;
        },
      ),
      typeof Ambience !== 'undefined' &&
        Ambience.layers && [
          head('Weather and wildlife sounds'),
          chips(
            LAYERS.filter(([k]) => k in Ambience.layers),
            (k) => Ambience.layers[k],
            (k, v) => {
              Ambience.layers[k] = v;
              Ambience.apply(false);
              saveSettings();
            },
          ),
        ],
      Sfx.off && [
        head('Sound effects by group'),
        chips(
          GROUPS,
          (k) => !Sfx.off[k],
          (k, v) => {
            Sfx.off[k] = !v;
            saveSettings();
          },
        ),
      ],
      h(
        'div.row',
        null,
        btn('Listen to each sound', () => test(), { icon: 'note' }),
      ),
    ],
  };

  function open(tab = 'sound') {
    let at = tab;
    return Shell.open('settings', {
      title: 'Settings',
      focus: '.tabs [aria-selected=true]',
      key: (e, s) => {
        if (e.key.toLowerCase() === 's' && !e.repeat) {
          s.close();
          return true;
        }
        return false;
      },
      build: (el, s) => {
        const pick = (id) => {
          at = id;
          s.redraw();
          Shell.focus(el.querySelector('.tabs [aria-selected=true]'));
        };
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.wide',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Settings'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            h(
              'div.split',
              null,
              h(
                'nav.tabs',
                { role: 'tablist' },
                TABS.filter(([id]) => id !== 'dev' || dev()).map(([id, name, ic]) =>
                  h(
                    'button',
                    { type: 'button', role: 'tab', 'aria-selected': String(id === at), onclick: () => pick(id) },
                    icon(ic),
                    name,
                  ),
                ),
              ),
              h('div.page.scroll', { role: 'tabpanel' }, PAGE[at](s)),
            ),
          ),
        );
      },
    });
  }
  function help() {
    return Shell.open('help', {
      title: 'How to play',
      key: (e, s) => {
        if (e.key.toLowerCase() === 'h' && !e.repeat) {
          s.close();
          return true;
        }
        return false;
      },
      build: (el, s) =>
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.wide',
            null,
            h(
              'header',
              null,
              h('h2', null, 'How to play'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            h(
              'div.scroll.body',
              null,
              h(
                'p.lead',
                null,
                handWords(
                  'Foes walk from the gate to your keep. Build towers beside the road, anywhere on the island where the ground is free. Start the wave, and spend the gold foes drop. Two different towers side by side can be fused into one stronger tower. Every island has three ruins. Click one to see what it does and what the repair costs.',
                ),
              ),
              keysPage(),
            ),
          ),
        ),
    });
  }
  const CREDITS = [
    ['Models, drawing and sound effects', 'Made in code for this game'],
    ['Recorded music', 'Made with Suno'],
    ['three.js', 'The 3D world. MIT licence'],
    ['Phaser', 'Input and interface. MIT licence'],
    ['Fredoka', 'The font. SIL Open Font License 1.1'],
  ];
  function credits() {
    return Shell.open('credits', {
      title: 'Credits',
      build: (el, s) =>
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.small',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Credits'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            CREDITS.map(([a, b]) => h('div.set', null, h('span.nm', null, a, h('small', null, b)))),
          ),
        ),
    });
  }
  // Every sound by name, so a harsh one can be found.
  function test() {
    const LIST = [
      ['shot', 'Archer'],
      ['shell', 'Cannon'],
      ['frost', 'Frost'],
      ['fire', 'Fire'],
      ['zap', 'Lightning'],
      ['hit', 'Hit'],
      ['kill', 'Kill'],
      ['leak', 'Leak'],
      ['build', 'Build'],
      ['sell', 'Sell'],
      ['upgrade', 'Upgrade'],
      ['wave', 'Wave call'],
      ['click', 'Click'],
      ['win', 'Win'],
      ['lose', 'Lose'],
    ];
    return Shell.open('soundtest', {
      title: 'Sound test',
      build: (el, s) =>
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.small',
            null,
            h(
              'header',
              null,
              h('h2', null, 'Every sound'),
              h(
                'button.close',
                { type: 'button', 'aria-label': 'Close', onclick: () => s.close(), cue: 'none' },
                icon('x'),
              ),
            ),
            h(
              'div.grid5',
              null,
              LIST.map(([k, l]) =>
                btn(
                  l,
                  () => {
                    Sfx.unlock?.();
                    Sfx.preview?.(k);
                  },
                  { cue: 'none' },
                ),
              ),
            ),
          ),
        ),
    });
  }
  // The pause menu of a run.
  function pause() {
    const g = Shell.game;
    if (!g || g.over) return null;
    const r = SagaLink.run(),
      isle = SagaLink.island(r.island),
      sails = r.mode === 'voyage',
      last = isFinite(r.waves) ? ` of ${r.waves}` : '',
      mode =
        { endless: 'Endless', daily: 'Daily island', voyage: 'Voyage' }[r.mode] ||
        SagaLink.difficulties(r.island).find((d) => d.id === r.difficulty).name;
    const leave = async (to, text) => {
      if (
        (g.wave > 0 || g.towers.length) &&
        !(await Shell.ask(
          text,
          sails
            ? 'This fight begins again when you come back. Lives you have lost stay lost.'
            : SagaLink.real() && (!g.waveActive || SagaLink.saved())
              ? g.waveActive
                ? `You can go back to just before wave ${g.wave}: choose Continue on the title.`
                : 'Your run is kept. Choose Continue on the title to go on.'
              : 'This run will be lost.',
          'Leave',
          'Stay',
        ))
      )
        return;
      Shell.closeAll();
      if (to === 'title') g.scene.start('IsoMenu');
      else (sails ? VoyageUI : globalThis.ChartUI)?.from(g);
    };
    return Shell.open('pause', {
      title: 'Paused',
      key: (e, s) => {
        if (e.key.toLowerCase() === 'p' && !e.repeat) {
          s.close();
          return true;
        }
        return false;
      },
      build: (el, s) =>
        el.append(
          h('div.veil', { onclick: () => s.close() }),
          h(
            'div.card.wood.narrow',
            null,
            h('h2', null, 'Paused'),
            h(
              'p.where',
              null,
              isle.name,
              h('small', null, `${mode}  ·  ${g.wave ? 'Wave ' + g.wave + last : 'Before the first wave'}`),
              r.vs && h('small', null, `Score to beat: ${Score.say(r.vs.score)}`),
            ),
            r.mode === 'campaign' && !r.vs && GoalsUI.list(r.island, g),
            h(
              'div.col',
              null,
              btn('Back to the island', () => s.close(), { icon: 'play', cls: 'gold', go: true, cue: 'none' }),
              btn('Settings', () => open(), { icon: 'gear', cue: 'none' }),
              btn('How to play', () => help(), { icon: 'help', cue: 'none' }),
              h(
                'div.row',
                null,
                btn('Codex', () => globalThis.CodexUI?.open(), { icon: 'book', cue: 'none' }),
                W3.on && btn('Photo mode', () => PhotoUI.open(), { icon: 'photo', cue: 'none' }),
              ),
              btn(
                'Start over',
                async () => {
                  if (
                    (g.wave || g.towers.length) &&
                    !(await Shell.ask(
                      'Start over?',
                      `The island begins again at the first wave.${sails ? ' Lives you have lost stay lost.' : ''}`,
                      'Start over',
                      'Go on',
                    ))
                  )
                    return;
                  Shell.closeAll();
                  SagaLink.again();
                  g.scene.restart();
                },
                { icon: 'again' },
              ),
              h(
                'div.row',
                null,
                btn(
                  sails ? 'Voyage' : 'Sea chart',
                  () => leave('chart', sails ? 'Leave this fight?' : 'Go to the sea chart?'),
                  { icon: 'map' },
                ),
                btn('Title', () => leave('title', 'Go back to the title?'), { icon: 'house' }),
              ),
            ),
          ),
        ),
    });
  }
  return { open, help, test, pause, credits, KEYS };
})();

// Members the HUD, the lens and the tests know by name.
Object.assign(IsoGame.prototype, {
  buildHelp() {
    this.input.keyboard.on('keydown-H', () => this.toggleHelp());
  },
  toggleHelp() {
    if (Shell.resizing) return;
    if (Shell.is('help')) Shell.close('help');
    else SettingsUI.help();
  },
  buildSettings() {
    const kb = this.input.keyboard,
      busy = () =>
        !!(
          this.selTower ||
          this.building ||
          this.keyTile ||
          this.boonOpen ||
          this.choosing ||
          this.moving ||
          this.fusing ||
          (this.aimingAt && this.aimingAt()) ||
          this.meteorArmed ||
          this.novaArmed ||
          this.bloomArmed ||
          this.dawnArmed
        );
    this.shellEsc = () => {
      this.escBusy = busy();
    }; // Esc first lets go of what is in hand, as it was in the last frame
    kb.on('keydown-S', () => this.toggleSettings(true));
    kb.on('keydown-ESC', () => {
      if (!this.escBusy && !busy() && !this.over && !Shell.top() && !/autoplay/.test(location.search))
        SettingsUI.pause();
    });
    if (this.makeButton)
      this.settingsBtn = this.makeButton(
        hudSlots().settings.x,
        hudSlots().y || 8,
        '',
        () => this.toggleSettings(true),
        660,
        { w: hudSlots().settings.w, h: hudSlots().h, room: hudSlots().room, icon: 'gear', hint: 'Settings  [S]' },
      );
  },
  toggleSettings(on) {
    if (Shell.resizing) return;
    if (on === false || (on === undefined && Shell.is('settings'))) Shell.close('settings');
    else if (!Shell.is('settings')) SettingsUI.open();
  },
  settingsRefresh() {
    const s = Shell.stack.find((q) => q.name === 'settings');
    if (s) s.redraw();
  },
});
