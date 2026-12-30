// Map generation: the road and what grows around it.
// Split out of src/scene/iso.js; loaded right after it. Classic script: these names are shared globals.
//
// genMap(rnd, biome) gives { path, blocks, ruins }. path is { cells, points, lens, total, biome, lanes, spans, crossings }:
//   lanes      [lane, ...], each { cells, points, lens, total, join }. Thornwood and the throne have two, each with its own
//              gate and one keep; join is the distance along the lane where it reaches the road of lane 0 (its total for lane 0).
//   spans      road tiles that cross water by a bridge: [{ c, r, dx, dy }], dx, dy the way the road runs
//   crossings  tiles where the road crosses itself or the other lane: ['c,r', ...]
// Hearthrock keeps the first generator, number for number: saved seeds and tests rely on it.
'use strict';

// Path through the starting region (local 0..13 x 0..9): enters on the left, leaves on the right.
// Every turn moves at least 3 rows, which leaves a 2-tile strip between rows for towers.
// ---------- helpers ----------
function genPathLocal(rnd) {
  const W = 14,
    H = 10;
  let y = 1 + Math.floor(rnd() * 8);
  let x = 0;
  const wp = [[0, y]];
  while (x < W - 1) {
    x = Math.min(W - 1, x + 3 + Math.floor(rnd() * 3));
    wp.push([x, y]);
    if (x === W - 1) break;
    let ny = y;
    for (let tries = 0; Math.abs(ny - y) < 3 && tries < 40; tries++) ny = Math.floor(rnd() * H);
    if (Math.abs(ny - y) < 3) ny = y < 5 ? y + 3 : y - 3;
    y = ny;
    wp.push([x, y]);
  }
  return wp;
}

// Whole-map layout: path, blocking terrain (water, rock, forest).
function genHearthrock(rnd) {
  const wp = genPathLocal(rnd).map(([c, r]) => [c + OFF_C, r + OFF_R]);
  const path = buildPath(wp);
  const blocks = {};
  const k = (c, r) => c + ',' + r;
  const inMap = (c, r) => c >= 0 && c < MAP_C && r >= 0 && r < MAP_R;
  const nearPath = (c, r, d) => {
    for (let dc = -d; dc <= d; dc++)
      for (let dr = -d; dr <= d; dr++) if (path.cells.has(k(c + dc, r + dr))) return true;
    return false;
  };
  const free = (c, r) => inMap(c, r) && !path.cells.has(k(c, r)) && !blocks[k(c, r)] && !nearPath(c, r, 1);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  // Grows one connected blob of terrain from a random free tile that passes the region test.
  const blob = (type, lo, hi, region) => {
    const size = lo + Math.floor(rnd() * (hi - lo + 1));
    for (let tries = 0; tries < 80; tries++) {
      const c0 = Math.floor(rnd() * MAP_C),
        r0 = Math.floor(rnd() * MAP_R);
      if (!region(c0, r0) || !free(c0, r0)) continue;
      const cells = [[c0, r0]];
      blocks[k(c0, r0)] = type;
      for (let guard = 0; cells.length < size && guard < 400; guard++) {
        const [c, r] = cells[Math.floor(rnd() * cells.length)];
        const [dc, dr] = dirs[Math.floor(rnd() * 4)];
        if (region(c + dc, r + dr) && free(c + dc, r + dr)) {
          blocks[k(c + dc, r + dr)] = type;
          cells.push([c + dc, r + dr]);
        }
      }
      return;
    }
  };
  const inside = (c, r) => inStart(c, r);
  const outside = (c, r) => !inStart(c, r);
  blob('water', 2, 3, inside);
  blob('rock', 2, 3, inside);
  blob('forest', 2, 3, inside);
  blob('forest', 2, 3, inside);
  for (let i = 0; i < 2; i++) blob('water', 4, 6, outside);
  for (let i = 0; i < 3; i++) blob('rock', 3, 5, outside);
  for (let i = 0; i < 4; i++) blob('forest', 3, 5, outside);
  return finishMap('hearthrock', path, blocks, [path]);
}

