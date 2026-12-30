#!/usr/bin/env python3
"""
Upgrades server/data/thumbs.bin and server/data/thumbsIndex.json from 84x84 -> 192x192
(~5.2x more pixels!) across all 8,009 current catalog items using our existing high-res renders:
  1. 418x396 crops from vision_full_run/sheets/sheet_*.png (+ canonical deduplication via render_index.json)
  2. 512x512 renders from quick_win_512/renders_512/*.jpg (for the 1,819 newly added items)
  3. Fallback from previous thumbs.bin (upscaled to 192x192) for any remaining items (e.g. wrists/pilot)
     so 0 items ever lose their thumbnail.
"""

import io
import json
import os
import time
from PIL import Image

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
THUMBS_BIN = os.path.join(REPO_ROOT, 'server/data/thumbs.bin')
THUMBS_IDX = os.path.join(REPO_ROOT, 'server/data/thumbsIndex.json')

ARTIFACT_ROOT = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396'
VISION_SHEETS_DIR = os.path.join(ARTIFACT_ROOT, 'vision_full_run/sheets')
RENDER_INDEX_PATH = os.path.join(ARTIFACT_ROOT, 'vision_full_run/render_index.json')
QUICK_WIN_DIR = os.path.join(ARTIFACT_ROOT, 'quick_win_512/renders_512')

TARGET_SIZE = 192
JPEG_QUALITY = 82
TILE_W = 420
TILE_H = 440
LABEL_H = 42
GRID_COLS = 3


def encode_192(im):
    buf = io.BytesIO()
    im.convert('RGB').resize((TARGET_SIZE, TARGET_SIZE), Image.Resampling.LANCZOS).save(
        buf, format='JPEG', quality=JPEG_QUALITY, optimize=True
    )
    return buf.getvalue()


def main():
    t0 = time.time()
    raw_cat = json.load(open(CATALOG_PATH))
    items = raw_cat if isinstance(raw_cat, list) else raw_cat['items']
    item_by_id = {it['id']: it for it in items}

    # Load old thumbs.bin into memory before overwriting so fallback items are preserved
    old_idx = json.load(open(THUMBS_IDX)) if os.path.exists(THUMBS_IDX) else {}
    old_bin = open(THUMBS_BIN, 'rb').read() if os.path.exists(THUMBS_BIN) else b''

    new_idx = {}
    out_chunks = []
    offset = 0

    def add_bytes(item_id, jpg_bytes):
        nonlocal offset
        out_chunks.append(jpg_bytes)
        new_idx[str(item_id)] = [offset, len(jpg_bytes)]
        offset += len(jpg_bytes)

    # 1. Extract crisp 192x192 tiles from vision_full_run/sheets/ (418x396 source tiles!)
    from_sheets = 0
    from_dups = 0
    if os.path.exists(RENDER_INDEX_PATH):
        ri = json.load(open(RENDER_INDEX_PATH))
        sheets = ri.get('sheets', {})
        for sheet_name, id_list in sheets.items():
            spath = os.path.join(VISION_SHEETS_DIR, sheet_name)
            if not os.path.exists(spath):
                continue
            sheet_im = Image.open(spath).convert('RGB')
            for idx, raw_id in enumerate(id_list):
                iid = int(raw_id)
                if iid not in item_by_id or str(iid) in new_idx:
                    continue
                x0 = (idx % GRID_COLS) * TILE_W
                y0 = (idx // GRID_COLS) * TILE_H
                crop = sheet_im.crop((x0 + 1, y0 + 1, x0 + TILE_W - 1, y0 + TILE_H - LABEL_H - 1))
                add_bytes(iid, encode_192(crop))
                from_sheets += 1

        # Share canonical offset/length for exact visual duplicates (zero extra disk bytes!)
        for dup_str, canon_id in ri.get('duplicates', {}).items():
            dup_id = int(dup_str)
            if dup_id in item_by_id and str(dup_id) not in new_idx and str(int(canon_id)) in new_idx:
                new_idx[str(dup_id)] = new_idx[str(int(canon_id))]
                from_dups += 1

    # 2. Extract crisp 192x192 tiles from quick_win_512/renders_512/ (512x512 source renders!)
    from_512 = 0
    for it in items:
        iid = it['id']
        if str(iid) in new_idx:
            continue
        rpath = os.path.join(QUICK_WIN_DIR, f"{it['slot']}_{it.get('displayId')}.jpg")
        if os.path.exists(rpath):
            im = Image.open(rpath)
            add_bytes(iid, encode_192(im))
            from_512 += 1

    # 3. Preserve any remaining items from old thumbs.bin (upscaled cleanly to 192x192 for uniform sharp compositing)
    from_old = 0
    for it in items:
        iid = it['id']
        if str(iid) in new_idx:
            continue
        old_entry = old_idx.get(str(iid))
        if old_entry:
            off, ln = old_entry
            im = Image.open(io.BytesIO(old_bin[off:off + ln]))
            add_bytes(iid, encode_192(im))
            from_old += 1

    with open(THUMBS_BIN, 'wb') as f:
        for chunk in out_chunks:
            f.write(chunk)
    with open(THUMBS_IDX, 'w') as f:
        json.dump(new_idx, f)

    print(
        f'[Thumbs 192] Rebuilt thumbs.bin at {TARGET_SIZE}x{TARGET_SIZE} in {time.time()-t0:.1f}s!\n'
        f'  Total indexed:  {len(new_idx):,} / {len(items):,}\n'
        f'  From 420x398 sheets: {from_sheets:,} (+ {from_dups:,} deduped)\n'
        f'  From 512x512 renders: {from_512:,}\n'
        f'  From old fallback:    {from_old:,}\n'
        f'  Archive size:   {offset / 1024 / 1024:.1f} MB'
    )


if __name__ == '__main__':
    main()
