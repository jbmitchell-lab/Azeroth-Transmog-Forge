#!/usr/bin/env python3
"""
Generalized high-res 2x2 close-up renderer for Plate, Leather, Cloth, Mail, and Weapons/OffHands.
Renders 4 items per sheet (480x500 px tiles) via local ZamModelViewer proxy on port 3099.
"""
import argparse
import io
import json
import os
import time
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
BASE_OUT = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_closeup_batches'

TILE_W = 480
TILE_H = 500
LABEL_H = 44

RENDER_HARNESS_HTML = """
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; background: #141820; overflow: hidden; }
    #stage { width: 520px; height: 520px; position: relative; background: #161b24; }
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
    window._currentViewer = null;
    window._defaultCust = null;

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

    window.renderItem = async function(item) {
      if (window._currentViewer) {
        try { window._currentViewer.destroy(); } catch (e) {}
        window._currentViewer = null;
      }
      const el = document.getElementById('stage');
      el.innerHTML = '';

      const isStandalone = (item.slot === 'mainHand' || item.slot === 'offHand');
      if (!isStandalone) {
        try {
          await fetch('/api/modelviewer-prewarm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [[item.invType, item.displayId]] }),
          });
        } catch (e) {}
      }

      if (isStandalone) {
        window._currentViewer = new window.ZamModelViewer({
          type: 2,
          contentPath: '/api/modelviewer/',
          container: window.jQuery(el),
          aspect: 1,
          hd: true,
          models: { id: item.displayId, type: 1 },
        });
      } else {
        const cust = await ensureCust();
        window._currentViewer = new window.ZamModelViewer({
          type: 2,
          contentPath: '/api/modelviewer/',
          container: window.jQuery(el),
          aspect: 1,
          hd: true,
          models: { id: 1, type: 16 },
          charCustomization: { options: cust, sheathMain: -1, sheathOff: -1 },
          items: [[item.invType, item.displayId]],
        });
      }

      if (item.slot === 'back' && window._currentViewer) {
        await new Promise(r => setTimeout(r, 850));
        try { window._currentViewer.method('setAzimuth', Math.PI); } catch (e) {}
      }
      return true;
    };
  </script>
</body>
</html>
"""


def has_rendered_pixels(img: Image.Image) -> bool:
    small = img.resize((40, 40)).convert('RGB')
    pixels = list(small.get_flattened_data())
    bg = (22, 27, 36)
    return sum(1 for (r, g, b) in pixels if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 24) >= 45


def crop_closeup(img: Image.Image, slot: str) -> Image.Image:
    w, h = img.size
    if slot == 'head':
        box = (int(w * 0.25), int(h * 0.02), int(w * 0.75), int(h * 0.42))
    elif slot == 'shoulder':
        box = (int(w * 0.14), int(h * 0.06), int(w * 0.86), int(h * 0.56))
    elif slot in ('chest', 'back'):
        box = (int(w * 0.16), int(h * 0.14), int(w * 0.84), int(h * 0.72))
    elif slot == 'waist':
        box = (int(w * 0.20), int(h * 0.28), int(w * 0.80), int(h * 0.76))
    elif slot == 'hands':
        box = (int(w * 0.12), int(h * 0.28), int(w * 0.88), int(h * 0.76))
    elif slot == 'legs':
        box = (int(w * 0.20), int(h * 0.42), int(w * 0.80), int(h * 0.94))
    elif slot == 'feet':
        box = (int(w * 0.20), int(h * 0.56), int(w * 0.80), int(h * 0.99))
    else:
        box = (0, 0, w, h)
    return img.crop(box).resize((TILE_W, TILE_H - LABEL_H), Image.Resampling.LANCZOS)


