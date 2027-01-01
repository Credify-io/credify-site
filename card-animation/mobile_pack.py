"""Build the phone sequence and the desktop fallback. Run after web.py."""
import json, os, subprocess
from pathlib import Path
from PIL import Image
from io import BytesIO
from struct import pack

root = Path(__file__).resolve().parents[1] / 'assets/card-film'
sets = json.loads((root / 'manifest.json').read_text())['sets']
track = json.loads((root / 'track.json').read_text())

def sample(frames):
    selected = [frames[0]]
    for i, f in enumerate(frames[1:], 1):
        # Parts that leave a board need more samples than rigid layers.
        if 382 <= f <= 431:
            # Keep both edge-on crossings and the fast specular sweeps dense.
            limit = 0.85 if 391 <= f <= 401 or 417 <= f <= 427 else 1.35
        elif 96 <= f <= 188 or 244 <= f <= 356:
            limit = 2.5
        elif 211 <= f < 244:
            limit = 4
        elif f > 356:
            limit = 3
        else:
            limit = 6
        if f - selected[-1] > limit and frames[i - 1] != selected[-1]:
            selected.append(frames[i-1])
    return selected + [frames[-1]]

# Use original Blender masters for the phone pass. Avoid a second WebP
# compression of the fine engraved borders. Keep the two faces full size.
masters = Path(os.environ.get('CARD_MASTERS', root.parents[2] / 'card-animation-renders' / 'first'))

def webp(label, width, quality, stack=False):
    args = ['cwebp', '-quiet', '-m', '5', '-q', str(quality)]
    if stack:
        # No card or component crosses this area in the separated poses.
        # Keep native pixel density while omitting black side margins.
        args.extend(['-crop', '240', '0', '1440', '1080'])
        width = width * 3 // 4
    if width != 1920:
        args.extend(['-resize', str(width), '0'])
    return subprocess.check_output([*args, str(masters / (label + '.png')), '-o', '-'])

def encode(folder, f, width, quality):
    label = f'{f:04d}' if isinstance(f,int) else f'{f:07.2f}'
    if folder.name == 'phone':
        if f in (1, 450):
            width, quality = 1920, 92
        elif f == 409:
            width, quality = 1280, 86
        elif 380 <= f <= 431 and width > 320:
            width = 544  # fast turn uses the tracked high-resolution faces
        return webp('frame-' + label, width, quality, 80 <= f <= 355)
    src = folder / f'frame-{label}.webp'
    if f in (1,450):
        return src.read_bytes()
    buf = BytesIO()
    with Image.open(src) as source:
        source.resize((width, width * 9 // 16), Image.Resampling.LANCZOS).save(
            buf, 'WEBP', quality=quality, method=5)
    return buf.getvalue()

def build(name, filename, passes):
    folder = root / name
    frames = sample(sets[name]['list'])
    if name == 'phone':
        # Keep every rendered phone pose while components move independently.
        frames = sorted(set(frames).union(f for f in sets[name]['list'] if 80 <= f <= 355))
    data = bytearray()
    offsets = [0]
    for i, (width, quality) in enumerate(passes):
        for f in (frames if i == 0 else frames[1:-1]):
            data.extend(encode(folder, f, width, quality))
            offsets.append(len(data))
    meta = dict(list=frames, offsets=offsets, boxes=track['boxes'],
                frames={str(f): track['frames'][str(f)] for f in frames})
    if name == 'phone':
        meta['sweep'] = []
        for label in sets[name]['sweep']:
            output = 'hd-' + label
            (folder / (output + '.webp')).write_bytes(webp(label, 1920, 89))
            meta['sweep'].append(output)
    header = json.dumps(meta,separators=(',',':')).encode()
    (folder / filename).write_bytes(pack('<I',len(header))+header+data)
    print(name, len(frames), 'poses, playable after', 4+len(header)+offsets[len(frames)],
          'bytes, total', 4+len(header)+len(data))

# The small pass covers the entire motion first. On desktop, the existing
# full-resolution image loader supplies the detail pass as frames arrive.
build('phone', 'swipe-v6.bin', [(320, 58), (640, 84)])
if not os.environ.get('PHONE_ONLY'):
    build('desktop', 'preview-v2.bin', [(672, 74)])
