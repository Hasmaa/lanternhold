// Sound samples. Owner: ws/audio-sfx-mix.
// Every game sound is now synthesised by SfxBank (src/audio/sfx_bank.js), so no recorded samples are embedded (this file
// used to carry about 430 KB of base64 WAV). The table stays as the place for any future CC0 sample: an entry is
// name -> [data: URI, ...], and nothing reads it today.
'use strict';
globalThis.SFX_SAMPLES = {};
