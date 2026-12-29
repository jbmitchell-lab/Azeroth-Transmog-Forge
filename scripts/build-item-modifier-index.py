#!/usr/bin/env python3
"""
Builds server/data/itemModifierDisplayIndex.json mapping "itemId:modifierId" -> [invType, displayId]
(for all non-zero ItemAppearanceModifierIDs: Heroic, Mythic, LFR, PvP, etc.)
and refreshes server/data/itemDisplayIndex.json & modifiedAppearanceIndex.json from live wago.tools DB2.
"""
import csv
import io
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'server/data')
os.makedirs(DATA_DIR, exist_ok=True)

USER_AGENT = 'AzerothTransmogForge/3.1 (https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'
EQUIPPABLE_INV_TYPES = {1, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26}


def fetch_csv(table: str) -> list[dict]:
    url = f'https://wago.tools/db2/{table}/csv'
    print(f'Fetching {table}...', flush=True)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=90) as resp:
        text = resp.read().decode('utf-8', errors='replace')
    return list(csv.DictReader(io.StringIO(text)))


def main():
    items_rows = fetch_csv('Item')
    inv_by_item = {}
    for r in items_rows:
        try:
            iid = int(r['ID'])
            inv = int(r['InventoryType'])
            if inv in EQUIPPABLE_INV_TYPES:
                inv_by_item[iid] = inv
        except Exception:
            pass
    print(f'Equippable items: {len(inv_by_item)}', flush=True)

    app_rows = fetch_csv('ItemAppearance')
    display_by_app = {}
    for r in app_rows:
        try:
            aid = int(r['ID'])
            did = int(r['ItemDisplayInfoID'])
            if did > 0:
                display_by_app[aid] = did
        except Exception:
            pass
    print(f'ItemAppearances with displayId: {len(display_by_app)}', flush=True)

    mod_rows = fetch_csv('ItemModifiedAppearance')
    item_display = {}
    mod_app_index = {}
    item_mod_display = {}

    for r in mod_rows:
        try:
            ima_id = int(r['ID'])
            iid = int(r['ItemID'])
            mod_id = int(r['ItemAppearanceModifierID'])
            aid = int(r['ItemAppearanceID'])
        except Exception:
            continue
        inv = inv_by_item.get(iid)
        did = display_by_app.get(aid)
        if not inv or not did:
            continue
        pair = [inv, did]
        mod_app_index[str(ima_id)] = pair
        if mod_id == 0 or str(iid) not in item_display:
            item_display[str(iid)] = pair
        if mod_id > 0:
            item_mod_display[f'{iid}:{mod_id}'] = pair

    with open(os.path.join(DATA_DIR, 'itemDisplayIndex.json'), 'w') as f:
        json.dump(item_display, f, separators=(',', ':'))
    with open(os.path.join(DATA_DIR, 'modifiedAppearanceIndex.json'), 'w') as f:
        json.dump(mod_app_index, f, separators=(',', ':'))
    with open(os.path.join(DATA_DIR, 'itemModifierDisplayIndex.json'), 'w') as f:
        json.dump(item_mod_display, f, separators=(',', ':'))

    print(
        f'Wrote itemDisplayIndex ({len(item_display)}), '
        f'modifiedAppearanceIndex ({len(mod_app_index)}), '
        f'itemModifierDisplayIndex ({len(item_mod_display)} non-zero modifier tints).',
        flush=True,
    )


if __name__ == '__main__':
    main()
