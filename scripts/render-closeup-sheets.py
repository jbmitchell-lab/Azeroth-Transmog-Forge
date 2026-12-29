#!/usr/bin/env python3
"""
High-speed persistent-model, multi-tab 3x2 close-up 3D renderer with perceptual
image hashing (pHash) deduplication and per-sheet checkpointing.

Speedups vs v1:
1. Persistent ZamModelViewer per tab (swaps armor in-place via clearSlots/setItems
   instead of destroying & reloading the 8 MB character skeleton on every item).
2. Multi-tab async Playwright rendering (--workers 4 by default).
3. 3x2 close-up sheets (6 items/sheet at 420x440 px — 33% fewer Vision calls).
4. Perceptual hashing (dHash/pHash) detects visually identical rendered tiles so
   duplicates are copied automatically instead of sent to Vision again.
5. Skips 'wrist' by default (pass --include-wrists for an overnight wrist pass).
6. Per-sheet checkpointing so interrupted runs resume cleanly with zero lost work.
"""
import argparse
import asyncio
import io
import json
import os
import time
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
DEFAULT_OUT = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_full_run'

TILE_W = 420
TILE_H = 440
LABEL_H = 42
GRID_COLS = 3
GRID_ROWS = 2
ITEMS_PER_SHEET = GRID_COLS * GRID_ROWS  # 6

ALL_ARMOR_SLOTS = [1, 3, 4, 5, 6, 7, 8, 9, 10, 16, 19, 20]

RENDER_HARNESS_HTML = """
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; background: #141820; overflow: hidden; }
    #stage { width: 480px; height: 480px; position: relative; background: #161b24; }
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
    window._mode = null; // 'character' | 'standalone'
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

    window.renderItemFast = async function(item) {
      const el = document.getElementById('stage');
      const isStandalone = (item.slot === 'mainHand' || item.slot === 'offHand');

      if (isStandalone) {
        if (window._viewer) {
          try { window._viewer.destroy(); } catch (e) {}
          window._viewer = null;
        }
        el.innerHTML = '';
        window._mode = 'standalone';
        window._lastInvType = null;
        window._viewer = new window.ZamModelViewer({
          type: 2,
          contentPath: '/api/modelviewer/',
          container: window.jQuery(el),
          aspect: 1,
          hd: true,
          models: { id: item.displayId, type: 1 },
        });
        return 'fresh';
      }

      // Persistent Human Male character model — swap armor slot in-place without reloading 8MB skeleton!
      if (window._viewer && window._mode === 'character') {
        try {
          const r = window._viewer.renderer;
          const actor = r && r.actors && r.actors[0];
          if (actor) {
            if (window._lastInvType != null) {
              actor.clearSlots(String(window._lastInvType));
            }
            actor.setItems([{ slot: item.invType, display: item.displayId }]);
            r.azimuth = (item.slot === 'back') ? (Math.PI / 2) : (3 * Math.PI / 2);
            window._lastInvType = item.invType;
            return 'reused';
          }
        } catch (e) {
          // Fall through to clean re-init if viewer threw
        }
      }

      if (window._viewer) {
        try { window._viewer.destroy(); } catch (e) {}
        window._viewer = null;
      }
      el.innerHTML = '';
      window._mode = 'character';
      window._lastInvType = item.invType;
      const cust = await ensureCust();
      window._viewer = new window.ZamModelViewer({
        type: 2,
        contentPath: '/api/modelviewer/',
        container: window.jQuery(el),
        aspect: 1,
        hd: true,
        models: { id: 1, type: 16 },
        charCustomization: { options: cust, sheathMain: -1, sheathOff: -1 },
        items: [[item.invType, item.displayId]],
      });
      if (item.slot === 'back') {
        await new Promise(r => setTimeout(r, 900));
        try {
          if (window._viewer && window._viewer.renderer) {
            window._viewer.renderer.azimuth = Math.PI / 2;
          }
        } catch (e) {}
      }
      return 'fresh';
    };
  </script>
</body>
</html>
"""


