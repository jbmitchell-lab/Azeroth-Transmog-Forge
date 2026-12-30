#!/usr/bin/env python3
"""
Option B (Part 2) — Modern Raid / PvP Difficulty Recolors (mod_id > 0) at 512x512.

Pulls net-new unique (slot, displayId) difficulty recolors (mod_id > 0) from Legion through Midnight
(ExpansionID 6..11), renders them at 512x512 via 6 Playwright workers into
<ArtifactDir>/option_b_recolors_512/renders_512/, and supports incremental merging.

Usage:
  python3 -u scripts/expand-recolors.py --dry-run
  python3 -u scripts/expand-recolors.py --exps 9,10,11 --render-only --batch-limit 1500 --workers 6
"""

import argparse
import asyncio
import csv
import importlib.util
import io
import json
import os
import time
from collections import Counter
from PIL import Image

_spec = importlib.util.spec_from_file_location(
    'eqw',
    os.path.join(os.path.dirname(os.path.abspath(__file__)), 'expand-quick-win.py'),
)
eqw = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(eqw)

ARTIFACT_ROOT = eqw.ARTIFACT_ROOT
WORK_DIR = os.path.join(ARTIFACT_ROOT, 'option_b_recolors_512')
RENDERS_DIR = os.path.join(WORK_DIR, 'renders_512')
os.makedirs(RENDERS_DIR, exist_ok=True)
eqw.RENDERS_DIR = RENDERS_DIR

EXP_SLUG = {6: 'legion', 7: 'bfa', 8: 'shadowlands', 9: 'dragonflight', 10: 'tww', 11: 'midnight'}
MOD_LABEL = {
    1: 'Heroic',
    3: 'Mythic',
    4: 'Raid Finder',
    5: 'PvP',
    6: 'Elite PvP',
}


def select_modern_recolors(exp_ids=(9, 10, 11)):
    raw_cat = json.load(open(eqw.CATALOG_PATH))
    existing = raw_cat if isinstance(raw_cat, list) else raw_cat.get('items', [])
    existing_dids = {(it['slot'], it.get('displayId')) for it in existing}
    existing_ids = {int(it['id']) for it in existing}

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
        if exp not in exp_ids or qual < 2:
            continue
        sparse[iid] = (name, exp, qual, int(r.get('AllowableClass') or -1))

    selected_by_key = {}
    for r in csv.DictReader(open(os.path.join(eqw.DB2_CACHE, 'db2_ItemModifiedAppearance.csv'))):
        mod = int(r.get('ItemAppearanceModifierID') or 0)
        if mod <= 0:
            continue
        iid = int(r.get('ItemID') or 0)
        if iid not in sparse:
            continue
        aid = int(r.get('ItemAppearanceID') or 0)
        did = app_did.get(aid, 0)
        if did <= 0:
            continue
        atype, wsub, inv, slot = item_meta[iid]
        key = (slot, did)
        if key in existing_dids or key in selected_by_key:
            continue
        name, exp, qual, allow_cls = sparse[iid]
        mod_app_id = int(r.get('ID') or 0)
        # Prefer real Blizzard ItemID if unused; otherwise deterministic synthetic ID
        uid = iid if iid not in existing_ids else (10_000_000 + mod_app_id)
        existing_ids.add(uid)
        diff_label = MOD_LABEL.get(mod, f'Variant {mod}')
        selected_by_key[key] = {
            'id': uid,
            'sourceItemId': iid,
            'appearanceModifierId': mod,
            'modifiedAppearanceId': mod_app_id,
            'name': f'{name} ({diff_label})',
            'slot': slot,
            'armorType': atype,
            'weaponSubtype': wsub,
            'inventoryType': inv,
            'invType': inv,
            'displayId': did,
            'expansionId': exp,
            'exp': exp,
            'quality': qual,
            'qual': qual,
            'isRobe': inv == 20,
            'allowableClass': allow_cls,
        }

    return list(selected_by_key.values())


