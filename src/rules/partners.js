// Partners: which towers would react with each other from where they stand. The reactions themselves are in rules.js; this
// only reads them, so that a player sees "Melt with Frost" before paying and not first as a word in the fight.
//   reactionOf(a, b)                 the reaction two towers set off together, or null. a, b: { key, def, fused, eff }
//   partnersAt(t, x, y, range)       standing towers that would react with t from there, most shared road first:
//                                    [{ t, kind, share }], share in tiles of road both reach
// Part of the IsoGame scene: methods go on IsoGame.prototype (see src/scene/iso.js).
'use strict';

// What each reaction does, in as few words as a label has room for.
const PARTNER_WORD = {
  melt: 'x1.5 damage',
  superconduct: '25% more damage',
  overload: 'explosions',
  shatter: 'x1.6 damage',
  wildfire: 'burns up the poison',
  prism: 'hits three more',
  photosynth: 'longer holds',
};
const PARTNER_ROAD = 1; // tiles of road both must reach before it counts
const PARTNERS_MAX = 4;

// The elements a tower leaves on foes. A beacon leaves light only once it has a beam.
function elementsOf(t) {
  const own = t.key === 'beacon' && !(t.eff && t.eff.beam) ? null : AURA_OF[t.def.type],
    more = t.fused && t.fused.aura;
  return own && more && own !== more ? [own, more] : own ? [own] : more ? [more] : [];
}
globalThis.reactionOf = function reactionOf(a, b) {
  const A = elementsOf(a),
    B = elementsOf(b);
  for (const [P, Q] of [
    [A, B],
    [B, A],
  ])
    for (const p of P) for (const [aura, kind] of REACT_WITH[p] || []) if (Q.includes(aura)) return kind;
  const phys = (t) => t.def.type === 'phys';
  if ((phys(a) && b.eff && b.eff.shatter) || (phys(b) && a.eff && a.eff.shatter)) return 'shatter';
  if ((A.includes('light') && B.includes('poison')) || (B.includes('light') && A.includes('poison')))
    return 'photosynth';
  return null;
};

Object.assign(IsoGame.prototype, {
  partnersAt(t, x, y, range) {
    const out = [],
      road = this.roadSamples(),
      R2 = range * range;
    for (const o of this.towers) {
      if (o === t || (o.x === x && o.y === y) || !o.eff) continue;
      const kind = reactionOf(t, o);
      if (!kind) continue;
      const r2 = o.eff.range * o.eff.range;
      let n = 0;
      for (const p of road)
        if (
          (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) <= R2 &&
          (p.x - o.x) * (p.x - o.x) + (p.y - o.y) * (p.y - o.y) <= r2
        )
          n++;
      if (n / 2 >= PARTNER_ROAD) out.push({ t: o, kind, share: n / 2 });
    }
    return out.sort((a, b) => b.share - a.share).slice(0, PARTNERS_MAX);
  },
  // The same for a standing tower, worked out again only when a tower came, went or changed: the map asks every frame.
  matesOf(t) {
    const M = this.mates || (this.mates = { t: null, key: '', list: [] }),
      key = this.towers
        .map((o) => [o.key, o.c, o.r, o.eff.range, o.fused ? o.fused.with : '', o.nodes.length])
        .join(' ');
    if (M.t !== t || M.key !== key) {
      Object.assign(M, { t, key, list: this.partnersAt(t, t.x, t.y, t.eff.range) });
      M.list.links = this.partnerLinks(M.list, t.x, t.y);
    }
    return M.list;
  },
  // The threads the map draws for them (placement.js), in the colour of each reaction.
  partnerLinks(list, x, y) {
    return list.map((p) => ({ x0: x, y0: y, x1: p.t.x, y1: p.t.y, color: REACTIONS[p.kind].color }));
  },
  // "Melt with Frost: x1.5 damage", one line for each reaction, at most two.
  partnerText(list) {
    const seen = new Set();
    return list
      .filter((p) => !seen.has(p.kind) && seen.add(p.kind))
      .slice(0, 2)
      .map(
        (p) => `${REACTIONS[p.kind].name} with ${p.t.fused ? p.t.fused.name : p.t.def.name}: ${PARTNER_WORD[p.kind]}`,
      );
  },
});
