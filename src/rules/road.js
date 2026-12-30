// Things on the road: what the player does with the road itself, not beside it.
//   barricade   built on a road tile between two waves, two at most. Foes on foot stop at it and break it down. A boss smashes it at
//               once, flyers pass over it, burrowers under it. A thief and a hauler on their way back are stopped too.
//   boulder     stands at the outer corner of a bend, so it takes no building place. Once a wave the player lets it go: it rolls along the road
//               towards the keep, hits every foe on foot on that stretch, and breaks at its end, or at a barricade.
// What they do with the rest: foes who wait at a barricade when the boulder stops there are hit twice. A burning foe sets the
// boulder on fire, and it burns whoever comes after. Slowed foes strike the barricade less often, stunned ones not at all. A Thorn
// tower in reach poisons whoever strikes it. Wren mends it while standing next to it.
//   this.walls          [{ c, r, x, y, hp, max, spots, dir, held }]. hp 0: it lies in pieces and stops nobody until it is built again
//   this.rock           null, or { x, y, lane, from, ready, roll }     roll: { lane, d, to, hit, hot } while it rolls
//   roadOpen()          false for the first two waves of the very first run
//   canWall(c, r), buildWall(c, r), dropWall(w), mendWall(w), wallAt(c, r), wallCost(w)
//   rockSpan()          { lane, from, to, wall }: the stretch it would roll along now     rockFoes()  who is on it     rollRock()
//   roadSave(), roadBack(s)   what a saved run keeps (saga.js); a run saved without it has no barricades
// Events: td:wallBuild { w, again }, td:wallDrop { w, gold }, td:wallMend { w, cost }, td:wallHit { w, e, dmg }, td:wallBreak { w, e },
//         td:rockReady, td:rockRoll { rock }, td:rockHit { e, x, y, hot, crush }, td:rockEnd { x, y, wall, hot, n }
// Nothing is rolled here, and nothing happens by itself: a run in which the player leaves both alone plays out as it did before.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

globalThis.WALL = {
  name: 'Barricade',
  cost: 30,
  most: 2,
  hp: 250,
  far: 2, // tiles of road to keep free at the gate and at the keep
  stop: 0.46, // where the first row stands, in tiles before the middle of the barricade
  row: { n: 2, gap: 0.27, most: 6 },
  front: 4, // so many strike it at a time
  bite: { ms: 1000, dmg: 6, perWave: 0.08 }, // times the lives the foe costs
  mend: { r: 1.5, hp: 5 }, // Wren beside it: health a second
  thorn: { n: 1, dps: 2, perWave: 0.5, ms: 3000 },
};
globalThis.ROCK = {
  name: 'Boulder',
  length: 6, // tiles
  speed: 4.6, // tiles a second
  r: 0.62,
  dmg: 26,
  perWave: 9,
  stun: 800,
  burn: { ms: 3000, dps: 5, perWave: 1.5 },
};

