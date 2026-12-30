#!/usr/bin/env python3
"""
Autonomous Transmog QA Agent for Azeroth Lost & Found.

End-to-end autonomous test loop:
  1. Prompt Generator Agent (Gemini): invents N realistic, diverse WoW player transmog prompts
     across classes, armor types, weapon modes, and aesthetic themes (avoiding past history).
  2. Live App Tester: submits each generated prompt to POST <app-url>/api/ai/forge.
  3. 3D Visual Renderer: renders the returned outfit in headless Chromium via ZamModelViewer.
  4. Vision Grader Agent (Gemini Vision): strictly grades the 3D render on Prompt Fidelity,
     Color Cohesion, Silhouette Balance, Overall Score (1-5), and categorizes per-slot flaws.
  5. Diagnostic Report Builder: writes a Markdown report + JSON results + updates history.

Usage:
  python3 scripts/autonomous-qa-agent.py --count 5 --url https://azeroth-transmog-forge.cloud.run
  npm run qa:agent -- --count 5
"""

import argparse
import asyncio
import base64
import datetime
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from playwright.async_api import async_playwright

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
JQUERY_PATH = os.path.join(REPO_ROOT, 'node_modules/jquery/dist/jquery.min.js')
DEFAULT_HISTORY = os.path.join(REPO_ROOT, 'qa_reports/history.json')

# Canonical WoW class/spec/armor/weapon presets so generated prompts are always valid WoW characters
CLASS_PRESETS = [
    {'classId': 1, 'className': 'Warrior', 'specName': 'Arms', 'armorType': 'Plate', 'weaponMode': '2h'},
    {'classId': 1, 'className': 'Warrior', 'specName': 'Protection', 'armorType': 'Plate', 'weaponMode': 'mh-oh'},
    {'classId': 2, 'className': 'Paladin', 'specName': 'Retribution', 'armorType': 'Plate', 'weaponMode': '2h'},
    {'classId': 2, 'className': 'Paladin', 'specName': 'Protection', 'armorType': 'Plate', 'weaponMode': 'mh-oh'},
    {'classId': 6, 'className': 'Death Knight', 'specName': 'Unholy', 'armorType': 'Plate', 'weaponMode': '2h'},
    {'classId': 3, 'className': 'Hunter', 'specName': 'Marksmanship', 'armorType': 'Mail', 'weaponMode': 'ranged'},
    {'classId': 7, 'className': 'Shaman', 'specName': 'Enhancement', 'armorType': 'Mail', 'weaponMode': 'dual'},
    {'classId': 7, 'className': 'Shaman', 'specName': 'Elemental', 'armorType': 'Mail', 'weaponMode': 'mh-oh'},
    {'classId': 4, 'className': 'Rogue', 'specName': 'Assassination', 'armorType': 'Leather', 'weaponMode': 'dual'},
    {'classId': 11, 'className': 'Druid', 'specName': 'Balance', 'armorType': 'Leather', 'weaponMode': '2h'},
    {'classId': 10, 'className': 'Monk', 'specName': 'Windwalker', 'armorType': 'Leather', 'weaponMode': 'dual'},
    {'classId': 5, 'className': 'Priest', 'specName': 'Holy', 'armorType': 'Cloth', 'weaponMode': '2h'},
    {'classId': 8, 'className': 'Mage', 'specName': 'Frost', 'armorType': 'Cloth', 'weaponMode': '2h'},
    {'classId': 9, 'className': 'Warlock', 'specName': 'Destruction', 'armorType': 'Cloth', 'weaponMode': '2h'},
]