// ---------- islands ----------
const BIOME_IDS = ['hearthrock', 'saltmarsh', 'cinderpeak', 'thornwood', 'throne'];
// The biome of this run: ?biome= in the address (for tests), then Run.biome, else the home island.
function currentBiome() {
  const m = typeof location !== 'undefined' && /[?&]biome=(\w+)/.exec(location.search || ''),
    R = globalThis.Run;
  if (m && BIOME_IDS.includes(m[1])) return m[1];
  return R && BIOME_IDS.includes(R.biome) ? R.biome : 'hearthrock';
}

// Road shapes. Each gives way points on a w x h field, starting toward +x; they are flipped or turned a quarter afterwards.
// A leg keeps at least 3 rows from the next one, which leaves a strip two tiles wide for towers.
const ROADS = (() => {
  const int = (rnd, a, b) => a + Math.floor(rnd() * (b - a + 1));
  return {
    // Turns up and down on its way across.
    zigzag(rnd, w, h) {
      let x = 0,
        y = int(rnd, 0, h - 1);
      const wp = [[0, y]];
      while (x < w - 1) {
        x = Math.min(w - 1, x + int(rnd, 3, 4));
        wp.push([x, y]);
        if (x === w - 1) break;
        const up = y >= h / 2,
          d = int(rnd, 4, Math.max(4, h - 3));
        y = up ? Math.max(0, y - d) : Math.min(h - 1, y + d);
        wp.push([x, y]);
      }
      return [wp];
    },
    // Long legs, back and forth.
    switchback(rnd, w, h) {
      const gap = h >= 13 ? int(rnd, 3, 5) : int(rnd, 3, 4),
        y = int(rnd, 0, h - 1 - 2 * gap),
        right = w - 1 - int(rnd, 0, 2),
        left = int(rnd, 1, Math.max(1, right - 6));
      return [
        [
          [0, y],
          [right, y],
          [right, y + gap],
          [left, y + gap],
          [left, y + 2 * gap],
          [w - 1 - int(rnd, 0, 1), y + 2 * gap],
        ],
      ];
    },
    // Winds inwards to a keep in the middle.
    spiral(rnd, w, h) {
      const y = int(rnd, 0, 1),
        right = w - 1 - int(rnd, 0, 2),
        low = h - 1 - int(rnd, 0, 1),
        left = int(rnd, 2, 4),
        up = y + int(rnd, 3, 4);
      return [
        [
          [0, y],
          [right, y],
          [right, low],
          [left, low],
          [left, up],
          [Math.min(right - 3, left + int(rnd, 3, 5)), up],
        ],
      ];
    },
    // A long loop that crosses its own road.
    loop(rnd, w, h) {
      const x2 = int(rnd, 3, 5),
        x1 = Math.min(w - 1, x2 + int(rnd, 4, 6)),
        y = h - 1 - int(rnd, 3, 4),
        top = int(rnd, 0, Math.max(0, y - 4)),
        low = h - 1;
      return [
        [
          [0, y],
          [x1, y],
          [x1, top],
          [x2, top],
          [x2, low],
          [w - 1 - int(rnd, 0, 2), low],
        ],
      ];
    },
    // Out along one side, round the end and back along the other.
    horseshoe(rnd, w, h) {
      const y = int(rnd, 0, 2),
        right = w - 1 - int(rnd, 0, 1),
        low = h - 1 - int(rnd, 0, 1),
        mid = int(rnd, 4, 6),
        dip = int(rnd, 0, 1) ? 3 : 0;
      if (dip && low - y >= 7)
        return [
          [
            [0, y],
            [right, y],
            [right, low],
            [mid, low],
            [mid, low - 3],
            [int(rnd, 0, 1), low - 3],
          ],
        ];
      return [
        [
          [0, y],
          [right, y],
          [right, low],
          [int(rnd, 1, 3), low],
        ],
      ];
    },
    // ---- two roads that join ----
    // Round both sides of the island, then in to the middle.
    ring(rnd, w, h) {
      const a = int(rnd, 0, 1),
        b = h - 1 - int(rnd, 0, 1),
        right = w - 1 - int(rnd, 0, 1),
        y = a + int(rnd, 4, Math.max(4, b - a - 4)),
        end = int(rnd, 3, Math.max(3, right - 6));
      return [
        [
          [0, a],
          [right, a],
          [right, y],
          [end, y],
        ],
        [
          [0, b],
          [right, b],
          [right, y],
          [end, y],
        ],
      ];
    },
    // The roads cross each other before they meet.
    braid(rnd, w, h) {
      const x1 = int(rnd, 3, 4),
        x2 = x1 + 3,
        x3 = Math.min(w - 2, x2 + int(rnd, 3, 5)),
        a = int(rnd, 0, 2),
        b = h - 1,
        m = h - 1 - int(rnd, 3, 4),
        top = int(rnd, 0, 1),
        y = int(rnd, Math.max(3, top + 3), Math.max(3, b - 3)),
        end = w - 1;
      return [
        [
          [0, a],
          [x1, a],
          [x1, b],
          [x3, b],
          [x3, y],
          [end, y],
        ],
        [
          [0, m],
          [x2, m],
          [x2, top],
          [x3, top],
          [x3, y],
          [end, y],
        ],
      ];
    },
    // One gate at the side, one at the back; they meet half way.
    pincer(rnd, w, h) {
      const x = int(rnd, 1, 3),
        y = int(rnd, 3, 5),
        j = int(rnd, 7, 10),
        low = h - 1 - int(rnd, 0, 1),
        end = w - 1,
        up = rnd() < 0.5;
      return [
        [
          [0, low],
          [j, low],
          [j, y],
          [end, y],
          [end, up ? 0 : h - 1],
        ],
        [
          [x, 0],
          [x, y],
          [j, y],
          [end, y],
          [end, up ? 0 : h - 1],
        ],
      ];
    },
    // Two paths step towards each other and meet near the keep.
    trails(rnd, w, h) {
      const a = int(rnd, 0, 1),
        b = h - 1 - int(rnd, 0, 1),
        x1 = int(rnd, 3, 6),
        x2 = int(rnd, 3, 6),
        in1 = a + 3,
        in2 = b - 3,
        j = Math.max(x1, x2) + int(rnd, 3, 4),
        first = rnd() < 0.5,
        y = first ? in1 : in2,
        end = w - 1;
      return [
        [
          [0, a],
          [x1, a],
          [x1, in1],
          [j, in1],
          [j, y],
          [end, y],
          [end, first ? h - 1 : 0],
        ],
        [
          [0, b],
          [x2, b],
          [x2, in2],
          [j, in2],
          [j, y],
          [end, y],
          [end, first ? h - 1 : 0],
        ],
      ];
    },
    // Both roads run out to the rim, one after a step, and turn back to a keep between them.
    horns(rnd, w, h) {
      const x = int(rnd, 3, 5),
        a = int(rnd, 3, 4),
        right = w - 1 - int(rnd, 0, 1),
        y = int(rnd, a, h - 4),
        end = Math.min(right - 3, x + int(rnd, 3, 5));
      return [
        [
          [0, a],
          [x, a],
          [x, 0],
          [right, 0],
          [right, y],
          [end, y],
        ],
        [
          [0, h - 1],
          [right, h - 1],
          [right, y],
          [end, y],
        ],
      ];
    },
    // Two winding roads that become one.
    fork(rnd, w, h) {
      const j = int(rnd, 6, 9),
        a = int(rnd, 0, 1),
        b = h - 1 - int(rnd, 0, 1),
        y = Math.round((a + b) / 2) + int(rnd, -1, 0),
        k = Math.min(w - 1, j + 3),
        up = rnd() < 0.5;
      return [
        [
          [0, a],
          [j, a],
          [j, y],
          [k, y],
          [k, up ? 0 : h - 1],
          [w - 1, up ? 0 : h - 1],
        ],
        [
          [0, b],
          [j, b],
          [j, y],
          [k, y],
          [k, up ? 0 : h - 1],
          [w - 1, up ? 0 : h - 1],
        ],
      ];
    },
  };
})();

