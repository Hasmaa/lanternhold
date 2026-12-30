// Fields: what towers leave on the ground or string through the air. Mines, black ice, briars, hedges, sprouts, arrow
// rain, the avalanche and the firebird all live in one list, this.fields; live wires (t.wires) and lighthouse beams
// (t.beam) belong to their tower. Also here: what beacons lend their neighbours (t.buffs).
//
// A field is { id, kind, t (its tower), x, y, r (tiles), born, until (game time) } plus, by kind:
//   mine      d, lane, armAt, fuse (set off at that time, 0 = waiting)
//   ice       slow, slip            briar  hit (enemies it has already caught)
//   hedge     d, lane, hold (ms of holding left), hold0          sprout  cool, aim, bit (when it last bit)
//   rain      dps                    avalanche, phoenix  d, lane, end, v (tiles a second), aim: they move along the road
// td:field { kind, phase: 'start' | 'burst' | 'end', x, y, r, t, f } tells renderers and sound about them.
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

const FIELD_CAP = 90;
const FIELDS_EACH = { ice: 3, briar: 3, rain: 2 }; // how many of a kind one tower keeps; the oldest goes first
const ROAD_STEP = 0.25;
const WIRE_REACH = 4;
const WIRE_HALF = 0.42; // how close to a wire, in tiles, a foe gets burned

