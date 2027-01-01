# Card film

A 450-frame Blender shot (15 s at 30 fps) that the home page scrubs with the scroll position.

| File | Does |
| --- | --- |
| `config.py` | Every setting: card size, render passes, timing of layers, tilt, spin and camera, phone framing |
| `art_from_reference.py` | Flattens the front/back JPEGs into engraving masks and height maps |
| `layout.py` | The 274 loose parts: where they sit, where they fly, when they move. Writes `registry.json` and the board artwork |
| `parts.py`, `materials.py`, `build.py` | Geometry, metals, lights, animation. Writes `credify-card.blend` |
| `check.py` | Confirms every part is seated when shut and lists parts that touch in flight |
| `render.py` | Renders a pass. Skips finished frames, so it can be stopped and restarted |
| `web.py` | Masters to AVIF + WebP + `assets/card-film/manifest.json` |

Masters, textures and the .blend file live beside the site in `card-animation-renders/`, not in this repository.

## Rebuild everything

Needs Blender 5.3, `rsvg-convert`, ImageMagick, `cwebp` and `avifenc`, plus Python with numpy, pillow and scipy.

```bash
cd card-animation
python art_from_reference.py && python layout.py
blender -b --factory-startup -P build.py
B=../../card-animation-renders/credify-card.blend
blender -b $B -P check.py
blender -b $B -P motion.py                   # how far things move per frame
blender -b $B -P render.py -- first          # 1080p, all 450 frames
blender -b $B -P render.py -- first between  # extra frames where parts move fast
blender -b $B -P track.py                    # where the five layers are in every frame
blender -b $B -P render.py -- first sweep    # moving highlight for the floating start and end
python web.py first
python mobile_pack.py                      # rebuild both progressive animation bundles
```

Sharper version later: use the passes `final` (1440p, all 450 frames), set the width in `web.py`, then `python web.py final`. The page reads the manifest, so no code changes.
Look at single frames first: `render.py -- test 200` or `render.py -- test test` (the 19 check frames).

## How it stays smooth

Desktop starts with a compact preview of the full motion, then swaps in 1080p pairs as they become available. Phones stream a small pass followed by a detail pass. Both layouts share a speed curve for separation, reassembly and the final rotation. Extra samples cover the flying components and both edge-on views. A separate reference for each face softens the reflections as the card turns. The phone pack reads the original 1080p Blender frames from `card-animation-renders/first` or `CARD_MASTERS` to retain the fine metal edges. Run `python mobile_pack.py` after regenerating the web frames. Copy the four `hd-sweep-*.webp` highlights alongside the phone pack and version the bundle URLs in `index.html` with the new assets.

On touch screens, frames 80–355 use every available phone render of the separating and returning parts. The mobile bundle omits the unused horizontal margins in these frames. Both renderers place the 4:3 textures back in the center of the 16:9 canvas. If the camera framing changes, check that the outer eighths of the frames remain clear before exporting. The five layers follow a symmetric filter on the shared scroll timeline, so changing direction does not add a second delay.

`js/card-film-warp.js` draws every moment between two pictures: `track.json` gives the exact place of each layer, so the two nearest pictures are shifted there and mixed. Re-run `motion.py` and `track.py` whenever timing or camera change, and **render all frames again** (`FORCE=1`): a few old frames with another camera make the card shake.

Try a new set first with `OUT=/some/folder python web.py first`, then copy it over with `manifest.json` last.

## Change things

- **Timing or camera:** the frame-keyed tables in `config.py`, then `build.py` and `render.py`.
- **Scroll length:** `--screens` on `.card-film` in `styles/credify.css` (2.8 on both layouts, including the pinned viewport). `FOLLOW` in `js/card-film.js` sets how softly the film follows the scroll, `ZOOM` how large the card is.
- **Float and pointer strength:** `tick()` in `js/card-film.js`.
- **Memory and preloading:** the constants at the top of `js/card-film-frames.js`.
- **Different card artwork:** save `<name>-front-mask.png`, `-front-height.png`, `-chip-…`, `-back-…` in the textures folder, set `CARD_ARTWORK=<name>`, rebuild, re-render, and replace `assets/card-film/card-front.webp` and `card-back.webp`.

## Known approximation

A real card is about 1.3 mm thick, so real chips would not fit. In the last two millimetres before the stack shuts, parts flatten to the space left. The layer above already hides them by then.
