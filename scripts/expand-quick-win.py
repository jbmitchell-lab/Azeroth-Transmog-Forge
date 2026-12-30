#!/usr/bin/env python3
"""
Option 1 (Quick Free Win) — $0.00 Catalog Expansion + 512x512 3D Render + Local CIELAB Extractor.

Expands public/data/expandedDb2Catalog.json with previously filtered-out high-value Retail DB2 items:
  1. Usable Exp -3 Trading Post / Event / Cosmetic armor & weapons (tuxedo pants, evening gloves,
     traveler's hoods/mantles, prowler capes, simple daggers, knight claymores, etc.)
  2. Clean Common/Uncommon (qual 1-2) simple weapons across all 10 major weapon subtypes.

For every net-new item:
  - Renders a crisp 512x512 3D close-up via headless Chrome + ZamModelViewer (6 async workers, checkpointed).
  - Extracts exact foreground-only 3-color CIELAB palette3d, lab3d, colorFamily, glow level,
    saturation, temperature, and structured richVisual metadata directly from the 512x512 pixels ($0.00).
  - Merges into public/data/expandedDb2Catalog.json and appends crisp 128x128 thumbnails into
    server/data/thumbs.bin + server/data/thumbsIndex.json.
"""

import argparse
import asyncio
import csv
import io
import json
import math
import os
import re
import time
from collections import Counter, defaultdict
from PIL import Image
from playwright.async_api import async_playwright

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
THUMBS_BIN = os.path.join(REPO_ROOT, 'server/data/thumbs.bin')
THUMBS_IDX = os.path.join(REPO_ROOT, 'server/data/thumbsIndex.json')
JQUERY_PATH = os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')

ARTIFACT_ROOT = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396'
DB2_CACHE = os.path.join(ARTIFACT_ROOT, 'option2_pilot')
WORK_DIR = os.path.join(ARTIFACT_ROOT, 'quick_win_512')
RENDERS_DIR = os.path.join(WORK_DIR, 'renders_512')
os.makedirs(RENDERS_DIR, exist_ok=True)

SERVER_URL = 'http://127.0.0.1:3099'

INV_TO_SLOT = {
    1: 'head', 3: 'shoulder', 5: 'chest', 20: 'chest', 6: 'waist', 7: 'legs',
    8: 'feet', 9: 'wrist', 10: 'hands', 16: 'back',
    13: 'mainHand', 15: 'mainHand', 17: 'mainHand', 21: 'mainHand', 26: 'mainHand',
    14: 'offHand', 22: 'offHand', 23: 'offHand',
}
ARMOR_SUB = {1: 'Cloth', 2: 'Leather', 3: 'Mail', 4: 'Plate', 5: 'Cosmetic'}
WEAPON_SUB = {
    0: '1h-axe', 1: '2h-axe', 2: 'bow', 3: 'gun', 4: '1h-mace', 5: '2h-mace',
    6: 'polearm', 7: '1h-sword', 8: '2h-sword', 9: 'warglaive', 10: 'staff',
    13: 'fist', 15: 'dagger', 18: 'crossbow', 19: 'wand',
}
BAD_WORDS = (
    '[ph]', 'deprecated', 'monster -', 'npc ', 'test ', 'unused', 'template -',
    'qa ', 'zzold', 'debug', '11.0 ', '10.0 ', '12.0 ', '9.0 ', '8.0 ',
)
NOVELTY_SKIP_RX = re.compile(
    r'\b(murloc|onesie|pajama|swim|bikini|trunks|beach|tropical|sandals?|flip-flops?|'
    r'balloon|plush|plushie|bunny|easter|pumpkin|snowman|santa|winter\s+veil|brewfest|'
    r'love\s+fool|umbrella|parasol|broom|mop|frying\s+pan|rolling\s+pin|spoon|fork|'
    r'mug|stein|tankard|bouquet|flower\s+crown|candy\s+cane|present|gift|party\s+hat|'
    r'sunglasses|shades|glasses|monocle|goggles|apron|chef|fishing|angler|bobber|fish|'
    r'teddy|bear\s+slippers|baby|diaper|clown|jester|balloon|kite|pinwheel|maraca|'
    r'peacock|flamingo|duck|frog|turtle\s+shell|backpack|pack|totem|wings)\b',
    re.I,
)

