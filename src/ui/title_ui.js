// The menu under the title's 3D letters. The scene itself is IsoMenu (menu.js).
//   TitleUI.show()   TitleUI.refresh()
//   TitleUI.go({ mode, island, difficulty })   or go('resume')   starts a run from the title
//   TitleUI.chart({ mode })                    opens the sea chart through the mist
// Owner: shell.
'use strict';

globalThis.TitleUI = (() => {
  const { h, icon, btn } = Shell,
    U = { scene: null };
  const MODE = { endless: 'Endless', daily: 'Daily island' };
  // Starts a run. On the island behind the title the camera simply stays; any other island is reached through the mist.
  U.go = async (what) => {
    const s = U.scene;
    if (!s || s.leaving || U.busy) return;
    const was = s.biome;
    if (!(what === 'resume' ? SagaLink.resume() : SagaLink.start(what))) {
      Shell.cue('deny');
      Shell.note('That island is not open yet');
      return;
    }
    const r = SagaLink.run(),
      R = globalThis.Run || {};
    if (r.biome === was && (R.seed === null || R.seed === undefined) && W3.on) {
      s.leave();
      return;
    }
    U.busy = true;
    await Shell.mist(1, 620);
    U.busy = false;
    s.cross();
    Shell.arrive();
  };
  U.chart = async (o = {}) => {
    if (U.busy || !U.scene) return;
    U.busy = true;
    await Shell.mist(1, 480);
    U.busy = false;
    Shell.closeAll();
    if (U.scene) ChartUI.open(o);
    Shell.mist(0, 800);
  };
  // A sea chart is closed again: the letters and the menu come back.
  U.back = () => {
    const t = U.scene;
    if (!t) return;
    if (t.stale) {
      t.stale = false;
      t.resized();
    }
    if (UI3.cells.title) UI3.cells.title.built = null;
    t.revealed = false;
    t.reveal(350);
  };
  U.refresh = () => {
    const s = Shell.stack.find((q) => q.name === 'title');
    if (s) s.redraw();
  };
  U.show = () => {
    if (!Shell.on || Shell.is('title')) return;
    const word = SagaLink.fresh() ? null : SagaLink.say('title'),
      line = word && word.lines[0];
    Shell.open('title', {
      title: 'Lanternhold',
      back: false,
      quiet: true,
      modal: false,
      build: (el) => {
        const saved = SagaLink.saved(),
          fresh = SagaLink.fresh(),
          after = SagaLink.after(),
          nx = SagaLink.island(after ? after.island : SagaLink.next()),
          nd = after ? after.difficulty : SagaLink.lastDifficulty(),
          day = SagaLink.daily(),
          end = SagaLink.endless(),
          voy = SagaLink.voyage(),
          stars = SagaLink.totalStars(),
          dif = (id) => (SagaLink.difficulties('hearthrock').find((d) => d.id === id) || {}).name || '';
        const main = saved
          ? btn('Continue', () => U.go('resume'), {
              icon: 'play',
              cls: 'gold big',
              go: true,
              cue: 'confirm',
              sub: `${SagaLink.island(saved.island).name}, wave ${Math.min(saved.wave + 1, saved.waves)}  ·  ${MODE[saved.mode] || dif(saved.difficulty)}`,
            })
          : fresh
            ? btn('Begin', () => U.go({ mode: 'campaign', island: 'hearthrock', difficulty: 'keeper' }), {
                icon: 'lantern',
                cls: 'gold big',
                go: true,
                cue: 'confirm',
                sub: 'The first island, Hearthrock',
              })
            : btn('Continue', () => U.go({ mode: 'campaign', island: nx.id, difficulty: nd }), {
                icon: 'play',
                cls: 'gold big',
                go: true,
                cue: 'confirm',
                sub: after ? `${nx.name} on ${dif(nd)}` : nx.stars ? `${nx.name} again` : `Next: ${nx.name}`,
              });
        const mode = (name, ic, sub, off, fn, tag) => {
            const b = btn(name, fn, { icon: off ? 'lock' : ic, sub, off, cls: 'mode', cue: 'click' });
            if (tag) b.append(h('i.tag', null, tag));
            return b;
          },
          endBest = Math.max(0, ...Object.values(end.best).map((b) => (b ? b.wave : 0)));
        el.append(
          h(
            'p.tagline',
            null,
            line ? [h('q', null, line.text), h('small', null, line.name)] : 'Build towers. Keep the lantern lit.',
          ),
          h(
            'nav.menu',
            null,
            main,
            h(
              'div.modes',
              null,
              mode('Campaign', 'map', fresh ? 'The sea chart' : `${stars} of 15 stars`, false, () => U.chart()),
              mode(
                'Endless',
                'loop',
                end.open.length ? (endBest ? `Best: wave ${endBest}` : 'No last wave') : 'After Hearthrock',
                !end.open.length,
                () => U.chart({ mode: 'endless' }),
              ),
              mode(
                'Daily',
                'sun',
                !day.open ? 'After Hearthrock' : day.record ? `Best today: ${Score.say(day.record.score)}` : day.name,
                !day.open,
                () => U.chart({ mode: 'daily' }),
                day.open && !day.record && 'New',
              ),
              mode(
                'Voyage',
                'flag',
                !voy.open
                  ? 'After Hearthrock'
                  : VoyageUI.say() || (voy.won ? `Level ${voy.won} won` : 'Seven stops, one boss'),
                !voy.open,
                () => VoyageUI.enter(),
                voy.open && !voy.level && !Voyage.busy && 'New',
              ),
            ),
            h(
              'div.quiet',
              null,
              btn('Codex', () => CodexUI.open(), { icon: 'book', cls: 'plain', cue: 'none' }),
              btn('Almanac', () => AlmanacUI.open(), {
                icon: 'ember',
                cls: `plain alm ${SagaLink.perks().some((p) => p.can) ? 'can' : ''}`,
                cue: 'none',
                key: SagaLink.embers() ? String(SagaLink.embers()) : null,
              }),
              !fresh &&
                btn('Village', () => VillageUI.open(), {
                  icon: 'house',
                  cls: `plain villb ${Village.fresh().length ? 'has' : ''}`,
                  cue: 'none',
                  key: Village.fresh().length ? 'New' : null,
                }),
              btn('Settings', () => SettingsUI.open(), { icon: 'gear', cls: 'plain', cue: 'none' }),
            ),
          ),
        );
      },
    });
    VillageUI.arrived();
    ShareUI.invite(); // the page was opened with a friend's challenge
  };
  return U;
})();