// What each island is made of. len: road length in tiles; reach: how far a gate may stand out in the wild land;
// roads: no shape belongs to two islands, so that each has its own look; inside and outside: [kind, how many, smallest, largest]; a creek is a winding strip of water; spans: bridges.
const ISLANDS = {
  saltmarsh: {
    roads: ['loop', 'horseshoe', 'zigzag'],
    len: [26, 40],
    reach: 1,
    spans: 2,
    inside: [
      ['water', 2, 2, 4],
      ['forest', 2, 1, 3],
      ['rock', 1, 1, 2],
    ],
    outside: [
      ['creek', 3, 5, 9],
      ['water', 4, 3, 7],
      ['forest', 4, 2, 4],
      ['rock', 2, 2, 3],
    ],
  },
  cinderpeak: {
    roads: ['spiral', 'switchback'],
    len: [26, 42],
    reach: 1,
    spans: 1,
    inside: [
      ['water', 1, 2, 3],
      ['rock', 3, 2, 3],
      ['forest', 1, 2, 2],
    ],
    outside: [
      ['creek', 2, 6, 10],
      ['water', 2, 3, 6],
      ['rock', 5, 3, 5],
      ['forest', 3, 2, 3],
    ],
  },
  thornwood: {
    roads: ['braid', 'fork', 'trails'],
    len: [22, 34],
    reach: 1,
    spans: 1,
    lanes: 2,
    inside: [
      ['forest', 3, 2, 3],
      ['water', 1, 2, 2],
      ['rock', 1, 1, 2],
    ],
    outside: [
      ['forest', 13, 5, 9],
      ['creek', 1, 5, 8],
      ['rock', 2, 2, 4],
    ],
  },
  throne: {
    roads: ['ring', 'pincer', 'horns'],
    len: [22, 36],
    reach: 1,
    spans: 1,
    lanes: 2,
    inside: [
      ['rock', 3, 2, 3],
      ['forest', 1, 2, 3],
      ['water', 1, 2, 2],
    ],
    outside: [
      ['rock', 6, 3, 5],
      ['water', 2, 4, 6],
      ['forest', 4, 2, 4],
    ],
  },
};

