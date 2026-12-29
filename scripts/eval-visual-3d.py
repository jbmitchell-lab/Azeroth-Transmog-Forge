#!/usr/bin/env python3
"""
End-to-End 3D Visual Eval & Gemini Vision Grader for Azeroth Lost & Found.

For each test prompt:
  1. Calls live POST /api/ai/forge (Stage 1 + CIELAB/RichVisual Shortlister + Stage 2 Curator + Auditor).
  2. Renders the resulting Path 1 outfit on a live 3D ZamModelViewer character in headless Chrome
     (front 3/4 view + subtle angle) via Playwright.
  3. Sends the actual 3D screenshot + prompt + item list to Gemini Vision to grade:
     - promptFidelity (1-5)
     - colorCohesion (1-5)
     - silhouetteBalance (1-5)
     - overallScore (1-5)
     - flaggedSlots ([{slot, reason}])
  4. Saves screenshots + results.json and prints a structured scorecard.
"""

import argparse
import asyncio
import base64
import json
import os
import time
import urllib.request
from playwright.async_api import async_playwright

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
JQUERY_PATH = os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')

VISUAL_SUITE = [
    {
        'id': '01_user_black_simple_2h',
        'armorType': 'Plate', 'classId': 1, 'className': 'Warrior', 'specName': 'Arms',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'make a simple transmog with a simple 2h sword, no shirt, simple boots and pants. The entire aesthetic should use zero plate armor or anything bulky. Use as much black colored gear as you can.',
        'refinement': 'Use black. none of the pieces are actually black.',
    },
    {
        'id': '02_all_black_assassin',
        'armorType': 'Leather', 'classId': 4, 'className': 'Rogue', 'specName': 'Assassination',
        'weaponMode': 'dual', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'all black minimalist assassin with daggers, no glow, not bulky',
    },
    {
        'id': '03_pure_white_priest',
        'armorType': 'Cloth', 'classId': 5, 'className': 'Priest', 'specName': 'Holy',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'pure white and ivory priest robes with staff, clean ceremonial look',
    },
    {
        'id': '04_white_silver_paladin',
        'armorType': 'Plate', 'classId': 2, 'className': 'Paladin', 'specName': 'Retribution',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'white and silver paladin knight with 2h sword, no gold',
    },
    {
        'id': '05_crimson_blood_knight',
        'armorType': 'Plate', 'classId': 1, 'className': 'Warrior', 'specName': 'Arms',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'crimson red blood knight with 2h axe, no purple, no green',
    },
    {
        'id': '06_cobalt_frost_ranger',
        'armorType': 'Mail', 'classId': 3, 'className': 'Hunter', 'specName': 'Marksmanship',
        'weaponMode': 'ranged', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'cobalt blue frost ranger with bow, sleek minimal shoulders, no cloak',
    },
    {
        'id': '07_emerald_druid_scout',
        'armorType': 'Leather', 'classId': 11, 'className': 'Druid', 'specName': 'Balance',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'forest green druid scout with staff, grounded, no glow, not bulky',
    },
    {
        'id': '08_void_purple_mage',
        'armorType': 'Cloth', 'classId': 8, 'className': 'Mage', 'specName': 'Arcane',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'void purple arcane mage with staff, glowing ethereal look',
    },
    {
        'id': '09_ember_orange_shaman',
        'armorType': 'Mail', 'classId': 7, 'className': 'Shaman', 'specName': 'Elemental',
        'weaponMode': 'mh-oh', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'fiery orange ember shaman, glowing elemental look, no robes',
    },
    {
        'id': '10_steel_iron_footman',
        'armorType': 'Plate', 'classId': 1, 'className': 'Warrior', 'specName': 'Protection',
        'weaponMode': 'mh-oh', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'weathered steel iron footman with 1h sword and shield, grounded low fantasy, no glow',
    },
    {
        'id': '11_golden_paladin',
        'armorType': 'Plate', 'classId': 2, 'className': 'Paladin', 'specName': 'Retribution',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'golden radiant paladin champion with 2h mace, ornate royal armor',
    },
    {
        'id': '12_pilgrim_zero_plate',
        'armorType': 'Plate', 'classId': 2, 'className': 'Paladin', 'specName': 'Retribution',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'traveling pilgrim paladin with zero plate armor, simple brown cloth look, no glow, 2h mace',
    },
    {
        'id': '13_no_skulls_dk',
        'armorType': 'Plate', 'classId': 6, 'className': 'Death Knight', 'specName': 'Unholy',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'clean steel and blue knight with zero skulls and no bones, 2h sword',
    },
    {
        'id': '14_battlemage_no_robes',
        'armorType': 'Cloth', 'classId': 8, 'className': 'Mage', 'specName': 'Frost',
        'weaponMode': 'mh-oh', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'cobalt blue battle mage with pants, no robes, no skirts, simple 1h sword',
    },
    {
        'id': '15_shirtless_barbarian',
        'armorType': 'Plate', 'classId': 1, 'className': 'Warrior', 'specName': 'Arms',
        'weaponMode': '2h', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'shirtless savage warrior with 2h axe, no shirt, no helm, no cloak, brown and iron',
    },
    {
        'id': '16_refine_shaman_black',
        'armorType': 'Mail', 'classId': 7, 'className': 'Shaman', 'specName': 'Elemental',
        'weaponMode': 'mh-oh', 'raceId': 1, 'raceName': 'Human', 'gender': 0,
        'prompt': 'bright blue lightning shaman with glowing shoulders',
        'refinement': 'Switch to all black gear, no glow, sleek and not bulky',
    },
]