def pick_diverse(pool: list[dict], count: int, seen: set[int]) -> list[dict]:
    # Prefer TWW/Dragonflight/Shadowlands/Legion (avoid unrendered Midnight placeholders id >= 280000)
    clean = [
        it for it in pool
        if it['id'] not in seen
        and it.get('displayId')
        and it['id'] < 275000
        and not it.get('richVisual')
        and it.get('fidelityScore', 0) >= 86
    ]
    # Spread across sets & expansions
    clean.sort(key=lambda x: (x.get('fidelityScore', 0), x['id']), reverse=True)
    chosen = []
    used_sets = set()
    step = max(1, len(clean) // max(1, count * 3))
    for it in clean[::step]:
        s = it.get('setName') or it.get('setId')
        if s and s in used_sets:
            continue
        if s:
            used_sets.add(s)
        chosen.append(it)
        seen.add(it['id'])
        if len(chosen) >= count:
            break
    if len(chosen) < count:
        for it in clean:
            if it['id'] in seen:
                continue
            chosen.append(it)
            seen.add(it['id'])
            if len(chosen) >= count:
                break
    return chosen


def select_batch(catalog: list[dict], batch_name: str) -> list[dict]:
    seen = set()
    picked = []
    if batch_name in ('plate', 'leather', 'cloth'):
        armor = batch_name.capitalize()
        for slot in ('head', 'shoulder', 'chest', 'hands', 'waist', 'legs', 'feet'):
            pool = [it for it in catalog if it.get('armorType') == armor and it.get('slot') == slot]
            picked.extend(pick_diverse(pool, 4, seen))
    elif batch_name == 'weapons':
        # 4x 2H axes/maces/swords, 4x staves/polearms, 4x 1H swords/axes/maces, 4x daggers/fists/warglaives, 4x bows/guns, 4x shields/offhands
        groups = [
            (4, lambda it: it['slot'] == 'mainHand' and it.get('weaponSubtype') in ('2h-axe', '2h-mace', '2h-sword')),
            (4, lambda it: it['slot'] == 'mainHand' and it.get('weaponSubtype') in ('staff', 'polearm')),
            (4, lambda it: it['slot'] == 'mainHand' and it.get('weaponSubtype') in ('1h-sword', '1h-axe', '1h-mace')),
            (4, lambda it: it['slot'] == 'mainHand' and it.get('weaponSubtype') in ('dagger', 'fist', 'warglaive')),
            (4, lambda it: it['slot'] == 'mainHand' and it.get('weaponSubtype') in ('bow', 'gun', 'crossbow')),
            (4, lambda it: it['slot'] == 'offHand' and it.get('inventoryType') in (14, 23)),
        ]
        for cnt, pred in groups:
            picked.extend(pick_diverse([it for it in catalog if pred(it)], cnt, seen))
    return picked


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--batch', required=True, choices=['plate', 'leather', 'cloth', 'weapons'])
    parser.add_argument('--port', type=int, default=3099)
    args = parser.parse_args()

    out_dir = os.path.join(BASE_OUT, args.batch)
    os.makedirs(out_dir, exist_ok=True)

    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    items = select_batch(catalog, args.batch)
    manifest_path = os.path.join(out_dir, 'manifest.json')
    with open(manifest_path, 'w') as f:
        json.dump(items, f, indent=2)
    print(f'[{args.batch}] Rendering {len(items)} items across {(len(items)+3)//4} high-res 2x2 sheets...', flush=True)

    jquery_js = open(os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')).read()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path='/usr/bin/google-chrome',
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
        )
        page = browser.new_page(viewport={'width': 560, 'height': 560})
        page.route(f'http://127.0.0.1:{args.port}/__vision_harness__', lambda r: r.fulfill(status=200, content_type='text/html', body=RENDER_HARNESS_HTML))
        page.route(f'http://127.0.0.1:{args.port}/__local_jquery__.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=jquery_js))
        page.goto(f'http://127.0.0.1:{args.port}/__vision_harness__', wait_until='domcontentloaded')
        page.wait_for_function('typeof window.ZamModelViewer !== "undefined" && typeof window.jQuery !== "undefined"', timeout=20000)

        for s_idx in range((len(items) + 3) // 4):
            batch = items[s_idx * 4 : (s_idx + 1) * 4]
            sheet_path = os.path.join(out_dir, f'{args.batch}_{s_idx + 1:02d}.png')
            if os.path.exists(sheet_path):
                print(f'  Skipping existing {os.path.basename(sheet_path)}', flush=True)
                continue
            sheet = Image.new('RGB', (2 * TILE_W, 2 * TILE_H), (16, 19, 26))
            draw = ImageDraw.Draw(sheet)
            t0 = time.time()

            for idx, it in enumerate(batch):
                inv = it.get('inventoryType') or (20 if it.get('visual', {}).get('isRobe') else 5)
                payload = {'id': it['id'], 'slot': it['slot'], 'invType': inv, 'displayId': it['displayId']}
                try:
                    page.evaluate('item => window.renderItem(item)', payload)
                    raw_img = None
                    for _ in range(12):
                        time.sleep(0.38)
                        png_bytes = page.locator('#stage').screenshot(type='png')
                        cand = Image.open(io.BytesIO(png_bytes)).convert('RGB')
                        if has_rendered_pixels(cand):
                            time.sleep(0.42)
                            png_bytes = page.locator('#stage').screenshot(type='png')
                            raw_img = Image.open(io.BytesIO(png_bytes)).convert('RGB')
                            break
                        raw_img = cand
                    tile_img = crop_closeup(raw_img, it['slot'])
                except Exception as exc:
                    print(f'  Warn: item {it["id"]} failed: {exc}', flush=True)
                    tile_img = Image.new('RGB', (TILE_W, TILE_H - LABEL_H), (35, 22, 22))

                x0 = (idx % 2) * TILE_W
                y0 = (idx // 2) * TILE_H
                sheet.paste(tile_img, (x0, y0))
                draw.rectangle([x0, y0 + TILE_H - LABEL_H, x0 + TILE_W, y0 + TILE_H], fill=(10, 13, 18))
                draw.rectangle([x0, y0, x0 + TILE_W - 1, y0 + TILE_H - 1], outline=(58, 66, 82), width=1)
                inv_tag = it.get('weaponSubtype') or it['slot'].upper()
                draw.text((x0 + 10, y0 + TILE_H - LABEL_H + 6), f'ID:{it["id"]} | {it["armorType"]} | {inv_tag}', fill=(244, 211, 140))
                draw.text((x0 + 10, y0 + TILE_H - LABEL_H + 24), (it.get('name') or '')[:56], fill=(203, 213, 225))

            sheet.save(sheet_path, optimize=True)
            print(f'  Saved {os.path.basename(sheet_path)} in {time.time() - t0:.1f}s', flush=True)

        browser.close()


if __name__ == '__main__':
    main()