// Adds what readers of a road need beyond buildPath: lanes, crossings and bridges.
function finishMap(biome, path, blocks, lanes, spans = []) {
  const seen = new Map(),
    crossings = new Set();
  lanes.forEach((l, i) => {
    l.join = l.total;
    const own = new Set();
    let c = null;
    walkRoad(l, (k, d) => {
      if (own.has(k)) crossings.add(k);
      own.add(k);
      if (i && seen.has(k)) {
        if (c === null) c = d;
      } else c = null; // from c on, every tile belongs to an earlier lane too
      if (i && c === null && seen.has(k)) crossings.add(k);
    });
    if (i && c !== null) l.join = c;
    if (i)
      walkRoad(l, (k, d) => {
        if (d < l.join - 0.5 && seen.has(k)) crossings.add(k);
      });
    for (const k of own) seen.set(k, i);
  });
  path.biome = biome;
  path.spans = spans;
  path.crossings = [...crossings];
  path.lanes = lanes.map(({ cells, points, lens, total, join }) => ({ cells, points, lens, total, join }));
  if (lanes.length > 1) path.cells = new Set(lanes.flatMap((l) => [...l.cells]));
  delete path.join;
  return { path, blocks, biome };
}
// Calls fn(key, distance) for every tile of a road in walking order; a tile that is crossed twice comes twice.
function walkRoad(lane, fn) {
  const p = lane.points;
  for (let i = 0; i < p.length - 1; i++) {
    const n = Math.round(lane.lens[i + 1] - lane.lens[i]),
      dx = Math.sign(p[i + 1].x - p[i].x),
      dy = Math.sign(p[i + 1].y - p[i].y);
    for (let s = i ? 1 : 0; s <= n; s++)
      fn(Math.floor(p[i].x + dx * s) + ',' + Math.floor(p[i].y + dy * s), lane.lens[i] + s);
  }
}