FALLBACK_INV = {
    'head': 1, 'shoulder': 3, 'back': 16, 'chest': 5, 'shirt': 4, 'tabard': 19,
    'wrist': 9, 'hands': 10, 'waist': 6, 'legs': 7, 'feet': 8, 'mainHand': 21, 'offHand': 14,
}

HARNESS_HTML = """
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; background: #141820; overflow: hidden; }
    #stage { width: 520px; height: 640px; position: relative; background: #161b24; }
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

    window.renderOutfit = async function(itemsPairs) {
      const el = document.getElementById('stage');
      if (window._viewer) {
        try { window._viewer.destroy(); } catch (e) {}
        window._viewer = null;
      }
      const host = document.createElement('div');
      host.style.width = '100%';
      host.style.height = '100%';
      el.replaceChildren(host);

      const cust = await ensureCust();
      window._viewer = new window.ZamModelViewer({
        type: 2,
        contentPath: '/api/modelviewer/',
        container: window.jQuery(host),
        aspect: 520 / 640,
        hd: true,
        models: { id: 1, type: 16 },
        charCustomization: { options: cust, sheathMain: -1, sheathOff: -1 },
        items: itemsPairs,
      });
      return true;
    };

    window.setAngle = function(azimuth) {
      try {
        if (window._viewer && window._viewer.renderer) {
          window._viewer.renderer.azimuth = azimuth;
        }
      } catch (e) {}
    };
  </script>
</body>
</html>
"""


def get_gemini_key():
    return (os.environ.get('GEMINI_VISION_RAW_KEY') or os.environ.get('GEMINI_API_KEY') or '').strip()


def call_forge_api(server_url, tc, api_key):
    payload = {
        'prompt': tc['prompt'],
        'refinementInstruction': tc.get('refinement') or None,
        'context': {
            'raceId': tc['raceId'],
            'raceName': tc['raceName'],
            'faction': 'Alliance',
            'gender': tc['gender'],
            'classId': tc['classId'],
            'className': tc['className'],
            'specName': tc['specName'],
            'armorType': tc['armorType'],
            'weaponMode': tc['weaponMode'],
        },
        'clientCandidatesBySlot': {},
        'approachesSummary': [],
    }
    req = urllib.request.Request(
        f'{server_url}/api/ai/forge',
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'Content-Type': 'application/json',
            'x-gemini-api-key': api_key,
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read().decode('utf-8'))


