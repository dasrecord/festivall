#!/usr/bin/env python3
"""Turn a folder of photos into black & white FESTIVALL branding.

Outputs, under --out (default: <input>_branded next to the input folder):
  post/      1080x1350 stills with the portrait post overlay
  story/     1080x1920 stills with the portrait story overlay
  triptych/  one folder per set: three 1080x1350 tiles, no overlay

Vision (scripts/detect-focus.swift) finds faces, attention saliency and burned-in text. The crop keeps
faces whole, favours the subject and avoids text already present in the source. Each format is graded
the same way: balanced tones, local contrast, fine grain and a light vignette.

Only the images in the folder are used (jpg, jpeg, png), searched recursively. Existing post/, story/
and triptych/ folders in --out are replaced on each run.
"""

# ── CONFIG ── fill in paths, or leave "" to be prompted (drag & drop). Command-line flags override these.
INPUT = ""          # folder of photos
OUTPUT = ""         # "" -> ask (Enter = <input>_branded)
OVERLAYS = ""       # folder containing portrait_post_overlay.png and portrait_story_overlay.png
POST_OVERLAY = ""   # post overlay PNG (overrides OVERLAYS)
STORY_OVERLAY = ""  # story overlay PNG (overrides OVERLAYS)
FORMATS = "post,story,triptych"
PRESET = ""  # "" = use STYLE below | elegant (conservative) | bold (aggressive) | experimental (random per image)

# ── STYLE ── 0 = off. Applied in this order: tone, clarity, sharpen, blur, tilt-shift, bloom, vignette, grain.
BRIGHTNESS = 0.0       # -1 darken … +1 lighten (midtones)
CONTRAST = 0.2         # S-curve strength, 0 flat … 1 punchy
SHADOWS = 0.0          # -1 crush … +1 lift
HIGHLIGHTS = 0.0       # -1 pull down … +1 push up
CLARITY = 0.18         # local contrast, 0 … ~0.6
SHARPEN = 60           # unsharp mask %, applied to upscaled sources only
BLUR = 0.0             # whole-frame blur radius in px (e.g. 2 soft, 8 dreamy, 20 abstract)
TILT_SHIFT = 0.0       # blur radius in px outside the focus band (e.g. 12)
TILT_FOCUS = 0.5       # focus band centre, 0 top … 1 bottom
TILT_BAND = 0.3        # sharp band height as a fraction of the frame
BLOOM = 0.0            # highlight glow strength, 0 … 1
BLOOM_RADIUS = 30      # glow spread in px
BLOOM_THRESHOLD = 0.7  # brightness where glow starts, 0 … 1
VIGNETTE = 0.22        # edge darkening, 0 … ~0.6
GRAIN = 2.5            # film grain strength (e.g. 6 gritty)
BOTTOM_FADE = 0.28     # dark fade behind the wordmark on post/story, 0 … ~0.6
# colour — output stays black & white unless SATURATION, SPLIT_TONE or CHROMATIC_ABERRATION is above 0
SATURATION = 0.0       # 0 B&W … 1 natural … 2 vivid
HUE_ROTATE = 0         # degrees -180 … 180; in B&W it acts like a colour filter (shifts which colours go light/dark)
WARMTH = 0.0           # -1 cool … +1 warm; also acts as a filter in B&W
SPLIT_TONE = 0.0       # 0 … 1 tints shadows and highlights with the colours below
SHADOW_TINT = "#203048"
HIGHLIGHT_TINT = "#f0d8b0"
MATTE = 0.0            # lifted, faded blacks, 0 … 1
CHROMATIC_ABERRATION = 0.0  # colour fringing toward the edges in px (e.g. 3)
# ─────────────

import argparse
import json
import shlex
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OVERLAYS = Path.home() / "PROJECTS/WEBSITES/festivall-content/overlays"
HELPER_SRC = ROOT / "scripts/detect-focus.swift"
HELPER_BIN = Path(tempfile.gettempdir()) / "detect-focus"
IMAGE_EXTS = {".jpg", ".jpeg", ".png"}

