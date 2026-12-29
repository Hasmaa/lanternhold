// Pointer input on the map. Left click acts (build, select, cast, buy land); a left drag on open ground, or the middle
// button, moves the view; right click cancels, or sells a tower when pressed twice.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const DRAG_PX = 6; // logical px the mouse may slip during a click before it counts as a drag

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
  // a click does; otherwise a tall tower can be picked by its walls and roof, nearest first.
  towerUnder(w) {
    const g = unproj(w.x, w.y),
      c = Math.floor(g.x),
      r = Math.floor(g.y),
      here = this.towerAt(c, r);
    if (here || this.ruinAt(c, r) || (this.building && this.canPlace(c, r))) return here;
    let best = null;
    for (const t of this.towers) {
      const p = proj(t.x, t.y),
        tall = W3.on && W3.towerHeight ? W3.towerHeight(t.key, t.nodes) * 0.866 : 44,
        up = p.sy - w.y;
      if (Math.abs(w.x - p.sx) < 13 && up > 0 && up < tall && (!best || t.x + t.y > best.x + best.y)) best = t;
    }
    return best;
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
    this.camTrip = this.camGlide = null;
    const pan = (then) => {
      this.panState = { x: p.x, y: p.y, x0: p.x, y0: p.y, moved: !then, then, vx: 0, vy: 0, at: this.time.now };
    };
    if (p.middleButtonDown()) {
      pan(null);
      return;
    }
    const lx = p.x / PX,
      ly = p.y / PX;
    if (this.uiBusy() || (over && over.length) || this.uiAt(lx, ly)) return;
    this.keyTile = null;
    const w = this.worldPoint(p),
      g = unproj(w.x, w.y);
    const aiming = this.aimingAt(),
      body = aiming || p.rightButtonDown() ? null : this.bodyUnder(w);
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
      } else this.selTower = null;
      this.refreshHud();
      this.refreshPanel();
      return;
    }
    if (!inside) {
      pan(
        p.event
          ? () => {
              this.selTower = null;
              this.refreshPanel();
            }
          : null,
      );
      return;
    }
    const shift = !!(p.event && p.event.shiftKey);
    // Open ground can be dragged: there the click counts when the button comes up in the same place.
    if (p.event && !aiming && !tower && !this.building) {
      pan(() => this.useTile(c, r, shift));
      return;
    }
    this.useTile(c, r, shift);
  },

  // A click on a tile, from the mouse or from the tile cursor.
  useTile(c, r, shift = false) {
    const key = c + ',' + r,
      tower = this.towerAt(c, r),
      aim = this.aimingAt();
    if (aim) {
      const fn = this[aim + 'At'];
      if (fn) fn.call(this, c, r);
      else this.cancelAim();
      this.refreshHud();
      return;
    }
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
        this.showMsg(`Click again to fuse into ${info.name} (${info.cost} gold)`, 1600);
      }
      this.building = false;
      this.selTower = tower;
    } else if (this.ruinAt(c, r)) {
      this.selTower = null;
      this.useRuin(this.ruinAt(c, r));
    } else {
      if (this.building) {
        if (!this.canPlace(c, r)) {
          this.flashBad(c, r);
          this.showMsg(this.path.cells.has(key) ? 'Foes walk here' : UIK.blockWord(BLOCKS[key]), 800, 'error');
        } else if (!this.buildTower(this.selected, c, r)) this.flashBad(c, r);
        else if (!shift) this.building = false;
      }
      this.selTower = null;
    }
    this.tileKey = '';
    this.refreshHud();
    this.refreshPanel();
  },

  onPointerMove(p, over) {
    const s = this.panState;
    if (s && p.isDown) {
      if (!s.moved && Math.hypot(p.x - s.x0, p.y - s.y0) < DRAG_PX * PX) return;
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
      this.hover = null;
      this.camGoal = null;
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
    const s = this.panState;
    this.panState = null;
    if (!s) return;
    if (!s.moved && s.then) {
      if (!(over && over.length) && !this.uiAt(p.x / PX, p.y / PX)) s.then();
      return;
    }
    if (s.moved && !this.reduced() && this.time.now - s.at < 60 && Math.hypot(s.vx, s.vy) > 40)
      this.camGlide = { x: s.vx, y: s.vy };
  },
});
