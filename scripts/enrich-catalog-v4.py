#!/usr/bin/env python3
"""
Enriches Azeroth Transmog Forge data (v4):
1. server/data/modifiedAppearanceIndex.json — maps Blizzard ItemModifiedAppearance.ID
   (returned by Blizzard's /equipment API as item.transmog.item_modified_appearance_id)
   directly to [inventoryType, displayId] so Heroic/Mythic/LFR/Normal transmog color
   variants render with 100% accuracy in ZamModelViewer.
2. Classifies every item in public/data/expandedDb2Catalog.json with:
   - visual.metalTrim: 'gold' | 'silver' | 'bronze' | 'dark-iron' | 'copper' | 'none'
   - visual.metalWarmth: 'warm' | 'cool' | 'neutral'
   - visual.accentColor: semantic accent/glow color family derived from emissiveHex & secondaryHex
"""
import colorsys
import csv
import io
import json
import os
import re
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPANDED_PATH = os.path.join(ROOT, 'public/data/expandedDb2Catalog.json')
MOD_INDEX_PATH = os.path.join(ROOT, 'server/data/modifiedAppearanceIndex.json')
os.makedirs(os.path.dirname(MOD_INDEX_PATH), exist_ok=True)

USER_AGENT = 'AzerothTransmogForge/3.0 (https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'
EQUIPPABLE_INV_TYPES = {1, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26}


def fetch_wago_csv(table: str) -> list[dict]:
    url = f'https://wago.tools/db2/{table}/csv'
    print(f'Fetching {table} from wago.tools...', flush=True)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=90) as resp:
        text = resp.read().decode('utf-8', errors='replace')
    return list(csv.DictReader(io.StringIO(text)))


def hex_to_hsl(hex_str: str) -> tuple[float, float, float]:
    h_str = (hex_str or '').strip().lstrip('#')
    if len(h_str) != 6:
        return (0.0, 0.0, 50.0)
    try:
        r = int(h_str[0:2], 16) / 255.0
        g = int(h_str[2:4], 16) / 255.0
        b = int(h_str[4:6], 16) / 255.0
    except ValueError:
        return (0.0, 0.0, 50.0)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return (h * 360.0, s * 100.0, l * 100.0)


def hsl_to_color_family(h: float, s: float, l: float) -> str:
    if l <= 18:
        return 'black'
    if l >= 84 and s <= 22:
        return 'white'
    if s <= 15:
        return 'silver' if l >= 55 else 'charcoal'
    if h < 16 or h >= 342:
        return 'crimson'
    if h < 36:
        return 'bronze' if l < 42 else 'orange'
    if h < 60:
        return 'gold'
    if h < 158:
        return 'emerald'
    if h < 200:
        return 'cyan'
    if h < 252:
        return 'cobalt'
    if h < 300:
        return 'violet'
    return 'magenta'