def grade_screenshot_with_vision(png_path, tc, picked_items_desc, hidden_slots, api_key):
    with open(png_path, 'rb') as f:
        b64 = base64.b64encode(f.read()).decode('ascii')

    system_prompt = (
        'You are a strict, honest World of Warcraft transmog visual critic grading a live 3D character render. '
        'Look ONLY at what is actually visible in the 3D screenshot. Do not be polite — call out any slot whose '
        'actual rendered color, bulkiness, glow, material (plate vs cloth/leather), robe/pants, or weapon clashes '
        'with the player prompt or the rest of the outfit. Return JSON ONLY.'
    )
    user_text = (
        f"PLAYER PROMPT: {tc['prompt']}\n"
        f"{'REFINEMENT OVERRIDE: ' + tc['refinement'] if tc.get('refinement') else ''}\n"
        f"CHARACTER: {tc['raceName']} {tc['className']} ({tc['armorType']})\n"
        f"HIDDEN SLOTS: {', '.join(hidden_slots) if hidden_slots else 'none'}\n"
        f"EQUIPPED ITEMS:\n" + '\n'.join(picked_items_desc) + '\n\n'
        'Return JSON ONLY matching:\n'
        '{\n'
        '  "promptFidelity": 1-5,\n'
        '  "colorCohesion": 1-5,\n'
        '  "silhouetteBalance": 1-5,\n'
        '  "overallScore": 1-5,\n'
        '  "visualSummary": "1-2 sentences describing the actual visible colors and silhouette in the 3D image",\n'
        '  "flaggedSlots": [{"slot": "waist", "reason": "short specific visual flaw"}],\n'
        '  "biggestGap": "the single biggest visual issue, or none"\n'
        '}'
    )

    models = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview']
    last_err = 'unknown'
    for model_id in models:
        gen_cfg = {'responseMimeType': 'application/json', 'temperature': 0.2}
        if model_id == 'gemini-3-flash-preview':
            gen_cfg['thinkingConfig'] = {'thinkingLevel': 'low'}
        body = {
            'systemInstruction': {'parts': [{'text': system_prompt}]},
            'contents': [{
                'role': 'user',
                'parts': [
                    {'text': user_text},
                    {'inline_data': {'mime_type': 'image/png', 'data': b64}},
                ],
            }],
            'generationConfig': gen_cfg,
        }
        req = urllib.request.Request(
            f'https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent',
            data=json.dumps(body).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'x-goog-api-key': api_key},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                data = json.loads(r.read().decode('utf-8'))
            txt = data['candidates'][0]['content']['parts'][0]['text']
            return json.loads(txt)
        except Exception as e:
            last_err = f'{model_id}: {e}'
    return {
        'promptFidelity': 0, 'colorCohesion': 0, 'silhouetteBalance': 0, 'overallScore': 0,
        'visualSummary': f'Vision grading failed: {last_err}', 'flaggedSlots': [], 'biggestGap': last_err,
    }


