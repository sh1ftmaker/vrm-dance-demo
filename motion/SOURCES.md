# Motion and music sources

What is in this folder, where it came from, and under which terms. Everything here may be used
**non-commercially**; several items forbid commercial use outright. Check the terms below before
reusing a file anywhere else.

`manifest.json` lists the dances shown in the viewer's menu, with the tempo used for the generated
music and the stage lights (`bpm`), an optional span cut from the file (`start` / `end`, seconds)
and the credit line shown on screen.

## Dances

| File | Menu title | Source | Terms |
| --- | --- | --- | --- |
| `dance_01.fbx` | Dance 01 (23.2 s) | Tripo Studio motion preset `preset:biped:dance_01`, retargeted by Tripo onto a Tripo rig and downloaded from the repository owner's Tripo account | Output of the owner's Tripo account; governed by Tripo's terms for that account |
| `dance_02.fbx` | Dance 02 (12.8 s) | Tripo Studio motion preset `preset:biped:dance_02`, same route | Same as above |
| `wavefile_v2.vmd` | WAVEFILE (93.6 s) | MikuMikuDance motion by hino, traced from a dance video by かんな＠むーみん. Copied from the three.js repository, tag `r170`, `examples/models/mmd/vmds/`. Author's distribution video: http://www.nicovideo.jp/watch/sm13147122 | The author's `readme_wavefile.txt` (kept here unchanged): modification and redistribution are free; use is at your own risk, within common sense and without causing trouble for the rights holders; commercial use requires contacting the author first |
| `bandai_namco_dance-short_normal_001.bvh` | Studio session A (seconds 9.5 to 62 of the file) | `dataset-1_dance-short_normal_001.bvh` from [Bandai-Namco-Research-Motiondataset-1](https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset), © Bandai Namco Research Inc. The file is unchanged apart from its name; the viewer trims and retargets it when it loads | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), full text in `bandai_namco_LICENSE.txt` |
| `bandai_namco_dance-long_normal_001.bvh` | Studio session B (156.5 s) | `dataset-1_dance-long_normal_001.bvh` from the same dataset, unchanged apart from its name | Same as above |
| `cmu_94_05_indian_dance.bvh` | Indian dance (42.3 s) | Clip 94_05 of the [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/), in the BVH conversion by Bruce Hahne (cgspeed.com), taken from https://github.com/una-dinosauria/cmu-mocap. **Changed here:** resampled from 120 to 30 frames per second and the T-pose at the start removed | "This data is free for use in research and commercial projects worldwide" (mocap.cs.cmu.edu); the BVH conversion adds no restrictions. See `cmu_READMEFIRST.txt` |
| `cmu_60_08_salsa.bvh` | Salsa (28.4 s) | CMU clip 60_08, same route and the same changes | Same as above |
| `cmu_55_02_lambada.bvh` | Lambada (18.1 s) | CMU clip 55_02, same route and the same changes | Same as above |
| `cmu_90_30_russian_dance.bvh` | Russian squat dance (7.0 s) | CMU clip 90_30, same route; resampled to 30 frames per second and cut to seconds 3.6 to 10.6 | Same as above |
| `cmu_05_06_modern_dance.bvh` | Modern dance (7.3 s) | CMU clip 05_06, same route and the same changes as 94_05 | Same as above |
| `vmd-selftest.vmd` | not in the menu | Generated for this demo. Not a dance: a few hand-written keys that exercise the MikuMikuDance loader. Open it with `?motion=motion/vmd-selftest.vmd` | Made here, no third-party content |

The CMU database asks for this acknowledgment: the data used in this project was obtained from
mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The Bandai Namco dataset is described in: Kobayashi et al., "Motion Capture Dataset for Practical
Use of AI-based Motion Editing and Stylization", arXiv:2306.08861.

## Music

| File | Used for | Source | Terms |
| --- | --- | --- | --- |
| `wavefile_short.mp3` | The WAVEFILE dance (the song starts 5.33 s into the motion) | "WAVEFILE / 初音ミク (Hatsune Miku) short ver." by ラマーズP (LamazeP). Copied from the three.js repository, tag `r170`, `examples/models/mmd/audios/` | Per the author's profile, quoted in `readme_wavefile_audio.txt`: free to use non-commercially; contact the author for commercial use |

All other music is synthesised in the browser by `music.js` while the dance plays. There are no
recordings and no samples.

## Adding your own motion

- Drop a `.vmd`, `.fbx`, `.glb` or `.bvh` file on the page, or use **Open…**. It joins the menu for
  that session only; nothing is uploaded or saved.
- Drop an audio file (`.mp3`, `.wav`, …) to play it in sync with the dance. `?audioOffset=<seconds>`
  shifts it when the song and the motion do not start together.
- To keep a motion in the menu, put the file in this folder and add it to `manifest.json`.
- `.vmd` notes: translations are scaled as if the motion had been made on a standard-proportioned
  MMD model, and the arms assume a 37 degree A-pose (`?apose=<degrees>` changes that).
- `.bvh` notes: the dancer is turned to face the viewer on average and centred on the stage, and a
  capture without finger joints gets relaxed hands.
