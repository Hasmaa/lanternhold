// The score of a run and the challenge link. Rules and words only: nothing here draws, stores or sends anything.
//   Score.parts(stats, tally)   [{ id, name, n, pts }], what the points are for. stats: the td:end payload, tally: S.keep of saga.js
//   Score.of(stats, tally)      the sum
//   Score.lost(line)            { wave: lives lost in it }, from the lives after each wave (EndUI.livesLine)
//   Score.text(card)            the short text for a chat, see below
//   Challenge.code(run, score)  the part of the link after the #, for a finished run
//   Challenge.parse(hash)       what a link asks for, or null. Links come from strangers: only known names and numbers in range get
//                               through, and nothing else of the text is kept.
//   Challenge.link(code)        the whole address
// A challenge: { kind: 'day', day, score } or { kind: 'run', mode, island, difficulty, seed, towers, abilities, perks, score }.
'use strict';

globalThis.Score = (() => {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  // The first four are what the score always was, so records from before the others were added still compare fairly.
  const RULES = [
    { id: 'waves', name: 'Waves survived', each: 100 },
    { id: 'won', name: 'Victory', each: 500 },
    { id: 'lives', name: 'Lives left', each: 25, note: 'if you win' },
    { id: 'kills', name: 'Foes beaten', each: 1 },
    { id: 'early', name: 'Waves called early', each: 20 },
    { id: 'dares', name: 'Extra foes taken', each: 40 },
    { id: 'reactions', name: 'Reactions', each: 1, most: 200 },
  ];
  const parts = (s, k) => {
    const t = k || {},
      n = {
        waves: Math.max(0, num(s.won ? s.wave : s.wave - 1)),
        won: s.won ? 1 : 0,
        lives: s.won ? Math.max(0, num(s.lives)) : 0,
        kills: num(s.kills),
        early: num(t.early),
        dares: num(t.dares),
        reactions: Object.values(s.reactions || {}).reduce((a, b) => a + num(b), 0),
      };
    return RULES.map((r) => ({
      id: r.id,
      name: r.name,
      n: n[r.id],
      pts: Math.round(Math.min(r.most || Infinity, n[r.id]) * r.each),
    }));
  };
  const lost = (line) => {
    const out = {};
    for (let i = 1; i < line.length; i++) out[line[i].wave] = Math.max(0, line[i - 1].lives - line[i].lives);
    return out;
  };
  const say = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (key) => {
    const [y, m, d] = String(key).split('-').map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  };
  // One square a wave. Green: no life lost. Yellow: a few. Red: five or more, or the run ended there. Black: not reached.
  // card: { mode, title, island, won, wave, waves, lives, max, score, row, lost, link }
  const tone = (c, w) => {
    if (w > c.wave) return 'none';
    if (!c.won && w === c.wave) return 'bad';
    const n = c.lost[w] || 0;
    return n >= 5 ? 'bad' : n ? 'some' : 'good';
  };
  // The waves a card shows: all twelve, or the last twelve of an endless run.
  const shown = (c) => {
    const to = Number.isFinite(c.waves) ? c.waves : Math.max(12, c.wave);
    return Array.from({ length: Math.min(12, to) }, (_, i) => to - Math.min(12, to) + 1 + i);
  };
  const SQUARE = { good: '🟩', some: '🟨', bad: '🟥', none: '⬛' };
  const result = (c) =>
    c.won
      ? `won with ${c.lives} of ${c.max} lives left`
      : Number.isFinite(c.waves)
        ? `lost on wave ${c.wave} of ${c.waves}`
        : `reached wave ${c.wave}`;
  const text = (c) => {
    const sq = shown(c).map((w) => SQUARE[tone(c, w)]);
    return [
      `Lanternhold, ${c.title}`,
      `${c.island}: ${result(c)}`,
      sq.slice(0, 6).join(''),
      sq.slice(6).join(''),
      `Score ${say(c.score)}${c.row > 1 ? `, ${c.row} days in a row` : ''}`,
      c.link && `Can you beat it? Same island: ${c.link}`,
    ]
      .filter(Boolean)
      .join('\n');
  };
  return {
    RULES,
    parts,
    of: (s, k) => parts(s, k).reduce((a, p) => a + p.pts, 0),
    lost,
    tone,
    shown,
    result,
    text,
    say,
    day,
  };
})();

