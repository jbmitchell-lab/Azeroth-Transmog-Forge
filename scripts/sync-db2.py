#!/usr/bin/env python3
"""
Syncs verified Blizzard Retail DB2 data from wago.tools into:
  1. src/data/db2DisplayMap.json      - Exact DisplayInfoID & InventoryType for curated items
  2. src/data/expandedDb2Catalog.json - ~1,500+ verified Legion-Midnight armor & weapon items
                                        with real Blizzard 3D Display IDs, weapon subtypes,
                                        robe/kilt flags, and theme tags.
"""
import csv
import io
import json
import os
import re
import urllib.request
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADERS = {'User-Agent': 'AzerothTransmogForge/2.0 (+https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'}

def fetch_csv(table):
    url = f'https://wago.tools/db2/{table}/csv'
    print(f'Fetching {table}...')
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read().decode('utf-8', errors='replace')

# Map Blizzard InventoryType -> our EquipSlot
INV_TO_SLOT = {
    1: 'head',
    3: 'shoulder',
    5: 'chest',
    20: 'chest',   # Robe!
    6: 'waist',
    7: 'legs',
    8: 'feet',
    9: 'wrist',
    10: 'hands',
    16: 'back',
    13: 'mainHand',
    15: 'mainHand',
    17: 'mainHand',
    21: 'mainHand',
    26: 'mainHand',
    14: 'offHand',
    22: 'offHand',
    23: 'offHand',
}

ARMOR_SUBCLASS = {
    1: 'Cloth',
    2: 'Leather',
    3: 'Mail',
    4: 'Plate',
    5: 'Cosmetic',
}

WEAPON_SUBCLASS = {
    0: '1h-axe',
    1: '2h-axe',
    2: 'bow',
    3: 'gun',
    4: '1h-mace',
    5: '2h-mace',
    6: 'polearm',
    7: '1h-sword',
    8: '2h-sword',
    9: 'warglaive',
    10: 'staff',
    13: 'fist',
    15: 'dagger',
    18: 'crossbow',
    19: 'wand',
}

# Blizzard ExpansionID (DB2) -> our ExpansionId
EXPANSION_MAP = {
    6: ('legion', 90),
    7: ('bfa', 92),
    8: ('shadowlands', 94),
    9: ('dragonflight', 96),
    10: ('tww', 98),
    11: ('midnight', 100),
}

# Approximate Wowhead appearance bonusId for common raid difficulty modifiers
MOD_TO_BONUS_AND_DIFF = {
    0: (0, 'Normal'),
    1: (1805, 'Heroic'),
    3: (1806, 'Mythic'),
    4: (3379, 'Raid Finder'),
}

THEME_RULES = [
    ('lightning', r'storm|thunder|lightning|tempest|skybreak|gale|zephyr|volt|spark|arc|shock|ra-den|cyclone|wind|maelstrom|cloud|fulminat'),
    ('fire', r'fire|flame|molten|lava|magma|ember|cinder|ash|scorch|pyro|inferno|burn|slag|hearth|furnace|volcan|sun|solar|forge|blaz|smolder|char'),
    ('void', r'void|shadow|midnight|eclipse|abyss|twilight|night|cosmic|null|nether|obscur|whisper|k\'aresh|umbral|dark|dusk|gloom|entrop'),
    ('frost', r'frost|ice|glaci|winter|rime|snow|chill|blizz|frozen|cold|lich|scourge|cryo|shiversleet|north|tundra|sleet'),
    ('light', r'light|holy|radian|seraph|angel|divine|sacred|dawn|aureate|lucent|gold|gilded|crusad|templar|verdict|virtue|vanguard|halo|sanct'),
    ('fel', r'fel|demon|legion|chaos|illidar|abyssal|infernal|hexflame|sarger|dread|fiend|vile|corrupt|plague|blight|venom|acid|doom'),
    ('nature', r'nature|emerald|forest|grove|wild|dream|leaf|bloom|thorn|bark|root|moss|flora|beast|lynx|wolf|eagle|stag|feather|jade|serpent|sylvan|primal'),
    ('arcane', r'arcane|astral|leyline|crystal|mana|star|celest|chrono|spell|violet|rune|prism|aether|amethyst|augur|ethereal'),
    ('iron', r'iron|steel|warlord|knight|obsidian|plate|gladiator|vanguard|titan|blackrock|anvil|hammer|bulwark|bastion|centurion|sculpt|blade|chain'),
]