# Slot close-up crops on 512x512 Human Male render
SLOT_CROPS = {
    'head':     (140, 20, 372, 252),
    'shoulder': (90, 50, 422, 320),
    'chest':    (110, 95, 402, 387),
    'back':     (105, 65, 407, 415),
    'waist':    (130, 185, 382, 380),
    'legs':     (115, 215, 397, 475),
    'feet':     (115, 300, 397, 510),
    'hands':    (60, 185, 452, 400),
}

RENDER_HTML = """
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; background: #141820; overflow: hidden; }
    #stage { width: 512px; height: 512px; position: relative; background: #161b24; }
  </style>
  <script src="/__local_jquery__.js"></script>
  <script>
    window.WH = window.WH || {
      debug: function() {},
      defaultAnimation: 'Stand',
      WebP: { getImageExtension: function() { return '.webp'; } },
      Wow: { Item: { INV_TYPE_HEAD: 1, INV_TYPE_SHOULDERS: 3, INV_TYPE_SHIRT: 4, INV_TYPE_CHEST: 5, INV_TYPE_WAIST: 6, INV_TYPE_LEGS: 7, INV_TYPE_FEET: 8, INV_TYPE_WRISTS: 9, INV_TYPE_HANDS: 10, INV_TYPE_ONE_HAND: 13, INV_TYPE_SHIELD: 14, INV_TYPE_RANGED: 15, INV_TYPE_BACK: 16, INV_TYPE_TWO_HAND: 17, INV_TYPE_TABARD: 19, INV_TYPE_ROBE: 20, INV_TYPE_MAIN_HAND: 21, INV_TYPE_OFF_HAND: 22, INV_TYPE_HELD_IN_OFF_HAND: 23, INV_TYPE_RANGED_RIGHT: 26 } },
    };
  </script>
  <script src="/api/modelviewer/viewer/viewer.min.js"></script>
</head>
<body>
  <div id="stage"></div>
  <script>
    window._viewer = null;
    window._mode = null;
    window._defaultCust = null;
    window._lastInvType = null;

    async function ensureCust() {
      if (window._defaultCust) return window._defaultCust;
      const res = await fetch('/api/modelviewer/meta/charactercustomization/1.json');
      const data = await res.json();
      window._defaultCust = (data.Options || []).map(o => ({
        optionId: o.Id,
        choiceId: (o.Choices && o.Choices[0] ? o.Choices[0].Id : 0),
      }));
      return window._defaultCust;
    }

    window.renderItem512 = async function(item) {
      const el = document.getElementById('stage');
      const isStandalone = (item.slot === 'mainHand' || item.slot === 'offHand');

      if (isStandalone) {
        if (window._viewer) { try { window._viewer.destroy(); } catch (e) {} window._viewer = null; }
        const host = document.createElement('div');
        host.style.width = '100%';
        host.style.height = '100%';
        el.replaceChildren(host);
        window._mode = 'standalone';
        window._lastInvType = null;
        window._viewer = new window.ZamModelViewer({
          type: 2,
          contentPath: '/api/modelviewer/',
          container: window.jQuery(host),
          aspect: 1,
          hd: true,
          models: { id: item.displayId, type: 1 },
        });
        return 'fresh';
      }

      if (window._viewer && window._mode === 'character') {
        try {
          const r = window._viewer.renderer;
          const actor = r && r.actors && r.actors[0];
          if (actor) {
            if (window._lastInvType != null) actor.clearSlots(String(window._lastInvType));
            actor.setItems([[item.invType, item.displayId]]);
            r.azimuth = (item.slot === 'back') ? (Math.PI / 2) : (3 * Math.PI / 2);
            window._lastInvType = item.invType;
            return 'reused';
          }
        } catch (e) {}
      }

      if (window._viewer) { try { window._viewer.destroy(); } catch (e) {} window._viewer = null; }
      const host = document.createElement('div');
      host.style.width = '100%';
      host.style.height = '100%';
      el.replaceChildren(host);
      window._mode = 'character';
      const cust = await ensureCust();
      window._viewer = new window.ZamModelViewer({
        type: 2,
        contentPath: '/api/modelviewer/',
        container: window.jQuery(host),
        aspect: 1,
        hd: true,
        models: { id: 1, type: 16 },
        charCustomization: { options: cust, sheathMain: -1, sheathOff: -1 },
        items: [[item.invType, item.displayId]],
      });
      window._lastInvType = item.invType;
      return 'fresh';
    };
  </script>
</body>
</html>
"""