def has_rendered_pixels(img: Image.Image) -> bool:
    small = img.resize((36, 36)).convert('RGB')
    pixels = list(small.get_flattened_data())
    bg = (22, 27, 36)
    return sum(1 for (r, g, b) in pixels if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 24) >= 40


def compute_dhash(img: Image.Image, hash_size: int = 8) -> str:
    """Color-aware RGB perceptual hash (192-bit) so different color variants never false-match."""
    small = img.convert('RGB').resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
    px = list(small.get_flattened_data())
    bits = []
    for ch in range(3):
        val = 0
        for row in range(hash_size):
            row_start = row * (hash_size + 1)
            for col in range(hash_size):
                val = (val << 1) | (1 if px[row_start + col][ch] > px[row_start + col + 1][ch] else 0)
        bits.append(f'{val:016x}')
    # Also include quantized 4x4 average RGB signature so solid color swaps differ cleanly
    avg = img.convert('RGB').resize((4, 4), Image.Resampling.LANCZOS)
    q = ''.join(f'{(r//16):x}{(g//16):x}{(b//16):x}' for (r, g, b) in avg.get_flattened_data())
    return f"{''.join(bits)}:{q}"


def crop_closeup(img: Image.Image, slot: str) -> Image.Image:
    w, h = img.size
    if slot == 'head':
        box = (int(w * 0.25), int(h * 0.02), int(w * 0.75), int(h * 0.42))
    elif slot == 'shoulder':
        box = (int(w * 0.14), int(h * 0.06), int(w * 0.86), int(h * 0.56))
    elif slot == 'back':
        box = (int(w * 0.14), int(h * 0.10), int(w * 0.86), int(h * 0.88))
    elif slot in ('chest', 'shirt', 'tabard'):
        box = (int(w * 0.16), int(h * 0.14), int(w * 0.84), int(h * 0.72))
    elif slot == 'waist':
        box = (int(w * 0.20), int(h * 0.28), int(w * 0.80), int(h * 0.76))
    elif slot in ('hands', 'wrist'):
        box = (int(w * 0.12), int(h * 0.24), int(w * 0.88), int(h * 0.74))
    elif slot == 'legs':
        box = (int(w * 0.20), int(h * 0.42), int(w * 0.80), int(h * 0.94))
    elif slot == 'feet':
        box = (int(w * 0.20), int(h * 0.56), int(w * 0.80), int(h * 0.99))
    else:
        box = (0, 0, w, h)
    return img.crop(box).resize((TILE_W, TILE_H - LABEL_H), Image.Resampling.LANCZOS)


def select_items_to_render(catalog: list[dict], include_wrists: bool, armor_filter: str | None, limit: int | None) -> list[dict]:
    items = []
    for it in catalog:
        if it.get('richVisual'):
            continue  # Already has high-res close-up RichVisualSpec
        if not it.get('displayId'):
            continue
        if not include_wrists and it.get('slot') == 'wrist':
            continue
        if armor_filter and it.get('armorType', '').lower() != armor_filter.lower():
            continue
        items.append(it)

    # Group by (is_weapon, slot) so persistent character tabs stay in character mode without bouncing!
    items.sort(key=lambda x: (
        1 if x.get('slot') in ('mainHand', 'offHand') else 0,
        x.get('slot', ''),
        -(x.get('fidelityScore', 0)),
        x['id'],
    ))
    if limit is not None:
        items = items[:limit]
    return items


