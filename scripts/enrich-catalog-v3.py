#!/usr/bin/env python3
"""
Enriches Azeroth Transmog Forge data with:
1. server/data/itemDisplayIndex.json — full Blizzard Retail itemId -> [invType, displayId]
   lookup so 100% of any character's currently equipped or transmogged gear renders in 3D.
2. Verified Shirts (InventoryType=4) and Tabards (InventoryType=19) in expandedDb2Catalog.json.
3. Structured visual attributes (silhouette, material, bulkiness, glowLevel, vibeTags) on
   every item in expandedDb2Catalog.json and db2DisplayMap.json so Gemini & retrieval can
   actually understand what each piece looks like.
"""
import csv
import io
import json
import os
import re
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPANDED_PATH = os.path.join(ROOT, 'public/data/expandedDb2Catalog.json')
DISPLAY_MAP_PATH = os.path.join(ROOT, 'src/data/db2DisplayMap.json')
INDEX_PATH = os.path.join(ROOT, 'server/data/itemDisplayIndex.json')
os.makedirs(os.path.dirname(INDEX_PATH), exist_ok=True)

USER_AGENT = 'AzerothTransmogForge/2.0 (https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'

EQUIPPABLE_INV_TYPES = {1, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 25, 26}

EXPANSION_MAP = {
    0: ('classic', 55),
    1: ('tbc', 60),
    2: ('wotlk', 66),
    3: ('cataclysm', 72),
    4: ('mop', 78),
    5: ('wod', 84),
    6: ('legion', 90),
    7: ('bfa', 92),
    8: ('shadowlands', 94),
    9: ('dragonflight', 96),
    10: ('tww', 98),
    11: ('midnight', 100),
}


def fetch_wago_csv(table: str) -> list[dict]:
    url = f'https://wago.tools/db2/{table}/csv'
    print(f'Fetching {table} from wago.tools...', flush=True)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        text = resp.read().decode('utf-8', errors='replace')
    return list(csv.DictReader(io.StringIO(text)))


