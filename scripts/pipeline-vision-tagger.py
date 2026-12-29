#!/usr/bin/env python3
"""
Pipelined Gemini 3.5 Flash Vision tagger for 3x2 close-up sheets.
- Watches vision_full_run/render_index.json (or runs on all rendered sheets)
- Tags 6 items per sheet with full locked RichVisualSpec schema
- Uses concurrent workers with automatic 429 exponential backoff
- Checkpoints after EVERY sheet so zero API calls are ever lost
- Propagates pHash duplicates automatically and merges into expandedDb2Catalog.json
"""
import argparse
import base64
import concurrent.futures
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')
DEFAULT_OUT = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/4dcb9872-2db4-4274-91af-ea9ed68c0396/vision_full_run'

MODEL_CHAIN = [
    'gemini-3.1-flash-lite-preview',
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview',
    'gemini-3.8-flash',
]

SYSTEM_PROMPT = """You are a World of Warcraft 3D Transmog Visual Inspector.
You are looking at a high-res 3x2 close-up contact sheet of up to 6 REAL rendered 3D WoW armor/weapon models.
Each tile has a bottom label strip: `ID:<number> | <ARMOR_TYPE> | <SLOT_OR_WEAPON>` and item name.

Inspect ONLY what your eyes actually see in the 3D render (ignore the mannequin's bare skin/brown underwear, and NEVER trust the item name — names lie!).
Return JSON ONLY with this exact schema:
{
  "items": [
    {
      "id": 12345,
      "visible": true,
      "dominantColors": ["1-3 exact shade phrases ordered by area e.g. 'matte dark gunmetal charcoal', 'muted deep maroon'"],
      "trimAndAccents": ["specific gems, trims, chains, or 'none'"],
      "metalFinish": "one of: none, matte-dark-iron, weathered-steel, polished-chrome, oxidized-teal-steel, dull-bronze, bright-gold, copper",
      "saturation": "one of: muted, rich, vivid",
      "colorTemperature": "one of: warm, cool, neutral, mixed",
      "glow": { "level": "none|subtle|heavy", "color": "color or null", "location": "where or null" },
      "particleFx": "one of: none, sparks / lightning, flames / embers, smoke / shadow, dripping / ooze, floating runes / orbs, petals / leaves",
      "readsAsWeight": "for armor only (null for weapons): cloth / fabric | leather / hide | chainmail / scale | heavy plate metal | fur / bone / primal | accessory / eyewear",
      "readsAsForm": "for weapons/offhands/shields only (null for armor): concrete visual form e.g. 'two-handed iron shovel', 'steel blacksmith tongs', 'curved purple scimitar'",
      "primaryMaterial": "exact visible material e.g. 'heavy plated bronze metal', 'thick weathered leather', 'woven cloth'",
      "secondaryMaterials": ["0-3 secondary materials"],
      "materialMismatchNote": "optional string ONLY if visual appearance differs from equip class (e.g. 'Mail slot, visually heavy plated metal' or 'Off-Hand slot, visually blacksmith tongs'), else null",
      "ornateness": "one of: plain / utilitarian, moderately detailed, ornate / ceremonial, extreme / monstrous",
      "bulkiness": "one of: minimal, moderate, bulky, oversized",
      "coverage": "one of: minimal / exposed, fitted, full armor, flowing robe / kilt",
      "silhouette": "concise 3-6 word visual shape",
      "visualArchetype": "e.g. frontline soldier, wilderness scout, tribal hunter / shaman, dark assassin / rogue, regal noble, battle-mage / caster, monstrous / corrupted, civilian / worker",
      "culturalMotif": "e.g. universal / generic, orcish / horde, dwarven / dark-iron, elven / thalassian, human / alliance, troll / zandalari, tribal / primal, vrykul / nordic, undead / necrotic, demonic / fel, draconic, goblin / steampunk, pirate / nautical, cosmic / void",
      "wearAndTear": "one of: pristine / ceremonial, clean / standard, weathered / battle-worn, tattered / ragged",
      "tone": "one of: serious / grounded, high-fantasy / heroic, dark / menacing, whimsical / novelty / silly",
      "weaponRole": "for weapons/offhands/shields only (null for armor): martial weapon | caster staff / focus | tool / improvised | ceremonial / ornate | trophy / monster-part | novelty / joke",
      "asymmetric": false,
      "skinExposure": "one of: none / covered, arms / midriff, heavy / revealing",
      "visualSummary": "1-2 crisp sentences describing what this piece ACTUALLY looks like in 3D",
      "notableDetails": ["0-2 concrete quirks e.g. 'barefoot toes exposed', 'high collar hides beard'"],
      "matchingGuidance": "1 short sentence on what finishes/colors it pairs with and what it clashes with"
    }
  ]
}
RULES:
- Set visible=false ONLY if the piece is completely invisible/missing on the mannequin or the tile is blank.
- Be exact about metal vs. leather vs. cloth (do NOT call plated metal boots leather!).
- Return strictly valid JSON containing every ID shown in the sheet."""


