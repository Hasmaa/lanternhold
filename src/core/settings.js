// Settings registry. Owner: ws/ux-shell-onboarding (the settings screen lists what is registered here).
// Any module registers its keys at load time:
//   TDSettings.register('reduceMotion', { def: false, label: 'Reduce motion', group: 'accessibility' });
// then reads TDSettings.get(key). TDSettings.set(key, value) saves to localStorage and notifies onChange
// subscribers; the scene re-emits each change as td:settings { key, value }.
// Loaded early (before music.js and iso.js), so every other script can register. A global on globalThis.
'use strict';

(function () {
  const STORE_KEY = 'td.settings.v2';
  const defs = new Map();
  const subs = new Set();
  let values = {};
  try {
    values = JSON.parse(globalThis.localStorage?.getItem(STORE_KEY) || '{}') || {};
  } catch (_) {
    values = {};
  }
  const save = () => {
    try {
      globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(values));
    } catch (_) {
      /* private mode */
    }
  };

  globalThis.TDSettings = {
    // spec: { def, label, group, kind ('toggle' | 'slider' | 'choice'), min, max, step, options: [{ value, label }], tip }
    register(key, spec) {
      const kind =
        spec.kind || (typeof spec.def === 'boolean' ? 'toggle' : typeof spec.def === 'number' ? 'slider' : 'choice');
      defs.set(key, { group: 'general', label: key, ...spec, kind });
      return this.get(key);
    },
    has(key) {
      return defs.has(key);
    },
    get(key) {
      if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
      const d = defs.get(key);
      return d ? d.def : undefined;
    },
    set(key, value) {
      if (values[key] === value) return;
      values[key] = value;
      save();
      for (const fn of [...subs]) {
        try {
          fn(key, value);
        } catch (err) {
          console.error(err);
        }
      }
    },
    reset(key) {
      const d = defs.get(key);
      if (d) this.set(key, d.def);
    },
    // Registered keys with their current values, optionally for one group, in registration order.
    list(group) {
      const out = [];
      for (const [key, d] of defs) if (!group || d.group === group) out.push({ key, ...d, value: this.get(key) });
      return out;
    },
    // Subscribe to changes; returns the unsubscribe function.
    onChange(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };

  // Core keys that many modules read.
  TDSettings.register('reduceMotion', {
    def: false,
    label: 'Reduce motion',
    group: 'accessibility',
    tip: 'Halves motion and turns off slow motion',
  });
  // How much the picture costs (W3.QUALITY in core.js).
  TDSettings.register('quality', {
    def: 'best',
    label: 'Quality',
    group: 'screen',
    options: [
      { value: 'best', label: 'Best' },
      { value: 'balanced', label: 'Balanced' },
      { value: 'fast', label: 'Fast' },
    ],
  });
  // The Developer page and what stands on it.
  TDSettings.register('devOptions', { def: false, label: 'Developer options', group: 'game' });
  TDSettings.register('perfBox', {
    def: false,
    label: 'Graphics numbers',
    group: 'dev',
    tip: 'Milliseconds, picture sizes and draw calls in a corner',
  });
  // How large towers and foes stand on the island. The road and the tiles stay as they are, so smaller means more room.
  const SIZES = [0.55, 0.7, 0.85, 1].map((v) => ({ value: v, label: Math.round(v * 100) + '%' }));
  TDSettings.register('towerSize', { def: 0.7, kind: 'choice', label: 'Tower size', group: 'dev', options: SIZES });
  TDSettings.register('foeSize', { def: 0.7, kind: 'choice', label: 'Foe size', group: 'dev', options: SIZES });
  // The shell's own switches (settings_ui.js, coach.js, story_ui.js, boot.js).
  TDSettings.register('coachTips', { def: true, label: 'Tips from Lumen', group: 'game' });
  TDSettings.register('storyScenes', { def: true, label: 'Story scenes', group: 'game' });
  TDSettings.register('pauseOnBlur', { def: true, label: 'Pause in the background', group: 'controls' });
  TDSettings.register('unlockAll', { def: false, label: 'Everything unlocked', group: 'game' });
})();