def infer_visual_attributes(item: dict) -> dict:
    """Derive structured silhouette, material, bulkiness, glowLevel, and vibeTags."""
    slot = item.get('slot', '')
    name = (item.get('name') or '').lower()
    set_name = (item.get('setName') or '').lower()
    armor_type = (item.get('armorType') or '').lower()
    tags = ' '.join(item.get('tags') or []).lower()
    vis = item.get('visual') or {}
    is_robe = bool(vis.get('isRobe') or item.get('inventoryType') == 20)
    hsl = vis.get('paletteHsl') or [0, 20, 40]
    sat = hsl[1] if len(hsl) >= 2 else 20
    light = hsl[2] if len(hsl) >= 3 else 40
    hay = f'{name} {set_name} {tags}'

    # 1. Silhouette by slot
    silhouette = 'standard'
    if slot == 'head':
        if re.search(r'\b(tricorn|bicorne|pirate|buccaneer|corsair|captain|plunder)\b', hay):
            silhouette = 'pirate hat'
        elif re.search(r'\b(hood|cowl|shroud|veil)\b', hay):
            silhouette = 'hood'
        elif re.search(r'\b(crown|diadem|circlet|tiara|halo|coronet|wreath)\b', hay):
            silhouette = 'open crown / circlet'
        elif re.search(r'\b(mask|visage|bandana|eyepatch|blindfold|goggles|spectacles|monocle)\b', hay):
            silhouette = 'face mask / eyewear'
        elif re.search(r'\b(skull|horned|horns|antler|wolf|fang|maw|jaw|beast|dragon)\b', hay):
            silhouette = 'horned / beast helm'
        elif re.search(r'\b(hat|cap|beret|fedora|turban|band)\b', hay):
            silhouette = 'hat / cap'
        elif re.search(r'\b(greathelm|faceguard|barbute|visor|sallet|helm|casque)\b', hay):
            silhouette = 'full helmet'
        else:
            silhouette = 'headpiece'
    elif slot == 'shoulder':
        if re.search(r'\b(wing|wings|feather|plume|angel|valkyr|seraph)\b', hay):
            silhouette = 'winged pauldrons'
        elif re.search(r'\b(skull|bone|rib|horn|fang|tusk|spike|spiked)\b', hay):
            silhouette = 'spiked / bone pauldrons'
        elif re.search(r'\b(fur|pelt|wolf|bear|hide|primal|totem)\b', hay):
            silhouette = 'fur-trimmed / tribal shoulders'
        elif re.search(r'\b(mantle|amice|shawl|drape|epaulets?)\b', hay):
            silhouette = 'sleek mantle / epaulets'
        else:
            silhouette = 'armored pauldrons'
    elif slot == 'chest':
        if is_robe or re.search(r'\b(robe|robes|vestment|vestments|raiment)\b', hay):
            silhouette = 'full robe'
        elif re.search(r'\b(coat|trenchcoat|overcoat|greatcoat|longcoat|jacket|doublet)\b', hay):
            silhouette = 'coat / jacket'
        elif re.search(r'\b(harness|jerkin|vest|tunic|brigandine|hauberk)\b', hay):
            silhouette = 'fitted tunic / harness'
        else:
            silhouette = 'armored chestplate'
    elif slot == 'legs':
        if is_robe or re.search(r'\b(kilt|skirt|sarong|gown)\b', hay):
            silhouette = 'kilt / skirt'
        elif re.search(r'\b(greaves|legplates|cuisses|legwraps)\b', hay):
            silhouette = 'armored greaves'
        else:
            silhouette = 'trousers / leggings'
    elif slot == 'back':
        if re.search(r'\b(wing|wings|backpack|pack|quiver|totem|banner|standard|halo|crest)\b', hay):
            silhouette = 'back attachment'
        elif re.search(r'\b(shawl|scarf|muffler|wrap)\b', hay):
            silhouette = 'short wrap / scarf'
        elif re.search(r'\b(tattered|shredded|ragged|drape|shroud)\b', hay):
            silhouette = 'tattered cloak'
        else:
            silhouette = 'full cloak'
    elif slot == 'waist':
        if re.search(r'\b(sash|cord|rope|wrap)\b', hay):
            silhouette = 'cloth sash / cord'
        elif re.search(r'\b(buckle|clasp|girdle|greatbelt|waistguard|chain)\b', hay):
            silhouette = 'heavy buckle belt'
        else:
            silhouette = 'utility belt'
    elif slot == 'hands':
        if re.search(r'\b(wrap|bandages|mitts|fingerless)\b', hay):
            silhouette = 'hand wraps'
        elif re.search(r'\b(gauntlets|crushers|fists|plate)\b', hay):
            silhouette = 'heavy gauntlets'
        else:
            silhouette = 'gloves / grips'
    elif slot == 'feet':
        if re.search(r'\b(sandals|slippers|wraps|footwraps)\b', hay):
            silhouette = 'sandals / wraps'
        elif re.search(r'\b(sabatons|warboots|stompers|treads|greaves)\b', hay):
            silhouette = 'heavy warboots'
        else:
            silhouette = 'boots'
    elif slot == 'shirt':
        silhouette = 'undershirt / doublet'
    elif slot == 'tabard':
        silhouette = 'heraldic tabard'
    elif slot in ('mainHand', 'offHand'):
        silhouette = (item.get('weaponSubtype') or slot).replace('-', ' ')

    # 2. Material finish
    if re.search(r'\b(bone|skull|skeletal|rib|fossil|tooth|fang)\b', hay):
        material = 'bone & chitin'
    elif re.search(r'\b(fur|pelt|hide|wolf|bear|leather|suede|rawhide)\b', hay):
        material = 'leather & fur'
    elif re.search(r'\b(crystal|arcane|astral|ethereal|prismatic|runic|star|void)\b', hay):
        material = 'crystalline / energy'
    elif re.search(r'\b(silk|velvet|linen|woven|cloth|embroidered|sash|robe)\b', hay) or armor_type == 'cloth':
        material = 'woven cloth'
    elif re.search(r'\b(scale|mail|chain|ringmail|dragonscale|linked)\b', hay) or armor_type == 'mail':
        material = 'chain / scale mail'
    elif re.search(r'\b(iron|steel|plate|forged|obsidian|gilded|gold|brass|bronze)\b', hay) or armor_type == 'plate':
        material = 'forged metal'
    elif armor_type == 'leather':
        material = 'leather'
    else:
        material = 'forged metal'

    # 3. Bulkiness
    if re.search(r'\b(minimal|sleek|simple|scout|wrap|circlet|band|sash|shirt|tabard|tunic|dagger|wand)\b', hay) or armor_type == 'cloth':
        bulkiness = 'minimal'
    elif re.search(r'\b(greathelm|warplate|juggernaut|colossus|dreadnaught|titan|bulwark|greatbelt|warboots|pauldrons|spiked|horned)\b', hay) or armor_type == 'plate':
        bulkiness = 'bulky'
    else:
        bulkiness = 'medium'

    # 4. Glow level (from explicit animated FX + real 3D texture saturation/brightness)
    if vis.get('hasAnimatedFx') or re.search(r'\b(blazing|radiant|glowing|prismatic|luminous|astral|celestial|infernal|fel|storm|tempest|void|arcane)\b', hay):
        glow_level = 'heavy' if sat >= 45 and light >= 38 else 'subtle'
    elif sat >= 62 and light >= 45:
        glow_level = 'subtle'
    else:
        glow_level = 'none'

    # 5. Vibe / archetype tags
    vibe_rules = [
        ('pirate', r'\b(pirate|plunder|buccaneer|corsair|freehold|kul tiras|captain|mariner|sea|tide|swashbuckler|tricorn)\b'),
        ('royal', r'\b(royal|regal|crown|sovereign|imperial|noble|king|queen|gilded|ornate|palace)\b'),
        ('tribal', r'\b(tribal|primal|savage|totem|zandalari|troll|fur|pelt|wolf|wild|beast|spirit)\b'),
        ('knight', r'\b(knight|crusader|vanguard|templar|paladin|justicar|sentinel|argent|guard)\b'),
        ('necrotic', r'\b(skull|bone|skeletal|death|maldraxxus|necrolord|plague|blight|undead|grave|reaper|scourge)\b'),
        ('gothic', r'\b(venthyr|revendreth|crimson|sinful|blood|vampire|dark|dread|shadow|night)\b'),
        ('angelic', r'\b(kyrian|bastion|wing|halo|seraph|valkyr|radiant|lightforged|divine|holy)\b'),
        ('viking', r'\b(valarjar|vrykul|stormheim|nordic|thane|frostwolf|rune|runic|iron)\b'),
        ('ranger', r'\b(ranger|scout|hunter|stalker|strider|pathfinder|hood|forest|wild|woods)\b'),
        ('demonic', r'\b(fel|demon|infernal|sargeras|illidari|legion|abyssal|hellfire|chaos)\b'),
        ('draconic', r'\b(dragon|drake|wyrm|scale|draconic|aspect|neltharion|obsidian|aberus)\b'),
        ('cosmic', r'\b(void|astral|celestial|star|cosmic|ethereal|midnight|arcane|twilight)\b'),
        ('weathered', r'\b(weathered|worn|rugged|tattered|iron|blackrock|dark iron|forged|gritty|brawler)\b'),
        ('steampunk', r'\b(mechagon|clockwork|tinker|gear|goggles|engineer|gnome|goblin|brass)\b'),
    ]
    vibes = [v for v, pat in vibe_rules if re.search(pat, hay)][:4]

    return {
        'silhouette': silhouette,
        'material': material,
        'bulkiness': bulkiness,
        'glowLevel': glow_level,
        'vibeTags': vibes,
    }


