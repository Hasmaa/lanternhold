// Camera setup, zoom, pan and screen-to-world conversion.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // Pan and zoom: the wheel zooms toward the cursor, dragging the ground (or the middle button) pans, = and - zoom, F resets.
  // Every move glides: zoom eases to its goal, a dragged view coasts to a stop, and camFlyTo travels to a place.
  // Two fingers zoom and pan at once (pinch* in input.js). On an upright phone the normal view is framed on the roads (homeView).
  // Bounds keep the map on screen. Text and the vignette stay on the fixed camera.
  setupCamera() {
    const cam = this.cameras.main;
    if (!W3.on) cam.setBackgroundColor('#0c1a0e');
    const corners = [proj(0, 0), proj(MAP_C, 0), proj(0, MAP_R), proj(MAP_C, MAP_R)];
    const minX = Math.min(...corners.map((q) => q.sx)) - 90,
      maxX = Math.max(...corners.map((q) => q.sx)) + 90;
    const minY = Math.min(...corners.map((q) => q.sy)) - 90,
      maxY = Math.max(...corners.map((q) => q.sy)) + 90;
    this.camBox = { minX, minY, maxX, maxY };
    this.setCamLimits();
    this.camBack = null;
    this.panState = null;
    this.camGoal = this.camGlide = this.camTrip = null;
    this.input.on('pointerup', (p, over) => this.onPointerUp(p, over));
    this.input.on('wheel', (p, over, dx, dy) => this.zoomAt(p.x, p.y, dy < 0 ? 1.12 : 1 / 1.12));
    this.input.keyboard.on('keydown-EQUALS', () => this.zoomAt((LW / 2) * PX, (LH / 2) * PX, 1.2));
    this.input.keyboard.on('keydown-MINUS', () => this.zoomAt((LW / 2) * PX, (LH / 2) * PX, 1 / 1.2));
    this.input.keyboard.on('keydown-NUMPAD_ADD', () => this.zoomAt((LW / 2) * PX, (LH / 2) * PX, 1.2));
    this.input.keyboard.on('keydown-NUMPAD_SUBTRACT', () => this.zoomAt((LW / 2) * PX, (LH / 2) * PX, 1 / 1.2));
    this.arrowKeys = this.input.keyboard.createCursorKeys();
    this.input.keyboard.on('keydown-F', () => this.resetView(true));
    this.resetView();
  },
  // How far the zoom goes. On an upright phone: out to the whole island, in to where a tile is wider than a thumb.
  setCamLimits() {
    const b = this.camBox;
    this.camLimits = { min: (fitsRoad() ? LW / (b.maxX - b.minX - 120) : 0.7) * PX, max: 2.2 * PX };
  },
  // The part of the screen that bars and panels cover in a tall window: { t, b }, logical px from the top and the bottom.
  viewPad() {
    const p = this.tp;
    return { t: HUD_H, b: UPRIGHT && p && p.tower ? p.H + 12 : LH - this.dock.y };
  },
  // The normal view: { x, y, z }, z as a zoom of 1 at this screen scale. A tall window shows every road from gate to keep.
  homeView() {
    const m = proj(MAP_C / 2, MAP_R / 2);
    if (!fitsRoad()) return { x: m.sx, y: m.sy, z: 1 };
    let x0 = 1e9,
      x1 = -1e9,
      y0 = 1e9,
      y1 = -1e9;
    for (const l of this.path.lanes || [this.path])
      for (const q of l.points) {
        const p = proj(q.x, q.y);
        x0 = Math.min(x0, p.sx - 46);
        x1 = Math.max(x1, p.sx + 46);
        y0 = Math.min(y0, p.sy - 110); // the keep and the gate are tall
        y1 = Math.max(y1, p.sy + 40);
      }
    const free = LH - HUD_H - (LH - this.dock.y),
      z = Math.min(1.2, (LW - 8) / (x1 - x0), free / (y1 - y0));
    return this.keepView((x0 + x1) / 2, (y0 + y1) / 2 - (HUD_H + free / 2 + 44 - LH / 2) / z, z); // 44: the forecast lies over the top;
  },
  // The nearest allowed middle of an upright view: the island fills the free part of the screen, or lies whole inside it.
  keepView(x, y, z) {
    const b = this.camBox,
      pad = this.viewPad(),
      edge = 60, // of the box's 90 px of sea
      axis = (v, lo, hi, before, after) =>
        Phaser.Math.Clamp(v, Math.min(lo + before / z, hi - after / z), Math.max(lo + before / z, hi - after / z));
    // The middle of the free part stays over the island: it is a diamond, so the corners of its box are only sea.
    const mid = (pad.t - pad.b) / 2 / z,
      q = unproj(x, y + mid),
      p = proj(Phaser.Math.Clamp(q.x, 1, MAP_C - 1), Phaser.Math.Clamp(q.y, 1, MAP_R - 1));
    x = p.sx;
    y = p.sy - mid;
    return {
      x: axis(x, b.minX + edge, b.maxX - edge, LW / 2, LW / 2),
      y: axis(y, b.minY + edge / 2, b.maxY - edge * 1.5, LH / 2 - pad.t, LH / 2 - pad.b),
      z,
    };
  },
  // Upright: a tower that was picked glides out from under its panel, and the view goes back when the panel closes.
  showAbovePanel(t) {
    const cam = this.cameras.main,
      now = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, z: cam.zoom / PX };
    if (!t) {
      const v = this.camBack || this.keepView(now.x, now.y, now.z);
      this.camBack = null;
      this.camGlideTo(v, 300);
      return;
    }
    if (!this.camBack) this.camBack = now;
    const p = proj(t.x, t.y),
      pad = this.viewPad(),
      x = LW / 2 + (p.sx - now.x) * now.z,
      y = LH / 2 + (p.sy - now.y) * now.z,
      low = LH - pad.b;
    if (x > 50 && x < LW - 50 && y > pad.t + 90 * now.z && y < low - 24) return;
    const mid = (pad.t + low) / 2 + 30 * now.z; // its foot a little under the middle: a tower is tall
    this.camGlideTo(this.keepView(p.sx, p.sy - (mid - LH / 2) / now.z, now.z), 300);
  },

  // A narrow wide window (an iPad, a phone on its side): where the panel of a tower finds no place beside it, the view glides
  // sideways until it does. x: where the tower stands now, k: the scale of the view. Returns how far the tower moves, logical px.
  roomBeside(x, k) {
    const need = 10 + TP.W + 14 + 30 * k; // left of the tower: edge, panel, gap, half a tower
    const cam = this.cameras.main,
      b = this.camBox;
    if (!b || !cam.worldView || this.camGoal || x >= need || LW - x >= need + 200 * k) return 0;
    const now = { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, z: cam.zoom / PX },
      room = (now.x - LW / 2 / now.z - b.minX) * now.z; // up to the edge of the map
    if (need - x > room) return 0;
    if (!this.camBack) this.camBack = now;
    this.camGlideTo({ x: now.x - (need - x) / now.z, y: now.y, z: now.z }, 300);
    return need - x;
  },
  // The panel is closed: back to where the view was, unless a hand has moved it since.
  camReturn() {
    if (UPRIGHT || !this.camBack) return;
    this.camGlideTo(this.camBack, 300);
    this.camBack = null;
  },

  // Keeps the map on screen: the view stays inside its box, and is centred on an axis where the box is smaller.
  clampView() {
    const cam = this.cameras.main,
      b = this.camBox;
    if (!b) return;
    if (fitsRoad()) {
      const v = this.keepView(cam.scrollX + cam.width / 2, cam.scrollY + cam.height / 2, cam.zoom / PX);
      cam.centerOn(v.x, v.y);
      return;
    }
    const axis = (scroll, size, lo, hi) => {
      const half = size / cam.zoom / 2,
        mid = scroll + size / 2;
      return (lo + half > hi - half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, mid))) - size / 2;
    };
    cam.scrollX = axis(cam.scrollX, cam.width, b.minX, b.maxX);
    cam.scrollY = axis(cam.scrollY, cam.height, b.minY, b.maxY);
  },

  // Zoom by factor toward the screen position (sx, sy). It eases there (stepCamera), keeping the ground under that position.
  zoomAt(sx, sy, factor) {
    if (this.settingsOpen || !this.camLimits || this.uiBusy()) return;
    const cam = this.cameras.main,
      from = this.camGoal ? this.camGoal.z : cam.zoom;
    this.camTrip = this.camBack = null;
    this.camGoal = { z: Phaser.Math.Clamp(from * factor, this.camLimits.min, this.camLimits.max), sx, sy };
    if (this.reduced()) {
      this.zoomTo(this.camGoal.z, sx, sy);
      this.camGoal = null;
    }
  },
  zoomTo(z, sx, sy) {
    const cam = this.cameras.main,
      before = cam.getWorldPoint(sx, sy),
      x = before.x,
      y = before.y;
    cam.setZoom(z);
    cam.preRender();
    const after = cam.getWorldPoint(sx, sy);
    cam.scrollX += x - after.x;
    cam.scrollY += y - after.y;
    this.clampView();
  },

  // Travels to a map point (tiles). zoom: 1 is the normal view, left out keeps the zoom. Any hand on the camera ends the trip.
  camFlyTo(x, y, zoom = 0, ms = 700) {
    const cam = this.cameras.main,
      p = proj(x, y),
      z = zoom ? Phaser.Math.Clamp(zoom * PX, this.camLimits.min, this.camLimits.max) : cam.zoom;
    const to = { x: p.sx, y: p.sy, z: z / PX };
    this.camGlideTo(fitsRoad() ? this.keepView(to.x, to.y, to.z) : to, ms);
  },
  // The same to a view { x, y, z } on the 2D map plane.
  camGlideTo(v, ms) {
    const cam = this.cameras.main;
    this.camGoal = this.camGlide = null;
    this.camTrip = {
      t: 0,
      ms: this.reduced() ? 1 : Math.max(1, ms),
      x0: cam.scrollX + cam.width / 2,
      y0: cam.scrollY + cam.height / 2,
      x1: v.x,
      y1: v.y,
      z0: cam.zoom,
      z1: v.z * PX,
    };
  },

  resetView(glide = false) {
    const cam = this.cameras.main;
    const v = this.homeView();
    if (glide) {
      this.camBack = null;
      this.camGlideTo(v, 520);
      return;
    }
    this.camGoal = this.camGlide = this.camTrip = null;
    cam.setZoom(v.z * PX);
    cam.centerOn(v.x, v.y);
  },

  // One frame of camera motion, in real time.
  stepCamera(delta) {
    const cam = this.cameras.main,
      dt = Math.min(60, delta) / 1000,
      g = this.camGoal,
      v = this.camGlide,
      t = this.camTrip;
    if (g) {
      const near = Math.abs(cam.zoom / g.z - 1) < 0.002;
      this.zoomTo(near ? g.z : cam.zoom * Math.pow(g.z / cam.zoom, 1 - Math.exp(-15 * dt)), g.sx, g.sy);
      if (near) this.camGoal = null;
    }
    if (v) {
      cam.scrollX -= v.x * dt;
      cam.scrollY -= v.y * dt;
      this.clampView();
      const k = Math.exp(-6 * dt);
      v.x *= k;
      v.y *= k;
      if (Math.hypot(v.x, v.y) < 6) this.camGlide = null;
    }
    if (t) {
      t.t = Math.min(1, t.t + delta / t.ms);
      const k = t.t < 0.5 ? 4 * t.t ** 3 : 1 - Math.pow(-2 * t.t + 2, 3) / 2;
      cam.setZoom(t.z0 * Math.pow(t.z1 / t.z0, k));
      cam.centerOn(t.x0 + (t.x1 - t.x0) * k, t.y0 + (t.y1 - t.y0) * k);
      if (!fitsRoad()) this.clampView(); // upright the goal itself is a place that is allowed
      if (t.t >= 1) this.camTrip = null;
    }
  },

  // Screen point to world point through the camera (identity when there is no camera, as in the simulations).
  worldPoint(p) {
    const cam = this.cameras && this.cameras.main;
    return cam ? cam.getWorldPoint(p.x, p.y) : { x: p.x, y: p.y };
  },

  // Arrow keys pan the camera (real time, so it works while paused); +/- zoom is bound in setupCamera.
  keyPan(delta) {
    if (!this.arrowKeys || !this.camLimits) return;
    this.stepCamera(delta);
    if (this.keyTile || this.building || this.aimingAt() || this.uiBusy()) return; // the arrows move the tile cursor (placement.js)
    const k = this.arrowKeys;
    const dx = (k.left.isDown ? -1 : 0) + (k.right.isDown ? 1 : 0);
    const dy = (k.up.isDown ? -1 : 0) + (k.down.isDown ? 1 : 0);
    if (!dx && !dy) return;
    this.camTrip = null;
    const cam = this.cameras.main;
    const step = (420 * delta) / 1000 / cam.zoom;
    cam.scrollX += dx * step;
    cam.scrollY += dy * step;
    this.clampView();
  },
});
