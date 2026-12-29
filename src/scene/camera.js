// Camera setup, zoom, pan and screen-to-world conversion.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // Pan and zoom: the wheel zooms toward the cursor, dragging the ground (or the middle button) pans, = and - zoom, F resets.
  // Every move glides: zoom eases to its goal, a dragged view coasts to a stop, and camFlyTo travels to a place.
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
    this.camLimits = { min: 0.7 * PX, max: 2.2 * PX };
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

  // Keeps the map on screen: the view stays inside its box, and is centred on an axis where the box is smaller.
  clampView() {
    const cam = this.cameras.main,
      b = this.camBox;
    if (!b) return;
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
    this.camTrip = null;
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
    this.camGoal = this.camGlide = null;
    this.camTrip = {
      t: 0,
      ms: this.reduced() ? 1 : Math.max(1, ms),
      x0: cam.scrollX + cam.width / 2,
      y0: cam.scrollY + cam.height / 2,
      x1: p.sx,
      y1: p.sy,
      z0: cam.zoom,
      z1: z,
    };
  },

  resetView(glide = false) {
    const cam = this.cameras.main;
    if (glide) {
      this.camFlyTo(MAP_C / 2, MAP_R / 2, 1, 520);
      return;
    }
    this.camGoal = this.camGlide = this.camTrip = null;
    cam.setZoom(PX);
    const m = proj(MAP_C / 2, MAP_R / 2);
    cam.centerOn(m.sx, m.sy);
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
      this.clampView();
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
