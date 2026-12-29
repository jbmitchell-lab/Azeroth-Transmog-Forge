#!/usr/bin/env python3
"""
Re-derives legacy visual.* fields (colorFamily, metalTrim, metalWarmth, bulkiness,
subdued, glowLevel, hasAnimatedFx, material, silhouette, accentColor) directly from
each item's verified 3D RichVisualSpec across all 6,190 items in expandedDb2Catalog.json.
"""
import json
import re

CATALOG_PATH = 'public/data/expandedDb2Catalog.json'

METAL_TO_TRIM = {
    'bright-gold': ('gold', 'warm'),
    'dull-bronze': ('bronze', 'warm'),
    'copper': ('copper', 'warm'),
    'polished-chrome': ('silver', 'cool'),
    'weathered-steel': ('silver', 'cool'),
    'oxidized-teal-steel': ('silver', 'cool'),
    'matte-dark-iron': ('dark-iron', 'neutral'),
    'none': ('none', 'neutral'),
}

COLOR_PATTERNS = [
    ('crimson', re.compile(r'\b(crimson|red|scarlet|maroon|burgundy|ruby|blood|rust|wine)\b', re.I)),
    ('flame', re.compile(r'\b(orange|ember|flame|amber|fiery|ochre|terracotta)\b', re.I)),
    ('gold', re.compile(r'\b(gold|golden|yellow|brass|gilded|sun|ochre|champagne|straw)\b', re.I)),
    ('emerald', re.compile(r'\b(green|emerald|fel|jade|olive|moss|forest|lime|sage|chartreuse)\b', re.I)),
    ('teal', re.compile(r'\b(teal|cyan|turquoise|aqua|seafoam|mint|verdigris)\b', re.I)),
    ('cobalt', re.compile(r'\b(blue|cobalt|navy|sapphire|azure|indigo|cerulean|frost|ice|slate blue)\b', re.I)),
    ('violet', re.compile(r'\b(purple|violet|magenta|lavender|plum|amethyst|void|pink|rose|lilac)\b', re.I)),
    ('bronze', re.compile(r'\b(brown|bronze|copper|tan|leather|mahogany|chestnut|khaki|beige|umber|taupe|earth)\b', re.I)),
    ('obsidian', re.compile(r'\b(black|obsidian|charcoal|ebony|soot|onyx|gunmetal|dark iron|dark grey|dark gray)\b', re.I)),
    ('silver', re.compile(r'\b(white|ivory|pearl|cream|bone|alabaster|silver|platinum|chrome|pale grey|light grey)\b', re.I)),
    ('steel', re.compile(r'\b(grey|gray|steel|iron|pewter|slate|ash|metallic)\b', re.I)),
]


def infer_color_family(text: str) -> str | None:
    if not text:
        return None
    for fam, rx in COLOR_PATTERNS:
        if rx.search(text):
            return fam
    return None


def main():
    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    updated = 0
    for it in catalog:
        rv = it.get('richVisual')
        if not rv:
            continue
        v = it.setdefault('visual', {})

        dom = rv.get('dominantColors') or []
        dom_str = ' '.join(dom) if isinstance(dom, list) else str(dom)
        trim_acc = rv.get('trimAndAccents') or []
        trim_str = ' '.join(trim_acc) if isinstance(trim_acc, list) else str(trim_acc)

        primary_fam = infer_color_family(dom[0] if isinstance(dom, list) and dom else dom_str) or infer_color_family(dom_str)
        if primary_fam:
            v['colorFamily'] = primary_fam

        glow_obj = rv.get('glow') or {}
        glow_level = glow_obj.get('level') or 'none'
        glow_color = glow_obj.get('color') or ''
        accent_fam = infer_color_family(glow_color) or infer_color_family(trim_str)
        if accent_fam:
            v['accentColor'] = accent_fam

        mf = (rv.get('metalFinish') or 'none').strip().lower()
        trim_val, warmth_val = METAL_TO_TRIM.get(mf, ('none', 'neutral'))
        v['metalTrim'] = trim_val
        v['metalWarmth'] = warmth_val

        bulk = rv.get('bulkiness')
        if bulk in ('minimal', 'moderate', 'bulky', 'oversized'):
            v['bulkiness'] = bulk

        v['glowLevel'] = glow_level if glow_level in ('none', 'subtle', 'heavy') else 'none'
        v['hasAnimatedFx'] = (rv.get('particleFx', 'none') != 'none') or (v['glowLevel'] == 'heavy')
        v['subdued'] = (rv.get('saturation') == 'muted') and (v['glowLevel'] == 'none')
        v['visionVerified'] = True

        if rv.get('primaryMaterial'):
            v['material'] = rv['primaryMaterial']
        if rv.get('silhouette'):
            v['silhouette'] = rv['silhouette']

        updated += 1

    with open(CATALOG_PATH, 'w') as f:
        json.dump(catalog, f, separators=(',', ':'))

    print(f'Synced legacy visual.* fields from verified 3D RichVisualSpec on {updated}/{len(catalog)} items.')


if __name__ == '__main__':
    main()
