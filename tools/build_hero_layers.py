"""Builds the two-layer hero images so the NAF CLUB lettering can sit *inside* the photo.

For each photo we produce:
  hero_<name>_bg.webp  the whole photo, sky colour-graded to a natural blue and extended upward
  hero_<name>_fg.webp  the same graded pixels, with everything behind the building made transparent

Because both layers come from the same graded pixels, the cut edge is invisible: wherever the
foreground is soft or imperfect, the identical background pixel shows through.

Inputs (in tools/masks/):
  <name>_sky.png    white = sky (what gets colour-graded)
  <name>_fg.png     white = foreground that sits in front of the lettering
Run:  python tools/build_hero_layers.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(r"C:\Users\new\Downloads\edited\edited")
MASKS = ROOT / "tools" / "masks"
OUT = ROOT / "images"

TOP = np.array([38, 98, 205], np.float32)       # sky at the top of the frame
HORIZON = np.array([150, 205, 238], np.float32)  # sky near the horizon
GLOW_PX = 5                                      # how far past the sky edge the grade reaches

JOBS = [
    # name, source file, rows of sky to add on top, keep rows [0:crop] of the original (None = all)
    ("front", "front_view.jpg", 380, 930),
    ("aerial", "aerial_shoot.png", 320, None),
]


def load_mask(path, size):
    m = Image.open(path).convert("L").resize(size, Image.LANCZOS)
    return np.asarray(m).astype(np.float32) / 255


def build(name, src, extend, crop):
    im = Image.open(SRC / src).convert("RGB")
    im.thumbnail((1920, 1920), Image.LANCZOS)
    W, H = im.size
    a = np.asarray(im).astype(np.float32)
    sky = load_mask(MASKS / f"{name}_sky.png", (W, H))
    fg = load_mask(MASKS / f"{name}_fg.png", (W, H))

    # where the sky ends (lowest sky row in the middle 80% of the frame) -> horizon of the gradient
    rows = np.nonzero(sky[:, int(W * .1):int(W * .9)].max(1) > .5)[0]
    sky_bottom = int(rows.max()) if len(rows) else int(H * .3)
    total = extend + H
    t = np.clip((np.arange(total) / (extend + sky_bottom)), 0, 1) ** .85
    grad = TOP[None, :] * (1 - t[:, None]) + HORIZON[None, :] * t[:, None]   # (total, 3)

    # grade the real sky toward the gradient but keep its own texture (haze, clouds)
    lum = a @ np.array([.299, .587, .114], np.float32)
    detail = lum - ndimage.gaussian_filter(lum, 18)
    target = grad[extend:][:, None, :] + detail[..., None] * .55
    # reach a few px past the sky edge: the source photo has a pale HDR glow hugging roofs and trees
    reach = ndimage.binary_dilation(sky > .5, iterations=GLOW_PX).astype(np.float32)
    w = np.maximum(ndimage.gaussian_filter(reach, 1.6), sky)[..., None]
    graded = a * (1 - w) + target * w

    # synthesise the extra sky above the photo, with faint noise so it never bands
    rng = np.random.default_rng(7)
    ext = np.repeat(grad[:extend][:, None, :], W, 1) + rng.normal(0, 1.2, (extend, W, 1))
    # fade the photo's own sky texture in over its first rows so the join with the synthetic sky is invisible
    ramp = np.clip(np.arange(H) / 40, 0, 1)[:, None, None]
    flat = np.repeat(grad[extend:][:, None, :], W, 1)
    graded = graded * (1 - w * (1 - ramp)) + flat * (w * (1 - ramp))
    canvas = np.clip(np.concatenate([ext, graded], 0), 0, 255).astype(np.uint8)

    alpha = np.concatenate([np.zeros((extend, W), np.float32), fg], 0)
    if crop:
        keep = extend + crop
        canvas, alpha = canvas[:keep], alpha[:keep]

    bg = Image.fromarray(canvas, "RGB")
    bg.save(OUT / f"hero_{name}_bg.webp", "WEBP", quality=86)
    fga = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7))
    fgi = bg.copy(); fgi.putalpha(fga)
    fgi.save(OUT / f"hero_{name}_fg.webp", "WEBP", quality=88)
    print(name, "->", bg.size, "sky bottom row", sky_bottom + extend)


if __name__ == "__main__":
    for job in JOBS:
        build(*job)