async def render_single_item(page, it: dict) -> tuple[Image.Image, str]:
    inv = it.get('inventoryType') or (20 if it.get('visual', {}).get('isRobe') else 5)
    payload = {'id': it['id'], 'slot': it['slot'], 'invType': inv, 'displayId': it['displayId']}
    mode = await page.evaluate('item => window.renderItemFast(item)', payload)
    raw_img = None
    if mode == 'reused':
        # Persistent character already loaded — just give new armor textures ~0.85s to stream
        await asyncio.sleep(0.85)
        img_bytes = await page.locator('#stage').screenshot(type='jpeg', quality=92)
        raw_img = Image.open(io.BytesIO(img_bytes)).convert('RGB')
    else:
        for _ in range(12):
            await asyncio.sleep(0.35)
            img_bytes = await page.locator('#stage').screenshot(type='jpeg', quality=92)
            cand = Image.open(io.BytesIO(img_bytes)).convert('RGB')
            if has_rendered_pixels(cand):
                await asyncio.sleep(0.45)
                img_bytes = await page.locator('#stage').screenshot(type='jpeg', quality=92)
                raw_img = Image.open(io.BytesIO(img_bytes)).convert('RGB')
                break
            raw_img = cand

    tile_img = crop_closeup(raw_img, it['slot'])
    phash = compute_dhash(tile_img)
    return tile_img, phash


async def worker_loop(worker_id: int, page, queue: asyncio.Queue, results: dict, hash_lock: asyncio.Lock, seen_hashes: dict):
    while True:
        try:
            it = queue.get_nowait()
        except asyncio.QueueEmpty:
            break
        try:
            tile_img, phash = await render_single_item(page, it)
            key = f"{it['slot']}:{phash}"
            dup_of = None
            async with hash_lock:
                if key in seen_hashes:
                    dup_of = seen_hashes[key]
                else:
                    seen_hashes[key] = it['id']
            results[it['id']] = {'img': tile_img, 'phash': phash, 'dup_of': dup_of, 'item': it}
        except Exception as exc:
            print(f'  [W{worker_id}] Warn item {it["id"]}: {exc}', flush=True)
            results[it['id']] = {
                'img': Image.new('RGB', (TILE_W, TILE_H - LABEL_H), (35, 22, 22)),
                'phash': None,
                'dup_of': None,
                'item': it,
            }
        finally:
            queue.task_done()


