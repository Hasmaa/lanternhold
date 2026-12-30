// World 3D effects: projectiles, particles, rings, lightning, abilities and weather.
//
// Real geometry: arrows, cannon balls, ice, rocks and clods (lit, with shadows). Everything else is a sprite or a ribbon
// placed in logical screen px (the space of proj()): `ground` sprites lie flat on the land, `air` sprites and ribbons
// stand on a ground line (`D`, screen y) that gives them true depth, so smoke passes behind a tower and an enemy stands
// in front of its own explosion. D = NONE draws over everything. All batches use premultiplied blending, so glowing and
// solid sprites share one draw call (add = 1 only adds light, add = 0 covers). Hot colours stay saturated: they bloom in
// their own hue. Combat effects run on game.gameTime (they pause), weather on real time.
//
// This module listens to td:* events and draws every effect itself; from the 2D game it reads only the edge flash. Shots
// follow the flight data of td:shot: they leave the muzzle, take `flight` ms and end where the hit is worked out. It emits
// td:lightning { sx, sy, dist, power } when a storm bolt strikes.
//
// This file is the engine: shaders, batches, particles, debris, ribbons, shots, weather. The rest of the show lives in parts
// (fx_magic.js: fusions, reactions, thorns, burning and poisoned ground; fx_moments.js: abilities, boss spells, ceremonies),
// which push { init(K), frame(game, dt, time), on: { event: fn }, clear() } to W3.fxParts and draw with the toolkit K.
'use strict';

