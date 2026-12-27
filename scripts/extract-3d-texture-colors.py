#!/usr/bin/env python3
"""
Extracts TRUE in-game 3D visual color palettes directly from Blizzard's 3D armor/weapon
diffuse textures (textures/<FileDataId>.webp) referenced by each item's displayId metadata
(meta/armor/<invType>/<displayId>.json and meta/item/<displayId>.json).

Unlike 2D icons, these are the literal UV-mapped diffuse textures rendered onto the 3D
character mesh — eliminating shared-icon recolor mismatches and icon background glows.
"""
import colorsys
import concurrent.futures
import io
import json
import os
import time
import urllib.request
from collections import Counter
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPANDED_PATH = os.path.join(ROOT, 'public/data/expandedDb2Catalog.json')
DISPLAY_MAP_PATH = os.path.join(ROOT, 'src/data/db2DisplayMap.json')
CACHE_DIR = '/tmp/atf-3d-tex-cache'
META_CACHE = os.path.join(CACHE_DIR, 'meta')
TEX_CACHE = os.path.join(CACHE_DIR, 'tex')
os.makedirs(META_CACHE, exist_ok=True)
os.makedirs(TEX_CACHE, exist_ok=True)

USER_AGENT = 'AzerothTransmogForge/2.0 (https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'
ARMOR_INV_TYPES = {1, 3, 4, 5, 6, 7, 8, 9, 10, 16, 19, 20}

COLOR_FAMILY_TAGS = {
    'crimson': ['crimson', 'red', 'blood'],
    'flame': ['orange', 'ember', 'amber'],
    'gold': ['gold', 'gilded', 'yellow'],
    'bronze': ['bronze', 'copper', 'brown'],
    'emerald': ['emerald', 'green', 'fel'],
    'teal': ['teal', 'cyan', 'turquoise'],
    'cobalt': ['cobalt', 'blue', 'azure'],
    'violet': ['violet', 'purple', 'void'],
    'obsidian': ['obsidian', 'black', 'charcoal'],
    'steel': ['steel', 'iron', 'gray'],
    'silver': ['silver', 'white', 'ivory'],
}
ALL_COLOR_TAGS = {t for tags in COLOR_FAMILY_TAGS.values() for t in tags}


def rgb_to_hex(r: int, g: int, b: int) -> str:
    return f'#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}'


def classify_color_family(h_deg: float, s: float, v: float) -> str:
    if s < 0.18:
        if v < 0.34:
            return 'obsidian'
        if v < 0.64:
            return 'steel'
        return 'silver'
    if 15 <= h_deg < 48 and (v < 0.50 or s < 0.40):
        return 'bronze'
    if h_deg < 14 or h_deg >= 338:
        return 'crimson'
    if 14 <= h_deg < 36:
        return 'flame'
    if 36 <= h_deg < 66:
        return 'gold'
    if 66 <= h_deg < 158:
        return 'emerald'
    if 158 <= h_deg < 200:
        return 'teal'
    if 200 <= h_deg < 252:
        return 'cobalt'
    if 252 <= h_deg < 338:
        return 'violet'
    return 'steel'


def fetch_bytes(url: str) -> bytes | None:
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
            with urllib.request.urlopen(req, timeout=14) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if attempt < 2:
                time.sleep(0.5 * (attempt + 1))
        except Exception:
            if attempt < 2:
                time.sleep(0.5 * (attempt + 1))
    return None


def get_texture_ids_for_meta(inv_type: int, display_id: int) -> list[int]:
    is_armor = inv_type in ARMOR_INV_TYPES
    cache_key = f'a_{inv_type}_{display_id}' if is_armor else f'i_{display_id}'
    cache_file = os.path.join(META_CACHE, f'{cache_key}.json')
    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass

    meta_path = f'meta/armor/{inv_type}/{display_id}.json' if is_armor else f'meta/item/{display_id}.json'
    raw = fetch_bytes(f'https://wow.zamimg.com/modelviewer/live/{meta_path}')
    tex_ids: list[int] = []
    if raw:
        try:
            d = json.loads(raw.decode('utf-8'))
            # 1. Direct 3D mesh diffuse textures (Shoulders, Helms, Weapons, Shields, 3D attachments)
            for key in ('Textures', 'Textures2'):
                tmap = d.get(key)
                if isinstance(tmap, dict):
                    for v in tmap.values():
                        if isinstance(v, int) and v > 0 and v not in tex_ids:
                            tex_ids.append(v)
            # 2. Baked body component textures resolved via TextureFiles -> FileDataId
            tfiles = d.get('TextureFiles')
            if isinstance(tfiles, dict):
                for entries in tfiles.values():
                    if isinstance(entries, list) and entries:
                        fdid = entries[0].get('FileDataId')
                        if isinstance(fdid, int) and fdid > 0 and fdid not in tex_ids:
                            tex_ids.append(fdid)
                            if len(tex_ids) >= 2:
                                break
        except Exception:
            pass

    tex_ids = tex_ids[:2]
    try:
        with open(cache_file, 'w', encoding='utf-8') as f:
            json.dump(tex_ids, f)
    except Exception:
        pass
    return tex_ids


