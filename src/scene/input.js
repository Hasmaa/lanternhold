// Pointer input on the map. Left click acts (build, select, cast, buy land); a left drag on open ground, or the middle
// button, moves the view; right click cancels, or sells a tower when pressed twice.
// A finger acts when it is lifted, and only if it has stayed in its place: every press may turn out to be a drag. Two fingers
// zoom. On an upright phone a tile is smaller than a fingertip, so a tower is built with two taps: the first shows it there.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const DRAG_PX = 6; // logical px the mouse may slip during a click before it counts as a drag
const TAP_SLIP = 10; // the same for a finger, in points of the screen

// Which of the controls under the pointer is on top. Phaser asks the list of what the camera drew last, and that list is
// empty from the start of a frame until its picture is drawn: a mouse move in between found the panel's back instead of the
// button on it. This order comes from the scene itself, so it is the same at any moment. Topmost first.
const onTopFirst = (() => {
  const line = (o) => {
    const L = [o];
    while (L[0].parentContainer) L.unshift(L[0].parentContainer);
    return L;
  };
  const place = (o) => (o.parentContainer ? o.parentContainer.list : o.scene.children.list).indexOf(o);
  return (a, b) => {
    const A = line(a),
      B = line(b);
    let i = 0;
    while (i < A.length && i < B.length && A[i] === B[i]) i++;
    if (i === A.length || i === B.length) return B.length - A.length; // one holds the other: what is inside is on top
    return (i === 0 ? B[0].depth - A[0].depth : 0) || place(B[i]) - place(A[i]);
  };
})();