def classify_metal_trim(item: dict) -> tuple[str, str, str]:
    """
    Returns (metalTrim, metalWarmth, accentColor).
    Uses secondaryHex (trim/hardware), primaryHex, metalness, material, and item name cues.
    """
    vis = item.get('visual') or {}
    name = (item.get('name') or '').lower()
    material = (vis.get('material') or '').lower()
    armor_type = (item.get('armorType') or '').lower()
    metalness = float(vis.get('metalness') or 0.0)

    ph, ps, pl = hex_to_hsl(vis.get('primaryHex', '#808080'))
    sh, ss, sl = hex_to_hsl(vis.get('secondaryHex', vis.get('primaryHex', '#808080')))
    eh, es, el = hex_to_hsl(vis.get('emissiveHex', '#000000'))

    # Determine accent/glow color from emissiveHex when vibrant, else secondaryHex
    if es >= 35 and 20 <= el <= 85:
        accent_color = hsl_to_color_family(eh, es, el)
    elif ss >= 25 and 18 <= sl <= 82:
        accent_color = hsl_to_color_family(sh, ss, sl)
    else:
        accent_color = vis.get('colorFamily') or hsl_to_color_family(ph, ps, pl)

    # Check if item has visible metal trim (all plate/mail/weapons have metal; cloth/leather may or may not)
    is_metallic = (
        armor_type in ('plate', 'mail')
        or item.get('slot') in ('mainHand', 'offHand')
        or metalness >= 0.4
        or 'metal' in material
        or 'iron' in material
        or 'gold' in material
        or 'steel' in material
        or bool(re.search(r'\b(gold|gilded|silver|steel|iron|bronze|copper|brass|chrome|platinum|obsidian|plate|mail|chain)\b', name))
    )

    if not is_metallic and armor_type in ('cloth', 'leather') and item.get('slot') in ('shirt', 'tabard', 'back'):
        return ('none', 'neutral', accent_color)

    # Explicit name cues for metal trim when strong
    if re.search(r'\b(dark iron|blackrock|obsidian|blacksteel|ebon|shadowsteel|ironbound)\b', name):
        return ('dark-iron', 'cool', accent_color)
    if re.search(r'\b(gilded|golden|sunforged|radiant|aurelian)\b', name):
        return ('gold', 'warm', accent_color)
    if re.search(r'\b(bronze|brass|timeworn|sandworn)\b', name):
        return ('bronze', 'warm', accent_color)
    if re.search(r'\b(copper|rose-gold)\b', name):
        return ('copper', 'warm', accent_color)
    if re.search(r'\b(silver|silvered|mithril|platinum|steel|froststeel|argent)\b', name):
        return ('silver', 'cool', accent_color)

    # Derive metal trim from secondaryHex (hardware/trim) with primaryHex tie-breaker
    # Warm metals: gold (hue 36-62, sat >= 20, light >= 38), bronze (hue 20-45, sat >= 18, light 20-46), copper (hue 8-24, sat >= 24)
    for h, s, l in [(sh, ss, sl), (ph, ps, pl)]:
        if 36 <= h <= 62 and s >= 20 and l >= 36:
            return ('gold', 'warm', accent_color)
        if 18 <= h < 44 and s >= 18 and 18 <= l <= 48:
            return ('bronze', 'warm', accent_color)
        if (6 <= h < 20) and s >= 24 and 25 <= l <= 62:
            return ('copper', 'warm', accent_color)

    # Cool / dark metals
    if sl <= 30 or pl <= 26:
        return ('dark-iron', 'cool', accent_color)
    if ss <= 22 and sl >= 42:
        return ('silver', 'cool', accent_color)
    if 185 <= sh <= 255 and ss <= 45:
        return ('silver', 'cool', accent_color)

    if not is_metallic:
        return ('none', 'neutral', accent_color)

    # Fallback based on secondary warmth
    if sh < 65 or sh >= 330:
        return ('bronze', 'warm', accent_color)
    return ('dark-iron' if sl < 40 else 'silver', 'cool', accent_color)


def main():
    # 1. Build server/data/modifiedAppearanceIndex.json
    item_rows = fetch_wago_csv('Item')
    inv_by_item = {}
    for r in item_rows:
        try:
            iid = int(r['ID'])
            inv = int(r.get('InventoryType') or 0)
            if inv in EQUIPPABLE_INV_TYPES:
                inv_by_item[iid] = inv
        except (ValueError, KeyError):
            continue
    print(f'Loaded {len(inv_by_item):,} equippable items from Item.db2', flush=True)

    app_rows = fetch_wago_csv('ItemAppearance')
    display_by_app = {}
    for r in app_rows:
        try:
            aid = int(r['ID'])
            disp = int(r.get('ItemDisplayInfoID') or 0)
            if disp > 0:
                display_by_app[aid] = disp
        except (ValueError, KeyError):
            continue
    print(f'Loaded {len(display_by_app):,} appearances from ItemAppearance.db2', flush=True)

    mod_rows = fetch_wago_csv('ItemModifiedAppearance')
    mod_index = {}
    for r in mod_rows:
        try:
            mid = int(r['ID'])
            iid = int(r.get('ItemID') or 0)
            aid = int(r.get('ItemAppearanceID') or 0)
            inv = inv_by_item.get(iid)
            disp = display_by_app.get(aid)
            if inv and disp:
                mod_index[str(mid)] = [inv, disp]
        except (ValueError, KeyError):
            continue

    with open(MOD_INDEX_PATH, 'w') as f:
        json.dump(mod_index, f, separators=(',', ':'))
    sz_kb = os.path.getsize(MOD_INDEX_PATH) / 1024
    print(f'Wrote {MOD_INDEX_PATH}: {len(mod_index):,} modified appearances ({sz_kb:.1f} KB)', flush=True)

    # 2. Enrich public/data/expandedDb2Catalog.json with metalTrim, metalWarmth, accentColor
    with open(EXPANDED_PATH) as f:
        catalog = json.load(f)

    trim_counts = {}
    for it in catalog:
        trim, warmth, accent = classify_metal_trim(it)
        vis = it.setdefault('visual', {})
        vis['metalTrim'] = trim
        vis['metalWarmth'] = warmth
        vis['accentColor'] = accent
        trim_counts[trim] = trim_counts.get(trim, 0) + 1

    with open(EXPANDED_PATH, 'w') as f:
        json.dump(catalog, f, separators=(',', ':'))
    print(f'Enriched {len(catalog):,} catalog items with metalTrim/metalWarmth/accentColor: {trim_counts}', flush=True)


if __name__ == '__main__':
    main()
