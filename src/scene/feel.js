// Small answers of the game to what just happened: foes that see a meteor coming, how many a spell killed, lives lost at the
// keep, coins for a sale and an early call, gold that counts up, and a click on the diorama. Pictures and words only: nothing
// here changes the rules, takes a click away from the game or makes it wait. The towers' part is in src/world3d/feel.js.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const POKE_SOUND = {
  // what W3.poke found -> [sound, dB, semitones]
  snowman: ['impact_frost', -7, 3],
  leaves: ['fall_wood', -8, 4],
  picnic: ['tab', -3, 0],
  hives: ['wing_beat', -2, 9],
  well: ['fall_slime', -6, 5],
  scarecrow: ['fall_cloth', -4, 3],
  haycart: ['fall_cloth', -4, 0],
  camp: ['impact_fire', -9, 4],
  forge: ['impact_fire', -9, 0],
  tree: ['fall_feather', -4, -3],
  water: ['fall_slime', -9, 8],
  ice: ['hit_shield', -11, 5],
  beast: ['tab', -6, 6],
  duck: ['fall_slime', -10, 10],
  bird: ['wing_beat', -3, 7],
  boat: ['chart_sail', -2, 2],
  folk: ['card_hover', -2, 3],
};

Object.assign(IsoGame.prototype, {
  initFeel() {
    const F = (this.feel = { spell: null, leak: null, shown: null, poked: -1e9 });
    this.listen('td:ability', (p) => {
      if (p.phase === 'cast' && p.fallMs > 0) {
        // It falls: whoever stands in its way looks up, waves his arms and jumps. He walks on all the same.
        for (const e of this.enemies)
          if (e.hp > 0 && e.travel > 0.6 && !e.under && Math.hypot(e.x - p.x, e.y - p.y) <= (p.radius || 1.6) * 1.05)
            e.dreadUntil = this.gameTime + p.fallMs;
      }
      if (p.kind !== 'dawn' && (p.phase === 'cast' || p.phase === 'impact'))
        F.spell = { n: 0, at: this.gameTime, x: p.x, y: p.y, open: p.phase === 'impact' };
    });
    this.listen('td:kill', ({ e, src, reward }) => {
      if (this.firstRun && !F.first && this.wave === 1) {
        // The first foe of all: where gold comes from, seen once in large.
        F.first = true;
        const sx = projX(e.x, e.y),
          sy = projY(e.x, e.y);
        this.wordAt3(sx, sy - 74, `First kill! +${reward ?? e.def.reward} gold`, '#ffe9a8', 24, 2000);
        this.spawnCoins(sx, sy - 18, 40); // many coins to look at, no more gold
        Sfx.cue?.('upgrade', { db: -8, cat: 'ui' });
      }
      if (!src && !e.byWren && F.spell && this.gameTime - F.spell.at < (F.spell.open ? 260 : 2000)) F.spell.n++;
    });
    this.listen('td:leak', ({ cost }) => {
      const now = this.time.now,
        n = cost || 1,
        q = F.leak;
      if (q && q.t.active && now - q.at < 900) {
        q.n += n;
        q.at = now;
        q.t.setText(`-${q.n} lives`);
        return;
      }
      if (q && q.t.active) q.t.destroy(); // never two of them on top of each other
      const end = this.path.points[this.path.points.length - 1],
        p = proj(end.x, end.y);
      F.leak = {
        n,
        at: now,
        t: this.wordAt3(p.sx - 42, p.sy + 22, n > 1 ? `-${n} lives` : '-1 life', '#ff8a78', 18, 1300),
      };
    });
    this.listen('td:sell', ({ t, refund }) => {
      this.dropToast(/ again to sell /i);
      const p = proj(t.x, t.y);
      if (refund > 0) this.spawnCoins(p.sx, p.sy - 18, refund);
    });
    this.listen('td:repair', () => this.dropToast(/ again to (repair|improve) /i));
    this.listen('td:merge', () => this.dropToast(/ again to fuse |uses up/i));
    this.listen('td:waveStart', ({ early }) => {
      const B = this.btnWave,
        cam = this.cameras && this.cameras.main;
      if (!(early > 0) || !B || !cam) return;
      const w = cam.getWorldPoint((B.x + B.w / 2) * PX, ((B.y === undefined ? 8 : B.y) + 30) * PX);
      this.spawnCoins(w.x, w.y, early, -1); // from the top edge they dip instead of rising
    });
    this.listen('postupdate', () => this.stepFeel(F));
  },

  // A word on the map that rises and fades; the caller may change its text while it shows.
  wordAt3(x, y, text, color, size, ms) {
    const t = this.add
      .text(x, y, text, {
        fontFamily: FONT,
        fontSize: size + 'px',
        fontStyle: 'bold',
        color,
        stroke: '#2a0a06',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(951);
    t.worldText = true;
    if (this.tweens) {
      t.setScale(0.6);
      this.tweens.add({ targets: t, scale: 1, duration: 180, ease: 'Back.easeOut' });
      this.tweens.add({ targets: t, y: y - 26, duration: ms, ease: 'Cubic.easeOut' });
      this.tweens.add({ targets: t, alpha: 0, delay: ms * 0.65, duration: ms * 0.35, onComplete: () => t.destroy() });
    }
    return t;
  },
  // A notice that asked for a second click goes as soon as that click has come.
  dropToast(re) {
    for (const t of (this.toasts || []).filter((q) => re.test(q.msg))) this.dismissToast(t);
  },

  // A coin lands in the purse: the big coin on the board hops, a few times a second at most.
  coinHome() {
    const F = this.feel,
      c = this.hud3D && this.hud3D.coin;
    if (!F || !c || this.reduced() || this.time.now - (F.home || 0) < 130) return;
    F.home = this.time.now;
    c.hop = Math.max(c.hop || 0, 0.7);
  },

  // The gold to show now: spending shows at once, income counts up in about a third of a second. The cards and the
  // prices always go by the real sum.
  purse(gold) {
    const F = this.feel;
    if (!F || !this.live || this.reduced()) return gold;
    if (F.shown === null || gold <= F.shown || this.over) F.shown = gold;
    else {
      const dt = Math.min(60, Number(this.game.loop.delta) || 16);
      F.shown = Math.min(gold, F.shown + Math.max(1, (gold - F.shown) * (1 - Math.exp(-dt / 110))));
    }
    return Math.floor(F.shown);
  },

  stepFeel(F) {
    const s = F.spell;
    if (s && s.open && this.gameTime - s.at > 260) {
      F.spell = null;
      const p = proj(s.x, s.y);
      if (s.n > 2) this.wordAt3(p.sx, p.sy - 86, `${s.n} killed`, '#ffe9a8', Math.min(24, 16 + s.n), 1300);
    }
    // The marks over their heads, at most five: in a dense pack more would only hide them.
    const g = this.uiGfx;
    if (!g || this.over) return;
    let n = 0;
    for (const e of this.enemies) {
      if (!(e.dreadUntil > this.gameTime) || e.hp <= 0) continue;
      if (++n > 5) break;
      const x = e.x + (e.w3ox || 0),
        y = e.y + (e.w3oy || 0),
        beat = Math.abs(Math.sin(this.time.now / 90 + n)) * 2,
        sx = projX(x, y),
        sy = projY(x, y) - (e.w3h ? e.w3h * 0.866 : 40) - 13 - beat;
      for (const [w, col] of [
        [6, 0x3a1206],
        [3.2, 0xffdf5a],
      ])
        g.lineStyle(w, col, 1)
          .lineBetween(sx, sy - 13, sx, sy - 6)
          .fillStyle(col, 1)
          .fillCircle(sx, sy - 13, w / 2)
          .fillCircle(sx, sy - 6, w / 2)
          .fillCircle(sx, sy - 1, w / 2);
    }
  },

  // A click on ground where nothing can be done: what stands there answers. w is the map point under the pointer.
  poke(w) {
    const F = this.feel;
    if (!W3.on || !W3.poke || !F || this.over || this.building) return '';
    const what = W3.poke(w.x, w.y) || W3.pokeSea?.(w.x, w.y) || '',
      s = what && (POKE_SOUND[what] || POKE_SOUND.picnic),
      now = this.time.now;
    if (s && now - F.poked > 160) {
      F.poked = now;
      Sfx.cue?.(s[0], { sx: w.x, sy: w.y, db: s[1], semis: s[2] + Math.random() * 1.5 - 0.75, cat: 'ui' });
    }
    return what;
  },
});