globalThis.Challenge = (() => {
  const TOP = 999999,
    MODES = { c: 'campaign', e: 'endless' };
  // Towers, abilities and Almanac upgrades of the run as one number, a bit each, so the other player gets the same.
  const lists = () => [Saga.TOWERS_ALL, Saga.ABILITIES_ALL, Saga.PERKS.map((p) => p.id)];
  const pack = (run) => {
    const has = [run.towers || Saga.TOWERS_ALL, run.abilities || Saga.ABILITIES_ALL, Object.keys(run.perks || {})];
    let n = 0,
      bit = 1;
    lists().forEach((l, i) => {
      for (const id of l) {
        if (has[i].includes(id)) n += bit;
        bit *= 2;
      }
    });
    return n;
  };
  const unpack = (n) => {
    const out = lists().map((l) =>
      l.filter(() => {
        const on = n % 2 === 1;
        n = Math.floor(n / 2);
        return on;
      }),
    );
    return n ? null : { towers: out[0], abilities: out[1], perks: out[2] }; // something is left over: not one of ours
  };
  const pad = (n) => String(n).padStart(2, '0'),
    keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // A real date since the game has daily islands, and none that has not begun anywhere on earth.
  const realDay = (key, now) => {
    const [y, m, d] = key.split('-').map(Number),
      t = new Date(y, m - 1, d, 12),
      next = new Date(now);
    next.setDate(next.getDate() + 1);
    return keyOf(t) === key && key >= '2026-01-01' && key <= keyOf(next);
  };
  const score = (n) => Math.max(0, Math.min(TOP, Math.round(n) || 0));
  const code = (run, points) =>
    run.mode === 'daily' && run.day
      ? `d.${run.day}.${score(points)}`
      : `r.${run.mode === 'endless' ? 'e' : 'c'}.${run.island}.${run.difficulty}.${(run.seed >>> 0).toString(36)}.${pack(run).toString(36)}.${score(points)}`;
  const DAY = /^#?(?:vs=)?d\.(\d{4}-\d\d-\d\d)\.(\d{1,6})[).,;:!?'"]*$/,
    RUN =
      /^#?(?:vs=)?r\.([ce])\.([a-z]{1,16})\.([a-z]{1,16})\.([0-9a-z]{1,7})\.([0-9a-z]{1,7})\.(\d{1,6})[).,;:!?'"]*$/;
  function parse(text, now = Date.now()) {
    if (typeof text !== 'string' || text.length > 120) return null;
    let m = DAY.exec(text);
    if (m) return realDay(m[1], now) ? { kind: 'day', day: m[1], score: Number(m[2]) } : null;
    m = RUN.exec(text);
    if (!m) return null;
    const isle = Saga.ISLANDS.find((o) => o.id === m[2]),
      seed = parseInt(m[4], 36),
      kit = unpack(parseInt(m[5], 36));
    if (!isle || !Saga.DIFFICULTY_ORDER.includes(m[3]) || !(seed <= 0xffffffff)) return null;
    if (!kit || !kit.towers.some((id) => id !== 'beacon')) return null; // a beacon alone hits nothing
    return { kind: 'run', mode: MODES[m[1]], island: isle.id, difficulty: m[3], seed, ...kit, score: Number(m[6]) };
  }
  const link = (c) => {
    if (typeof location === 'undefined' || !location.origin) return '#vs=' + c;
    return location.origin + location.pathname.replace(/index\.html$/, '') + '#vs=' + c;
  };
  // Back to the short form, for the saved run.
  const recode = (v) =>
    v.kind === 'day'
      ? `d.${v.day}.${v.score}`
      : code({ ...v, perks: Object.fromEntries(v.perks.map((id) => [id, true])) }, v.score);
  return { code, parse, link, recode };
})();
