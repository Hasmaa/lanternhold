# Libraries and font

Kept here so the game loads nothing from outside. Do not edit these files; `tests/offline.test.js` checks their SHA-256.

| Files | From | Licence |
|---|---|---|
| phaser/phaser.min.js | npm `phaser` 3.80.1, dist/phaser.min.js | MIT, phaser/LICENSE.md |
| three/three.module.js, three/three.core.js | npm `three` 0.187.0, build/ (the package has no minified build) | MIT, three/LICENSE |
| fredoka/fredoka-latin.woff2, fredoka/fredoka-latin-ext.woff2 | Google Fonts, Fredoka v17, variable weight | SIL Open Font License 1.1, fredoka/OFL.txt |

The npm packages were checked against the registry's sha512 before unpacking. To update one, replace its files and the sums:

```
62081f6a1b51d040473f919ffedef9009953c20833518e146da5a8d1c9405ea8  phaser/phaser.min.js
613e370f76638fdef83926642bf256dc9615684922de1ce1f63a8583e5d78578  three/three.core.js
104f56145899722094556490d787aae0617cc2fc3382f31df02d724ea1aee341  three/three.module.js
27d49d7c8362279bf81267c615481f4be9548d7568d58889aeb1a6395dd6c070  fredoka/fredoka-latin.woff2
337681f6b85d3ea22d9dd48c593d32a3a2588755a76ad9e3a4c64d014db51db1  fredoka/fredoka-latin-ext.woff2
```
