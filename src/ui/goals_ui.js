// The island goals (src/journey/goals.js) wherever they are shown: the list on the sea chart and in the pause menu, the lines on
// the end screen, and during a run a small row of medals beside the help button.
//   GoalsUI.list(island, g)   the goals of an island as page elements; with a game g also how each one stands now
//   GoalsUI.gifts(result)     what a finished run reached for the first time
'use strict';

globalThis.GoalsUI = (() => {
  const done = (island, id) => !!(globalThis.Profile && Profile.goal(island, id));
  // How a goal stands, in words.
  const word = (goal, s) =>
    s.lost
      ? 'Missed in this run'
      : !goal.need
        ? 'Still possible'
        : s.met
          ? 'Done, now win the island'
          : `${s.n} of ${s.need} so far`;
  function list(island, g) {
    const h = Shell.h,
      all = GOALS[island] || [],
      n = all.filter((o) => done(island, o.id)).length;
    return h(
      'div.goals',
      null,
      h('h3', null, 'Goals', h('small', null, n === all.length ? 'All reached' : '1 ember each')),
      all.map((o) => {
        const have = done(island, o.id),
          s = g && !have && Goals.state(o, g);
        return h(
          'p',
          { cls: have ? 'got' : s && s.lost ? 'lost' : '' },
          Shell.icon(have ? 'check' : 'ember'),
          h('span', null, o.text, s && h('small', null, word(o, s))),
        );
      }),
    );
  }
  const gifts = (r) =>
    (r.goals || []).map((id) => {
      const o = GOALS[r.island].find((q) => q.id === id),
        h = Shell.h;
      return h(
        'span.gift.goal',
        { title: o.text },
        Shell.icon('check'),
        h('span', null, h('small', null, 'Goal'), o.name),
      );
    });
  return { list, gifts, word, done };
})();

Object.assign(IsoGame.prototype, {
  // The goals still open on this island, or none: not in other modes, and not before the first win of all, when there is
  // enough to learn.
  openGoals() {
    if (this.rehearsal || !this.saga || !globalThis.Profile || Run.mode !== 'campaign' || Run.vs) return [];
    if (Run.island === 'hearthrock' && !Profile.stars('hearthrock')) return [];
    return (GOALS[Run.island] || []).filter((o) => !GoalsUI.done(Run.island, o.id));
  },
  // Called once a frame; looks a few times a second.
  stepGoals() {
    if (this.goalAt > this.time.now && this.goalRow && this.goalRow.active) return;
    this.goalAt = this.time.now + 200;
    if (this.over && UPRIGHT && this.goalRow) {
      this.drop(this.goalRow); // the stars of the end board stand here
      this.goalRow = null;
      this.goalKey = '';
      this.uiRect('goals', 0, 0, 0, 0);
    }
    if (this.over || this.saga?.restoring) return;
    // A phone has room for them only between waves; elsewhere they have the gap in the top bar.
    const s = hudSlots(this.abilityIds().length),
      list = UPRIGHT && this.waveActive ? [] : this.openGoals(),
      w = list.length * 36 + 4,
      x = UPRIGHT ? LW - 8 - w : s.help.x + s.help.w + 10,
      y = UPRIGHT ? HUD_H + 4 : 8,
      room = UPRIGHT || s.start.x - x > w + 8;
    const now = room ? list.map((o) => Goals.state(o, this)) : [],
      key = now.map((q, i) => list[i].id + q.n + q.lost + q.met).join() + x;
    // A goal that was just done is said once; before the first look nothing counts as new.
    const said = this.goalSaid;
    if (!said) this.goalSaid = new Set(now.map((q, i) => (q.met && q.need ? list[i].id : '')));
    else
      now.forEach((q, i) => {
        if (!q.met || !q.need || said.has(list[i].id)) return;
        said.add(list[i].id);
        this.showMsg(`Goal done: ${list[i].name}. Now win the island.`, 2200);
      });
    if (key === this.goalKey && (!now.length || (this.goalRow && this.goalRow.active))) return;
    this.goalKey = key;
    if (this.goalRow) this.drop(this.goalRow);
    this.goalRow = null;
    this.uiRect('goals', 0, 0, 0, 0);
    if (!now.length) return;
    const box = (this.goalRow = this.late(this.add.container(0, 0).setDepth(655)));
    now.forEach((q, i) => box.add(this.goalMedal(list[i], q, x + 20 + i * 36, y + 19, y)));
    this.uiRect('goals', x, y, w, 40);
  },
  goalMedal(o, q, x, y, top) {
    const im = this.add
        .image(x, y, UIK.medal(this, o.icon, 30, q.lost ? 0x4a4038 : q.met && q.need ? 0x4f8a2c : 0xa87a48))
        .setScale(1 / (1.5 * PX))
        .setAlpha(q.lost ? 0.55 : 1),
      out = [im];
    if (o.no) {
      const g = this.add.graphics().setAlpha(q.lost ? 0.6 : 1);
      g.lineStyle(5, 0x2a1408, 0.8).lineBetween(x - 9, y + 9, x + 9, y - 9);
      g.lineStyle(2.6, 0xff6a4a, 1).lineBetween(x - 9, y + 9, x + 9, y - 9);
      out.push(g);
    }
    const note = q.lost ? '' : q.need && !q.met ? `${q.n}/${q.need}` : '';
    if (note) {
      const t = UIK.text(this, x, y + 15, note, 10, { bold: true, origin: [0.5, 0.5] }),
        w = (Number(t.width) || 20) + 8;
      out.push(this.add.rectangle(x, y + 15, w, 13, 0x24140a, 0.92).setStrokeStyle(1, 0xc8933f), t);
    }
    const z = this.add
      .zone(x - 18, top, 36, 40)
      .setOrigin(0)
      .setInteractive();
    z.on('pointerover', () => {
      im.setScale(1.12 / (1.5 * PX));
      this.showHint(`${o.name}\n${o.text}\n${GoalsUI.word(o, q)}. Brings 1 ember.`, x, top, 42);
    });
    z.on('pointerout', () => {
      im.setScale(1 / (1.5 * PX));
      this.showHint(null);
    });
    out.push(z);
    return out;
  },
});
