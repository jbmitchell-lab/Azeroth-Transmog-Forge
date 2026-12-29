#!/usr/bin/env python3
"""
Pre-computes compact 256-dim int8-quantized semantic embeddings over all 6,190
verified RichVisualSpec descriptions using gemini-embedding-001:batchEmbedContents.
Output: server/data/richVisualEmbeddings.json (~2 MB, loads in <30 ms at server startup).
"""
import base64
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request

CATALOG_PATH = 'public/data/expandedDb2Catalog.json'
OUT_PATH = 'server/data/richVisualEmbeddings.json'
MODEL = 'models/gemini-embedding-001'
DIM = 256
BATCH_SIZE = 100


def build_item_text(it: dict) -> str:
    rv = it.get('richVisual') or {}
    prov = it.get('provenance') or {}
    parts = [
        f"{it.get('name', '')} ({it.get('slot', '')}, {it.get('armorType', '')})",
        f"Colors: {', '.join(rv.get('dominantColors') or [])}. Trim: {', '.join(rv.get('trimAndAccents') or [])}. Metal: {rv.get('metalFinish', 'none')}.",
        f"Temp: {rv.get('colorTemperature', '')}, Sat: {rv.get('saturation', '')}, Ornateness: {rv.get('ornateness', '')}, Bulk: {rv.get('bulkiness', '')}, Wear: {rv.get('wearAndTear', '')}, Tone: {rv.get('tone', '')}.",
        f"Material: {rv.get('readsAsWeight') or rv.get('readsAsForm') or rv.get('primaryMaterial', '')}. Archetype: {rv.get('visualArchetype', '')}. Motif: {rv.get('culturalMotif', '')}.",
        f"Summary: {rv.get('visualSummary', '')}",
    ]
    if rv.get('notableDetails'):
        parts.append(f"Details: {', '.join(rv['notableDetails'])}.")
    if rv.get('weaponRole'):
        parts.append(f"Weapon role: {rv['weaponRole']}.")
    if prov.get('tierClass'):
        parts.append(f"Provenance: {prov['tierClass']} ({it.get('expansion', '')}).")
    return ' '.join(p for p in parts if p).strip()


def quantize_unit_int8(vec: list[float]) -> bytes:
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    # Unit vector components in 256-dim are typically within [-0.35, 0.35]; scale by 360 and clamp to [-127, 127]
    out = bytearray(len(vec))
    for i, x in enumerate(vec):
        q = int(round((x / norm) * 360.0))
        if q > 127:
            q = 127
        elif q < -127:
            q = -127
        out[i] = q & 0xFF
    return bytes(out)


def embed_batch(api_key: str, texts: list[str]) -> list[list[float]]:
    url = f'https://generativelanguage.googleapis.com/v1beta/{MODEL}:batchEmbedContents'
    payload = json.dumps({
        'requests': [
            {
                'model': MODEL,
                'content': {'parts': [{'text': t}]},
                'taskType': 'RETRIEVAL_DOCUMENT',
                'outputDimensionality': DIM,
            }
            for t in texts
        ]
    }).encode('utf-8')

    for attempt in range(4):
        if attempt > 0:
            time.sleep(3 * (2 ** attempt))
        req = urllib.request.Request(
            url,
            data=payload,
            headers={'Content-Type': 'application/json', 'x-goog-api-key': api_key},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode('utf-8'))
            return [e['values'] for e in data['embeddings']]
        except urllib.error.HTTPError as e:
            err = e.read().decode('utf-8', errors='ignore')[:200]
            if e.code in (400, 401, 403):
                raise RuntimeError(f'HTTP {e.code}: {err}')
            if e.code == 429:
                time.sleep(10 * (attempt + 1))
            print(f'  Retryable HTTP {e.code}: {err}', flush=True)
        except Exception as e:
            print(f'  Retryable error: {e}', flush=True)
    raise RuntimeError('Failed to embed batch after retries')


def main():
    api_key = (
        os.environ.get('GEMINI_VISION_RAW_KEY')
        or os.environ.get('GEMINI_API_KEY')
        or ''
    ).strip()
    if not api_key:
        print('ERROR: GEMINI_VISION_RAW_KEY not set', file=sys.stderr)
        sys.exit(1)

    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    ids = []
    raw_bytes = bytearray()
    total = len(catalog)
    t0 = time.time()

    for start in range(0, total, BATCH_SIZE):
        batch = catalog[start : start + BATCH_SIZE]
        texts = [build_item_text(it) for it in batch]
        vecs = embed_batch(api_key, texts)
        for it, vec in zip(batch, vecs):
            ids.append(int(it['id']))
            raw_bytes.extend(quantize_unit_int8(vec))
        done = min(start + BATCH_SIZE, total)
        if done % 1000 == 0 or done == total:
            print(f'Embedded {done}/{total} items in {time.time()-t0:.1f}s', flush=True)
        time.sleep(0.25)

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, 'w') as f:
        json.dump({
            'model': MODEL,
            'dim': DIM,
            'scale': 360.0,
            'ids': ids,
            'vectorsB64': base64.b64encode(bytes(raw_bytes)).decode('ascii'),
        }, f, separators=(',', ':'))

    size_mb = os.path.getsize(OUT_PATH) / (1024 * 1024)
    print(f'Wrote {OUT_PATH} ({size_mb:.2f} MB) for {len(ids)} items.', flush=True)


if __name__ == '__main__':
    main()