async def run_async(args):
    os.makedirs(args.out_dir, exist_ok=True)
    sheets_dir = os.path.join(args.out_dir, 'sheets')
    os.makedirs(sheets_dir, exist_ok=True)

    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    items = select_items_to_render(catalog, args.include_wrists, args.armor, args.limit)
    print(f'Selected {len(items)} items (skipping wrists={not args.include_wrists}, workers={args.workers})', flush=True)

    index_path = os.path.join(args.out_dir, 'render_index.json')
    if os.path.exists(index_path):
        with open(index_path) as f:
            render_index = json.load(f)
    else:
        render_index = {'sheets': {}, 'duplicates': {}, 'seenHashes': {}}

    already_rendered = set()
    for s_items in render_index['sheets'].values():
        for iid in s_items:
            already_rendered.add(iid)
    for iid_str in render_index['duplicates'].keys():
        already_rendered.add(int(iid_str))

    pending = [it for it in items if it['id'] not in already_rendered]
    print(f'Already checkpointed: {len(already_rendered)} | Pending render: {len(pending)}', flush=True)
    if not pending:
        print('All selected items are already rendered!', flush=True)
        return

    jquery_js = open(os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')).read()
    seen_hashes = dict(render_index.get('seenHashes', {}))
    sheet_num = len(render_index['sheets'])
    chunk_size = ITEMS_PER_SHEET * max(1, args.workers)

    t_global = time.time()
    total_done = 0
    total_dups = 0

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path='/usr/bin/google-chrome',
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
        )
        # Keep persistent Chrome tabs open across ALL chunks so we never reload ZamModelViewer/skeleton!
        pages = []
        for _ in range(args.workers):
            pg = await browser.new_page(viewport={'width': 520, 'height': 520})
            await pg.route(f'http://127.0.0.1:{args.port}/__vision_harness__', lambda r: r.fulfill(status=200, content_type='text/html', body=RENDER_HARNESS_HTML))
            await pg.route(f'http://127.0.0.1:{args.port}/__local_jquery__.js', lambda r: r.fulfill(status=200, content_type='application/javascript', body=jquery_js))
            await pg.goto(f'http://127.0.0.1:{args.port}/__vision_harness__', wait_until='domcontentloaded')
            await pg.wait_for_function('typeof window.ZamModelViewer !== "undefined" && typeof window.jQuery !== "undefined"', timeout=20000)
            pages.append(pg)

        for start in range(0, len(pending), chunk_size):
            chunk = pending[start : start + chunk_size]
            queue = asyncio.Queue()
            for it in chunk:
                queue.put_nowait(it)

            results = {}
            hash_lock = asyncio.Lock()
            t0 = time.time()
            tasks = [
                asyncio.create_task(worker_loop(w, pages[w], queue, results, hash_lock, seen_hashes))
                for w in range(args.workers)
            ]
            await asyncio.gather(*tasks)

            # Separate unique rendered items vs pHash duplicates
            unique_entries = []
            for it in chunk:
                res = results.get(it['id'])
                if not res:
                    continue
                if res['dup_of'] is not None:
                    render_index['duplicates'][str(it['id'])] = res['dup_of']
                    total_dups += 1
                else:
                    unique_entries.append(res)

            # Stitch unique entries into 3x2 close-up PNG sheets
            for i in range(0, len(unique_entries), ITEMS_PER_SHEET):
                batch = unique_entries[i : i + ITEMS_PER_SHEET]
                sheet_num += 1
                sheet_name = f'sheet_{sheet_num:04d}.png'
                sheet_path = os.path.join(sheets_dir, sheet_name)
                sheet = Image.new('RGB', (GRID_COLS * TILE_W, GRID_ROWS * TILE_H), (16, 19, 26))
                draw = ImageDraw.Draw(sheet)

                for idx, entry in enumerate(batch):
                    it = entry['item']
                    x0 = (idx % GRID_COLS) * TILE_W
                    y0 = (idx // GRID_COLS) * TILE_H
                    sheet.paste(entry['img'], (x0, y0))
                    draw.rectangle([x0, y0 + TILE_H - LABEL_H, x0 + TILE_W, y0 + TILE_H], fill=(10, 13, 18))
                    draw.rectangle([x0, y0, x0 + TILE_W - 1, y0 + TILE_H - 1], outline=(58, 66, 82), width=1)
                    inv_tag = it.get('weaponSubtype') or it['slot'].upper()
                    draw.text((x0 + 8, y0 + TILE_H - LABEL_H + 5), f'ID:{it["id"]} | {it["armorType"]} | {inv_tag}', fill=(244, 211, 140))
                    draw.text((x0 + 8, y0 + TILE_H - LABEL_H + 22), (it.get('name') or '')[:48], fill=(203, 213, 225))

                sheet.save(sheet_path, optimize=True)
                render_index['sheets'][sheet_name] = [e['item']['id'] for e in batch]

            render_index['seenHashes'] = seen_hashes
            render_index['completed'] = False
            tmp_idx = index_path + '.tmp'
            with open(tmp_idx, 'w') as f:
                json.dump(render_index, f)
            os.replace(tmp_idx, index_path)

            total_done += len(chunk)
            elapsed = time.time() - t0
            rate = len(chunk) / max(0.1, elapsed)
            print(
                f'Chunk {total_done}/{len(pending)} rendered in {elapsed:.1f}s ({rate:.2f} items/s) | '
                f'sheets={sheet_num} | pHash dups skipped={total_dups}',
                flush=True,
            )

        render_index['completed'] = True
        tmp_idx = index_path + '.tmp'
        with open(tmp_idx, 'w') as f:
            json.dump(render_index, f)
        os.replace(tmp_idx, index_path)
        await browser.close()

    total_elapsed = time.time() - t_global
    print(f'DONE rendering {total_done} items in {total_elapsed:.1f}s ({total_done/max(0.1,total_elapsed):.2f} items/s).', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out-dir', default=DEFAULT_OUT)
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--port', type=int, default=3099)
    parser.add_argument('--armor', default=None, help='Optional filter: Mail|Plate|Leather|Cloth|Cosmetic')
    parser.add_argument('--include-wrists', action='store_true')
    parser.add_argument('--limit', type=int, default=None, help='Optional max items to render (for smoke test)')
    args = parser.parse_args()
    asyncio.run(run_async(args))


if __name__ == '__main__':
    main()