// One try at a road for a biome: way points per lane in map tiles, or null when it would not play well.
function tryRoad(rnd, isle, kind) {
  const turned = rnd() < 0.4,
    w = turned ? 10 : 14,
    h = turned ? 14 : 10;
  let lanes = ROADS[kind](rnd, w, h);
  const flip = rnd() < 0.5,
    out = rnd() < 0.7 ? isle.reach : 0;
  lanes = lanes.map((wp) => wp.filter((p, i) => !i || p[0] !== wp[i - 1][0] || p[1] !== wp[i - 1][1]));
  for (const wp of lanes) {
    const [a, b] = wp;
    if (out) wp[0] = [a[0] - Math.sign(b[0] - a[0]) * out, a[1] - Math.sign(b[1] - a[1]) * out];
  }
  lanes = lanes.map((wp) =>
    wp.map(([x, y]) => {
      // only sideways: every gate keeps facing the camera
      if (flip && wp[0][1] === wp[1][1] && lanes.every((l) => l[0][1] === l[1][1])) y = h - 1 - y;
      return turned ? [y + OFF_C, x + OFF_R] : [x + OFF_C, y + OFF_R];
    }),
  );
  const built = lanes.map(buildPath),
    all = new Set(built.flatMap((p) => [...p.cells]));
  for (const k of all) {
    const [c, r] = k.split(',').map(Number);
    if (c < 1 || r < 1 || c >= MAP_C - 1 || r >= MAP_R - 1) return null;
  }
  for (const p of built)
    if (p.total < isle.len[0] || p.total > isle.len[1] || p.points.some((q, i) => i && p.lens[i] - p.lens[i - 1] < 2))
      return null;
  if (built[1] && Math.abs(built[0].total - built[1].total) > 0.14 * Math.max(built[0].total, built[1].total))
    return null;
  const { path } = finishMap('', { ...built[0] }, {}, built),
    cross = path.crossings.map((k) => k.split(',').map(Number));
  if (path.crossings.length > 1) return null;
  // Two stretches of road never run side by side: what is near on the map is near along the road too, except round a crossing or the join.
  const steps = [];
  built.forEach((l, i) =>
    walkRoad(l, (k, d) => {
      if (!i || d <= l.join) steps.push([...k.split(',').map(Number), d, i]);
    }),
  );
  const J = built[1] && steps.find((s) => s[3] === 1 && s[2] === built[1].join);
  if (J) cross.push(J);
  for (const a of steps)
    for (const b of steps) {
      if ((a[3] === b[3] && Math.abs(a[2] - b[2]) < 5) || Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 2)
        continue;
      if (
        !cross.some(
          ([c, r]) =>
            Math.max(Math.abs(c - a[0]), Math.abs(r - a[1])) <= 2 &&
            Math.max(Math.abs(c - b[0]), Math.abs(r - b[1])) <= 2,
        )
      )
        return null;
    }
  // Gates and the keep stand apart, and hide little of the road behind them (up the screen is toward smaller c and r).
  const keep = built[0].points[built[0].points.length - 1],
    gates = built.map((p) => p.points[0]),
    far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  if (gates.some((g) => far(g, keep) < 5) || (gates[1] && far(gates[0], gates[1]) < 5)) return null;
  const hides = (p) => {
    let n = 0;
    for (let i = 1; i < 4; i++)
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [0, 1],
      ])
        if (all.has(Math.floor(p.x) - i + a + ',' + (Math.floor(p.y) - i + b))) n++;
    return n;
  };
  if (hides(keep) > 4 || gates.some((g) => hides(g) > 3)) return null;
  return built;
}

function genIsland(rnd, biome) {
  const isle = ISLANDS[biome];
  for (let round = 0; ; round++) {
    // The shape is drawn once and then tried until it fits, so that an easy shape does not come more often than the others.
    const kind = isle.roads[Math.floor(rnd() * isle.roads.length)];
    let lanes = null;
    for (let i = 0; i < 400 && !lanes; i++) lanes = tryRoad(rnd, isle, kind);
    const map = lanes && growLand(rnd, biome, isle, lanes, round > 24); // later rounds drop what stands inside
    if (map) return map;
  }
}

