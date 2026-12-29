#!/usr/bin/env python3
"""
Extracts 3-color CIELAB palette fingerprints (visual.palette3d: [[L, a, b, weight], ...])
AND compact 84x84 JPEG thumbnails (server/data/thumbs/{id}.jpg) for all 6,190 items
from the 996 pre-rendered 3x2 close-up sheets in vision_full_run/sheets/.
"""

import json
import os
import shutil
import time
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = REPO_ROOT / "public" / "data" / "expandedDb2Catalog.json"
THUMBS_DIR = REPO_ROOT / "server" / "data" / "thumbs"
VISION_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_full_run"
)
INDEX_PATH = VISION_DIR / "render_index.json"
SHEETS_DIR = VISION_DIR / "sheets"

TILE_W = 420
TILE_H = 440
LABEL_H = 38
GRID_COLS = 3


def rgb_to_lab(r: float, g: float, b: float) -> tuple[float, float, float]:
    def lin(c: float) -> float:
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    rl, gl, bl = lin(r), lin(g), lin(b)
    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > 0.008856 else (7.787 * t) + (16.0 / 116.0)

    fx, fy, fz = f(x), f(y), f(z)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def is_bg_pixel(r: int, g: int, b: int) -> bool:
    if abs(r - 12) <= 18 and abs(g - 17) <= 18 and abs(b - 28) <= 22:
        return True
    if r < 14 and g < 16 and b < 22:
        return True
    return False


def is_mannequin_skin_or_underwear(r: int, g: int, b: int) -> bool:
    if r > 120 and g > 80 and b > 55 and (r - g) >= 14 and (g - b) >= 8 and r < 235:
        return True
    return False


def extract_tile_palette(tile: Image.Image, is_weapon: bool) -> list[list[float]] | None:
    small = tile.resize((48, 48), Image.Resampling.BILINEAR)
    px = list(small.get_flattened_data())
    bins: dict[tuple[int, int, int], list[int]] = {}
    kept = 0
    for (r, g, b) in px:
        if is_bg_pixel(r, g, b):
            continue
        if not is_weapon and is_mannequin_skin_or_underwear(r, g, b):
            continue
        key = (r >> 4, g >> 4, b >> 4)
        entry = bins.get(key)
        if entry is None:
            bins[key] = [r, g, b, 1]
        else:
            entry[0] += r
            entry[1] += g
            entry[2] += b
            entry[3] += 1
        kept += 1

    if kept < 12 or not bins:
        for (r, g, b) in px:
            if is_bg_pixel(r, g, b):
                continue
            key = (r >> 4, g >> 4, b >> 4)
            entry = bins.get(key)
            if entry is None:
                bins[key] = [r, g, b, 1]
            else:
                entry[0] += r
                entry[1] += g
                entry[2] += b
                entry[3] += 1
            kept += 1

    if not bins:
        return None

    # Sort quantized RGB buckets by frequency and merge close CIELAB buckets into up to 3 distinct palette clusters
    sorted_bins = sorted(bins.values(), key=lambda e: e[3], reverse=True)
    clusters: list[list[float]] = []  # [sumL, sumA, sumB, count]
    for e in sorted_bins[:18]:
        cnt = e[3]
        L, a, b_val = rgb_to_lab(e[0] / cnt, e[1] / cnt, e[2] / cnt)
        merged = False
        for c in clusters:
            cL, cA, cB, cN = c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3]
            d = ((L - cL) ** 2 + (a - cA) ** 2 + (b_val - cB) ** 2) ** 0.5
            if d < 18.0:
                c[0] += L * cnt
                c[1] += a * cnt
                c[2] += b_val * cnt
                c[3] += cnt
                merged = True
                break
        if not merged and len(clusters) < 3:
            clusters.append([L * cnt, a * cnt, b_val * cnt, float(cnt)])

    tot = sum(c[3] for c in clusters)
    if tot <= 0:
        return None
    clusters.sort(key=lambda c: c[3], reverse=True)
    return [
        [round(c[0] / c[3], 1), round(c[1] / c[3], 1), round(c[2] / c[3], 1), round(c[3] / tot, 3)]
        for c in clusters
    ]


def hex_to_lab(hex_str: str) -> list[float]:
    h = (hex_str or "").lstrip("#")
    if len(h) != 6:
        return [35.0, 0.0, 0.0]
    L, a, b_val = rgb_to_lab(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
    return [round(L, 1), round(a, 1), round(b_val, 1)]


def main():
    t0 = time.time()
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    by_id = {int(it["id"]): it for it in catalog}
    idx = json.loads(INDEX_PATH.read_text(encoding="utf-8"))

    sheets = idx.get("sheets", {})
    dups = idx.get("duplicates", {})
    extracted: dict[int, list[list[float]]] = {}
    thumbs_written = 0

    for sname, ids in sheets.items():
        path = SHEETS_DIR / sname
        if not path.exists():
            continue
        sheet = Image.open(path).convert("RGB")
        for pos, iid in enumerate(ids):
            x0 = (pos % GRID_COLS) * TILE_W
            y0 = (pos // GRID_COLS) * TILE_H
            tile = sheet.crop((x0 + 4, y0 + 4, x0 + TILE_W - 4, y0 + TILE_H - LABEL_H - 4))
            it = by_id.get(iid)
            is_wpn = bool(it and it.get("slot") in ("mainHand", "offHand"))
            pal = extract_tile_palette(tile, is_wpn)
            if pal:
                extracted[iid] = pal

            thumb_path = THUMBS_DIR / f"{iid}.jpg"
            if not thumb_path.exists():
                thumb = tile.resize((84, 84), Image.Resampling.BILINEAR)
                thumb.save(thumb_path, format="JPEG", quality=65, optimize=True)
                thumbs_written += 1

    # Propagate pHash duplicates (both palette and thumbnail)
    for dup_str, orig_id in dups.items():
        dup_id = int(dup_str)
        if dup_id not in extracted and orig_id in extracted:
            extracted[dup_id] = extracted[orig_id]
        src_thumb = THUMBS_DIR / f"{orig_id}.jpg"
        dst_thumb = THUMBS_DIR / f"{dup_id}.jpg"
        if src_thumb.exists() and not dst_thumb.exists():
            shutil.copyfile(src_thumb, dst_thumb)
            thumbs_written += 1

    from_sheets = 0
    fallback = 0
    for it in catalog:
        v = it.setdefault("visual", {})
        pal = extracted.get(int(it["id"]))
        if pal:
            v["palette3d"] = pal
            from_sheets += 1
        else:
            l1 = v.get("lab3d") or hex_to_lab(v.get("primaryHex", "#444854"))
            l2 = hex_to_lab(v.get("secondaryHex", "#2c303a"))
            v["palette3d"] = [
                [round(float(l1[0]), 1), round(float(l1[1]), 1), round(float(l1[2]), 1), 0.7],
                [round(float(l2[0]), 1), round(float(l2[1]), 1), round(float(l2[2]), 1), 0.3],
            ]
            fallback += 1

    CATALOG_PATH.write_text(json.dumps(catalog, separators=(",", ":")), encoding="utf-8")
    dt = time.time() - t0
    print(
        f"Extracted 3-color CIELAB palettes for {from_sheets} items (+{fallback} fallback) "
        f"and wrote {thumbs_written} 84x84 thumbnails in {dt:.1f}s."
    )


if __name__ == "__main__":
    main()