Object.assign(IsoGame.prototype, {
  initRoad() {
    this.walls = [];
    this.rock = this.placeRock();
    this.listen('td:waveStart', () => {
      if (!this.rock || this.rock.ready) return;
      this.rock.ready = true;
      this.events.emit('td:rockReady', { rock: this.rock });
    });
  },
  // Whoever plays for the very first time learns to build towers first.
  roadOpen() {
    return !(this.firstRun && (this.wave < 2 || (this.wave === 2 && this.waveActive)));
  },

  // ---------- the barricade ----------
  wallAt(c, r) {
    return (this.walls || []).find((w) => w.c === c && w.r === r) || null;
  },
  // Where the roads pass through the middle of this tile: [{ lane, d, x, y }], x and y the direction they go. A crossing has several.
  roadSpots(c, r) {
    const out = [];
    (this.path.lanes || [this.path]).forEach((L, lane) => {
      for (let i = 0; i + 1 < L.points.length; i++) {
        const a = L.points[i],
          b = L.points[i + 1],
          l = L.lens[i + 1] - L.lens[i],
          x = (b.x - a.x) / l,
          y = (b.y - a.y) / l,
          k = (c + 0.5 - a.x) * x + (r + 0.5 - a.y) * y;
        if (k < -1e-6 || k > l + 1e-6 || Math.hypot(a.x + x * k - c - 0.5, a.y + y * k - r - 0.5) > 0.3) continue;
        const d = L.lens[i] + k,
          same = out.find((s) => s.lane === lane && Math.abs(s.d - d) < 0.01);
        if (same) {
          same.x += x; // in a bend it stands across the corner
          same.y += y;
        } else out.push({ lane, d, x, y });
      }
    });
    return out;
  },
  // '' where a barricade can stand, or else why not.
  wallWhy(c, r) {
    if (!this.path.cells.has(c + ',' + r)) return 'A barricade goes on the road';
    const spots = this.roadSpots(c, r),
      lanes = this.path.lanes || [this.path];
    if (!spots.length) return 'No room here';
    if (spots.some((s) => s.d < WALL.far)) return 'Too close to the gate';
    if (spots.some((s) => lanes[s.lane].total - s.d < WALL.far)) return 'Too close to the keep';
    if (this.walls.filter((w) => w.hp > 0).length >= WALL.most) return `Only ${WALL.most} barricades at a time`;
    return '';
  },
  canWall(c, r) {
    return !this.wallAt(c, r) && !this.wallWhy(c, r);
  },
  // What it costs to have this one whole again.
  wallCost(w) {
    return Math.ceil(WALL.cost * (1 - w.hp / w.max));
  },
  roadQuiet() {
    return !this.waveActive && !this.over && !this.ending && this.roadOpen();
  },
  buildWall(c, r) {
    if (!this.roadQuiet() || !this.canWall(c, r) || this.gold < WALL.cost) return null;
    if (this.walls.length >= WALL.most)
      this.walls.splice(
        this.walls.findIndex((w) => !w.hp),
        1,
      ); // the pieces of a broken one are cleared away
    this.gold -= WALL.cost;
    const w = this.setWall(c, r, WALL.hp);
    this.events.emit('td:wallBuild', { w, again: false });
    return w;
  },
  setWall(c, r, hp) {
    const spots = this.roadSpots(c, r),
      w = { c, r, x: c + 0.5, y: r + 0.5, hp, max: WALL.hp, spots, dir: Math.atan2(spots[0].y, spots[0].x), held: [] };
    this.walls.push(w);
    return w;
  },
  // Mends it, or builds it again from its pieces.
  mendWall(w) {
    const cost = this.wallCost(w),
      again = !w.hp;
    if (!this.roadQuiet() || !cost || this.gold < cost) return false;
    this.gold -= cost;
    w.hp = w.max;
    if (again) this.events.emit('td:wallBuild', { w, again });
    else this.events.emit('td:wallMend', { w, cost });
    return true;
  },
  // Takes it down. Pays for what is left of it.
  dropWall(w) {
    if (!this.roadQuiet() || !this.walls.includes(w)) return false;
    const gold = Math.floor((WALL.cost * w.hp) / w.max);
    this.gold += gold;
    this.walls.splice(this.walls.indexOf(w), 1);
    this.events.emit('td:wallDrop', { w, gold });
    return true;
  },

  // ---------- every frame, after the foes have moved ----------
  stepRoad(delta) {
    if (!(delta > 0)) return;
    if (this.walls.length) this.stepWalls(delta);
    if (this.rock && this.rock.roll) this.stepRock(delta);
  },
  stepWalls(delta) {
    const now = this.gameTime,
      stopOf = (i) => WALL.stop + WALL.row.gap * Math.min(WALL.row.most, Math.floor(i / WALL.row.n));
    for (const w of this.walls) {
      if (!w.hp) continue;
      w.held = w.held.filter((e) => e.wall === w && this.onRoad(e) && this.enemies.includes(e));
      for (const e of this.enemies) {
        if (!this.onRoad(e)) continue;
        const dir = e.back ? -1 : 1,
          was = e.roadWas ?? e.travel;
        let i = w.held.indexOf(e),
          gap = Infinity,
          at = null;
        for (const s of w.spots) {
          if (s.lane !== (e.lane | 0) || dir * (s.d - was) < 0) continue; // another road, or it is past it
          const g = dir * (s.d - e.travel);
          if (g < gap) {
            gap = g;
            at = s;
          }
        }
        const stop = stopOf(i < 0 ? w.held.length : i);
        if (gap > stop + (i < 0 ? 0 : 0.02)) {
          if (i >= 0 && gap > stop + 1.2) {
            e.wall = null; // thrown back: it has to come again
            w.held.splice(i, 1);
          }
          continue;
        }
        if (e.type === 'boss' || e.boss) {
          this.breakWall(w, e);
          break;
        }
        if (i < 0) {
          i = w.held.push(e) - 1;
          e.wall = w;
          e.strikeAt = now + WALL.bite.ms * 0.5;
        }
        if (gap < stop - 0.02) this.posInto((e.travel = at.d - dir * stop), e, e.lane);
        e.holdUntil = Math.max(e.holdUntil || 0, now + 2 * delta + 40); // as Wren holds a foe (hero.js)
        if (i >= WALL.front || e.stunUntil > now) continue;
        if (now < e.strikeAt) continue;
        e.strikeAt = now + WALL.bite.ms / (e.slowUntil > now ? Math.max(0.3, e.slowFactor) : 1);
        this.strikeWall(w, e);
        if (!w.hp) break;
      }
      if (w.hp && w.hp < w.max && this.wrenMends(w)) w.hp = Math.min(w.max, w.hp + (WALL.mend.hp * delta) / 1000);
    }
    for (const e of this.enemies) e.roadWas = e.travel;
  },
  strikeWall(w, e) {
    const dmg = WALL.bite.dmg * (e.lives || 1) * (1 + WALL.bite.perWave * Math.max(0, this.depth() - 1)),
      t = this.thornsAt(w);
    w.hp = Math.max(0, w.hp - dmg);
    this.events.emit('td:wallHit', { w, e, dmg });
    if (t) this.applyPoison(e, WALL.thorn.n, WALL.thorn.dps + WALL.thorn.perWave * this.depth(), WALL.thorn.ms, t);
    if (!w.hp) this.breakWall(w, e);
  },
  breakWall(w, e) {
    w.hp = 0;
    for (const q of w.held) q.wall = null;
    w.held = [];
    this.events.emit('td:wallBreak', { w, e });
  },
  // A Thorn tower whose briars reach this barricade.
  thornsAt(w) {
    return this.towers.find((t) => t.key === 'thorn' && !t.carried && Math.hypot(t.x - w.x, t.y - w.y) <= t.eff.range);
  },
  wrenMends(w) {
    const h = this.hero;
    return !!h && this.heroUp() && !h.moving && Math.hypot(h.x - w.x, h.y - w.y) <= WALL.mend.r;
  },

  // ---------- the boulder ----------
  // The outer corner of a bend in the first half of the road, with room for it. The same for the same map.
  placeRock() {
    const lanes = this.path.lanes || [this.path];
    let best = null,
      top = -1e9;
    lanes.forEach((L, lane) => {
      for (let i = 1; i + 1 < L.points.length; i++) {
        const p = L.points[i],
          a = L.points[i - 1],
          b = L.points[i + 1],
          l0 = L.lens[i] - L.lens[i - 1],
          l1 = L.lens[i + 1] - L.lens[i],
          ux = (p.x - a.x) / l0,
          uy = (p.y - a.y) / l0,
          vx = (b.x - p.x) / l1,
          vy = (b.y - p.y) / l1,
          from = L.lens[i];
        if (from < 3 || L.total - from < ROCK.length + 2) continue;
        const x = p.x + (ux - vx) / 2,
          y = p.y + (uy - vy) / 2,
          free = [
            [ux, uy],
            [-vx, -vy],
            [ux - vx, uy - vy],
          ].every(([dx, dy]) => {
            const c = Math.floor(p.x + dx),
              r = Math.floor(p.y + dy),
              k = c + ',' + r;
            return c >= 0 && r >= 0 && c < MAP_C && r < MAP_R && !this.path.cells.has(k) && !BLOCKS[k] && !RUINS.has(k);
          });
        // Close to a third of the way, where the foes have spread out but not reached the last towers yet.
        const s = (free ? 100 : 0) - Math.abs(from / L.total - 0.36) * 10;
        if (s > top) {
          top = s;
          best = { x, y, lane, from, free };
        }
      }
    });
    return best && best.free
      ? { x: best.x, y: best.y, lane: best.lane, from: best.from, ready: true, roll: null }
      : null;
  },
  rockSpan() {
    const o = this.rock;
    let to = Math.min(this.laneOf(o).total - 1, o.from + ROCK.length),
      wall = null;
    for (const w of this.walls)
      if (w.hp > 0)
        for (const s of w.spots) {
          const d = s.d - WALL.stop;
          if (s.lane === o.lane && d > o.from && d < to) {
            to = d;
            wall = w;
          }
        }
    return { lane: o.lane, from: o.from, to, wall };
  },
  // The foes the boulder would meet if they stood still.
  rockFoes(span = this.rockSpan()) {
    return this.enemies.filter((e) => {
      if (!this.onRoad(e)) return false;
      for (let d = span.from; d <= span.to + 0.01; d += 0.5) {
        const p = this.posAt(Math.min(d, span.to), span.lane);
        if (Math.hypot(p.x - e.x, p.y - e.y) <= ROCK.r) return true;
      }
      return false;
    });
  },
  rockReady() {
    return !!this.rock && this.rock.ready && !this.rock.roll && !this.over && this.roadOpen();
  },
  rockDamage() {
    return ROCK.dmg + ROCK.perWave * this.depth();
  },
  rollRock() {
    if (!this.rockReady() || !(this.waveActive || this.enemies.length)) return false;
    const s = this.rockSpan();
    this.rock.ready = false;
    this.rock.roll = { lane: s.lane, d: s.from, to: s.to, wall: s.wall, hit: new Set(), hot: false };
    this.events.emit('td:rockRoll', { rock: this.rock });
    return true;
  },
  stepRock(delta) {
    const q = this.rock.roll,
      p = { x: 0, y: 0, seg: 0 };
    let left = (ROCK.speed * delta) / 1000;
    while (left > 0) {
      const step = Math.min(left, 0.25, q.to - q.d);
      q.d += step;
      left -= 0.25;
      this.posInto(q.d, p, q.lane);
      for (const e of this.enemies.slice())
        if (!q.hit.has(e) && this.onRoad(e) && Math.hypot(e.x - p.x, e.y - p.y) <= ROCK.r) this.rockHits(q, e, p);
      if (q.d < q.to - 1e-6) continue;
      const w = q.wall && q.wall.hp > 0 ? q.wall : null;
      if (w) for (const e of w.held.slice()) this.rockHits(q, e, p, true); // between the boulder and the barricade
      this.rock.roll = null;
      this.events.emit('td:rockEnd', { x: p.x, y: p.y, wall: w, hot: q.hot, n: q.hit.size });
      return;
    }
  },
  rockHits(q, e, p, crush = false) {
    q.hit.add(e);
    if (e.burn) q.hot = true;
    const a = proj(p.x, p.y),
      b = proj(e.x, e.y);
    this.events.emit('td:rockHit', { e, x: p.x, y: p.y, hot: q.hot, crush });
    this.damageEnemy(e, this.rockDamage(), 'phys', { direct: true, dir: Math.atan2(b.sy - a.sy, b.sx - a.sx) });
    if (e.hp <= 0) return;
    if (!(e.type === 'boss' || e.boss)) this.stunEnemy(e, ROCK.stun);
    const B = ROCK.burn;
    if (q.hot) this.applyBurn(e, B.dps + B.perWave * this.depth(), B.ms);
  },

  // ---------- saved runs ----------
  roadSave() {
    return { walls: this.walls.map((w) => ({ c: w.c, r: w.r, hp: Math.round(w.hp) })) };
  },
  roadBack(s) {
    this.walls = [];
    if (!s || typeof s !== 'object' || !Array.isArray(s.walls)) return;
    for (const o of s.walls)
      if (
        o &&
        Number.isInteger(o.c) &&
        Number.isInteger(o.r) &&
        Number.isFinite(o.hp) &&
        this.walls.length < WALL.most &&
        this.canWall(o.c, o.r)
      )
        this.setWall(o.c, o.r, Math.max(0, Math.min(WALL.hp, o.hp)));
  },
});
