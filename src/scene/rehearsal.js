// Builds the game's interface once, out of sight, while the title shows. Every panel, button and icon is painted the first time
// it is needed (UIK.bake), and all of them at once stopped the page for a tenth of a second as a run began. Here one part is
// built every few pictures; the run then finds them painted. Same code as the real interface, so there is no second list to keep.
'use strict';

class HudRehearsal extends IsoGame {
  constructor() {
    super('HudRehearsal');
  }

  // dock: only the dock, for the towers and abilities of the run that was just chosen (IsoMenu.leave).
  create({ dock } = {}) {
    // Nothing of it is seen, clicked or typed into.
    this.rehearsal = true;
    this.sys.setVisible(false);
    this.input.enabled = false;
    this.input.keyboard.enabled = false;
    Object.assign(this, { gold: 0, lives: 0, wave: 0, towers: [], enemies: [], selected: 'archer', selTower: null });
    this.uiRects = {};
    this.lateUI = [];
    this.towerCards = {};
    this.pictured = 0;
    this.settingsBtn = null;
    const D = (this.dock = this.dockLayout());
    const cards = D.types.map((type) => () => this.makeTowerCard(type, 0, 0, D.card, D.cardH - 10, D.stack)),
      panel = () => this.buildPanel();
    this.parts = dock
      ? [...cards, panel]
      : [
          ...cards,
          () => this.buildHud(),
          panel,
          () => this.buildHeroPanel(),
          () => this.buildTowerPanel(),
          () => this.buildSpeedControls(),
        ];
    this.whole = !dock;
    this.pause = dock ? 1 : 5; // pictures between two parts
    this.rest = 0;
  }

  update() {
    if (this.rest-- > 0) return;
    this.rest = this.pause;
    const part = this.parts.shift();
    try {
      if (part) part();
    } catch (e) {
      console.warn('The interface could not be prepared: ' + e.message); // the run builds it anyway, only not as smoothly
      this.parts.length = 0;
    }
    if (!this.parts.length) {
      if (this.whole) HudRehearsal.doneFor = PX;
      this.scene.stop();
    }
  }
}
HudRehearsal.doneFor = 0; // the screen scale the pictures were painted for