def analyze_3d_texture(fdid: int) -> dict | None:
    cache_file = os.path.join(TEX_CACHE, f'{fdid}.json')
    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass

    raw = fetch_bytes(f'https://wow.zamimg.com/modelviewer/live/textures/{fdid}.webp')
    if not raw:
        return None
    try:
        img = Image.open(io.BytesIO(raw)).convert('RGBA').resize((48, 48), Image.Resampling.BILINEAR)
    except Exception:
        return None

    pixels = list(img.get_flattened_data()) if hasattr(img, 'get_flattened_data') else list(img.getdata())

    fg_pixels = []
    chroma_bins = Counter()
    chroma_rgb = {}
    family_counts = Counter()
    accent_best = (0.0, (180, 180, 180))

    for r, g, b, a in pixels:
        if a < 128:
            continue  # Skip transparent UV background
        rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
        hh, ss, vv = colorsys.rgb_to_hsv(rf, gf, bf)
        if vv < 0.09:
            continue  # Skip pure black UV gutter
        h_deg = hh * 360.0
        fg_pixels.append((r, g, b, h_deg, ss, vv))
        fam = classify_color_family(h_deg, ss, vv)
        family_counts[fam] += 1

        if ss >= 0.20 and vv >= 0.16:
            bidx = int(h_deg // 15) % 24
            weight = ss * vv
            chroma_bins[bidx] += weight
            acc = chroma_rgb.get(bidx)
            if acc is None:
                chroma_rgb[bidx] = [r * weight, g * weight, b * weight, weight]
            else:
                acc[0] += r * weight
                acc[1] += g * weight
                acc[2] += b * weight
                acc[3] += weight

        accent_score = ss * ss * vv
        if accent_score > accent_best[0]:
            accent_best = (accent_score, (r, g, b))

    if not fg_pixels:
        return None

    total_fg = len(fg_pixels)
    chroma_ratio = sum(1 for p in fg_pixels if p[4] >= 0.20) / total_fg

    if chroma_bins and chroma_ratio >= 0.22:
        top_bins = chroma_bins.most_common(2)
        b0 = top_bins[0][0]
        r0, g0, bl0, w0 = chroma_rgb[b0]
        pr, pg, pb = int(r0 / w0), int(g0 / w0), int(bl0 / w0)

        if len(top_bins) > 1 and top_bins[1][1] >= top_bins[0][1] * 0.35:
            b1 = top_bins[1][0]
            r1, g1, bl1, w1 = chroma_rgb[b1]
            sr, sg, sb = int(r1 / w1), int(g1 / w1), int(bl1 / w1)
        else:
            sr = int(sum(p[0] for p in fg_pixels) / total_fg)
            sg = int(sum(p[1] for p in fg_pixels) / total_fg)
            sb = int(sum(p[2] for p in fg_pixels) / total_fg)
    else:
        pr = int(sum(p[0] for p in fg_pixels) / total_fg)
        pg = int(sum(p[1] for p in fg_pixels) / total_fg)
        pb = int(sum(p[2] for p in fg_pixels) / total_fg)
        sr, sg, sb = min(255, int(pr * 1.18)), min(255, int(pg * 1.18)), min(255, int(pb * 1.18))

    hh_p, ll_p, ss_p = colorsys.rgb_to_hls(pr / 255.0, pg / 255.0, pb / 255.0)
    _, ss_v, vv_v = colorsys.rgb_to_hsv(pr / 255.0, pg / 255.0, pb / 255.0)
    primary_family = classify_color_family(hh_p * 360.0, ss_v, vv_v)

    top_fams = [primary_family]
    for fam, cnt in family_counts.most_common(3):
        if fam not in top_fams and cnt >= total_fg * 0.16:
            top_fams.append(fam)
        if len(top_fams) >= 2:
            break

    tags = []
    for fam in top_fams:
        for t in COLOR_FAMILY_TAGS.get(fam, []):
            if t not in tags:
                tags.append(t)

    ar, ag, ab = accent_best[1]
    res = {
        'primaryHex': rgb_to_hex(pr, pg, pb),
        'secondaryHex': rgb_to_hex(sr, sg, sb),
        'emissiveHex': rgb_to_hex(ar, ag, ab),
        'colorFamily': primary_family,
        'paletteHsl': [round(hh_p * 360), round(ss_p * 100), round(ll_p * 100)],
        'colorTags': tags[:4],
    }
    try:
        with open(cache_file, 'w', encoding='utf-8') as f:
            json.dump(res, f, separators=(',', ':'))
    except Exception:
        pass
    return res


def main():
    with open(EXPANDED_PATH, 'r', encoding='utf-8') as f:
        expanded = json.load(f)
    with open(DISPLAY_MAP_PATH, 'r', encoding='utf-8') as f:
        display_map = json.load(f)

    # Collect unique (invType, displayId) pairs
    pairs = set()
    for item in expanded:
        did = item.get('displayId')
        inv = item.get('inventoryType')
        if did and inv:
            pairs.add((int(inv), int(did)))
    for meta in display_map.values():
        did = meta.get('displayId')
        inv = meta.get('inventoryType')
        if did and inv:
            pairs.add((int(inv), int(did)))

    pair_list = sorted(pairs)
    print(f'Phase 1: Resolving 3D texture FileDataIDs for {len(pair_list)} unique (invType, displayId) models...', flush=True)
    t0 = time.time()
    pair_to_tex: dict[tuple[int, int], list[int]] = {}
    all_tex_ids = set()
    done = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        futs = {pool.submit(get_texture_ids_for_meta, inv, did): (inv, did) for inv, did in pair_list}
        for fut in concurrent.futures.as_completed(futs):
            pair = futs[fut]
            tids = fut.result() or []
            pair_to_tex[pair] = tids
            if tids:
                all_tex_ids.add(tids[0])
            done += 1
            if done % 800 == 0 or done == len(pair_list):
                print(f'  meta {done}/{len(pair_list)} -> {len(all_tex_ids)} unique 3D textures ({time.time() - t0:.1f}s)', flush=True)

    tex_list = sorted(all_tex_ids)
    print(f'Phase 2: Sampling {len(tex_list)} unique 3D in-game .webp diffuse textures...', flush=True)
    t1 = time.time()
    tex_palettes: dict[int, dict] = {}
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        for fdid, res in zip(tex_list, pool.map(analyze_3d_texture, tex_list)):
            done += 1
            if res:
                tex_palettes[fdid] = res
            if done % 600 == 0 or done == len(tex_list):
                print(f'  tex {done}/{len(tex_list)} ({len(tex_palettes)} ok) in {time.time() - t1:.1f}s', flush=True)

    # Apply true 3D diffuse texture palettes to expandedDb2Catalog.json
    fam_dist = Counter()
    updated_exp = 0
    changed_from_icon = 0
    for item in expanded:
        did = item.get('displayId')
        inv = item.get('inventoryType')
        if not did or not inv:
            continue
        tids = pair_to_tex.get((int(inv), int(did))) or []
        pal = next((tex_palettes[t] for t in tids if t in tex_palettes), None)
        if not pal:
            continue
        vis = item.setdefault('visual', {})
        old_fam = vis.get('colorFamily')
        if old_fam and old_fam != pal['colorFamily']:
            changed_from_icon += 1
        vis['primaryHex'] = pal['primaryHex']
        vis['secondaryHex'] = pal['secondaryHex']
        vis['emissiveHex'] = pal['emissiveHex']
        vis['colorFamily'] = pal['colorFamily']
        vis['paletteHsl'] = pal['paletteHsl']
        # Replace old icon color tags with true 3D texture color tags
        base_tags = [t for t in (item.get('tags') or []) if t not in ALL_COLOR_TAGS]
        for ct in pal['colorTags']:
            if ct not in base_tags:
                base_tags.append(ct)
        item['tags'] = base_tags
        fam_dist[pal['colorFamily']] += 1
        updated_exp += 1

    # Apply to curated db2DisplayMap.json
    updated_dm = 0
    for item_id, meta in display_map.items():
        did = meta.get('displayId')
        inv = meta.get('inventoryType')
        if not did or not inv:
            continue
        tids = pair_to_tex.get((int(inv), int(did))) or []
        pal = next((tex_palettes[t] for t in tids if t in tex_palettes), None)
        if not pal:
            continue
        meta['colorFamily'] = pal['colorFamily']
        meta['paletteHsl'] = pal['paletteHsl']
        meta['colorTags'] = pal['colorTags']
        meta['iconPrimaryHex'] = pal['primaryHex']
        meta['iconSecondaryHex'] = pal['secondaryHex']
        updated_dm += 1

    with open(EXPANDED_PATH, 'w', encoding='utf-8') as f:
        json.dump(expanded, f, separators=(',', ':'))
    with open(DISPLAY_MAP_PATH, 'w', encoding='utf-8') as f:
        json.dump(display_map, f, indent=2)

    print(f'Done! Updated {updated_exp}/{len(expanded)} expanded items ({changed_from_icon} corrected vs 2D icon!) and {updated_dm}/{len(display_map)} curated items.')
    print('3D Texture Color Distribution:', dict(fam_dist.most_common()))


if __name__ == '__main__':
    main()
