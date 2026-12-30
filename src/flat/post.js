// Post-processing: tilt-shift depth of field, bloom and grade shader, colour grade, vignette and glow layers.
// Part of the IsoGame scene: these methods are added to IsoGame.prototype (see src/scene/iso.js for the class and its core loop).
'use strict';

// Depth of field: a tilt-shift post-process. Map pixels far from a sharp focus band blur, which
// reads as a miniature camera lens. The HUD and panels are outside the map rectangle in the shader, so they stay sharp.
const TILT_FRAG = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uRes;
uniform float uStrength;
uniform float uFocus;
uniform float uBand;
uniform vec4 uRect;
uniform float uBloom;
uniform float uGrade;
uniform float uTime;
varying vec2 outTexCoord;
// Filmic shoulder (ACES fit): soft highlights instead of hard clipping.
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// Bright parts of the frame, softened, so lamps, fire and lightning spread light.
vec3 bright(vec3 c) { return max(c - vec3(0.8), vec3(0.0)) * 2.5; }
void main() {
  vec2 uv = outTexCoord;
  // Lens fringe: a faint red and blue split that grows toward the corners, like a real lens.
  vec2 cdir = (uv - 0.5) * 0.0016;
  vec4 base = texture2D(uMainSampler, uv);
  vec3 col = vec3(texture2D(uMainSampler, uv + cdir).r, base.g, texture2D(uMainSampler, uv - cdir).b);
  float inRect = step(uRect.x, uv.x) * step(uv.x, uRect.z) * step(uRect.y, uv.y) * step(uv.y, uRect.w);
  float d = abs(uv.y - uFocus);
  float amt = clamp((d - uBand) * 2.5, 0.0, 1.0) * uStrength * inRect;
  if (amt > 0.001) {
    vec2 sp = amt * vec2(2.5, 6.0) / uRes;
    vec4 sum = vec4(0.0);
    float wsum = 0.0;
    for (int i = -3; i <= 3; i++) {
      for (int j = -3; j <= 3; j++) {
        float fi = float(i), fj = float(j);
        float w = exp(-(fi * fi + fj * fj) / 6.0);
        sum += texture2D(uMainSampler, uv + vec2(fi, fj) * sp) * w;
        wsum += w;
      }
    }
    col = (sum / wsum).rgb;
  }
  if (uBloom > 0.0) {
    // Two rings of eight taps (6 and 16 logical px out): a cheap wide glow.
    vec3 glow = vec3(0.0);
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398;
      vec2 dir = vec2(cos(a), sin(a)) / uRes;
      glow += bright(texture2D(uMainSampler, uv + dir * 6.0).rgb) * 0.6;
      glow += bright(texture2D(uMainSampler, uv + dir * 16.0).rgb) * 0.4;
    }
    col += glow / 8.0 * uBloom;
  }
  // Light grade: cool violet shadows, warm honey highlights, and a soft vignette.
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 tone = mix(vec3(0.9, 0.93, 1.08), vec3(1.08, 1.03, 0.9), smoothstep(0.1, 0.9, lum));
  col = mix(col, col * tone, uGrade);
  vec2 q = uv - 0.5;
  col *= 1.0 - uGrade * 0.3 * dot(q, q) * 2.0;
  // Filmic shoulder: blend toward the ACES curve so bright sun and bloom roll off smoothly.
  col = mix(col, aces(col * 1.08), 0.18 * uGrade);
  // Fine animated grain, a few percent, so flat lawn and water do not look digital.
  float gr = hash21(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
  col += gr * 0.035 * uGrade;
  gl_FragColor = vec4(col, base.a);
}
`;
// Built on first use, so the file also loads where Phaser's WebGL classes are not present.
function makeTiltPipeline() {
  return class TiltShiftPipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
    constructor(game) {
      super({ game, name: 'TiltShift', fragShader: TILT_FRAG });
    }
    onPreRender() {
      this.set1f('uStrength', dofOn ? 0.7 : 0);
      this.set1f('uBloom', bloomOn ? 0.4 : 0);
      this.set1f('uGrade', 1.0);
      this.set1f('uFocus', 0.46);
      this.set1f('uTime', (this.game.loop.time || 0) / 1000);
      this.set1f('uBand', 0.2);
      this.set2f('uRes', this.renderer.width / PX, this.renderer.height / PX);
      this.set4f('uRect', 0, 1 - PANEL_Y / LH, SIDE_X / LW, 1 - 40 / LH);
    }
  };
}

Object.assign(IsoGame.prototype, {
  setupDepthOfField() {
    if (!this.game || !this.game.renderer || this.game.renderer.type !== Phaser.WEBGL) return;
    if (!tiltRegistered) {
      this.game.renderer.pipelines.addPostPipeline('TiltShift', makeTiltPipeline());
      tiltRegistered = true;
    }
    this.cameras.main.setPostPipeline('TiltShift');
    // Text is drawn by a second, unblurred camera. The blurred camera ignores every Text object,
    // so tips, toasts, labels and buttons stay sharp while the world behind them defocuses.
    this.uiCam = this.cameras
      .add(0, 0, LW * PX, LH * PX, false, 'ui')
      .setZoom(PX)
      .setOrigin(0, 0);
    this.input.keyboard.on('keydown-A', () => this.toggleAuto()); // hud.js
    this.input.keyboard.on('keydown-B', () => {
      bloomOn = !bloomOn;
      saveSettings();
      if (this.settingsOpen) this.settingsRefresh();
      else this.showMsg(bloomOn ? 'Glow on' : 'Glow off', 900);
    });
    this.input.keyboard.on('keydown-D', () => {
      dofOn = !dofOn;
      saveSettings();
      if (this.settingsOpen) this.settingsRefresh();
      else this.showMsg(dofOn ? 'Depth of field on' : 'Depth of field off', 900);
    });
  },

  drawVignette() {
    const g = this.add.graphics().setDepth(310);
    this.vignetteGfx = g;
    for (let i = 0; i < 10; i++) {
      const a = 0.035,
        w = 6 + i * 6;
      g.fillStyle(0x000000, a).fillRect(0, 0, LW, w);
      g.fillStyle(0x000000, a).fillRect(0, LH - w, LW, w);
      g.fillStyle(0x000000, a).fillRect(0, 0, w, LH);
      g.fillStyle(0x000000, a).fillRect(LW - w, 0, w, LH);
    }
  },

  // Each weather tints the whole map: rain cools it, heat warms it, storms bruise it.
  drawGrade() {
    const g = this.gradeGfx.clear();
    const tint = WEATHER_GRADE[this.weather.kind];
    if (tint) g.fillStyle(tint, 0.5).fillRect(-1200, -1200, LW + 2400, PANEL_Y + 2400);
  },

  // Additive halos: towers breathe with their element colour (brighter with each upgrade),
  // and projectiles and impacts cast light onto whatever they pass over.
  drawGlow(time) {
    const g = this.glowGfx.clear();
    for (const t of this.towers) {
      const p = proj(t.x, t.y);
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + t.x * 1.7 + t.y * 2.3);
      const r = 14 + 3 * pulse + 3 * t.nodes.length;
      g.fillStyle(t.def.color, 0.05 + 0.03 * pulse).fillEllipse(p.sx, p.sy + 1, 46, 20); // element pool on the ground
      for (let i = 0; i < 3; i++) {
        const k = 1 - i * 0.28;
        g.fillStyle(t.def.color, 0.045 + 0.02 * pulse - i * 0.01).fillEllipse(p.sx, p.sy - 26, 2 * r * k, 1.2 * r * k);
      }
    }
    for (const f of this.fx) {
      const a = f.life / f.max,
        k = 1 - a;
      if (f.kind === 'frost' || f.kind === 'flame') {
        const lift = f.kind === 'frost' ? 10 : 4;
        const hx = f.x1 + (f.x2 - f.x1) * k;
        const hy = f.y1 + (f.y2 - f.y1) * k - Math.sin(k * Math.PI) * lift;
        const col = f.kind === 'frost' ? 0x7fd8ff : 0xff8a3a;
        g.fillStyle(col, 0.22 * a).fillCircle(hx, hy, 9);
        g.fillStyle(col, 0.1 * a).fillCircle(hx, hy, 16);
      } else if (f.kind === 'arrow' || f.kind === 'shell') {
        // a warm glow on the head of an arrow or a shell
        const lift = f.kind === 'shell' ? 26 : 16;
        const hx = f.x1 + (f.x2 - f.x1) * k,
          hy = f.y1 + (f.y2 - f.y1) * k - Math.sin(k * Math.PI) * lift;
        g.fillStyle(f.kind === 'shell' ? 0xff9a4a : 0xfff3d0, 0.2 * a).fillCircle(hx, hy, f.kind === 'shell' ? 8 : 5);
      } else if (f.kind === 'bolt') {
        g.lineStyle(9, f.color, 0.16 * a).strokePoints(f.pts, false);
      } else if (f.kind === 'flash') {
        g.fillStyle(0xffe27a, 0.3 * a).fillCircle(f.x, f.y, 12 + 10 * k);
      }
    }
  },
});