THEME_COLORS = {
    'lightning': ('#19283d', '#7da4d1', '#38c8ff'),
    'fire': ('#2e1b17', '#b56a3b', '#f26b29'),
    'void': ('#141c2e', '#6f94c9', '#5a9cff'),
    'frost': ('#162636', '#7ba9c9', '#6bd8ff'),
    'light': ('#2b241a', '#deb559', '#ffe17d'),
    'fel': ('#18241a', '#639e60', '#5ce65c'),
    'nature': ('#172920', '#58ab80', '#3ed68c'),
    'arcane': ('#192540', '#7ca7de', '#63b3ff'),
    'iron': ('#23252b', '#a88a59', '#d8a750'),
}

def infer_themes(text):
    lower = text.lower()
    scored = []
    for theme, pat in THEME_RULES:
        hits = len(re.findall(pat, lower))
        if hits > 0:
            scored.append((hits, theme))
    scored.sort(reverse=True)
    themes = [t for _, t in scored[:3]]
    return themes if themes else ['iron']

def class_mask_to_ids(mask):
    if mask <= 0:
        return None
    ids = []
    for bit in range(13):
        if mask & (1 << bit):
            ids.append(bit + 1)
    return ids if ids and len(ids) < 13 else None

def main():
    # 1. Extract curated item IDs + bonusIds from src/data/itemCatalog.ts
    catalog_ts = open(os.path.join(ROOT, 'src/data/itemCatalog.ts'), 'r', encoding='utf-8').read()
    curated_entries = re.findall(r'\{\s*id:\s*(\d+),\s*(?:bonusId:\s*(\d+),)?', catalog_ts)
    curated_ids = {int(iid): (int(bid) if bid else 0) for iid, bid in curated_entries}
    print(f'Found {len(curated_ids)} curated items in itemCatalog.ts')

    # 2. Fetch core DB2 tables
    ia_csv = fetch_csv('ItemAppearance')
    ima_csv = fetch_csv('ItemModifiedAppearance')
    item_csv = fetch_csv('Item')
    tset_csv = fetch_csv('TransmogSet')
    tset_item_csv = fetch_csv('TransmogSetItem')
    item_sparse_csv = fetch_csv('ItemSparse')
    manifest_csv = fetch_csv('ManifestInterfaceData')

    # Index ManifestInterfaceData: FileDataID -> lowercase WoW icon slug (e.g. inv_helm_mail_raidshaman_q_01)
    icon_by_fdid = {}
    for row in csv.DictReader(io.StringIO(manifest_csv)):
        fpath = (row.get('FilePath') or '').lower()
        if 'icons' not in fpath:
            continue
        fname = (row.get('FileName') or '').strip().lower()
        if fname.endswith('.blp'):
            fname = fname[:-4]
        if fname:
            icon_by_fdid[int(row['ID'])] = fname
    print(f'Indexed {len(icon_by_fdid)} official Blizzard icon slugs from ManifestInterfaceData')

    # Index ItemAppearance: ID -> (ItemDisplayInfoID, iconSlug)
    ia_display = {}
    for row in csv.DictReader(io.StringIO(ia_csv)):
        did = int(row['ItemDisplayInfoID'] or 0)
        if did > 0:
            fdid = int(row.get('DefaultIconFileDataID') or 0)
            ia_display[int(row['ID'])] = (did, icon_by_fdid.get(fdid))
    print(f'Indexed {len(ia_display)} ItemAppearance display IDs')

    # Index ItemModifiedAppearance
    ima_by_id = {}         # ima_id -> (item_id, mod_id, display_id, icon)
    ima_by_item = defaultdict(list)  # item_id -> [(mod_id, display_id, ima_id, icon)]
    for row in csv.DictReader(io.StringIO(ima_csv)):
        ima_id = int(row['ID'])
        item_id = int(row['ItemID'])
        mod_id = int(row['ItemAppearanceModifierID'] or 0)
        app_id = int(row['ItemAppearanceID'] or 0)
        ia = ia_display.get(app_id)
        if ia:
            did, icon = ia
            ima_by_id[ima_id] = (item_id, mod_id, did, icon)
            ima_by_item[item_id].append((mod_id, did, ima_id, icon))
    print(f'Indexed {len(ima_by_id)} ItemModifiedAppearance rows')

    # Index Item table: ID -> (classId, subclassId, invType, iconFileDataId)
    item_meta = {}
    for row in csv.DictReader(io.StringIO(item_csv)):
        iid = int(row['ID'])
        cls_id = int(row['ClassID'] or 0)
        sub_id = int(row['SubclassID'] or 0)
        inv = int(row['InventoryType'] or 0)
        icon_fdid = int(row.get('IconFileDataID') or 0)
        if cls_id in (2, 4) and inv in INV_TO_SLOT:
            item_meta[iid] = (cls_id, sub_id, inv, icon_by_fdid.get(icon_fdid))
    print(f'Indexed {len(item_meta)} armor/weapon rows in Item DB2')

    # Build db2DisplayMap.json for all curated items!
    display_map = {}
    for iid, bonus_id in curated_ids.items():
        mods = ima_by_item.get(iid, [])
        meta = item_meta.get(iid)
        if not mods or not meta:
            continue
        cls_id, sub_id, inv, item_icon = meta
        preferred_mod = 3 if bonus_id == 3563 else 0
        chosen = next((m for m in mods if m[0] == preferred_mod), None)
        if not chosen:
            chosen = next((m for m in mods if m[0] == 9), mods[0])
        display_map[str(iid)] = {
            'displayId': chosen[1],
            'inventoryType': inv,
            'isRobe': inv == 20,
            'icon': chosen[3] or item_icon,
            'weaponSubtype': WEAPON_SUBCLASS.get(sub_id) if cls_id == 2 else ('shield' if (cls_id == 4 and sub_id == 6) else None),
        }

    with open(os.path.join(ROOT, 'src/data/db2DisplayMap.json'), 'w', encoding='utf-8') as f:
        json.dump(display_map, f, separators=(',', ':'))
    print(f'Wrote src/data/db2DisplayMap.json ({len(display_map)}/{len(curated_ids)} curated items matched)')

    # 3. Parse TransmogSet (Legion 6 -> Midnight 11)
    modern_sets = {}
    for row in csv.DictReader(io.StringIO(tset_csv)):
        exp_num = int(row['ExpansionID'] or 0)
        name = (row['Name_lang'] or '').strip()
        if exp_num not in EXPANSION_MAP or not name:
            continue
        if any(skip in name.lower() for skip in ['test', 'placeholder', 'nyi', 'deprecated', 'unused', 'ph ']):
            continue
        ts_id = int(row['ID'])
        flags = int(row['Flags'] or 0)
        cls_mask = int(row['ClassMask'] or 0)
        desc_id = int(row['ItemNameDescriptionID'] or 0)
        modern_sets[ts_id] = {
            'id': ts_id,
            'name': name,
            'exp_num': exp_num,
            'classMask': cls_mask,
            'flags': flags,
            'descId': desc_id,
        }
    print(f'Found {len(modern_sets)} modern TransmogSets (Legion-Midnight)')

    # Map ItemID -> set metadata from TransmogSetItem
    item_to_set = {}
    set_items_count = defaultdict(int)
    selected_ima_items = {}  # (item_id, mod_id) -> set_info + display_id
    for row in csv.DictReader(io.StringIO(tset_item_csv)):
        ts_id = int(row['TransmogSetID'] or 0)
        if ts_id not in modern_sets:
            continue
        ima_id = int(row['ItemModifiedAppearanceID'] or 0)
        info = ima_by_id.get(ima_id)
        if not info:
            continue
        item_id, mod_id, did, app_icon = info
        if item_id in curated_ids:
            continue
        meta = item_meta.get(item_id)
        if not meta:
            continue
        # Keep native base appearance (mod_id == 0) so Wowhead item links and in-app 3D displayId always match 1:1
        key = (item_id, mod_id)
        if key not in selected_ima_items and mod_id == 0:
            s = modern_sets[ts_id]
            selected_ima_items[key] = (s, did, meta, app_icon)
            item_to_set[item_id] = s
            set_items_count[ts_id] += 1

    # 4. Also grab high-poly modern Weapons & Shields (Legion-Midnight, ExpansionID 6..11) from ItemSparse!
    # Index names for selected set items AND select diverse modern weapons across all subclasses
    needed_item_ids = {iid for (iid, _) in selected_ima_items.keys()}
    item_names = {}
    weapon_buckets = defaultdict(list)  # (weaponSubtype, theme) -> list

    reader = csv.DictReader(io.StringIO(item_sparse_csv))
    for row in reader:
        iid = int(row['ID'])
        name = (row['Display_lang'] or '').strip()
        if not name or any(bad in name.lower() for bad in ['[ph]', 'deprecated', 'monster -', 'npc ', 'test ', 'unused']):
            continue

        if iid in needed_item_ids:
            item_names[iid] = (name, int(row['ExpansionID'] or 0), int(row['OverallQualityID'] or 3))
            continue

        # Collect modern Weapons & Shields (Legion..Midnight, Rare/Epic quality — skip class-locked qual-6 artifacts)
        if iid in curated_ids:
            continue
        meta = item_meta.get(iid)
        if not meta:
            continue
        cls_id, sub_id, inv, item_icon = meta
        exp_num = int(row['ExpansionID'] or 0)
        qual = int(row['OverallQualityID'] or 0)
        if exp_num not in EXPANSION_MAP or qual not in (3, 4):
            continue
        is_weapon_or_shield = (cls_id == 2 and sub_id in WEAPON_SUBCLASS) or (cls_id == 4 and sub_id == 6) or inv == 23
        if not is_weapon_or_shield:
            continue
        mods = ima_by_item.get(iid)
        if not mods:
            continue
        base_mod = next((m for m in mods if m[0] == 0), None)
        if not base_mod:
            continue
        wtype = WEAPON_SUBCLASS.get(sub_id) if cls_id == 2 else ('shield' if sub_id == 6 else 'offhand-frill')
        allow_cls = int(row.get('AllowableClass') or -1)
        explicit_classes = class_mask_to_ids(allow_cls) if allow_cls > 0 else None
        themes = infer_themes(name)
        bkey = (wtype, themes[0], exp_num)
        if len(weapon_buckets[bkey]) < 5:
            weapon_buckets[bkey].append({
                'id': iid,
                'name': name,
                'inv': inv,
                'wtype': wtype,
                'exp_num': exp_num,
                'did': base_mod[1],
                'icon': base_mod[3] or item_icon,
                'themes': themes,
                'explicitClasses': explicit_classes,
            })

    # 5. Assemble compact, clean expanded catalog across all armor types + weapons!
    expanded = []
    seen_display = set()
    slot_armor_cap = defaultdict(int)

    # First: add armor pieces from complete modern TransmogSets (prioritizing newest Midnight -> TWW -> DF -> SL -> BfA -> Legion)
    sorted_set_entries = sorted(
        selected_ima_items.items(),
        key=lambda kv: (-kv[1][0]['exp_num'], kv[0][1], kv[0][0]),
    )

    for (iid, mod_id), (s, did, meta, app_icon) in sorted_set_entries:
        if iid not in item_names:
            continue
        name, _, qual = item_names[iid]
        cls_id, sub_id, inv, item_icon = meta
        slot = INV_TO_SLOT.get(inv)
        if not slot or slot in ('mainHand', 'offHand'):
            continue
        armor_type = 'Cosmetic' if slot == 'back' else ARMOR_SUBCLASS.get(sub_id, 'Cosmetic')
        if (slot, did) in seen_display:
            continue

        # Balanced sampling across armor types, slots, expansions, and themes so bundle stays sleek
        exp_id, base_fid = EXPANSION_MAP[s['exp_num']]
        themes = infer_themes(f"{s['name']} {name}")
        bucket_key = (armor_type, slot, themes[0], exp_id)
        if slot_armor_cap[bucket_key] >= 5:
            continue
        slot_armor_cap[bucket_key] += 1
        seen_display.add((slot, did))

        diff_label = 'Mythic' if mod_id == 3 else ('Heroic' if mod_id == 1 else ('Raid Finder' if mod_id == 4 else 'Normal / Ensemble'))
        is_pvp = any(k in s['name'].lower() for k in ['gladiator', 'aspirant', 'combatant', 'pvp'])
        is_elite = 'elite' in s['name'].lower() or (s['flags'] & 4) != 0
        is_seasonal = any(k in s['name'].lower() for k in ['trading post', 'plunder', 'remix', 'timewalk', 'stormrider', 'lunar', 'brewfest', 'hallow'])

        if is_elite and s['exp_num'] < 11:
            cat = 'legacy'
            diff_label = 'Elite PvP (Retired)'
        elif is_seasonal:
            cat = 'seasonal'
        else:
            cat = 'obtainable'

        p_hex, s_hex, e_hex = THEME_COLORS[themes[0]]
        is_kilt_or_robe = (inv == 20) or any(w in name.lower() for w in ['robe', 'kilt', 'sarong', 'vestment', 'skirt', 'gown'])
        class_ids = class_mask_to_ids(s['classMask'])

        tags = list(dict.fromkeys([
            armor_type.lower(),
            exp_id,
            themes[0],
            'robe-kilt' if is_kilt_or_robe else 'pants-tunic',
            *( ['pvp'] if is_pvp else [] ),
            *( ['hood'] if 'hood' in name.lower() or 'cowl' in name.lower() else [] ),
            *( ['crown'] if 'crown' in name.lower() or 'circlet' in name.lower() or 'diadem' in name.lower() else [] ),
            *( ['helm'] if 'helm' in name.lower() or 'casque' in name.lower() or 'visor' in name.lower() else [] ),
        ]))

        icon_slug = app_icon or item_icon
        if not icon_slug:
            continue
        entry = {
            'id': iid,
            'displayId': did,
            'inventoryType': inv,
            'name': name,
            'slot': slot,
            'armorType': armor_type,
            'expansion': exp_id,
            'setId': f"db2-set-{s['id']}",
            'setName': s['name'],
            'themes': themes,
            'fidelityScore': min(100, base_fid + (1 if mod_id == 3 else 0)),
            'source': {
                'category': cat,
                'sourceLabel': s['name'],
                'encounterOrVendor': 'PvP Ensemble Vendor (Marks of Honor)' if (is_pvp and cat == 'obtainable') else (f"{exp_id.upper()} Raid / Catalyst / World"),
                'difficulty': diff_label,
            },
            'visual': {
                'primaryHex': p_hex,
                'secondaryHex': s_hex,
                'emissiveHex': e_hex,
                'metalness': 0.85 if armor_type == 'Plate' else (0.75 if armor_type == 'Mail' else 0.45),
                'roughness': 0.3 if armor_type in ('Plate', 'Mail') else 0.48,
                'isRobe': is_kilt_or_robe,
            },
            'tags': tags,
        }
        if icon_slug:
            entry['icon'] = icon_slug
        if class_ids:
            entry['classRestriction'] = class_ids
        expanded.append(entry)

    # Second: add diverse modern Weapons, Shields & Off-Hands across ALL weapon subtypes!
    WEAPON_CLASS_MAP = {
        '1h-axe': [1, 2, 3, 4, 6, 7, 10, 12, 13],
        '2h-axe': [1, 2, 3, 6, 7, 13],
        '1h-mace': [1, 2, 4, 5, 6, 7, 10, 11, 13],
        '2h-mace': [1, 2, 6, 7, 11, 13],
        '1h-sword': [1, 2, 3, 4, 6, 8, 9, 10, 12, 13],
        '2h-sword': [1, 2, 3, 6],
        'staff': [3, 5, 7, 8, 9, 10, 11, 13],
        'polearm': [1, 2, 3, 6, 10, 11],
        'dagger': [3, 4, 5, 7, 8, 9, 11, 13],
        'fist': [1, 3, 4, 7, 10, 11, 12, 13],
        'warglaive': [12],
        'bow': [3],
        'gun': [3],
        'crossbow': [3],
        'wand': [5, 8, 9],
        'shield': [1, 2, 7],
        'offhand-frill': [5, 7, 8, 9, 10, 11, 13],
    }

    weapon_count = 0
    for bkey, wlist in weapon_buckets.items():
        for w in wlist:
            if not w.get('icon'):
                continue  # unreleased/stub models have no icon and 404 in the viewer
            slot = INV_TO_SLOT.get(w['inv'], 'mainHand')
            if (slot, w['did']) in seen_display:
                continue
            seen_display.add((slot, w['did']))
            exp_id, base_fid = EXPANSION_MAP[w['exp_num']]
            p_hex, s_hex, e_hex = THEME_COLORS[w['themes'][0]]
            is_2h = w['inv'] in (15, 17, 26)
            base_classes = WEAPON_CLASS_MAP.get(w['wtype'])
            cls_list = w['explicitClasses'] if w.get('explicitClasses') else base_classes
            entry = {
                'id': w['id'],
                'displayId': w['did'],
                'inventoryType': w['inv'],
                'weaponSubtype': w['wtype'],
                'name': w['name'],
                'slot': slot,
                'armorType': 'Cosmetic',
                'classRestriction': cls_list,
                'expansion': exp_id,
                'themes': w['themes'],
                'fidelityScore': base_fid,
                'source': {
                    'category': 'obtainable',
                    'sourceLabel': f"{exp_id.upper()} Raid / Dungeon / Crafting",
                    'encounterOrVendor': 'Instance Boss Drop / Vendor',
                    'difficulty': 'Normal / Heroic / Mythic',
                },
                'visual': {
                    'primaryHex': p_hex,
                    'secondaryHex': s_hex,
                    'emissiveHex': e_hex,
                    'metalness': 0.85,
                    'roughness': 0.25,
                },
                'tags': [w['wtype'], '2h' if is_2h else '1h', exp_id, w['themes'][0]],
            }
            if w.get('icon'):
                entry['icon'] = w['icon']
            expanded.append(entry)
            weapon_count += 1

    out_dir = os.path.join(ROOT, 'public/data')
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, 'expandedDb2Catalog.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(expanded, f, separators=(',', ':'))

    size_kb = os.path.getsize(out_path) / 1024
    print(f'Wrote {out_path}: {len(expanded)} total verified items ({weapon_count} weapons/shields), {size_kb:.1f} KB')

if __name__ == '__main__':
    main()
