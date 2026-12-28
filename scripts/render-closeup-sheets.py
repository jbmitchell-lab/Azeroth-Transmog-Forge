#!/usr/bin/env python3
"""
Renders 36 focused Mail + 2H Weapon items as HIGH-RES 2x2 close-up sheets (9 sheets x 4 tiles,
each tile 480x500 px — ~4x the pixel area of the 4x4 grid) so metal finishes, gems, inlays,
wear-and-tear, and exact tints are crystal clear.
"""
import io
import json
import os
import time
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
OUT_DIR = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_closeup_test'
os.makedirs(OUT_DIR, exist_ok=True)

# 36 curated items across all visible slots (4 per slot x 9 slots = 9 high-res 2x2 sheets)
TEST_IDS = [
    # Sheet 1: Head (4)
    237456, 211024, 244596, 218371,
    # Sheet 2: Shoulder (4)
    221140, 211026, 246650, 218380,
    # Sheet 3: Chest (4)
    202482, 212023, 219166, 246645,
    # Sheet 4: Chest extra + Hands (4)
    271876, 219492, 211023, 193445,
    # Sheet 5: Hands extra + Waist (4)
    194346, 237459, 257206, 202467,
    # Sheet 6: Legs (4)
    246649, 221129, 249324, 263617,
    # Sheet 7: Feet (4 — includes 255907 so we verify close-up catches plated metal vs leather!)
    255907, 218364, 212022, 208434,
    # Sheet 8: Back (4)
    202474, 221235, 212042, 248378,
    # Sheet 9: 2H Weapons (4 — martial + tool + bone spear)
    233806, 225755, 221127, 258484,
]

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
        await new Promise(r => setTimeout(r, 900));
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


def main():
    with open(CATALOG_PATH) as f:
        by_id = {it['id']: it for it in json.load(f)}

    items = [by_id[iid] for iid in TEST_IDS if iid in by_id]
    print(f'Rendering {len(items)} high-res close-up items across {(len(items)+3)//4} 2x2 sheets...', flush=True)

    jquery_path = os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')
    with open(jquery_path, 'r') as jf:
        jquery_js = jf.read()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path='/usr/bin/google-chrome',
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
        )
        page = browser.new_page(viewport={'width': 560, 'height': 560})
        page.route('http://127.0.0.1:3099/__vision_harness__', lambda r: r.fulfill(status=200, content_type='text/html', body=RENDER_HARNESS_HTML))
        page.route('http://127.0.0.1:3099/__local_jquery__.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=jquery_js))
        page.goto('http://127.0.0.1:3099/__vision_harness__', wait_until='domcontentloaded')
        page.wait_for_function('typeof window.ZamModelViewer !== "undefined" && typeof window.jQuery !== "undefined"', timeout=20000)

        for s_idx in range((len(items) + 3) // 4):
            batch = items[s_idx * 4 : (s_idx + 1) * 4]
            sheet_path = os.path.join(OUT_DIR, f'closeup_{s_idx + 1:02d}.png')
            sheet = Image.new('RGB', (2 * TILE_W, 2 * TILE_H), (16, 19, 26))
            draw = ImageDraw.Draw(sheet)
            t0 = time.time()

            for idx, it in enumerate(batch):
                inv = it.get('inventoryType') or 5
                payload = {'id': it['id'], 'slot': it['slot'], 'invType': inv, 'displayId': it['displayId']}
                page.evaluate('item => window.renderItem(item)', payload)
                raw_img = None
                for _ in range(14):
                    time.sleep(0.4)
                    png_bytes = page.locator('#stage').screenshot(type='png')
                    cand = Image.open(io.BytesIO(png_bytes)).convert('RGB')
                    if has_rendered_pixels(cand):
                        time.sleep(0.45)
                        png_bytes = page.locator('#stage').screenshot(type='png')
                        raw_img = Image.open(io.BytesIO(png_bytes)).convert('RGB')
                        break
                    raw_img = cand
                tile_img = crop_closeup(raw_img, it['slot'])
                x0 = (idx % 2) * TILE_W
                y0 = (idx // 2) * TILE_H
                sheet.paste(tile_img, (x0, y0))
                draw.rectangle([x0, y0 + TILE_H - LABEL_H, x0 + TILE_W, y0 + TILE_H], fill=(10, 13, 18))
                draw.rectangle([x0, y0, x0 + TILE_W - 1, y0 + TILE_H - 1], outline=(58, 66, 82), width=1)
                inv_tag = '2H' if inv == 17 else it['slot'].upper()
                draw.text((x0 + 10, y0 + TILE_H - LABEL_H + 6), f'ID:{it["id"]} | {inv_tag} | {it.get("weaponSubtype") or ""}', fill=(244, 211, 140))
                draw.text((x0 + 10, y0 + TILE_H - LABEL_H + 24), (it.get('name') or '')[:56], fill=(203, 213, 225))

            sheet.save(sheet_path, optimize=True)
            print(f'Saved {os.path.basename(sheet_path)} in {time.time() - t0:.1f}s', flush=True)

        browser.close()


if __name__ == '__main__':
    main()