async def run_eval(server_url, out_dir, limit):
    os.makedirs(out_dir, exist_ok=True)
    api_key = get_gemini_key()
    if not api_key:
        raise RuntimeError('Missing GEMINI_API_KEY / GEMINI_VISION_RAW_KEY')

    with open(CATALOG_PATH, 'r', encoding='utf-8') as f:
        catalog = json.load(f)
    by_id = {int(it['id']): it for it in catalog}

    with open(JQUERY_PATH, 'r', encoding='utf-8') as f:
        jquery_js = f.read()

    suite = VISUAL_SUITE[:limit] if limit > 0 else VISUAL_SUITE
    results = []

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            executable_path='/usr/bin/google-chrome',
            args=[
                '--use-gl=angle',
                '--use-angle=swiftshader',
                '--enable-webgl',
                '--ignore-gpu-blocklist',
                '--no-sandbox',
            ],
        )
        context = await browser.new_context(viewport={'width': 540, 'height': 660})
        page = await context.new_page()

        async def handle_route(route):
            url = route.request.url
            if url.endswith('/__harness__.html'):
                await route.fulfill(status=200, content_type='text/html', body=HARNESS_HTML)
            elif url.endswith('/__local_jquery__.js'):
                await route.fulfill(status=200, content_type='application/javascript', body=jquery_js)
            else:
                await route.continue_()

        await page.route('**/*', handle_route)
        await page.goto(f'{server_url}/__harness__.html', wait_until='networkidle')

        for idx, tc in enumerate(suite, 1):
            if idx > 1:
                await asyncio.sleep(3.5)
            t0 = time.time()
            print(f'[{idx}/{len(suite)}] Running {tc["id"]}...', flush=True)
            try:
                forge_resp = call_forge_api(server_url, tc, api_key)
            except Exception as e:
                print(f'  ERROR /api/ai/forge failed: {e}', flush=True)
                results.append({'id': tc['id'], 'error': str(e)})
                continue

            approaches = forge_resp.get('approaches') or []
            app0 = next((a for a in approaches if a.get('id') == 'mixed-custom'), approaches[0] if approaches else None)
            if not app0:
                results.append({'id': tc['id'], 'error': 'No approaches returned'})
                continue

            hidden = set((forge_resp.get('stage1') or {}).get('hiddenSlots') or [])
            picks = app0.get('picks') or {}

            items_pairs = []
            picked_desc = []
            order = ['head', 'shoulder', 'back', 'chest', 'shirt', 'tabard', 'wrist', 'hands', 'waist', 'legs', 'feet', 'mainHand', 'offHand']
            for slot in order:
                if slot in hidden:
                    continue
                pk = picks.get(slot)
                if not pk or not pk.get('id'):
                    continue
                it = by_id.get(int(pk['id']))
                if not it or not it.get('displayId'):
                    continue
                inv = it.get('inventoryType') or FALLBACK_INV.get(slot, 5)
                if slot == 'offHand' and inv in (13, 21):
                    inv = 22
                items_pairs.append([int(inv), int(it['displayId'])])
                picked_desc.append(f"  - {slot}: {it['name']} (id={it['id']}, fam={it.get('visual',{}).get('colorFamily')})")

            # Prewarm proxy cache for these items
            try:
                req = urllib.request.Request(
                    f'{server_url}/api/modelviewer-prewarm',
                    data=json.dumps({'items': items_pairs}).encode('utf-8'),
                    headers={'Content-Type': 'application/json'},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=20):
                    pass
            except Exception:
                pass

            await page.evaluate('pairs => window.renderOutfit(pairs)', items_pairs)
            await page.wait_for_timeout(4500)
            # Slightly turn 3/4 front so weapon + silhouette are clearly visible
            await page.evaluate('window.setAngle(4.35)')
            await page.wait_for_timeout(600)

            png_path = os.path.join(out_dir, f"{tc['id']}.png")
            stage_el = page.locator('#stage')
            await stage_el.screenshot(path=png_path)

            grade = grade_screenshot_with_vision(png_path, tc, picked_desc, sorted(hidden), api_key)
            elapsed = time.time() - t0
            print(
                f"  -> overall={grade.get('overallScore')}/5 (prompt={grade.get('promptFidelity')}, "
                f"color={grade.get('colorCohesion')}, sil={grade.get('silhouetteBalance')}) "
                f"flags={len(grade.get('flaggedSlots') or [])} ({elapsed:.1f}s)",
                flush=True,
            )
            if grade.get('flaggedSlots'):
                for fl in grade['flaggedSlots'][:3]:
                    print(f"     ! {fl.get('slot')}: {fl.get('reason')}", flush=True)

            results.append({
                'id': tc['id'],
                'prompt': tc['prompt'],
                'refinement': tc.get('refinement'),
                'conceptName': app0.get('conceptName'),
                'colorAudit': app0.get('colorAudit'),
                'hiddenSlots': sorted(hidden),
                'pickedItems': picked_desc,
                'screenshot': png_path,
                'grade': grade,
            })

        await browser.close()

    out_json = os.path.join(out_dir, 'results.json')
    with open(out_json, 'w', encoding='utf-8') as f:
        json.dump(results, f, indent=2)

    valid = [r for r in results if 'grade' in r and r['grade'].get('overallScore', 0) > 0]
    if valid:
        avg_overall = sum(r['grade']['overallScore'] for r in valid) / len(valid)
        avg_prompt = sum(r['grade']['promptFidelity'] for r in valid) / len(valid)
        avg_color = sum(r['grade']['colorCohesion'] for r in valid) / len(valid)
        avg_sil = sum(r['grade']['silhouetteBalance'] for r in valid) / len(valid)
        pass_4plus = sum(1 for r in valid if r['grade']['overallScore'] >= 4)
        print('\n=======================================================')
        print('  3D VISUAL EVAL + GEMINI VISION SCORECARD')
        print('=======================================================')
        print(f'Graded Outfits:      {len(valid)}/{len(suite)}')
        print(f'4+/5 Pass Rate:      {pass_4plus}/{len(valid)} ({(pass_4plus/len(valid)*100):.1f}%)')
        print(f'Avg Overall Score:   {avg_overall:.2f} / 5.00')
        print(f'Avg Prompt Fidelity: {avg_prompt:.2f} / 5.00')
        print(f'Avg Color Cohesion:  {avg_color:.2f} / 5.00')
        print(f'Avg Silhouette:      {avg_sil:.2f} / 5.00')
        print(f'Saved results to:    {out_json}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--server', default='http://127.0.0.1:3001')
    parser.add_argument('--out', required=True)
    parser.add_argument('--limit', type=int, default=0)
    args = parser.parse_args()
    asyncio.run(run_eval(args.server, args.out, args.limit))