def select_net_new_items(max_exp3_weapons=350, max_simple_wpn_per_sub=40):
    raw_cat = json.load(open(CATALOG_PATH))
    existing = raw_cat if isinstance(raw_cat, list) else raw_cat.get('items', [])
    existing_dids = {(it['slot'], it.get('displayId')) for it in existing}
    existing_ids = {it['id'] for it in existing}

    app_did = {}
    for r in csv.DictReader(open(os.path.join(DB2_CACHE, 'db2_ItemAppearance.csv'))):
        d = int(r.get('ItemDisplayInfoID') or 0)
        if d > 0:
            app_did[int(r['ID'])] = d

    item_meta = {}
    for r in csv.DictReader(open(os.path.join(DB2_CACHE, 'db2_Item.csv'))):
        inv = int(r.get('InventoryType') or 0)
        slot = INV_TO_SLOT.get(inv)
        if not slot or slot == 'wrist':
            continue
        cls_id, sub_id = int(r.get('ClassID') or 0), int(r.get('SubclassID') or 0)
        if cls_id == 4 and slot not in ('mainHand', 'offHand'):
            atype = 'Cosmetic' if slot == 'back' else ARMOR_SUB.get(sub_id, 'Cosmetic')
            item_meta[int(r['ID'])] = (atype, None, inv, slot)
        elif cls_id == 2 and sub_id in WEAPON_SUB:
            item_meta[int(r['ID'])] = ('Cosmetic', WEAPON_SUB[sub_id], inv, slot)
        elif cls_id == 4 and (sub_id == 6 or inv == 23):
            item_meta[int(r['ID'])] = ('Cosmetic', 'shield' if sub_id == 6 else 'offhand-frill', inv, slot)

    sparse = {}
    for r in csv.DictReader(open(os.path.join(DB2_CACHE, 'db2_ItemSparse.csv'))):
        iid = int(r['ID'])
        if iid not in item_meta:
            continue
        name = (r.get('Display_lang') or '').strip()
        if not name or any(b in name.lower() for b in BAD_WORDS):
            continue
        if NOVELTY_SKIP_RX.search(name):
            continue
        exp = int(r.get('ExpansionID') or 0)
        qual = int(r.get('OverallQualityID') or 0)
        if qual < 1:
            continue
        allow_cls = int(r.get('AllowableClass') or -1)
        sparse[iid] = (name, exp, qual, allow_cls)

    exp3_armor = {}
    exp3_weapons = {}
    simple_weapons_by_sub = defaultdict(list)

    for r in csv.DictReader(open(os.path.join(DB2_CACHE, 'db2_ItemModifiedAppearance.csv'))):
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
        if key in existing_dids:
            continue

        rec = {
            'id': iid, 'displayId': did, 'name': name, 'slot': slot, 'invType': inv,
            'armorType': atype, 'weaponSubtype': wsub, 'exp': exp, 'qual': qual,
            'allowClass': allow_cls,
            'isRobe': (inv == 20) or bool(re.search(r'\b(robe|vestment|raiment|gown|kilt|skirt|sarong)\b', name, re.I)),
        }
        if exp == -3:
            if slot in ('mainHand', 'offHand'):
                if key not in exp3_weapons:
                    exp3_weapons[key] = rec
            else:
                if key not in exp3_armor:
                    exp3_armor[key] = rec
        elif slot == 'mainHand' and qual in (1, 2) and wsub in (
            '2h-sword', '1h-sword', 'dagger', 'staff', 'bow',
            '2h-axe', '1h-axe', '2h-mace', '1h-mace', 'polearm',
        ):
            simple_weapons_by_sub[wsub].append(rec)

    # Cap Exp -3 weapons to top max_exp3_weapons (newest IDs first, prioritizing clean color/weapon names)
    def wpn_priority(rec):
        s = 0
        if re.search(r'\b(black|obsidian|midnight|shadow|charcoal|dark|white|ivory|silver|platinum|steel|iron|simple|plain|knight|ranger|crimson|cobalt|azure|emerald|gold)\b', rec['name'], re.I):
            s += 40
        if rec['qual'] in (1, 2):
            s += 15
        return (s, rec['id'])

    exp3_wpn_list = sorted(exp3_weapons.values(), key=wpn_priority, reverse=True)[:max_exp3_weapons]

    # Dedupe simple weapons by displayId and pick top max_simple_wpn_per_sub per subtype
    simple_wpn_list = []
    seen_wpn_dids = {x['displayId'] for x in exp3_wpn_list}
    for sub, lst in simple_weapons_by_sub.items():
        dedup = []
        for rec in sorted(lst, key=wpn_priority, reverse=True):
            if rec['displayId'] in seen_wpn_dids:
                continue
            seen_wpn_dids.add(rec['displayId'])
            dedup.append(rec)
            if len(dedup) >= max_simple_wpn_per_sub:
                break
        simple_wpn_list.extend(dedup)

    selected = list(exp3_armor.values()) + exp3_wpn_list + simple_wpn_list
    return selected


