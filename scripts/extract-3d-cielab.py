#!/usr/bin/env python3
"""
Method A: Extracts exact 3D foreground CIELAB [L, a, b] color vectors from all 996
pre-rendered 3x2 close-up PNG sheets (masking out dark #161b24 background and the
Human male mannequin's bare skin/brown underwear for armor slots).
Writes visual.lab3d = [L, a, b] and visual.hex3d into public/data/expandedDb2Catalog.json.
"""
import json
import math
import os
import time
from PIL import Image

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
RUN_DIR = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_full_run'
INDEX_PATH = os.path.join(RUN_DIR, 'render_index.json')
SHEETS_DIR = os.path.join(RUN_DIR, 'sheets')

TILE_W = 420
TILE_H = 440
LABEL_H = 42
GRID_COLS = 3
BG_R, BG_G, BG_B = 22, 27, 36


def rgb_to_lab(r: float, g: float, b: float) -> tuple[float, float, float]:
    def lin(c: float) -> float:
        c = c / 255.0
        return ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92

    rl, gl, bl = lin(r), lin(g), lin(b)
    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883

    def f(t: float) -> float:
        return t ** (1.0 / 3.0) if t > 0.008856 else (7.787 * t) + (16.0 / 116.0)

    fx, fy, fz = f(x), f(y), f(z)
    L = 116.0 * fy - 16.0
    a = 500.0 * (fx - fy)
    b_val = 200.0 * (fy - fz)
    return (L, a, b_val)


def is_bg_pixel(r: int, g: int, b: int) -> bool:
    return abs(r - BG_R) + abs(g - BG_G) + abs(b - BG_B) < 34


def is_mannequin_skin_or_underwear(r: int, g: int, b: int) -> bool:
    # Human male mannequin skin: warm peach/tan (R > G > B, R in 115..235, G in 75..185, B in 50..145)
    if 115 <= r <= 238 and 72 <= g <= 188 and 45 <= b <= 145:
        if (r - g) >= 14 and (g - b) >= 12 and (r - b) <= 95:
            return True
    # Brown mannequin underwear: muted ochre-brown (R in 75..138, G in 52..104, B in 22..62)
    if 75 <= r <= 138 and 52 <= g <= 104 and 22 <= b <= 62:
        if (r - g) >= 15 and (g - b) >= 18 and (r - b) <= 82:
            return True
    return False


def extract_tile_lab(tile: Image.Image, is_weapon: bool) -> tuple[list[float], str] | None:
    # Downsample tile to 64x64 for fast, noise-free dominant color clustering
    small = tile.resize((64, 64), Image.Resampling.BILINEAR)
    px = list(small.get_flattened_data())
    bins: dict[tuple[int, int, int], list[int]] = {}
    kept = 0
    for (r, g, b) in px:
        if is_bg_pixel(r, g, b):
            continue
        if not is_weapon and is_mannequin_skin_or_underwear(r, g, b):
            continue
        # Quantize into 16x16x16 RGB buckets to find dominant foreground mode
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
        # Fallback without skin filter (e.g. tan leather armor that overlaps skin range)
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

    # Take weighted average of top 3 dominant foreground color buckets
    top_bins = sorted(bins.values(), key=lambda e: e[3], reverse=True)[:3]
    tot_w = sum(e[3] for e in top_bins)
    mr = sum(e[0] for e in top_bins) / tot_w
    mg = sum(e[1] for e in top_bins) / tot_w
    mb = sum(e[2] for e in top_bins) / tot_w
    L, a, b_val = rgb_to_lab(mr, mg, mb)
    hex_str = f'#{int(round(mr)):02x}{int(round(mg)):02x}{int(round(mb)):02x}'
    return ([round(L, 1), round(a, 1), round(b_val, 1)], hex_str)


def main():
    t0 = time.time()
    with open(CATALOG_PATH) as f:
        catalog = json.load(f)
    by_id = {it['id']: it for it in catalog}

    with open(INDEX_PATH) as f:
        idx = json.load(f)

    sheets = idx.get('sheets', {})
    dups = idx.get('duplicates', {})
    extracted = {}

    for sname, ids in sheets.items():
        path = os.path.join(SHEETS_DIR, sname)
        if not os.path.exists(path):
            continue
        sheet = Image.open(path).convert('RGB')
        for pos, iid in enumerate(ids):
            x0 = (pos % GRID_COLS) * TILE_W
            y0 = (pos // GRID_COLS) * TILE_H
            tile = sheet.crop((x0 + 4, y0 + 4, x0 + TILE_W - 4, y0 + TILE_H - LABEL_H - 4))
            it = by_id.get(iid)
            is_wpn = bool(it and it.get('slot') in ('mainHand', 'offHand'))
            res = extract_tile_lab(tile, is_wpn)
            if res:
                extracted[iid] = res

    # Propagate pHash duplicates
    for dup_str, orig_id in dups.items():
        dup_id = int(dup_str)
        if dup_id not in extracted and orig_id in extracted:
            extracted[dup_id] = extracted[orig_id]

    # Also compute CIELAB from existing visual.primaryHex for the 144 earlier close-up items
    updated_from_sheets = 0
    updated_from_hex = 0
    for it in catalog:
        v = it.setdefault('visual', {})
        res = extracted.get(it['id'])
        if res:
            v['lab3d'] = res[0]
            v['hex3d'] = res[1]
            updated_from_sheets += 1
        else:
            hx = (v.get('primaryHex') or '').strip().lstrip('#')
            if len(hx) == 6:
                try:
                    r, g, b = int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)
                    L, a, b_val = rgb_to_lab(r, g, b)
                    v['lab3d'] = [round(L, 1), round(a, 1), round(b_val, 1)]
                    v['hex3d'] = f'#{hx}'
                    updated_from_hex += 1
                except ValueError:
                    pass

    with open(CATALOG_PATH, 'w') as f:
        json.dump(catalog, f, separators=(',', ':'))

    print(
        f'Extracted 3D CIELAB colors for {updated_from_sheets} items from 996 PNG sheets '
        f'(+{updated_from_hex} fallback) in {time.time()-t0:.1f}s.',
        flush=True,
    )


if __name__ == '__main__':
    main()
