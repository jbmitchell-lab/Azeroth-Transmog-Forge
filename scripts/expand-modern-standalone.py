#!/usr/bin/env python3
"""
Step 2 — $0.00 Modern HD Standalone Expansion (512x512 3D Render + Foreground CIELAB + 192x192 Thumbs).

Pulls net-new unique (slot, displayId) standalone armor & weapons (mod_id == 0) from specified
Retail expansions (default: Dragonflight=9, TWW=10, Midnight=11), renders them at 512x512 via
6 Playwright workers, extracts foreground-only 3-color CIELAB palette3d + richVisual locally,
and merges into public/data/expandedDb2Catalog.json + 192x192 server/data/thumbs.bin.
"""

import argparse
import asyncio
import csv
import io
import json
import os
import re
import sys
import time
from collections import Counter
from PIL import Image

# Reuse the proven renderer & foreground CIELAB extractor from expand-quick-win.py!
import importlib.util
_spec = importlib.util.spec_from_file_location(
    'eqw',
    os.path.join(os.path.dirname(os.path.abspath(__file__)), 'expand-quick-win.py'),
)
eqw = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(eqw)

ARTIFACT_ROOT = eqw.ARTIFACT_ROOT
WORK_DIR = os.path.join(ARTIFACT_ROOT, 'step2_modern_512')
RENDERS_DIR = os.path.join(WORK_DIR, 'renders_512')
os.makedirs(RENDERS_DIR, exist_ok=True)

# Point eqw's render directory to step2_modern_512 so renders stay cleanly organized
eqw.RENDERS_DIR = RENDERS_DIR

EXP_SLUG = {6: 'legion', 7: 'bfa', 8: 'shadowlands', 9: 'dragonflight', 10: 'tww', 11: 'midnight'}


def select_modern_standalone(exp_ids=(9, 10, 11)):
    raw_cat = json.load(open(eqw.CATALOG_PATH))
    existing = raw_cat if isinstance(raw_cat, list) else raw_cat.get('items', [])
    existing_dids = {(it['slot'], it.get('displayId')) for it in existing}
    existing_ids = {it['id'] for it in existing}

    app_did = {}
    for r in csv.DictReader(open(os.path.join(eqw.DB2_CACHE, 'db2_ItemAppearance.csv'))):
        d = int(r.get('ItemDisplayInfoID') or 0)
        if d > 0:
            app_did[int(r['ID'])] = d

    item_meta = {}
    for r in csv.DictReader(open(os.path.join(eqw.DB2_CACHE, 'db2_Item.csv'))):
        inv = int(r.get('InventoryType') or 0)
        slot = eqw.INV_TO_SLOT.get(inv)
        if not slot or slot == 'wrist':
            continue
        cls_id, sub_id = int(r.get('ClassID') or 0), int(r.get('SubclassID') or 0)
        if cls_id == 4 and slot not in ('mainHand', 'offHand'):
            atype = 'Cosmetic' if slot == 'back' else eqw.ARMOR_SUB.get(sub_id, 'Cosmetic')
            item_meta[int(r['ID'])] = (atype, None, inv, slot)
        elif cls_id == 2 and sub_id in eqw.WEAPON_SUB:
            item_meta[int(r['ID'])] = ('Cosmetic', eqw.WEAPON_SUB[sub_id], inv, slot)
        elif cls_id == 4 and (sub_id == 6 or inv == 23):
            item_meta[int(r['ID'])] = ('Cosmetic', 'shield' if sub_id == 6 else 'offhand-frill', inv, slot)

    sparse = {}
    for r in csv.DictReader(open(os.path.join(eqw.DB2_CACHE, 'db2_ItemSparse.csv'))):
        iid = int(r['ID'])
        if iid not in item_meta:
            continue
        name = (r.get('Display_lang') or '').strip()
        if not name or any(b in name.lower() for b in eqw.BAD_WORDS):
            continue
        if eqw.NOVELTY_SKIP_RX.search(name):
            continue
        exp = int(r.get('ExpansionID') or 0)
        qual = int(r.get('OverallQualityID') or 0)
        if exp not in exp_ids or qual < 1:
            continue
        sparse[iid] = (name, exp, qual, int(r.get('AllowableClass') or -1))

    selected_by_key = {}
    for r in csv.DictReader(open(os.path.join(eqw.DB2_CACHE, 'db2_ItemModifiedAppearance.csv'))):
        iid = int(r.get('ItemID') or 0)
        if iid not in sparse or iid in existing_ids:
            continue
        if int(r.get('ItemAppearanceModifierID') or 0) != 0:
            continue
        did = app_did.get(int(r.get('ItemAppearanceID') or 0), 0)
        if did <= 0:
            continue
        atype, wsub, inv, slot = item_meta[iid]
        name, exp, qual, allow_cls = sparse[iid]
        key = (slot, did)
        if key in existing_dids or key in selected_by_key:
            continue
        selected_by_key[key] = {
            'id': iid, 'displayId': did, 'name': name, 'slot': slot, 'invType': inv,
            'armorType': atype, 'weaponSubtype': wsub, 'exp': exp, 'qual': qual,
            'allowClass': allow_cls,
            'isRobe': (inv == 20) or bool(re.search(r'\b(robe|vestment|raiment|gown|kilt|skirt|sarong)\b', name, re.I)),
        }

    return list(selected_by_key.values())