def call_vision_sheet(api_key: str, png_path: str, expected_ids: list[int]) -> list[dict]:
    with open(png_path, 'rb') as f:
        b64 = base64.b64encode(f.read()).decode('ascii')

    body = json.dumps({
        'systemInstruction': {'parts': [{'text': SYSTEM_PROMPT}]},
        'contents': [{
            'role': 'user',
            'parts': [
                {'inline_data': {'mime_type': 'image/png', 'data': b64}},
                {'text': f'Inspect all {len(expected_ids)} tiles and return RichVisualSpec JSON. Expected IDs: {expected_ids}'},
            ],
        }],
        'generationConfig': {
            'responseMimeType': 'application/json',
            'temperature': 0.2,
        },
    }).encode('utf-8')

    last_err = 'Unknown error'
    for model in MODEL_CHAIN:
        url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
        for attempt in range(3):
            if attempt > 0:
                time.sleep(2 if '503' in last_err else 4 * (2 ** attempt))
            req = urllib.request.Request(
                url,
                data=body,
                headers={'Content-Type': 'application/json', 'x-goog-api-key': api_key},
                method='POST',
            )
            try:
                with urllib.request.urlopen(req, timeout=75) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                raw_text = data['candidates'][0]['content']['parts'][0]['text']
                parsed = json.loads(raw_text)
                items = parsed.get('items') if isinstance(parsed, dict) else parsed
                if isinstance(items, list) and len(items) > 0:
                    return items
            except urllib.error.HTTPError as e:
                err_txt = e.read().decode('utf-8', errors='ignore')[:220]
                last_err = f'{model} HTTP {e.code}: {err_txt}'
                if e.code in (400, 401, 403):
                    raise RuntimeError(last_err)
                if e.code == 404:
                    break
                if e.code == 503 and attempt >= 1:
                    break
                if e.code == 429:
                    time.sleep(10 * (attempt + 1))
            except Exception as e:
                last_err = f'{model}: {e}'

    raise RuntimeError(f'All models failed for {os.path.basename(png_path)}: {last_err}')