W3.register(
  'fx',
  (() => {
    // ---------- sprite shapes (the numbers are used in FRAG) ----------
    const GLOW = 0,
      STREAK = 1,
      PUFF = 2,
      RING = 3,
      SHARD = 4,
      FLARE = 5,
      FLAKE = 6,
      COIN = 7,
      FLAME = 8,
      SIGIL = 9,
      SCORCH = 10,
      FROST = 11,
      RETICLE = 12,
      VIGNETTE = 13,
      DOME = 14,
      CHIP = 15,
      RAYS = 16,
      HAZE = 17,
      CRATER = 18,
      PILLAR = 19,
      POOL = 20,
      VENOM = 21,
      TELE = 22,
      EMBLEM = 23,
      FLOWER = 24,
      LEAFLET = 25,
      CRACKS = 26,
      DAWN = 27,
      LAMP = 28,
      ROOTS = 29,
      TIDE = 30;
    // The ground batch only knows the marks that lie flat, the air batch only the rest (GLOW, RING and FLOWER are in both), so each
    // shader stays short. EMBLEM kinds (its k): what a reaction looks like. TELE looks (its m): whose spell it is.
    const E_DROP = 0,
      E_HEX = 1,
      E_STAR = 2,
      E_GEM = 3,
      E_SWIRL = 4,
      E_BLOSSOM = 5,
      E_SKULL = 6;
    // ribbon looks (the numbers are used in RFRAG)
    const BOLT = 0,
      WIND = 1,
      SMOKE = 2,
      STREAM = 3,
      ICE = 4,
      LINE = 5;
    const STRIDE = 16,
      TAU = Math.PI * 2,
      NO_LIST = [],
      NONE = 1e6;
    const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
    // Tile to screen and back into an object that is already there, for everything that runs each frame.
    const pj = (x, y, o) => {
      o.x = OX + (x - y) * 24;
      o.y = OY + (x + y) * 12;
      return o;
    };
    const un = (sx, sy, o) => {
      const a = (sx - OX) / 24,
        b = (sy - OY) / 12;
      o.x = (a + b) / 2;
      o.y = (b - a) / 2;
      return o;
    };
    const G1 = { x: 0, y: 0 },
      F1 = { x: 0, y: 0 };
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v),
      lerp = (a, b, k) => a + (b - a) * k,
      pick = (l) => l[Math.floor(Math.random() * l.length)];
    const LUT = new Float32Array(256).map((_, i) => Math.pow(i / 255, 2.2));

    // Depth of a screen point that stands on ground line g: the ground under it, minus what its height brings it closer.
    const DEPTH = `
    float gz(vec2 w) { float a = (w.x - OX_) / 24., b = (w.y - OY_) / 12.; vec4 k = projectionMatrix * viewMatrix * vec4((a + b) * .5 * U_, 0., (b - a) * .5 * U_, 1.); return k.z / k.w; }
    float airz(vec2 w, float g, float bias) { if (g > 9e5) return -.999; float n = -projectionMatrix[2][2]; return gz(vec2(w.x, max(w.y, g))) - (max(0., g - w.y) * .577 + 5. + bias) * n; }`;
    const VERT = `
    attribute vec4 iPos, iA, iCol, iB;
    uniform vec4 uView; uniform float uGround;
    varying vec2 vP, vL; varying vec4 vA, vCol, vB; varying float vG;
    ${DEPTH}
    void main() {
      float c = cos(iA.x), s = sin(iA.x);
      vec2 q = position.xy * 2.; vP = q;
      vec2 o = mat2(c, s, -s, c) * (q * iPos.zw);
      vL = vec2(-.62, -.62) * mat2(c, s, -s, c);
      if (uGround > .5) o.y *= .5;
      vec2 w = iPos.xy + o; float z = uGround > .5 ? gz(w) - .012 : airz(w, iB.z, iB.w);
      vA = iA; vCol = iCol; vB = iB; vG = floor(iB.x) / 31.; vB.x = fract(iB.x) * 2.;
      gl_Position = vec4((w - uView.xy) / (uView.zw * .5) * vec2(1., -1.), z, 1.);
    }`;
    const COMMON = `
    float n3(vec2 p) { return w3noise(p) * .5 + w3noise(p * 2.1 + 9.) * .27 + w3noise(p * 4.3 + 4.) * .15 + w3noise(p * 8.7 + 2.) * .08; }
    vec3 ramp(float h) { return mix(mix(mix(vec3(.1, .012, .01), vec3(.62, .05, .01), smoothstep(.0, .25, h)), vec3(1.6, .3, .02), smoothstep(.2, .55, h)), vec3(2.5, 1.05, .17), smoothstep(.55, 1., h)); }
    vec3 deep(vec3 c, float e) { float h = max(c.r, max(c.g, c.b)) + 1e-4; return pow(c / h, vec3(e)) * h; }
    // Enemies come first: where hits crowd together, a sprite thins out over a body, so the figure stays readable inside a blaze.
    uniform sampler2D uFig; uniform float uFigOn;
    float clear(float g) { return uFigOn * g > .01 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > 0. ? 1. - .9 * g : 1.; }`;
    const FRAG = `
    uniform float uGT;
    varying vec2 vP, vL; varying vec4 vA, vCol, vB; varying float vG;
    ${COMMON}
    void main() {
      vec2 p = vP; float r = length(p), a = 0., add = vB.x, sd = vA.z, k = vA.w, m = vB.y; int t = int(vA.y + .5);
      vec3 c = vCol.rgb; float hot = max(c.r, max(c.g, c.b));
      if (t == ${GLOW}) { a = max(0., 1. - r); a *= a; }
      #ifndef GROUND
      else if (t == ${STREAK}) {
        float u = (p.x + 1.) * .5, w = mix(.12, 1., u) * sqrt(max(0., 1. - smoothstep(.8, 1., u))) + .001, y = abs(p.y) / w;
        float core = 1. - smoothstep(.1, .55, y); a = (1. - smoothstep(.0, 1., y)) * u * u * .6 + core * u; c = mix(deep(c, 1.7), c * 1.15, core * u);
      } else if (t == ${PUFF}) {
        vec2 q = p * 1.55 + sd * 37.; q += (vec2(w3noise(q * 1.3 + m), w3noise(q * 1.3 + 7. - m)) - .5) * .9; float n = n3(q), d = 1. - r * 1.12 + (n - .5) * 1.15 - m;
        a = smoothstep(.0, .5, d); if (a < .004 || r > 1.) discard;
        a *= 1. - smoothstep(.82, 1., r);
        float n2 = n3(q + vL * .5), d2 = 1. - length(p + vL * .42) * 1.12 + (n2 - .5) * 1.15 - m;
        float lit = clamp(.5 + (d - d2) * .95, 0., 1.);
        c *= mix(vec3(.46, .44, .6), vec3(1.4, 1.25, 1.05), lit);
        float h = k * (.55 + d * .8) + (n - .5) * .7 * step(.01, k); h *= smoothstep(.0, .12, k);
        c = mix(c, ramp(h), smoothstep(.1, .4, h));
      }
      #endif
      else if (t == ${RING}) {
        float w = fwidth(r), e = abs(r - .93), an = atan(p.y, p.x), n = w3noise(vec2(an * 3., sd * 40.)), fil = w3noise(vec2(an * 22., r * 2.5 + sd * 9.));
        float line = 1. - smoothstep(w * .5, w * 1.4 + k * .045, e); line *= .55 + .45 * n;
        float tail = smoothstep(.93 - k * .75, .93, r) * step(r, .93); tail *= tail * (.3 + .4 * n + .7 * fil * fil);
        a = line + tail * .6; c = mix(deep(c, 1.5), c * 1.15, line);
      }
      else if (t == ${FLOWER}) { // k petals that open as m goes from 0 to 1
        float an = atan(p.y, p.x) + sd * 6.28, pt = abs(cos(an * k * .5)), open = mix(.22, 1., m), R = (.34 + .6 * pow(pt, .55)) * open, w = fwidth(r) * 1.4;
        a = 1. - smoothstep(R - w, R, r); float u = r / max(R, .01);
        c *= mix(.5, 1.25, u * u) * (.8 + .3 * dot(p, vL) + .16 * smoothstep(.12, .0, 1. - pt)); c = mix(c, vec3(1.7, 1.05, .16) * hot, smoothstep(.27, .2, r / open));
      }
      #ifndef GROUND
      else if (t == ${SHARD}) {
        float d = abs(p.x) + abs(p.y), w = fwidth(d); a = 1. - smoothstep(1. - w * 1.5, 1., d);
        float f = .55 + .5 * smoothstep(-.05, .05, dot(p, vec2(vL.x * .4, vL.y))) + .35 * smoothstep(-.04, .04, p.x * .6 + p.y * .2);
        c = c * f + vec3(.9, 1.1, 1.3) * hot * exp(-abs(p.y) * 16.) * .5;
      } else if (t == ${FLARE}) {
        vec2 q = abs(p); float s = pow(max(0., 1. - q.x), 2.) * exp(-q.y * 26.) + pow(max(0., 1. - q.y), 2.) * exp(-q.x * 26.);
        float core = exp(-r * r * 26.); a = core + s * .9 + pow(max(0., 1. - r), 3.) * .25; c = mix(deep(c, 1.6), mix(c, vec3(hot), .25), clamp(core + s * .3, 0., 1.));
      } else if (t == ${FLAKE}) { // a six-armed snow crystal
        float an = atan(p.y, p.x) / 1.0472, f = abs(fract(an + .5) - .5) * 1.0472, x = r * cos(f), y = r * sin(f), w = min(fwidth(r) * .7, .09) + .022;
        a = (1. - smoothstep(w * .6, w * 1.9, y)) * step(x, .95);
        for (int i = 0; i < 2; i++) { float b = .42 + float(i) * .28; a = max(a, (1. - smoothstep(w * .6, w * 1.9, abs(y - (x - b) * 1.4) * .6)) * step(b, x) * step(x, b + .2 - float(i) * .05)); }
        a = max(a, exp(-r * r * 40.)) + .10 * max(0., 1. - r);
      } else if (t == ${COIN}) {
        float w = fwidth(r) * 1.3, up = dot(p, vL); a = 1. - smoothstep(1. - w, 1., r);
        c *= mix(.42, 1.25, smoothstep(-.7, .7, up)); c = mix(c, c * .6, smoothstep(.1, .02, abs(r - .72))); c += vec3(1.6, 1.2, .5) * smoothstep(.16, .0, length(p - vL * .55)) * hot * .6;
      } else if (t == ${FLAME}) { // a standing tongue of fire: its foot is at the bottom of the quad
        float h = (1. - p.y) * .5, T = uGT * (1. + .3 * sd), n = w3noise(vec2(p.x * 1.9 + sd * 40., h * 2.4 - T * 4.6)), n2 = w3noise(vec2(p.x * 4.4 - sd * 17., h * 4.6 - T * 8.4));
        float w = .66 * pow(max(0., 1. - h), .75) * smoothstep(-.42, .12, h) + .02, x = abs(p.x + (n - .5) * h * 1.5) / w;
        float b = 1. - smoothstep(.1, 1., x + (n2 - .42) * (h * 1.7 + .15)); a = smoothstep(.02, .4, b) * smoothstep(.0, .16, h + (1. - x) * .07 - .03);
        c = ramp(clamp(b * (1.18 - h * .85) * k, 0., 1.)) * c;
      } else if (t == ${EMBLEM}) { // the shape of a reaction (k), m = how far it has run: it snaps open, stands, comes apart
        int e = int(k + .5); float w = fwidth(r) * 1.2, an = atan(p.x, -p.y), d = 1., in2 = 0., go = smoothstep(.45, 1., m);
        if (e == ${E_DROP}) { // a drop of melt water with a flame inside
          float u = clamp((p.y + .86) / 1.5, 0., 1.), hw = .6 * pow(u, 1.25) * sqrt(max(0., 1. - pow(max(0., (p.y - .0) / .64), 2.))); d = p.y < .64 && p.y > -.86 ? (abs(p.x) - hw) * .8 : .3;
          float u2 = clamp((p.y + .34) / .8, 0., 1.), h2 = .3 * pow(u2, 1.1) * sqrt(max(0., 1. - pow(max(0., (p.y - .2) / .3), 2.))); in2 = smoothstep(w, -w, abs(p.x + .08 * sin(p.y * 9. + uGT * 9.)) - h2) * step(p.y, .5);
        } else if (e == ${E_HEX}) { // a hexagon of armour plate that splits
          vec2 q = p - normalize(p + 1e-4) * go * .16; float s3 = floor((atan(q.y, q.x) / 6.28318 + .5) * 6.); q = p - vec2(cos((s3 - 2.5) * 1.0472), sin((s3 - 2.5) * 1.0472)) * go * .2;
          d = max(abs(q.x) * .866 + abs(q.y) * .5, abs(q.y)) - .74; float sp = abs(fract(atan(q.y, q.x) / 1.0472) - .5); in2 = smoothstep(.5 - .035 / max(r, .12), .5, sp) * step(d, 0.) + .8 * smoothstep(w * 2.4, w, abs(d + .27));
        } else if (e == ${E_STAR}) { // eight spikes, long and short
          float c8 = pow(abs(cos(an * 4.)), 7.), lg = step(.0, cos(an * 4.)); d = r - mix(.26, mix(.6, .97, lg), c8); in2 = smoothstep(.3, .0, r);
        } else if (e == ${E_GEM}) { // a cut gem, its four facets drifting apart
          vec2 g = p - sign(p) * go * vec2(.16, .2); d = max(abs(g.x) * 1.35 + abs(g.y) * .9 - .8, -min(abs(p.x), abs(p.y)) + go * .1 - .001); if (sign(g.x) != sign(p.x) || sign(g.y) != sign(p.y)) d = .3;
          in2 = smoothstep(w * 2., w * .8, abs(abs(g.x) * 1.35 + abs(g.y) * .9 - .42)) + .7 * smoothstep(w * 2., w * .8, min(abs(g.x), abs(g.y))) * step(.42, abs(g.x) * 1.35 + abs(g.y) * .9);
        } else if (e == ${E_SWIRL}) { // three arms of green fire
          float t3 = fract(an * 3. / 6.28318 - r * 1.15 + m * 1.3) - .5; d = (abs(t3) - .3 * (1. - r) - .05) * r * 1.4; if (r < .16) d = min(d, r - .2); if (r > .97) d = .3; in2 = smoothstep(.12, .0, abs(t3)) * (1. - r);
        } else if (e == ${E_BLOSSOM}) { // a flower of light
          float pt = abs(cos(an * 3.)), R = .3 + .62 * pow(pt, .6); d = r - R; in2 = smoothstep(.24, .16, r) + .5 * smoothstep(.1, .0, 1. - pt) * step(.24, r);
        } else { float hd = length(p * vec2(1., .92) + vec2(0., .14)) - .6; float jaw = max(abs(p.x) - .32, abs(p.y - .5) - .26); d = min(hd, jaw); float ey = length(vec2(abs(p.x) - .25, p.y + .06)) - .17; d = max(d, -ey); in2 = step(.3, p.y) * smoothstep(.06, .03, abs(abs(p.x) - .11)); }
        float edge = 1. - smoothstep(w * 1.1, w * 2.6, abs(d)), body = smoothstep(w, -w, d), halo = exp(-max(d, 0.) * 9.) * .32 * step(r, 1.) * (1. - r);
        a = max(max(edge, body * mix(.42, .16, go)), max(halo, clamp(in2, 0., 1.) * body * .9)); c = mix(deep(c, 1.7) * .7, c * 1.25, clamp(edge + in2 * body, 0., 1.)); a *= 1. - go * go;
      } else if (t == ${LEAFLET}) { // a leaf along x
        float w = fwidth(p.y) * 1.5, h = .42 * (1. - p.x * p.x) * (1.1 - .35 * p.x); a = 1. - smoothstep(h - w, h, abs(p.y)); c *= .7 + .45 * step(0., p.y * sign(vL.y + .001)) + .3 * smoothstep(.09, .02, abs(p.y)) + .2 * p.x;
      } else if (t == ${LAMP}) { // a paper lantern with a flame in it
        float w = fwidth(r) * 1.5, h = p.y * 1.02, hw = .5 + .18 * h - .22 * pow(max(0., -h - .35), 1.5) * 2., body = (1. - smoothstep(hw - w, hw, abs(p.x))) * smoothstep(-.86, -.78, h) * (1. - smoothstep(.62, .68, h));
        float fl = exp(-dot(p - vec2(0., .5), p - vec2(0., .5)) * 3.4), rib = smoothstep(.1, .0, abs(fract(h * 3.2) - .5) * .5) * .16; float hal = max(0., 1. - r); hal *= hal;
        a = max(body * .95, hal * .4); c = c * (body * (.42 + 1.5 * fl - rib) + (1. - body) * .8) + vec3(1.6, 1., .4) * hot * smoothstep(.16, .0, length((p - vec2(0., .55)) * vec2(1., .7))) * body;
      }
      #endif
      #ifdef GROUND
      else if (t == ${SIGIL}) { // a rune circle drawn by a sweeping hand (m = how much of it is there), k points
        float w = fwidth(r) * 1.1, an = atan(p.y, p.x), sw = fract(an / 6.28318 + .75), T = uGT * .5;
        float on = smoothstep(sw - .02, sw + .02, m * 1.04), l1 = 1. - smoothstep(w, w * 2.4, abs(r - .95)), l2 = 1. - smoothstep(w, w * 2.4, abs(r - .74));
        float g = (an + T) * 14. / 6.28318, id = floor(g), gx = fract(g) - .5, gy = (r - .845) / .16; vec2 q = vec2(gx * 2.4, gy * 2.); float rune = 0.;
        for (int i = 0; i < 3; i++) { float h1 = w3hash(vec2(id, float(i) + sd * 9.)), h2 = w3hash(vec2(id + 31., float(i) + sd * 5.)); vec2 d = normalize(vec2(h1 - .5, h2 - .5) + .01), o = q - vec2(h2 - .5, h1 - .5) * .7; rune = max(rune, (1. - smoothstep(.1, .24, abs(dot(o, vec2(-d.y, d.x))))) * step(abs(dot(o, d)), .45)); }
        rune *= step(abs(q.x), .8) * step(abs(q.y), .8);
        float s = 6.28318 / k, st = 0.; for (int i = 0; i < 2; i++) { float b = mod(an - T * .7 + float(i) * s * .5, s) - s * .5; st = max(st, 1. - smoothstep(w, w * 2.6, abs(r * cos(b) - .7 * cos(s * .5)))); }
        st *= step(r, .72); a = (l1 + l2 * .7 + rune * .8 + st * .55 + .10 * smoothstep(.2, .95, r) * step(r, .95)) * on; a += .9 * smoothstep(.05, .0, abs(sw - m)) * step(m, .99) * step(.7, r) * step(r, .97);
      } else if (t == ${SCORCH}) {
        float an = atan(p.y, p.x), n = n3(p * 2.6 + sd * 31.), ry = w3noise(vec2(an * 4.5, sd * 50.));
        float d = 1.12 - r * (1.3 - ry * .4) + (n - .5) * .75; a = smoothstep(.08, .5, d);
        vec2 v = p * 5. * m + (vec2(w3noise(p * 9. * m), w3noise(p * 9. * m + 5.)) - .5) * .7; float rg = (1. - abs(w3noise(v + sd * 13.) * 2. - 1.)) * (1. - .3 * abs(w3noise(v * 2.3 + 3.) * 2. - 1.));
        float h = smoothstep(.8, .96, rg) * smoothstep(.2, .75, d) * smoothstep(.3, .6, w3noise(p * 2.6 * m + sd * 40. + uGT * .15)) * k;
        c = mix(vec3(.022, .014, .012), vec3(.07, .045, .035), n); a *= .9; c += ramp(h * .8) * h * 1.3;
      } else if (t == ${CRATER}) { // a bowl with a raised lip, thrown-out earth and a pool of melted rock that cools (k)
        float an = atan(p.y, p.x), n = n3(p * 3.2 + sd * 31.), wob = (w3noise(vec2(cos(an), sin(an)) * 1.7 + sd * 20.) - .5) * .2, R = r * (1. + wob * 1.3), ry = w3noise(vec2(an * 7., sd * 50.)) * w3noise(vec2(an * 17., sd * 21.));
        float side = dot(normalize(p + 1e-4), normalize(vL)); // + towards the sun
        float bowl = 1. - smoothstep(.42, .56, R + (n - .5) * .1), lip = smoothstep(.1, .0, abs(R - .57 - (n - .5) * .08));
        float ej = smoothstep(.0, .5, 1. - smoothstep(.5, .72 + ry * .75, R) + (n - .5) * .5) * step(.4, R);
        vec3 earth = mix(vec3(.05, .032, .024), vec3(.15, .095, .06), n);
        c = earth * (.75 + .5 * side); c = mix(c, earth * (1.5 + 1.7 * side), lip); c = mix(c, vec3(.03, .018, .016) * (1. - .75 * side * smoothstep(.1, .5, R)), bowl); a = max(ej * .85, max(bowl, lip * .95));
        vec2 v = p * 4.2 + (vec2(w3noise(p * 7. + uGT * .1), w3noise(p * 7. + 5.)) - .5) * .8; float rg = 1. - abs(w3noise(v + sd * 13.) * 2. - 1.), rg2 = 1. - abs(w3noise(v * 2.1 + 3.) * 2. - 1.);
        float pool = smoothstep(.42 * k + .02, .0, R - .02 + (n - .5) * .22), h = max(pool * (.55 + .5 * w3noise(p * 5. - uGT * .35)) * smoothstep(.15, .8, k), (smoothstep(.8, .97, rg) + .6 * smoothstep(.86, .98, rg2)) * smoothstep(.95, .3, R) * smoothstep(0., .25, k) * (.55 + .45 * k));
        c = mix(c, ramp(h * (.5 + .5 * k)), smoothstep(.06, .35, h)); a = max(a, smoothstep(.1, .4, h)); a *= 1. - smoothstep(.88, 1., r);
      } else if (t == ${FROST}) {
        float an = atan(p.y, p.x) / 6.28318 + .5, N = 11., id = floor(an * N + sd * 7.), f = abs(fract(an * N + sd * 7.) - .5), ln = .45 + .55 * w3hash(vec2(id, sd * 91.));
        float n = n3(p * 3. + sd * 31.), fr = f * r * .571, wd = .016 / sqrt(m) + .008, sp = (1. - smoothstep(wd * .3, wd, fr + (n - .5) * .03 * r)) * step(r, ln * k);
        float br = abs(fract((r * 1.1 - fr * 1.3) * 7. * sqrt(m)) - .5); sp = max(sp, (1. - smoothstep(.06, .14, br)) * step(fr, (ln - r) * .3 * r + .01) * step(r, ln * k) * .6); sp *= 1. - r * .5;
        float e = max(k, .01), rime = smoothstep(.05, .7, 1. - r / e + (n - .5) * .8), front = .55 * smoothstep(.13, .0, abs(r - e * .86 + (n - .5) * .18)) * (1. - smoothstep(.85, 1., k)); // the creeping front glitters
        vec2 gc = floor(p * 34. * sqrt(m)); float gl = step(.965, w3hash(gc + sd)) * pow(.5 + .5 * sin(uTime * 2.3 + w3hash(gc) * 40.), 6.) * rime;
        a = clamp(rime * .46 + sp * .85 + front * .8 + gl, 0., 1.); c = mix(c * vec3(.50, .76, 1.05), c * 1.45, clamp(sp + front, 0., 1.)) + c * gl * 1.6;
      } else if (t == ${RETICLE}) {
        float w = fwidth(r) * 1.1, an = atan(p.y, p.x), T = uTime;
        float o = 1. - smoothstep(w, w * 2.2, abs(r - .95)), ds = (1. - smoothstep(w * 1.6, w * 3., abs(r - .83))) * smoothstep(.42, .5, abs(fract(an * 8. / 6.28318 + T * .22) - .5) * 1.6);
        float pu = fract(T * .7), pr = (1. - smoothstep(w, w * 5., abs(r - (.95 - pu * .75)))) * pu * (1. - pu) * 2.4;
        if (k < 5.) {
          float s4 = abs(fract((an + T * -.35) * k / 6.28318) - .5) / k * 6.28318 * r, tick = (1. - smoothstep(w * 1.2, w * 2.4, s4)) * step(.28, r) * step(r, .62) * smoothstep(.28, .6, r);
          float arrow = (1. - smoothstep(w, w * 2., abs(s4 - (r - .5) * .7))) * step(.5, r) * step(r, .68);
          float n = n3(p * 5. + vec2(0., -T * .5)), em = smoothstep(.62, .8, n) * smoothstep(1., .5, r) * .35;
          a = o + ds * .9 + pr * .7 + tick * .6 + arrow * .9 + .16 * smoothstep(.2, 1., r) * step(r, .95) + (1. - smoothstep(.03, .05, r)) + em * step(r, .95);
        } else if (k > 7.) { // the snare: a wreath of leaves on a winding stem, roots reaching in
          float st = r - .8 - .045 * sin(an * 9. + T * .6), stem = 1. - smoothstep(w * 1.4, w * 3., abs(st)), s9 = an * 18. / 6.28318 + T * .19, id = floor(s9), sg = mod(id, 2.) * 2. - 1.; vec2 q = vec2(fract(s9) - .5, (r - .8 - sg * .075) / .1); float tilt = q.x * 2.2 + q.y * .5 * sg;
          float lf = 1. - smoothstep(.0, .16, abs(tilt) - .55 * sqrt(max(0., 1. - q.y * q.y))), aw = an + (w3noise(vec2(r * 3., 4.)) - .5) * 1.4 * r + T * .05, rt = 1. - smoothstep(.01, .034, abs(fract(aw * 7. / 6.28318) - .5) * r);
          a = o + stem * .9 + lf * .75 * step(abs(q.y), 1.) + rt * .55 * step(r, .7) * smoothstep(.06, .3, r) + pr * .6 + .12 * step(r, .95);
        } else { // the nova: a slowly turning ice crystal whose arms branch, inside the same ring
          float f0 = an + T * .16, f = abs(fract(f0 / 1.0472) - .5) * 1.0472, y = r * sin(f), x = r * cos(f), brt = .75 + .25 * sin(T * 2.2);
          float g = (1. - smoothstep(w * .9, w * 2.4, y)) * step(x, .78);
          for (int i = 0; i < 4; i++) { float b = .2 + float(i) * .15; g = max(g, (1. - smoothstep(w * .8, w * 2.2, abs(y - (x - b) * 1.2) * .64)) * step(b, x) * step(x, b + .13 - abs(float(i) - 1.) * .02)); }
          float hex = r * cos(mod(f0, 1.0472) - .5236), hx = 1. - smoothstep(w, w * 2.4, abs(hex - .16)), n = n3(p * 4. + sd);
          a = o + ds * .7 + pr * .8 + g * brt + hx * .8 + smoothstep(.55, 1., r + (n - .5) * .4) * step(r, .95) * .34;
        }
      } else if (t == ${POOL}) { // burning ground: running fire on a dark crust. k = strength
        vec2 v = p * 2.7 + vec2(w3noise(p * 3. + uGT * .5), w3noise(p * 3. + 7. - uGT * .42)) * 1.3; float n = n3(p * 2.1 + sd * 31.), d = 1. - r + (n - .5) * .55; a = smoothstep(.04, .2, d) * .94;
        float rg = 1. - abs(w3noise(v + sd * 9. - vec2(0., uGT * .7)) * 2. - 1.), rg2 = 1. - abs(w3noise(v * 2.1 - uGT * .5) * 2. - 1.), h = smoothstep(.02, .5, d) * (.16 + .62 * rg * rg + .3 * rg2 * rg2) * k + .5 * smoothstep(.2, .08, d) * smoothstep(.02, .1, d) * k * n;
        c = mix(mix(vec3(.03, .014, .012), vec3(.09, .05, .04), n), ramp(h), smoothstep(.12, .42, h)); a *= clamp(k * 2.5, 0., 1.);
      } else if (t == ${VENOM}) { // a poison pool: slow green swirls and bubbles that swell and burst
        vec2 q = p * 1.7 + sd * 20.; q += (vec2(w3noise(q * 1.4 + uGT * .22), w3noise(q * 1.4 + 9. - uGT * .2)) - .5) * 1.1; float n = n3(q), d = 1. - r + (n - .5) * .6; a = smoothstep(0., .4, d) * (.42 + .4 * n);
        vec2 g = p * 4.6 + sd * 7., id = floor(g), f = fract(g) - .5; float h = w3hash(id + sd * 50.), T = fract(uGT * (.35 + h * .5) + h * 9.), R = .4 * sqrt(T), l = length(f - (vec2(h, fract(h * 7.13)) - .5) * .25);
        float b = (smoothstep(.09, .02, abs(l - R)) + .35 * step(l, R)) * (1. - T) * step(.42, h) * smoothstep(.1, .45, d); c = mix(deep(c, 1.5) * .35, c * 1.1, n * n * 1.4) + c * b * 1.1; a = clamp(a + b * .5, 0., 1.) * k;
      } else if (t == ${TELE}) { // a warning on the ground: a dark disc that fills with light from the middle; full = it strikes. k = fill, m = whose
        float w = fwidth(r) * 1.1, an = atan(p.y, p.x), f = .95 * k, body = 1. - smoothstep(.95, .95 + w, r), in1 = 1. - smoothstep(f - w, f + w, r), pat = 0.; int o = int(m + .5);
        if (o == 0) { float s8 = abs(fract(an * 8. / 6.28318 + uGT * .03) - .5); pat = (1. - smoothstep(w, w * 2.2, abs(r - .8))) * step(s8, .4) + (1. - smoothstep(w, w * 2.2, abs(r - .6))) * step(s8, .36) + (1. - smoothstep(.02, .05, abs(s8 - .4) * r)) * step(.6, r) * step(r, .8); }
        else if (o == 1) { pat = smoothstep(.5, .95, sin(r * 24. - uGT * 5. + 3.5 * w3noise(p * 3.4 + uGT * .5))) * .8; }
        else if (o == 2) { vec2 v = p * 3.4 + (vec2(w3noise(p * 6. + sd * 9.), w3noise(p * 6. + 5.)) - .5) * .8; float rg = 1. - abs(w3noise(v + sd * 13.) * 2. - 1.); pat = smoothstep(.86, .97, rg) * 1.2; }
        else if (o == 3) { float s7 = abs(fract((an + .5 * sin(r * 8. + sd * 9.)) * 7. / 6.28318) - .5) * r; pat = 1. - smoothstep(.012, .035, s7); float th = abs(fract(an * 24. / 6.28318) - .5) * 2.; pat += step(.95 - .13 * (1. - th), r) * step(r, .95) * .8; }
        else if (o == 4) { float T = uGT * .35; for (int i = 0; i < 7; i++) { float b = float(i) * .8976 + T; vec2 n2 = vec2(cos(b), sin(b)); pat = max(pat, (1. - smoothstep(w, w * 2.4, abs(dot(p, n2) - .55))) * step(r, .93)); } pat += .5 * smoothstep(.5, .9, w3noise(vec2(an * 2. + r * 5. - uGT, r * 3.))) * step(r, .9); }
        else { float s4 = abs(fract(an * 12. / 6.28318) - .5); pat = step(s4, .3) * (1. - smoothstep(w, w * 2.4, abs(r - .82))); }
        float ln = 1. - smoothstep(w * 1.3, w * 2.8, abs(r - .95)), ed = smoothstep(f - .2, f, r) * in1, L = clamp(ln + ed * ed * .75 + in1 * .2 + pat * (.2 + .6 * in1), 0., 1.);
        a = max(L, .42 * body); c = mix(c * .05, c * (1. + .5 * smoothstep(.85, 1., k) * in1), L);
      } else if (t == ${CRACKS}) { // the ground splits: k = heat, m = how far the cracks have run
        float n = n3(p * 3. + sd * 31.), an = atan(p.y, p.x) + (w3noise(p * 3.2 + sd * 11.) - .5) * 1.3, N = 9., id = floor(an * N / 6.28318 + sd * 7.), f0 = abs(fract(an * N / 6.28318 + sd * 7.) - .5) * r * 6.28318 / N, ln = (.5 + .5 * w3hash(vec2(id, sd * 91.))) * m, wd = .055 * max(0., 1. - r / max(ln, .01)) + .008;
        float cr = (1. - smoothstep(wd * .5, wd, f0)) * step(r, ln), sh = (1. - smoothstep(wd, wd * 3.2, f0)) * step(r, ln) * .5, mid = smoothstep(.2, .05, r + (n - .5) * .16) * step(.05, m); cr = max(cr, mid);
        a = max(cr, sh); c = mix(vec3(.03, .02, .018), c * ramp(.35 + .65 * k) * k, cr * k);
      } else if (t == ${DAWN}) { // a sunrise that runs over the land: k = where the front is
        float an = atan(p.y, p.x), d = k - r, ry = w3noise(vec2(an * 9., sd * 40.)) * .6 + w3noise(vec2(an * 31., sd * 20. + r * 2.)) * .4, fr = exp(-d * d * 900.) + .35 * exp(-d * d * 90.), tail = smoothstep(.42, .0, d) * step(0., d);
        a = fr * .62 + tail * (.10 + .34 * ry * ry); c = mix(c * vec3(1.1, .5, .32), c, clamp(fr + tail * .6, 0., 1.)); a *= 1. - smoothstep(.86, 1., r);
      } else if (t == ${ROOTS}) { // roots that creep out over the ground, k = how far; c is their colour, lit from the sun's side
        float an = atan(p.y, p.x), h = 0., a1 = 0.; vec2 q = p; float side = 0.;
        for (int i = 0; i < 2; i++) { float N = i == 0 ? 7. : 13., r0 = i == 0 ? 0. : .3, aw = an + (w3noise(vec2(r * 3.1, sd * 40. + float(i) * 7. + floor(an) * .0)) - .5) * 1.9 * r + float(i) * .3, x = fract(aw * N / 6.28318 + sd * 3.), f = (x - .5) * r * 6.28318 / N, id = floor(aw * N / 6.28318 + sd * 3.), ln = (.62 + .38 * w3hash(vec2(id, sd * 77. + float(i)))) * k, wd = (i == 0 ? .05 : .028) * max(0., 1. - r / max(ln, .01)) + .004;
          float l = (1. - smoothstep(wd * .8, wd, abs(f))) * step(r, ln) * step(r0, r); if (l > a1) { a1 = l; side = f / wd * sign(sin(an) * vL.x - cos(an) * vL.y); } h = max(h, (1. - smoothstep(wd, wd * 3., abs(f))) * step(r, ln) * step(r0, r)); }
        a = max(a1, h * .3 * (1. - a1)); c = mix(vec3(.02, .02, .015), c * (.75 + .6 * side), a1);
      } else if (t == ${TIDE}) { // a sheet of water: k = how far it has run, foam at its edge
        float n = n3(p * 2.6 + sd * 19. + uGT * .1), d = k - r + (n - .5) * .2, foam = smoothstep(.1, .02, d) * smoothstep(-.0, .02, d); vec2 v = p * 5. + vec2(w3noise(p * 4. + uGT * .6), w3noise(p * 4. - uGT * .5 + 3.)) * 1.2;
        float ca = pow(1. - abs(w3noise(v) * 2. - 1.), 6.), lc = smoothstep(.62, .75, n3(p * 7. - uGT * .3)) * smoothstep(.45, .0, d); a = step(0., d) * (.5 + .16 * n); c = c * (.55 + .5 * n) + vec3(.55, .8, .85) * ca * .5; c = mix(c, vec3(.92, .98, 1.02), clamp(foam + lc * .6, 0., 1.)); a = max(a, (foam + lc * .5) * .92) * step(0., d);
      }
      #endif
      #ifndef GROUND
      else if (t == ${VIGNETTE}) { a = smoothstep(.45, 1.35, r); }
      else if (t == ${DOME}) {
        float rr = p.y > 0. ? length(p * vec2(1., 2.)) : r; float n = n3(p * 2.4 + vec2(sd * 20., uGT * 1.4)), d = 1. - rr;
        float rim = smoothstep(.55, .02, d) * smoothstep(0., .06, d); a = clamp(rim * (.35 + n) + smoothstep(0., .5, d) * .35 - m * (1.1 - n * .7), 0., 1.) * step(rr, 1.);
        c = mix(ramp(clamp(rim * .8 + n * .5 - m * .5, 0., 1.)) * hot, c * (.5 + .8 * n + rim * .6), k);
      } else if (t == ${RAYS}) {
        float an = atan(p.y, p.x), n = w3noise(vec2(an * 5., sd * 60.)) * w3noise(vec2(an * 13., sd * 20.)), l = .35 + n * 1.5;
        a = smoothstep(.12, .4, n) * (1. - smoothstep(l * .3, l, r)) * smoothstep(m * .9, m * .9 + .25, r + .12) * max(0., 1. - r);
      } else if (t == ${PILLAR}) { // a shaft of light standing on the ground; m = how far it has faded from below
        float h = (1. - p.y) * .5, x = abs(p.x), st = w3noise(vec2(p.x * 7. + sd * 30., h * 2. - uGT * 2.6)) * w3noise(vec2(p.x * 17. - sd * 9., h * 3.5 - uGT * 4.2)) * 2.2;
        float foot = smoothstep(.0, .14, h - .05 * x * x), bx = (1. - x * x) * foot, rim = smoothstep(.4, .74, x) * smoothstep(1., .74, x); a = (.34 * bx * bx + rim * foot * .26) * (.35 + st) * pow(max(0., 1. - h), 1.5) * smoothstep(m - .3, m + .05, h + .02);
      } else if (t == ${HAZE}) {
        float y = p.y * 5. + uGT * 3.2, w1 = sin(p.x * 7. + y * 1.7 + w3noise(vec2(p.x * 3. + sd * 9., y)) * 6.);
        a = smoothstep(.55, 1., w1) * smoothstep(1., .2, r) * .5;
      }
      #endif
      else { // CHIP
        float an = atan(p.y, p.x), e = .78 + .16 * sin(an * 3. + sd * 40.) + .06 * sin(an * 5. + sd * 9.); a = 1. - smoothstep(e - fwidth(r) * 1.5, e, r);
        c *= .5 + .95 * smoothstep(-.35, .45, dot(p, vL));
      }
      a *= vCol.a; if (a < .003) discard; a *= clear(vG);
      gl_FragColor = vec4(c * a, clamp(a, 0., 1.) * (1. - add));
    }`;
    // Ribbons: vA = (v across -1..1, u along in px, look, seed), vB = (add, k: age or heat, how far +v faces the light).
    const RVERT = `
    attribute vec4 rP, rA, rC, rB; uniform vec4 uView; varying vec4 vA, vCol, vB;
    ${DEPTH}
    void main() { vA = rA; vCol = rC; vB = rB; float z = rP.w > .5 ? gz(rP.xy) - .012 : airz(rP.xy, rP.z, 0.); gl_Position = vec4((rP.xy - uView.xy) / (uView.zw * .5) * vec2(1., -1.), z, 1.); }`;
    const RFRAG = `
    uniform float uGT; varying vec4 vA, vCol, vB;
    ${COMMON}
    void main() {
      float v = vA.x, u = vA.y, sd = vA.w, add = vB.x, k = vB.y, y = abs(v), a = 0.; int t = int(vA.z + .5); vec3 c = vCol.rgb; float hot = max(c.r, max(c.g, c.b));
      if (t == ${BOLT}) { // a coloured core, its own deeper hue round it, violet at the edge
        float core = 1. - smoothstep(.07, .2, y), halo = pow(max(0., 1. - y), 2.6), fl = .8 + .4 * w3noise(vec2(u * .12 - uGT * 40., sd * 90.));
        a = clamp(halo * .62 * fl + core, 0., 1.); c = mix(mix(vec3(.26, .10, .95) * hot * .62, deep(c, 2.2), smoothstep(.5, .14, y)), mix(c, vec3(hot), .16) * 1.1, core);
      } else if (t == ${WIND}) { // strands of air that twist round each other
        for (int i = 0; i < 3; i++) { float f = float(i), s = sin(u * (.055 + f * .013) + sd * 40. + f * 2.1 - uGT * 7.) * .62, l = (v - s) / .17; a += exp(-l * l) * (.35 + .75 * w3noise(vec2(u * .07 + f * 9., sd * 60.))); }
        a = min(a, 1.) * smoothstep(1., .8, y) + exp(-y * y * 60.) * .5 * (1. - k);
      } else if (t == ${SMOKE}) {
        vec2 q = vec2(u * .06 + sd * 31., v * .95 + sd * 7. + k * .4); float n = n3(q), d = 1. - y * 1.05 + (n - .5) * 1.35 - k * 1.15; a = smoothstep(0., .55, d) * smoothstep(1., .85, y);
        float lit = clamp(.5 + v * vB.z * .75 + (n - .5) * .9, 0., 1.); c *= mix(vec3(.5, .47, .62), vec3(1.35, 1.2, 1.02), lit);
      } else if (t == ${STREAM}) { // running fire: noise rushes along it, the edge tears off
        float n = w3noise(vec2(u * .045 - uGT * 11. + sd * 30., v * 1.2)), n2 = w3noise(vec2(u * .11 - uGT * 21., v * 2.6 + sd * 9.)), e = 1. - abs(v + (n - .5) * .75) - n2 * .5 + .12;
        a = smoothstep(.04, .4, e); float h = clamp(e * 1.15 + .12, 0., 1.) * k; c = ramp(h) * c;
      } else if (t == ${ICE}) {
        float core = 1. - smoothstep(.05, .18, abs(v + .12 * sin(u * .12 + sd * 20.))), n = w3noise(vec2(u * .09 - uGT * 5. + sd * 30., v * 2.)), mist = pow(max(0., 1. - y), 1.5) * (.25 + n);
        float gl = step(.9, w3hash(vec2(floor(u * .55), floor(v * 5.) + floor(uGT * 13.)))) * (1. - y); a = clamp(mist * .6 + core * .9 + gl * .8, 0., 1.); c = mix(deep(c, 1.5), c * 1.35, clamp(core + gl, 0., 1.));
      } else { float g = max(0., 1. - y), core = 1. - smoothstep(.12, .4, y); a = g * g * .5 + core * .8; c = mix(deep(c, 1.7), c * 1.1, core); }
      a *= vCol.a; if (a < .003) discard; a *= clear(vB.w * .85);
      gl_FragColor = vec4(c * a, clamp(a, 0., 1.) * (1. - add));
    }`;

    // ---------- batches ----------
    let W,
      T,
      ground,
      air,
      rib,
      view,
      plane,
      scene = null,
      now = 0,
      seenT = 0;
    let D = NONE,
      BIAS = 0; // the ground line and depth bias of the next air sprite
    const gt = { value: 0 };
    const place = (s) =>
      s.replace(/OX_/g, OX.toFixed(3)).replace(/OY_/g, OY.toFixed(3)).replace(/U_\b/g, W.U.toFixed(5));
    const shared = (extra) => ({
      uView: view,
      uGT: gt,
      uFig: W.fig.tex,
      uFigOn: W.fig.on,
      uLattice: W.uniforms.uLattice,
      uCloudTex: W.uniforms.uCloudTex,
      uCloudAt: W.uniforms.uCloudAt,
      uTime: W.uniforms.uTime,
      uSnow: W.uniforms.uSnow,
      uWind: W.uniforms.uWind,
      uCloud: W.uniforms.uCloud,
      uWet: W.uniforms.uWet,
      ...extra,
    });
    function blend(m) {
      m.transparent = true;
      m.depthWrite = false;
      m.blending = T.CustomBlending;
      m.blendEquation = T.AddEquation;
      m.blendSrc = T.OneFactor;
      m.blendDst = T.OneMinusSrcAlphaFactor;
      m.side = T.DoubleSide; // screen y points down, so the quads are mirrored
      return m;
    }
    function batch(cap, onGround) {
      const geo = new T.InstancedBufferGeometry();
      geo.index = plane.index;
      geo.setAttribute('position', plane.attributes.position);
      const data = new Float32Array(cap * STRIDE),
        buf = new T.InstancedInterleavedBuffer(data, STRIDE);
      buf.setUsage(T.DynamicDrawUsage);
      ['iPos', 'iA', 'iCol', 'iB'].forEach((n, i) =>
        geo.setAttribute(n, new T.InterleavedBufferAttribute(buf, 4, i * 4)),
      );
      const mesh = new T.Mesh(
        geo,
        blend(
          new T.ShaderMaterial({
            vertexShader: place(VERT),
            fragmentShader: (onGround ? '#define GROUND\n' : '') + W.GLSL + FRAG,
            uniforms: shared({ uGround: { value: onGround ? 1 : 0 } }),
          }),
        ),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = onGround ? 50 : 61;
      W.scene.add(mesh);
      return { n: 0, cap, data, buf, geo, mesh };
    }
    // The light budget of a fight. Every hit marks its patch of the screen for a moment; where the hits of several towers
    // meet, their sprites and bolts share what one rich hit may show, so a crowd under six towers keeps its colours. A single
    // tower is never dimmed. Meteor, nova and ceremonies come one at a time and are not counted. The grid wraps round.
    const CELL = 18,
      GN = 64,
      crowd = new Float32Array(GN * GN),
      blaze = new Float32Array(GN * GN); // blaze: the same marks, remembered longer, as smoke and sparks outlive the hit
    const packed = new Float32Array(GN * GN); // where foes stand close together (e.w3crowd), whether they are being hit or not
    let fight = false;
    const cellAt = (x, y) => (Math.floor(y / CELL) & (GN - 1)) * GN + (Math.floor(x / CELL) & (GN - 1));
    const share = (x, y) => 1 / (1 + 0.75 * Math.max(0, crowd[cellAt(x, y)] - 1.5));
    // z: how high the target's middle is; the mark covers the whole figure.
    function mark(x, y, z, t) {
      const v = t.key === 'archer' ? 0.35 : 1,
        r = 46;
      for (let j = -r - z; j <= r; j += CELL)
        for (let i = -r; i <= r; i += CELL) {
          const c = cellAt(x + i, y + j),
            a = v * Math.max(0, 1 - Math.max(0, Math.hypot(i, j > 0 ? j : Math.min(0, j + z)) - 22) / 40);
          crowd[c] += a;
          blaze[c] += a;
        }
    }
    function stepCrowd(dt, foes) {
      const k = Math.exp(-dt / 0.4),
        k2 = Math.exp(-dt / 1.5);
      let m = 0;
      for (let i = 0; i < crowd.length; i++) {
        crowd[i] *= k;
        if ((blaze[i] *= k2) > m) m = blaze[i];
      }
      W.fig.thick.value = Math.max(guard(m), 0.75 * (W.fig.pack || 0));
      packed.fill(0);
      // A boss is the clearest thing on the screen: from the first hit on, all light and every sprite give way to his body.
      for (const e of foes)
        if (e.boss && e.hp > 0) {
          W.fig.thick.value = Math.max(W.fig.thick.value, 0.85 * clamp01(m / 1.5));
          foeAt(e, F1);
          for (let j = -(e.w3h || 60) * 0.866 - 2 * CELL; j <= 2 * CELL; j += CELL)
            for (let i = -4 * CELL; i <= 4 * CELL; i += CELL) packed[cellAt(F1.x + i, F1.y + j)] = 1.25;
        }
      for (const e of foes)
        if (e.w3crowd > 0.02 && e.hp > 0) {
          foeAt(e, F1);
          for (let j = -42; j <= 12; j += CELL)
            for (let i = -CELL; i <= CELL; i += CELL) {
              const c = cellAt(F1.x + i, F1.y + j);
              if (e.w3crowd > packed[c]) packed[c] = e.w3crowd;
            }
        }
    }
    // How much a sprite here gives way to the bodies behind it (see clear() in the shader): nothing for one or two towers. This
    // holds for the nova and the meteor too, so they keep their full show and only the figures inside stay clear.
    const guard = (v) => clamp01((v - 3) / 4);
    const yields = (c) => Math.max(guard(blaze[c]), 0.75 * packed[c]);
    // One sprite. w and h are half sizes in px, rot turns +x towards +y (down). gain multiplies the colour (HDR).
    function put(b, type, x, y, w, h, rot, seed, k, hex, gain, alpha, add, m = 0) {
      if (b.n >= b.cap || alpha <= 0.003) return;
      // The world is bright: stacked light must keep its colour, so rings and marks mostly cover instead of adding.
      if (type === RING || type === RETICLE || type === SIGIL) {
        add = 0.25;
        gain *= 0.72;
      } else if (add > 0.5) gain *= type === GLOW ? 0.42 : 0.62;
      if (fight && (b === air || type === GLOW)) alpha *= share(x, y);
      const d = b.data,
        i = b.n++ * STRIDE;
      d[i] = x;
      d[i + 1] = y;
      d[i + 2] = w;
      d[i + 3] = h;
      d[i + 4] = rot;
      d[i + 5] = type;
      d[i + 6] = seed;
      d[i + 7] = k;
      d[i + 8] = LUT[(hex >> 16) & 255] * gain;
      d[i + 9] = LUT[(hex >> 8) & 255] * gain;
      d[i + 10] = LUT[hex & 255] * gain;
      d[i + 11] = alpha;
      d[i + 12] = add * 0.5 + (b === air ? Math.round(31 * yields(cellAt(x, y))) : 0);
      d[i + 13] = m;
      d[i + 14] = D;
      d[i + 15] = BIAS;
    }
    function flush(b) {
      b.mesh.visible = b.n > 0;
      b.geo.instanceCount = b.n;
      if (b.n) {
        b.buf.clearUpdateRanges();
        b.buf.addUpdateRange(0, b.n * STRIDE);
        b.buf.needsUpdate = true;
      }
      b.n = 0;
    }

    // A ribbon is a list of points (screen px, half width, ground line, alpha, k): rp() adds one, rend() draws the strip.
    const RV = 26000,
      RN = 6,
      pt = new Float32Array(400 * RN);
    let ptN = 0;
    function ribbons() {
      const geo = new T.BufferGeometry(),
        data = new Float32Array(RV * STRIDE),
        buf = new T.InterleavedBuffer(data, STRIDE),
        idx = new Uint32Array(RV * 3);
      buf.setUsage(T.DynamicDrawUsage);
      ['rP', 'rA', 'rC', 'rB'].forEach((n, i) => geo.setAttribute(n, new T.InterleavedBufferAttribute(buf, 4, i * 4)));
      geo.setAttribute('position', new T.InterleavedBufferAttribute(buf, 3, 0));
      geo.setIndex(new T.BufferAttribute(idx, 1));
      geo.index.setUsage(T.DynamicDrawUsage);
      const mesh = new T.Mesh(
        geo,
        blend(new T.ShaderMaterial({ vertexShader: place(RVERT), fragmentShader: W.GLSL + RFRAG, uniforms: shared() })),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 60;
      W.scene.add(mesh);
      return { n: 0, i: 0, data, buf, geo, mesh, idx };
    }
    function rp(x, y, w, d, a = 1, k = 0) {
      if (ptN >= 400) return;
      const i = ptN++ * RN;
      pt[i] = x;
      pt[i + 1] = y;
      pt[i + 2] = w;
      pt[i + 3] = d;
      pt[i + 4] = a;
      pt[i + 5] = k;
    }
    // flat: the ribbon lies on the ground, so its width is foreshortened like the land.
    function rend(type, seed, hex, gain, add, alpha = 1, flat = false) {
      const n = ptN,
        b = rib,
        sq = flat ? 2 : 1,
        v0 = b.n;
      ptN = 0;
      if (n < 2 || b.n + n * 2 > RV || alpha <= 0.003) return;
      const R = LUT[(hex >> 16) & 255] * gain,
        G = LUT[(hex >> 8) & 255] * gain,
        B = LUT[hex & 255] * gain,
        d = b.data;
      let u = 0;
      for (let j = 0; j < n; j++) {
        const i = j * RN,
          p = Math.max(0, j - 1) * RN,
          q = Math.min(n - 1, j + 1) * RN,
          x = pt[i],
          y = pt[i + 1];
        let tx = pt[q] - pt[p],
          ty = (pt[q + 1] - pt[p + 1]) * sq;
        const L = Math.hypot(tx, ty) || 1;
        tx /= L;
        ty /= L;
        if (j) u += Math.hypot(x - pt[p], (y - pt[p + 1]) * sq);
        const a = pt[i + 4] * alpha * (fight ? Math.sqrt(share(x, y)) : 1); // thin things dim less
        const w = pt[i + 2],
          nx = -ty * w,
          ny = (tx * w) / sq,
          lit = -0.7 * (tx - ty);
        for (let s = -1; s <= 1; s += 2) {
          const o = b.n++ * STRIDE;
          d[o] = x + nx * s;
          d[o + 1] = y + ny * s;
          d[o + 2] = pt[i + 3];
          d[o + 3] = flat ? 1 : 0;
          d[o + 4] = s;
          d[o + 5] = u;
          d[o + 6] = type;
          d[o + 7] = seed;
          d[o + 8] = R;
          d[o + 9] = G;
          d[o + 10] = B;
          d[o + 11] = a;
          d[o + 12] = add;
          d[o + 13] = pt[i + 5];
          d[o + 14] = lit;
          d[o + 15] = flat ? 0 : yields(cellAt(x, y));
        }
        if (j) {
          const e = b.idx,
            a = v0 + j * 2 - 2;
          e[b.i++] = a;
          e[b.i++] = a + 1;
          e[b.i++] = a + 2;
          e[b.i++] = a + 1;
          e[b.i++] = a + 3;
          e[b.i++] = a + 2;
        }
      }
    }
    function flushRibbons() {
      const b = rib;
      b.mesh.visible = b.i > 0;
      b.geo.setDrawRange(0, b.i);
      if (b.i) {
        b.buf.clearUpdateRanges();
        b.buf.addUpdateRange(0, b.n * STRIDE);
        b.buf.needsUpdate = true;
        b.geo.index.clearUpdateRanges();
        b.geo.index.addUpdateRange(0, b.i);
        b.geo.index.needsUpdate = true;
      }
      b.n = b.i = 0;
    }

    // ---------- particles: a ground point (x, y) in px plus a height z, so debris can bounce and depth is right ----------
    const CAP = 4200,
      pool = [];
    let live = 0;
    for (let i = 0; i < CAP; i++) pool.push({});
    let calm = 1,
      busy = 0; // when many hits land together each one is quieter, so the enemies in the middle stay readable
    function spawn(type, x, y, z, hex, ms) {
      if (live >= CAP) {
        const q = pool[0];
        pool[0] = pool[live - 1];
        pool[live - 1] = q;
        live--;
      }
      const p = pool[live++];
      p.type = type;
      p.x = x;
      p.y = y;
      p.z = z;
      p.hex = hex;
      p.life = p.max = ms;
      p.vx = p.vy = p.vz = 0;
      p.g = 0;
      p.drag = 0;
      p.size = p.end = 4;
      p.asp = 1;
      p.len = 1;
      p.rot = rnd(TAU);
      p.spin = 0;
      p.seed = Math.random();
      p.gain = 1;
      p.alpha = 1;
      p.add = 0;
      p.heat = 0;
      p.flat = false;
      p.bounce = 0;
      p.wait = 0;
      p.sway = 0;
      p.dep = 0;
      p.prog = 0;
      p.calm = calm;
      p.fight = fight;
      return p;
    }
    function stepParticles(dt) {
      for (let i = 0; i < live; i++) {
        const p = pool[i];
        if (p.wait > 0) {
          p.wait -= dt * 1000;
          continue;
        }
        p.life -= dt * 1000;
        if (p.life <= 0) {
          live--;
          pool[i] = pool[live];
          pool[live] = p;
          i--;
          continue;
        }
        const f = Math.exp(-p.drag * dt);
        p.vz -= p.g * dt;
        p.vx *= f;
        p.vy *= f;
        p.vz *= f;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.spin * dt;
        if (p.z < 0) {
          p.z = 0;
          if (p.bounce) {
            p.vz = -p.vz * p.bounce;
            p.vx *= 0.55;
            p.vy *= 0.55;
            p.spin *= 0.5;
          } else p.vz = 0;
        }
      }
    }
    function drawParticles() {
      for (let i = 0; i < live; i++) {
        const p = pool[i];
        if (p.wait > 0) continue;
        const u = 1 - p.life / p.max,
          e = 1 - (1 - u) * (1 - u) * (1 - u),
          s = p.size + (p.end - p.size) * e,
          x = p.x + (p.sway ? Math.sin(u * 7 + p.seed * 9) * p.sway : 0),
          y = p.y - p.z;
        const fade = 1 - u * u * u;
        D = p.dep === NONE ? NONE : p.y + p.dep;
        fight = p.fight;
        if (p.type === PUFF)
          put(
            air,
            PUFF,
            x,
            y,
            s,
            s * p.asp,
            p.rot,
            p.seed,
            p.heat * Math.max(0, 1 - u * 2.1),
            p.hex,
            p.gain,
            p.alpha * p.calm * Math.min(1, u * 14 + 0.35) * (1 - u * 0.6),
            p.add,
            u * u * 1.05,
          );
        else if (p.type === STREAK) {
          const vy = p.vy - p.vz,
            v = Math.hypot(p.vx, vy),
            L = Math.min(24, 2.5 + v * 0.055) * p.len;
          if (v > 6)
            put(air, STREAK, x, y, L, p.size, Math.atan2(vy, p.vx), 0, 0, p.hex, p.gain, fade * p.alpha * p.calm, 0.5);
        } else if (p.type === FLARE) {
          const tw = 0.45 + 0.55 * Math.abs(Math.sin(u * 11 + p.seed * 20)),
            q = s * tw * (1 - u * u);
          put(air, FLARE, x, y, q, q, 0, 0, 0, p.hex, p.gain, p.alpha * p.calm, 0.5);
        } else if (p.type === COIN)
          put(
            air,
            COIN,
            x,
            y,
            Math.max(0.6, s * Math.abs(Math.cos(p.rot))),
            s,
            0,
            0,
            0,
            p.hex,
            p.gain,
            Math.min(1, (1 - u) * 5),
            0,
          );
        else if (p.flat)
          put(
            ground,
            p.type,
            x,
            y,
            s,
            s * p.asp,
            p.rot,
            p.seed,
            p.heat,
            p.hex,
            p.gain,
            p.alpha * p.calm * (1 - u) * (1 - u * 0.4),
            p.add,
            p.prog === 1 ? u : p.prog === 2 ? Math.min(1, u * 5) : 0,
          );
        else {
          const soft = p.type === GLOW || p.type === DOME || p.type === RAYS;
          put(
            air,
            p.type,
            x,
            y,
            s,
            s * p.asp,
            p.rot,
            p.seed,
            p.heat,
            p.hex,
            p.gain,
            p.alpha * p.calm * (soft ? (1 - u) * (1 - u) : fade),
            p.add,
            p.type === DOME || p.type === RAYS || p.type === PILLAR
              ? u
              : p.prog === 1
                ? u
                : p.prog === 2
                  ? Math.min(1, u * 5)
                  : 0,
          );
        }
      }
      D = NONE;
      fight = false;
    }

    // Real shards: lit, tumbling, shadowed. hot > 0 glows like coal and cools, hot < 0 is ice.
    const DEB = 700,
      debris = [],
      debFree = [];
    function addDebris() {
      const d = debFree.pop() || (debris.length >= DEB ? debris.shift() : {});
      debris.push(d);
      d.rest = false;
      d.smoke = 0;
      return d;
    }
    let debMesh, debHot, debO, debC;
    function buildDebris() {
      const g = new T.IcosahedronGeometry(1, 0),
        p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          s = 0.6 + 0.6 * W.hash2(x * 13 + 5, y * 17 + z * 7 + 9);
        p.setXYZ(i, x * s, y * s * 0.7, z * s * 1.25);
      }
      g.computeVertexNormals();
      debHot = new T.InstancedBufferAttribute(new Float32Array(DEB), 1);
      debHot.setUsage(T.DynamicDrawUsage);
      g.setAttribute('aHot', debHot);
      debMesh = new T.InstancedMesh(
        g,
        W.patch(new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }), {
          vertPars: 'attribute float aHot; varying float vHot; varying vec3 vLoc;',
          vert: 'vHot = aHot; vLoc = position;',
          fragPars: 'varying float vHot; varying vec3 vLoc;',
          key: 'fxdebris',
          emissive:
            'if (vHot > 0.) totalEmissiveRadiance += mix(vec3(.7, .035, .003), vec3(1.7, .42, .04), vHot) * vHot * (.12 + 1.1 * smoothstep(.5, .72, w3noise(vLoc.xy * 2.6 + vLoc.z * 2.))); else totalEmissiveRadiance += vColor.rgb * -vHot * .45;',
        }),
        DEB,
      );
      debO = new T.Object3D();
      debC = new T.Color();
      for (let i = 0; i < DEB; i++) debMesh.setColorAt(i, debC.set(0xffffff));
      dynamic(debMesh);
      debMesh.instanceColor.setUsage(T.DynamicDrawUsage);
    }
    function dynamic(m) {
      m.count = 0;
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      W.scene.add(m);
      return m;
    }
    // n shards from a screen ground point; speed in px/s, size in px. hex may be a list.
    function shatter(x, y, z, n, speed, size, hex, hot, ms = 1500, up = 1) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = speed * rnd(0.25, 1),
          d = addDebris();
        d.x = x;
        d.y = y;
        d.z = z;
        d.vx = Math.cos(a) * v;
        d.vy = Math.sin(a) * v * 0.5;
        d.vz = speed * rnd(0.5, 1.25) * up;
        d.rx = rnd(TAU);
        d.ry = rnd(TAU);
        d.sx = rnd(-14, 14);
        d.sy = rnd(-14, 14);
        d.size = size * rnd(0.45, 1.15);
        d.hex = Array.isArray(hex) ? pick(hex) : hex;
        d.hot = hot;
        d.life = ms * rnd(0.6, 1.1);
        d.max = ms;
        d.smoke = hot > 0.5 && i % 3 === 0 ? 0.03 : 0;
      }
    }
    // One of them, thrown on purpose: speeds in px/s, vy along the ground on the screen.
    function lump(x, y, z, vx, vy, vz, size, hex, hot, ms) {
      const d = Object.assign(addDebris(), { x, y, z, vx, vy, vz, size, hex, hot, life: ms, max: ms });
      d.rx = rnd(TAU);
      d.ry = rnd(TAU);
      d.sx = rnd(-9, 9);
      d.sy = rnd(-9, 9);
      return d;
    }
    function stepDebris(dt) {
      let n = 0;
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.life -= dt * 1000;
        if (d.life <= 0) {
          debris[i] = debris[debris.length - 1];
          debris.pop();
          if (debFree.length < DEB) debFree.push(d);
          continue;
        }
        if (!d.rest) {
          d.vz -= 460 * dt;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.rx += d.sx * dt;
          d.ry += d.sy * dt;
          if (d.z < d.size * 0.4 && d.vz < 0) {
            d.z = d.size * 0.4;
            d.vz *= -0.32;
            d.vx *= 0.5;
            d.vy *= 0.5;
            d.sx *= 0.4;
            d.sy *= 0.4;
            if (d.vz < 14) d.vz = 0;
          }
        }
        if (d.smoke && dt > 0 && d.life > d.max * 0.5 && (d.smoke -= dt) <= 0) {
          d.smoke = 0.035;
          const p = spawn(PUFF, d.x, d.y, d.z, 0x4c4240, rnd(260, 520));
          p.size = d.size * 0.7;
          p.end = d.size * 1.9;
          p.heat = 0.9;
          p.alpha = 0.55;
        }
        const g = un(d.x, d.y, G1),
          k = Math.min(1, d.life / 280) * d.size;
        W.pos(g.x, g.y, d.z / 0.866, debO.position);
        debO.rotation.set(d.rx, d.ry, 0);
        debO.scale.setScalar(k);
        debO.updateMatrix();
        debMesh.setMatrixAt(n, debO.matrix);
        debMesh.setColorAt(n, debC.set(d.hex));
        debHot.array[n] = d.hot > 0 ? d.hot * clamp01((d.life / d.max) * 1.5 - 0.35) : d.hot;
        n++;
      }
      debMesh.count = n;
      debMesh.visible = n > 0;
      if (n) {
        debMesh.instanceMatrix.needsUpdate = true;
        debMesh.instanceColor.needsUpdate = true;
        debHot.needsUpdate = true;
      }
    }

    // Marks on the ground, a fixed number of them; the oldest is replaced. grow: ms until a frost mark has crept to full size.
    const decals = Array.from({ length: 34 }, () => ({
      left: 0,
      type: 0,
      x: 0,
      y: 0,
      r: 0,
      ms: 1,
      seed: 0,
      grow: 1,
      age: 0,
    }));
    function decal(type, x, y, r, ms, grow = 420) {
      let d = null;
      for (const q of decals)
        if (
          q.left > 0 &&
          q.type === type &&
          Math.hypot(q.x - x, (q.y - y) * 2) < 11 &&
          q.r >= r * 0.8 &&
          q.r < r * 1.9
        ) {
          q.left = Math.max(q.left, Math.min(q.ms, ms));
          return;
        }
      for (const q of decals) if (!d || q.left < d.left) d = q;
      d.left = d.ms = ms;
      d.type = type;
      d.x = x;
      d.y = y;
      d.r = r;
      d.seed = Math.random();
      d.grow = grow;
      d.age = 0;
    }
    function drawDecals(dt) {
      for (const d of decals) {
        if (d.left <= 0) continue;
        d.left -= dt * 1000;
        d.age += dt * 1000;
        const u = 1 - Math.max(0, d.left) / d.ms,
          a = Math.min(1, (1 - u) * 2.6);
        if (d.type === SCORCH)
          put(ground, SCORCH, d.x, d.y, d.r, d.r, 0, d.seed, Math.max(0, 1 - u * 1.7), 0, 1, a * 0.88, 0, d.r / 17);
        else if (d.type === CRATER)
          put(ground, CRATER, d.x, d.y, d.r, d.r, 0, d.seed, Math.pow(Math.max(0, 1 - u * 1.25), 1.4), 0, 1, a, 0);
        else {
          const g = clamp01(d.age / d.grow);
          put(
            ground,
            FROST,
            d.x,
            d.y,
            d.r,
            d.r,
            0,
            d.seed,
            0.12 + 0.88 * (1 - (1 - g) * (1 - g)),
            0xc4e8ff,
            1,
            a * 0.85,
            0.15,
            d.r / 17,
          );
        }
      }
    }

    // Ice that grows out of the ground, stands and bursts: { x, y (tiles), a, h, w, tilt, t0, out }.
    const SPIKES = 360,
      ice = [];
    let spikes,
      bergs,
      arrows,
      balls,
      rockets,
      kegs,
      falcons,
      tmpA,
      tmpO,
      tmpV,
      tmpD,
      tmpQ,
      UP,
      RIGHT,
      tmpC,
      flyers = [];
    function spike(x, y, a, h, w, tilt, wait, hold) {
      if (ice.length < SPIKES) ice.push({ x, y, a, h, w, tilt, t0: now + wait, out: now + wait + hold, done: false });
    }
    function stepIce() {
      let n = 0;
      for (let i = ice.length - 1; i >= 0; i--) {
        const s = ice[i],
          u = (now - s.t0) / 170;
        if (u < 0) continue;
        const up = u < 1 ? 1 - Math.pow(1 - u, 3) * Math.cos(u * 4.5) : 1,
          dn = 1 - clamp01((now - s.out) / 220);
        if (now > s.out && !s.done) {
          s.done = true;
          const p = proj(s.x, s.y);
          shatter(p.sx, p.sy, s.h * 0.3, s.h > 16 ? 4 : 2, 55 + s.h * 2, 1.4 + s.h * 0.06, 0x9fd8ff, -0.35, 800);
          if (Math.random() < 0.5) twinkles(p.sx, p.sy, 6, 26, 2, 0xc8f0ff, 700, 1.7);
        }
        if (dn <= 0) {
          ice[i] = ice[ice.length - 1];
          ice.pop();
          continue;
        }
        const k = Math.max(0.001, up * dn);
        W.pos(s.x, s.y, -2, tmpO.position);
        tmpO.rotation.set(s.tilt, Math.PI / 2 - s.a, 0);
        tmpO.scale.set(s.w * (0.5 + 0.5 * k), s.h * k, s.w * (0.5 + 0.5 * k));
        tmpO.updateMatrix();
        spikes.setMatrixAt(n++, tmpO.matrix);
      }
      spikes.count = n;
      spikes.visible = n > 0;
      if (n) spikes.instanceMatrix.needsUpdate = true;
    }
    // A ring of small crystals round a point (screen px), r in px.
    function icePatch(x, y, n, r, h, hold) {
      for (let i = 0; i < n; i++) {
        const a = ((i + rnd(-0.3, 0.3)) / n) * TAU,
          d = (r * rnd(0.7, 1.05)) / W.U,
          g = unproj(x, y);
        spike(
          g.x + Math.cos(a) * d,
          g.y + Math.sin(a) * d,
          a,
          h * rnd(0.55, 1.1),
          h * rnd(0.3, 0.44),
          rnd(0.25, 0.6),
          rnd(90),
          hold * rnd(0.8, 1.2),
        );
      }
    }

    // Standing flames on burning ground: small tongues of fire that catch, lick and go out.
    const fires = [];
    function flames(x, y, r, n, ms, size, hex = 0xffffff) {
      for (let i = 0; i < n; i++) {
        if (fires.length > 130) fires.shift();
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd(0.2, 1)),
          front = Math.sin(a) > 0.1 ? 0.62 : 1;
        fires.push({
          x: x + Math.cos(a) * d,
          y: y + Math.sin(a) * d * 0.5,
          s: size * rnd(0.6, 1.2) * (1.15 - (0.4 * d) / r) * front,
          seed: Math.random(),
          t0: now + rnd(160),
          ms: ms * rnd(0.55, 1.1),
          hex,
          spark: 0,
        });
      }
    }
    function drawFires(dt) {
      for (let i = fires.length - 1; i >= 0; i--) {
        const f = fires[i],
          t = now - f.t0;
        if (t < 0) continue;
        if (t > f.ms) {
          fires[i] = fires[fires.length - 1];
          fires.pop();
          continue;
        }
        const k = Math.min(1, t / 140) * Math.pow(1 - Math.pow(t / f.ms, 2.2), 0.6),
          s = f.s * (0.35 + 0.65 * k);
        D = f.y;
        put(
          air,
          FLAME,
          f.x,
          f.y - s * 0.92,
          s * 0.62,
          s,
          0,
          f.seed,
          0.75 + 0.35 * k,
          f.hex,
          1.15,
          Math.min(1, k * 1.6),
          0.4,
        );
        if (i % 2 === 0) put(ground, GLOW, f.x, f.y, s * 2.4, s * 2.4, 0, 0, 0, 0xff6a1c, 1, 0.28 * k, 0.9);
        if ((f.spark += dt) > 0.35 + f.seed * 0.5) {
          f.spark = 0;
          const q = spawn(GLOW, f.x, f.y, s, 0xff8a30, rnd(400, 900));
          q.vz = rnd(18, 46);
          q.size = rnd(1, 1.7);
          q.end = 0.6;
          q.gain = 3;
          q.add = 1;
          q.sway = 4;
        }
      }
      D = NONE;
    }

    // Comets: a point that flies along fn(u, out) (out = { x, y, z }: ground point and height) and pulls a ribbon of light.
    const comets = [],
      O = { x: 0, y: 0, z: 0 };
    function comet(fn, ms, len, w, hex, gain, wait = 0, opt = {}) {
      const c = {
        fn,
        t0: now + wait,
        ms,
        len,
        w,
        hex,
        gain,
        look: LINE,
        head: true,
        over: false,
        seed: Math.random(),
        onEnd: null,
        ...opt,
      };
      comets.push(c);
      return c;
    }
    function drawComets() {
      for (let i = comets.length - 1; i >= 0; i--) {
        const c = comets[i],
          t = (now - c.t0) / c.ms;
        if (t < 0) continue;
        const hd = Math.min(1, t),
          tl = Math.max(0, t - c.len);
        if (t >= 1 && c.onEnd) {
          const f = c.onEnd;
          c.onEnd = null;
          f();
        }
        if (tl >= 1) {
          comets.splice(i, 1);
          continue;
        }
        const n = c.pts || 16;
        for (let j = 0; j <= n; j++) {
          const q = j / n;
          c.fn(lerp(tl, hd, q), O);
          rp(O.x, O.y - O.z, c.w * (0.15 + 0.85 * q), c.over ? NONE : O.y, Math.pow(q, 1.3), 1 - q);
        }
        rend(c.look, c.seed, c.hex, c.gain, 0.45, 1);
        if (c.head && t < 1) {
          D = c.over ? NONE : O.y;
          put(air, FLARE, O.x, O.y - O.z, c.w * 3, c.w * 3, 0, 0, 0, c.hex, c.gain, 1, 0.5);
          D = NONE;
        }
      }
    }

    // Timed emitters on the game clock.
    const later = [],
      emitters = [];
    const after = (ms, fn) => later.push({ at: now + ms, fn });
    const emit = (ms, every, fn) => emitters.push({ t0: now, end: now + ms, every, next: now, fn });
    function stepTimers() {
      for (let i = later.length - 1; i >= 0; i--)
        if (later[i].at <= now) {
          const fn = later[i].fn;
          later.splice(i, 1);
          fn();
        }
      for (let i = emitters.length - 1; i >= 0; i--) {
        const e = emitters[i];
        for (let g = 0; e.next <= now && e.next <= e.end && g < 12; g++) {
          e.fn((e.next - e.t0) / (e.end - e.t0));
          e.next += e.every;
        }
        if (now > e.end) emitters.splice(i, 1);
      }
    }

    // ---------- compound effects ----------
    let lightAt = 0;
    // Real light on the world, at most one every 45 ms so a busy fight does not flicker.
    function light(sx, sy, lift, color, power, ms, force) {
      if (!force && now - lightAt < 45 && now >= lightAt) return;
      lightAt = now;
      const g = unproj(sx, sy);
      W.flash(g.x * W.U, lift + 12, g.y * W.U, color, power * 0.2 * calm, ms);
    }
    // Hot air that bends the picture (W.heat holds 8 at a time, so small fires wait their turn).
    let heatAt = 0;
    function heat(x, y, z, r, ms, power = 1) {
      if (power < 1.5 && now - heatAt < 160 && now >= heatAt) return;
      heatAt = now;
      const g = unproj(x, y);
      if (W.heat) W.heat(g.x * W.U, z / 0.866, g.y * W.U, r, power, ms);
    }
    function sparks(x, y, z, n, speed, hex, gain = 2.6) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = speed * rnd(0.35, 1),
          p = spawn(STREAK, x, y, z, hex, rnd(260, 620));
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = speed * rnd(0.3, 1.1);
        p.g = 420;
        p.drag = 1.2;
        p.size = rnd(0.9, 1.7);
        p.gain = gain;
        p.bounce = 0.4;
      }
    }
    function chips(x, y, z, n, speed, hex, size = 1) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = speed * rnd(0.3, 1),
          p = spawn(CHIP, x, y, z, hex, rnd(500, 1000));
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = speed * rnd(0.6, 1.4);
        p.g = 460;
        p.size = rnd(1.1, 2.6) * size;
        p.end = p.size * 0.6;
        p.spin = rnd(-12, 12);
        p.bounce = 0.35;
      }
    }
    function dustRing(x, y, r, n, hex, alpha = 0.5) {
      for (let i = 0; i < n; i++) {
        const a = ((i + rnd()) / n) * TAU,
          p = spawn(PUFF, x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.17, 2, hex, rnd(480, 820));
        p.vx = Math.cos(a) * r * 3.4;
        p.vy = Math.sin(a) * r * 1.7;
        p.vz = rnd(4, 14);
        p.drag = 4.2;
        p.size = r * 0.12;
        p.end = r * rnd(0.3, 0.46);
        p.alpha = alpha;
        p.asp = 0.8;
        p.spin = rnd(-1, 1);
        p.dep = -5;
      }
    }
    function ring(x, y, r, hex, gain, ms, thick = 0.6, wait = 0) {
      const p = spawn(RING, x, y, 0, hex, ms);
      p.flat = true;
      p.size = r * 0.18;
      p.end = r;
      p.heat = thick;
      p.gain = gain;
      p.add = 1;
      p.wait = wait;
      return p;
    }
    // dep: glows sit behind the enemy they hit, so its outline stays clear.
    function glow(x, y, z, r, hex, gain, ms, type = GLOW, dep = -10) {
      const p = spawn(type, x, y, z, hex, ms);
      p.size = r * 0.6;
      p.end = r;
      p.gain = gain;
      p.add = 1;
      p.dep = dep;
      return p;
    }
    function rays(x, y, z, r, hex, gain, ms, dep = -10) {
      const p = spawn(RAYS, x, y, z, hex, ms);
      p.size = r * 0.45;
      p.end = r;
      p.gain = gain;
      p.add = 0.6;
      p.dep = dep;
      return p;
    }
    function twinkles(x, y, r, h, n, hex, ms, gain = 2.2) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd(0.15, 1)),
          p = spawn(FLARE, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, rnd(0, h * 0.35), hex, ms * rnd(0.6, 1.1));
        p.vz = (h * rnd(0.6, 1.5)) / (ms / 1000);
        p.drag = 1.1;
        p.size = p.end = rnd(3, 6.5);
        p.gain = gain;
        p.wait = rnd(ms * 0.35);
        p.sway = 3;
      }
    }
    // Snow crystals that hang in the air and sink.
    function flakes(x, y, r, h, n, ms, size = 4) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          d = r * Math.sqrt(rnd(0.05, 1)),
          p = spawn(
            FLAKE,
            x + Math.cos(a) * d * 0.5,
            y + Math.sin(a) * d * 0.25,
            rnd(h * 0.4, h),
            0x84ccff,
            ms * rnd(0.6, 1.1),
          );
        p.vx = Math.cos(a) * r * 1.6;
        p.vy = Math.sin(a) * r * 0.8;
        p.drag = 2.6;
        p.vz = rnd(-2, 14);
        p.g = rnd(14, 30);
        p.size = p.end = size * rnd(0.6, 1.3);
        p.spin = rnd(-2.4, 2.4);
        p.sway = 4;
        p.gain = 1.25;
        p.add = 0.35;
      }
    }
    // A fireball: fast bright core puffs, then slower rolling smoke. Most of it burns behind what it hit.
    function fireball(x, y, z, n, r, hex, ms, hot = 1) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = rnd(0.25, 1),
          p = spawn(
            PUFF,
            x + Math.cos(a) * r * 0.16,
            y + Math.sin(a) * r * 0.08,
            z + rnd(r * 0.2),
            hex,
            ms * rnd(0.55, 1.15),
          );
        p.vx = Math.cos(a) * r * 2.3 * v;
        p.vy = Math.sin(a) * r * 1.1 * v;
        p.vz = r * rnd(0.7, 2.9) * (1.2 - v * 0.7);
        p.drag = 3.5;
        p.size = r * 0.2;
        p.end = r * rnd(0.36, 0.62);
        p.heat = rnd(0.75, 1.15) * hot;
        p.alpha = 0.85;
        p.spin = rnd(-1.6, 1.6);
        p.dep = i % 4 ? -11 : 3;
      }
    }
    function steam(x, y, r, n, ms = 900, alpha = 0.4) {
      for (let i = 0; i < n; i++) {
        const p = spawn(PUFF, x + rnd(-r, r) * 0.5, y + rnd(-r, r) * 0.25, rnd(4), 0xe6ecf4, ms * rnd(0.6, 1.2));
        p.vz = rnd(20, 62);
        p.vx = rnd(-14, 18);
        p.drag = 1.4;
        p.size = r * 0.2;
        p.end = r * rnd(0.45, 0.8);
        p.alpha = alpha;
        p.spin = rnd(-1, 1);
        p.dep = -9;
        p.wait = rnd(120);
      }
    }
    const EARTH = () =>
      W.season === 0
        ? [0xe8eef6, 0xcfd9e6, 0x6b5240, 0xffffff]
        : [0x5e4028, 0x74502f, 0x4a3422, W.season === 3 ? 0x8a7a34 : 0x5c8a34];
    function explosion(x, y, s, o = {}) {
      const e = Math.sqrt(s);
      glow(x, y, 6 * s, 30 * s, 0xff7a24, 1.5, 200);
      glow(x, y, 7 * s, 24 * s, 0xffb040, 2, 110, FLARE);
      rays(x, y, 5 * s, 42 * s, 0xff9a40, 2.4, 230);
      fireball(x, y, 3, Math.round(15 * s), 25 * s, 0x5e534e, 760);
      dustRing(x, y, 30 * s, 13, W.season === 0 ? 0xdfe6f0 : 0xb59a78, 0.34);
      sparks(x, y, 5, Math.round(20 * s), 175 * e, 0xff9430);
      shatter(x, y, 4, Math.round(10 * s), 125 * e, 3 * e, EARTH(), 0, 1500, 1.25);
      shatter(x, y, 4, Math.round(4 * s), 110 * e, 2.4 * e, 0x4a3a34, 0.85);
      ring(x, y, 30 * s, 0xffc070, 1.1, 300, 0.35);
      heat(x, y, 0, 34 * s, 700, 1.4 * e);
      if (!o.clean) decal(SCORCH, x, y, 20 * s, 5200 + 1200 * s);
      light(x, y, 26 * s, 0xff9a4a, 0.7 * s, 260);
    }

    const K = {}; // the toolkit of the parts, filled in below

    // ---------- shots: flown in real space from the muzzle to where the enemy is now ----------
    const shots = [],
      bolts = [],
      crawls = [];
    const V3 = { x: 0, y: 0, z: 0 };
    const foeAt = (e, o) => pj(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0), o); // the same into an object, for each frame
    const enemyAt = (e) => proj(e.x + (e.w3ox || 0), e.y + (e.w3oy || 0));
    const chest = (e) =>
      (e.w3lift || 0) * 0.866 + Math.min(48, e.w3h ? (e.w3h - (e.w3lift || 0)) * 0.433 : e.def.r * 1.35); // half the figure's height, in screen px, above a flyer's altitude
    const branch = (t) => {
      const n = t.nodes || NO_LIST;
      return n.length > 1 ? n[n.length - 1][0] : '';
    };
    const master = (t) => {
      const n = t.nodes || NO_LIST,
        l = n[n.length - 1];
      return !!l && l[1] === '4';
    };
    const ARC = { archer: 11, cannon: 24, frost: 7, fire: 5 };
    // What a merged tower adds to its shots, by the element that was merged into it.
    const EL = { fire: 0xff6a20, frost: 0x7ad4ff, lightning: 0xc8a0ff, cannon: 0xffb347, archer: 0xe8f0b0 };
    function muzzleOf(t, o) {
      const p = proj(t.x, t.y),
        m = W.muzzle ? W.muzzle(t) : { sx: p.sx, sy: p.sy - 40 },
        reach = t.key === 'archer' ? 17 : t.key === 'cannon' ? 20 : 0;
      o.x = m.sx;
      o.y = p.sy + ((Math.cos(t.aim) + Math.sin(t.aim)) * 12 * reach) / W.U;
      o.z = o.y - m.sy;
      return o;
    }
    const WREN = { key: 'archer', nodes: ['R'], x: 0, y: 0, eff: {} };
    const HEAVY = { key: 'archer', nodes: ['R', 'A2'], x: 0, y: 0, eff: {} };
    // One projectile. shot is its record from td:shot: a shot that does not follow its target ends at (tx, ty) on the ground.
    // from: { x, y, z } where it starts, when the tower's muzzle is not the place; big: how much larger the missile is drawn.
    function launch(t, e, i, ms, shot, from = null, big = 1) {
      if (from) Object.assign(V3, from);
      else muzzleOf(t, V3);
      if (shots.length > 160) shots.shift();
      const s = {
        kind: SHOT[t.key] ? t.key : 'beacon',
        t,
        e,
        i,
        big,
        land: shot && shot.homing === false ? shot : null,
        crit: !!(shot && shot.crit),
        m4: master(t),
        bow: i ? (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 9 : 0,
        lv: (t.nodes || NO_LIST).length,
        br: branch(t),
        mg: t.merge ? t.merge.key : '',
        x0: V3.x,
        y0: V3.y,
        z0: V3.z,
        x1: 0,
        y1: 0,
        z1: 0,
        h: ARC[t.key] || 6,
        t0: now,
        ms,
        k: 0,
        last: 0,
        seed: Math.random(),
        hit: false,
        dx: 0,
        dy: 0,
      };
      aimShot(s);
      shots.push(s);
      if (t.key === 'fire') s.hold = Math.min(420, (t.eff ? t.eff.cooldown : 600) * 0.62);
      return s;
    }
    function aimShot(s) {
      if (s.land) {
        pj(s.land.tx, s.land.ty, F1);
        s.z1 = 5;
      } else {
        foeAt(s.e, F1);
        s.z1 = chest(s.e);
      }
      s.x1 = F1.x;
      s.y1 = F1.y + 0.5;
      const L = Math.hypot(s.x1 - s.x0, (s.y1 - s.y0) * 2) || 1;
      s.dx = (s.x1 - s.x0) / L;
      s.dy = (s.y1 - s.y0) / L;
    }
    function along(s, u, o) {
      o.x = lerp(s.x0, s.x1, u);
      o.y = lerp(s.y0, s.y1, u);
      o.z = lerp(s.z0, s.z1, u) + Math.sin(u * Math.PI) * s.h;
      if (s.bow) {
        const b = Math.sin(u * Math.PI) * s.bow;
        o.x -= s.dy * 2 * b;
        o.y += s.dx * b * 0.5;
      }
      return o;
    }
    const line = (s, u) => lerp(s.y0 + 17, s.y1 + 9, u); // the ground line of a flight: just in front of the tower, then of the target
    const P1 = { x: 0, y: 0, z: 0 },
      P2 = { x: 0, y: 0, z: 0 };
    function toWorld(p, v) {
      const g = un(p.x, p.y, G1);
      return v.set(g.x * W.U, p.z / 0.866, g.y * W.U);
    }
    // Puts a mesh with its long side (from) along the flight at u.
    function flyMesh(mesh, s, u, from, size, off) {
      along(s, Math.min(1, u + 0.03), P1);
      along(s, Math.max(0, u - 0.03), P2);
      toWorld(P1, tmpD);
      toWorld(P2, tmpV);
      tmpD.sub(tmpV).normalize();
      toWorld(along(s, u, P1), tmpO.position);
      tmpO.quaternion.setFromUnitVectors(from, tmpD);
      if (off) tmpO.position.add(off);
      tmpO.scale.set(...size);
      tmpO.updateMatrix();
      if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, tmpO.matrix);
    }
    const stuck = []; // arrows left in the ground
    function stick(s) {
      if (stuck.length > 60) stuck.shift();
      const d = rnd(9, 17),
        side = rnd(-5, 5),
        x = s.x1 + s.dx * d - s.dy * side,
        y = s.y1 + s.dy * d + s.dx * side * 0.5;
      stuck.push({
        x,
        y,
        yaw: Math.atan2(s.dy * 2, s.dx) + rnd(-0.12, 0.12),
        dip: rnd(0.75, 1.05),
        t0: now + 40,
        ms: rnd(2200, 3200),
        hex: s.hex,
        burn: s.mg === 'fire',
        seed: Math.random(),
      });
      after(40, () => {
        const p = spawn(PUFF, x, y, 1, W.season === 0 ? 0xe8eef6 : 0xb59a78, 420);
        p.size = 2;
        p.end = 7;
        p.alpha = 0.5;
        p.vz = 10;
        chips(x, y, 1, 3, 46, W.season === 0 ? 0xffffff : 0x6b4a2e, 0.7);
      });
      if (s.mg === 'fire') flames(x, y, 3, 2, 1500, 5);
    }
    const landed = (s) => {
      if (s.kind === 'archer' && s.m4 && s.br === 'C') return; // a falcon does not stay in the ground
      if (s.kind === 'archer') stick(s);
      else if (K.landed) K.landed(s);
    };
    function drawStuck() {
      for (let i = stuck.length - 1; i >= 0; i--) {
        const a = stuck[i],
          t = now - a.t0;
        if (t < 0) continue;
        if (t > a.ms) {
          stuck.splice(i, 1);
          continue;
        }
        const q = Math.exp(-t / 130) * Math.sin(t * 0.075) * 0.22,
          out = clamp01((t - a.ms + 500) / 500),
          g = un(a.x, a.y, G1);
        // heading on the ground: screen x, y (y doubled) turned back into world x, z
        const cx = Math.cos(a.yaw),
          cy = Math.sin(a.yaw),
          wx = (cx + cy) * 0.7071,
          wz = (cy - cx) * 0.7071,
          dip = a.dip + q;
        tmpD.set(wx * Math.cos(dip), -Math.sin(dip), wz * Math.cos(dip)).normalize();
        W.pos(g.x, g.y, 0, tmpO.position);
        tmpO.position.addScaledVector(tmpD, -8 + out * 13);
        tmpO.quaternion.setFromUnitVectors(RIGHT, tmpD);
        tmpO.scale.setScalar(1.25 * (1 - out * 0.5));
        tmpO.updateMatrix();
        if (arrows.count < arrows.instanceMatrix.count) {
          arrows.setMatrixAt(arrows.count, tmpO.matrix);
          arrows.setColorAt(arrows.count++, tmpC.set(a.hex || 0xffffff));
        }
      }
    }
    function drawShots(dt) {
      for (const m of flyers) m.count = 0;
      drawStuck();
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i],
          t = now - s.t0,
          k = Math.min(1, t / s.ms),
          tail = s.kind === 'cannon' ? 700 : s.kind === 'fire' ? s.hold + 160 : 200;
        if (t > s.ms + tail) {
          shots.splice(i, 1);
          continue;
        }
        if (k < 1 || s.kind === 'fire') {
          if (s.land || (s.e.hp > 0 && !s.e.leaked)) aimShot(s);
        }
        D = line(s, k);
        (SHOT[s.kind] || SHOT.archer)(s, k, t, dt);
        D = NONE;
        s.last = k;
        if (k >= 1 && !s.hit) {
          s.hit = true;
          landed(s);
        }
      }
      for (const m of flyers) {
        m.visible = m.count > 0;
        if (m.count) {
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      }
    }
    // A ribbon along the flight between two moments.
    function trail(s, u0, u1, n, w0, w1, look, hex, gain, alpha, add, age = 0) {
      if (u1 - u0 < 0.02) return;
      for (let j = 0; j <= n; j++) {
        const q = j / n;
        along(s, lerp(u0, u1, q), P1);
        rp(P1.x, P1.y - P1.z, lerp(w0, w1, q), line(s, lerp(u0, u1, q)), q, age);
      }
      rend(look, s.seed, hex, gain, add, alpha);
    }
    const each = (s, k, step, fn) => {
      for (let u = Math.ceil(s.last / step) * step; u < k; u += step) {
        along(s, u, P1);
        fn(P1, u);
      }
    };
    const SHOT = {
      archer(s, k, t) {
        const off = clamp01((t - s.ms) / 200),
          a = 1 - off,
          elite = s.br === 'A' ? 1 : 0,
          hex =
            s.mg && s.mg !== 'archer'
              ? EL[s.mg]
              : s.crit
                ? 0xffb838
                : elite
                  ? 0xffd070
                  : s.br === 'B'
                    ? 0xb8f0d0
                    : s.br === 'C'
                      ? s.m4
                        ? 0xffc040
                        : 0xd8c0ff
                      : 0xf6f2dc;
        s.hex = s.crit ? 0xffc860 : elite ? 0xffe0a0 : 0xffffff;
        trail(
          s,
          Math.max(0, k - 0.75 + off * 0.75),
          k,
          14,
          1.5,
          4.2 + s.lv * 0.5,
          WIND,
          hex,
          1.05,
          0.85 * a,
          0.25,
          off,
        );
        if (elite || s.mg || s.crit || s.m4)
          trail(s, Math.max(0, k - 0.5 + off * 0.5), k, 10, 0.5, 2 + s.lv * 0.4, LINE, hex, 1.9, a, 0.4);
        if (k < 1) {
          const z = s.big * (1.25 + s.lv * 0.06) * (s.crit ? 1.2 : 1) * (s.m4 && s.br !== 'B' ? 1.3 : 1);
          if (s.m4 && s.br === 'C')
            flyMesh(falcons, s, k, RIGHT, [3.5, 3.5, 3.5]); // The Hunt sends a golden falcon
          else {
            flyMesh(arrows, s, k, RIGHT, [z, z, z]);
            if (arrows.count) arrows.setColorAt(arrows.count - 1, tmpC.set(s.hex));
          }
          along(s, k, P1);
          if (elite || s.mg || s.crit)
            put(
              air,
              FLARE,
              P1.x + s.dx * 10,
              P1.y - P1.z + s.dy * 10 + 6,
              6 + s.lv * 0.7,
              6 + s.lv * 0.7,
              0,
              0,
              0,
              hex,
              1.6,
              0.8,
              0.6,
            );
          if (s.mg) accentTrail(s, k);
        }
      },
      cannon(s, k, t) {
        const age = Math.max(0, t - s.ms),
          big = 1 + s.lv * 0.1 + (s.br === 'A' ? 0.15 : 0);
        // the arc of smoke hangs in the air, spreads and thins from the muzzle on
        for (let j = 0, n = 18; j <= n; j++) {
          const u = (k * j) / n,
            old = clamp01((t - u * s.ms) / 780);
          along(s, u, P1);
          rp(
            P1.x + old * old * 7,
            P1.y - P1.z - old * 8,
            (2.6 + 8 * Math.sqrt(old)) * big,
            line(s, u),
            Math.min(1, u * 9) * Math.min(1, (k - u) * 6 + (k < 1 ? 0.5 : 0)) * 0.85,
            0.1 + old * 0.85,
          );
        }
        rend(SMOKE, s.seed, 0xcfc6bc, 0.95, 0, clamp01(1.25 - age / 640));
        if (k < 1) {
          trail(s, Math.max(0, k - 0.24), k - 0.03, 8, 0.6, 2.8 * big, STREAM, 0xffffff, 1, 0.7, 0.4, 0.8);
          if (s.br === 'B' && s.lv > 2) flyMesh(rockets, s, k, RIGHT, [3.3 * big, 3.3 * big, 3.3 * big]);
          else if (s.br === 'C') {
            const w = s.seed * 6 + t * 0.012; // a keg turns over as it flies
            flyMesh(kegs, s, k, tmpA.set(Math.cos(w), Math.sin(w), 0), [4 * big, 4 * big, 4 * big]);
          } else flyMesh(balls, s, k, RIGHT, [4.7 * big, 4.7 * big, 4.7 * big]);
          along(s, k, P1);
          put(air, GLOW, P1.x - s.dx * 5, P1.y - P1.z, 12 * big, 12 * big, 0, 0, 0, 0xff7a24, 1.3, 0.45, 1);
          if (s.mg) accentTrail(s, k);
        }
      },
      frost(s, k, t) {
        const off = clamp01((t - s.ms) / 200),
          a = 1 - off,
          hex = s.mg === 'fire' ? 0xffe0d0 : s.mg === 'lightning' ? 0xb8a8ff : 0x6fd0ff,
          w = 1 + s.lv * 0.12;
        trail(s, Math.max(0, k - 0.95 + off * 0.9), k, 16, 2, 8.5 * w, ICE, hex, 1.25, a * 0.95, 0.3, off);
        each(s, k, 0.12, (p) => {
          const q = spawn(FLAKE, p.x + rnd(-4, 4), p.y, p.z + rnd(-4, 4), 0x9cdcff, rnd(380, 820));
          q.size = q.end = rnd(1.8, 3.4);
          q.vx = s.dx * 26 + rnd(-10, 10);
          q.vz = rnd(-18, 4);
          q.g = 20;
          q.spin = rnd(-3, 3);
          q.gain = 1.3;
          q.add = 0.4;
        });
        if (k < 1) {
          along(s, k, P1);
          const x = P1.x,
            y = P1.y - P1.z;
          put(air, GLOW, x, y, 19 * w, 19 * w, 0, 0, 0, 0x4fb8ff, 1.3, 0.7, 1);
          put(ground, GLOW, P1.x, P1.y, 30, 30, 0, 0, 0, 0x5cc4ff, 1, 0.5, 1);
          if (s.br === 'B')
            for (let j = 0; j < 3; j++) {
              const q = now * 0.03 + j * 2.094;
              flyMesh(bergs, s, k, UP, [6, 11, 6], tmpV.set(Math.cos(q) * 4.5, Math.sin(q) * 5, -Math.cos(q) * 4.5));
            }
          else flyMesh(bergs, s, k, UP, [8 * w, 17 * w, 8 * w]);
          if (s.mg) accentTrail(s, k);
        }
      },
      // A living stream: it reaches out, holds on its target, then the tail leaves the muzzle and catches up.
      fire(s, k, t, dt) {
        const tl = clamp01((t - s.hold) / 170),
          hot = s.br === 'A' ? 0xff9c88 : s.br === 'B' ? 0xffffd8 : 0xffffff,
          w = (1 + s.lv * 0.1 + (s.br === 'A' ? 0.12 : 0)) * (W.weather === 'rain' ? 0.85 : 1),
          n = 18;
        if (tl >= 1) return;
        if (tl === 0) {
          muzzleOf(s.t, V3);
          s.x0 = V3.x;
          s.y0 = V3.y;
          s.z0 = V3.z;
        }
        for (let pass = 0; pass < 2; pass++) {
          for (let j = 0; j <= n; j++) {
            const q = j / n,
              u = lerp(tl, k, q);
            along(s, u, P1);
            const wv = (W.noise(u * 3.2 - t * 0.011, s.seed * 50) - 0.5) * 21 * u,
              wz = (W.noise(u * 3.6 - t * 0.013, s.seed * 50 + 9) - 0.5) * 17 * u;
            rp(
              P1.x - s.dy * wv,
              P1.y - P1.z + s.dx * wv * 0.5 + wz,
              lerp(2.4, 9.5, Math.pow(u, 0.75)) * w * (pass ? 0.55 : 1),
              line(s, u),
              Math.min(1, k < 1 ? (1 - q) * 5 + 0.5 : 1) * Math.min(1, q * 8 + (tl ? 0 : 0.6)),
              pass ? 1.1 : 0.72,
            );
          }
          rend(STREAM, s.seed + pass * 0.37, hot, pass ? 1.05 : 0.95, pass ? 0.35 : 0.15, 1);
        }
        for (let j = 1; j <= 3; j++) {
          const u = lerp(tl, k, j / 3);
          along(s, u, P1);
          put(ground, GLOW, P1.x, P1.y, 30, 30, 0, 0, 0, 0xff6a1c, 1, 0.42 * u, 1);
        }
        along(s, k, P1);
        s.acc = (s.acc || 0) + dt;
        while (s.acc > 0.03) {
          // it curls up and breaks where it hits, and drips burning drops on the way
          s.acc -= 0.03;
          const q = spawn(PUFF, P1.x + rnd(-4, 4), P1.y, P1.z + rnd(-4, 4), 0x4a3e3c, rnd(260, 520));
          q.vx = s.dx * rnd(10, 60) + rnd(-22, 22);
          q.vz = rnd(10, 60);
          q.drag = 2;
          q.size = 3.4 * w;
          q.end = rnd(7, 12) * w;
          q.heat = 1.2;
          q.alpha = 0.8;
          q.spin = rnd(-2, 2);
          q.dep = Math.random() < 0.7 ? -10 : 3;
          along(s, rnd(tl, k), P2);
          const d = spawn(STREAK, P2.x, P2.y, P2.z, 0xff8a2c, rnd(240, 460));
          d.vx = s.dx * rnd(20, 90) + rnd(-14, 14);
          d.vy = s.dy * rnd(20, 60);
          d.vz = rnd(-10, 40);
          d.g = 260;
          d.size = 1.3;
          d.gain = 2.6;
        }
        if (s.mg) accentTrail(s, k);
      },
    };
    // The second element of a merged tower rides along with its shot.
    function accentTrail(s, k) {
      if (s.mg === 'fire')
        each(s, k, 0.08, (p) => {
          const q = spawn(PUFF, p.x, p.y, p.z, 0x4a3e3c, rnd(200, 380));
          q.size = 2.6;
          q.end = rnd(4, 7);
          q.heat = 1.25;
          q.alpha = 0.8;
          q.vz = rnd(4, 24);
        });
      else if (s.mg === 'frost')
        each(s, k, 0.1, (p) => {
          const q = spawn(FLAKE, p.x + rnd(-3, 3), p.y, p.z + rnd(-3, 3), 0x9cdcff, rnd(300, 640));
          q.size = q.end = rnd(1.8, 3);
          q.g = 26;
          q.spin = rnd(-3, 3);
          q.gain = 1.3;
          q.add = 0.4;
        });
      else if (s.mg === 'lightning') {
        along(s, k, P1);
        const st = Math.floor(now / 35);
        for (let j = 0; j < 2; j++) {
          const a = hash(st, j, 91) * TAU,
            r = 12 + hash(st, j, 92) * 8,
            x = P1.x,
            y = P1.y - P1.z;
          arcLine(x, y, x + Math.cos(a) * r, y + Math.sin(a) * r, NONE, 3.2, 1.4, st * 7 + j, 0.4, 3);
          rend(BOLT, 0.3, 0xd8b8ff, 1.9, 0.4, 0.9);
        }
      } else if (s.mg === 'cannon')
        each(s, k, 0.12, (p) => {
          const q = spawn(PUFF, p.x, p.y, p.z, 0xc4bcb4, rnd(260, 480));
          q.size = 2;
          q.end = rnd(4, 7);
          q.alpha = 0.5;
        });
    }
    function accentHit(mg, x, y, s) {
      if (mg === 'fire') {
        fireball(x, y, 5, 7, 14, 0x4a3e3c, 520);
        flames(x, y, 11, 4, 1700, 7.5);
        decal(SCORCH, x, y, 14, 3400);
      } else if (mg === 'frost') {
        icePatch(x, y, 4, 12, 10, 700);
        decal(FROST, x, y, 21, 2600, 380);
        flakes(x, y, 16, 20, 6, 900);
      } else if (mg === 'lightning') {
        crawl(x, y, 26, 4, 0xd8b8ff, 340);
        sparks(x, y, 9, 8, 150, 0xc8a0ff, 2.4);
        light(x, y, 22, 0xb890ff, 0.45, 180);
      } else if (mg === 'cannon') {
        dustRing(x, y, 22 * s, 8, 0xb59a78, 0.4);
        shatter(x, y, 4, 5, 100, 2.4, EARTH(), 0, 1000, 1.2);
        fireball(x, y, 4, 5, 11, 0x5e534e, 460);
      } else if (mg === 'archer') {
        rays(x, y, 9, 22, 0xe8f0b0, 1.6, 200);
        sparks(x, y, 9, 5, 130, 0xf0f4c0, 2);
      }
    }

    // ---------- lightning ----------
    // A jagged line by midpoint offsets, added to the open ribbon. rough: how far it strays, seed: which line (change it and it crackles).
    const JX = new Float32Array(130),
      JY = new Float32Array(130);
    function jag(x0, y0, x1, y1, seed, rough, lv) {
      const n = 1 << lv,
        L = Math.hypot(x1 - x0, y1 - y0) || 1,
        nx = -(y1 - y0) / L,
        ny = (x1 - x0) / L;
      JX[0] = x0;
      JY[0] = y0;
      JX[n] = x1;
      JY[n] = y1;
      for (let st = n, amp = L * rough; st > 1; st >>= 1, amp *= 0.54)
        for (let i = 0; i < n; i += st) {
          const m = i + (st >> 1),
            o = (hash(m, st, seed) - 0.5) * amp;
          JX[m] = (JX[i] + JX[i + st]) / 2 + nx * o;
          JY[m] = (JY[i] + JY[i + st]) / 2 + ny * o;
        }
      return n;
    }
    function arcLine(x0, y0, x1, y1, d, w0, w1, seed, rough, lv, upto = 1) {
      const n = jag(x0, y0, x1, y1, seed, rough, lv),
        m = Math.max(1, Math.round(n * upto));
      for (let i = 0; i <= m; i++) rp(JX[i], JY[i], lerp(w0, w1, i / n), d, 1, i / n);
      return m;
    }
    // One stroke with its side branches: thick at the start, thin at the end.
    function stroke(x0, y0, x1, y1, w0, w1, seed, a, hex, gain, forks) {
      const n = arcLine(x0, y0, x1, y1, NONE, w0, w1, seed, 0.3, 4),
        L = Math.hypot(x1 - x0, y1 - y0),
        an = Math.atan2(y1 - y0, x1 - x0),
        px = [],
        py = [];
      for (let j = 0; j < forks; j++) {
        const i = 2 + Math.floor(hash(j, seed, 5) * (n - 4));
        px.push(JX[i], i / n);
        py.push(JY[i]);
      }
      rend(BOLT, (seed % 97) / 97, hex, gain, 0.12, a);
      for (let j = 0; j < forks; j++) {
        const u = px[j * 2 + 1],
          b = an + (hash(j, seed, 6) - 0.5) * 2.1,
          l = Math.min(34, L * 0.36) * (0.5 + hash(j, seed, 7)),
          w = lerp(w0, w1, u) * 0.55;
        arcLine(
          px[j * 2],
          py[j],
          px[j * 2] + Math.cos(b) * l,
          py[j] + Math.sin(b) * l,
          NONE,
          w,
          0.5,
          seed + 31 + j,
          0.42,
          3,
        );
        rend(BOLT, 0.4, hex, gain * 0.8, 0.12, a * 0.85);
      }
    }
    // Small arcs that crawl outwards over the ground.
    function crawl(x, y, r, n, hex, ms) {
      if (crawls.length < 40) crawls.push({ x, y, r, n, hex, ms, t0: now, a: rnd(TAU), seed: Math.floor(rnd(900)) });
    }
    function drawCrawls() {
      for (let i = crawls.length - 1; i >= 0; i--) {
        const c = crawls[i],
          u = (now - c.t0) / c.ms;
        if (u >= 1) {
          crawls.splice(i, 1);
          continue;
        }
        const st = Math.floor(now / 45);
        for (let j = 0; j < c.n; j++) {
          const a = c.a + (j / c.n) * TAU + (hash(j, c.seed, 3) - 0.5),
            r1 = c.r * (0.35 + 0.65 * Math.min(1, u * 2)) * (0.7 + 0.5 * hash(j, c.seed, 4)),
            r0 = c.r * clamp01(u * 1.3 - 0.35),
            b = a + (hash(j, st, c.seed) - 0.5) * 0.5;
          if (r1 - r0 < 3) continue;
          // jagged in the plane of the ground: built on doubled y, then flattened
          const n = jag(
            c.x + Math.cos(a) * r0,
            Math.sin(a) * r0,
            c.x + Math.cos(b) * r1,
            Math.sin(b) * r1,
            st * 13 + j + c.seed,
            0.55,
            3,
          );
          for (let q = 0; q <= n; q++) rp(JX[q], c.y + JY[q] * 0.5, lerp(4.2, 1.6, q / n), c.y, 1, 0);
          rend(BOLT, hash(j, 1, 2), c.hex, 1.9, 0.35, (1 - u) * 0.95, true);
        }
        put(ground, GLOW, c.x, c.y, c.r * 1.5, c.r * 1.5, 0, 0, 0, c.hex, 1, 0.45 * (1 - u), 0.9);
      }
    }
    // An arc from a tower's ball (t) or from the enemy it left (from) to its target. (x, y) is where it leaves if that enemy is gone.
    function bolt(t, own, from, to, x, y) {
      if (bolts.length > 60) bolts.shift();
      const p = enemyAt(to),
        q = from && from.def ? enemyAt(from) : { sx: x, sy: y },
        el = t.merge && (t.key === 'fire' || t.merge.key === 'fire') ? 'plasma' : t.key;
      bolts.push({
        t: own ? t : null,
        src: t,
        from: from && from.def ? from : null,
        to,
        x0: q.sx,
        y0: q.sy - 14,
        x1: p.sx,
        y1: p.sy - chest(to),
        g: p.sy,
        t0: now,
        seed: 1 + Math.floor(rnd(800)),
        lv: own ? (t.nodes || NO_LIST).length : 1,
        m4: master(t),
        br: branch(t),
        el,
        fresh: true,
      });
    }
    function drawBolts() {
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i],
          t = now - b.t0,
          life = 430;
        if (t > life) {
          bolts.splice(i, 1);
          continue;
        }
        if (t < 170) {
          // it holds on to both ends while it burns
          if (b.t) {
            const m = muzzleOf(b.t, V3);
            b.x0 = m.x;
            b.y0 = m.y - m.z;
          } else if (b.from && b.from.hp > 0) {
            const p = foeAt(b.from, F1);
            b.x0 = p.x;
            b.y0 = p.y - chest(b.from);
          }
          if (b.to.hp > 0) {
            const p = foeAt(b.to, F1);
            b.x1 = p.x;
            b.y1 = p.y - chest(b.to);
            b.g = p.y;
          }
        }
        const main = !!b.t,
          plasma = b.el === 'plasma',
          st = Math.min(4, Math.floor(t / 42)),
          seed = b.seed + st * 17,
          a = t < 170 ? 1 - 0.25 * (st % 2) : 0,
          w0 = main ? 8 + b.lv * 0.8 : 5.6,
          w1 = main ? 3.8 : 2.8,
          hex = plasma ? 0xff5cc0 : b.br === 'B' ? 0xc4b0ff : b.br === 'C' ? 0x8ff0e0 : 0xffdc50;
        if (a) {
          stroke(b.x0, b.y0, b.x1, b.y1, w0, w1, seed, a, hex, 1.9, main ? 2 + b.lv : 1);
          if (main && b.lv > 1)
            stroke(
              b.x0,
              b.y0,
              b.x1,
              b.y1,
              w0 * 0.5,
              w1 * 0.6,
              seed + 411,
              a * 0.75,
              plasma ? 0xffc070 : b.br === 'B' ? 0xffffff : 0xffa040,
              1.6,
              1,
            );
          if (main && b.m4) stroke(b.x0, b.y0, b.x1, b.y1, w0 * 0.55, w1, seed + 97, a * 0.8, 0xffffff, 1.7, 2);
          D = b.g - 12;
          put(air, GLOW, b.x1, b.y1, 22, 22, 0, 0, 0, 0x9a70ff, 1.5, a * 0.8, 1);
          D = NONE;
          if (main) put(air, FLARE, b.x0, b.y0, 17, 17, 0.4, 0, 0, hex, 2, a, 0.6);
          put(ground, GLOW, (b.x0 + b.x1) / 2, (b.g + b.y0 + 40) / 2, 60, 40, 0, 0, 0, 0xb898ff, 1, 0.22 * a, 1);
        } else {
          // afterglow: the air stays violet along the last path and drifts apart
          const u = (t - 170) / (life - 170);
          arcLine(
            b.x0,
            b.y0 - u * 3,
            b.x1,
            b.y1 - u * 3,
            NONE,
            w0 * (0.42 + u * 0.5),
            w1 * (0.6 + u),
            b.seed + 68,
            0.3,
            4,
          );
          rend(LINE, 0, plasma ? 0xff4090 : b.br === 'B' ? 0x7a60ff : 0x9a60ff, 1.5, 0.5, (1 - u) * (1 - u) * 0.75);
        }
        if (b.fresh) {
          b.fresh = false;
          const el = main ? 1 : 0.7;
          mark(b.x1, b.g, b.g - b.y1, b.src);
          light(b.x1, b.g, 26, plasma ? 0xff70b0 : b.br === 'B' ? 0xb8a0ff : 0xffe080, 0.22 * el, 200);
          sparks(b.x1, b.g, b.g - b.y1, Math.round((7 + b.lv * 2) * el), 160, hex, 2.4);
          rays(b.x1, b.g, b.g - b.y1, 22, hex, 1.4, 170);
          crawl(b.x1, b.g, (18 + b.lv * 4) * el, main ? 3 + b.lv : 3, hex, 360);
          if (main && b.lv > 1) decal(SCORCH, b.x1, b.g, 9 + b.lv, 1800);
          if (K.arcHit) K.arcHit(b.src, b, main);
        }
      }
    }

    // ---------- tower events: muzzles and impacts ----------
    function muzzleFx(t) {
      const m = muzzleOf(t, { x: 0, y: 0, z: 0 }),
        ax = (Math.cos(t.aim) - Math.sin(t.aim)) * 0.7071,
        ay = (Math.cos(t.aim) + Math.sin(t.aim)) * 0.35,
        lv = (t.nodes || NO_LIST).length,
        br = branch(t);
      if (t.key === 'cannon') {
        // the blast leaves along the barrel
        const s = 1 + lv * 0.12;
        for (let i = 0; i < 13; i++) {
          const q = spawn(PUFF, m.x, m.y, m.z, 0xc4bcb4, rnd(420, 1000)),
            v = rnd(20, 130) * s;
          q.vx = ax * v + rnd(-14, 14);
          q.vy = ay * v;
          q.vz = rnd(-6, 16);
          q.drag = 3;
          q.size = 3;
          q.end = rnd(8, 15) * s;
          q.heat = i < 5 ? 1.15 : 0;
          q.alpha = 0.62;
          q.spin = rnd(-1, 1);
          q.dep = 5;
        }
        for (let i = 0; i < 11; i++) {
          const q = spawn(STREAK, m.x, m.y, m.z, 0xffa040, rnd(140, 320)),
            v = rnd(120, 280);
          q.vx = ax * v + rnd(-50, 50);
          q.vy = ay * v;
          q.vz = rnd(-30, 50);
          q.size = 1.5;
          q.gain = 2.8;
          q.dep = 6;
        }
        glow(m.x + ax * 6, m.y, m.z - ay * 6, 25 * s, 0xff9030, 1.9, 120, FLARE, 8);
        glow(m.x, m.y, m.z, 30 * s, 0xff7a24, 1.2, 150, GLOW, 8);
        light(m.x, m.y, 56, 0xffb060, 0.2, 150);
      } else if (t.key === 'fire') {
        glow(m.x, m.y, m.z, 20, 0xff7a24, 1.4, 260, GLOW, 8);
        for (let i = 0; i < 5; i++) {
          const q = spawn(PUFF, m.x, m.y, m.z, 0x584a46, rnd(260, 480));
          q.vx = rnd(-26, 26);
          q.vz = rnd(4, 40);
          q.size = 3;
          q.end = rnd(7, 10);
          q.heat = 1.25;
          q.alpha = 0.7;
          q.dep = 6;
        }
      } else if (t.key === 'frost') {
        glow(m.x, m.y, m.z, 20, 0x5cc4ff, 1.4, 240, GLOW, 8);
        const p = spawn(FLAKE, m.x, m.y, m.z, 0x9cdcff, 300);
        p.size = 5;
        p.end = 15;
        p.gain = 1.5;
        p.spin = 2;
        p.add = 0.5;
        p.dep = 8;
        flakes(m.x, m.y, 12, m.z, 4 + lv, 600, 2.6);
      } else if (t.key === 'archer') {
        const p = glow(m.x, m.y, m.z, 9, br === 'A' ? 0xffd070 : 0xf6f2dc, 1.1, 90, FLARE, 8);
        p.size = 4;
      } else if (t.key === 'lightning') glow(m.x, m.y, m.z, 24, br === 'B' ? 0xb8a0ff : 0xffdc50, 1.6, 200, GLOW, 8);
      else if (K.muzzle) K.muzzle(t, m, lv, br);
    }
    function impactFx(ev) {
      busy += 1;
      calm = 1 / (1 + 0.28 * Math.max(0, busy - 1.6));
      fight = true;
      hitFx(ev);
      fight = false;
      calm = 1;
    }
    function hitFx({ t, target, sx, sy, crit, shot, hop, fromX, fromY }) {
      if (hop) {
        const q = proj(fromX, fromY);
        bolt(t, false, shot && shot.from, target, q.sx, q.sy);
        return;
      } // a chain jumps on
      let x = sx,
        y = sy;
      const land = shot && shot.homing === false;
      if (!land && target && target.def && isFinite(target.x)) {
        const p = enemyAt(target);
        x = p.sx;
        y = p.sy;
      }
      const lv = (t.nodes || NO_LIST).length,
        br = branch(t),
        z = land ? 8 : target && target.def ? chest(target) : 10,
        mg = t.merge ? t.merge.key : '';
      mark(x, y, z, t);
      if (t.key === 'archer') {
        const hex = br === 'A' ? 0xffd070 : 0xf6f2dc;
        sparks(x, y, z, 5 + lv * 2, 120, hex, 1.7);
        rays(x, y, z, 17 + lv * 3, hex, 1.2, 160);
        if (crit) {
          rays(x, y, z, 48, 0xffc040, 2.6, 320, 6);
          glow(x, y, z, 26, 0xffb030, 2.2, 200, FLARE, 6);
          ring(x, y, 24, 0xffd060, 1.6, 300, 0.4);
          sparks(x, y, z, 14, 210, 0xffc850);
        }
      } else if (t.key === 'cannon') {
        const sp = t.eff && t.eff.splash ? t.eff.splash : 1.1,
          s = 0.95 + lv * 0.07 + (sp - 1.1) * 0.16;
        explosion(x, y, s);
        if (br === 'A') {
          ring(x, y, 44 * s, 0xff8a3c, 1.5, 460, 0.7, 60);
          if (lv > 2)
            for (let i = 0; i < 9; i++) {
              const p = spawn(PUFF, x + rnd(-6, 6), y, rnd(6), 0x4a403e, rnd(700, 1300));
              p.vz = rnd(50, 110);
              p.drag = 1.4;
              p.size = 5;
              p.end = rnd(10, 16);
              p.heat = 1.1;
              p.alpha = 0.7;
              p.wait = i * 22;
              p.dep = -11;
            }
        }
        if (br === 'B')
          for (let i = 0, n = 2 + lv; i < n; i++) {
            // bomblets hop out and pop
            const a = ((i + rnd(0.6)) / n) * TAU,
              r = sp * W.U * rnd(0.5, 0.8),
              ex = x + Math.cos(a) * r,
              ey = y + Math.sin(a) * r * 0.5;
            comet(
              (u, o) => {
                o.x = lerp(x, ex, u);
                o.y = lerp(y, ey, u);
                o.z = Math.sin(u * Math.PI) * 26;
              },
              260 + i * 24,
              0.5,
              2.2,
              0xff9a3c,
              2,
              0,
              {
                onEnd: () => {
                  fireball(ex, ey, 2, 6, 12, 0x5e534e, 480);
                  sparks(ex, ey, 3, 6, 110, 0xff9a40);
                  glow(ex, ey, 4, 18, 0xff8a30, 1.6, 150);
                  shatter(ex, ey, 2, 3, 80, 1.8, EARTH(), 0, 900, 1.2);
                  decal(SCORCH, ex, ey, 10, 2600);
                },
              },
            );
          }
      } else if (t.key === 'fire') {
        const s = 1 + lv * 0.1;
        fireball(x, y, 4, 8, 16 * s, 0x4a3e3c, 620);
        sparks(x, y, 8, 8 + lv * 2, 120, 0xff7a24);
        rays(x, y, 8, 26 * s, 0xff7a24, 1.7, 200);
        decal(SCORCH, x, y, 17 * s, 4200);
        flames(x, y, 15 * s, 4 + lv, br === 'A' ? 2800 : 1900, 8 + lv, br === 'A' ? 0xff9c88 : 0xffffff);
        heat(x, y, 4, 24 * s, 900, 0.9);
        light(x, y, 24, 0xff7a30, 0.5, 260);
        if (W.weather === 'rain' || W.weather === 'storm') steam(x, y, 15, 4);
      } else if (t.key === 'frost') {
        const s = 1 + lv * 0.12,
          wide = t.eff && t.eff.aoeSlow;
        shatter(x, y, z, 7 + lv * 2, 115, 2.4, 0x9fd8ff, -0.35, 900);
        rays(x, y, z, 28 * s, 0x6fc8ff, 1.7, 220);
        flakes(x, y, 20 * s, 26, 7 + lv * 2, 1100);
        decal(FROST, x, y, (wide ? 34 : 23) * s, 3000 + lv * 500, 520);
        icePatch(x, y, 4 + lv, 13 * s, 9 + lv * 2, 620 + lv * 160);
        if (wide) icePatch(x, y, 9, 29, 10, 900);
        for (let i = 0; i < 4; i++) {
          const m = spawn(PUFF, x + rnd(-10, 10), y + rnd(-5, 5), 3, 0xd4ecff, rnd(700, 1200));
          m.size = 6;
          m.end = rnd(14, 20);
          m.asp = 0.55;
          m.rot = 0;
          m.alpha = 0.24;
          m.vx = rnd(-14, 14);
          m.dep = -8;
        }
        light(x, y, 22, 0x6fc8ff, 0.4, 240);
      }
      if (K.hit)
        K.hit(t, x, y, z, target, shot, crit); // thorns, light, branches, masteries and what a fusion adds (fx_magic.js)
      else if (mg && t.key !== mg) accentHit(mg, x, y, 1 + lv * 0.1);
    }

    // ---------- ceremonies: build, upgrade, sell, merge, fireworks ----------
    // Rune circles and shafts of light that live for a while: { type, x, y, r, h, hex, k, t0, ms, gain, alpha }.
    const signs = [];
    const sigil = (x, y, r, hex, k, ms, gain = 1.6, wait = 0) =>
      signs.push({ type: SIGIL, x, y, r, hex, k, t0: now + wait, ms, gain, seed: Math.random() });
    const pillar = (x, y, r, h, hex, ms, gain = 1.4, wait = 0) =>
      signs.push({ type: PILLAR, x, y, r, h, hex, k: 0, t0: now + wait, ms, gain, seed: Math.random() });
    function drawSigns() {
      for (let i = signs.length - 1; i >= 0; i--) {
        const s = signs[i],
          t = now - s.t0,
          u = t / s.ms;
        if (t < 0) continue;
        if (u >= 1) {
          signs.splice(i, 1);
          continue;
        }
        if (s.type === SIGIL) {
          const g = 1 - Math.pow(1 - clamp01(u / 0.34), 2),
            r = s.r * (0.9 + 0.1 * g + 0.06 * u);
          put(ground, SIGIL, s.x, s.y, r, r, 0, s.seed, s.k, s.hex, s.gain, Math.min(1, (1 - u) * 2.6), 0.3, g);
        } else {
          const up = 1 - Math.pow(1 - clamp01(u / 0.18), 3),
            h = s.h * up;
          D = s.y;
          BIAS = s.r * 0.7;
          put(
            air,
            PILLAR,
            s.x,
            s.y - h + s.r * 0.35,
            s.r,
            h,
            0,
            s.seed,
            0,
            s.hex,
            s.gain,
            Math.min(1, (1 - u) * 2.4),
            0.55,
            clamp01((u - 0.45) / 0.55) * 1.2,
          );
          D = NONE;
          BIAS = 0;
        }
      }
    }
    const helix = (x, y, r, h, turns, phase) => (u, o) => {
      const a = phase + u * turns * TAU,
        q = r * (1 - 0.35 * u * u);
      o.x = x + Math.cos(a) * q;
      o.y = y + Math.sin(a) * q * 0.5;
      o.z = h * u;
    };
    // Towers put themselves together in towers.js (BUILT and REBUILT ms). Until the last part lands there is only a low glow
    // on the ground; then comes one crisp burst.
    const BUILT = 660,
      REBUILT = 800;
    // Towers move on real time and the effects on the game's clock: what must meet a landing waits with the towers.
    const soon = (s, fn) => (W.feel && W.feel.after ? W.feel.after(s, fn) : after(s * 1000, fn));
    const top = (t) => Math.min(130, (W.towerHeight ? W.towerHeight(t.key, t.nodes || NO_LIST) : 70) * 0.866);
    const stands = (t) => !scene.towers || scene.towers.includes(t); // it may be sold before it is finished
    function build(t, x, y) {
      chips(x, y, 2, 6, 80, 0x9a8260);
      soon(BUILT / 1000, () => {
        if (!stands(t)) return;
        ring(x, y, 34, 0xffd890, 1.1, 320, 0.5);
        twinkles(x, y, 20, 40, 8, 0xffd890, 520, 1.8);
        glow(x, y, top(t), 11, 0xffd070, 1.7, 240, FLARE, 8);
      });
    }
    function finish(x, y, z, hex, tier) {
      // the last part clicks in: a star at the top, a shower of sparks, a ring on the ground
      glow(x, y, z, 24 + tier * 3, 0xffb838, 1.9, 280, FLARE, 8);
      rays(x, y, z, 26 + tier * 6, 0xffa828, 1.7, 340, -12);
      ring(x, y, 44 + tier * 4, 0xffc040, 1.5, 420, 0.7);
      light(x, y, z * 0.8, 0xffc060, 0.5, 420, true);
      for (let i = 0; i < 10 + tier * 6; i++) {
        const p = spawn(FLARE, x, y, z, i % 3 ? 0xffc040 : hex, rnd(420, 900)),
          a = rnd(TAU),
          v = rnd(30, 80);
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = rnd(0, 80);
        p.g = 150;
        p.drag = 1.2;
        p.size = p.end = rnd(2, 4);
        p.gain = 2;
      }
    }
    function upgrade(t, x, y) {
      const tier = Math.max(1, (t.nodes || NO_LIST).length),
        hex = t.def ? t.def.color : 0xffc850;
      sigil(x, y, 32 + tier * 3, 0xffc040, 2 + tier, 1700, 1.4);
      emit(REBUILT - 100, 110, () => {
        const a = rnd(TAU),
          p = spawn(FLARE, x + Math.cos(a) * 30, y + Math.sin(a) * 15, 2, 0xffc850, 420);
        p.vz = rnd(10, 26);
        p.size = p.end = rnd(1.8, 3);
        p.gain = 1.8;
      });
      soon(REBUILT / 1000, () => {
        if (!stands(t)) return;
        const z = top(t);
        finish(x, y, z, hex, tier);
        for (let i = 0; i < 2; i++)
          comet(helix(x, y, 27, z + 14, 1 + tier * 0.15, i * Math.PI), 460, 0.5, 2, i ? hex : 0xffc040, 1.9, 0, {
            pts: 24,
          });
      });
    }
    function coins(x, y, z, n, speed) {
      for (let i = 0; i < n; i++) {
        const a = rnd(TAU),
          v = speed * rnd(0.3, 1),
          p = spawn(COIN, x, y, z, 0xffc02c, rnd(900, 1500));
        p.vx = Math.cos(a) * v;
        p.vy = Math.sin(a) * v * 0.5;
        p.vz = rnd(110, 210);
        p.g = 430;
        p.size = p.end = rnd(3.2, 4.4);
        p.spin = rnd(8, 17);
        p.bounce = 0.45;
        p.gain = 1.15;
        p.dep = 3;
      }
    }
    // The tower comes down in dust and stone, and its worth jumps out as coins.
    function sell(t, x, y) {
      const wood = t.key === 'archer' || t.key === 'lightning';
      for (let q = 0; q < 3; q++)
        shatter(
          x,
          y,
          8 + q * 15,
          9,
          62,
          3.1,
          wood ? [0x8a5a34, 0x6f4526, 0xb08a58, 0xa89c8c] : [0xb0a288, 0x8f8474, 0xc8b89a, 0x6f6a64],
          0,
          1500,
          0.4,
        );
      for (let i = 0; i < 16; i++) {
        const p = spawn(
          PUFF,
          x + rnd(-10, 10),
          y + rnd(-5, 5),
          rnd(4, 46),
          W.season === 0 ? 0xdfe6f0 : 0xcbb898,
          rnd(520, 1000),
        );
        p.vx = rnd(-26, 26);
        p.vz = rnd(-30, 8);
        p.drag = 2;
        p.size = 7;
        p.end = rnd(14, 22);
        p.alpha = 0.6;
        p.dep = 6;
        p.spin = rnd(-1, 1);
      }
      dustRing(x, y, 32, 18, W.season === 0 ? 0xe4eaf4 : 0xd2bd98, 0.5);
      coins(x, y, 18, 14, 70);
      twinkles(x, y, 18, 50, 16, 0xffd050, 900, 2);
      after(120, () => ring(x, y, 30, 0xffcf5a, 1.1, 420, 0.4));
    }
    // The second tower jumps into the first (feel.leaps, towers.js) and its element streams after it; where it lands both flare up.
    const FUSED = 0.5, // seconds until the second tower lands in the first (feel.js)
      FUSE_BURST = { fire: 1, frost: 1, lightning: 1, cannon: 1 };
    function merge(a, b) {
      const p = at(a),
        q = at(b),
        ca = a.def.color,
        cb = b.def.color,
        ha = EL[a.key] || ca,
        hb = EL[b.key] || cb;
      dustRing(q.sx, q.sy, 30, 14, 0xcfc4d8, 0.45);
      glow(q.sx, q.sy, 26, 30, hb, 1.5, 380);
      rays(q.sx, q.sy, 24, 46, hb, 1.7, 380);
      shatter(q.sx, q.sy, 24, 12, 80, 2.2, [0xa89c8c, 0x8a7f90], 0, 1000, 0.7);
      ring(q.sx, q.sy, 34, hb, 1.4, 420, 0.7);
      for (let i = 0; i < 4; i++) {
        const ph = (i / 4) * TAU;
        comet(
          (u, o) => {
            const e = u * u * (3 - 2 * u),
              r = 30 * e + 3,
              w = ph + u * 7;
            o.x = lerp(q.sx, p.sx, e) + Math.cos(w) * r;
            o.y = lerp(q.sy, p.sy, e) + Math.sin(w) * r * 0.5;
            o.z = lerp(28, 5, e) + Math.sin(u * Math.PI) * 10;
          },
          FUSED * 1000 - 60 + i * 15,
          0.42,
          3,
          i % 2 ? cb : hb,
          2,
          i * 15,
          { pts: 26, look: b.key === 'frost' ? ICE : LINE },
        );
      }
      sigil(p.sx, p.sy, 40, hb, 4, 1100, 1.3);
      light(q.sx, q.sy, 40, hb, 0.5, 420, true);
      soon(FUSED, () => {
        if (!stands(a)) return;
        const x = p.sx,
          y = p.sy,
          z = top(a);
        ring(x, y, 72, ha, 1.6, 520, 0.8);
        ring(x, y, 52, hb, 1.6, 460, 0.5, 90);
        rays(x, y, z * 0.6, 70, hb, 1.5, 380, -14);
        dustRing(x, y, 44, 16, 0xcfc4d8, 0.45);
        for (let i = 0; i < 2; i++)
          comet(helix(x, y, 27, z + 16, 1.2, i * Math.PI), 560, 0.5, 2.6, i % 2 ? ha : hb, 1.8, 0, { pts: 24 });
        sparks(x, y, z * 0.7, 18, 190, hb, 2.2);
        light(x, y, 44, hb, 0.6, 420, true);
        accentHit(FUSE_BURST[b.key] ? b.key : 'archer', x, y + 4, 1.6);
      });
    }

    // Fireworks. A shell climbs from the ground and opens as a peony, a ring, a golden willow or a crackling ball.
    const PARTY = [0xff9a20, 0xff4a30, 0xffc030, 0xe050ff, 0x48a8ff, 0x50e07a, 0xff5a9a];
    function ember(x, y, z, vx, vz, hex, ms, size, g, drag, len) {
      const p = spawn(STREAK, x, y, z, hex, ms);
      p.vx = vx;
      p.vz = vz;
      p.g = g;
      p.drag = drag;
      p.size = size;
      p.gain = 2.6;
      p.len = len;
      p.dep = NONE;
      return p;
    }
    function open(x, y, z, hex, kind, s) {
      const two = pick(PARTY);
      glow(x, y, z, 78 * s, hex, 1.3, 460, GLOW, NONE);
      glow(x, y, z, 26 * s, hex, 2.4, 220, FLARE, NONE);
      light(x, y, z * 0.7, hex, 0.55 * s, 420);
      if (kind === 'willow') {
        for (let i = 0; i < 26; i++) {
          const a = rnd(TAU),
            v = 150 * s * Math.sqrt(rnd(0.15, 1)),
            ms = rnd(1700, 2500),
            T0 = ms / 1000;
          comet(
            (u, o) => {
              const q = u * T0,
                f = (1 - Math.exp(-2 * q)) / 2;
              o.x = x + Math.cos(a) * v * f;
              o.y = y;
              o.z = z + (Math.sin(a) * v + 26) * f - 17 * q * q * q ** 0.2;
            },
            ms,
            0.34,
            1.7 * s,
            i % 4 ? 0xffb430 : 0xffd880,
            1.9,
            0,
            { pts: 12, head: i % 3 === 0, over: true },
          );
        }
        return;
      }
      if (kind === 'ring') {
        const tilt = rnd(0.25, 0.6),
          turn = rnd(-0.5, 0.5),
          v = 140 * s;
        for (let i = 0; i < 54; i++) {
          const a = (i / 54) * TAU,
            px = Math.cos(a) * v,
            pz = Math.sin(a) * v * tilt;
          ember(
            x,
            y,
            z,
            px * Math.cos(turn) - pz * Math.sin(turn),
            px * Math.sin(turn) + pz * Math.cos(turn) + 14,
            hex,
            rnd(900, 1150),
            1.7,
            42,
            2,
            1.3,
          );
        }
      } else
        for (let i = 0; i < 100; i++) {
          const a = rnd(TAU),
            c = Math.sqrt(1 - rnd() ** 2),
            v = 142 * s * (0.35 + 0.65 * c);
          ember(x, y, z, Math.cos(a) * v, Math.sin(a) * v + 16, hex, rnd(760, 1350), 1.75, 62, 2.1, 1.45);
        }
      for (let i = 0; i < 30; i++) {
        const a = rnd(TAU),
          v = 62 * s * Math.sqrt(rnd(0.1, 1));
        ember(x, y, z, Math.cos(a) * v, Math.sin(a) * v + 12, two, rnd(600, 1000), 1.5, 50, 1.9, 1);
      }
      if (kind === 'crackle')
        for (let i = 0; i < 46; i++) {
          const a = rnd(TAU),
            d = 64 * s * Math.sqrt(rnd(0.1, 1)),
            p = spawn(FLARE, x + Math.cos(a) * d, y, z + Math.sin(a) * d - 8, 0xffe0a0, 170);
          p.wait = rnd(620, 1250);
          p.size = p.end = rnd(4, 8) * s;
          p.gain = 2.6;
          p.dep = NONE;
        }
    }
    function rocket(x, y, top, hex, kind = pick(['peony', 'peony', 'ring', 'willow', 'crackle']), s = 1) {
      const x0 = x + rnd(-16, 16),
        z0 = 8,
        bend = rnd(-9, 9);
      comet(
        (u, o) => {
          const e = 1 - (1 - u) * (1 - u);
          o.x = lerp(x0, x, e) + Math.sin(u * 3) * bend * (1 - u);
          o.y = y;
          o.z = lerp(z0, top, e);
        },
        520,
        0.45,
        2.1,
        0xffc060,
        2,
        0,
        { over: true, onEnd: () => open(x, y, top, hex, kind, s) },
      );
      const p = spawn(PUFF, x0, y, z0, 0xd8d0c8, 700);
      p.size = 3;
      p.end = 11;
      p.alpha = 0.5;
      p.vz = 12;
    }
    function waveClear(flawless, final) {
      const g = scene,
        pts = g.path.points,
        p = at(pts[pts.length - 1]),
        n = final ? 9 : flawless ? 6 : 3;
      sigil(p.sx, p.sy, 58, 0xffc040, 5, 2200, 1.5);
      pillar(p.sx, p.sy, 34, 92, 0xffb838, 1500, 1.3);
      ring(p.sx, p.sy, 84, 0xffcf5a, 1.4, 900, 0.7);
      twinkles(p.sx, p.sy, 34, 96, 30, 0xffc850, 1500, 2.2);
      light(p.sx, p.sy, 50, 0xffc060, 0.8, 800, true);
      if (typeof g.posAt === 'function' && g.path.total)
        roads().forEach((road, lane) =>
          emit(1500, 24, (u) => {
            // gold runs back along each road to its gate
            const q = at(g.posAt((road.total || g.path.total) * (1 - u), lane)),
              w = spawn(GLOW, q.sx, q.sy, 0, 0xffb030, 620);
            w.flat = true;
            w.size = 26;
            w.end = 34;
            w.alpha = 0.5;
            w.add = 0.8;
            w.gain = 1.2;
            for (let i = 0; i < 2; i++) {
              const s = spawn(
                FLARE,
                q.sx + rnd(-12, 12),
                q.sy + rnd(-6, 6),
                2,
                i ? 0xffc850 : 0xffe6a0,
                rnd(600, 1300),
              );
              s.vz = rnd(20, 60);
              s.drag = 1;
              s.size = s.end = rnd(2.4, 5);
              s.gain = 2.1;
              s.sway = 3;
            }
          }),
        );
      for (let i = 0; i < n; i++)
        after(120 + i * 230 + rnd(90), () =>
          rocket(
            p.sx + (i % 2 ? 1 : -1) * rnd(14, 80),
            p.sy,
            rnd(120, 180),
            PARTY[(i * 2 + 1) % PARTY.length],
            undefined,
            flawless ? 0.95 : 0.75,
          ),
        );
    }
    // Victory: a long show over the keep, golden willows last, with confetti sinking through it.
    function victory() {
      const pts = scene.path.points,
        p = at(pts[pts.length - 1]),
        x = p.sx,
        y = p.sy;
      sigil(x, y, 96, 0xffc040, 7, 9000, 1.6);
      pillar(x, y, 40, 130, 0xffb838, 5200, 1.4);
      ring(x, y, 170, 0xffcf5a, 1.7, 1400, 0.8);
      ring(x, y, 110, 0xff9a40, 1.5, 1200, 0.6, 160);
      light(x, y, 60, 0xffc060, 1.3, 1300, true);
      coins(x, y, 60, 40, 150);
      for (let i = 0; i < 30; i++)
        after(200 + i * 260 + rnd(140), () =>
          rocket(
            x + rnd(-210, 150),
            y + rnd(-30, 30),
            rnd(150, 250),
            PARTY[i % PARTY.length],
            undefined,
            rnd(0.95, 1.35),
          ),
        );
      for (let i = 0; i < 6; i++)
        after(8300 + i * 130, () => rocket(x - 190 + i * 66, y, 210 + (i % 2) * 34, 0xffc030, 'willow', 1.5));
      for (let i = 0; i < 280; i++) {
        const q = spawn(
          i % 5 ? SHARD : FLARE,
          x + rnd(-240, 180),
          y + rnd(-60, 60),
          rnd(150, 330),
          PARTY[i % PARTY.length],
          rnd(2800, 5400),
        );
        q.vz = -rnd(26, 54);
        q.vx = rnd(-12, 12);
        q.spin = rnd(-6, 6);
        q.size = q.end = rnd(2, 3.4);
        q.asp = 0.55;
        q.gain = 1.05;
        q.sway = 14;
        q.wait = rnd(5200);
        q.dep = NONE;
      }
    }

    // ---------- abilities ----------
    let rock;
    const meteor = { on: false },
      aim = { a: 0, x: 0, y: 0, kind: 0 };
    function buildModels() {
      const g = new T.IcosahedronGeometry(1, 3),
        p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          s =
            0.78 +
            0.34 * W.noise(x * 1.9 + z * 0.7 + 9, y * 1.9 - z * 0.9 + 4) +
            0.12 * W.noise(x * 5 + 3, y * 5 + z * 4);
        p.setXYZ(i, x * s, y * s, z * s);
      }
      g.computeVertexNormals();
      rock = new T.Mesh(
        g,
        W.patch(new T.MeshStandardMaterial({ color: 0x3a2a24, roughness: 0.95, flatShading: true }), {
          vertPars: 'varying vec3 vLoc;',
          vert: 'vLoc = position;',
          fragPars: 'varying vec3 vLoc;',
          key: 'fxrock',
          emissive:
            '{ float q = 1. - abs(w3noise(vLoc.xy * 3.1 + vLoc.z * 2.3) * 2. - 1.); float q2 = w3noise(vLoc.zy * 2.2 + 7.); totalEmissiveRadiance += mix(vec3(1.2, .14, .01), vec3(2.6, .85, .1), q) * smoothstep(.66, .95, q) + vec3(.7, .12, .02) * q2; }',
        }),
      );
      rock.castShadow = true;
      rock.visible = false;
      rock.frustumCulled = false;
      W.scene.add(rock);
      const cm = new T.Mesh(new T.ConeGeometry(0.34, 0.36, 6), W.mat(0xffffff)),
        bm = new T.Mesh(new T.CylinderGeometry(0.34, 0.26, 0.74, 6), cm.material),
        grp = new T.Group();
      cm.position.y = 0.9;
      bm.position.y = 0.36;
      grp.add(cm, bm);
      const geo = W.merge(grp),
        mat = W.patch(
          new T.MeshStandardMaterial({ color: 0x5fa8e0, roughness: 0.16, metalness: 0.05, flatShading: true }),
          {
            vertPars: 'varying float vH;',
            vert: 'vH = position.y;',
            fragPars: 'varying float vH;',
            key: 'fxice',
            emissive:
              '{ vec3 vd = normalize(vViewPosition); float fr = pow(1. - abs(dot(normal, vd)), 2.); totalEmissiveRadiance += vec3(.015, .07, .15) * (.3 + vH) + vec3(.25, .55, .8) * fr * .55; }',
          },
        );
      spikes = dynamic(new T.InstancedMesh(geo, mat, SPIKES));
      bergs = dynamic(new T.InstancedMesh(geo.clone().translate(0, -0.55, 0), mat, 90));
      // The arrow points along +x, its tip near the origin's front: shaft, iron head, three vanes.
      const ag = new T.Group(),
        shaft = new T.Mesh(new T.CylinderGeometry(0.62, 0.62, 19, 6), W.mat(0xb98a54, 0.8)),
        tip = new T.Mesh(new T.ConeGeometry(1.75, 5, 4), W.mat(0xdfe4ec, 0.35, 0.6));
      shaft.rotation.z = tip.rotation.z = -Math.PI / 2;
      tip.position.x = 11.5;
      ag.add(shaft, tip);
      for (let i = 0; i < 3; i++) {
        const v = new T.Mesh(new T.BoxGeometry(5.4, 2.5, 0.3), W.mat(i ? 0xfff6e8 : 0xe8402e, 0.9, 0, 0.15)),
          h = new T.Group();
        v.position.set(-7.4, 1.8, 0);
        h.rotation.x = i * 2.094;
        h.add(v);
        ag.add(h);
      }
      arrows = dynamic(new T.InstancedMesh(W.merge(ag), W.mergedMat({ snow: 0 }), 150));
      for (let i = 0; i < 150; i++) arrows.setColorAt(i, tmpC.set(0xffffff));
      arrows.instanceColor.setUsage(T.DynamicDrawUsage);
      // What the last towers of some paths send off instead of an arrow or a ball. All point along +x, about 1 unit thick.
      const missile = (fill) => {
        const g = new T.Group(),
          add = (geo, m, x, y = 0, z = 0, rz = 0, rx = 0, sc = null) => {
            const o = new T.Mesh(geo, m);
            o.position.set(x, y, z);
            o.rotation.set(rx, 0, rz, 'XYZ');
            if (sc) o.scale.set(...sc);
            g.add(o);
          };
        fill(add);
        const q = dynamic(new T.InstancedMesh(W.merge(g), arrows.material, 24));
        for (let i = 0; i < 24; i++) q.setColorAt(i, tmpC.set(0xffffff));
        return q;
      };
      const R90 = -Math.PI / 2,
        red = W.mat(0xd8322c, 0.5),
        cream = W.mat(0xfff0d0, 0.6),
        gold = W.mat(0xffb932, 0.3, 0.6),
        plank = W.mat(0xa8683a, 0.75),
        hoop = W.mat(0x3a3f4a, 0.4, 0.7);
      rockets = missile((add) => {
        add(new T.CylinderGeometry(1, 1, 4.4, 10), red, 0, 0, 0, R90);
        add(new T.CylinderGeometry(1.08, 1.08, 0.7, 10), cream, 1, 0, 0, R90);
        add(new T.ConeGeometry(1.25, 2.4, 10), cream, 3.3, 0, 0, R90);
        add(new T.CylinderGeometry(0.75, 1.05, 0.8, 10), gold, -2.5, 0, 0, R90);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + 0.4;
          add(new T.BoxGeometry(1.9, 1.7, 0.22), gold, -1.9, Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0, a);
        }
      });
      kegs = missile((add) => {
        add(new T.CylinderGeometry(1, 0.8, 1.5, 12), plank, 0.75, 0, 0, R90);
        add(new T.CylinderGeometry(0.8, 1, 1.5, 12), plank, -0.75, 0, 0, R90);
        for (const x of [-1.15, 0, 1.15])
          add(new T.CylinderGeometry(x ? 0.95 : 1.06, x ? 0.95 : 1.06, 0.26, 12), x ? hoop : red, x, 0, 0, R90);
        add(new T.CylinderGeometry(0.1, 0.1, 0.9, 5), cream, 1.8, 0, 0, R90);
      });
      falcons = missile((add) => {
        const body = W.mat(0xf0a828, 0.5, 0.3, 0.25),
          dark = W.mat(0x9a5a1c, 0.7),
          ball = new T.IcosahedronGeometry(1, 1);
        add(ball, body, 0, 0, 0, 0, 0, [3.4, 1.1, 1.1]);
        add(ball, cream, 2.7, 0.3, 0, 0, 0, [1.1, 0.85, 0.85]);
        add(new T.ConeGeometry(0.4, 1.3, 5), gold, 4.2, 0.1, 0, R90);
        add(new T.BoxGeometry(2.6, 0.25, 1.6), dark, -3.9, 0, 0);
        for (const e of [-1, 1])
          for (let i = 0; i < 4; i++)
            add(
              new T.BoxGeometry(4.6 - i * 0.5, 0.24, 1),
              i % 2 ? dark : body,
              -0.9 - i * 1.15,
              0.5,
              e * (1.4 + i * 1.05),
              0,
              e * 0.22,
            );
      });
      balls = dynamic(
        new T.InstancedMesh(
          new T.IcosahedronGeometry(1, 3),
          W.patch(new T.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.42, metalness: 0.7 }), {
            key: 'fxball',
            emissive:
              'totalEmissiveRadiance += vec3(.9, .16, .02) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.) * .8;',
          }),
          40,
        ),
      );
      flyers = [balls, bergs, arrows, rockets, kegs, falcons];
    }
    function onAbility(ev) {
      if (ev.phase === 'cast' && ev.kind === 'meteor') {
        const p = proj(ev.x, ev.y),
          R = (ev.radius || 1.6) * W.U;
        Object.assign(meteor, {
          on: true,
          sx: p.sx,
          sy: p.sy,
          r: ev.radius || 1.6,
          t0: now,
          ms: ev.fallMs || 550,
          k: 0,
          hit: false,
        });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          comet(
            (u, o) => {
              const r = R * (1.35 - 1.15 * u * u),
                q = a + u * 1.9;
              o.x = p.sx + Math.cos(q) * r;
              o.y = p.sy + Math.sin(q) * r * 0.5;
              o.z = 2 + u * u * 16;
            },
            meteor.ms * 0.95,
            0.4,
            1.7,
            0xff7a24,
            1.9,
            (i % 3) * 30,
            { pts: 12 },
          );
        }
        return;
      }
      if (ev.phase !== 'impact' || !isFinite(ev.x)) return;
      const p = proj(ev.x, ev.y);
      if (ev.kind === 'meteor') {
        meteor.hit = true;
        meteor.t1 = now;
        meteorHit(p.sx, p.sy, (ev.radius || 1.6) * W.U);
      } else if (ev.kind === 'nova') novaHit(ev, p.sx, p.sy, (ev.radius || 2.2) * W.U);
    }
    const fallE = (k) => k * k * 0.45 + k * 0.55;
    function stepMeteor() {
      const m = meteor;
      rock.visible = m.on && !m.hit;
      if (!m.on) return;
      const t = now - m.t0,
        k = m.hit ? 1 : Math.min(1, t / m.ms),
        e = fallE(k),
        y = m.sy,
        px = (q) => m.sx - (1 - q) * 230,
        pz = (q) => (1 - q) * 450 + 8,
        cool = m.hit ? (now - m.t1) / 1500 : 0;
      if (cool >= 1 || t > m.ms + 3000) {
        m.on = false;
        rock.visible = false;
        return;
      }
      // the trail: a rope of smoke that hangs in the air, and running fire inside it while it falls
      for (let j = 0, n = 26; j <= n; j++) {
        const q = (e * j) / n,
          old = clamp01((t - m.ms * q) / 2100);
        rp(
          px(q) + Math.sin(q * 11) * 3 * old + old * 12,
          y - pz(q) - old * 16,
          9 + 19 * Math.sqrt(old),
          NONE,
          Math.min(1, j / 3),
          old * 0.8 + cool * 0.7,
        );
      }
      rend(SMOKE, 0.37, 0x8a7c78, 0.8, 0, clamp01(1.4 - cool * 1.5));
      if (!m.hit) {
        const x = px(e),
          h = pz(e),
          g = unproj(x, y),
          R = m.r * W.U;
        rock.position.set(g.x * W.U, h / 0.866, g.y * W.U);
        rock.scale.setScalar(19);
        rock.rotation.set(k * 5, k * 3.4, k * 2);
        for (let pass = 0; pass < 2; pass++) {
          for (let j = 0; j <= 18; j++) {
            const q = j / 18,
              d = (1 - q) * (pass ? 150 : 215),
              L = 505;
            rp(
              x - (230 / L) * d + Math.sin(j * 1.7 + now * 0.03) * 3 * (1 - q),
              y - h - (450 / L) * d,
              (pass ? 13 : 24) * Math.pow(q, 0.6) + 2,
              NONE,
              Math.min(1, q * 2.2),
              pass ? 1.15 : 0.8,
            );
          }
          rend(STREAM, 0.2 + pass * 0.4, 0xffffff, 1.15, 0.35, 1);
        }
        put(air, GLOW, x, y - h, 92, 92, 0, 0, 0, 0xff6a20, 1.1, 0.6, 1);
        put(air, GLOW, x + 6, y - h + 8, 34, 34, 0, 0, 0, 0xffa040, 1.8, 0.8, 1);
        put(ground, GLOW, m.sx, m.sy, R * 1.2, R * 1.2, 0, 0, 0, 0x1a0806, 1, 0.5 * k, 0); // its shadow, then its light, closes in
        put(ground, RETICLE, m.sx, m.sy, R, R, 0, 0, 4, 0xff4a1c, 1.9, 0.45 + 0.5 * k, 1);
        put(
          ground,
          GLOW,
          m.sx,
          m.sy,
          R * (0.5 + 1.1 * k),
          R * (0.5 + 1.1 * k),
          0,
          0,
          0,
          0xff6a20,
          1.2,
          k * k * 0.95,
          1,
        );
        if (k > 0.45) light(m.sx - 40 * (1 - k), m.sy, 60, 0xff6a20, 1.1 * k * k, 160);
        for (let d = m.k; d < k; d += 0.02) {
          const q = fallE(d),
            f = spawn(STREAK, px(q), y, pz(q), 0xff8a2c, rnd(360, 900));
          f.vx = rnd(-90, 20);
          f.vz = rnd(10, 150);
          f.g = 200;
          f.size = 1.7;
          f.gain = 2.8;
          f.dep = NONE;
        }
      }
      m.k = k;
    }
    function meteorHit(x, y, R) {
      const dome = spawn(DOME, x, y, 0, 0xffffff, 460);
      dome.size = R * 0.4;
      dome.end = R * 1.18;
      dome.rot = 0;
      dome.add = 0.35;
      dome.alpha = 0.95;
      dome.dep = -14;
      glow(x, y, 12, R * 2.3, 0xff5a18, 1.8, 460);
      glow(x, y, 14, R * 1.3, 0xff9a38, 1.9, 170, FLARE);
      rays(x, y, 10, R * 2.6, 0xff8a30, 2.6, 460);
      heat(x, y, 0, R * 1.7, 900, 2.4);
      after(500, () => heat(x, y, 0, R * 1.1, 4600, 1.6));
      ring(x, y, R * 1.9, 0xffc070, 2.1, 560, 0.5);
      ring(x, y, R * 1.35, 0xff7a30, 2, 760, 0.9, 70);
      decal(CRATER, x, y, R * 1.18, 24000);
      // earth thrown up in plumes that arc over and fall
      for (let i = 0; i < 17; i++) {
        const a = ((i + rnd(-0.3, 0.3)) / 17) * TAU,
          d = R * rnd(0.7, 1.45),
          h = rnd(46, 118);
        comet(
          (u, o) => {
            o.x = x + Math.cos(a) * d * u;
            o.y = y + Math.sin(a) * d * u * 0.5;
            o.z = 4 * h * u * (1 - u) + 2;
          },
          rnd(620, 900),
          0.7,
          rnd(5, 8.5),
          i % 3 ? (W.season === 0 ? 0xb8b4b8 : 0x6e5440) : 0x4a3830,
          0.95,
          rnd(50),
          { look: SMOKE, head: false, pts: 14 },
        );
      }
      for (let i = 0; i < 14; i++) {
        const a = rnd(TAU),
          d = R * rnd(0.9, 2.1),
          h = rnd(50, 150);
        comet(
          (u, o) => {
            o.x = x + Math.cos(a) * d * u;
            o.y = y + Math.sin(a) * d * u * 0.5;
            o.z = 4 * h * u * (1 - u) + 2;
          },
          rnd(700, 1050),
          0.4,
          2.4,
          0xff7a20,
          2.2,
          0,
          {
            pts: 14,
            onEnd: () => {
              const ex = x + Math.cos(a) * d,
                ey = y + Math.sin(a) * d * 0.5;
              sparks(ex, ey, 2, 4, 70, 0xff8a30, 2);
              flames(ex, ey, 4, 1, 1800, 6);
              decal(SCORCH, ex, ey, 7, 5000);
            },
          },
        );
      }
      fireball(x, y, 6, 40, R * 0.92, 0x4a403e, 1200);
      for (let i = 0; i < 34; i++) {
        // the column that keeps rising
        const p = spawn(PUFF, x + rnd(-14, 14), y + rnd(-6, 6), rnd(4, 20), 0x463c3c, rnd(1200, 2500));
        p.vz = rnd(46, 124);
        p.vx = rnd(-14, 22);
        p.drag = 0.9;
        p.size = 7;
        p.end = rnd(15, 28);
        p.heat = rnd(0.8, 1.2);
        p.alpha = 0.6;
        p.spin = rnd(-0.8, 0.8);
        p.wait = i * 26;
        p.dep = -16;
      }
      shatter(x, y, 8, 60, 250, 4.2, 0x3a2e2a, 1, 2600);
      shatter(x, y, 6, 46, 170, 3.2, EARTH(), 0, 2000, 1.3);
      for (let i = 0; i < 15; i++) {
        const a = ((i + rnd(0.7)) / 15) * TAU,
          d = R * rnd(0.6, 0.78);
        after(rnd(60), () =>
          Object.assign(addDebris(), {
            x: x + Math.cos(a) * d,
            y: y + Math.sin(a) * d * 0.5,
            z: 1.5,
            vx: 0,
            vy: 0,
            vz: 0,
            rx: rnd(TAU),
            ry: rnd(TAU),
            sx: 0,
            sy: 0,
            size: rnd(2.6, 5.6),
            hex: 0x3a2e2a,
            hot: 1,
            life: rnd(12000, 21000),
            max: 20000,
            rest: true,
          }),
        );
      }
      dustRing(x, y, R * 1.6, 44, W.season === 0 ? 0xe4eaf4 : 0xb59a7c, 0.45);
      sparks(x, y, 8, 110, 330, 0xff8a2c, 2.8);
      after(180, () => flames(x, y, R * 0.55, 14, 5200, 12));
      after(300, () => flames(x, y, R * 1.05, 14, 3000, 8));
      emit(7000, 210, (u) => {
        const p = spawn(PUFF, x + rnd(-9, 9), y + rnd(-5, 5), 4, 0x6a6060, rnd(1300, 2100));
        p.vz = rnd(24, 44);
        p.vx = rnd(4, 14);
        p.size = 4;
        p.end = rnd(12, 20) * (1.2 - u * 0.5);
        p.alpha = 0.42 * (1 - u);
        p.heat = u < 0.4 ? 0.6 : 0;
        p.dep = -8;
      });
      for (let i = 0; i < 80; i++) {
        const p = spawn(GLOW, x + rnd(-R, R) * 0.7, y + rnd(-R, R) * 0.35, rnd(4), 0xff7a24, rnd(900, 2400));
        p.vz = rnd(14, 46);
        p.size = rnd(1.6, 2.8);
        p.end = 1;
        p.gain = 3.4;
        p.add = 1;
        p.sway = 6;
        p.wait = rnd(2600);
      }
      light(x, y, 46, 0xff8a3a, 2.4, 700, true);
      after(260, () => light(x, y, 30, 0xff6a20, 1.1, 1500, true));
      after(1400, () => light(x, y, 20, 0xff5a18, 0.5, 2600, true));
      W.pulse(0.09);
    }
    // The nova: a crystal bursts at the centre, cold runs outwards, ice stands up behind the front, holds, then breaks in the same order.
    function novaHit(ev, x, y, R) {
      const tiles = R / W.U,
        WAVE = 340;
      const dome = spawn(DOME, x, y, 0, 0x4aa8ff, 480);
      dome.size = R * 0.25;
      dome.end = R * 1.02;
      dome.rot = 0;
      dome.add = 0.45;
      dome.heat = 1;
      dome.gain = 0.9;
      dome.alpha = 0.3;
      dome.dep = -14;
      glow(x, y, 14, R * 0.8, 0x2f84ff, 0.9, 360);
      glow(x, y, 16, 40, 0x6cc4ff, 1.6, 220, FLARE);
      rays(x, y, 12, R * 1.25, 0x5fc0ff, 2, 520);
      const big = spawn(FLAKE, x, y, 18, 0x58b4ff, 620);
      big.size = 14;
      big.end = R * 0.8;
      big.rot = 0.3;
      big.spin = 0.7;
      big.gain = 1.4;
      big.add = 0.3;
      big.alpha = 0.75;
      big.dep = -14;
      ring(x, y, R * 1.06, 0x9fe0ff, 1.8, WAVE + 180, 0.9);
      ring(x, y, R * 0.84, 0x7cc8ff, 1.2, WAVE + 60, 0.4, 90);
      decal(FROST, x, y, R * 1.1, 11000, WAVE + 160);
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * TAU + rnd(-0.2, 0.2),
          d = i === 6 ? 0 : rnd(0.16, 0.26);
        spike(
          ev.x + Math.cos(a) * d,
          ev.y + Math.sin(a) * d,
          a,
          i === 6 ? 40 : rnd(20, 30),
          i === 6 ? 14 : rnd(8, 11),
          i === 6 ? 0.02 : rnd(0.35, 0.6),
          0,
          1250,
        );
      }
      for (let q = 0; q < 4; q++) {
        const n = [9, 15, 24, 38][q],
          d0 = tiles * [0.32, 0.55, 0.78, 0.97][q];
        for (let i = 0; i < n; i++) {
          const a = ((i + rnd(-0.4, 0.4)) / n) * TAU,
            d = d0 * rnd(0.93, 1.05),
            h = q === 3 ? rnd(14, 32) : rnd(6, 13);
          spike(
            ev.x + Math.cos(a) * d,
            ev.y + Math.sin(a) * d,
            a,
            h,
            h * rnd(0.36, 0.55),
            rnd(0.2, 0.55),
            (d / tiles) * WAVE + rnd(40),
            1150 + (d / tiles) * 260,
          );
        }
      }
      emit(WAVE, 30, (u) => {
        const r = R * (0.15 + 0.85 * u);
        for (let i = 0; i < 6; i++) {
          const a = rnd(TAU),
            px = x + Math.cos(a) * r,
            py = y + Math.sin(a) * r * 0.5,
            p = spawn(PUFF, px, py, 2, 0xb4d8ff, rnd(600, 1200));
          p.vx = Math.cos(a) * 60;
          p.vy = Math.sin(a) * 30;
          p.drag = 2.6;
          p.size = 5;
          p.end = rnd(13, 22);
          p.asp = 0.6;
          p.rot = 0;
          p.alpha = 0.3;
          p.dep = -6;
        }
        shatter(x + rnd(-r, r) * 0.7, y + rnd(-r, r) * 0.35, 3, 3, 120, 2.2, 0x8fd0ff, -0.35, 1100);
      });
      flakes(x, y, R * 1.1, 62, 54, 3000, 3.4);
      twinkles(x, y, R, 60, 60, 0x8fdcff, 2100, 1.9);
      for (let i = 0; i < 34; i++) {
        const a = rnd(TAU),
          d = R * Math.sqrt(rnd()),
          q = spawn(PUFF, x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5, 2, 0xd4ebff, rnd(1800, 3600));
        q.size = 9;
        q.end = rnd(20, 34);
        q.asp = 0.5;
        q.rot = 0;
        q.alpha = 0.17;
        q.vx = rnd(-10, 10);
        q.vz = 2;
        q.wait = (WAVE * d) / R + rnd(300);
        q.dep = -6;
      }
      after(1700, () => {
        ring(x, y, R * 1.02, 0xbfeaff, 1.1, 520, 0.4);
        flakes(x, y, R * 0.9, 40, 40, 2600, 2.8);
      });
      light(x, y, 40, 0x5fb0ff, 0.8, 600, true);
      after(500, () => light(x, y, 30, 0x5fb0ff, 0.5, 1300, true));
      W.pulse(0.04);
    }
    // How wide an ability is, in tiles: from the rules, or the size it always had.
    const AIMS = [null, ['meteor', 1.6], ['nova', 2.2], ['bloom', 2]];
    function aimRadius(game, kind) {
      const a = AIMS[kind] || AIMS[1];
      if (aim.at === kind) return aim.R;
      aim.at = kind;
      const s = game.abilitySpec ? game.abilitySpec(a[0]) : null;
      return (aim.R = (s && s.radius) || a[1]);
    }
    function drawReticle(game, dt) {
      const kind = game.meteorArmed ? 1 : game.novaArmed ? 2 : game.bloomArmed || game.armed === 'bloom' ? 3 : 0,
        h = game.hover,
        on = kind && h && !game.over;
      if (on) {
        const p = proj(h.c + 0.5, h.r + 0.5),
          k = aim.a < 0.02 ? 1 : 1 - Math.exp(-dt * 24);
        aim.x += (p.sx - aim.x) * k;
        aim.y += (p.sy - aim.y) * k;
        aim.kind = kind;
      }
      aim.a += ((on ? 1 : 0) - aim.a) * (1 - Math.exp(-dt * 13));
      if (aim.a < 0.01) return;
      const hot = aim.kind === 1,
        wild = aim.kind === 3,
        R0 = aimRadius(game, aim.kind) * W.U,
        R = R0 * (1.25 - 0.25 * aim.a),
        hex = hot ? 0xff5418 : wild ? 0x8ee03c : 0x58b8ff;
      put(
        ground,
        GLOW,
        aim.x,
        aim.y,
        R * 1.25,
        R * 1.25,
        0,
        0,
        0,
        hot ? 0x30100a : wild ? 0x10200a : 0x0a1a38,
        1,
        aim.a * 0.6,
        0,
      );
      put(
        ground,
        RETICLE,
        aim.x,
        aim.y,
        R,
        R,
        0,
        0.3,
        hot ? 4 : wild ? 8 : 6,
        hex,
        hot ? 2.6 : wild ? 2.1 : 1.9,
        aim.a,
        0.7,
      );
      for (const e of game.enemies || NO_LIST) {
        // whoever it would hit wears a small ring
        if (e.hp <= 0) continue;
        const p = foeAt(e, F1),
          d = Math.hypot(p.x - aim.x, (p.y - aim.y) * 2);
        if (d > R0) continue;
        const r = (e.def.r + 7) * (1 + 0.07 * Math.sin(W.uniforms.uTime.value * 7));
        put(ground, RING, p.x, p.y, r, r, 0, 0.2, 0.25, hot ? 0xff7a3c : wild ? 0xb8f070 : 0x9fe0ff, 2, aim.a, 1);
      }
      if (Math.random() < dt * 26) {
        const a = rnd(TAU),
          r = R * Math.sqrt(rnd(0.1, 0.9)),
          p = spawn(
            hot ? GLOW : wild ? LEAFLET : FLAKE,
            aim.x + Math.cos(a) * r,
            aim.y + Math.sin(a) * r * 0.5,
            1,
            hot ? 0xff7a24 : wild ? 0x9ade50 : 0x9cdcff,
            rnd(500, 1000),
          );
        p.vz = hot ? rnd(24, 60) : rnd(6, 20);
        p.size = p.end = hot ? 1.8 : 2.8;
        p.gain = hot ? 3 : 1.4;
        p.add = hot ? 1 : 0.4;
        p.sway = 3;
        p.spin = 1.5;
      }
    }

    // What clings to the living: fire licks up behind a burning enemy, cold falls off a slowed one.
    function drawAuras(game, dt) {
      const g = game.gameTime || 0;
      for (const e of game.enemies || NO_LIST) {
        if (e.hp <= 0) continue;
        const burn = e.burn && g < e.burn.until,
          cold = e.slowUntil > g;
        if (!burn && !cold) continue;
        foeAt(e, F1);
        const px = F1.x,
          py = F1.y,
          r = e.def.r,
          sd = (e.phase || 1) * 0.13,
          low = e.boss ? 0.45 : 1 - 0.45 * (e.w3crowd || 0); // foes in a pack share one blaze: each has lower flames and less glow
        if (burn) {
          D = py - 9;
          for (let i = 0; i < 3; i++) {
            const s = r * (1.5 + 0.25 * i) * low;
            put(
              air,
              FLAME,
              px + (i - 1) * r * 0.75,
              py - r * 0.5 - s,
              s * 0.6,
              s,
              0,
              (sd + i * 0.31) % 1,
              1,
              0xffffff,
              1,
              0.9,
              0.4,
            );
          }
          D = NONE;
          put(ground, GLOW, px, py, r * 3, r * 3, 0, 0, 0, 0xff6a1c, 1, 0.35 * low * low, 0.9);
          if (Math.random() < dt * 9 * low) {
            const q = spawn(GLOW, px + rnd(-r, r), py, rnd(r, r * 2.4), 0xff8a30, rnd(400, 900));
            q.vz = rnd(22, 56);
            q.size = rnd(1.1, 1.9);
            q.end = 0.6;
            q.gain = 3;
            q.add = 1;
            q.sway = 4;
          }
        }
        if (cold && Math.random() < dt * 5 * low) flakes(px, py, r, r * 2, 1, 800, 2.6);
      }
    }

    // The old full-screen flash as a faint tint at the edges, never above 0.08.
    function drawFlash(game) {
      const g = game.flashGfx,
        c = g && g.commandBuffer;
      if (!c || c.length < 2 || !(g.alpha > 0.01) || typeof c[1] !== 'number') return;
      put(
        air,
        VIGNETTE,
        view.value.x,
        view.value.y,
        view.value.z / 2,
        view.value.w / 2,
        0,
        0,
        0,
        c[1],
        1,
        Math.min(0.08, g.alpha * 0.36),
        0,
      );
    }

    // ---------- weather: instanced quads moved by the GPU, wrapped round the view but anchored to the world ----------
    const layers = [],
      wx = {};
    function layer(name, count, order, motion, frag, onGround) {
      const geo = new T.InstancedBufferGeometry(),
        s = new Float32Array(count * 4);
      for (let i = 0; i < s.length; i++) s[i] = W.hash2(i * 1.37 + 3, order + (i % 4) * 7.1);
      geo.index = plane.index;
      geo.setAttribute('position', plane.attributes.position);
      geo.setAttribute('aS', new T.InstancedBufferAttribute(s, 4));
      geo.instanceCount = count;
      const u = shared({
        uMask: W.uniforms.uMask,
        uAmt: { value: 0 },
        uOff: { value: new T.Vector2() },
        uBox: { value: new T.Vector2(1500, 1000) },
        uMode: { value: 0 },
        uA: { value: new T.Color() },
        uB: { value: new T.Color() },
      });
      const mid = proj(W.COLS / 2, W.ROWS / 2);
      const mesh = new T.Mesh(
        geo,
        blend(
          new T.ShaderMaterial({
            depthTest: !!onGround,
            uniforms: u,
            vertexShader: `${W.GLSL}
      attribute vec4 aS; uniform vec4 uView; uniform vec2 uOff, uBox; uniform float uAmt, uMode; uniform vec3 uB; uniform sampler2D uMask; varying vec2 vP; varying vec4 vS; varying float vA;
      ${place(DEPTH)}
      vec2 wrap(vec2 p) { vec2 o = uView.xy - uBox * .5; return o + mod(p - o, uBox); }
      vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
      vec2 tile(vec2 w) { float a = (w.x - ${OX.toFixed(3)}) / 24., b = (w.y - ${OY.toFixed(3)}) / 12.; return vec2(a + b, b - a) * .5; }
      float board(vec2 w) { return smoothstep(.55, 1.25, length((w - vec2(${mid.sx.toFixed(1)}, ${mid.sy.toFixed(1)})) / vec2(440., 225.))); }
      void main() { vP = position.xy * 2.; vS = aS; vA = 1.; vec2 c, o; ${motion}
        gl_Position = vec4((c + o - uView.xy) / (uView.zw * .5) * vec2(1., -1.), ${onGround ? 'gz(c + o) - .008' : '0.'}, 1.); }`,
            fragmentShader: `${W.GLSL} uniform vec3 uA, uB; uniform float uAmt, uMode, uFigOn; uniform sampler2D uFig, uMask; float mask(vec2 t) { return texture2D(uMask, (t + ${W.M}.) / vec2(${W.COLS + 2 * W.M}., ${W.ROWS + 2 * W.M}.)).r; } varying vec2 vP; varying vec4 vS; varying float vA;
      void main() { float r = length(vP), a = 0., add = 0.; vec3 c = uA; ${frag} a *= vA; if (a < .003) discard; gl_FragColor = vec4(c * a, a * (1. - add)); }`,
          }),
        ),
      );
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = order;
      W.scene.add(mesh);
      const l = { name, mesh, u, count, amt: 0, to: 0, vx: 0, vy: 0 };
      layers.push(l);
      wx[name] = l;
    }
    function buildWeather() {
      // Low fog banks: they lie over the land in soft layers and never cover an enemy completely.
      layer(
        'fog',
        34,
        58,
        'c = wrap(aS.xy * uBox + uOff * (.5 + aS.z)); o = vP * mix(vec2(210., 62.), vec2(380., 120.), aS.w); vA = uAmt; vS.zw = tile(c + o);',
        // Banks with clear air between them. They part over the road, and the side that faces the sun is warm.
        'float n = w3fbm(vP * vec2(2.2, 1.1) + vS.xy * 40. + uTime * vec2(.05, .02)); a = smoothstep(1., .15, r) * smoothstep(.40, .70, n) * .34; float road = max(mask(vS.zw), .9 * max(max(mask(vS.zw + vec2(.9, 0.)), mask(vS.zw - vec2(.9, 0.))), max(mask(vS.zw + vec2(0., .9)), mask(vS.zw - vec2(0., .9))))); a *= 1. - .72 * road; c = mix(uA, uB, clamp(.5 - vP.x * .35 + vP.y * .3 + (n - .5) * .8, 0., 1.)); if (uFigOn > .5 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > 0.) a *= .4;',
        true,
      );
      // Heat shimmer: wavering bright threads that rise off the land.
      layer(
        'shim',
        60,
        58,
        'c = wrap(aS.xy * uBox + uOff * aS.z); o = vP * vec2(46. + 50. * aS.z, 24. + 16. * aS.w); vA = uAmt * (.5 + .5 * sin(uTime * (.4 + aS.w) + aS.x * 60.));',
        'float y = vP.y * 4. + uTime * (1.2 + vS.z), l = sin(vP.x * 9. + y * 1.4 + w3noise(vec2(vP.x * 3. + vS.x * 90., y)) * 7.); a = smoothstep(.6, 1., l) * smoothstep(1., .1, r) * .24; add = .8;',
        true,
      );
      // Rings where drops land: small and quick on the ground, wide double rings on ponds and the sea, hidden behind what stands in front.
      layer(
        'ripple',
        900,
        49,
        `float t = uTime * (.9 + .5 * aS.z) + aS.w * 9., id = floor(t); t = fract(t); c = wrap(vec2(w3hash(vec2(id, aS.x * 99.)), w3hash(vec2(aS.y * 99., id))) * uBox);
      vec2 q = tile(c); float pond = texture2D(uMask, (q + ${W.M}.) / vec2(${W.COLS + 2 * W.M}., ${W.ROWS + 2 * W.M}.)).g, wet = max(smoothstep(.3, .7, pond), smoothstep(.2, .6, w3island(q))); float s = mix(3.4, 9.5, wet) * (.75 + .5 * aS.z); o = vP * vec2(s, s * .5); vS.w = t; vS.x = wet; vA = step(aS.x, uAmt);`,
        'float t = vS.w, R = sqrt(t) * .9, w = mix(.16, .07, vS.x); a = (1. - smoothstep(w * .4, w, abs(r - R))) * (1. - t) * mix(.34, .5, vS.x); a += vS.x * (1. - smoothstep(w * .3, w * .8, abs(r - R * .55))) * (1. - t) * (1. - t) * .4; add = .45;',
        true,
      );
      // The crown of a drop: a few beads that jump for a moment.
      layer(
        'splash',
        420,
        57,
        'float t = uTime * (2.1 + aS.z) + aS.w * 9.; float id = floor(t); t = fract(t); c = wrap(vec2(w3hash(vec2(id, aS.x * 99.)), w3hash(vec2(aS.y * 99., id))) * uBox); o = vP * vec2(3.6, 3.6) - vec2(0., 2.6); vS.w = t; vA = step(aS.x, uAmt) * mix(.55, .9, board(c));',
        'float t = vS.w; for (int i = 0; i < 3; i++) { float f = float(i) - 1.; vec2 j = vP - vec2(f * (.15 + t * .75), .8 - sin(t * 3.14) * (1.1 - abs(f) * .35)); a = max(a, 1. - smoothstep(.05, .19, length(j))); } a *= (1. - t) * .7; add = .5;',
        true,
      );
      // Rain in depth: a fine far veil, some nearer streaks, very few close ones and none of those over the board. uB = (slant, lightning).
      layer(
        'rain',
        2600,
        66,
        `float q = smoothstep(.93, 1., aS.z), z = .5 + aS.z * .45 + q * .5; vec2 d = normalize(vec2(uB.x + (aS.w - .5) * .035, 1.)); c = wrap(aS.xy * uBox + uOff * z); float bd = board(c);
      o = turn(vec2(vP.x * (.30 + .22 * aS.z + .4 * q), vP.y * (6. + 11. * aS.z * aS.z + 22. * q)), -atan(d.x, d.y)); vA = smoothstep(0., .08, uAmt - aS.w) * mix(.16, .5, aS.z * aS.z) * mix(mix(.6, 1., bd), bd * .7, q) * (1. + uB.y * 2.2); vS.y = q;`,
        'a = (1. - vP.x * vP.x) * smoothstep(-1., .7, vP.y) * smoothstep(1., .85, vP.y); add = .35;',
      );
      layer(
        'snow',
        1500,
        64,
        'float z = pow(aS.z, 7.); c = wrap(aS.xy * uBox + uOff * (.5 + aS.z * .5 + z * .7)) + vec2(sin(uTime * (.6 + aS.w) + aS.x * 40.) * (6. + 9. * aS.z), 0.); o = vP * (.9 + 1.1 * aS.z + 5.5 * z); vA = smoothstep(0., .06, uAmt - aS.w) * (.92 - .6 * z); vS.z = z;',
        'a = 1. - smoothstep(mix(.45, .1, vS.z), 1., r);',
      );
      layer(
        'leaf',
        170,
        65,
        'c = wrap(aS.xy * uBox + uOff * (.6 + aS.z * .7)) + vec2(sin(uTime * (.8 + aS.w) + aS.y * 30.) * 16., cos(uTime * 1.6 * (.7 + aS.w) + aS.y * 30.) * 5.); float f = uTime * (1.4 + aS.w * 1.8) + aS.x * 50.; vS.x = cos(f); o = turn(vP * vec2(1., .55 * (.25 + .75 * abs(cos(f)))) * mix(vec2(3.2), vec2(5.6), aS.z) * mix(.8, 1., uMode), aS.x * 6.28 + sin(f * .5) * .9); vA = smoothstep(0., .05, uAmt - aS.w);',
        'float w = (1. - vP.x * vP.x) * (uMode > .5 ? .95 : 1.); if (uMode < .5) w = sqrt(max(0., 1. - vP.x * vP.x)) * (.55 + .45 * vP.x) * 1.1; float y = abs(vP.y); a = 1. - smoothstep(w - .18, w, y); c = mix(uA, uB, vS.y) * (.72 + .45 * step(0., vS.x)); if (uMode > .5) c *= 1. - .35 * (1. - smoothstep(.04, .14, y)); a *= .95;',
      );
      // Pollen, fireflies (mode 1) and the embers of a heatwave (mode 2).
      layer(
        'mote',
        190,
        63,
        'c = wrap(aS.xy * uBox + uOff * (.4 + aS.z)) + vec2(sin(uTime * .7 * (.5 + aS.z) + aS.x * 50.), cos(uTime * .9 * (.5 + aS.w) + aS.y * 50.)) * 16.; float b = pow(.5 + .5 * sin(uTime * (1. + aS.z * 1.6) + aS.x * 90.), uMode > .5 && uMode < 1.5 ? 3. : 1.); o = vP * (uMode > .5 && uMode < 1.5 ? 7. : 3.4) * (.6 + .7 * aS.z); vA = smoothstep(0., .05, uAmt - aS.w) * (.15 + .85 * b);',
        'float g = max(0., 1. - r); a = g * g * .55 + smoothstep(.72, .92, g) * .9; c = mix(uA, uB, smoothstep(.6, .95, g)); add = 1.;',
      );
      // Weather that belongs to an island. Ash: grey flakes that tumble down on a slant. Drift: pollen of the deep forest, or the
      // slow violet motes round the throne (mode 1), near ones large and soft. Spray: sheets of salt mist and flung drops along
      // the shore. Vapour: low violet mist in the hollows.
      layer(
        'ash',
        420,
        64,
        'float z = pow(aS.z, 6.); c = wrap(aS.xy * uBox + uOff * (.5 + aS.z * .7)) + vec2(sin(uTime * (.5 + aS.w) + aS.x * 40.) * 12., 0.); float f = uTime * (.9 + aS.w * 1.6) + aS.x * 50.; vS.x = cos(f); o = turn(vP * vec2(1., .35 + .65 * abs(vS.x)) * (2.7 + 2.6 * aS.z + 5. * z), aS.x * 6.28 + f * .3); vA = smoothstep(0., .06, uAmt - aS.w) * mix(.85, .4, z) * mix(.6, 1., board(c)); vS.z = z;',
        'float e = .72 + .25 * sin(atan(vP.y, vP.x) * 3. + vS.y * 40.); a = 1. - smoothstep(mix(e - .22, .1, vS.z), e, r); c = mix(uA, uB, vS.y * vS.y) * (.75 + .4 * step(0., vS.x)); if (fract(vS.y * 37.) > .74) { float h = .65 + .35 * sin(uTime * 3. + vS.y * 90.); a = pow(max(0., 1. - r), 1.4) * h * mix(1., .55, vS.z); c = vec3(2.6, .85, .2) * h; add = .8; } /* one in four still glows */',
      );
      layer(
        'drift',
        150,
        63,
        'float z = pow(aS.z, 4.); c = wrap(aS.xy * uBox + uOff * (.4 + aS.z)) + vec2(sin(uTime * .5 * (.4 + aS.z) + aS.x * 50.) * 22., cos(uTime * .42 * (.5 + aS.w) + aS.y * 50.) * 16.); o = vP * (3.2 + 3.2 * aS.y + 15. * z) * mix(1., 1.35, uMode); vA = smoothstep(0., .06, uAmt - aS.w) * mix(1., .34, z) * (.6 + .45 * sin(uTime * (.5 + aS.z) + aS.x * 70.)); vS.z = z;',
        'float g = max(0., 1. - r); a = mix(g * g * .7 + smoothstep(.62, .85, g), smoothstep(1., .55, r) * .8, vS.z); c = mix(uA, uB, smoothstep(.5, .9, g)); add = mix(.75, 1., uMode);',
      );
      layer(
        'spray',
        40,
        58,
        'c = wrap(aS.xy * uBox + uOff * (.5 + aS.z)); float sh = w3island(tile(c)); o = vP * mix(vec2(120., 30.), vec2(230., 58.), aS.w); vS.w = fract(uTime * (.05 + .05 * aS.z) + aS.x * 9.); vA = uAmt * smoothstep(-2.6, -.6, sh) * smoothstep(5., 1.5, sh) * sin(vS.w * 3.14);',
        'float n = w3fbm(vP * vec2(2.6, 1.2) + vS.xy * 40. + vec2(-uTime * .22, 0.)); a = smoothstep(1., .1, r) * smoothstep(.22, .6, n) * .85; c = mix(uA, uB, n); if (uFigOn > .5 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > 0.) a *= .4;',
        true,
      );
      layer(
        'drops',
        300,
        64,
        'float t = uTime * (.55 + .4 * aS.z) + aS.w * 9., id = floor(t); t = fract(t); c = wrap(vec2(w3hash(vec2(id, aS.x * 99.)), w3hash(vec2(aS.y * 99., id))) * uBox); float sh = w3island(tile(c)); c += vec2(60. * t * (.6 + aS.z), -44. * t + 70. * t * t) ; o = turn(vP * vec2(7., 2.1) * (.7 + .6 * aS.z), .5 - 1.4 * t); vA = uAmt * smoothstep(-1.4, -.1, sh) * smoothstep(2.6, .8, sh) * sin(t * 3.14);',
        'a = smoothstep(1., .2, r) * .75; add = .5;',
      );
      layer(
        'vapour',
        26,
        58,
        'c = wrap(aS.xy * uBox + uOff * (.5 + aS.z)); o = vP * mix(vec2(170., 46.), vec2(330., 92.), aS.w); vA = uAmt * (.7 + .3 * sin(uTime * .3 + aS.x * 30.));',
        'float n = w3fbm(vP * vec2(2., 1.) + vS.xy * 40. + uTime * vec2(.035, -.02)); a = smoothstep(1., .12, r) * smoothstep(.28, .72, n) * .5; c = mix(uA, uB, smoothstep(.45, .8, n)); if (uFigOn > .5 && texelFetch(uFig, ivec2(gl_FragCoord.xy), 0).a > 0.) a *= .35;',
        true,
      );
      layer(
        'gust',
        34,
        65,
        'float L = 60. + aS.z * 90.; c = wrap(aS.xy * uBox + uOff * (.7 + aS.z * .6)); o = turn(vP * vec2(L, 13.), .13); vS.z = fract(uTime * (.22 + aS.w * .2) + aS.x * 7.); vA = smoothstep(0., .1, uAmt - aS.w * .9) * sin(vS.z * 3.14) * (.25 + .55 * aS.y);',
        'float u = (vP.x + 1.) * .5, y = vP.y - sin(u * 5. + vS.x * 6.) * .55 * (1. - u * .5), w = .13 * sin(u * 3.14) + .02; a = (1. - smoothstep(w * .3, w, abs(y))) * sin(u * 3.14) * .5; add = .4;',
      );
    }
    function tintWeather() {
      const c = (l, a, b) => {
        wx[l].u.uA.value.setRGB(...a);
        wx[l].u.uB.value.setRGB(...(b || a));
      };
      c('fog', [0.4, 0.45, 0.68], [0.92, 0.84, 0.8]);
      c('rain', [0.62, 0.74, 0.98]);
      c('splash', [0.7, 0.82, 1]);
      c('ripple', [0.62, 0.74, 0.95]);
      c('snow', [0.95, 0.98, 1.06]);
      c('gust', [0.95, 1, 0.92]);
      c('shim', [1, 0.72, 0.36]);
      c('ash', [0.34, 0.31, 0.31], [0.62, 0.58, 0.57]);
      c('drift', [0.62, 0.56, 0.2], [1.1, 1, 0.5]);
      c('spray', [0.66, 0.76, 0.84], [0.92, 0.97, 1]);
      c('drops', [0.8, 0.92, 1]);
      c('vapour', [0.2, 0.13, 0.34], [0.42, 0.28, 0.66]);
    }
    const LEAF = [
      [0xffffff, 0xdfe8ff],
      [0xffb7cc, 0xffe6ee],
      [0x8fc45a, 0xc8d870],
      [0xe8702a, 0xf0b438],
    ];
    function stepWeather(game, time, dt) {
      const k = W.weather,
        s = W.season,
        wind = W.wind,
        wet = k === 'rain' || k === 'storm',
        still = k === 'fog' ? 0.4 : 1;
      wx.rain.to = k === 'storm' ? 1.1 : k === 'rain' ? 0.72 : 0;
      wx.splash.to = wx.ripple.to = wx.rain.to;
      wx.snow.to = k === 'snow' ? 1 : s === 0 ? (wet ? 0.12 : 0.32) : 0;
      wx.leaf.to =
        s === 0 || k === 'snow'
          ? 0
          : ((s === 2 ? 0 : 0.34) * still + (k === 'wind' ? 0.6 : k === 'storm' ? 0.3 : 0)) *
            (wet && k !== 'storm' ? 0.4 : 1);
      if (wx.leaf.season === undefined || (wx.leaf.season !== s && wx.leaf.amt < 0.02)) wx.leaf.season = s;
      if (wx.leaf.season !== s) wx.leaf.to = 0; // last season's leaves clear first, so nothing recolours in mid-air
      wx.mote.to = k === 'heat' ? 1 : wet || s === 0 || k === 'snow' ? 0 : [0, 0.35, 0.75, 0.25][s];
      wx.shim.to = k === 'heat' ? 1 : 0;
      wx.gust.to = k === 'wind' ? 1 : k === 'storm' ? 0.35 : 0;
      wx.fog.to = k === 'fog' ? 1 : k === 'storm' || k === 'rain' ? 0.22 : 0;
      // The island's own air.
      const isle = W.biome || (game.path && game.path.biome) || (globalThis.Run && Run.biome) || '',
        burnt = isle === 'cinderpeak',
        dark = isle === 'throne',
        wood = isle === 'thornwood',
        salt = isle === 'saltmarsh';
      wx.ash.to = burnt ? (wet ? 0.6 : 1) : dark ? 0.2 : 0;
      wx.drift.to = wood ? (wet || s === 0 ? 0.6 : 1) : dark ? 1 : 0;
      wx.spray.to = salt ? (k === 'storm' || k === 'wind' ? 1.3 : 1.05) : 0;
      wx.drops.to = salt ? (k === 'storm' || k === 'wind' ? 1.1 : 0.9) : 0;
      wx.vapour.to = dark ? 1 : 0;
      if (burnt || dark) wx.leaf.to *= dark ? 0.2 : 0;
      if (burnt) wx.mote.to = wet ? 0.3 : 0.8;
      else if (dark) wx.mote.to = 0;
      else if (wood) wx.mote.to = wet ? 0.3 : 1;
      if (wx.drift.dark !== dark) {
        wx.drift.dark = dark;
        wx.drift.u.uMode.value = dark ? 1 : 0;
        if (dark) {
          wx.drift.u.uA.value.setRGB(0.36, 0.14, 0.85);
          wx.drift.u.uB.value.setRGB(1.15, 0.7, 2.1);
        } else {
          wx.drift.u.uA.value.setRGB(0.62, 0.56, 0.2);
          wx.drift.u.uB.value.setRGB(1.1, 1, 0.5);
        }
      }
      const set = (l, x, y) => {
        l.vx = x;
        l.vy = y;
      };
      set(wx.ash, 24 + wind * 150, 24 + wind * 30);
      set(wx.drift, dark ? 3 : 9 + wind * 60, dark ? -5 : -2);
      set(wx.spray, 26 + wind * 70, -3);
      set(wx.vapour, 7, 1);
      const slant = 0.1 + wind * 0.5 + 0.05 * wind * Math.sin(time * 0.6);
      wx.rain.u.uB.value.setRGB(slant, storm.light, 0);
      set(wx.rain, 1050 * slant, 1050);
      set(wx.snow, 10 + wind * 170, 38 + wind * 40);
      set(wx.leaf, 26 + wind * 330, 24 + wind * 90);
      set(wx.gust, 420, 60);
      set(wx.fog, 11, 2);
      set(wx.shim, 5, -5);
      const hot = k === 'heat' || burnt;
      set(wx.mote, 6 + wind * 40, hot ? -26 : -3);
      const grow = Math.max(1, view.value.z / 1420, view.value.w / 940); // a very wide view stretches the field instead of leaving gaps
      for (const l of layers) {
        l.amt += Math.sign(l.to - l.amt) * Math.min(Math.abs(l.to - l.amt), dt * 0.55);
        l.u.uAmt.value = l.amt;
        l.mesh.visible = l.amt > 0.004;
        l.u.uBox.value.set(1500 * grow, 1000 * grow);
        l.u.uOff.value.x += l.vx * dt;
        l.u.uOff.value.y += l.vy * dt;
      }
      const lc = LEAF[wx.leaf.season || 0];
      wx.leaf.u.uA.value.set(lc[0]);
      wx.leaf.u.uB.value.set(lc[1]);
      wx.leaf.u.uMode.value = wx.leaf.season === 1 ? 0 : 1;
      wx.mote.u.uMode.value = hot ? 2 : s === 2 || wood ? 1 : 0;
      if (hot) {
        wx.mote.u.uA.value.setRGB(1.3, 0.42, 0.08);
        wx.mote.u.uB.value.setRGB(2.6, 1.3, 0.4);
      } else if (s === 2 || wood) {
        wx.mote.u.uA.value.setRGB(0.75, 0.85, 0.12);
        wx.mote.u.uB.value.setRGB(2.4, 2.4, 0.9);
      } else {
        wx.mote.u.uA.value.setRGB(0.6, 0.5, 0.28);
        wx.mote.u.uB.value.setRGB(1, 0.9, 0.6);
      }
      if (wx.rain.amt > 0.3)
        for (const t of game.towers || NO_LIST)
          if (Math.random() < dt * 2.2) {
            // drips off the eaves
            const p = pj(t.x, t.y, F1),
              a = rnd(-0.5, 2.2),
              x = p.x + Math.cos(a) * 13,
              y = p.y + Math.sin(a) * 6.5,
              z = rnd(24, 34),
              q = spawn(STREAK, x, y, z, 0xcfe2ff, 1000 * Math.sqrt((2 * z) / 420));
            q.g = 420;
            q.vz = -8;
            q.size = 0.75;
            q.gain = 1.1;
            q.alpha = 0.8;
            const r = spawn(RING, x, y, 0, 0xc8dcff, 380);
            r.flat = true;
            r.size = 0.8;
            r.end = 5;
            r.heat = 0.2;
            r.gain = 1;
            r.alpha = 0.7;
            r.wait = q.max;
          }
      stepStorm(k === 'storm', time, dt);
    }

    // ---------- storm: bolts that strike the sea round the island and light it for a moment, 6 to 12 s apart ----------
    // A strike: a faint leader feels its way down, the return stroke lights it, a softer second beat, then a violet afterglow.
    const storm = { at: 0, s: null, light: 0, rim: null, home: null };
    function seaPoint() {
      const v = view.value;
      let best = null;
      for (let i = 0; i < 40; i++) {
        const x = v.x + rnd(-0.46, 0.46) * v.z,
          y = v.y + rnd(i < 26 ? -0.27 : -0.4, i < 26 ? 0.12 : 0.34) * v.w,
          g = unproj(x, y - 26),
          sd = W.islandSD(g.x, g.y); // the sea lies 26 px below the land
        if (sd < 1.6) continue;
        if (!best || (sd < 9 && rnd() < 0.5)) best = { x, y };
        if (sd < 9 && i > 6) break;
      }
      return best;
    }
    function stepStorm(on, time, dt) {
      if (!on && !storm.s) {
        storm.at = 0;
        if (storm.light) endLight();
        return;
      }
      if (on && !storm.at) storm.at = time + 1.8;
      if (on && time > storm.at && !storm.s) {
        storm.at = time + rnd(6, 12);
        const p = seaPoint();
        if (p) {
          const v = view.value;
          storm.s = {
            ...p,
            x0: p.x + rnd(-90, 90),
            y0: Math.min(v.y - v.w * 0.5 - 30, p.y - 300),
            t: 0,
            seed: 1 + Math.floor(rnd(900)),
            hit: false,
          };
        }
      }
      const s = storm.s;
      if (!s) return;
      s.t += dt;
      const t = s.t,
        H = 0.13;
      const beat = (c, up, dn) => (t < c ? Math.exp(-((t - c) ** 2) / (up * up)) : Math.exp(-(t - c) / dn)),
        L = t < H ? 0 : Math.min(1, beat(H + 0.02, 0.02, 0.085) + 0.62 * beat(H + 0.23, 0.025, 0.17));
      if (t > 1.25) {
        storm.s = null;
        endLight();
        return;
      }
      if (!s.hit && t >= H) {
        s.hit = true;
        const v = view.value,
          far = clamp01(
            Math.hypot((s.x - v.x) / v.z, (s.y - v.y) / v.w) * 1.15 + 0.12 + (s.y < v.y - v.w * 0.25 ? 0.15 : 0),
          );
        if (scene) scene.events.emit('td:lightning', { sx: s.x, sy: s.y, dist: far, power: 1 });
        for (let i = 0; i < 16; i++) {
          const p = spawn(PUFF, s.x + rnd(-8, 8), s.y, 0, 0xcfdcf4, rnd(500, 1100));
          p.vx = rnd(-34, 34);
          p.vz = rnd(20, 120);
          p.g = 150;
          p.size = 3;
          p.end = rnd(7, 13);
          p.alpha = 0.5;
          p.dep = NONE;
        }
        sparks(s.x, s.y, 2, 16, 170, 0xb8ccff, 2.2);
        W.pulse(0.05);
      }
      // The land is lit by the core's cool rim light, swung round to the strike. It casts the bolt's colour, not white.
      storm.light = L;
      if (!storm.rim) {
        storm.rim = W.scene.children.find((o) => o.isDirectionalLight && !o.castShadow);
      }
      const r = storm.rim;
      if (r && r.target) {
        if (!storm.home) storm.home = r.position.clone(); // the core sets its colour and strength again every frame
        const g = unproj(s.x, s.y - 26),
          c = r.target.position,
          dx = g.x * W.U - c.x,
          dz = g.y * W.U - c.z,
          d = Math.hypot(dx, dz) || 1;
        r.position.set(c.x + (dx / d) * 600, 420, c.z + (dz / d) * 600);
        r.color.lerp(tmpC.set(0xa8bcff), Math.min(1, L * 3));
        r.intensity += L * 6.5;
      }
      const hex = 0x9cb4ff,
        seed = s.seed;
      if (t < H) {
        const u = t / H,
          n = arcLine(s.x0, s.y0, s.x, s.y, NONE, 3.4, 1.8, seed, 0.2, 6, u);
        rend(BOLT, 0.2, hex, 0.9, 0.5, 0.55);
        D = NONE;
        put(air, FLARE, JX[n], JY[n], 9, 9, 0, 0, 0, hex, 1.5, 0.8, 0.6);
        return;
      }
      const a = Math.max(L, 0.5 * Math.exp(-(t - H) / 0.32)),
        w = 8 + 14 * L;
      D = NONE;
      put(air, GLOW, (s.x0 + s.x) / 2, lerp(s.y0, s.y, 0.6), 230, 290, 0, 0, 0, 0x6a80ff, 1, 0.5 * L, 1);
      arcLine(s.x0, s.y0, s.x, s.y, NONE, w, w * 0.72, seed, 0.2, 6);
      const main = [];
      for (let i = 0; i <= 64; i++) main.push(JX[i], JY[i]);
      rend(BOLT, 0.2, hex, 1.1 + 2.1 * L, 0.45, a);
      const H1 = s.y - s.y0;
      for (let j = 0; j < 9; j++) {
        // branches reach down and outwards, some of them fork again
        const i = 8 + Math.floor(hash(j, seed, 11) * 44),
          bx = main[i * 2],
          by = main[i * 2 + 1],
          side = hash(j, seed, 12) < 0.5 ? -1 : 1,
          l = H1 * (0.12 + 0.2 * hash(j, seed, 13)) * (1.15 - i / 80),
          an = Math.PI / 2 - side * (0.45 + 0.6 * hash(j, seed, 14)),
          ex = bx + Math.cos(an) * l,
          ey = by + Math.sin(an) * l,
          bw = w * (0.5 - i / 260);
        arcLine(bx, by, ex, ey, NONE, bw, 0.8, seed + 40 + j, 0.3, 4);
        const mx = JX[9],
          my = JY[9];
        rend(BOLT, 0.5, hex, 0.9 + 1.6 * L, 0.45, a * 0.8);
        if (j % 2 === 0) {
          const a2 = an + side * 0.8,
            l2 = l * 0.45;
          arcLine(mx, my, mx + Math.cos(a2) * l2, my + Math.sin(a2) * l2, NONE, bw * 0.55, 0.5, seed + 70 + j, 0.34, 3);
          rend(BOLT, 0.7, hex, 0.8 + 1.3 * L, 0.45, a * 0.65);
        }
      }
      // Where it strikes: a hot foot, a pool of light on the water and its broken reflection.
      put(air, FLARE, s.x, s.y, 26 + 30 * L, 26 + 30 * L, 0, 0, 0, hex, 2, a, 0.7);
      put(air, GLOW, s.x, s.y + 4, 190, 62, 0, 0, 0, 0x7a92ff, 1.6, 0.8 * L, 1);
      put(
        air,
        RING,
        s.x,
        s.y,
        20 + 90 * (t - H),
        10 + 45 * (t - H),
        0,
        0.3,
        0.6,
        0xc4d4ff,
        1,
        clamp01(1 - (t - H) / 0.8) * 0.7,
        1,
      );
      for (let i = 0; i <= 14; i++) {
        const q = i / 14;
        rp(
          s.x + Math.sin(q * 26 + time * 9) * (3 + 9 * q),
          s.y + q * 92,
          7 * (1 - q * 0.4),
          NONE,
          (1 - q) * (0.55 + 0.45 * Math.sin(q * 40 + time * 14)),
          0,
        );
      }
      rend(LINE, 0, hex, 1.5, 0.7, a * 0.55);
    }
    function endLight() {
      storm.light = 0;
      if (storm.rim && storm.home) storm.rim.position.copy(storm.home);
    }

    // ---------- events ----------
    const at = (o) => proj(o.x, o.y);
    const roads = () => (scene.path.lanes && scene.path.lanes.length ? scene.path.lanes : [scene.path]); // an island may have two roads to the keep
    const roadEnd = (first) => {
      const p = scene && scene.path && scene.path.points;
      return p && p.length ? at(first ? p[0] : p[p.length - 1]) : null;
    };
    let killAt = 0;
    const HANDLERS = {
      'td:ability': onAbility,
      'td:shot': (ev) => {
        const { t, target, targets, shots: plan } = ev;
        fight = true;
        muzzleFx(t);
        fight = false;
        if (t.key === 'lightning') {
          if (plan && plan.length) {
            for (const s of plan) if (s.target && s.target.def) bolt(t, true, null, s.target);
          } else if (target && target.def) bolt(t, true, null, target);
          return;
        }
        const list = plan && plan.length ? plan : targets && targets.length ? targets : [target];
        list.forEach((s, i) => {
          const e = s && s.target ? s.target : s;
          if (e && e.def && !(s.target && s.flight <= 0))
            launch(
              t,
              e,
              i,
              (s.target && s.flight) || (typeof IMPACT_MS === 'number' ? IMPACT_MS : 160),
              s.target ? s : null,
            );
        });
      },
      // A shell that bounces on: the same shell again, from where it struck, in a lower arc.
      'td:skip': ({ t, shot }) => {
        const p = proj(shot.x0, shot.y0),
          s = launch(t, shot.target, 0, shot.flight, shot, { x: p.sx, y: p.sy, z: 5 });
        s.h = 26;
      },
      'td:impact': (ev) => {
        if (ev && ev.t) impactFx(ev);
      },
      // The enemy's own death animation (480 to 900 ms) is the show: everything here is low, coloured, and behind the body.
      'td:kill': ({ e, type }) => {
        const p = enemyAt(e),
          r = e.def.r,
          x = p.sx,
          y = p.sy,
          hex = e.def.color,
          back = -r * 0.9 - 4;
        if (now - killAt > 90 || now < killAt) {
          killAt = now;
          glow(x, y, r, r * 2.4, hex, 1.1, 200, GLOW, back);
        }
        ring(x, y, r * 2.8, hex, 1.2, 420, 0.45);
        shatter(x, y, r, 4, 90, 2.3, hex, 0, 900);
        for (let i = 0; i < 5; i++) {
          const a = rnd(TAU),
            q = spawn(PUFF, x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.45, 1, 0xc8b496, rnd(320, 560));
          q.vx = Math.cos(a) * 40;
          q.vy = Math.sin(a) * 20;
          q.vz = rnd(3, 12);
          q.drag = 3;
          q.size = r * 0.25;
          q.end = r * rnd(0.45, 0.7);
          q.alpha = 0.34;
          q.dep = back;
        }
        if (type === 'ice') {
          shatter(x, y, r, 8, 115, 2.6, 0x9fd8ff, -0.35, 1100);
          flakes(x, y, 24, 26, 6, 1000);
        } else if (type === 'fire') {
          for (let i = 0; i < 8; i++) {
            const q = spawn(GLOW, x + rnd(-r, r) * 1.3, y, rnd(4, r * 2), 0xff8030, rnd(500, 1100));
            q.vz = rnd(24, 62);
            q.size = 1.6;
            q.end = 0.6;
            q.gain = 2.6;
            q.add = 1;
            q.sway = 5;
            q.dep = back;
          }
        } else if (type === 'lightning') {
          crawl(x, y, 24, 4, 0xffdc50, 300);
          sparks(x, y, r, 5, 150, 0xffd860, 1.9);
        } else sparks(x, y, r, 4, 120, hex, 1.7);
      },
      // The boss needs 3.4 s to fall: light breaks out behind it. Then it ends in its own way (K.bossEnd: water, blossom, the
      // lantern), or the ground gives way in fire (Warden, Kiln Giant and any boss without an ending).
      'td:bossDeath': ({ e }) => {
        const p = enemyAt(e),
          x = p.sx,
          y = p.sy,
          END = 2900,
          [H1, H2] = K.hues ? K.hues(e) : [0xffb040, 0xc060ff];
        ring(x, y, 90, H1, 1.6, 800, 0.8);
        rays(x, y, 26, 120, H1, 1.7, 700, -30);
        dustRing(x, y, 48, 18, 0xb8a27a, 0.4);
        light(x, y, 40, 0xffa050, 0.35, 700, true);
        for (let i = 0; i < 9; i++)
          after(260 + i * 270, () => {
            const a = i * 2.4,
              bx = x + Math.cos(a) * 34,
              by = y - 12 + Math.sin(a) * 9;
            rays(bx, by, 14 + i * 4, 34 + i * 6, i % 2 ? H2 : H1, 1.7, 420, -14);
            sparks(bx, by, 18 + i * 3, 8, 170, i % 2 ? H2 : H1, 2.1);
            shatter(bx, by, 16, 4, 130, 3.4, 0x6a5a6a, 0.4, 1600);
            ring(x, y, 50 + i * 7, i % 2 ? H2 : H1, 1.3, 420, 0.4);
          });
        for (let i = 0; i < 10; i++)
          comet(
            helix(x, y, 40 + i * 3, 190, 1.1, (i / 10) * TAU),
            1500 + i * 40,
            0.4,
            3,
            i % 2 ? H2 : H1,
            1.8,
            END - 900 + i * 50,
            { pts: 24 },
          );
        after(END, () => {
          coins(x, y, 26, 26, 150);
          if (K.bossEnd && K.bossEnd(e, x, y)) return;
          explosion(x, y, 1.9, { clean: true });
          decal(CRATER, x, y, 58, 16000);
          ring(x, y, 130, 0xffb050, 1.5, 700, 0.35);
          shatter(x, y, 18, 50, 260, 5, 0x6a5a6a, 0.5, 2600);
          sparks(x, y, 20, 60, 300, 0xffa840, 2.4);
          pillar(x, y, 38, 120, 0xffa838, 2200, 1.4, 0);
          twinkles(x, y, 60, 130, 80, 0xffc850, 2200, 2.2);
          light(x, y, 50, 0xffb060, 1, 900, true);
          W.pulse(0.06);
        });
      },
      'td:bossSpawn': ({ e }) => {
        if (!roadEnd(true)) return;
        const own = scene.laneOf && scene.laneOf(e),
          p = own && own.points && own.points.length ? at(own.points[0]) : roadEnd(true);
        const [H1, H2] = K.hues ? K.hues(e) : [0xff4a5a, 0xb060ff];
        ring(p.sx, p.sy, 110, H1, 1.8, 900, 0.9);
        ring(p.sx, p.sy, 80, H2, 1.6, 760, 0.6, 140);
        dustRing(p.sx, p.sy, 58, 34, 0x9a8a96, 0.5);
        rays(p.sx, p.sy, 30, 120, 0xc060ff, 2, 900);
        crawl(p.sx, p.sy, 58, 8, 0xd070ff, 900);
        light(p.sx, p.sy, 50, 0xc060ff, 1.2, 900, true);
      },
      'td:shieldBreak': ({ e }) => {
        const p = enemyAt(e),
          r = e.def.r;
        shatter(p.sx, p.sy, r * 1.3, 16, 130, 2.8, 0x6fb7ff, -0.5, 900);
        ring(p.sx, p.sy, r * 3.4, 0x6fb7ff, 1.6, 380, 0.5);
        glow(p.sx, p.sy, r * 1.3, r * 3, 0x5aa8ff, 1.6, 240);
      },
      'td:heal': ({ e, target }) => {
        const p = enemyAt(e);
        ring(p.sx, p.sy, e.def.r * 3.2, 0x58e080, 1.4, 460, 0.5);
        twinkles(p.sx, p.sy, e.def.r, 26, 6, 0x70ffa0, 700, 1.7);
        if (target)
          comet(
            (u, o) => {
              const q = enemyAt(target);
              o.x = lerp(p.sx, q.sx, u);
              o.y = lerp(p.sy, q.sy, u);
              o.z = lerp(chest(e), chest(target), u) + Math.sin(u * Math.PI) * 22;
            },
            340,
            0.5,
            2.4,
            0x58e888,
            1.9,
            0,
            {
              onEnd: () => {
                const q = enemyAt(target);
                ring(q.sx, q.sy, target.def.r * 2.6, 0x58e080, 1.4, 400, 0.4);
                twinkles(q.sx, q.sy, target.def.r, 28, 9, 0x70ffa0, 800, 1.8);
              },
            },
          );
      },
      'td:leak': () => {
        const p = roadEnd();
        if (!p) return;
        ring(p.sx, p.sy, 64, 0xff3a2a, 1.8, 560, 0.8);
        ring(p.sx, p.sy, 40, 0xff8a6a, 1.4, 420, 0.5, 90);
        glow(p.sx, p.sy, 14, 50, 0xff3a24, 1.3, 460);
        rays(p.sx, p.sy, 14, 70, 0xff4a30, 1.8, 420);
        dustRing(p.sx, p.sy, 40, 14, 0xb8a27a, 0.45);
        shatter(p.sx, p.sy, 10, 10, 120, 2.6, [0xb0a288, 0x8f8474], 0, 1100);
        light(p.sx, p.sy, 34, 0xff4a30, 0.9, 480, true);
      },
      'td:waveStart': ({ final } = {}) => {
        if (!roadEnd(true)) return;
        const hex = final ? 0xff5a6a : 0xc080ff;
        for (const road of roads()) {
          if (!road.points || !road.points.length) continue;
          const p = at(road.points[0]);
          ring(p.sx, p.sy, 66, hex, 1.6, 640, 0.8);
          ring(p.sx, p.sy, 44, 0xffe0a0, 1.2, 520, 0.4, 120);
          rays(p.sx, p.sy, 34, 78, hex, 1.6, 600);
          twinkles(p.sx, p.sy, 26, 70, 22, hex, 1100, 2);
          light(p.sx, p.sy, 46, hex, 0.8, 640, true);
        }
      },
      'td:build': ({ t }) => {
        const p = at(t);
        build(t, p.sx, p.sy);
      },
      'td:sell': ({ t }) => {
        const p = at(t);
        sell(t, p.sx, p.sy);
      },
      'td:upgrade': ({ t, id }) => {
        if (/4$/.test(id || '') && K.mastery) {
          K.mastery(t);
          return;
        }
        const p = at(t);
        upgrade(t, p.sx, p.sy);
      },
      'td:merge': ({ a, b }) => merge(a, b),
      'td:waveClear': ({ flawless, final, called }) => {
        if (!called && roadEnd()) waveClear(flawless, final);
      },
      'td:end': (ev) => {
        if (!roadEnd()) return;
        if (ev.won) victory();
        if (K.ending) K.ending(!!ev.won);
      },
    };
    // Every event name with its listeners: this file's and those of the parts. An effect that fails must never stop the rules
    // that sent the event, so it is reported once and skipped.
    const wired = [];
    function wire() {
      const told = {},
        add = (n, fn) =>
          wired.push([
            n,
            (ev) => {
              try {
                fn(ev || {});
              } catch (e) {
                fight = false;
                calm = 1;
                D = NONE;
                if (!told[n]) {
                  told[n] = true;
                  console.error('W3 fx ' + n, e);
                }
              }
            },
          ]);
      for (const n in HANDLERS) if (!(K.taken && K.taken[n])) add(n, HANDLERS[n]);
      for (const p of W.fxParts || NO_LIST) for (const n in p.on || {}) add(n, p.on[n]);
    }
    function unsubscribe() {
      if (scene) for (const [n, fn] of wired) scene.events.off(n, fn);
      scene = null;
      live = 0;
      meteor.on = false;
      aim.a = 0;
      aim.at = 0;
      for (const p of W.fxParts || NO_LIST) if (p.clear) p.clear();
      for (const l of [debris, later, emitters, shots, stuck, bolts, crawls, comets, signs, fires, ice]) l.length = 0;
      for (const d of decals) d.left = 0;
    }
    function subscribe(game) {
      if (scene === game) return;
      unsubscribe();
      scene = game;
      for (const [n, fn] of wired) game.events.on(n, fn);
      game.events.once('shutdown', unsubscribe);
      now = 0;
      busy = 0;
      lightAt = 0;
      killAt = 0;
      heatAt = 0;
      seenT = game.gameTime || 0;
    }

    // The toolkit for the parts. now() is the effect clock (ms); at(d, bias) sets the ground line of the next air sprites, at()
    // puts it back; busy(true) marks what follows as part of the fight, so crowded places share their light.
    Object.assign(K, {
      GLOW,
      STREAK,
      PUFF,
      RING,
      SHARD,
      FLARE,
      FLAKE,
      COIN,
      FLAME,
      SIGIL,
      SCORCH,
      FROST,
      RETICLE,
      DOME,
      CHIP,
      RAYS,
      HAZE,
      CRATER,
      PILLAR,
      POOL,
      VENOM,
      TELE,
      EMBLEM,
      FLOWER,
      LEAFLET,
      CRACKS,
      DAWN,
      LAMP,
      ROOTS,
      TIDE,
      E_DROP,
      E_HEX,
      E_STAR,
      E_GEM,
      E_SWIRL,
      E_BLOSSOM,
      E_SKULL,
      BOLT,
      WIND,
      SMOKE,
      STREAM,
      ICE,
      LINE,
      TAU,
      NONE,
      EL,
      EARTH,
      SHOT,
      rnd,
      clamp01,
      lerp,
      pick,
      now: () => now,
      scene: () => scene,
      share,
      calm: () => calm,
      at(d = NONE, bias = 0) {
        D = d;
        BIAS = bias;
      },
      busy(on) {
        fight = on;
      },
      put,
      rp,
      rend,
      spawn,
      // The old ballista's bolt (ruins.js): a heavy arrow from a map point to a foe.
      bolt3(x, y, z, e, ms, gold) {
        launch(HEAVY, e, 0, ms, gold ? { crit: true } : null, { x, y: y + 6, z: z + 6 }, 2.3);
      },
      // One of Wren's arrows (hero3d.js), the i-th of a fan.
      arrow3(x, y, z, e, ms, i) {
        launch(WREN, e, i, ms, null, { x, y, z }, 1.15);
      },
      shatter,
      lump,
      decal,
      spike,
      icePatch,
      flames,
      comet,
      after,
      emit,
      light,
      heat,
      sparks,
      chips,
      dustRing,
      ring,
      glow,
      rays,
      twinkles,
      flakes,
      fireball,
      steam,
      explosion,
      along,
      line,
      trail,
      each,
      flyMesh,
      toWorld,
      branch,
      master,
      chest,
      muzzleOf,
      arcLine,
      stroke,
      crawl,
      bolt,
      mark,
      sigil,
      pillar,
      helix,
      top,
      stands,
      finish,
      coins,
      rocket,
      accentHit,
      roadEnd: (first) => roadEnd(first),
      at0: (o) => at(o),
    });

    return {
      init(w) {
        W = w;
        T = W.T;
        view = { value: new T.Vector4(0, 0, 1, 1) };
        plane = new T.PlaneGeometry(1, 1);
        tmpO = new T.Object3D();
        tmpO.rotation.order = 'YXZ';
        tmpV = new T.Vector3();
        tmpA = new T.Vector3();
        tmpD = new T.Vector3();
        tmpC = new T.Color();
        UP = new T.Vector3(0, 1, 0);
        RIGHT = new T.Vector3(1, 0, 0);
        ground = batch(1800, true);
        rib = ribbons();
        air = batch(9000, false);
        buildDebris();
        buildModels();
        buildWeather();
        tintWeather();
        Object.assign(K, {
          W,
          T,
          ground,
          air,
          V3,
          pj,
          un,
          foeAt,
          enemyAt,
          dynamic,
          tmpO,
          tmpV,
          tmpD,
          tmpQ: (tmpQ = new T.Quaternion()),
          tmpC,
          UP,
          RIGHT,
          arrows,
          balls,
          bergs,
          view,
        });
        for (const p of W.fxParts || NO_LIST) if (p.init) p.init(K);
        wire();
      },
      frame(w, game, time, dt) {
        const v = W.view;
        view.value.set(v.cx, v.cy, v.w, v.h);
        subscribe(game);
        const t = game.gameTime || 0,
          gd = game.over ? dt : Math.max(0, Math.min(0.12, (t - seenT) / 1000));
        seenT = t;
        now += gd * 1000;
        gt.value = (now / 1000) % 600;
        busy *= Math.exp(-gd / 0.45);
        stepCrowd(gd, game.enemies || NO_LIST);
        stepTimers();
        drawDecals(gd);
        drawSigns();
        drawReticle(game, dt);
        drawAuras(game, gd);
        fight = true;
        drawFires(gd);
        fight = false;
        stepMeteor();
        stepIce();
        fight = true;
        drawShots(gd);
        drawBolts();
        drawCrawls();
        fight = false;
        for (const p of W.fxParts || NO_LIST) if (p.frame) p.frame(game, gd, time, dt);
        drawComets();
        stepDebris(gd);
        stepParticles(gd);
        drawParticles();
        drawFlash(game);
        stepWeather(game, time, dt);
        flush(ground);
        flushRibbons();
        flush(air);
      },
    };
  })(),
);