def merge_modern_192(selected):
    raw_cat = json.load(open(eqw.CATALOG_PATH))
    is_list = isinstance(raw_cat, list)
    items = raw_cat if is_list else raw_cat['items']
    existing_ids = {it['id'] for it in items}

    thumbs_idx = json.load(open(eqw.THUMBS_IDX))
    thumbs_f = open(eqw.THUMBS_BIN, 'ab')
    offset = os.path.getsize(eqw.THUMBS_BIN)

    added = 0
    thumbs_added = 0
    for it in selected:
        if it['id'] in existing_ids:
            continue
        vis = eqw.extract_visuals_from_512(it)
        if not vis:
            continue

        rpath = eqw.render_path_for(it)
        if str(it['id']) not in thumbs_idx and os.path.exists(rpath):
            im = Image.open(rpath).convert('RGB').resize((192, 192), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format='JPEG', quality=82, optimize=True)
            jb = buf.getvalue()
            thumbs_f.write(jb)
            thumbs_idx[str(it['id'])] = [offset, len(jb)]
            offset += len(jb)
            thumbs_added += 1

        exp_slug = EXP_SLUG.get(it['exp'], 'tww')
        new_entry = {
            'id': it['id'],
            'name': it['name'],
            'slot': it['slot'],
            'armorType': it['armorType'],
            'inventoryType': it['invType'],
            'displayId': it['displayId'],
            'weaponSubtype': it['weaponSubtype'],
            'expansion': exp_slug,
            'source': {
                'category': 'obtainable',
                'label': f'{exp_slug.upper()} Standalone Drop / Crafted',
            },
            'themes': [vis['visual']['colorFamily']],
            'tags': [it['armorType'].lower(), it['slot'].lower(), vis['visual']['colorFamily'], exp_slug],
            'visual': vis['visual'],
            'richVisual': vis['richVisual'],
        }
        items.append(new_entry)
        existing_ids.add(it['id'])
        added += 1

    thumbs_f.close()
    with open(eqw.THUMBS_IDX, 'w') as f:
        json.dump(thumbs_idx, f)

    out_obj = items if is_list else {**raw_cat, 'items': items}
    with open(eqw.CATALOG_PATH, 'w') as f:
        json.dump(out_obj, f, separators=(',', ':'))

    print(f'[Step 2 Merge] Added {added:,} new verified items -> catalog now has {len(items):,} items!')
    print(f'[Step 2 Merge] Appended {thumbs_added:,} 192x192 thumbs -> thumbsIndex={len(thumbs_idx):,} ({offset/1024/1024:.1f} MB).')


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exps', default='9,10,11', help='Comma-separated ExpansionIDs (e.g. 9,10,11 or 6,7,8)')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--render-only', action='store_true')
    ap.add_argument('--merge-only', action='store_true')
    ap.add_argument('--batch-limit', type=int, default=0)
    ap.add_argument('--workers', type=int, default=6)
    args = ap.parse_args()

    exp_ids = tuple(int(x.strip()) for x in args.exps.split(',') if x.strip())
    selected = select_modern_standalone(exp_ids)
    print(f'[Step 2 Select] exps={exp_ids} -> {len(selected):,} net-new items')
    print(f'  By slot: {dict(Counter(x["slot"] for x in selected))}')
    if args.dry_run:
        return
    if not args.merge_only:
        await eqw.render_items_512(selected, workers=args.workers, batch_limit=args.batch_limit)
    if not args.render_only:
        merge_modern_192(selected)


if __name__ == '__main__':
    asyncio.run(main())