RENDER_HTML_TEMPLATE = """<!doctype html>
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


def load_env_file():
    env_path = os.path.join(REPO_ROOT, '.env')
    if not os.path.exists(env_path):
        return
    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def get_gemini_key():
    return (os.environ.get('GEMINI_VISION_RAW_KEY') or os.environ.get('GEMINI_API_KEY') or '').strip()


def call_gemini_json(system_prompt, user_parts, api_key, temperature=0.7):
    models = ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview']
    last_err = 'unknown'
    for model_id in models:
        gen_cfg = {'responseMimeType': 'application/json', 'temperature': temperature}
        if model_id == 'gemini-3-flash-preview':
            gen_cfg['thinkingConfig'] = {'thinkingLevel': 'low'}
        body = {
            'systemInstruction': {'parts': [{'text': system_prompt}]},
            'contents': [{'role': 'user', 'parts': user_parts}],
            'generationConfig': gen_cfg,
        }
        url = f'https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={api_key}'
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                resp = json.loads(r.read().decode('utf-8'))
            text = resp['candidates'][0]['content']['parts'][0]['text']
            return json.loads(text)
        except Exception as e:
            last_err = f'{model_id}: {e}'
    raise RuntimeError(f'Gemini API failed: {last_err}')


def generate_player_prompts(count, recent_prompts, api_key):
    """Autonomous Prompt Generator Agent: creates realistic, varied WoW player transmog requests."""
    system_prompt = (
        'You are a veteran World of Warcraft transmog enthusiast generating realistic, natural-language '
        'appearance requests that real players type into a transmog builder app. '
        'Generate diverse, reasonable, specific, and visually testable prompts spanning different armor types '
        '(Plate, Mail, Leather, Cloth), classes, weapon types, color palettes, and silhouettes '
        '(e.g. grounded/low-fantasy, sleek/minimalist, strict monochrome, ceremonial/noble, rugged scout, '
        'elemental/arcane, dark/gothic). Every prompt should be 1-2 natural sentences with clear visual '
        'criteria (colors, vibe, bulk/glow preferences, weapon or cloak/helm preferences) so a human critic '
        'can objectively grade whether the resulting 3D outfit matches. Return JSON ONLY.'
    )
    presets_text = json.dumps(CLASS_PRESETS)
    avoid_text = '\n'.join(f'- {p}' for p in recent_prompts[-25:]) if recent_prompts else '(none)'
    user_text = (
        f'Generate exactly {count} distinct World of Warcraft transmog test cases.\n'
        f'Cover a balanced mix of armor types (Plate, Mail, Leather, Cloth) and weapon modes.\n'
        f'Each test case MUST pick one of these valid class presets:\n{presets_text}\n\n'
        f'Do NOT repeat or closely paraphrase any of these recently tested prompts:\n{avoid_text}\n\n'
        'Return JSON ONLY matching:\n'
        '{\n'
        '  "cases": [\n'
        '    {\n'
        '      "id": "short_snake_case_slug",\n'
        '      "archetype": "e.g. low-fantasy | monochrome | elemental | minimalist | noble | rugged",\n'
        '      "classId": 1,\n'
        '      "className": "Warrior",\n'
        '      "specName": "Arms",\n'
        '      "armorType": "Plate",\n'
        '      "weaponMode": "2h",\n'
        '      "prompt": "Natural realistic player prompt (1-2 sentences)"\n'
        '    }\n'
        '  ]\n'
        '}'
    )
    data = call_gemini_json(system_prompt, [{'text': user_text}], api_key, temperature=0.85)
    cases = data.get('cases', [])[:count]
    # Normalize against canonical CLASS_PRESETS
    valid_by_key = {(p['className'].lower(), p['weaponMode']): p for p in CLASS_PRESETS}
    valid_by_cls = {p['className'].lower(): p for p in CLASS_PRESETS}
    cleaned = []
    for idx, c in enumerate(cases):
        cls_key = str(c.get('className', 'Warrior')).lower()
        wm = str(c.get('weaponMode', '2h')).lower()
        preset = valid_by_key.get((cls_key, wm)) or valid_by_cls.get(cls_key) or CLASS_PRESETS[idx % len(CLASS_PRESETS)]
        cleaned.append({
            'id': f"{idx+1:02d}_{str(c.get('id') or 'case').strip().lower().replace(' ', '_')[:36]}",
            'archetype': str(c.get('archetype') or 'general'),
            'classId': preset['classId'],
            'className': preset['className'],
            'specName': preset['specName'],
            'armorType': preset['armorType'],
            'weaponMode': preset['weaponMode'],
            'raceId': 1,
            'raceName': 'Human',
            'gender': 0,
            'prompt': str(c.get('prompt') or '').strip(),
        })
    return [c for c in cleaned if c['prompt']]


def call_forge_api(app_url, tc, api_key):
    payload = {
        'prompt': tc['prompt'],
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
        f"{app_url.rstrip('/')}/api/ai/forge",
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'Content-Type': 'application/json',
            'x-gemini-api-key': api_key,
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode('utf-8'))


def grade_outfit_3d(png_path, tc, picked_desc, hidden_slots, api_key):
    with open(png_path, 'rb') as f:
        b64 = base64.b64encode(f.read()).decode('ascii')

    system_prompt = (
        'You are a strict, honest World of Warcraft transmog QA critic grading a live 3D character render '
        'produced by an AI transmog app. Judge ONLY what is actually visible in the 3D image. '
        'Call out any slot whose visible color, bulkiness, glow, material, robe/pants, or weapon clashes '
        'with the player prompt or overall outfit cohesion. Return JSON ONLY.'
    )
    user_text = (
        f"PLAYER PROMPT: {tc['prompt']}\n"
        f"CHARACTER: {tc['raceName']} {tc['className']} ({tc['armorType']}, weaponMode={tc['weaponMode']})\n"
        f"HIDDEN SLOTS: {', '.join(hidden_slots) if hidden_slots else 'none'}\n"
        f"EQUIPPED ITEMS:\n" + '\n'.join(picked_desc) + '\n\n'
        'Return JSON ONLY matching:\n'
        '{\n'
        '  "promptFidelity": 1-5,\n'
        '  "colorCohesion": 1-5,\n'
        '  "silhouetteBalance": 1-5,\n'
        '  "overallScore": 1-5,\n'
        '  "visualSummary": "1-2 sentences describing what the 3D character actually looks like",\n'
        '  "flaggedSlots": [\n'
        '    {\n'
        '      "slot": "waist",\n'
        '      "category": "one of: color_mismatch | bulk_violation | glow_violation | weapon_mismatch | silhouette_clash | theme_mismatch | missing_piece",\n'
        '      "reason": "specific visual flaw"\n'
        '    }\n'
        '  ],\n'
        '  "biggestGap": "the single biggest visual issue, or none"\n'
        '}'
    )
    return call_gemini_json(
        system_prompt,
        [
            {'text': user_text},
            {'inline_data': {'mime_type': 'image/png', 'data': b64}},
        ],
        api_key,
        temperature=0.2,
    )


def build_markdown_report(out_dir, app_url, results):
    total = len(results)
    graded = [r for r in results if r.get('grade')]
    pass4 = sum(1 for r in graded if (r['grade'].get('overallScore') or 0) >= 4)
    avg_ov = sum(r['grade'].get('overallScore', 0) for r in graded) / max(1, len(graded))
    avg_pf = sum(r['grade'].get('promptFidelity', 0) for r in graded) / max(1, len(graded))
    avg_cc = sum(r['grade'].get('colorCohesion', 0) for r in graded) / max(1, len(graded))
    avg_sb = sum(r['grade'].get('silhouetteBalance', 0) for r in graded) / max(1, len(graded))
    avg_ms = sum(r.get('latencySec', 0) for r in results) / max(1, total)

    cat_counts = Counter()
    slot_counts = Counter()
    for r in graded:
        for fl in r['grade'].get('flaggedSlots') or []:
            cat_counts[fl.get('category', 'other')] += 1
            slot_counts[fl.get('slot', 'unknown')] += 1

    lines = [
        '# Autonomous Transmog QA Agent Report',
        '',
        f'- **Target App:** {app_url}',
        f'- **Run Timestamp:** {datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}',
        f'- **Prompts Generated & Tested:** {total} ({len(graded)} graded)',
        f'- **4+/5 Pass Rate:** **{pass4}/{len(graded)} ({100.0 * pass4 / max(1, len(graded)):.1f}%)**',
        f'- **Avg Overall Score:** **{avg_ov:.2f} / 5.00** (Prompt Fidelity: {avg_pf:.2f} | Color Cohesion: {avg_cc:.2f} | Silhouette: {avg_sb:.2f})',
        f'- **Avg App Latency:** {avg_ms:.1f}s',
        '',
        '## Systemic Failure Breakdown',
        '',
        '| Failure Category | Count | Most Flagged Slots |',
        '|---|---:|---|',
    ]
    top_slots = ', '.join(f'`{s}` ({c})' for s, c in slot_counts.most_common(5)) or 'none'
    if cat_counts:
        for idx, (cat, cnt) in enumerate(cat_counts.most_common()):
            lines.append(f'| `{cat}` | {cnt} | {top_slots if idx == 0 else ""} |')
    else:
        lines.append('| none | 0 | none |')

    lines += ['', '## Per-Prompt Results', '']
    for r in results:
        g = r.get('grade') or {}
        score_str = (
            f"Overall **{g.get('overallScore', '?')}/5** "
            f"(Prompt {g.get('promptFidelity', '?')}, Color {g.get('colorCohesion', '?')}, Silhouette {g.get('silhouetteBalance', '?')})"
            if g else f"ERROR: {r.get('error', 'ungraded')}"
        )
        lines += [
            f"### {r['id']} — {r['className']} ({r['armorType']}, {r['weaponMode']}) [{r['archetype']}]",
            f"> **Prompt:** {r['prompt']}",
            f"- **Score:** {score_str} | **Latency:** {r.get('latencySec', 0):.1f}s | **Concept:** `{r.get('conceptName', 'n/a')}`",
            f"- **SigLIP-RRF Active Slots:** `{len(r.get('siglipRrfSlots') or [])}`",
        ]
        if g.get('visualSummary'):
            lines.append(f"- **Visual Summary:** {g['visualSummary']}")
        if g.get('biggestGap') and str(g['biggestGap']).lower() != 'none':
            lines.append(f"- **Biggest Gap:** {g['biggestGap']}")
        if g.get('flaggedSlots'):
            lines.append('- **Flagged Slots:**')
            for fl in g['flaggedSlots']:
                lines.append(f"  - `{fl.get('slot')}` (`{fl.get('category', 'other')}`): {fl.get('reason')}")
        if r.get('pickedItems'):
            lines.append('- **Equipped:** ' + ' · '.join(x.strip().lstrip('- ') for x in r['pickedItems']))
        if r.get('screenshot'):
            lines.append(f"- **3D Render:** `{os.path.basename(r['screenshot'])}`")
        lines.append('')

    report_path = os.path.join(out_dir, 'report.md')
    with open(report_path, 'w') as f:
        f.write('\n'.join(lines))
    return report_path, {
        'graded': len(graded),
        'pass4': pass4,
        'avgOverall': round(avg_ov, 2),
        'avgPrompt': round(avg_pf, 2),
        'avgColor': round(avg_cc, 2),
        'avgSilhouette': round(avg_sb, 2),
        'avgLatencySec': round(avg_ms, 1),
        'topCategories': cat_counts.most_common(5),
        'topSlots': slot_counts.most_common(5),
    }


async def run_agent(app_url, count, out_dir, history_path):
    load_env_file()
    api_key = get_gemini_key()
    if not api_key:
        raise RuntimeError('GEMINI_API_KEY (or GEMINI_VISION_RAW_KEY) is required in environment or .env')

    os.makedirs(out_dir, exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(history_path)), exist_ok=True)

    history = []
    if os.path.exists(history_path):
        try:
            history = json.load(open(history_path))
        except Exception:
            history = []
    recent_prompts = [h.get('prompt', '') for h in history if h.get('prompt')]

    print(f'[QA Agent] Generating {count} fresh WoW transmog prompts via Gemini...')
    cases = generate_player_prompts(count, recent_prompts, api_key)
    print(f'[QA Agent] Generated {len(cases)} prompts. Target app: {app_url}')

    raw_cat = json.load(open(CATALOG_PATH))
    items_list = raw_cat['items'] if isinstance(raw_cat, dict) else raw_cat
    item_by_id = {int(it['id']): it for it in items_list}
    jquery_js = open(JQUERY_PATH, 'rb').read()

    results = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
        )
        context = await browser.new_context(viewport={'width': 520, 'height': 640})
        page = await context.new_page()

        # Serve our 3D viewer harness on the app's own origin so /api/modelviewer/ works directly!
        base_origin = app_url.rstrip('/')
        await page.route(f'{base_origin}/__qa_render__.html', lambda route: route.fulfill(
            status=200, content_type='text/html; charset=utf-8', body=RENDER_HTML_TEMPLATE
        ))
        await page.route(f'{base_origin}/__local_jquery__.js', lambda route: route.fulfill(
            status=200, content_type='application/javascript', body=jquery_js
        ))
        await page.goto(f'{base_origin}/__qa_render__.html', wait_until='domcontentloaded', timeout=30000)
        await page.wait_for_function('() => typeof window.ZamModelViewer === "function"', timeout=30000)

        for idx, tc in enumerate(cases, 1):
            print(f"\n[{idx}/{len(cases)}] {tc['id']} ({tc['className']} / {tc['armorType']} / {tc['weaponMode']})")
            print(f"  Prompt: {tc['prompt']}")
            t0 = time.time()
            try:
                resp = call_forge_api(app_url, tc, api_key)
                latency = time.time() - t0
                approaches = resp.get('approaches') or []
                if not approaches:
                    raise RuntimeError(f"Empty approaches returned: {resp.get('error') or 'unknown'}")
                app0 = approaches[0]
                picks = app0.get('picks') or {}
                hidden = app0.get('hiddenSlots') or []
                hidden_set = set(hidden)

                pairs = []
                picked_desc = []
                for slot, pick in picks.items():
                    if slot in hidden_set:
                        continue
                    iid = int(pick['id'] if isinstance(pick, dict) else pick)
                    it = item_by_id.get(iid)
                    if not it:
                        continue
                    inv = int(it.get('inventoryType') or 0)
                    if slot == 'offHand' and inv in (13, 21):
                        inv = 22
                    did = int(it.get('displayId') or 0)
                    if inv > 0 and did > 0:
                        pairs.append([inv, did])
                    fam = (it.get('visual') or {}).get('colorFamily', '?')
                    picked_desc.append(f"  - {slot}: {it.get('name')} (id={iid}, fam={fam})")

                await page.evaluate('async (pairs) => { await window.renderOutfit(pairs); }', pairs)
                await asyncio.sleep(6.0 if base_origin.startswith('https://') else 3.5)
                await page.evaluate('() => window.setAngle(0.35)')
                await asyncio.sleep(0.8)

                png_path = os.path.join(out_dir, f"{tc['id']}.png")
                await page.locator('#stage').screenshot(path=png_path)

                grade = grade_outfit_3d(png_path, tc, picked_desc, hidden, api_key)
                flags = grade.get('flaggedSlots') or []
                print(
                    f"  -> Overall={grade.get('overallScore')}/5 "
                    f"(prompt={grade.get('promptFidelity')}, color={grade.get('colorCohesion')}, "
                    f"sil={grade.get('silhouetteBalance')}) flags={len(flags)} ({latency:.1f}s)"
                )
                for fl in flags[:3]:
                    print(f"     ! {fl.get('slot')} [{fl.get('category', 'other')}]: {fl.get('reason')}")

                rec = {
                    **tc,
                    'latencySec': round(latency, 2),
                    'conceptName': app0.get('conceptName'),
                    'colorAudit': app0.get('colorAudit'),
                    'siglipRrfSlots': (resp.get('meta') or {}).get('siglipRrfSlots') or [],
                    'hiddenSlots': hidden,
                    'pickedItems': picked_desc,
                    'screenshot': png_path,
                    'grade': grade,
                }
                results.append(rec)
                history.append({
                    'timestamp': datetime.datetime.now().isoformat(),
                    'id': tc['id'],
                    'className': tc['className'],
                    'armorType': tc['armorType'],
                    'prompt': tc['prompt'],
                    'overallScore': grade.get('overallScore'),
                })
            except Exception as e:
                latency = time.time() - t0
                print(f'  -> ERROR ({latency:.1f}s): {e}')
                results.append({**tc, 'latencySec': round(latency, 2), 'error': str(e), 'grade': None})

        await browser.close()

    with open(os.path.join(out_dir, 'results.json'), 'w') as f:
        json.dump(results, f, indent=2)
    with open(history_path, 'w') as f:
        json.dump(history[-200:], f, indent=2)

    report_path, summary = build_markdown_report(out_dir, app_url, results)
    print('\n=======================================================')
    print('  AUTONOMOUS TRANSMOG QA AGENT — FINAL SCORECARD')
    print('=======================================================')
    print(f"Target App:          {app_url}")
    print(f"Graded Prompts:      {summary['graded']}/{len(results)}")
    print(f"4+/5 Pass Rate:      {summary['pass4']}/{summary['graded']} ({100.0 * summary['pass4'] / max(1, summary['graded']):.1f}%)")
    print(f"Avg Overall Score:   {summary['avgOverall']:.2f} / 5.00")
    print(f"Avg Prompt Fidelity: {summary['avgPrompt']:.2f} / 5.00")
    print(f"Avg Color Cohesion:  {summary['avgColor']:.2f} / 5.00")
    print(f"Avg Silhouette:      {summary['avgSilhouette']:.2f} / 5.00")
    print(f"Avg Latency:         {summary['avgLatencySec']:.1f}s")
    print(f"Top Failure Cats:    {summary['topCategories']}")
    print(f"Markdown Report:     {report_path}")


def main():
    ap = argparse.ArgumentParser(description='Autonomous Transmog QA Agent for Azeroth Lost & Found')
    ap.add_argument('--url', default='https://azeroth-transmog-forge.cloud.run', help='Live or local app URL')
    ap.add_argument('--count', type=int, default=5, help='Number of fresh prompts to generate and test')
    ap.add_argument('--out', default='', help='Output directory for screenshots, JSON, and report.md')
    ap.add_argument('--history', default=DEFAULT_HISTORY, help='History JSON path to avoid duplicate prompts')
    args = ap.parse_args()

    out_dir = args.out or os.path.join(
        REPO_ROOT,
        'qa_reports',
        datetime.datetime.now().strftime('%Y%m%d_%H%M%S'),
    )
    asyncio.run(run_agent(args.url, args.count, out_dir, args.history))


if __name__ == '__main__':
    main()