Object.assign(IsoGame.prototype, {
  initFields() {
    this.fields = [];
    this.fieldSeq = 0;
    this.roadPts = [];
    this.listen('td:sell', ({ t }) => {
      for (const f of this.fields) if (f.t === t) f.until = 0;
    });
    const lanes = this.path.lanes || [this.path];
    for (let l = 0; l < lanes.length; l++) {
      const p = { x: 0, y: 0, seg: 0 };
      for (let d = 0.5; d < lanes[l].total - 0.5; d += ROAD_STEP) {
        this.posInto(d, p, l);
        this.roadPts.push({ x: p.x, y: p.y, d, lane: l });
      }
    }
  },

  // The road points within a tower's range, cached until its range changes.
  roadOf(t) {
    if (t.roadR !== t.eff.range) {
      t.roadR = t.eff.range;
      t.road = this.roadPts.filter((p) => (p.x - t.x) * (p.x - t.x) + (p.y - t.y) * (p.y - t.y) <= t.roadR * t.roadR);
    }
    return t.road;
  },

  addField(kind, t, x, y, r, ms) {
    const list = this.fields,
      each = FIELDS_EACH[kind];
    if (each) {
      let mine = 0,
        oldest = null;
      for (let i = 0; i < list.length; i++)
        if (list[i].t === t && list[i].kind === kind) {
          mine++;
          if (!oldest) oldest = list[i];
        }
      if (mine >= each) oldest.until = 0;
    }
    if (list.length >= FIELD_CAP) list[0].until = 0;
    const f = {
      id: ++this.fieldSeq,
      kind,
      t,
      x,
      y,
      r,
      born: this.gameTime,
      until: this.gameTime + ms,
      acc: 0,
      d: 0,
      lane: 0,
      seg: 0,
      hit: null,
    };
    if (kind === 'ice') {
      f.slow = t.eff.ice.slow;
      f.slip = t.eff.ice.slip || 0;
    } else if (kind === 'briar') f.hit = [];
    list.push(f);
    this.events.emit('td:field', { kind, phase: 'start', x, y, r, t, f });
    return f;
  },

  // ---------- the step ----------
  // Runs at the start of stepTowers. Fields added while it runs join on the next frame.
  stepFields(delta) {
    const list = this.fields,
      now = this.gameTime,
      n = list.length;
    if (!n || !(delta > 0)) return;
    let w = 0;
    for (let i = 0; i < n; i++) {
      const f = list[i];
      const keep = now < f.until && this[FIELD_STEP[f.kind]](f, delta, now);
      if (keep) list[w++] = f;
      else this.events.emit('td:field', { kind: f.kind, phase: 'end', x: f.x, y: f.y, r: f.r, t: f.t, f });
    }
    for (let i = n; i < list.length; i++) list[w++] = list[i];
    list.length = w;
  },

  // A mine goes off under the first foe that walks over it, or a moment after a neighbour's fuse has reached it.
  stepMine(f, delta, now) {
    if (now < f.armAt) return true;
    if (!f.fuse) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (this.onRoad(e) && (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) < 0.12) {
          f.fuse = now;
          break;
        }
      }
    }
    if (!f.fuse || now < f.fuse) return true;
    const t = f.t,
      m = t.eff.mine,
      p = proj(f.x, f.y),
      dmg = t.eff.damage * (m ? m.mul : 1.8);
    this.events.emit('td:field', { kind: 'mine', phase: 'burst', x: f.x, y: f.y, r: f.r, t, f });
    this.addShock?.(p.sx, p.sy, 0xffb347, Math.round(f.r * TW), 380);
    this.burst?.(p.sx, p.sy, 0xffa040, 14, 2.6, 'spark');
    this.burst?.(p.sx, p.sy, 0x8a6a4a, 8, 1.6, 'smoke');
    Sfx.play('shell');
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (this.onRoad(e) && (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) <= f.r * f.r)
        this.hitWith(t, e, dmg, false, f.x, f.y, 'phys');
    }
    if (m && m.chain) {
      for (let i = 0; i < this.fields.length; i++) {
        const o = this.fields[i];
        if (
          o !== f &&
          o.kind === 'mine' &&
          !o.fuse &&
          (o.x - f.x) * (o.x - f.x) + (o.y - f.y) * (o.y - f.y) <= m.chain * m.chain &&
          this.nearestFoe(o, o.r * 0.9)
        )
          o.fuse = now + 130; // never wasted on empty road
      }
    }
    return false;
  },

  // Black ice slows everyone on it; Slick also slides each foe back a little, at most once every 3 s.
  stepIce(f, delta, now) {
    f.acc += delta;
    if (f.acc < 120) return true;
    f.acc = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.onRoad(e) || (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) > f.r * f.r) continue;
      this.applySlow(e, f.t, f.slow, 350);
      if (f.slip && !(e.slipAt > now)) {
        e.slipAt = now + 3000;
        this.pushBack(e, f.slip);
      }
    }
    return true;
  },

  // Seed Mortar briars catch each foe once: a short root and a stack of poison.
  stepBriar(f, delta) {
    f.acc += delta;
    if (f.acc < 120) return true;
    f.acc = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.onRoad(e) || (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) > f.r * f.r || f.hit.includes(e))
        continue;
      f.hit.push(e);
      this.rootEnemy(e, 450, f.t);
      this.applyPoison(e, 1, f.t.eff.poisonDps, f.t.eff.poisonDur, f.t);
    }
    return true;
  },

  // Old Hedge: foes stop in front of it until it is trampled. Every foe it holds wears it down; brutes and heralds count
  // by the lives they carry, and a boss walks through it slowly.
  stepHedge(f, delta, now) {
    let load = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.onRoad(e)) continue;
      const d = this.sameSpot(e, f.d, f.lane); // foes of both roads stop at a hedge past the join
      if (d < 0 || e.travel > d || e.travel < d - 0.45) continue;
      if (e.type === 'boss') {
        load += 6;
        this.applySlow(e, f.t, 0.6, 200);
        continue;
      }
      load += 0.6 + 0.4 * (e.lives || 1);
      e.rootUntil = Math.max(e.rootUntil || 0, now + 90);
    }
    f.hold -= load * delta;
    f.load = load;
    return f.hold > 0;
  },

  // A sprout bites the nearest foe in its small reach. Overgrowth sprouts also poison, and Old Grove ones take root.
  stepSprout(f, delta, now) {
    f.cool -= delta;
    if (f.cool > 0) return true;
    const sp = f.t.eff.sprout;
    if (!sp || !this.towers.includes(f.t)) return false;
    let best = null,
      bd = f.r * f.r;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!this.onRoad(e)) continue;
      const d2 = (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y);
      if (d2 < bd) {
        bd = d2;
        best = e;
      }
    }
    if (!best) return true;
    f.cool = sp.cd;
    f.bit = now;
    f.bites = (f.bites || 0) + 1;
    f.aim = Math.atan2(best.y - f.y, best.x - f.x);
    const was = this.giftNow;
    if (sp.gift) this.giftNow = sp.gift;
    this.damageEnemy(best, f.t.eff.damage * sp.mul, 'nature', { src: f.t });
    if (sp.poison) this.applyPoison(best, sp.poison, f.t.eff.poisonDps, f.t.eff.poisonDur, f.t);
    if (sp.root && f.bites % sp.root === 0) this.rootEnemy(best, 600, f.t);
    this.giftNow = was;
    return true;
  },

  // Black Sky: arrows fall on everything in the circle for a while.
  stepRain(f, delta) {
    f.acc += delta;
    if (f.acc < 200) return true;
    const dmg = (f.dps * f.acc) / 1000;
    f.acc = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (
        e.hp <= 0 ||
        e.leaked ||
        e.travel < 0 ||
        e.under ||
        (e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) > f.r * f.r
      )
        continue;
      this.damageEnemy(e, dmg, 'phys', { src: f.t, tick: true });
    }
    return true;
  },

  // The avalanche and the firebird run back along the road and touch every foe once.
  stepSweep(f, delta) {
    f.d -= (f.v * delta) / 1000;
    if (f.d <= f.end) return false;
    const x0 = f.x,
      y0 = f.y;
    this.posInto(f.d, f, f.lane);
    if (f.x !== x0 || f.y !== y0) f.aim = Math.atan2(f.y - y0, f.x - x0);
    const fire = f.kind === 'phoenix',
      t = f.t;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0 || e.leaked || e.travel < 0 || e.under || (!fire && e.def.fly) || f.hit.includes(e)) continue;
      if ((e.x - f.x) * (e.x - f.x) + (e.y - f.y) * (e.y - f.y) > f.r * f.r) continue;
      f.hit.push(e);
      this.damageEnemy(e, f.dmg, fire ? 'fire' : 'ice', { src: t, direct: true });
      if (e.hp <= 0) continue;
      if (fire) this.applyBurn(e, t.eff.burnDps, t.eff.burnDur, false, t, t.eff.burnRamp);
      else {
        this.applySlow(e, t, t.eff.slow, t.eff.slowDur);
        this.pushBack(e, f.push);
      }
    }
    return true;
  },

  addRain(t, e) {
    SCRATCH_POS.seg = e.seg | 0;
    this.posInto(e.travel + this.speedOf(e) * 0.4, SCRATCH_POS, e.lane | 0);
    const r = t.eff.rain;
    this.addField('rain', t, e.def.fly ? e.x : SCRATCH_POS.x, e.def.fly ? e.y : SCRATCH_POS.y, r.r, r.ms).dps =
      t.eff.damage * r.mul;
  },

  // Slides an enemy back along the road by up to `dist` tiles, over a few frames (tickBurns moves it). The more it has
  // been pushed already, the less it gives; bosses barely move and flyers not at all.
  pushBack(e, dist) {
    if (e.def.fly || e.under || e.hp <= 0) return;
    const give = (e.type === 'boss' ? 0.15 : e.elite ? 0.5 : 1) / (1 + 0.35 * (e.pushed || 0));
    e.pushed = (e.pushed || 0) + 1;
    e.pushLeft = (e.pushLeft || 0) + dist * give;
  },

  // ---------- per-tower specials that run on their own clock ----------
  stepSpecials(t, delta) {
    const s = t.eff,
      now = this.gameTime;
    if (s.stoke && t.heat > 0 && now - t.fireAt > 1200) t.heat = Math.max(0, t.heat - delta * 0.003);
    if (s.mine) this.layMines(t, delta);
    if (s.wire && t.wires && t.wires.length) this.stepWires(t, delta);
    if (s.beam) this.stepBeam(t, delta);
    if (s.whiteout) this.stepWhiteout(t, delta);
    if (!s.hedge && !s.avalanche && !s.phoenix) return;
    t.timer = (t.timer ?? 2500) - delta;
    if (t.timer > 0 || !this.enemies.length) return;
    if (s.phoenix && !(t.heat >= s.stoke.max)) return;
    const road = this.roadOf(t);
    if (!road.length) return;
    if (s.hedge) {
      this.growHedge(t, road);
      t.timer = s.hedge.every;
      return;
    }
    // Both sweeps wait for somebody to sweep: a foe on the road within reach.
    const who = this.pickTarget(t, null);
    if (!who) return;
    const mine = road.filter((p) => p.lane === (who.lane | 0) % AIR_LANE),
      way = mine.length ? mine : road; // up the road that foe walks
    const from = way[way.length - 1],
      spec = s.avalanche || s.phoenix;
    t.timer = spec.every;
    const f = this.addField(s.avalanche ? 'avalanche' : 'phoenix', t, from.x, from.y, 0.75, 20000);
    f.d = from.d;
    f.lane = from.lane;
    f.hit = [];
    f.aim = 0;
    f.dmg = s.damage * spec.mul;
    if (s.avalanche) {
      f.v = 4.2;
      f.push = spec.push;
      f.end = Math.max(0.3, from.d - way.length * ROAD_STEP - 1);
    } else {
      f.v = 6;
      f.end = 0.3;
    }
    Sfx.play(s.avalanche ? 'frost' : 'fire');
  },

  // Mines go on a random stretch of road in reach, half a tile apart, up to the tower's limit. They also refill between waves.
  layMines(t, delta) {
    const m = t.eff.mine;
    t.mineT = (t.mineT ?? 600) - delta;
    if (t.mineT > 0) return;
    let mine = 0;
    for (let i = 0; i < this.fields.length; i++) if (this.fields[i].kind === 'mine' && this.fields[i].t === t) mine++;
    if (mine >= m.max) {
      t.mineT = 400;
      return;
    }
    t.mineT = m.every;
    const road = this.roadOf(t);
    if (!road.length) return;
    for (let tries = 0; tries < 8; tries++) {
      const p = road[Math.floor(this.rng() * road.length)];
      let clear = true;
      for (let i = 0; i < this.fields.length && clear; i++) {
        const o = this.fields[i];
        if (o.kind === 'mine' && (o.x - p.x) * (o.x - p.x) + (o.y - p.y) * (o.y - p.y) < 0.25) clear = false;
      }
      if (!clear) continue;
      const f = this.addField('mine', t, p.x, p.y, m.r, 1e9);
      f.d = p.d;
      f.lane = p.lane;
      f.armAt = this.gameTime + 500;
      f.fuse = 0;
      return;
    }
  },

  growHedge(t, road) {
    for (let i = 0; i < this.fields.length; i++) if (this.fields[i].kind === 'hedge' && this.fields[i].t === t) return;
    const p = road[Math.floor(road.length * 0.55)];
    const f = this.addField('hedge', t, p.x, p.y, 0.55, 20000);
    f.d = p.d;
    f.lane = p.lane;
    f.hold = f.hold0 = t.eff.hedge.hold;
    f.load = 0;
    const a = this.posAt(p.d - 0.1, p.lane),
      b = this.posAt(p.d + 0.1, p.lane);
    f.aim = Math.atan2(b.y - a.y, b.x - a.x); // the way the road runs there; the hedge stands across it
  },

  stepWhiteout(t, delta) {
    t.whiteT = (t.whiteT || 0) + delta;
    if (t.whiteT < 250) return;
    const s = t.eff,
      dmg = (s.damage * s.whiteout.mul * t.whiteT) / 1000,
      R2 = s.range * s.range;
    t.whiteT = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (
        e.hp <= 0 ||
        e.leaked ||
        e.travel < 0 ||
        e.under ||
        (e.x - t.x) * (e.x - t.x) + (e.y - t.y) * (e.y - t.y) > R2
      )
        continue;
      this.damageEnemy(e, dmg, 'ice', { src: t, tick: true });
      this.applySlow(e, t, s.slow * s.whiteout.slow, 500);
    }
  },

  // Live wires burn every foe that crosses them. They leave a shock on it, so the next frost or fire hit reacts.
  stepWires(t, delta) {
    t.wireT = (t.wireT || 0) + delta;
    if (t.wireT < 200) return;
    const w = t.eff.wire,
      dmg = (((w.dps * t.eff.damage) / 18) * t.wireT) / 1000,
      now = this.gameTime; // dps is for the R tower's 18 damage
    t.wireT = 0;
    for (let k = 0; k < t.wires.length; k++) {
      const o = t.wires[k],
        bx = o.x - t.x,
        by = o.y - t.y,
        L2 = bx * bx + by * by || 1;
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.hp <= 0 || e.leaked || e.travel < 0 || e.under) continue;
        const px = e.x - t.x,
          py = e.y - t.y,
          u = (px * bx + py * by) / L2;
        if (u < 0 || u > 1) continue;
        const dx = px - bx * u,
          dy = py - by * u;
        if (dx * dx + dy * dy > WIRE_HALF * WIRE_HALF) continue;
        this.damageEnemy(e, dmg, 'lightning', { src: t, tick: true });
        e.auras.shock = now + AURA_MS;
        e.wireAt = now;
        if (w.stun && !(e.wireStunAt > now)) {
          e.wireStunAt = now + 2500;
          this.stunEnemy(e, w.stun);
        }
      }
    }
  },

  // The lighthouse beam turns and sears whatever it lies on; Sunlance holds it on the strongest foe and heats up.
  // t.beam: { a (angle), len, hot (0 while searching), on (it is touching somebody), e }.
  stepBeam(t, delta) {
    const b = t.eff.beam,
      B = t.beam || (t.beam = { a: t.aim, len: b.len, hot: 0, on: false, e: null, acc: 0 }),
      dt = delta / 1000,
      now = this.gameTime;
    B.len = b.len + (t.eff.reach - 2.5) * 0.5;
    if (b.lock) {
      const e =
        B.e && B.e.hp > 0 && !B.e.leaked && !B.e.under && Math.hypot(B.e.x - t.x, B.e.y - t.y) <= B.len
          ? B.e
          : this.strongestNear(t, B.len);
      if (e !== B.e) {
        B.e = e;
        B.hot = 0;
      }
      if (e) {
        B.a = Math.atan2(e.y - t.y, e.x - t.x);
        B.hot = Math.min(b.max, B.hot + b.ramp * dt);
      } else B.a += b.spin * 0.3 * dt;
    } else B.a = (B.a + b.spin * dt) % (Math.PI * 2);
    t.aim = B.a;
    B.acc += delta;
    if (B.acc < 100) return;
    const dmg = (b.dps * (1 + B.hot) * (t.eff.damage / 5) * B.acc) / 1000,
      ca = Math.cos(B.a),
      sa = Math.sin(B.a);
    B.acc = 0;
    B.on = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.hp <= 0 || e.leaked || e.travel < 0 || e.under) continue;
      const dx = e.x - t.x,
        dy = e.y - t.y,
        along = dx * ca + dy * sa,
        off = Math.abs(dy * ca - dx * sa);
      if (along < 0 || along > B.len || off > 0.3 + 0.1 * along) continue;
      B.on = true;
      // The first touch counts as a hit of light, so it can react; then it burns on quietly.
      if (!(e.litUntil > now)) this.damageEnemy(e, dmg, 'light', BEAM_HIT.to(t));
      else this.damageEnemy(e, dmg, 'light', BEAM_TICK.to(t));
      e.litUntil = now + 600;
      if (b.slow) this.applySlow(e, t, b.slow, 700);
    }
  },

  // ---------- neighbours: wires and beacons ----------
  // Which towers a Live Wire tower is tied to: those whose wire would cross the most road, the nearest first among equals.
  stringWires(t) {
    const w = t.eff.wire,
      found = [];
    for (const o of this.towers) {
      const L = Math.hypot(o.x - t.x, o.y - t.y);
      if (o === t || L > WIRE_REACH) continue;
      let road = 0;
      const bx = (o.x - t.x) / L,
        by = (o.y - t.y) / L;
      for (const p of this.roadPts) {
        const px = p.x - t.x,
          py = p.y - t.y,
          u = px * bx + py * by;
        if (u > 0 && u < L && Math.abs(px * by - py * bx) < WIRE_HALF) road++;
      }
      found.push({ o, v: road - L * 0.1 });
    }
    found.sort((a, b) => b.v - a.v);
    t.wires = found.slice(0, w.n).map((f) => f.o);
  },

  // Recomputes everything one tower does for another: wires, beacon light (t.buffs) and the boons that count neighbours.
  // Called when a tower is built, sold, upgraded, fused or promoted, and when a boon is taken. Of several beacons the
  // strongest gift of each kind counts; they do not add up. t.buffs: { dmg, rate, range, echo, from: [beacons] } or null.
  refreshBuffs() {
    COSTS.crowd = crowdCost(this.towers.length);
    for (const t of this.towers) {
      t.buffs = null;
      this.refreshEff(t);
    }
    for (const t of this.towers) {
      if (t.eff.wire) this.stringWires(t);
      else t.wires = null;
    }
    for (const b of this.towers) {
      const s = b.eff,
        wired = s.wire && s.wire.rate ? b.wires : null;
      if (!(s.lift > 0) && !wired) continue;
      for (const t of this.towers) {
        if (t === b || t.key === 'beacon') continue;
        const lit = s.lift > 0 && (t.x - b.x) * (t.x - b.x) + (t.y - b.y) * (t.y - b.y) <= s.reach * s.reach;
        const tied = wired && wired.includes(t);
        if (!lit && !tied) continue;
        const g = t.buffs || (t.buffs = { dmg: 0, rate: 0, range: 0, echo: 0, from: [] });
        if (lit) {
          g.dmg = Math.max(g.dmg, s.lift);
          g.rate = Math.max(g.rate, s.liftRate);
          g.range = Math.max(g.range, s.liftRange);
          if (s.liftEcho) g.echo = s.liftEcho;
          g.from.push(b);
        }
        if (tied) g.rate = Math.max(g.rate, s.wire.rate);
      }
    }
    for (const t of this.towers) if (t.buffs) this.refreshEff(t);
  },

  // ---------- simple pictures ----------
  // Flat drawings on the overlay, for as long as the 3D effects do not draw fields themselves (they set W3.fields = true).
  drawFields(g, a) {
    const now = this.gameTime,
      tt = now / 1000;
    for (const f of this.fields) {
      const c = proj(f.x, f.y),
        rx = f.r * TW * 0.7,
        ry = f.r * TH * 0.7;
      const k = Math.min(1, (now - f.born) / 200) * Math.min(1, (f.until - now) / 350);
      if (f.kind === 'mine') {
        const hot = f.fuse ? 1 : 0.5 + 0.5 * Math.sin(tt * 4 + f.id);
        g.fillStyle(0x3a2c1c, 0.4 * k).fillEllipse(c.sx, c.sy + 1, 17, 9);
        g.fillStyle(0x4a4a52, k).fillEllipse(c.sx, c.sy - 2, 12, 8);
        g.fillStyle(0xffb347, k * (0.4 + 0.6 * hot)).fillCircle(c.sx, c.sy - 5, 2);
      } else if (f.kind === 'ice') {
        g.fillStyle(0xbfe9ff, 0.4 * k).fillEllipse(c.sx, c.sy, rx * 2, ry * 2);
        g.fillStyle(0xf2fbff, 0.45 * k).fillEllipse(c.sx - rx * 0.2, c.sy - ry * 0.2, rx * 0.9, ry * 0.7);
      } else if (f.kind === 'briar' || f.kind === 'hedge') {
        const tall = f.kind === 'hedge' ? 15 : 7,
          n = f.kind === 'hedge' ? 13 : 9,
          w = f.kind === 'hedge' ? Math.max(0.35, f.hold / f.hold0) : 1;
        g.fillStyle(0x2f4a24, 0.3 * k).fillEllipse(c.sx, c.sy, rx * 1.7, ry * 1.7);
        for (let i = 0; i < n; i++) {
          const an = hash(i, f.id, 1) * 6.28,
            q = hash(i, f.id, 2) * 0.8,
            x = c.sx + Math.cos(an) * rx * q,
            y = c.sy + Math.sin(an) * ry * q,
            h = tall * k * w * (0.6 + 0.6 * hash(i, f.id, 3)),
            lean = (hash(i, f.id, 4) - 0.5) * 9;
          a.lineStyle(2.4, 0x4d7a35, k).lineBetween(x, y, x + lean, y - h);
          a.fillStyle(0xa8dc78, k).fillCircle(x + lean, y - h, 1.8);
        }
      } else if (f.kind === 'sprout') {
        const lunge = Math.max(0, 1 - (now - (f.bit ?? -1e9)) / 220) * 5,
          lx = (Math.cos(f.aim || 0) - Math.sin(f.aim || 0)) * lunge,
          ly = (Math.cos(f.aim || 0) + Math.sin(f.aim || 0)) * lunge * 0.5,
          sway = Math.sin(tt * 2.4 + f.id) * 1.5;
        g.fillStyle(0x2f4a24, 0.3 * k).fillEllipse(c.sx, c.sy, 13, 7);
        a.lineStyle(2.4, 0x4d7a35, k).lineBetween(c.sx, c.sy, c.sx + sway + lx, c.sy - 12 * k + ly);
        a.fillStyle(0x8fd06a, k).fillCircle(c.sx + sway + lx, c.sy - 14 * k + ly, 4);
        a.fillStyle(0xff9ab0, k).fillCircle(c.sx + sway + lx, c.sy - 15 * k + ly, 1.8);
      } else if (f.kind === 'rain') {
        g.fillStyle(0x3a3428, 0.14 * k).fillEllipse(c.sx, c.sy, rx * 2, ry * 2);
        a.lineStyle(1.4, 0xf3ecc8, 0.8 * k);
        for (let i = 0; i < 12; i++) {
          const u = (tt * 2.6 + hash(i, f.id, 5)) % 1,
            an = hash(i, f.id, 1) * 6.28,
            q = Math.sqrt(hash(i, f.id, 2)),
            x = c.sx + Math.cos(an) * rx * q,
            y = c.sy + Math.sin(an) * ry * q - 90 * (1 - u);
          a.lineBetween(x + 3, y - 12, x, y);
        }
      } else {
        // the avalanche and the firebird
        const fire = f.kind === 'phoenix';
        for (let i = 0; i < 9; i++) {
          const an = i * 2.4 + tt * 3,
            q = (0.3 + 0.7 * hash(i, 7, 2)) * 17;
          a.fillStyle(fire ? (i % 3 ? 0xff8a3d : 0xffe08a) : i % 3 ? 0xf4faff : 0xcfe6f6, 0.75 * k).fillCircle(
            c.sx + Math.cos(an) * q,
            c.sy - (fire ? 22 : 8) + Math.sin(an) * q * 0.55,
            5 + 3 * hash(i, 3, 3),
          );
        }
      }
    }
    for (const t of this.towers) {
      if (t.silencedUntil > now) continue;
      const p = proj(t.x, t.y);
      if (t.wires)
        for (const o of t.wires) {
          const q = proj(o.x, o.y),
            y1 = p.sy - 34,
            y2 = q.sy - 34;
          a.lineStyle(3, 0xb8a0ff, 0.22).lineBetween(p.sx, y1, q.sx, y2);
          let lx = p.sx,
            ly = y1;
          a.lineStyle(1.4, 0xfff6b8, 0.85);
          for (let i = 1; i <= 6; i++) {
            const u = i / 6,
              j = i < 6 ? (hash(i, Math.floor(tt * 14), t.c) - 0.5) * 7 : 0,
              x = p.sx + (q.sx - p.sx) * u,
              y = y1 + (y2 - y1) * u + j + Math.sin(u * Math.PI) * 5;
            a.lineBetween(lx, ly, x, y);
            lx = x;
            ly = y;
          }
        }
      if (t.beam && t.eff.beam && (this.enemies.length || this.waveActive)) {
        const B = t.beam,
          w = 0.1 * B.len + 0.12,
          ex = t.x + Math.cos(B.a) * B.len,
          ey = t.y + Math.sin(B.a) * B.len,
          nx = -Math.sin(B.a) * w,
          ny = Math.cos(B.a) * w,
          q1 = proj(ex + nx, ey + ny),
          q2 = proj(ex - nx, ey - ny);
        a.fillStyle(0xffe2a0, 0.2 + 0.1 * B.hot).fillTriangle(p.sx, p.sy - 40, q1.sx, q1.sy - 4, q2.sx, q2.sy - 4);
      }
    }
  },
});

// Which method steps each kind of field.
const FIELD_STEP = {
  mine: 'stepMine',
  ice: 'stepIce',
  briar: 'stepBriar',
  hedge: 'stepHedge',
  sprout: 'stepSprout',
  rain: 'stepRain',
  avalanche: 'stepSweep',
  phoenix: 'stepSweep',
};
// Reused option objects for the beam, which hits ten times a second.
const BEAM_HIT = {
  src: null,
  direct: true,
  to(t) {
    this.src = t;
    return this;
  },
};
const BEAM_TICK = {
  src: null,
  tick: true,
  to(t) {
    this.src = t;
    return this;
  },
};