def merge_checkpoint_into_catalog(checkpoint_path: str, index_path: str):
    with open(checkpoint_path) as f:
        specs = json.load(f)
    dups = {}
    if os.path.exists(index_path):
        with open(index_path) as f:
            dups = json.load(f).get('duplicates', {})

    # Propagate pHash duplicate specs
    for dup_id_str, orig_id in dups.items():
        if dup_id_str not in specs and str(orig_id) in specs:
            cloned = dict(specs[str(orig_id)])
            cloned['id'] = int(dup_id_str)
            specs[dup_id_str] = cloned

    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    cleaned = []
    merged = 0
    removed = 0
    for it in catalog:
        row = specs.get(str(it['id']))
        if row:
            if row.get('visible') is False:
                removed += 1
                continue
            spec = {k: v for k, v in row.items() if k not in ('id', 'visible') and v is not None}
            it['richVisual'] = spec
            v = it.setdefault('visual', {})
            v['visionVerified'] = True
            glow_lv = (spec.get('glow') or {}).get('level', 'none')
            v['glowLevel'] = glow_lv
            v['hasAnimatedFx'] = spec.get('particleFx', 'none') != 'none' or glow_lv == 'heavy'
            bk = spec.get('bulkiness', 'moderate')
            v['bulkiness'] = 'minimal' if bk == 'minimal' else ('bulky' if bk in ('bulky', 'oversized') else 'medium')
            if spec.get('silhouette'): v['silhouette'] = spec['silhouette']
            if spec.get('primaryMaterial'): v['material'] = spec['primaryMaterial']
            v['subdued'] = spec.get('saturation') == 'muted' and glow_lv == 'none' and spec.get('tone') != 'whimsical / novelty / silly'
            if spec.get('visualSummary'): v['visualNote'] = spec['visualSummary']
            mf = spec.get('metalFinish', 'none')
            if mf == 'bright-gold': v['metalTrim'], v['metalWarmth'] = 'gold', 'warm'
            elif mf == 'dull-bronze': v['metalTrim'], v['metalWarmth'] = 'bronze', 'warm'
            elif mf == 'copper': v['metalTrim'], v['metalWarmth'] = 'copper', 'warm'
            elif mf == 'matte-dark-iron': v['metalTrim'], v['metalWarmth'] = 'dark-iron', 'cool'
            elif mf in ('weathered-steel', 'polished-chrome', 'oxidized-teal-steel'): v['metalTrim'], v['metalWarmth'] = 'silver', 'cool'
            else: v['metalTrim'], v['metalWarmth'] = 'none', 'neutral'
            merged += 1
        cleaned.append(it)

    with open(CATALOG_PATH, 'w') as f:
        json.dump(cleaned, f, separators=(',', ':'))

    total_rich = sum(1 for x in cleaned if x.get('richVisual'))
    print(f'Merged {merged} new specs (removed {removed} invisible). Total RichVisualSpec: {total_rich}/{len(cleaned)}', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out-dir', default=DEFAULT_OUT)
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--rpm-delay', type=float, default=0.5, help='Seconds delay per worker between calls')
    parser.add_argument('--watch', action='store_true', help='Poll render_index.json until completed=True')
    parser.add_argument('--merge-only', action='store_true')
    args = parser.parse_args()

    index_path = os.path.join(args.out_dir, 'render_index.json')
    sheets_dir = os.path.join(args.out_dir, 'sheets')
    checkpoint_path = os.path.join(args.out_dir, 'rich_specs_checkpoint.json')

    if args.merge_only:
        merge_checkpoint_into_catalog(checkpoint_path, index_path)
        return

    api_key = (
        os.environ.get('GEMINI_VISION_RAW_KEY')
        or os.environ.get('GEMINI_AISTUDIO_KEY')
        or os.environ.get('GEMINI_VISION_API_KEY')
        or os.environ.get('GEMINI_API_KEY')
        or ''
    ).strip()
    if not api_key:
        print('ERROR: No Gemini API key env var is set.', file=sys.stderr)
        sys.exit(1)

    specs = {}
    if os.path.exists(checkpoint_path):
        with open(checkpoint_path) as f:
            specs = json.load(f)

    lock = threading.Lock()
    done_sheets = 0
    failed_sheets = []

    def process_one(sname, ids):
        nonlocal done_sheets
        png_path = os.path.join(sheets_dir, sname)
        try:
            rows = call_vision_sheet(api_key, png_path, ids)
            valid = set(ids)
            with lock:
                for row in rows:
                    iid = int(row.get('id', 0))
                    if iid in valid:
                        specs[str(iid)] = row
                tmp_cp = checkpoint_path + '.tmp'
                with open(tmp_cp, 'w') as f:
                    json.dump(specs, f)
                os.replace(tmp_cp, checkpoint_path)
                done_sheets += 1
                if done_sheets % 10 == 0:
                    print(f'  [Vision] Tagged {done_sheets} sheets ({len(specs)} items total)', flush=True)
        except Exception as e:
            with lock:
                failed_sheets.append((sname, str(e)[:180]))
                print(f'  [Vision WARN] {sname} failed: {str(e)[:180]}', flush=True)
        if args.rpm_delay > 0:
            time.sleep(args.rpm_delay)

    submitted = set()
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        futs = []
        while True:
            if not os.path.exists(index_path):
                if not args.watch:
                    print(f'ERROR: {index_path} not found.', file=sys.stderr)
                    sys.exit(1)
                time.sleep(3)
                continue

            with open(index_path) as f:
                render_index = json.load(f)

            sheets = render_index.get('sheets', {})
            newly_queued = 0
            for sname, ids in sorted(sheets.items()):
                if sname in submitted:
                    continue
                if all(str(i) in specs for i in ids):
                    submitted.add(sname)
                    continue
                submitted.add(sname)
                futs.append(pool.submit(process_one, sname, ids))
                newly_queued += 1

            if newly_queued:
                print(f'[Vision] Queued {newly_queued} new sheets (total queued={len(submitted)}, tagged_items={len(specs)})', flush=True)

            if not args.watch or render_index.get('completed') is True:
                break
            time.sleep(5)

        for fut in concurrent.futures.as_completed(futs):
            fut.result()

    print(f'[Vision] Finished pass: {done_sheets} sheets tagged, {len(specs)} items in checkpoint, {len(failed_sheets)} failed.', flush=True)
    merge_checkpoint_into_catalog(checkpoint_path, index_path)


if __name__ == '__main__':
    main()