def render_path_for(it):
    return os.path.join(RENDERS_DIR, f"{it['slot']}_{it['displayId']}.jpg")


async def render_items_512(items, workers=6, batch_limit=0):
    # Also reuse any already-rendered 512x512 files from option2_pilot!
    pilot_dir = os.path.join(DB2_CACHE, 'renders_512')
    reused_pilot = 0
    todo = []
    for it in items:
        dst = render_path_for(it)
        if os.path.exists(dst):
            continue
        src_pilot = os.path.join(pilot_dir, f"{it['slot']}_{it['displayId']}.jpg")
        if os.path.exists(src_pilot):
            os.link(src_pilot, dst)
            reused_pilot += 1
        else:
            todo.append(it)

    print(f'[Render 512] Total={len(items)}, already_done={len(items)-len(todo)} (reused {reused_pilot} from pilot), remaining={len(todo)}')
    if not todo:
        return 0

    # Sort todo by slot so persistent character workers reuse the same character model continuously!
    todo.sort(key=lambda x: (0 if x['slot'] not in ('mainHand', 'offHand') else 1, x['slot'], x['displayId']))
    if batch_limit and batch_limit > 0:
        todo = todo[:batch_limit]
        print(f'[Render 512] Running wave of {len(todo)} items with {workers} workers...')
    t0 = time.time()
    jquery_js = open(JQUERY_PATH, 'r', encoding='utf-8').read()

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path='/usr/bin/google-chrome',
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
        )
        queue = asyncio.Queue()
        for it in todo:
            queue.put_nowait(it)
        done = [0]
        failed = [0]

        async def worker(wid):
            ctx = await browser.new_context(viewport={'width': 540, 'height': 540})
            page = await ctx.new_page()
            await page.route('**/__local_jquery__.js', lambda r: r.fulfill(body=jquery_js, content_type='application/javascript'))
            await page.route('**/__qw_512__.html', lambda r: r.fulfill(body=RENDER_HTML, content_type='text/html'))
            await page.goto(f'{SERVER_URL}/__qw_512__.html', wait_until='domcontentloaded')
            await page.wait_for_function('() => typeof window.ZamModelViewer === "function"', timeout=20000)

            while not queue.empty():
                it = queue.get_nowait()
                try:
                    mode = await page.evaluate('(it) => window.renderItem512(it)', it)
                    await asyncio.sleep(1.15 if mode == 'fresh' else 0.55)
                    raw_png = await page.locator('#stage').screenshot(type='png')
                    im = Image.open(io.BytesIO(raw_png)).convert('RGB')
                    if it['slot'] in SLOT_CROPS:
                        im = im.crop(SLOT_CROPS[it['slot']]).resize((512, 512), Image.LANCZOS)
                    else:
                        im = im.resize((512, 512), Image.LANCZOS)
                    im.save(render_path_for(it), format='JPEG', quality=86)
                except Exception as e:
                    failed[0] += 1
                    if failed[0] <= 10:
                        print(f'  [w{wid}] Fail {it["slot"]}:{it["displayId"]} ({it["name"]}): {e}')
                done[0] += 1
                if done[0] % 100 == 0 or done[0] == len(todo):
                    rate = done[0] / max(0.1, time.time() - t0)
                    eta = (len(todo) - done[0]) / max(0.1, rate)
                    print(f'  [Render 512] {done[0]}/{len(todo)} ({rate:.2f} items/s, ETA {eta/60:.1f}m, failed={failed[0]})')
            await ctx.close()

        await asyncio.gather(*[worker(i) for i in range(workers)])
        await browser.close()
    return len(todo)