TILE_W, TILE_H = 1080, 1350
SIZES = {
    "post": (TILE_W, TILE_H),
    "story": (1080, 1920),
    "triptych": (TILE_W * 3, TILE_H),
}
OVERLAY_FILES = {"post": "portrait_post_overlay.png", "story": "portrait_story_overlay.png"}
TRIPTYCH_TILES = [("1_LEFT_post-third.jpg", 0), ("2_MIDDLE_post-second.jpg", 1), ("3_RIGHT_post-first.jpg", 2)]
TRIPTYCH_MIN_SOURCE_RATIO = 1.2  # triptych sources must be landscape
MAX_UPSCALE = 2.2  # reject sources that would need more enlargement than this

STYLE_KEYS = ["BRIGHTNESS", "CONTRAST", "SHADOWS", "HIGHLIGHTS", "CLARITY", "SHARPEN", "BLUR",
              "TILT_SHIFT", "TILT_FOCUS", "TILT_BAND", "BLOOM", "BLOOM_RADIUS", "BLOOM_THRESHOLD",
              "VIGNETTE", "GRAIN", "BOTTOM_FADE", "SATURATION", "HUE_ROTATE", "WARMTH", "SPLIT_TONE",
              "SHADOW_TINT", "HIGHLIGHT_TINT", "MATTE", "CHROMATIC_ABERRATION"]
# Presets override the STYLE block; keys left out keep their STYLE value.
PRESETS = {
    "elegant": dict(BRIGHTNESS=0.1, CONTRAST=0.12, SHADOWS=0.15, HIGHLIGHTS=-0.1, CLARITY=0.1, BLUR=0,
                    TILT_SHIFT=0, BLOOM=0.15, BLOOM_RADIUS=40, BLOOM_THRESHOLD=0.75, VIGNETTE=0.15,
                    GRAIN=1.5, BOTTOM_FADE=0.25),
    "bold": dict(BRIGHTNESS=-0.1, CONTRAST=0.6, SHADOWS=-0.5, HIGHLIGHTS=0.3, CLARITY=0.4, SHARPEN=90,
                  BLUR=0, TILT_SHIFT=0, BLOOM=0.25, BLOOM_RADIUS=25, BLOOM_THRESHOLD=0.8, VIGNETTE=0.4,
                  GRAIN=5, BOTTOM_FADE=0.35),
}
PRESET_ALIASES = {"conservative": "elegant", "aggressive": "bold", "random": "experimental"}
PRESET_CHOICES = ["elegant", "bold", "experimental", *PRESET_ALIASES]


def style_for(path, preset):
    """Style values for one source image. Experimental is random but repeatable per file."""
    st = {k: globals()[k] for k in STYLE_KEYS}
    preset = PRESET_ALIASES.get(preset, preset)
    if preset in PRESETS:
        st.update(PRESETS[preset])
    elif preset == "experimental":
        rng = np.random.default_rng(sum(map(ord, str(path))) * 7919)
        u = rng.uniform
        st.update(BRIGHTNESS=u(-0.5, 0.5), CONTRAST=u(0, 0.9), SHADOWS=u(-0.7, 0.5), HIGHLIGHTS=u(-0.4, 0.5),
                  CLARITY=u(0, 0.5), BLUR=float(rng.choice([0, 0, 0, 2, 6, 14])),
                  TILT_SHIFT=float(rng.choice([0, 0, 10, 18])), TILT_FOCUS=u(0.3, 0.7), TILT_BAND=u(0.15, 0.4),
                  BLOOM=u(0, 0.7), BLOOM_RADIUS=u(15, 60), BLOOM_THRESHOLD=u(0.55, 0.85),
                  VIGNETTE=u(0, 0.5), GRAIN=u(1, 8), HUE_ROTATE=u(-180, 180), WARMTH=u(-0.6, 0.6),
                  SATURATION=float(rng.choice([0, 0, 0, 0.4, 1.0])), MATTE=float(rng.choice([0, 0, 0.15, 0.35])),
                  SPLIT_TONE=float(rng.choice([0, 0, 0.25, 0.5])),
                  SHADOW_TINT="#%02x%02x%02x" % tuple(rng.integers(0, 120, 3)),
                  HIGHLIGHT_TINT="#%02x%02x%02x" % tuple(rng.integers(150, 256, 3)),
                  CHROMATIC_ABERRATION=float(rng.choice([0, 0, 0, 2, 5])))
    return st