// Fills an island round its road. Null when too little room for towers is left.
function growLand(rnd, biome, isle, lanes, bare) {
  const cells = new Set(lanes.flatMap((l) => [...l.cells])),
    blocks = {},
    k = (c, r) => c + ',' + r,
    DIRS = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
  const inMap = (c, r) => c >= 0 && c < MAP_C && r >= 0 && r < MAP_R,
    int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const near = (c, r, d) => {
    for (let a = -d; a <= d; a++) for (let b = -d; b <= d; b++) if (cells.has(k(c + a, r + b))) return true;
    return false;
  };
  const free = (c, r) => inMap(c, r) && !blocks[k(c, r)] && !near(c, r, 1);
  const shut = new Set(); // tiles beside a bridge's creek stay land, so that it keeps its shape
  const inside = (c, r) => inStart(c, r),
    outside = (c, r) => !inStart(c, r);
  // Bridges first: a creek runs through under a straight piece of road, square to it.
  const spans = [],
    spots = [];
  walkRoad(lanes[0], (key, d) => {
    const [c, r] = key.split(',').map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      if (d < 4 || d > lanes[0].total - 4 || ![-2, -1, 1, 2].every((i) => cells.has(k(c + dx * i, r + dy * i))))
        continue;
      if (
        [1, 2].every((i) =>
          [-1, 0, 1].every((j) =>
            [-1, 1].every((s) => !cells.has(k(c + dx * j + dy * i * s, r + dy * j + dx * i * s))),
          ),
        )
      )
        spots.push([c, r, dx, dy]);
    }
  });
  for (let i = 0; i < isle.spans && spots.length; i++) {
    const [c, r, dx, dy] = spots.splice(Math.floor(rnd() * spots.length), 1)[0];
    if (spans.some((s) => Math.hypot(s.c - c, s.r - r) < 6)) {
      i--;
      continue;
    }
    spans.push({ c, r, dx, dy });
    for (const s of [-1, 1]) {
      let x = c,
        y = r,
        side = 0;
      const n = int(2, 5);
      for (let j = 1; j <= n; j++) {
        if (j > 2 && rnd() < 0.4) {
          side = rnd() < 0.5 ? -1 : 1;
          x += dx * side;
          y += dy * side;
        } else {
          x += dy * s;
          y += dx * s;
        }
        if (
          !inMap(x, y) ||
          cells.has(k(x, y)) ||
          (j > 1 && near(x, y, 1) && !(near(x, y, 1) && Math.abs((x - c) * dy + (y - r) * dx) <= 1))
        )
          break;
        if (j > 2 && !inStart(x, y) && rnd() < 0.2) break;
        blocks[k(x, y)] = 'water';
      }
    }
  }
  const blob = (type, lo, hi, region) => {
    const size = int(lo, hi);
    for (let tries = 0; tries < 80; tries++) {
      const c0 = Math.floor(rnd() * MAP_C),
        r0 = Math.floor(rnd() * MAP_R);
      if (!region(c0, r0) || !free(c0, r0) || shut.has(k(c0, r0))) continue;
      const got = [[c0, r0]];
      blocks[k(c0, r0)] = type;
      let way = DIRS[Math.floor(rnd() * 4)];
      for (let guard = 0; got.length < size && guard < 300; guard++) {
        const creek = lo > 4 && type === 'water',
          [c, r] = creek ? got[got.length - 1] : got[Math.floor(rnd() * got.length)];
        if (creek && rnd() < 0.35) way = way[0] ? (rnd() < 0.5 ? DIRS[2] : DIRS[3]) : rnd() < 0.5 ? DIRS[0] : DIRS[1];
        const [dc, dr] = creek ? way : DIRS[Math.floor(rnd() * 4)];
        if (region(c + dc, r + dr) && free(c + dc, r + dr)) {
          blocks[k(c + dc, r + dr)] = type;
          got.push([c + dc, r + dr]);
        } else if (creek) way = DIRS[Math.floor(rnd() * 4)];
      }
      return;
    }
  };
  if (!bare) for (const [type, n, lo, hi] of isle.inside) for (let i = 0; i < n; i++) blob(type, lo, hi, inside);
  for (const [type, n, lo, hi] of isle.outside)
    for (let i = 0; i < n; i++) blob(type === 'creek' ? 'water' : type, lo, hi, outside);
  // Fair: room for towers beside the road, and beside the part of each lane that is its own.
  const room = (list) => {
    let n = 0;
    for (let r = OFF_R; r < OFF_R + 10; r++)
      for (let c = OFF_C; c < OFF_C + 14; c++)
        if (
          !cells.has(k(c, r)) &&
          !blocks[k(c, r)] &&
          list.some(([x, y]) => Math.max(Math.abs(x - c), Math.abs(y - r)) === 1)
        )
          n++;
    return n;
  };
  const tiles = (set) => [...set].map((q) => q.split(',').map(Number));
  if (room(tiles(cells)) < 36) return null;
  const path = { ...lanes[0] },
    map = finishMap(biome, path, blocks, lanes, spans);
  if (lanes[1])
    for (const [a, b] of [
      [0, 1],
      [1, 0],
    ])
      if (room(tiles([...lanes[a].cells].filter((q) => !lanes[b].cells.has(q)))) < 12) return null;
  return map;
}