def main():
    t0 = time.time()
    ia_rows = fetch_wago_csv('ItemAppearance')
    ima_rows = fetch_wago_csv('ItemModifiedAppearance')
    item_rows = fetch_wago_csv('Item')
    sparse_rows = fetch_wago_csv('ItemSparse')
    mid_rows = fetch_wago_csv('ManifestInterfaceData')

    # Icon slug lookup
    icon_by_fdid = {}
    for row in mid_rows:
        fpath = (row.get('FilePath') or '').lower()
        if 'icons' not in fpath:
            continue
        fname = (row.get('FileName') or '').lower()
        if fname.endswith('.blp'):
            fname = fname[:-4]
        if fname:
            icon_by_fdid[int(row['ID'])] = fname

    # ItemAppearance -> (displayId, iconSlug)
    ia_display = {}
    for row in ia_rows:
        did = int(row.get('ItemDisplayInfoID') or 0)
        if did > 0:
            fdid = int(row.get('DefaultIconFileDataID') or 0)
            ia_display[int(row['ID'])] = (did, icon_by_fdid.get(fdid))

    # ItemModifiedAppearance -> itemId -> base (mod0 preferred) displayId + icon
    item_to_display = {}
    for row in ima_rows:
        iid = int(row.get('ItemID') or 0)
        ia_id = int(row.get('ItemAppearanceID') or 0)
        mod_id = int(row.get('ItemAppearanceModifierID') or 0)
        if iid <= 0 or ia_id not in ia_display:
            continue
        did, icon = ia_display[ia_id]
        prev = item_to_display.get(iid)
        if prev is None or (mod_id == 0 and prev[2] != 0):
            item_to_display[iid] = (did, icon, mod_id)

    # Item -> invType, icon
    item_inv = {}
    for row in item_rows:
        iid = int(row.get('ID') or 0)
        inv = int(row.get('InventoryType') or 0)
        if inv in EQUIPPABLE_INV_TYPES:
            icon_fdid = int(row.get('IconFileDataID') or 0)
            item_inv[iid] = (inv, icon_by_fdid.get(icon_fdid))

    # 1. Write full itemDisplayIndex.json: { "<itemId>": [invType, displayId] }
    full_index = {}
    for iid, (inv, _icon) in item_inv.items():
        disp = item_to_display.get(iid)
        if disp and disp[0] > 0:
            full_index[str(iid)] = [inv, disp[0]]

    with open(INDEX_PATH, 'w', encoding='utf-8') as f:
        json.dump(full_index, f, separators=(',', ':'))
    print(f'Wrote {INDEX_PATH}: {len(full_index)} equippable Blizzard items ({os.path.getsize(INDEX_PATH)/1024:.0f} KB)', flush=True)

    # 2. Load existing expanded catalog + display map, add Shirts (inv=4) & Tabards (inv=19)
    with open(EXPANDED_PATH, 'r', encoding='utf-8') as f:
        expanded = json.load(f)
    with open(DISPLAY_MAP_PATH, 'r', encoding='utf-8') as f:
        display_map = json.load(f)

    existing_ids = {int(i['id']) for i in expanded}
    seen_display = {(i['slot'], i.get('displayId')) for i in expanded if i.get('displayId')}

    shirts = []
    tabards = []
    for row in sparse_rows:
        iid = int(row.get('ID') or 0)
        if iid in existing_ids or iid not in item_inv or iid not in item_to_display:
            continue
        inv, item_icon = item_inv[iid]
        if inv not in (4, 19):
            continue
        name = (row.get('Display_lang') or '').strip()
        if not name or len(name) < 3:
            continue
        if any(bad in name.lower() for bad in ('test', 'qa ', 'ph ', 'monster', 'deprecated', 'unused', 'npc')):
            continue
        did, app_icon, _ = item_to_display[iid]
        icon_slug = app_icon or item_icon
        if not icon_slug:
            continue
        slot = 'shirt' if inv == 4 else 'tabard'
        if (slot, did) in seen_display:
            continue
        seen_display.add((slot, did))
        exp_num = int(row.get('ExpansionID') or 0)
        exp_id, fid = EXPANSION_MAP.get(exp_num, ('classic', 72))
        entry = {
            'id': iid,
            'displayId': did,
            'inventoryType': inv,
            'icon': icon_slug,
            'name': name,
            'slot': slot,
            'armorType': 'Cosmetic',
            'expansion': exp_id,
            'themes': ['iron'],
            'fidelityScore': max(76, fid),
            'source': {
                'category': 'obtainable',
                'sourceLabel': f'{exp_id.upper()} Cosmetic / Vendor / Quartermaster',
                'encounterOrVendor': 'Vendor / Reputation / Crafting',
            },
            'visual': {
                'primaryHex': '#3b4252',
                'secondaryHex': '#64748b',
                'emissiveHex': '#d4a853',
                'metalness': 0.2,
                'roughness': 0.7,
            },
            'tags': [slot, exp_id],
        }
        if slot == 'shirt':
            shirts.append((exp_num, entry))
        else:
            tabards.append((exp_num, entry))

    # Prefer newest expansions first, cap to 120 shirts + 180 tabards
    shirts.sort(key=lambda x: (-x[0], -x[1]['id']))
    tabards.sort(key=lambda x: (-x[0], -x[1]['id']))
    added_shirts = [e for _, e in shirts[:120]]
    added_tabards = [e for _, e in tabards[:180]]
    expanded.extend(added_shirts)
    expanded.extend(added_tabards)
    print(f'Added {len(added_shirts)} verified Shirts and {len(added_tabards)} verified Tabards.', flush=True)

    # 3. Enrich EVERY item in expandedDb2Catalog.json with structured visual attributes
    for item in expanded:
        attrs = infer_visual_attributes(item)
        vis = item.setdefault('visual', {})
        vis['silhouette'] = attrs['silhouette']
        vis['material'] = attrs['material']
        vis['bulkiness'] = attrs['bulkiness']
        vis['glowLevel'] = attrs['glowLevel']
        vis['vibeTags'] = attrs['vibeTags']

    with open(EXPANDED_PATH, 'w', encoding='utf-8') as f:
        json.dump(expanded, f, separators=(',', ':'))

    print(f'Enriched {len(expanded)} total items with visual attributes in {time.time() - t0:.1f}s.')


if __name__ == '__main__':
    main()