def is_colour(st):
    return st["SATURATION"] > 0 or st["SPLIT_TONE"] > 0 or st["CHROMATIC_ABERRATION"] > 0


def hex_rgb(value):
    value = value.lstrip("#")
    return np.array([int(value[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def to_img(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGB")


def list_images(folder):
    return sorted(
        p for p in folder.rglob("*")
        if p.is_file() and not p.name.startswith("._") and p.suffix.lower() in IMAGE_EXTS
    )


def run_vision(paths, workers=6):
    if not HELPER_BIN.exists():
        subprocess.run(["swiftc", "-O", str(HELPER_SRC), "-o", str(HELPER_BIN)], check=True)
    chunks = [paths[i::workers] for i in range(workers)]

    def work(chunk):
        proc = subprocess.run([str(HELPER_BIN)], input="\n".join(chunk) + "\n",
                              capture_output=True, text=True)
        return [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]

    with ThreadPoolExecutor(workers) as ex:
        results = [r for part in ex.map(work, chunks) for r in part]
    return {r["path"]: r for r in results if "error" not in r}


def overlap(a, b):
    """Intersection area of two (x, y, w, h) boxes."""
    ix = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    return ix * iy


def choose_crop(info, img_w, img_h, aspect):
    """Pick the best window of the given width/height ratio. Returns (x0, y0, w, h, score) in pixels."""
    if img_w / img_h > aspect:  # wider than the target: slide a full-height window sideways
        axis, win = 0, img_h * aspect / img_w
        cw, ch = img_h * aspect, img_h
    else:  # taller than the target: slide a full-width window up or down
        axis, win = 1, img_w / aspect / img_h
        cw, ch = img_w, img_w / aspect
    faces = [f for f in info["faces"] if f[2] * f[3] > 0.0008]
    salient, texts = info["salient"], info["text"]

    def window(pos):
        return (pos, 0.0, win, 1.0) if axis == 0 else (0.0, pos, 1.0, win)

    best = None
    for pos in np.linspace(0, 1 - win, 60) if win < 0.999 else [0.0]:
        w = window(pos)
        score = 0.0
        for f in faces:
            area = f[2] * f[3]
            frac = overlap(w, f) / area
            if frac >= 0.999:
                score += 2.0 + area * 40
            elif frac > 0.02:
                score -= 3.0 * (1 - frac) * (1 + area * 100)
        for s in salient:
            score += 1.5 * overlap(w, s) / max(s[2] * s[3], 1e-6)
        pts = [f[axis] + f[axis + 2] / 2 for f in faces] or [s[axis] + s[axis + 2] / 2 for s in salient]
        if pts:
            c = (float(np.mean(pts)) - pos) / win
            score -= 0.6 * min(abs(c - 0.5), abs(c - 0.33), abs(c - 0.67))
        for t in texts:
            score -= 6.0 * overlap(w, t) / max(t[2] * t[3], 1e-6)
        if best is None or score > best[4]:
            best = (pos * img_w if axis == 0 else 0, pos * img_h if axis == 1 else 0, cw, ch, score)
    return best


def tone_map(rgb, st):
    """RGB uint8 array -> balanced float RGB array in 0..1 (grey unless colour settings are on)."""
    a = rgb.astype(np.float32) / 255.0
    if st["HUE_ROTATE"]:
        t = np.radians(st["HUE_ROTATE"])
        c, s = np.cos(t), np.sin(t)
        m = np.array([
            [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
            [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283],
            [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072],
        ], np.float32)
        a = np.clip(a @ m.T, 0, 1)
    if st["WARMTH"]:
        a = np.clip(a * np.array([1 + 0.15 * st["WARMTH"], 1, 1 - 0.15 * st["WARMTH"]], np.float32), 0, 1)
    lum = 0.36 * a[..., 0] + 0.52 * a[..., 1] + 0.12 * a[..., 2]
    lo, hi = np.percentile(lum, [0.5, 99.7])
    g = np.clip((lum - lo) / max(hi - lo, 0.15), 0, 1)
    # pull the median toward a mid-tone so dark and bright scenes sit evenly
    med = float(np.median(g))
    if 0.02 < med < 0.98:
        gamma = np.log(0.42) / np.log(med)
        g = g ** float(np.clip(gamma, 0.6, 1.6))
    g = g ** (2.0 ** -st["BRIGHTNESS"])
    g = g + st["CONTRAST"] * (g - 0.5) * (1 - np.abs(2 * g - 1))
    g = g + 0.25 * st["SHADOWS"] * (1 - g) ** 2 + 0.25 * st["HIGHLIGHTS"] * g ** 2
    g = np.clip(g, 0, 1)
    out = np.repeat(g[..., None], 3, axis=2)
    if st["SATURATION"]:
        gain = np.clip(g / (lum + 1e-3), 0, 3)[..., None]
        out = out + st["SATURATION"] * (a - lum[..., None]) * gain
    if st["SPLIT_TONE"]:
        w_sh, w_hi = ((1 - g) ** 2)[..., None], (g ** 2)[..., None]
        out = out + st["SPLIT_TONE"] * (w_sh * (hex_rgb(st["SHADOW_TINT"]) - 0.5)
                                         + w_hi * (hex_rgb(st["HIGHLIGHT_TINT"]) - 0.5))
    if st["MATTE"]:
        lift = 0.3 * st["MATTE"]
        out = lift + out * (1 - lift)
    return np.clip(out, 0, 1)


def local_contrast(img, amount):
    b = np.asarray(img.filter(ImageFilter.GaussianBlur(40)), np.float32)
    a = np.asarray(img, np.float32)
    return to_img(a + amount * (a - b))


def tilt_shift(img, st):
    h = img.height
    blurred = img.filter(ImageFilter.GaussianBlur(st["TILT_SHIFT"]))
    y = np.linspace(0, 1, h)[:, None, None]
    dist = np.clip(np.abs(y - st["TILT_FOCUS"]) - st["TILT_BAND"] / 2, 0, None)
    mask = np.clip(dist / 0.2, 0, 1)
    a, b = np.asarray(img, np.float32), np.asarray(blurred, np.float32)
    return to_img(a * (1 - mask) + b * mask)


def bloom(img, st):
    a = np.asarray(img, np.float32) / 255
    th = st["BLOOM_THRESHOLD"]
    hi = np.clip((a - th) / max(1 - th, 1e-3), 0, 1)
    glow = np.asarray(to_img(hi * 255).filter(ImageFilter.GaussianBlur(st["BLOOM_RADIUS"])), np.float32) / 255
    return to_img((1 - (1 - a) * (1 - st["BLOOM"] * glow)) * 255)


def chromatic_aberration(img, px):
    """Scale red out and blue in around the centre so fringes grow toward the edges."""
    w, h = img.size
    r, g, b = img.split()

    def scaled(ch, d):
        nw, nh = round(w + 2 * d), round(h + 2 * d * h / w)
        ch = ch.resize((nw, nh), Image.BICUBIC)
        x0, y0 = (nw - w) // 2, (nh - h) // 2
        return ch.crop((x0, y0, x0 + w, y0 + h))

    return Image.merge("RGB", (scaled(r, px), g, scaled(b, -px)))


def add_grain(img, seed, strength=2.5):
    rng = np.random.default_rng(seed)
    a = np.asarray(img, np.float32) + rng.normal(0, strength, (img.height, img.width, 1))
    return to_img(a)


def vignette(img, amount=0.22):
    w, h = img.size
    y, x = np.ogrid[:h, :w]
    d = ((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2
    mask = (1 - amount * np.clip(d - 0.35, 0, None))[..., None]
    return to_img(np.asarray(img, np.float32) * mask)


def sharpness(gray_small):
    a = np.asarray(gray_small, np.float32)
    lap = a[1:-1, 1:-1] * 4 - a[:-2, 1:-1] - a[2:, 1:-1] - a[1:-1, :-2] - a[1:-1, 2:]
    return float(lap.var())


def dhash(img, n=16):
    s = np.asarray(img.convert("L").resize((n + 1, n), Image.BILINEAR), np.int16)
    return (s[:, 1:] > s[:, :-1]).flatten()


def reject_reason(path, info):
    """Burned-in captions/handles, letterbox bars, or underexposed frames."""
    boxes = info["text"]
    if any(b[2] > 0.5 for b in boxes) or len(boxes) >= 3:
        return "text"
    with Image.open(path) as im:
        a = np.asarray(ImageOps.exif_transpose(im).convert("L").resize((135, 240)), np.float32) / 255
    rows, cols = a.mean(1), a.mean(0)
    if min(rows[:20].mean(), rows[-20:].mean(), cols[:10].mean(), cols[-10:].mean()) < 0.04:
        return "letterbox"
    if a.mean() < 0.22 or np.percentile(a, 90) < 0.35:
        return "dark"
    return None


def grade_candidate(path, info, fmt, st):
    """Crop and grade one source for one format. Returns metadata plus the graded L image, or None."""
    tw, th = SIZES[fmt]
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        iw, ih = im.size
        if fmt == "triptych" and iw / ih < TRIPTYCH_MIN_SOURCE_RATIO:
            return None
        x0, y0, cw, ch, score = choose_crop(info, iw, ih, tw / th)
        box = (x0 / iw, y0 / ih, cw / iw, ch / ih)
        whole_faces = sum(
            1 for f in info["faces"]
            if f[2] * f[3] > 0.0008 and overlap(box, f) / (f[2] * f[3]) > 0.999
        )
        im = im.crop((round(x0), round(y0), round(x0 + cw), round(y0 + ch)))
    scale = th / im.height
    if scale > MAX_UPSCALE:  # too little resolution to hold up
        return None
    im = im.resize((tw, th), Image.LANCZOS)

    small = im.convert("L").resize((tw // 4, th // 4), Image.BILINEAR)
    sa = np.asarray(small, np.float32) / 255
    sharp = sharpness(small)
    if sa.std() < 0.07 or np.percentile(sa, 99) < 0.2 or np.percentile(sa, 5) > 0.8:
        return None

    gray = tone_map(np.asarray(im), st)
    bw = local_contrast(to_img(gray * 255), st["CLARITY"])
    if scale > 1.2 and st["SHARPEN"]:
        bw = bw.filter(ImageFilter.UnsharpMask(radius=2, percent=int(st["SHARPEN"]), threshold=2))
    if st["BLUR"]:
        bw = bw.filter(ImageFilter.GaussianBlur(st["BLUR"]))
    if st["TILT_SHIFT"]:
        bw = tilt_shift(bw, st)
    if st["BLOOM"]:
        bw = bloom(bw, st)
    if st["CHROMATIC_ABERRATION"]:
        bw = chromatic_aberration(bw, st["CHROMATIC_ABERRATION"])
    if st["VIGNETTE"]:
        bw = vignette(bw, st["VIGNETTE"])
    if st["GRAIN"]:
        bw = add_grain(bw, seed=sum(map(ord, str(path))), strength=st["GRAIN"])
    if not is_colour(st):
        bw = bw.convert("L")
    return {"score": score, "sharp": sharp, "faces": whole_faces, "img": bw}


def finish(bw, overlay, fade):
    """Darken the bottom gently for wordmark legibility, then composite the overlay."""
    a = np.asarray(bw.convert("RGB"), np.float32)
    ramp = (np.linspace(0, 1, bw.height)[:, None] ** 2.2 * fade)[..., None]
    base = to_img(a * (1 - ramp)).convert("RGBA")
    base.alpha_composite(overlay)
    return base.convert(bw.mode)


def ask_path(label, default=None, want="dir"):
    """Prompt for a path; drag-and-drop from Finder pastes it quoted or backslash-escaped."""
    if not sys.stdin.isatty():
        if default is None:
            raise SystemExit(f"missing {label}")
        return default
    hint = f" [Enter = {default}]" if default is not None else ""
    while True:
        raw = input(f"{label} (drag & drop){hint}: ").strip()
        if not raw:
            if default is not None:
                return default
            continue
        try:
            parts = shlex.split(raw)
        except ValueError:
            parts = [raw]
        path = Path(" ".join(parts)).expanduser().resolve()
        if want == "dir" and path.exists() and not path.is_dir():
            print(f"  not a folder: {path}")
        elif want == "file" and not path.exists():
            print(f"  not found: {path}")
        elif want == "input" and not path.is_dir():
            print(f"  not a folder: {path}")
        else:
            return path


def cfg_path(value):
    return Path(value).expanduser() if value else None


def resolve_overlay(fmt, explicit, overlay_dir, dir_chosen):
    """Overlay file from the flag/config, else the overlays folder, else ask. A folder uses the default name."""
    path = explicit
    if path is None:
        guess = overlay_dir / OVERLAY_FILES[fmt]
        if dir_chosen and guess.is_file():
            return guess
        path = ask_path(f"{fmt} overlay PNG", guess if guess and guess.is_file() else None, want="file")
    path = path.expanduser().resolve()
    if path.is_dir():
        path = path / OVERLAY_FILES[fmt]
    if not path.is_file():
        raise SystemExit(f"overlay not found: {path}")
    return path


def load_overlay(fmt, path):
    overlay = Image.open(path).convert("RGBA")
    if overlay.size != SIZES[fmt]:
        raise SystemExit(f"{path} is {overlay.size}, expected {SIZES[fmt]}")
    return overlay


def unique_name(path, root):
    return "__".join(path.relative_to(root).with_suffix("").parts) + ".jpg"


def select_and_write(fmt, paths, vision, args, out_dir, tmp_dir, overlay):
    """Grade every source for one format, keep the best unique ones, and write them out."""
    tmp_fmt = tmp_dir / fmt
    tmp_fmt.mkdir()

    def work(p):
        try:
            key = str(p)
            st = style_for(key, args.preset)
            res = grade_candidate(key, vision[key], fmt, st)
            if not res:
                return None
            if not (res["faces"] > 0 or res["score"] >= args.min_score):
                return None
            if reject_reason(key, vision[key]):
                return None
            name = unique_name(p, args.input)
            res["img"].save(tmp_fmt / name, quality=95)
            res.pop("img")
            res.update(src=key, name=name, hash=dhash(Image.open(tmp_fmt / name)), style=st)
            return res
        except Exception as e:
            print(f"skip {p} ({fmt}): {e}", file=sys.stderr)
            return None

    with ThreadPoolExecutor(6) as ex:
        results = [r for r in ex.map(work, [p for p in paths if str(p) in vision]) if r]

    if not results:
        return []
    median_sharp = float(np.median([r["sharp"] for r in results]))
    crisp = [r for r in results if r["sharp"] >= args.rel_sharp * median_sharp]
    crisp.sort(key=lambda r: -(r["score"] + min(r["sharp"], 400) / 200))
    kept, hashes = [], []
    for r in crisp:
        if any(int((r["hash"] != h).sum()) < args.dedupe for h in hashes):
            continue
        hashes.append(r["hash"])
        kept.append(r)

    fmt_dir = out_dir / fmt
    fmt_dir.mkdir(parents=True)
    for i, r in enumerate(kept, 1):
        graded = Image.open(tmp_fmt / r["name"])
        if fmt == "triptych":
            set_dir = fmt_dir / f"T{i:02d}_{Path(r['name']).stem}"
            set_dir.mkdir()
            for tile_name, col in TRIPTYCH_TILES:
                tile = graded.crop((col * TILE_W, 0, (col + 1) * TILE_W, TILE_H))
                tile.save(set_dir / tile_name, quality=93)
            r["output"] = str(set_dir.relative_to(out_dir))
        else:
            finish(graded, overlay, r["style"]["BOTTOM_FADE"]).save(fmt_dir / r["name"], quality=93)
            r["output"] = str((fmt_dir / r["name"]).relative_to(out_dir))
    return kept


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", type=Path, nargs="?", help="folder of photos (searched recursively); prompts if omitted")
    ap.add_argument("--out", type=Path, help="output folder (default: <input>_branded beside the input)")
    ap.add_argument("--overlays", type=Path, help=f"folder with the overlay PNGs (default: {DEFAULT_OVERLAYS})")
    ap.add_argument("--post-overlay", type=Path, help="post overlay PNG (overrides --overlays)")
    ap.add_argument("--story-overlay", type=Path, help="story overlay PNG (overrides --overlays)")
    ap.add_argument("--formats", default=FORMATS,
                    help="comma-separated subset of post,story,triptych")
    ap.add_argument("--preset", default=PRESET or None, choices=PRESET_CHOICES,
                    help="elegant/conservative, bold/aggressive, experimental/random (overrides STYLE)")
    ap.add_argument("--limit", type=int, default=0, help="only process N source images (testing)")
    ap.add_argument("--dedupe", type=int, default=40, help="min Hamming distance (of 256 bits)")
    ap.add_argument("--min-score", type=float, default=1.2)
    ap.add_argument("--rel-sharp", type=float, default=0.6,
                    help="drop images sharper-than-this fraction of the format's median sharpness")
    args = ap.parse_args()
    if args.preset and args.preset not in PRESET_CHOICES:
        raise SystemExit(f"unknown PRESET {args.preset!r}; use one of {', '.join(PRESET_CHOICES)}")

    formats = [f.strip() for f in args.formats.split(",") if f.strip()]
    unknown = set(formats) - set(SIZES)
    if unknown:
        raise SystemExit(f"unknown formats: {', '.join(sorted(unknown))}")

    args.input = args.input or cfg_path(INPUT) or ask_path("Input photos folder", want="input")
    args.input = args.input.expanduser().resolve()
    if not args.input.is_dir():
        raise SystemExit(f"not a folder: {args.input}")
    default_out = args.input.parent / f"{args.input.name}_branded"
    out_dir = (args.out or cfg_path(OUTPUT) or ask_path("Output folder", default_out)).expanduser().resolve()
    if out_dir == args.input or args.input in out_dir.parents:
        raise SystemExit("--out must not be the input folder or inside it")

    chosen_dir = args.overlays or cfg_path(OVERLAYS)
    overlay_dir = (chosen_dir or DEFAULT_OVERLAYS).expanduser().resolve()
    explicit = {"post": args.post_overlay or cfg_path(POST_OVERLAY),
                "story": args.story_overlay or cfg_path(STORY_OVERLAY)}
    overlay_paths = {f: resolve_overlay(f, explicit[f], overlay_dir, chosen_dir is not None)
                     for f in formats if f in OVERLAY_FILES}

    paths = list_images(args.input)
    if args.limit:
        paths = paths[: args.limit]
    print(f"{len(paths)} images in {args.input}", flush=True)
    if not paths:
        return

    vision = run_vision([str(p) for p in paths])
    print(f"Vision analysed {len(vision)}/{len(paths)}", flush=True)

    out_dir.mkdir(parents=True, exist_ok=True)
    for fmt in formats:
        shutil.rmtree(out_dir / fmt, ignore_errors=True)

    manifest = []
    with tempfile.TemporaryDirectory(prefix="festivall-bw-") as tmp:
        for fmt in formats:
            overlay = load_overlay(fmt, overlay_paths[fmt]) if fmt in OVERLAY_FILES else None
            kept = select_and_write(fmt, paths, vision, args, out_dir, Path(tmp), overlay)
            print(f"{fmt}: wrote {len(kept)}", flush=True)
            manifest += [{"format": fmt, "output": r["output"], "src": r["src"],
                          "score": round(r["score"], 2), "sharp": round(r["sharp"], 1),
                          "faces": r["faces"],
                          "style": {k: v if isinstance(v, str) else round(float(v), 3)
                                    for k, v in r["style"].items()}} for r in kept]

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(f"done: {len(manifest)} outputs in {out_dir}")


if __name__ == "__main__":
    main()