def merge_recolors_192(selected):
    raw_cat = json.load(open(eqw.CATALOG_PATH))
    is_list = isinstance(raw_cat, list)
    items = raw_cat if is_list else raw_cat.get('items', [])
    existing_ids = {int(it['id']) for it in items}
    existing_dids = {(it['slot'], it.get('displayId')) for it in items}

    thumbs_idx = json.load(open(eqw.THUMBS_IDX)) if os.path.exists(eqw.THUMBS_IDX) else {}
    thumbs_f = open(eqw.THUMBS_BIN, 'ab')
    offset = os.path.getsize(eqw.THUMBS_BIN) if os.path.exists(eqw.THUMBS_BIN) else 0

    added = 0
    thumbs_added = 0
    skipped_blank = 0

    for it in selected:
        if it['id'] in existing_ids or (it['slot'], it['displayId']) in existing_dids:
            continue
        p512 = eqw.render_path_for(it)
        if not os.path.exists(p512):
            continue
        vis = eqw.extract_visuals_from_512(it)
        if not vis:
            skipped_blank += 1
            continue

        # Append crisp 192x192 JPEG thumbnail (quality 78 to keep thumbs.bin lean)
        im = Image.open(p512).convert('RGB')
        im.thumbnail((192, 192), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format='JPEG', quality=78, optimize=True)
        jb = buf.getvalue()
        thumbs_f.write(jb)
        thumbs_idx[str(it['id'])] = [offset, len(jb)]
        offset += len(jb)
        thumbs_added += 1

        exp_slug = EXP_SLUG.get(it['expansionId'], 'tww')
        diff_label = MOD_LABEL.get(it['appearanceModifierId'], 'Recolor')
        new_entry = {
            'id': it['id'],
            'sourceItemId': it['sourceItemId'],
            'appearanceModifierId': it['appearanceModifierId'],
            'name': it['name'],
            'slot': it['slot'],
            'armorType': it['armorType'],
            'inventoryType': it['inventoryType'],
            'displayId': it['displayId'],
            'weaponSubtype': it['weaponSubtype'],
            'expansion': exp_slug,
            'source': {'category': 'obtainable', 'label': f'{exp_slug.upper()} {diff_label} Recolor'},
            'themes': [vis['visual']['colorFamily']],
            'tags': [it['armorType'].lower(), it['slot'].lower(), vis['visual']['colorFamily'], exp_slug, diff_label.lower()],
            'visual': vis['visual'],
            'richVisual': vis['richVisual'],
        }
        items.append(new_entry)
        existing_ids.add(it['id'])
        existing_dids.add((it['slot'], it['displayId']))
        added += 1

    thumbs_f.close()
    with open(eqw.THUMBS_IDX, 'w') as f:
        json.dump(thumbs_idx, f)

    out_obj = items if is_list else {**raw_cat, 'items': items}
    with open(eqw.CATALOG_PATH, 'w') as f:
        json.dump(out_obj, f, separators=(',', ':'))

    print(f'[Recolors Merge] Added {added:,} new verified recolors (skipped {skipped_blank:,} blank) -> catalog now has {len(items):,} items!')
    print(f'[Recolors Merge] Appended {thumbs_added:,} 192x192 thumbs -> thumbsIndex={len(thumbs_idx):,} ({offset/1024/1024:.1f} MB).')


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
    selected = select_modern_recolors(exp_ids)
    print(f'[Recolors Select] exps={exp_ids} -> {len(selected):,} net-new mod_id>0 recolors')
    print(f'  By slot: {dict(Counter(x["slot"] for x in selected))}')
    if args.dry_run:
        return
    if not args.merge_only:
        await eqw.render_items_512(selected, workers=args.workers, batch_limit=args.batch_limit)
    if not args.render_only:
        merge_recolors_192(selected)


if __name__ == '__main__':
    asyncio.run(main())