Object.assign(IsoGame.prototype, {
  // ---------- input ----------
  steadyPointer() {
    this.input.sortGameObjects = (list) => (list.length > 1 ? list.sort(onTopFirst) : list);
  },

  // The tower whose body is under this map point. With a tower in hand, free ground wins, so what the hover shows is what
  // a click does; otherwise a tall tower can be picked by its walls and roof. The one in front wins, as it is the one seen there.
  // past: a tower to look behind.
  towerUnder(w, past = null) {
    const g = unproj(w.x, w.y),
      c = Math.floor(g.x),
      r = Math.floor(g.y),
      at = this.towerAt(c, r),
      behind = (t) => !past || t.x + t.y < past.x + past.y,
      here = at && !at.carried && behind(at) ? at : null;
    if (past ? false : this.building ? here || this.canPlace(c, r) : !here && this.ruinAt(c, r)) return here;
    let best = here;
    for (const t of this.towers) {
      if (t.carried) continue;
      const p = proj(t.x, t.y),
        tall = W3.on && W3.towerHeight ? W3.towerHeight(t.key, t.nodes) * 0.866 * TDSettings.get('towerSize') : 44,
        up = p.sy - w.y;
      if (Math.abs(w.x - p.sx) < 13 && up > 0 && up < tall && behind(t) && (!best || t.x + t.y > best.x + best.y))
        best = t;
    }
    return best;
  },
  // Pressing the selected tower again picks the one hidden behind it. A tower that waits for the second press of a fusion stays.
  towerPressed(w) {
    const body = this.bodyUnder(w),
      offer = this.mergeOffer;
    if (!body || this.building || body !== this.selTower || (offer && offer.b === body && this.time.now < offer.until))
      return body;
    return this.towerUnder(w, body) || body;
  },
  // The same for the old buildings. A tower that stands in front of one is picked first.
  ruinUnder(w) {
    const g = unproj(w.x, w.y),
      c = Math.floor(g.x),
      r = Math.floor(g.y),
      here = this.ruinAt(c, r);
    if (here || (this.building && this.canPlace(c, r))) return here;
    let best = null;
    for (const o of this.ruins) {
      const p = proj(o.x, o.y),
        up = p.sy - w.y;
      if (
        Math.abs(w.x - p.sx) < 15 &&
        up > 0 &&
        up < o.def.tall * (o.level ? 0.866 : 0.4) &&
        (!best || o.x + o.y > best.x + best.y)
      )
        best = o;
    }
    return best;
  },
  // What a click at this map point is about: a tower, an old building, or nothing (the ground).
  bodyUnder(w) {
    const t = this.towerUnder(w),
      o = this.ruinUnder(w);
    return t && o ? (t.x + t.y >= o.x + o.y ? t : o) : t || o;
  },

  // over: the controls under the pointer when it went down. A control that closes itself (a cross, a sale, a card) has already
  // given up its place in uiRects by now, so only this list says that the press was not meant for the ground.
  onPointerDown(p, over) {
    Sfx.unlock();
    if (this.pinch) return; // a third finger
    if (!(over && over.length)) this.camTrip = this.camGlide = null; // a control may just have sent the view somewhere
    const pan = (then) => {
      this.panState = { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: !then, then, vx: 0, vy: 0, at: this.time.now, p };
    };
    if (p.middleButtonDown()) {
      pan(null);
      return;
    }
    const lx = p.x / PX,
      ly = p.y / PX;
    if (this.uiBusy() || (over && over.length) || this.uiAt(lx, ly)) return;
    const first = this.panState && this.panState.p;
    if (p.wasTouch && first && first !== p && first.isDown) {
      this.pinchFrom(first, p);
      return;
    }
    this.keyTile = null;
    const w = this.worldPoint(p),
      g = unproj(w.x, w.y);
    const aiming = this.aimingAt(),
      body = aiming || p.rightButtonDown() ? null : this.towerPressed(w);
    const c = body ? body.c : Math.floor(g.x),
      r = body ? body.r : Math.floor(g.y),
      inside = c >= 0 && c < MAP_C && r >= 0 && r < MAP_R;
    const tower = inside ? this.towerAt(c, r) : null;
    if (p.rightButtonDown()) {
      // Right-click lets go of what is in hand, or sells a tower. A sale takes two clicks, so a slip of the hand costs nothing.
      const sale = this.sellOffer;
      this.sellOffer = null;
      if (this.cancelAim()) {
        /* the ability is put away */
      } else if (this.building) this.disarmBuild();
      else if (tower && sale && sale.t === tower && this.time.now < sale.until) this.sellTower(tower);
      else if (tower) {
        this.sellOffer = { t: tower, until: this.time.now + 2500 };
        this.showMsg(`Right-click again to sell for ${this.saleValue(tower)} gold`, 2400);
      } else if (this.selTower) this.selTower = null;
      else this.heroOrder?.(g.x, g.y); // nothing in hand: Wren goes there (src/ui/hero_ui.js)
      this.refreshHud();
      this.refreshPanel();
      return;
    }
    if (!aiming && !this.building && (this.rockPress?.(p, w) || this.heroPress?.(p, w, g))) return; // road_ui.js, hero_ui.js
    if (!inside) {
      pan(
        p.event
          ? () => {
              this.selTower = null;
              this.refreshPanel();
              this.poke?.(w);
            }
          : null,
      );
      return;
    }
    if (tower && !aiming && this.cutRoots(tower)) return; // the Briar Queen's roots (bosses.js)
    const shift = !!(p.event && p.event.shiftKey);
    if (p.wasTouch) {
      pan(() => this.tapGround(() => this.tapTile(c, r, g), c, r, w));
      return;
    }
    // Open ground can be dragged: there the click counts when the button comes up in the same place.
    if (p.event && !aiming && !tower && !this.building) {
      pan(() => this.tapGround(() => this.useTile(c, r, shift), c, r, w));
      return;
    }
    this.useTile(c, r, shift);
  },

  // A click on open ground: what it does (act), and if there was nothing in hand and nothing to use, the diorama answers.
  tapGround(act, c, r, w) {
    const idle = !this.building && !this.aimingAt() && !this.towerAt(c, r) && !this.ruinAt(c, r) && !this.wallAt(c, r);
    act();
    if (idle) this.poke?.(w);
  },

  // A finger was lifted from the tile (c, r); g is the exact place, in tiles.
  tapTile(c, r, g) {
    if (!UPRIGHT || !this.building || this.aimingAt()) {
      this.useTile(c, r);
      return;
    }
    const was = this.placeAt,
      off = (q) => Math.hypot(q.c + 0.5 - g.x, q.r + 0.5 - g.y);
    if (was && this.canPlace(was.c, was.r) && off(was) < 1.1) {
      this.placeAt = null;
      this.useTile(was.c, was.r);
      if (this.building) this.placeAt = was; // no gold: it stays in hand
      return;
    }
    // The free tile nearest to the finger, when the one under it is taken.
    let at = this.canPlace(c, r) ? { c, r } : null;
    if (!at && !this.towerAt(c, r))
      for (let dc = -1; dc < 2; dc++)
        for (let dr = -1; dr < 2; dr++) {
          const q = { c: c + dc, r: r + dr };
          if (this.canPlace(q.c, q.r) && off(q) < (at ? off(at) : 0.95)) at = q;
        }
    if (!at) {
      this.useTile(c, r);
      return;
    }
    this.placeAt = at;
    this.hover = { c: at.c, r: at.r };
    this.tileKey = '';
  },

  // A click on a tile, from the mouse or from the tile cursor.
  useTile(c, r, shift = false) {
    const key = c + ',' + r,
      tower = this.towerAt(c, r),
      aim = this.aimingAt();
    if (aim) {
      const fn = this[aim === 'wall' ? 'wallAim' : aim + 'At'];
      if (fn) fn.call(this, c, r);
      else this.cancelAim();
      this.refreshHud();
      return;
    }
    if (this.heroSel && !tower) {
      this.heroOrder(c + 0.5, r + 0.5); // from the tile cursor
      return;
    }
    if (tower && this.cutRoots(tower)) return;
    // Merging takes two clicks on the neighbour: the first selects it and offers the merge, the second does it.
    const offer = this.mergeOffer;
    this.mergeOffer = null;
    if (
      tower &&
      offer &&
      offer.b === tower &&
      this.time.now < offer.until &&
      this.towers.includes(offer.a) &&
      this.canMerge(offer.a, tower)
    ) {
      this.mergeTowers(offer.a, tower);
      this.refreshHud();
      this.refreshPanel();
      return;
    }
    if (tower) {
      if (this.selTower && this.canMerge(this.selTower, tower)) {
        const info = this.mergeInfo(this.selTower, tower);
        this.mergeOffer = { a: this.selTower, b: tower, until: this.time.now + 4000 };
        if (tower.nodes.length > 1) this.showMsg(this.fusionLoss(tower), 1600);
        this.showMsg(handWords(`Click again to fuse into ${info.name} (${info.cost} gold)`), 1600);
      }
      this.building = false;
      this.selTower = tower;
    } else if (this.ruinAt(c, r)) {
      this.selTower = null;
      this.useRuin(this.ruinAt(c, r));
    } else if (!this.building && this.wallAt(c, r)) {
      this.selTower = null;
      this.useWall(this.wallAt(c, r));
    } else {
      if (this.building) {
        if (!this.canPlace(c, r)) {
          this.flashBad(c, r);
          this.showMsg(this.path.cells.has(key) ? 'Foes walk here' : UIK.blockWord(BLOCKS[key]), 800, 'error');
        } else if (!this.buildTower(this.selected, c, r)) this.flashBad(c, r);
        else if (!shift) this.building = false;
      } else if (byFinger() && this.groundAt(c, r)) {
        const o = this.groundAt(c, r); // a finger has no hover
        this.showMsg(`${o.def.name}. ${this.groundText(o).replace('\n', '. ')}`, 2600);
      } else this.coachNudge?.();
      this.selTower = null;
    }
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
  },

  onPointerMove(p, over) {
    if (this.pinch) {
      this.pinchMove();
      return;
    }
    const s = this.panState;
    if (s && s.p !== p && s.p.isDown) return; // the finger that began the drag leads it
    if (this.heroPull && this.heroPull.p === p && p.isDown) {
      this.heroDrag(p);
      return;
    }
    if (s && p.isDown) {
      if (!s.moved && Math.hypot(p.x - s.x0, p.y - s.y0) < (p.wasTouch ? (TAP_SLIP * PX) / Shell.u : DRAG_PX * PX))
        return;
      if (!s.moved && p.wasTouch) {
        s.x = p.x; // the ground does not jump by what the finger had slipped
        s.y = p.y;
      }
      const cam = this.cameras.main,
        dx = (p.x - s.x) / cam.zoom,
        dy = (p.y - s.y) / cam.zoom,
        ms = Math.max(4, this.time.now - s.at);
      s.moved = true;
      s.then = null;
      cam.scrollX -= dx;
      cam.scrollY -= dy;
      this.clampView();
      s.vx += ((dx / ms) * 1000 - s.vx) * 0.4;
      s.vy += ((dy / ms) * 1000 - s.vy) * 0.4;
      s.x = p.x;
      s.y = p.y;
      s.at = this.time.now;
      this.hover = this.placeAt || null; // a tower waiting for its second tap stays where it is
      this.camGoal = this.camBack = null;
      return;
    }
    if (this.keyTile && p.event) this.keyTile = null;
    this.overUi = this.uiAt(p.x / PX, p.y / PX) || (over && over.length ? 'control' : '');
    if (this.overUi || this.uiBusy()) {
      this.hover = null;
      return;
    }
    const w = (this.cursorW = this.worldPoint(p));
    const g = unproj(w.x, w.y),
      body = this.aimingAt() ? null : this.bodyUnder(w);
    if (!this.hover) this.hover = { c: 0, r: 0 };
    this.hover.c = body ? body.c : Math.floor(g.x);
    this.hover.r = body ? body.r : Math.floor(g.y);
  },

  // The button came up: a click on open ground acts now, a drag lets the view coast on.
  onPointerUp(p, over) {
    const two = this.pinch;
    if (two) {
      if (p !== two.a && p !== two.b) return;
      this.pinch = null;
      const q = p === two.a ? two.b : two.a; // the finger that stays goes on moving the view
      if (q.isDown)
        this.panState = {
          x: q.x,
          y: q.y,
          x0: q.x,
          y0: q.y,
          moved: true,
          then: null,
          vx: 0,
          vy: 0,
          at: this.time.now,
          p: q,
        };
      return;
    }
    if (this.heroRelease?.(p, over)) return;
    const s = this.panState;
    if (s && s.p !== p) return;
    this.panState = null;
    if (!s) return;
    if (!s.moved && s.then) {
      if (!(over && over.length) && !this.uiAt(p.x / PX, p.y / PX)) s.then();
      return;
    }
    if (s.moved && !this.reduced() && this.time.now - s.at < 60 && Math.hypot(s.vx, s.vy) > 40)
      this.camGlide = { x: s.vx, y: s.vy };
  },

  // Two fingers: the ground stays under them, so they zoom and move the view in one gesture. Whatever the first one was about is off.
  pinchFrom(a, b) {
    this.panState = null;
    this.camGoal = this.camBack = null;
    this.pinch = { a, b, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.pinch.z = this.cameras.main.zoom / this.pinch.d;
  },
  pinchMove() {
    const { a, b } = this.pinch,
      P = this.pinch,
      cam = this.cameras.main;
    if (!a.isDown || !b.isDown) {
      this.pinch = null; // the system took a finger away without a word
      return;
    }
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2;
    cam.scrollX -= (x - P.x) / cam.zoom;
    cam.scrollY -= (y - P.y) / cam.zoom;
    P.x = x;
    P.y = y;
    this.zoomTo(
      Phaser.Math.Clamp(P.z * Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), this.camLimits.min, this.camLimits.max),
      x,
      y,
    );
  },
});