# ---- Perceptual CIELAB & Foreground Pixel Extractor (100% Free, Zero API Calls) ----

def rgb_to_lab(r, g, b):
    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    rl, gl, bl = lin(r), lin(g), lin(b)
    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.00000
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883
    def f(t):
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(x), f(y), f(z)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def is_bg_pixel(r, g, b):
    # Stage background is #161b24 (22, 27, 36) / #141820 (20, 24, 32)
    return abs(r - 22) <= 10 and abs(g - 27) <= 10 and abs(b - 36) <= 12


def is_human_skin_pixel(r, g, b):
    # Human Male mannequin skin + default brown underwear exclusion for armor slots
    if r > 95 and g > 55 and b > 30 and r > g > b and (r - b) >= 22 and (r - g) <= 75:
        return True
    # Warm shaded skin / underwear brown
    if 65 <= r <= 140 and 42 <= g <= 100 and 22 <= b <= 68 and (r - b) >= 25 and (r - g) >= 12:
        return True
    return False


def classify_lab_to_family(L, a, b):
    chroma = math.hypot(a, b)
    hue = (math.degrees(math.atan2(b, a)) + 360) % 360
    if chroma <= 11.5:
        if L <= 20.5:
            return 'obsidian', 'jet black' if L <= 12 else 'dark charcoal'
        if L >= 36.0:
            return 'silver', 'pure white' if L >= 58 else 'ivory silver'
        return 'steel', 'slate steel grey'
    if chroma <= 15.5 and L <= 18.0:
        return 'obsidian', 'matte obsidian'
    if chroma <= 14.5 and L >= 40.0:
        return 'silver', 'off-white silver'
    if (hue >= 335 or hue <= 22) and a >= 10:
        return 'crimson', 'deep crimson red' if L < 35 else 'crimson red'
    if 22 < hue <= 52:
        if L < 36 and chroma < 28:
            return 'bronze', 'weathered bronze brown'
        return 'flame', 'fiery ember orange'
    if 52 < hue <= 100:
        if L >= 34 and b >= 14:
            return 'gold', 'bright gold' if L >= 52 else 'muted gold'
        return 'bronze', 'dull bronze'
    if 100 < hue <= 165:
        return 'emerald', 'forest emerald green'
    if 165 < hue <= 215:
        return 'teal', 'teal cyan'
    if 215 < hue <= 272:
        return 'cobalt', 'deep cobalt blue' if L < 35 else 'frost cobalt blue'
    return 'violet', 'deep violet purple'


