#!/usr/bin/env python3
"""
Extracts real visual color palettes (dominant hex, secondary hex, accent hex,
HSL tuple, colorFamily, and colorTags) from official Blizzard WoW item icons
for all items in public/data/expandedDb2Catalog.json and src/data/db2DisplayMap.json.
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
CACHE_DIR = '/tmp/atf-icon-color-cache'
os.makedirs(CACHE_DIR, exist_ok=True)

USER_AGENT = 'AzerothTransmogForge/2.0 (https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)'


def rgb_to_hex(r: int, g: int, b: int) -> str:
    return f'#{max(0, min(255, r)):02x}{max(0, min(255, g)):02x}{max(0, min(255, b)):02x}'


def classify_color_family(h_deg: float, s: float, v: float) -> str:
    """Classify an HSV pixel/centroid into one of 11 WoW transmog color families."""
    if s < 0.20:
        if v < 0.34:
            return 'obsidian'
        if v < 0.64:
            return 'steel'
        return 'silver'
    # Low-value warm browns/bronzes
    if 15 <= h_deg < 48 and (v < 0.52 or s < 0.42):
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


def analyze_icon_bytes(data: bytes) -> dict | None:
    try:
        img = Image.open(io.BytesIO(data)).convert('RGB')
    except Exception:
        return None

    w, h = img.size
    # Crop inner 72% to strip WoW's dark icon border & corner shadow
    mx, my = max(1, int(w * 0.14)), max(1, int(h * 0.14))
    crop = img.crop((mx, my, w - mx, h - my)).resize((24, 24), Image.Resampling.BILINEAR)
    pixels = list(crop.getdata())

    fg_pixels = []
    chroma_bins = Counter()
    chroma_rgb = {}
    family_counts = Counter()
    accent_best = (0.0, (180, 180, 180))

    for r, g, b in pixels:
        rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
        hh, ss, vv = colorsys.rgb_to_hsv(rf, gf, bf)
        if vv < 0.13:
            continue  # pure dark background
        h_deg = hh * 360.0
        fg_pixels.append((r, g, b, h_deg, ss, vv))
        fam = classify_color_family(h_deg, ss, vv)
        family_counts[fam] += 1

        if ss >= 0.22 and vv >= 0.18:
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
        return {
            'primaryHex': '#2a2e38',
            'secondaryHex': '#4b5563',
            'emissiveHex': '#94a3b8',
            'colorFamily': 'obsidian',
            'paletteHsl': [220, 12, 20],
            'colorTags': ['obsidian', 'black', 'charcoal'],
        }

    # Dominant chromatic bin vs neutral average
    total_fg = len(fg_pixels)
    chroma_ratio = sum(1 for p in fg_pixels if p[4] >= 0.22) / total_fg

    if chroma_bins and chroma_ratio >= 0.26:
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

    # Convert primary RGB to HSL for perceptual harmony math
    hh_p, ll_p, ss_p = colorsys.rgb_to_hls(pr / 255.0, pg / 255.0, pb / 255.0)
    _, ss_v, vv_v = colorsys.rgb_to_hsv(pr / 255.0, pg / 255.0, pb / 255.0)
    primary_family = classify_color_family(hh_p * 360.0, ss_v, vv_v)

    # Top 2 visual families for tags (so crimson+gold items get both crimson and gold!)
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
    return {
        'primaryHex': rgb_to_hex(pr, pg, pb),
        'secondaryHex': rgb_to_hex(sr, sg, sb),
        'emissiveHex': rgb_to_hex(ar, ag, ab),
        'colorFamily': primary_family,
        'paletteHsl': [round(hh_p * 360), round(ss_p * 100), round(ll_p * 100)],
        'colorTags': tags[:4],
    }


def fetch_and_analyze(slug: str) -> tuple[str, dict | None]:
    cache_file = os.path.join(CACHE_DIR, f'{slug}.json')
    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                return slug, json.load(f)
        except Exception:
            pass

    url = f'https://wow.zamimg.com/images/wow/icons/large/{slug}.jpg'
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = resp.read()
            res = analyze_icon_bytes(data)
            if res:
                with open(cache_file, 'w', encoding='utf-8') as f:
                    json.dump(res, f, separators=(',', ':'))
            return slug, res
        except Exception:
            if attempt < 2:
                time.sleep(0.4 * (attempt + 1))
    return slug, None


def main():
    with open(EXPANDED_PATH, 'r', encoding='utf-8') as f:
        expanded = json.load(f)
    with open(DISPLAY_MAP_PATH, 'r', encoding='utf-8') as f:
        display_map = json.load(f)

    slugs = set()
    for item in expanded:
        if item.get('icon'):
            slugs.add(item['icon'])
    for meta in display_map.values():
        if meta.get('icon'):
            slugs.add(meta['icon'])

    slug_list = sorted(slugs)
    print(f'Extracting real visual palettes for {len(slug_list)} unique Blizzard icons...')

    results = {}
    t0 = time.time()
    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        for slug, res in pool.map(fetch_and_analyze, slug_list):
            done += 1
            if res:
                results[slug] = res
            if done % 500 == 0 or done == len(slug_list):
                print(f'  {done}/{len(slug_list)} ({len(results)} ok) in {time.time() - t0:.1f}s', flush=True)

    # Hydrate expandedDb2Catalog.json with real visual colors & tags
    fam_dist = Counter()
    updated_exp = 0
    for item in expanded:
        slug = item.get('icon')
        pal = results.get(slug) if slug else None
        if not pal:
            continue
        vis = item.setdefault('visual', {})
        vis['primaryHex'] = pal['primaryHex']
        vis['secondaryHex'] = pal['secondaryHex']
        vis['emissiveHex'] = pal['emissiveHex']
        vis['colorFamily'] = pal['colorFamily']
        vis['paletteHsl'] = pal['paletteHsl']
        tags = list(item.get('tags') or [])
        for ct in pal['colorTags']:
            if ct not in tags:
                tags.append(ct)
        item['tags'] = tags
        fam_dist[pal['colorFamily']] += 1
        updated_exp += 1

    # Hydrate db2DisplayMap.json for the 193 hand-curated items as well
    updated_dm = 0
    for item_id, meta in display_map.items():
        slug = meta.get('icon')
        pal = results.get(slug) if slug else None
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

    print(f'Updated {updated_exp}/{len(expanded)} expanded items and {updated_dm}/{len(display_map)} curated items.')
    print('Color family distribution:', dict(fam_dist.most_common()))


if __name__ == '__main__':
    main()
