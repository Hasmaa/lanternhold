// Terrain, backdrop, seasons, grass, water tiles, forests, rocks, props and ambient life.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

Object.assign(IsoGame.prototype, {
  // ---------- static art ----------
  // Everything that does not move is drawn once here, then baked into one texture (bakeGround), so the
  // lawn, path, water and bevels cost a single textured quad per frame. Redrawn when the season changes.
  // Layered: a dusk sky warmed by the season's sun, two rows of far hills, and a haze band at the horizon.
  // Only the area around the board is visible, so the hills sit above and beside the diamond. Repainted per season.
  drawBackdrop() {
    if (W3.on) return;
    if (!this.backdropGfx) this.backdropGfx = this.add.graphics().setDepth(-200);
    const g = this.backdropGfx.clear();
    const pal = this.pal || SEASON_PAL[0];
    const sky = mixHex(0x1c3a22, pal.sun, 0.14),
      low = mixHex(0x0c1a0e, pal.grade, 0.04);
    g.fillGradientStyle(sky, sky, low, low, 1);
    g.fillRect(-1200, -1200, LW + 2400, 640 + 2400);
    // Far hills: a sine-sum ridge, back row lighter and hazier, front row darker.
    const ridge = (base, amp, seed) => {
      const pts = [{ sx: -200, sy: 700 }];
      for (let x = -200; x <= LW + 200; x += 30) {
        const y = base + amp * (Math.sin(x * 0.011 + seed) * 0.6 + Math.sin(x * 0.027 + seed * 2.3) * 0.4);
        pts.push({ sx: x, sy: y });
      }
      pts.push({ sx: LW + 200, sy: 700 });
      return pts;
    };
    g.fillStyle(mixHex(0x2c5236, pal.sun, 0.3), 0.55).fillPoints(ridge(40, 22, 1.3), true);
    g.fillStyle(mixHex(0x1c3e26, pal.sun, 0.12), 0.85).fillPoints(ridge(78, 16, 4.1), true);
    // Horizon haze: a soft warm band right above the front ridge.
    g.fillStyle(pal.sun, 0.1).fillRect(-200, 30, LW + 400, 60);
    this.drawLightPool(pal);
  },

  // A diorama light: a warm pool centred on the board, falling into a dark vignette around it. Both sit under
  // the ground layer, so only the surroundings show them. Textures are made once from canvas gradients.
  drawLightPool(pal) {
    if (!this.textures || typeof this.textures.createCanvas !== 'function' || typeof Phaser === 'undefined') return;
    if (!this.textures.exists('pool_spot')) {
      const radial = (key, stops) => {
        const tex = this.textures.createCanvas(key, 256, 256);
        const cx = tex.getContext();
        const grd = cx.createRadialGradient(128, 128, 0, 128, 128, 128);
        stops.forEach(([o, col]) => grd.addColorStop(o, col));
        cx.fillStyle = grd;
        cx.fillRect(0, 0, 256, 256);
        tex.refresh();
      };
      radial('pool_spot', [
        [0, 'rgba(255,255,255,1)'],
        [0.55, 'rgba(255,255,255,0.45)'],
        [1, 'rgba(255,255,255,0)'],
      ]);
      radial('pool_dark', [
        [0, 'rgba(0,0,0,0)'],
        [0.6, 'rgba(0,0,0,0)'],
        [1, 'rgba(0,0,0,0.6)'],
      ]);
    }
    const cx = projX(MAP_C / 2, MAP_R / 2),
      cy = projY(MAP_C / 2, MAP_R / 2);
    if (!this.poolDark) {
      this.poolDark = this.add.image(cx, cy, 'pool_dark').setDepth(-199).setDisplaySize(1500, 880);
      this.poolSpot = this.add.image(cx, cy, 'pool_spot').setDepth(-198).setDisplaySize(1000, 560);
      this.poolSpot.setBlendMode(Phaser.BlendModes.ADD);
    }
    this.poolSpot.setTint(mixHex(pal.sun, 0xffffff, 0.3)).setAlpha(0.22);
  },

  // Sets the season palette. The sun, tint and shadow colours follow it.
  // The WEATHER key (clear, rain, fog, wind, storm, snow, heat) for the current weather object.
  weatherKey() {
    return Object.keys(WEATHER).find((k) => WEATHER[k] === this.weather) || 'clear';
  },

  setSeason(wave) {
    this.season = seasonFor(wave, this.seasonBase || 0);
    this.pal = SEASON_PAL[this.season];
  },

  // Repaints the season-dependent light layers (the golden sun wash and the base grade).
  // The wash runs diagonally: strongest at the upper left where the sun is, falling off to the lower right,
  // which matches the shadows thrown to the lower right.
  paintSeasonTint() {
    if (this.sunGfx) {
      const mid = mixHex(this.pal.sun, 0x0a1a10, 0.5);
      this.sunGfx
        .clear()
        .fillGradientStyle(this.pal.sun, mid, mid, 0x0a1a10, this.pal.sunA)
        .fillRect(-1200, -1200, LW + 2400, 640 + 2400);
    }
    if (this.warmGfx) {
      this.warmGfx
        .clear()
        .fillStyle(this.pal.grade, this.pal.gradeA)
        .fillRect(-1200, -1200, LW + 2400, PANEL_Y + 2400);
    }
  },

  redrawMap() {
    if (W3.on) {
      W3.dirty.map = true;
      return;
    } // the live 3D terrain rebuilds itself
    for (const o of this.mapObjs) o.destroy();
    this.mapObjs = [];
    if (!this.pal) this.setSeason(this.wave || 0);
    const pal = this.pal;
    this.shoreEdges = [];
    this.waterAnim = [];
    this.grassTufts = [];
    this.flowerLive = [];
    const bake = typeof this.add.renderTexture === 'function' && typeof this.make.graphics === 'function';
    const ground = bake ? this.make.graphics({ add: false }) : this.add.graphics().setDepth(-100);

    // Side faces of the whole map, so the board has thickness.
    const slab = 12;
    for (let r = 0; r < MAP_R; r++) {
      const a = proj(0, r),
        b = proj(0, r + 1);
      ground
        .fillStyle(0x4a3524, 1)
        .fillPoints(pts([a, b, { sx: b.sx, sy: b.sy + slab }, { sx: a.sx, sy: a.sy + slab }]), true);
    }
    for (let c = 0; c < MAP_C; c++) {
      const a = proj(c, MAP_R),
        b = proj(c + 1, MAP_R);
      ground
        .fillStyle(0x5c4129, 1)
        .fillPoints(pts([a, b, { sx: b.sx, sy: b.sy + slab }, { sx: a.sx, sy: a.sy + slab }]), true);
    }

    for (let r = 0; r < MAP_R; r++) {
      for (let c = 0; c < MAP_C; c++) {
        const key = c + ',' + r;
        const owned = this.owned.has(key);
        if (BLOCKS[key] === 'water') this.drawWaterTile(ground, c, r);
        else if (BLOCKS[key]) {
          this.tileFace(ground, c, r, pal.grassA, pal.grassB);
          if (BLOCKS[key] === 'forest') this.forestFloor(ground, c, r);
        } else if (this.path.cells.has(key)) this.drawDirt(ground, c, r);
        else if (RUINS.has(key)) this.drawRuin(ground, c, r);
        else {
          this.drawGrass(ground, c, r);
          this.drawProp(ground, c, r);
        }
        if (!owned && BLOCKS[key] !== 'water') {
          const quad = pts([proj(c, r), proj(c + 1, r), proj(c + 1, r + 1), proj(c, r + 1)]);
          ground.fillStyle(0x0a140a, 0.42).fillPoints(quad, true);
        }
      }
    }
    // Second pass, so the edge lines are not covered by the tile drawn after them: a dark bevel on the
    // owned-land edge, and a darker rim where the path meets grass.
    for (let r = 0; r < MAP_R; r++) {
      for (let c = 0; c < MAP_C; c++) {
        const key = c + ',' + r;
        for (let s = 0; s < 4; s++) {
          const nc = c + EDGE_NB[s][0],
            nr = r + EDGE_NB[s][1];
          if (nc < 0 || nc >= MAP_C || nr < 0 || nr >= MAP_R) continue;
          const nk = nc + ',' + nr;
          const [a, b] = this.tileEdge(c, r, s);
          if (this.owned.has(key) && !this.owned.has(nk)) {
            ground.lineStyle(3, 0x2a1a0c, 0.55).lineBetween(a.sx, a.sy, b.sx, b.sy);
          } else if (this.path.cells.has(key) && !this.path.cells.has(nk) && BLOCKS[nk] !== 'water') {
            ground.lineStyle(2.5, pal.pathRim, 0.4).lineBetween(a.sx, a.sy, b.sx, b.sy);
          }
          // Soft transition: where lawn meets the path, worn-dirt dabs spill a little onto the grass side.
          if (this.path.cells.has(nk) && !this.path.cells.has(key) && !BLOCKS[key] && !RUINS.has(key)) {
            const inward = proj(c + 0.5, r + 0.5),
              mx = (a.sx + b.sx) / 2,
              my = (a.sy + b.sy) / 2;
            for (let k = 0; k < 4; k++) {
              const t = 0.15 + k * 0.23 + (hash(c, r, 940 + k) - 0.5) * 0.08;
              const x = a.sx + (b.sx - a.sx) * t + (inward.sx - mx) * 0.2,
                y = a.sy + (b.sy - a.sy) * t + (inward.sy - my) * 0.2;
              ground.fillStyle(mixHex(pal.grassB, pal.path, 0.45), 0.5).fillEllipse(x, y, 7, 2.6);
            }
          }
          // Depth edge: a dark band on the water side of each shore, so the bank reads as a drop-off.
          if (BLOCKS[key] === 'water' && BLOCKS[nk] !== 'water') {
            ground.lineStyle(3, 0x0a2a3e, 0.35).lineBetween(a.sx, a.sy, b.sx, b.sy);
          }
        }
      }
    }
    this.layoutGrassTufts(ground);
    this.buildLife();
    this.bakeGround(ground, bake);
    for (const key of Object.keys(BLOCKS)) {
      const [c, r] = key.split(',').map(Number);
      if (BLOCKS[key] === 'rock') this.mapObjs.push(this.buildProp('rock', c, r)); // [3D PROPS] tagged for refreshProps3D
      if (BLOCKS[key] === 'forest') this.mapObjs.push(this.buildProp('forest', c, r));
    }
  },

  // Draws the static terrain into one render texture at device resolution, then frees the graphics.
  bakeGround(ground, bake) {
    if (!bake) {
      this.mapObjs.push(ground);
      return;
    }
    const rt = this.add
      .renderTexture(0, 0, LW * PX, LH * PX)
      .setOrigin(0, 0)
      .setScale(1 / PX)
      .setDepth(-100);
    ground.setScale(PX);
    rt.draw(ground);
    ground.destroy();
    this.mapObjs.push(rt);
  },

  // The two corners of a tile's edge on side s (0 top-right, 1 bottom-right, 2 bottom-left, 3 top-left).
  tileEdge(c, r, s) {
    const a = [
      [c, r],
      [c + 1, r],
      [c + 1, r + 1],
      [c, r + 1],
    ][s];
    const b = [
      [c + 1, r],
      [c + 1, r + 1],
      [c, r + 1],
      [c, r],
    ][s];
    return [proj(a[0], a[1]), proj(b[0], b[1])];
  },

  // A soft shadow blob, thrown to the lower right (the light comes from the upper left).
  shadowBlob(g, X, Y, rx, ry, a) {
    g.fillStyle(this.pal.shadow, (a * this.pal.shadowA) / 0.3).fillEllipse(X, Y, rx * 2, ry * 2);
  },

  // A tile's top face. The half facing the light (top-left) is lit, the other half is in shade.
  tileFace(g, c, r, fill, edge) {
    const quad = pts([proj(c, r), proj(c + 1, r), proj(c + 1, r + 1), proj(c, r + 1)]);
    g.fillStyle(fill, 1).fillPoints(quad, true);
    g.fillStyle(shade(fill, 0.09), 0.7).fillPoints(pts([proj(c, r), proj(c + 1, r), proj(c, r + 1)]), true);
    g.fillStyle(shade(fill, -0.08), 0.6).fillPoints(pts([proj(c + 1, r), proj(c + 1, r + 1), proj(c, r + 1)]), true);
    g.lineStyle(1, edge, 0.35).strokePoints(quad, true);
    return quad;
  },

  // Lawn tile: a per-tile hue shift, lighter and darker clumps, snow dust in winter, blades and flowers.
  drawGrass(g, c, r) {
    const pal = this.pal;
    const base = shade(
      (c + r) % 2 === 0 ? pal.grassA : pal.grassB,
      (hash(c, r, 20) - 0.5) * 0.1 + (valueNoise(c, r) - 0.5) * 0.14,
    );
    this.tileFace(g, c, r, base, pal.clumpDark);
    const p = proj(c + 0.5, r + 0.5);
    for (let k = 0; k < 3; k++) {
      // soft colour clumps
      g.fillStyle(hash(c, r, 30 + k) > 0.5 ? pal.clumpLight : pal.clumpDark, 0.22).fillEllipse(
        p.sx + (hash(c, r, 31 + k) - 0.5) * 28,
        p.sy + (hash(c, r, 34 + k) - 0.5) * 9,
        12 + hash(c, r, 37 + k) * 10,
        5 + hash(c, r, 38 + k) * 3,
      );
    }
    if (pal.snow) {
      // snow dusting: a few white specks on the lawn
      g.fillStyle(pal.dust, 0.85);
      for (let k = 0; k < 4; k++)
        g.fillCircle(
          p.sx + (hash(c, r, 80 + k) - 0.5) * 36,
          p.sy + (hash(c, r, 85 + k) - 0.5) * 13,
          1 + hash(c, r, 90 + k) * 0.8,
        );
    }
    // Grass tufts: short dark blades with a light tip. They are recorded here and drawn by layoutGrassTufts:
    // the ones nearest the trees sway live in the wind (drawGrassSway), the rest are baked.
    const tufts = 2 + Math.floor(hash(c, r, 33) * 3.6); // 2 to 5 tufts per tile (denser lawn; only the nearest sway live)
    for (let k = 0; k < tufts; k++) {
      const x = p.sx + (hash(c, r, 40 + k) - 0.5) * 34,
        y = p.sy + (hash(c, r, 50 + k) - 0.5) * 14;
      const lean = (hash(c, r, 60 + k) - 0.5) * 3;
      if (this.grassTufts)
        this.grassTufts.push({
          x,
          y,
          lean,
          c,
          r,
          ph: hash(c, r, 120 + k) * 6.28,
          dark: shade(pal.clumpDark, -0.25),
          light: pal.clumpLight,
        });
      else this.drawTuft(g, { x, y, lean, dark: shade(pal.clumpDark, -0.25), light: pal.clumpLight }, 0);
    }
    // Soil showing through the turf: a worn patch on about one tile in four (not under snow), and a few dark specks.
    if (!pal.snow && hash(c, r, 100) < 0.28) {
      const sx = p.sx + (hash(c, r, 101) - 0.5) * 16,
        sy = p.sy + (hash(c, r, 102) - 0.5) * 5;
      g.fillStyle(mixHex(pal.clumpDark, 0x6a4a2a, 0.55), 0.3).fillEllipse(
        sx,
        sy,
        12 + hash(c, r, 103) * 8,
        4 + hash(c, r, 104) * 2,
      );
      g.fillStyle(0x4a3018, 0.22).fillEllipse(sx + 4, sy + 1, 5, 2);
    }
    for (let k = 0; k < 2; k++) {
      g.fillStyle(shade(pal.clumpDark, -0.45), 0.4).fillCircle(
        p.sx + (hash(c, r, 95 + k) - 0.5) * 36,
        p.sy + (hash(c, r, 97 + k) - 0.5) * 13,
        0.7 + hash(c, r, 99 + k) * 0.5,
      );
    }
    // A small stone on about one tile in nine, lit on its upper-left.
    if (hash(c, r, 105) < 0.11) {
      const px = p.sx + (hash(c, r, 106) - 0.5) * 24,
        py = p.sy + (hash(c, r, 107) - 0.5) * 8,
        rr = 1.5 + hash(c, r, 108) * 1.2;
      g.fillStyle(pal.clumpDark, 0.5).fillEllipse(px + 0.6, py + 0.9, rr * 2.2, rr * 1.1);
      g.fillStyle(shade(0x8a8f9c, (hash(c, r, 109) - 0.5) * 0.2), 1).fillEllipse(px, py, rr * 2, rr * 1.3);
      g.fillStyle(0xe8ecf2, 0.6).fillCircle(px - rr * 0.3, py - rr * 0.4, rr * 0.4);
    }
    // Occasional flower (none under snow).
    if (!pal.snow && hash(c, r, 70) > 0.82) {
      const fx = p.sx + (hash(c, r, 71) - 0.5) * 26,
        fy = p.sy + (hash(c, r, 72) - 0.5) * 10;
      const col = [0xffffff, 0xffe066, 0xf08cc0][Math.floor(hash(c, r, 73) * 3)];
      const f = { x: fx, y: fy, col, ph: hash(c, r, 130) * 6.28 };
      // Flowers nod in the wind too: recorded here and drawn live by drawGrassSway (or baked when no list is open).
      if (this.grassTufts) this.flowerLive.push(f);
      else this.drawFlower(g, f, 0);
    }
  },

  // One grass tuft: two blades and a light tip. sw shifts the tips sideways (0 when baked).
  drawTuft(g, t, sw) {
    const x = t.x,
      y = t.y,
      l = t.lean;
    g.lineStyle(1.3, t.dark, 0.95)
      .lineBetween(x, y, x + l - 1 + sw * 0.8, y - 4.5)
      .lineBetween(x, y, x + l + 1.5 + sw, y - 5.5);
    g.fillStyle(t.light, 0.9).fillCircle(x + l + sw, y - 5, 0.8);
  },

  // Splits the recorded tufts: the GRASS_SWAY_MAX nearest the forests (wind is most visible there) stay live,
  // the rest are drawn into the static ground graphics g before it is baked.
  layoutGrassTufts(g) {
    const list = this.grassTufts || [];
    const forests = [];
    for (const key of Object.keys(BLOCKS)) if (BLOCKS[key] === 'forest') forests.push(key.split(',').map(Number));
    const scored = list
      .map((t) => {
        let near = 99;
        for (const [fc, fr] of forests) near = Math.min(near, Math.abs(fc - t.c) + Math.abs(fr - t.r));
        return { t, near };
      })
      .sort((a, b) => a.near - b.near);
    this.grassLive = [];
    scored.forEach((s, i) => {
      if (i < GRASS_SWAY_MAX) this.grassLive.push(s.t);
      else this.drawTuft(g, s.t, 0);
    });
    this.grassTufts = null;
  },

  // Live grass, drawn each frame with the same wind as the trees: calm is a slight idle sway, wind more, storm most.
  drawGrassSway(time) {
    if (!this.grassGfx) this.grassGfx = this.add.graphics().setDepth(-95);
    const g = this.grassGfx.clear();
    const k = this.weather ? this.weather.kind : null;
    const amp = k === 'storm' ? 0.24 : k === 'wind' ? 0.14 : 0.03;
    const gust = 0.6 + 0.4 * Math.sin(time * 0.35);
    for (const t of this.grassLive || []) {
      const sw = 3 * 5.5 * amp * gust * Math.sin(time * 2.2 + t.ph) + this.cursorNudge(t, t.x, t.y, 48, 10); // tip shift in px, like a tree's lean
      this.drawTuft(g, t, sw);
    }
    for (const f of this.flowerLive || []) {
      const sw = 2.5 * amp * gust * Math.sin(time * 2 + f.ph) * 4;
      const nudge = this.cursorNudge(f, f.x, f.y, 44, 7); // flowers bow a little further than blades
      this.drawFlower(g, f, sw + nudge);
    }
    this.drawPuddles(g, time);
  },

  // One wildflower: five petals and a yellow centre. sw moves it sideways (0 when baked).
  drawFlower(g, f, sw) {
    const fx = f.x + sw,
      fy = f.y;
    g.fillStyle(f.col, 1);
    for (let i = 0; i < 5; i++) g.fillCircle(fx + Math.cos(i * 1.257) * 1.8, fy + Math.sin(i * 1.257) * 1.2, 1.1);
    g.fillStyle(0xffb020, 1).fillCircle(fx, fy, 0.9);
  },

  // Rain puddles: a few owned lawn tiles get a puddle in buildLife(); in rain or storm they shimmer.
  drawPuddles(g, time) {
    const k = this.weather ? this.weather.kind : null;
    if (!this.puddles || (k !== 'rain' && k !== 'storm')) return;
    for (const pd of this.puddles) {
      const sh = 0.5 + 0.5 * Math.sin(time * 3 + pd.ph);
      g.fillStyle(0x4f7f9c, 0.35).fillEllipse(pd.x, pd.y, 16, 6);
      g.fillStyle(0xdff4ff, 0.2 + 0.35 * sh).fillEllipse(pd.x - 2, pd.y - 1, 7, 2.2);
      g.fillStyle(0xffffff, 0.25 * sh).fillCircle(pd.x + 3 * Math.sin(time * 1.3 + pd.ph), pd.y + 0.5, 0.9);
    }
  },

  // Up to 10 puddle spots on owned plain lawn, chosen by hash so they stay put for a map.
  buildLife() {
    this.puddles = [];
    for (const key of this.owned) {
      if (this.puddles.length >= 10) break;
      if (BLOCKS[key] || this.path.cells.has(key) || RUINS.has(key)) continue;
      const [c, r] = key.split(',').map(Number);
      if (hash(c, r, 410) > 0.09) continue;
      const p = proj(c + 0.5, r + 0.5);
      this.puddles.push({
        x: p.sx + (hash(c, r, 411) - 0.5) * 14,
        y: p.sy + (hash(c, r, 412) - 0.5) * 4,
        ph: hash(c, r, 413) * 6.28,
      });
    }
  },

  // Airborne life, capped: butterflies and birds in spring and summer, falling leaves in autumn.
  drawAirLife(time) {
    if (!this.lifeGfx) this.lifeGfx = this.add.graphics().setDepth(282);
    const g = this.lifeGfx.clear();
    const s = this.season;
    if (s === 3) {
      // autumn: 12 leaves, each falling on its own speed and drifting side to side
      for (let i = 0; i < 12; i++) {
        const y = 40 + ((hash(i, 2, 501) * 600 + time * (10 + hash(i, 1, 501) * 8)) % 560);
        const x = (hash(i, 3, 501) * LW + Math.sin(time * 0.9 + i * 1.7) * 16 + time * 4) % LW;
        g.fillStyle(i % 2 ? this.pal.leafC : this.pal.leafB, 0.9).fillEllipse(
          x,
          y,
          2 + 3.5 * Math.abs(Math.cos(time * 2 + i)),
          2.4,
        );
      }
    }
    if (s === 1 || s === 2) {
      for (let i = 0; i < 3; i++) {
        // butterflies: slow loops over the board, wings flapping
        const x = LW * (0.25 + 0.25 * i) + Math.sin(time * 0.4 + i * 2) * 110 + Math.cos(time * 0.23 + i) * 50;
        const y = 210 + i * 80 + Math.sin(time * 0.6 + i) * 40;
        const wh = 1.2 + 2.6 * Math.abs(Math.sin(time * 14 + i));
        const col = [0xffe066, 0xff8fb0, 0x9fd8ff][i];
        g.fillStyle(col, 0.95)
          .fillEllipse(x - 2, y, 3.6, wh)
          .fillEllipse(x + 2, y, 3.6, wh);
        g.lineStyle(1, 0x2a2a3a, 0.7).lineBetween(x, y - 1.5, x, y + 1.5);
      }
      for (let i = 0; i < 2; i++) {
        // birds: two gliding V shapes high above the board
        const x = ((time * 18 + i * 420) % (LW + 200)) - 100;
        const y = 56 + i * 20 + Math.sin(time * 1.2 + i) * 4;
        const flap = Math.sin(time * 7 + i) * 2.5;
        g.lineStyle(1.2, 0x2a2a3a, 0.7)
          .lineBetween(x - 5, y - flap, x, y)
          .lineBetween(x, y, x + 5, y - flap);
      }
    }
  },

  // Packed path of pebbles: a lit top and dark underside per stone, and two soft ruts.
  drawDirt(g, c, r) {
    const pal = this.pal;
    this.tileFace(g, c, r, shade(pal.path, (hash(c, r, 22) - 0.5) * 0.08), pal.pathRim);
    const p = proj(c + 0.5, r + 0.5);
    g.fillStyle(pal.pathStone, 0.35)
      .fillEllipse(p.sx - 6, p.sy - 1, 26, 5)
      .fillEllipse(p.sx + 6, p.sy + 1, 26, 5);
    for (let k = 0; k < 5; k++) {
      const x = p.sx + (hash(c, r, k + 40) - 0.5) * 32,
        y = p.sy + (hash(c, r, k + 50) - 0.5) * 12;
      const rx = 2 + hash(c, r, k) * 2;
      g.fillStyle(pal.pathRim, 0.55).fillEllipse(x + 0.6, y + 1.2, rx * 2, rx * 1.1);
      g.fillStyle(hash(c, r, k + 60) > 0.5 ? shade(pal.pathStone, 0.25) : pal.pathStone, 1).fillEllipse(
        x,
        y,
        rx * 2,
        rx * 1.2,
      );
      g.fillStyle(0xfff6e0, 0.6).fillCircle(x - rx * 0.3, y - rx * 0.3, 0.8);
    }
  },

  // A ruin without the 3D world: a square of stones, and a house with a coloured roof once it is repaired.
  drawRuin(g, c, r) {
    this.drawGrass(g, c, r);
    const p = proj(c + 0.5, r + 0.5),
      o = this.ruinAt(c, r);
    this.shadowBlob(g, p.sx + 4, p.sy + 3, 15, 6.5, 0.3);
    g.fillStyle(0x8c7f6c, 1).fillEllipse(p.sx, p.sy, 28, 14);
    if (!o || !o.level) {
      for (const [x, y, h] of [
        [-10, 0, 9],
        [-3, -4, 13],
        [5, -2, 6],
        [9, 2, 4],
      ])
        g.fillStyle(0xc9bb9e, 1).fillRect(p.sx + x - 2.5, p.sy + y - h, 5, h + 2);
      return;
    }
    g.fillStyle(0xd8c8a6, 1).fillRect(p.sx - 9, p.sy - 16, 18, 18);
    g.fillStyle(o.def.color, 1).fillTriangle(p.sx - 12, p.sy - 16, p.sx + 12, p.sy - 16, p.sx, p.sy - 28 - 5 * o.level);
  },

  // Static water: deep blue with a lighter half facing the light, then shallow bands running in from each shore.
  drawWaterTile(g, c, r) {
    const pal = this.pal;
    const quad = pts([proj(c, r), proj(c + 1, r), proj(c + 1, r + 1), proj(c, r + 1)]);
    g.fillStyle(pal.deep, 1).fillPoints(quad, true);
    g.fillStyle(pal.mid, 0.8).fillPoints(pts([proj(c, r), proj(c + 1, r), proj(c, r + 1)]), true);
    const mid = proj(c + 0.5, r + 0.5);
    for (let s = 0; s < 4; s++) {
      const nk = c + EDGE_NB[s][0] + ',' + (r + EDGE_NB[s][1]);
      if (BLOCKS[nk] === 'water') continue;
      const [a, b] = this.tileEdge(c, r, s);
      const inset = (p, k) => ({ sx: p.sx + (mid.sx - p.sx) * k, sy: p.sy + (mid.sy - p.sy) * k });
      g.fillStyle(pal.mid, 0.55).fillPoints([a, b, inset(b, 0.42), inset(a, 0.42)], true);
      g.fillStyle(pal.shallow, 0.6).fillPoints([a, b, inset(b, 0.2), inset(a, 0.2)], true);
      this.shoreEdges.push({ ax: a.sx, ay: a.sy, bx: b.sx, by: b.sy, ph: hash(c, r, s) * 6 });
    }
    // Lily pads on open water; reed stalks along a shore. Static, so they go into the bake.
    const h = (k) => hash(c, r, 800 + k);
    const shore = [0, 1, 2, 3].some((s) => BLOCKS[c + EDGE_NB[s][0] + ',' + (r + EDGE_NB[s][1])] !== 'water');
    if (!shore && h(0) < 0.2) {
      const lp = proj(c + 0.3 + h(1) * 0.4, r + 0.3 + h(2) * 0.4);
      g.fillStyle(0x3f8f4a, 0.95).fillEllipse(lp.sx, lp.sy, 9, 4.5);
      g.fillStyle(0x6fbf6a, 0.8).fillEllipse(lp.sx - 1, lp.sy - 0.5, 5, 2.4);
      g.fillStyle(pal.deep, 1).fillTriangle(lp.sx, lp.sy, lp.sx + 5, lp.sy - 1.4, lp.sx + 5, lp.sy + 1.4);
    }
    if (shore && h(3) < 0.5) {
      for (let s = 0; s < 4; s++) {
        if (BLOCKS[c + EDGE_NB[s][0] + ',' + (r + EDGE_NB[s][1])] === 'water') continue;
        const [a, b] = this.tileEdge(c, r, s);
        const q = {
          sx: (a.sx + b.sx) / 2 + (mid.sx - (a.sx + b.sx) / 2) * 0.3,
          sy: (a.sy + b.sy) / 2 + (mid.sy - (a.sy + b.sy) / 2) * 0.3,
        };
        for (let k = 0; k < 3; k++) {
          const bx = q.sx + (k - 1) * 2.5,
            tipX = bx + (h(4 + k) - 0.5) * 2,
            hgt = 7 + h(7 + k) * 4;
          g.lineStyle(1, 0x6b8a3a, 1).lineBetween(bx, q.sy, tipX, q.sy - hgt);
          if (k === 1) g.fillStyle(0x7a5230, 1).fillEllipse(tipX, q.sy - hgt + 1.2, 1.4, 3.4);
        }
      }
    }
    this.waterAnim.push({ c, r });
  },

  // Forest floor, baked under each forest tile: a darker leaf-litter patch and a few fallen leaves in season colours.
  forestFloor(g, c, r) {
    const pal = this.pal,
      p = proj(c + 0.5, r + 0.5);
    g.fillStyle(mixHex(pal.clumpDark, 0x3a2a14, 0.6), 0.35).fillEllipse(p.sx, p.sy + 2, 40, 14);
    for (let k = 0; k < 6; k++) {
      const x = p.sx + (hash(c, r, 900 + k) - 0.5) * 36,
        y = p.sy + (hash(c, r, 910 + k) - 0.5) * 12;
      g.fillStyle([pal.leafB, pal.leafA, pal.leafC][k % 3], 0.7).fillEllipse(x, y, 2.6, 1.4);
    }
  },

  // [3D PROPS] Registers a baked prop canvas as a texture once, and returns its key (null when not ready).
  propTex(key, e) {
    if (!e || !this.textures || typeof this.textures.addCanvas !== 'function') return null;
    if (!this.textures.exists(key)) this.textures.addCanvas(key, e.canvas);
    return this.textures.exists(key) ? key : null;
  },

  // [3D PROPS] A baked prop as an image anchored at (ox, oy) of its canvas, or null while not ready.
  prop3dImage(key, e, x, y, scale) {
    const k = this.propTex(key, e);
    return k ? this.add.image(x, y, k).setOrigin(e.ox, e.oy).setScale(scale) : null;
  },

  // [3D PROPS] Builds a tree or rock object for tile (c, r) and tags it, so refreshProps3D can rebuild it.
  buildProp(kind, c, r) {
    const o = kind === 'forest' ? this.drawForest(c, r) : this.drawRock(c, r);
    o.propKind = kind;
    o.propCR = [c, r];
    return o;
  },

  // [3D PROPS] Once prop_render.js has baked, rebuilds the trees and rocks already on the map in 3D (same tiles, same layout).
  refreshProps3D() {
    this.mapObjs = this.mapObjs.map((o) => {
      if (!o.propKind || o.prop3d) return o;
      o.destroy();
      return this.buildProp(o.propKind, o.propCR[0], o.propCR[1]);
    });
  },

  // Trees, cut and baked per tile with a cast shadow to the lower right. Winter pines have snow caps.
  drawForest(c, r) {
    const pal = this.pal;
    // Only the trees live here (the tile face is in the bake), so the per-frame redraw in swayForests stays small.
    const g = this.add.graphics().setDepth(c + r + 1.9);
    const p = proj(c + 0.5, r + 0.5);
    const species = TREE_SPECIES[this.season || 0];
    // Each tree: species, size, width, lean, trunk length and colour jitter, all from hash() on this tile.
    const mk = (k, dx, dy, s) => {
      const hv = (j) => hash(c, r, 700 + k * 16 + j);
      const sp = species[Math.floor(hv(0) * species.length)];
      const trunk =
        (7 + hv(1) * 5) *
        (sp === 'bare' ? 1.6 : sp === 'poplar' ? 0.8 : sp === 'birch' ? 1.25 : sp === 'oak' ? 0.75 : 1);
      return {
        dx: dx + (hv(2) - 0.5) * 3,
        dy: dy + (hv(3) - 0.5) * 2,
        s: s * (0.82 + hv(4) * 0.36),
        sp,
        lean: (hv(5) - 0.5) * 3,
        trunk,
        wide: 0.8 + hv(6) * 0.4,
        hue: hv(7),
        lit: hv(8),
        n: [hv(9), hv(10), hv(11), hv(12), hv(13), hv(14)],
        ph: hv(15) * 6.283,
      };
    };
    const slots = [
      [-9, 3, 1.0],
      [7, -2, 0.85],
      [0, 8, 0.9],
      [-1, -5, 0.7],
    ];
    const trees = [];
    slots.forEach(([dx, dy, s], i) => {
      if (i === 3 && hash(c, r, 760) < 0.35) return; // some forests are thinner
      trees.push(mk(i, dx, dy, s));
    });
    if (hash(c, r, 761) < 0.5) {
      // a smaller tree beside the big one
      const side = [
        [-17, 6, 0.5],
        [14, 6, 0.5],
        [13, 11, 0.45],
      ][Math.floor(hash(c, r, 762) * 3)];
      trees.push(mk(9, side[0], side[1], side[2]));
    }
    trees.sort((a, b) => a.dy - b.dy);
    // [3D PROPS] Each tree as a baked model image (prop_render.js), anchored at its trunk base; swayForests leans it.
    const sIdx = this.season || 0,
      made3d = [];
    let all3d = typeof PropRender !== 'undefined';
    for (const t of trees) {
      const e = all3d ? PropRender.tree(t.sp, sIdx) : null;
      const im = e
        ? this.prop3dImage(`p3d_tree_${sIdx}_${t.sp}`, e, p.sx + t.dx, p.sy + t.dy, t.s / PropRender.SPRITE.scale)
        : null;
      if (!im) {
        all3d = false;
        break;
      }
      t.img = im;
      made3d.push(im);
    }
    if (all3d) {
      g.destroy();
      const box = this.add.container(0, 0).setDepth(c + r + 1.9);
      box.add(made3d);
      box.forestTrees = trees;
      box.forestP = p;
      box.forestImgs = true;
      box.prop3d = true;
      return box;
    }
    for (const im of made3d) im.destroy(); // [3D PROPS] fallback: the 2D trees below
    for (const t of trees) t.img = null;
    for (const t of trees) this.drawTree(g, t, p.sx + t.dx, p.sy + t.dy);
    // Kept so swayForests() can redraw the trees each frame, swaying from their base.
    g.forestTrees = trees;
    g.forestP = p;
    return g;
  },

  // One tree of species t.sp, base at (x, y). Shadow is thrown to the lower right, as on every object.
  drawTree(g, t, x, y) {
    const pal = this.pal,
      s = t.s,
      sp = t.sp,
      n = t.n;
    const J = (col) => jitterHex(col, pal.grassA, t.hue, t.lit);
    const cx = x + t.lean + (t.sway || 0) * t.trunk * s,
      top = y - t.trunk * s;
    this.shadowBlob(g, x + 7 * s, y + 2, (sp === 'bush' ? 11 : 13) * s, 5 * s, 0.3);
    if (sp === 'bush') {
      // fat shrub: three lobes sitting on the ground
      const R = 6.5 * s * t.wide;
      g.fillStyle(shade(J(pal.leafA), -0.25), 1).fillEllipse(x, y - 2 * s, 22 * s * t.wide, 7 * s);
      g.fillStyle(J(pal.leafA), 1)
        .fillCircle(x - 6 * s, y - 6 * s, R)
        .fillCircle(x + 6 * s, y - 5 * s, R * 0.9)
        .fillCircle(x, y - 10 * s, R * 1.2);
      g.fillStyle(J(pal.leafB), 1).fillCircle(x - 2 * s, y - 12 * s, R * 0.7);
      g.fillStyle(pal.leafC, 0.7).fillCircle(x - 4 * s, y - 15 * s, 1.6 * s);
      return;
    }
    // Contact shadow where the trunk meets the ground, then the trunk: lit on the left, shaded on the right.
    g.fillStyle(pal.shadow, 0.35).fillEllipse(x + 0.5 * s, y + 0.6 * s, 7 * s, 2.4 * s);
    const bark = sp === 'bare' ? 0x4a3018 : sp === 'birch' ? 0xe9e4d4 : 0x5a3b1e;
    g.fillStyle(bark, 1).fillPoints(
      pts([
        { sx: x - 2 * s, sy: y },
        { sx: x + 2 * s, sy: y },
        { sx: cx + 1.3 * s, sy: top },
        { sx: cx - 1.3 * s, sy: top },
      ]),
      true,
    );
    g.fillStyle(shadeFace(bark), 1).fillPoints(
      pts([
        { sx: x + 0.7 * s, sy: y },
        { sx: x + 2 * s, sy: y },
        { sx: cx + 1.3 * s, sy: top },
        { sx: cx + 0.2 * s, sy: top },
      ]),
      true,
    );
    g.lineStyle(1.1 * s, sp === 'birch' ? 0x6a5a48 : 0x7a5530, 0.9).lineBetween(x - 1 * s, y, cx - 0.6 * s, top + 1);
    if (sp === 'birch')
      for (let k = 0; k < 3; k++)
        g.fillStyle(0x3a3028, 0.8).fillEllipse(x + (n[k] - 0.5) * 2 * s, y - (4 + k * 4) * s, 1.8 * s, 1 * s);
    if (sp === 'bare') {
      // dead tree: bare limbs, with a little snow in winter
      for (const [sd, hh, len] of [
        [-1, 0.3, 0.9],
        [1, 0.45, 1.0],
        [-1, 0.7, 0.6],
        [1, 0.15, 0.7],
      ]) {
        const by = top + hh * (y - top),
          ex = cx + sd * 9 * s * len * t.wide,
          ey = by - 7 * s * len;
        g.lineStyle(1.5 * s, 0x4a3018, 1).lineBetween(cx, by, ex, ey);
        if (pal.snow) g.lineStyle(1, 0xf4faff, 0.9).lineBetween(cx, by - 0.8, ex, ey - 0.8);
      }
      return;
    }
    if (sp === 'poplar') {
      // tall thin column, darker on the shaded right
      const W = 5.5 * s * t.wide;
      g.fillStyle(J(pal.leafA), 1).fillEllipse(cx, top - 12 * s, 2 * W, 32 * s);
      g.fillStyle(shade(J(pal.leafA), -0.18), 0.8).fillEllipse(cx + W * 0.45, top - 12 * s, W, 30 * s);
      g.fillStyle(pal.leafB, 0.9).fillEllipse(cx - W * 0.35, top - 16 * s, W * 0.5, 18 * s);
      return;
    }
    if (sp === 'pine') {
      // stacked cones; the top tier is lighter
      const tiers = 3 + (n[0] > 0.5 ? 1 : 0);
      for (let k = 0; k < tiers; k++) {
        const ty = y - (7 + k * 5.5) * s,
          hw = (13 - k * 2.6) * s * t.wide;
        const tierCol = J(k % 2 ? pal.leafB : pal.leafA);
        g.fillStyle(tierCol, 1).fillTriangle(cx - hw, ty, cx + hw, ty, cx, ty - 11 * s);
        g.fillStyle(shade(tierCol, -0.2), 1).fillTriangle(cx, ty, cx + hw, ty, cx, ty - 11 * s); // shaded right half
        g.fillStyle(pal.leafC, 1).fillTriangle(cx - hw * 0.55, ty - 4 * s, cx + hw * 0.55, ty - 4 * s, cx, ty - 11 * s);
      }
      return;
    }
    // Broadleaf canopies: a lumpy ring of lobes around a light crown. Blossom and willow change colour or shape.
    const R = 10.5 * s * t.wide;
    let cA = pal.leafA,
      cB = pal.leafB,
      cC = pal.leafC;
    if (sp === 'blossom') {
      cA = mixHex(pal.leafA, 0xff9cc8, 0.7);
      cB = mixHex(pal.leafB, 0xffbfe0, 0.6);
      cC = 0xfff0f7;
    }
    if (sp === 'oak') {
      // broad low crown on a short trunk that forks into two limbs; lobes around the rim
      const oy = top - 0.4 * R;
      g.lineStyle(1.4 * s, 0x5a3b1e, 1)
        .lineBetween(cx, top + 2 * s, cx - 4 * s, top - 2 * s)
        .lineBetween(cx, top + 2 * s, cx + 4 * s, top - 2 * s);
      g.fillStyle(shade(J(cA), -0.22), 1).fillEllipse(cx, oy, 2.5 * R, 1.3 * R);
      for (let k = 0; k < 7; k++) {
        const a = Math.PI + ((k + 0.5) / 7) * Math.PI;
        const lx = cx + Math.cos(a) * R,
          ly = oy + Math.sin(a) * 0.5 * R,
          lr = (0.4 + n[k % 6] * 0.12) * R;
        const col = J(k % 2 ? cA : cB);
        g.fillStyle(shade(col, -0.2), 1).fillCircle(lx + 0.15 * lr, ly + 0.2 * lr, lr);
        g.fillStyle(col, 1).fillCircle(lx - 0.1 * lr, ly - 0.12 * lr, lr * 0.82);
      }
      g.fillStyle(cC, 0.7).fillCircle(cx - 0.5 * R, oy - 0.5 * R, 0.16 * R);
      return;
    }
    if (sp === 'birch') {
      // slim pale trunk with a loose, airy crown of small leaf clusters
      const W = 6 * s * t.wide;
      g.fillStyle(shade(J(cB), -0.2), 1).fillEllipse(cx, top - 9 * s, 2 * W, 22 * s);
      for (let k = 0; k < 5; k++) {
        const ly = top - (3 + k * 3.2) * s,
          lx = cx + (n[k] - 0.5) * W * 1.2;
        g.fillStyle(J(k % 2 ? cA : cB), 1).fillCircle(lx, ly, (2.6 + n[k + 1] * 1.2) * s);
      }
      g.fillStyle(litFace(J(cB)), 0.8).fillEllipse(cx - W * 0.35, top - 12 * s, W * 0.6, 14 * s);
      return;
    }
    if (sp === 'willow') {
      // low dome with drooping strands
      g.fillStyle(J(cB), 1).fillEllipse(cx, top - 0.4 * R, R * 2.2, R * 1.3);
      for (let k = 0; k < 7; k++) {
        const dx = (k / 6 - 0.5) * R * 2;
        g.lineStyle(1.1, shade(pal.leafA, -0.15), 0.85).lineBetween(
          cx + dx,
          top - 0.2 * R,
          cx + dx * 1.15 + (n[k % 6] - 0.5) * 2,
          top + R * (0.5 + n[(k + 2) % 6] * 0.4),
        );
      }
      return;
    }
    // Underside first, then each lobe as a shaded disc with a lit disc offset to the upper left (the sun side).
    g.fillStyle(shade(J(cA), -0.3), 1).fillEllipse(cx + 0.4 * R, top - 0.1 * R, 1.5 * R, 0.5 * R);
    g.fillStyle(shade(J(cA), -0.1), 1).fillCircle(cx, top - 0.55 * R, 0.85 * R);
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.8 + (n[k] - 0.5) * 0.3;
      const lx = cx + Math.cos(a) * 0.6 * R,
        ly = top - 0.55 * R + Math.sin(a) * 0.6 * R,
        lr = (0.42 + n[k + 1] * 0.2) * R;
      const col = J(k % 2 ? cA : cB);
      g.fillStyle(shade(col, -0.18), 1).fillCircle(lx + 0.18 * lr, ly + 0.22 * lr, lr);
      g.fillStyle(col, 1).fillCircle(lx - 0.1 * lr, ly - 0.14 * lr, lr * 0.84);
    }
    g.fillStyle(J(cB), 1).fillCircle(cx - 0.3 * R, top - 1.0 * R, 0.45 * R);
    g.fillStyle(shade(J(cB), 0.2), 1).fillCircle(cx - 0.45 * R, top - 1.2 * R, 0.3 * R);
    g.fillStyle(cC, 0.8).fillCircle(cx - 0.6 * R, top - 1.4 * R, 0.14 * R);
    if (sp === 'blossom') {
      // petal flecks
      for (let k = 0; k < 5; k++)
        g.fillStyle(0xfff0f7, 0.9).fillCircle(cx + (n[k] - 0.5) * 1.6 * R, top - (0.4 + n[k + 1] * 0.9) * R, 1.1 * s);
    }
  },

  // Sparse ground prop on a lawn tile, drawn into the static bake (no per-frame cost).
  drawProp(g, c, r) {
    if (hash(c, r, 300) > 1 / 6) return;
    const pal = this.pal,
      p = proj(c + 0.5, r + 0.5);
    const season = this.season || 0;
    const nearWater = EDGE_NB.some(([dx, dy]) => BLOCKS[c + dx + ',' + (r + dy)] === 'water');
    const kind =
      nearWater && hash(c, r, 301) < 0.5
        ? 'reeds'
        : PROP_KINDS[season][Math.floor(hash(c, r, 302) * PROP_KINDS[season].length)];
    const h = (k) => hash(c, r, 310 + k);
    const x = p.sx + (h(0) - 0.5) * 22,
      y = p.sy + (h(1) - 0.5) * 8;
    if (kind === 'log') {
      // fallen log lying along the screen x axis
      const L = 17 + h(2) * 8,
        t = 4.5,
        tilt = h(3) < 0.5 ? 1.5 : -1.5;
      this.shadowBlob(g, x + 2, y + 3, L * 0.55, 2.5, 0.3);
      g.fillStyle(0x6b4a2a, 1).fillPoints(
        pts([
          { sx: x - L / 2, sy: y },
          { sx: x + L / 2, sy: y + tilt },
          { sx: x + L / 2, sy: y + tilt - t },
          { sx: x - L / 2, sy: y - t },
        ]),
        true,
      );
      g.lineStyle(1, 0x9a7040, 0.8).lineBetween(x - L / 2, y - t + 1, x + L / 2, y + tilt - t + 1);
      if (pal.snow) g.fillStyle(0xf4faff, 0.9).fillEllipse(x, y - t, L * 0.9, 2.2);
      g.fillStyle(0xc89a5e, 1).fillEllipse(x + L / 2, y + tilt - t / 2, 2.6, t);
      g.fillStyle(0x8a5e34, 1).fillCircle(x + L / 2, y + tilt - t / 2, 0.9);
    } else if (kind === 'stump') {
      // cut stump with a lit top and snow on it in winter
      const rr = 4 + h(2) * 1.5;
      this.shadowBlob(g, x + 3, y + 2, rr * 1.6, rr * 0.5, 0.3);
      g.fillStyle(0x5a3b1e, 1).fillPoints(
        pts([
          { sx: x - rr, sy: y },
          { sx: x + rr, sy: y },
          { sx: x + rr, sy: y - 4 },
          { sx: x - rr, sy: y - 4 },
        ]),
        true,
      );
      g.fillStyle(0x5a3b1e, 1).fillEllipse(x, y, rr * 2, rr * 0.9);
      g.fillStyle(0x9a7040, 1).fillEllipse(x, y - 4, rr * 2, rr * 0.9);
      g.fillStyle(0xc89a5e, 0.9).fillEllipse(x, y - 4, rr * 1.1, rr * 0.5);
      if (pal.snow) g.fillStyle(0xf4faff, 0.95).fillEllipse(x, y - 4.5, rr * 2.1, rr * 0.8);
    } else if (kind === 'tuft') {
      // tall grass: five blades, each leaning a little differently
      const lean = (h(2) - 0.5) * 9,
        hgt = 9 + h(3) * 5;
      for (let k = 0; k < 5; k++) {
        const bx = x + (k - 2) * 1.6,
          bh = hgt * (0.7 + h(4 + k) * 0.4),
          bl = lean * (0.6 + h(9 + k) * 0.6) + (k - 2) * 1.2;
        g.lineStyle(1.3, shade(pal.clumpDark, -0.2), 0.95).lineBetween(bx, y, bx + bl, y - bh);
        g.fillStyle(pal.clumpLight, 0.9).fillCircle(bx + bl, y - bh, 0.9);
      }
    } else if (kind === 'mushroom') {
      // two or three caps: red in summer, brown in autumn
      const cap = h(2) < 0.5 ? 0xc0392b : 0x9c6b3c;
      const count = 2 + Math.floor(h(3) * 2);
      for (let k = 0; k < count; k++) {
        const mx = x + (k - 1) * 5 + (h(10 + k) - 0.5) * 2,
          my = y + (h(14 + k) - 0.5) * 2;
        g.fillStyle(0xf2ead8, 1).fillRect(mx - 1, my - 4, 2, 4);
        g.fillStyle(cap, 1).fillEllipse(mx, my - 4.5, 6, 4);
        g.fillStyle(0xffffff, 0.9)
          .fillCircle(mx - 1, my - 5, 0.8)
          .fillCircle(mx + 1.5, my - 4.5, 0.6);
      }
    } else if (kind === 'rocks') {
      // one to three small stones in the grass
      for (let k = 0; k < 3; k++) {
        if (k > 0 && h(18 + k) < 0.4) continue;
        const px = x + (k - 1) * 5 + (h(10 + k) - 0.5) * 3,
          py = y + (h(14 + k) - 0.5) * 3,
          rr = 1.8 + h(20 + k) * 1.2;
        g.fillStyle(pal.clumpDark, 0.6).fillEllipse(px + 0.5, py + 1, rr * 2.2, rr * 1.1);
        g.fillStyle(shade(0x8a8f9c, (h(24 + k) - 0.5) * 0.2), 1).fillEllipse(px, py, rr * 2, rr * 1.4);
        g.fillStyle(0xe8ecf2, 0.7).fillCircle(px - rr * 0.3, py - rr * 0.4, rr * 0.35);
      }
    } else {
      // reeds: dry in winter and autumn, green otherwise, a cattail on every other stalk
      const col = season === 0 ? 0x9a8a5a : season === 3 ? 0xb8a050 : 0x6e9a3e;
      for (let k = 0; k < 5; k++) {
        const bx = x + (k - 2) * 2.2 + (h(10 + k) - 0.5) * 2,
          hgt = 11 + h(14 + k) * 7,
          tipX = bx + (h(18 + k) - 0.5) * 3;
        g.lineStyle(1.1, col, 1).lineBetween(bx, y, tipX, y - hgt);
        if (k % 2 === 0) g.fillStyle(0x6b4a2a, 1).fillEllipse(tipX, y - hgt + 1.5, 1.6, 4);
      }
    }
  },

  // A cluster of boulders, drawn back to front, each with a cast shadow and a warm-lit top.
  drawRock(c, r) {
    const pal = this.pal;
    const g = this.add.graphics().setDepth(c + r + 1.9);
    this.tileFace(g, c, r, pal.grassB, pal.clumpDark);
    const p = proj(c + 0.5, r + 0.5);
    this.shadowBlob(g, p.sx + 12, p.sy + 7, 25, 9, 0.3);
    // Two to four boulders, each round, a flat slab or an angular shard, at 0.6x to 1.6x size.
    const slots = [
      [-9, 2],
      [8, -3],
      [1, 7],
      [-4, -6],
    ];
    const count = 2 + Math.floor(hash(c, r, 600) * 3);
    const stones = [];
    for (let i = 0; i < count; i++) {
      const hs = (k) => hash(c, r, 610 + i * 12 + k);
      const sc = 0.6 + hs(0) * 1.0;
      const kind = ['round', 'round', 'slab', 'shard'][Math.floor(hs(1) * 4)];
      const rx = 8 * sc * (kind === 'slab' ? 1.3 : 1),
        ry = (kind === 'slab' ? 4.5 : 7) * sc;
      stones.push({
        dx: slots[i][0] + (hs(2) - 0.5) * 3,
        dy: slots[i][1] + (hs(3) - 0.5) * 2,
        rx,
        ry,
        kind,
        sc,
        moss: hs(4) > 0.45,
        lit: hs(5),
        v: [hs(6), hs(7), hs(8), hs(9), hs(10), hs(11)],
      });
    }
    stones.sort((a, b) => a.dy - b.dy);
    // [3D PROPS] Each stone as a baked boulder (prop_render.js) standing on its base point; the 2D stones are the fallback.
    const rockImgs = [];
    let all3d = typeof PropRender !== 'undefined';
    for (const st of stones) {
      const e = all3d ? PropRender.rock(st.kind, st.moss) : null;
      const im = e
        ? this.prop3dImage(
            `p3d_rock_${st.kind}_${st.moss ? 1 : 0}`,
            e,
            p.sx + st.dx,
            p.sy + st.dy,
            st.sc / PropRender.SPRITE.scale,
          )
        : null;
      if (!im) {
        all3d = false;
        break;
      }
      rockImgs.push(im);
    }
    if (!all3d) {
      for (const im of rockImgs) im.destroy();
      rockImgs.length = 0;
      for (const st of stones) this.drawStone(g, p.sx + st.dx, p.sy + st.dy - st.ry, st);
    }
    // A few pebbles lying around the base (2D; in 3D they go on their own layer above the boulders).
    const pg = all3d ? this.add.graphics() : g;
    for (let k = 0; k < 3; k++) {
      const h = (j) => hash(c, r, 640 + k * 4 + j);
      if (k > 0 && h(0) < 0.4) continue;
      const px = p.sx + (h(1) - 0.5) * 40,
        py = p.sy + 4 + (h(2) - 0.5) * 8,
        rr = 1.4 + h(3) * 1.1;
      pg.fillStyle(0x3a3a4e, 0.5).fillEllipse(px + 0.5, py + 0.8, rr * 2.2, rr * 1.1);
      pg.fillStyle(shade(0x8a8c9a, (h(0) - 0.5) * 0.2), 1).fillEllipse(px, py, rr * 2, rr * 1.3);
      pg.fillStyle(0xf0e2cc, 0.8).fillCircle(px - rr * 0.3, py - rr * 0.3, rr * 0.35);
    }
    if (all3d) {
      const box = this.add.container(0, 0).setDepth(c + r + 1.9);
      box.add([g, ...rockImgs, pg]);
      box.prop3d = true;
      return box;
    }
    return g;
  },

  // One boulder centred at (x, y) as a faceted polygon. The sun is upper left: the rim arc facing it is a warm
  // lit facet, a mid band sits between, and the rim arc facing away is a cool shaded facet. Cracks run inward
  // from the rim, moss sits on the lit ridge, and winter puts a snow cap on the top.
  drawStone(g, x, y, st) {
    const pal = this.pal,
      rx = st.rx,
      ry = st.ry,
      v = st.v;
    this.shadowBlob(g, x + 4, y + ry + 1, rx * 1.1, ry * 0.4, 0.3);
    const N = st.kind === 'shard' ? 6 : st.kind === 'slab' ? 7 : 9;
    const jit = st.kind === 'shard' ? 0.42 : 0.16; // shards are more angular than rounded boulders
    const base = shade(0x7e8090, (st.lit - 0.5) * 0.16);
    const P = [],
      L = []; // rim points in angle order, and each one's facing toward the sun (+ lit, - shaded)
    for (let k = 0; k < N; k++) {
      const a = (k * Math.PI * 2) / N + (v[k % 4] - 0.5) * 0.4;
      const q = 1 + (v[(k + 1) % 4] - 0.5) * 2 * jit;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      P.push({ sx: x + ca * rx * q, sy: y + sa * ry * q });
      L.push(-0.6 * ca - 0.8 * sa);
    }
    // Indices of one contiguous run of rim points facing the sun (pos 1) or away (pos -1), in rim order.
    const arc = (pos) => {
      const inArc = (k) => L[k] * pos > 0.05;
      let s = -1;
      for (let k = 0; k < N && s < 0; k++) if (inArc(k) && !inArc((k + N - 1) % N)) s = k;
      const out = [];
      for (let i = 0; s >= 0 && i < N && inArc((s + i) % N); i++) out.push((s + i) % N);
      return out;
    };
    // A point pulled toward the centre (f) and nudged by (ox, oy) in radii: used for the facet boundaries.
    const inner = (p, f, ox, oy) => ({ sx: x + (p.sx - x) * f + ox * rx, sy: y + (p.sy - y) * f + oy * ry });
    g.fillStyle(base, 1).fillPoints(pts(P), true);
    const sh = arc(-1);
    if (sh.length > 1) {
      const poly = sh.map((k) => P[k]).concat(sh.map((k) => inner(P[k], 0.62, -0.1, -0.12)).reverse());
      g.fillStyle(shadeFace(base), 1).fillPoints(pts(poly), true);
    }
    const lt = arc(1);
    if (lt.length > 1) {
      const poly = lt.map((k) => P[k]).concat(lt.map((k) => inner(P[k], 0.5, -0.14, -0.16)).reverse());
      g.fillStyle(mixHex(base, SUN_WARM, 0.3), 1).fillPoints(pts(poly), true);
    }
    // A crack from the lit rim toward the middle, with one kink.
    if (lt.length) {
      const a = P[lt[Math.floor(lt.length / 2)]];
      const m = { sx: (a.sx + x) / 2 + (st.lit - 0.5) * rx * 0.25, sy: (a.sy + y) / 2 + ry * 0.05 };
      const e = { sx: x + (st.lit - 0.5) * rx * 0.2, sy: y + ry * 0.2 };
      g.lineStyle(1, shade(base, -0.4), 0.7).lineBetween(a.sx, a.sy, m.sx, m.sy).lineBetween(m.sx, m.sy, e.sx, e.sy);
    }
    if (pal.snow) {
      // winter: a snow cap lying along the top ridge
      const cap = lt.concat(sh).filter((k) => P[k].sy < y - ry * 0.1);
      if (cap.length > 1) {
        const poly = cap.map((k) => P[k]).concat(cap.map((k) => ({ sx: P[k].sx, sy: P[k].sy + ry * 0.26 })).reverse());
        g.fillStyle(0xf4faff, 0.92).fillPoints(pts(poly), true);
      }
    } else if (st.moss && lt.length) {
      // moss clumps on the lit ridge, just in from the rim
      for (const k of lt.slice(0, 2)) {
        const m = inner(P[k], 0.85, 0, 0.05);
        g.fillStyle(0x5a8f3e, 0.92).fillEllipse(m.sx, m.sy, rx * 0.5, ry * 0.32);
        g.fillStyle(0x7fae52, 0.8).fillEllipse(m.sx - rx * 0.08, m.sy - ry * 0.06, rx * 0.22, ry * 0.12);
      }
    }
    g.lineStyle(1, shade(base, -0.5), 0.75).strokePoints(pts(P), true);
  },

  // A new wave can turn the season: repaint the map, the light and the backdrop, then emit td:seasonTurn.
  onWaveSeason(wave) {
    if (seasonFor(wave, this.seasonBase || 0) === this.season) return;
    this.setSeason(wave);
    this.redrawMap();
    this.paintSeasonTint();
    this.drawBackdrop();
    this.events.emit('td:seasonTurn', { season: this.season, wave });
  },
});