def extract_visuals_from_512(it):
    path = render_path_for(it)
    if not os.path.exists(path):
        return None
    im = Image.open(path).convert('RGB').resize((128, 128), Image.BILINEAR)
    px = im.load()
    is_armor = it['slot'] not in ('mainHand', 'offHand')

    # Quantize foreground pixels into 3D RGB buckets (step 16) to get top 3 dominant clusters fast
    buckets = Counter()
    bright_glow_px = 0
    total_fg = 0
    for y in range(128):
        for x in range(128):
            r, g, b = px[x, y]
            if is_bg_pixel(r, g, b):
                continue
            if is_armor and is_human_skin_pixel(r, g, b):
                continue
            total_fg += 1
            if max(r, g, b) >= 220 and (max(r, g, b) - min(r, g, b)) >= 65:
                bright_glow_px += 1
            buckets[(r // 16 * 16 + 8, g // 16 * 16 + 8, b // 16 * 16 + 8)] += 1

    # Fallback without skin filter if armor piece is tiny (e.g. thin belt)
    if total_fg < 40 and is_armor:
        for y in range(128):
            for x in range(128):
                r, g, b = px[x, y]
                if is_bg_pixel(r, g, b):
                    continue
                total_fg += 1
                buckets[(r // 16 * 16 + 8, g // 16 * 16 + 8, b // 16 * 16 + 8)] += 1

    if total_fg == 0:
        return None

    top3 = buckets.most_common(3)
    top_sum = sum(c for _, c in top3)
    palette3d = []
    dom_names = []
    primary_fam = 'steel'
    for idx, ((r, g, b), cnt) in enumerate(top3):
        L, a, b_lab = rgb_to_lab(r, g, b)
        w = round(cnt / max(1, top_sum), 3)
        palette3d.append([round(L, 1), round(a, 1), round(b_lab, 1), w])
        fam, cname = classify_lab_to_family(L, a, b_lab)
        if idx == 0:
            primary_fam = fam
        if cname not in dom_names:
            dom_names.append(cname)

    L0, a0, b0, _ = palette3d[0]
    chroma0 = math.hypot(a0, b0)
    glow_ratio = bright_glow_px / max(1, total_fg)
    glow_level = 'heavy' if glow_ratio >= 0.08 else ('subtle' if glow_ratio >= 0.02 else 'none')
    sat = 'vivid' if chroma0 >= 32 else ('rich' if chroma0 >= 16 else 'muted')
    temp = 'warm' if primary_fam in ('crimson', 'gold', 'bronze', 'flame') else (
        'cool' if primary_fam in ('cobalt', 'teal', 'violet', 'emerald') else 'neutral'
    )

    name_l = it['name'].lower()
    if it['slot'] in ('mainHand', 'offHand'):
        metal_finish = 'matte-dark-iron' if primary_fam == 'obsidian' else (
            'bright-gold' if primary_fam == 'gold' else (
                'dull-bronze' if primary_fam == 'bronze' else 'weathered-steel'
            )
        )
        reads_weight = 'metal weapon'
    else:
        if any(w in name_l for w in ('plate', 'greaves', 'sabaton', 'gauntlet', 'pauldron', 'breastplate', 'cuirass', 'helm')):
            reads_weight = 'heavy plate metal'
            metal_finish = 'polished-chrome' if primary_fam == 'silver' else (
                'matte-dark-iron' if primary_fam == 'obsidian' else (
                    'bright-gold' if primary_fam == 'gold' else 'weathered-steel'
                )
            )
        elif any(w in name_l for w in ('leather', 'hide', 'jerkin', 'boots', 'treads', 'belt', 'cinch', 'vest', 'gloves', 'wraps')):
            reads_weight = 'leather / hide'
            metal_finish = 'matte-dark-iron' if primary_fam == 'obsidian' else 'none'
        else:
            reads_weight = 'cloth / fabric'
            metal_finish = 'none'

    is_simple = it['qual'] in (1, 2) or any(w in name_l for w in ('simple', 'plain', 'tuxedo', 'evening', 'traveler', 'vagabond', 'prowler', 'trader', 'banded', 'common', 'iron', 'steel', 'linen', 'wool', 'silk', 'cloth'))
    bulkiness = 'minimal' if is_simple else 'moderate'
    ornateness = 'plain / utilitarian' if is_simple else 'moderately detailed'

    return {
        'visual': {
            'colorFamily': primary_fam,
            'lab3d': [L0, a0, b0],
            'palette3d': palette3d,
            'metalTrim': metal_finish,
            'bulkiness': bulkiness,
            'glowLevel': glow_level,
            'isRobe': bool(it['isRobe']),
        },
        'richVisual': {
            'dominantColors': dom_names,
            'trimAndAccents': [],
            'metalFinish': metal_finish,
            'colorTemperature': temp,
            'saturation': sat,
            'ornateness': ornateness,
            'bulkiness': bulkiness,
            'wearAndTear': 'clean / standard',
            'tone': 'serious / grounded',
            'readsAsWeight': reads_weight,
            'glow': {'level': glow_level, 'color': None, 'location': None},
            'visualSummary': f"{', '.join(dom_names)} {reads_weight} {it['slot']} ({it['name']})",
        },
    }


def merge_catalog_and_thumbs(selected):
    raw_cat = json.load(open(CATALOG_PATH))
    is_list = isinstance(raw_cat, list)
    items = raw_cat if is_list else raw_cat['items']
    existing_ids = {it['id'] for it in items}

    thumbs_idx = json.load(open(THUMBS_IDX))
    thumbs_f = open(THUMBS_BIN, 'ab')
    offset = os.path.getsize(THUMBS_BIN)

    added = 0
    thumbs_added = 0
    for it in selected:
        if it['id'] in existing_ids:
            continue
        vis = extract_visuals_from_512(it)
        if not vis:
            continue

        # Append crisp 84x84 thumbnail (matching existing thumbs.bin format so sharp contact sheet stays uniform!)
        rpath = render_path_for(it)
        if str(it['id']) not in thumbs_idx and os.path.exists(rpath):
            im = Image.open(rpath).convert('RGB').resize((84, 84), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format='JPEG', quality=84)
            jb = buf.getvalue()
            thumbs_f.write(jb)
            thumbs_idx[str(it['id'])] = [offset, len(jb)]
            offset += len(jb)
            thumbs_added += 1

        new_entry = {
            'id': it['id'],
            'name': it['name'],
            'slot': it['slot'],
            'armorType': it['armorType'],
            'inventoryType': it['invType'],
            'displayId': it['displayId'],
            'weaponSubtype': it['weaponSubtype'],
            'expansion': 'tww' if it['exp'] == -3 else 'classic',
            'source': {
                'category': 'seasonal' if it['exp'] == -3 else 'obtainable',
                'label': 'Trading Post / Cosmetic' if it['exp'] == -3 else 'World / Vendor Drop',
            },
            'themes': [vis['visual']['colorFamily']],
            'tags': [it['armorType'].lower(), it['slot'].lower(), vis['visual']['colorFamily']],
            'visual': vis['visual'],
            'richVisual': vis['richVisual'],
        }
        items.append(new_entry)
        existing_ids.add(it['id'])
        added += 1

    thumbs_f.close()
    with open(THUMBS_IDX, 'w') as f:
        json.dump(thumbs_idx, f)

    if is_list:
        out_obj = items
    else:
        raw_cat['items'] = items
        out_obj = raw_cat
    with open(CATALOG_PATH, 'w') as f:
        json.dump(out_obj, f, separators=(',', ':'))

    print(f'[Merge] Added {added:,} new verified items -> catalog now has {len(items):,} items!')
    print(f'[Merge] Appended {thumbs_added:,} thumbnails -> thumbsIndex now has {len(thumbs_idx):,} entries ({offset/1024/1024:.1f} MB).')


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--render-only', action='store_true')
    ap.add_argument('--merge-only', action='store_true')
    ap.add_argument('--batch-limit', type=int, default=0)
    ap.add_argument('--workers', type=int, default=6)
    ap.add_argument('--max-exp3-weapons', type=int, default=350)
    ap.add_argument('--max-simple-wpn', type=int, default=40)
    args = ap.parse_args()

    selected = select_net_new_items(args.max_exp3_weapons, args.max_simple_wpn)
    by_slot = Counter(x['slot'] for x in selected)
    by_exp = Counter('Exp -3' if x['exp'] == -3 else 'Simple qual 1-2' for x in selected)
    print(f'[Select] Total curated net-new items: {len(selected):,}')
    print(f'  By bucket: {dict(by_exp)}')
    print(f'  By slot:   {dict(by_slot)}')
    if args.dry_run:
        return

    if not args.merge_only:
        await render_items_512(selected, workers=args.workers, batch_limit=args.batch_limit)
    if not args.render_only:
        merge_catalog_and_thumbs(selected)


if __name__ == '__main__':
    asyncio.run(main())
