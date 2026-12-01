#!/usr/bin/env python3
"""Build well-balanced, portrait (9:16), black & white stills with the FESTIVALL wordmark.

Sources: JPGs plus frames sampled from MP4s. Vision (scripts/detect-focus.swift) finds faces,
attention saliency and burned-in text; the crop keeps faces whole, favors the subject and
avoids text already present in the source.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
SRC = Path("/Users/PD/.mounty/4TB_BACKUPS/FESTIVALL/REMIX")
OUT = Path.home() / "PROJECTS/WEBSITES/festivall-content/festivall"
FONT = ROOT / "public/fonts/Quasimoda-Light.otf"
HELPER_SRC = ROOT / "scripts/detect-focus.swift"
HELPER_BIN = Path(tempfile.gettempdir()) / "detect-focus"

W, H = 1080, 1920
ASPECT = W / H
FRAME_EVERY_S = 3.0


def list_sources():
    photos, videos = [], []
    for p in sorted(SRC.rglob("*")):
        if p.name.startswith("._") or not p.is_file():
            continue
        ext = p.suffix.lower()
        if ext in (".jpg", ".jpeg"):
            photos.append(p)
        elif ext == ".mp4":
            videos.append(p)
    return photos, videos


def extract_frames(video, frames_dir):
    """Grab one frame every FRAME_EVERY_S using fast seeks (the source drive is slow)."""
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
        capture_output=True, text=True)
    try:
        duration = float(probe.stdout.strip())
    except ValueError:
        return
    event = video.relative_to(SRC).parts[0]
    n, t = 1, FRAME_EVERY_S / 2
    while t < duration - 0.5:
        out = frames_dir / f"{event}__{video.stem}__{n:04d}.jpg"
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", str(video),
             "-frames:v", "1", "-q:v", "2", str(out)], check=False)
        n, t = n + 1, t + FRAME_EVERY_S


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


def choose_crop(info, img_w, img_h):
    """Pick the best 9:16 window. Returns (x0_px, y0_px, w_px, h_px, score)."""
    if img_w / img_h > ASPECT:  # wider than 9:16: slide a full-height window sideways
        axis, win = 0, img_h * ASPECT / img_w
        cw, ch = img_h * ASPECT, img_h
    else:  # taller than 9:16: slide a full-width window up/down
        axis, win = 1, img_w / ASPECT / img_h
        cw, ch = img_w, img_w / ASPECT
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


def tone_map(rgb):
    """RGB uint8 array -> balanced black & white float array in 0..1."""
    a = rgb.astype(np.float32) / 255.0
    g = 0.36 * a[..., 0] + 0.52 * a[..., 1] + 0.12 * a[..., 2]
    lo, hi = np.percentile(g, [0.5, 99.7])
    g = np.clip((g - lo) / max(hi - lo, 0.15), 0, 1)
    # pull the median toward a mid-tone so dark and bright scenes sit evenly
    med = float(np.median(g))
    if 0.02 < med < 0.98:
        gamma = np.log(0.42) / np.log(med)
        g = g ** float(np.clip(gamma, 0.6, 1.6))
    g = g + 0.2 * (g - 0.5) * (1 - np.abs(2 * g - 1))  # gentle S-curve
    return np.clip(g, 0, 1)


def local_contrast(img):
    b = np.asarray(img.filter(ImageFilter.GaussianBlur(40)), np.float32)
    a = np.asarray(img, np.float32)
    return Image.fromarray(np.clip(a + 0.18 * (a - b), 0, 255).astype(np.uint8))


def add_grain(img, seed, strength=2.5):
    rng = np.random.default_rng(seed)
    a = np.asarray(img, np.float32) + rng.normal(0, strength, (img.height, img.width))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def vignette(img, amount=0.22):
    w, h = img.size
    y, x = np.ogrid[:h, :w]
    d = ((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2
    mask = 1 - amount * np.clip(d - 0.35, 0, None)
    return Image.fromarray(np.clip(np.asarray(img, np.float32) * mask, 0, 255).astype(np.uint8))


def build_overlay():
    """Transparent 1080x1920 PNG: tracked FESTIVALL wordmark, bottom centre, with a soft shadow."""
    size, tracking = 44, 0.62
    font = ImageFont.truetype(str(FONT), size)
    text = "FESTIVALL"
    advances = [font.getlength(c) + size * tracking for c in text]
    total = sum(advances) - size * tracking
    x, y = (W - total) / 2, H - 250
    layer = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(layer)
    for c, adv in zip(text, advances):
        d.text((x, y), c, font=font, fill=255)
        x += adv
    shadow = layer.filter(ImageFilter.GaussianBlur(7)).point(lambda v: int(v * 0.55))
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.paste(Image.new("RGBA", (W, H), (0, 0, 0, 255)), mask=shadow)
    white = Image.new("RGBA", (W, H), (255, 255, 255, 255))
    white.putalpha(layer.point(lambda v: int(v * 0.95)))
    out.alpha_composite(white)
    return out


def dhash(img, n=16):
    s = np.asarray(img.convert("L").resize((n + 1, n), Image.BILINEAR), np.int16)
    return (s[:, 1:] > s[:, :-1]).flatten()


def sharpness(gray_small):
    a = np.asarray(gray_small, np.float32)
    lap = a[1:-1, 1:-1] * 4 - a[:-2, 1:-1] - a[2:, 1:-1] - a[1:-1, :-2] - a[1:-1, 2:]
    return float(lap.var())


def process(path, info):
    """Crop + grade one candidate. Returns (score, bw_image) or None if rejected."""
    with Image.open(path) as im:
        im = im.convert("RGB")
        iw, ih = im.size
        x0, y0, cw, ch, score = choose_crop(info, iw, ih)
        box = (x0 / iw, y0 / ih, cw / iw, ch / ih)
        whole_faces = sum(
            1 for f in info["faces"]
            if f[2] * f[3] > 0.0008 and overlap(box, f) / (f[2] * f[3]) > 0.999
        )
        im = im.crop((round(x0), round(y0), round(x0 + cw), round(y0 + ch)))
    scale = H / im.height
    if scale > 2.2:  # too little resolution to hold up at 1080x1920
        return None
    im = im.resize((W, H), Image.LANCZOS)

    small = im.convert("L").resize((270, 480), Image.BILINEAR)
    sa = np.asarray(small, np.float32) / 255
    sharp = sharpness(small)
    if sa.std() < 0.07 or np.percentile(sa, 99) < 0.2 or np.percentile(sa, 5) > 0.8:
        return None

    gray = tone_map(np.asarray(im))
    bw = local_contrast(Image.fromarray((gray * 255).astype(np.uint8), "L"))
    if scale > 1.2:
        bw = bw.filter(ImageFilter.UnsharpMask(radius=2, percent=60, threshold=2))
    bw = add_grain(vignette(bw), seed=sum(map(ord, str(path))))
    return {"score": score, "sharp": sharp, "faces": whole_faces, "img": bw}


def finish(bw, overlay):
    """Darken the bottom gently for wordmark legibility, then composite the overlay."""
    a = np.asarray(bw, np.float32)
    ramp = np.linspace(0, 1, H)[:, None] ** 2.2 * 0.28
    base = Image.fromarray((a * (1 - ramp)).astype(np.uint8)).convert("RGBA")
    base.alpha_composite(overlay)
    return base.convert("L")


def output_name(path):
    src = Path(path)
    if "__" in src.name:
        event, stem, idx = src.stem.split("__")[:3]
        return f"{event}_{stem}_{idx}.jpg"
    return "_".join(src.relative_to(SRC).with_suffix("").parts) + ".jpg"


def group_key(path):
    src = Path(path)
    return "__".join(src.name.split("__")[:2]) if "__" in src.name else str(src.parent)


def reject_reason(path, info):
    """Burned-in captions/handles, letterbox bars, or underexposed frames."""
    boxes = info["text"]
    if any(b[2] > 0.5 for b in boxes) or len(boxes) >= 3:
        return "text"
    a = np.asarray(Image.open(path).convert("L").resize((135, 240)), np.float32) / 255
    rows, cols = a.mean(1), a.mean(0)
    if min(rows[:20].mean(), rows[-20:].mean(), cols[:10].mean(), cols[-10:].mean()) < 0.04:
        return "letterbox"
    if a.mean() < 0.22 or np.percentile(a, 90) < 0.35:
        return "dark"
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0, help="only process N sources (testing)")
    ap.add_argument("--dedupe", type=int, default=40, help="min Hamming distance (of 256 bits)")
    ap.add_argument("--min-score", type=float, default=1.2)
    ap.add_argument("--rel-sharp", type=float, default=0.6,
                    help="drop frames sharper-than-this fraction of their video/folder median")
    args = ap.parse_args()

    stills, clean = OUT / "stills", OUT / "stills_clean"
    for d in (stills, clean):
        d.mkdir(parents=True, exist_ok=True)

    photos, videos = list_sources()
    if args.limit:
        photos, videos = photos[: args.limit], videos[: max(1, args.limit // 5)]
    print(f"{len(photos)} photos, {len(videos)} videos", flush=True)

    overlay = build_overlay()
    overlay.save(OUT / "festivall-wordmark-overlay.png")

    with tempfile.TemporaryDirectory(prefix="festivall-frames-") as tmp:
        frames_dir = Path(tmp)
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda v: extract_frames(v, frames_dir), videos))
        frames = sorted(frames_dir.glob("*.jpg"))
        print(f"{len(frames)} video frames extracted", flush=True)

        candidates = [str(p) for p in photos] + [str(p) for p in frames]
        vision = run_vision(candidates)
        print(f"Vision analysed {len(vision)}/{len(candidates)}", flush=True)

        def work(p):
            try:
                res = process(p, vision[p])
                if not res:
                    return None
                interesting = res["faces"] > 0 or res["score"] >= args.min_score
                if not interesting:
                    return None
                name = output_name(p)
                img = res.pop("img")
                res.update(src=p, name=name, hash=dhash(img))
                img.save(clean / name, quality=93)
                finish(img, overlay).save(stills / name, quality=93)
                return res
            except Exception as e:
                print("skip", p, e, file=sys.stderr)
                return None

        results = []
        with ThreadPoolExecutor(6) as ex:
            for i, res in enumerate(ex.map(work, [c for c in candidates if c in vision])):
                if res:
                    results.append(res)
                if i % 250 == 0:
                    print(f"  processed {i}", flush=True)

    # Drop soft frames relative to their own video/folder, then near-duplicates (best score wins).
    groups = {}
    for r in results:
        groups.setdefault(group_key(r["src"]), []).append(r["sharp"])
    medians = {k: float(np.median(v)) for k, v in groups.items()}
    crisp = [r for r in results if r["sharp"] >= args.rel_sharp * medians[group_key(r["src"])]]
    crisp.sort(key=lambda r: -(r["score"] + min(r["sharp"], 400) / 200))
    kept, hashes = [], []
    for r in crisp:
        if any(int((r["hash"] != h).sum()) < args.dedupe for h in hashes):
            continue
        hashes.append(r["hash"])
        kept.append(r)
    # Final check on the graded stills: accurate OCR is too slow to run on every candidate.
    paths = [str(clean / r["name"]) for r in kept]
    vis = run_vision(paths)
    kept = [r for r, q in zip(kept, paths) if q in vis and not reject_reason(q, vis[q])]
    keep_names = {r["name"] for r in kept}
    for r in results:
        if r["name"] not in keep_names:
            (clean / r["name"]).unlink(missing_ok=True)
            (stills / r["name"]).unlink(missing_ok=True)
    manifest = [{"name": r["name"], "src": r["src"], "score": round(r["score"], 2),
                 "sharp": round(r["sharp"], 1), "faces": r["faces"]} for r in kept]
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(f"{len(results)} passed interest, {len(kept)} kept after sharpness + dedupe")
    print(f"wrote {len(kept)} stills to {stills}")


if __name__ == "__main__":
    main()
