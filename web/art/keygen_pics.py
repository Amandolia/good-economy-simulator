"""keygen_pics.py: builds the 480x460 64-colour dithered splash pictures for keygen.exe.

Source artwork lives in art/keygen_src/:
  - Six full-bleed 90s/Y2K anime scenes (cyber, shibuya, mecha, goth, racer, witch) covering
    cyberpunk, street DJ, mecha hangar, dark fantasy, midnight street racing, and PC-98 RPG styles.
  - Classic synthwave/beach panels from Drew's original keygen mock-ups (poses.webp, blue/blonde/pink.webp).
For each entry in PICS this script:
  1. crops the panel (or centre-crops a square source to 480:460 so nothing stretches);
  2. resizes it to 480x460 with Lanczos filtering;
  3. quantizes it to 64 colours with Floyd-Steinberg dithering for the late-90s 256-colour PCX/BMP look.
Run from web/:  python3 art/keygen_pics.py   (writes into src/assets/keygen/)
The older hand-coded drawings are still in art/keygen_art.py; the keygen no longer loads what that writes.
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
OUT = HERE.parent / 'src' / 'assets' / 'keygen'
W, H = 480, 460
# name of the output PNG -> (source stem in art/keygen_src/, crop box or None for full-bleed centre crop)
PICS = {
    'cyber': ('cyber', None),
    'shibuya': ('shibuya', None),
    'mecha': ('mecha', None),
    'goth': ('goth', None),
    'racer': ('racer', None),
    'witch': ('witch', None),
    'neon': ('poses', (624, 145, 887, 390)),
    'surf': ('poses', (47, 144, 313, 387)),
}


def fit_box(w, h):
    """Returns a centred crop box matching the W:H aspect ratio, nudged slightly upward to keep heads framed."""
    target = W / H
    if w / h > target:
        nw = round(h * target)
        left = (w - nw) // 2
        return (left, 0, left + nw, h)
    nh = round(w / target)
    top = max(0, (h - nh) // 3)
    return (0, top, w, top + nh)


def make(source, box):
    """Cuts or centre-crops one source picture and returns it as a 64-colour 480x460 dithered image."""
    im = Image.open(HERE / 'keygen_src' / f'{source}.webp').convert('RGB')
    crop = im.crop(box if box is not None else fit_box(*im.size))
    return crop.resize((W, H), Image.LANCZOS).quantize(64, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG)


if __name__ == '__main__':
    for name, spec in PICS.items():
        make(*spec).save(OUT / f'{name}.png', optimize=True)
        print('wrote', name)
