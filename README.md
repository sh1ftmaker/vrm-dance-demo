# VRM dance demo

Two VRM characters dancing in the browser. Pick the dancer, the dance, the facial expression, the
background and the music; everything runs client-side with three.js and three-vrm.

**Live demo:** https://sh1ftmaker.github.io/vrm-dance-demo/

## What you can do

- **Character**: switch between the two bundled avatars, or drop your own `.vrm` on the page.
- **Hair**: Erza comes with two hair builds, fine strands or a sculpted solid shape.
- **Dance**: ten dances (Tripo motion presets, a MikuMikuDance motion, and motion capture from
  Bandai Namco Research and the CMU Graphics Lab). Drop a `.vmd`, `.fbx`, `.glb` or `.bvh` file to
  try another one.
- **Expression**: hold any expression the avatar has, at any strength. "Auto" just blinks.
- **Background**: seven procedural stages, from a neon stage to a snowfield under an aurora.
- **Music**: backing tracks generated in the browser at each dance's tempo, the original song for
  the WAVEFILE dance, or any audio file you drop in.

Nothing you open or drop is uploaded; files stay in your browser.

Keys: `Space` play/pause, `R` restart, `M` music, `E` next expression, `H` happy.

## Links to a scene

The address bar follows your choices, so a copied link reopens the same scene.

| Parameter | Meaning |
| --- | --- |
| `character` | id from `characters.json` |
| `hair` | hair style id of that character, e.g. `sculpted` |
| `dance` | id from `motion/manifest.json` |
| `stage` | `neon`, `studio`, `sakura`, `beach`, `synthwave`, `city`, `aurora` |
| `expression` | name of a VRM expression, e.g. `happy` |
| `vrm` | URL of another avatar to load instead of the bundled ones |
| `motion` | URL of a motion file to play instead of the bundled dances |
| `apose` | arm angle (degrees) of the A-pose a `.vmd` was made on, default 37 |
| `audioOffset` | seconds by which a dropped song leads the motion |

## Run it locally

It is a static site with no build step. Serve the folder with any web server, for example:

```bash
python3 -m http.server 8000
```

then open `http://localhost:8000/`.

## How it is put together

| File | Role |
| --- | --- |
| `index.html`, `main.js` | page, controls, frame loop |
| `retarget.js` | retargets FBX / GLB / BVH clips onto the VRM humanoid rig |
| `vmd.js` | MikuMikuDance `.vmd` reader, including leg IK |
| `stages.js` | the backgrounds (all procedural) |
| `music.js` | the generated backing tracks (Web Audio, no samples) |
| `characters.json` | the avatars in the menu |
| `motion/manifest.json` | the dances in the menu, with tempo and credits |
| `vendor/` | three.js r170, three-vrm, fflate |

To add a character, put the `.vrm` in `models/` and list it in `characters.json` (a character can
list several files under `hair` to get a Hair menu). To add a dance,
put the file in `motion/` and list it in `motion/manifest.json`.

## Credits and terms

- **Dances and song**: see [motion/SOURCES.md](motion/SOURCES.md) for the source and terms of every
  file. In short: the Bandai Namco Research clips are CC BY-NC 4.0, the WAVEFILE motion and song
  allow non-commercial use only, the CMU clips are free to use, and the two Tripo presets are
  output of the repository owner's Tripo account. Treat the `motion/` folder as
  **non-commercial**.
- **Libraries**: three.js, three-vrm and fflate are MIT licensed; their licence texts are in
  `vendor/`.
- **Character models** (`models/`): made by the repository owner. They are review builds: the
  metadata inside each file (author, licence, permissions) is a placeholder and does not grant any
  rights. No licence is given for the models here; please do not reuse or redistribute them.
- **Code** (`main.js`, `retarget.js`, `vmd.js`, `stages.js`, `music.js`, `index.html`): no licence
  has been chosen yet, so all rights are reserved for now.