// Where the island's three ruins stand (see src/rules/ruins.js): near the road but not on the best tower tiles, well apart,
// and not in front of the road as the camera sees it. Those that help towers near them want tower tiles around them.
function placeRuins(rnd, biome, map) {
  const lanes = map.path.lanes || [map.path],
    cells = new Set(lanes.flatMap((l) => [...l.cells])),
    k = (c, r) => c + ',' + r,
    open = (c, r) => c >= 0 && c < MAP_C && r >= 0 && r < MAP_R && !cells.has(k(c, r)) && !map.blocks[k(c, r)],
    beside = (c, r) => [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => cells.has(k(c + a, r + b)))),
    ends = lanes.flatMap((l) => [l.points[0], l.points[l.points.length - 1]]),
    ruins = new Map(),
    taken = [],
    seats = []; // the tiles that could hold one: [c, r, tower tiles near it, on the roadside, hiding the road]
  for (let r = OFF_R; r < OFF_R + 10; r++)
    for (let c = OFF_C; c < OFF_C + 14; c++) {
      if (!open(c, r) || ends.some((p) => Math.hypot(p.x - c - 0.5, p.y - r - 0.5) < 2.6)) continue;
      let near = 0;
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++)
          if ((a || b) && Math.hypot(a, b) <= 2.9 && open(c + a, r + b) && beside(c + a, r + b)) near++;
      seats.push([
        c,
        r,
        near,
        beside(c, r) ? 40 : 0,
        [1, 2].reduce((n, i) => n + (cells.has(k(c - i, r - i)) ? 2 : 0), 0),
      ]);
    }
  for (const kind of RUIN_SETS[biome] || RUIN_SETS.hearthrock) {
    let best = null;
    for (let apart = 5; !best && apart > 0; apart--)
      for (const [c, r, near, side, hides] of seats) {
        if (taken.some((q) => Math.hypot(q[0] - c, q[1] - r) < apart)) continue;
        const s = (RUIN_KINDS[kind].r ? near : Math.min(near, 5)) - side - hides + rnd() * 2;
        if (!best || s > best.s) best = { s, c, r };
      }
    if (!best) continue;
    taken.push([best.c, best.r]);
    ruins.set(k(best.c, best.r), kind);
  }
  return ruins;
}

function genMap(rnd, biome = currentBiome()) {
  const map = ISLANDS[biome] ? genIsland(rnd, biome) : genHearthrock(rnd);
  map.ruins = placeRuins(rnd, biome, map);
  map.grounds = placeGrounds(rnd, biome, map);
  return map;
}
