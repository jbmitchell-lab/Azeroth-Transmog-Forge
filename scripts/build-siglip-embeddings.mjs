#!/usr/bin/env node
/**
 * Offline SigLIP Cross-Modal Image Indexer (Phase 1 PoC — $0.00 local ONNX).
 *
 * Encodes cached 192x192 3D renders from server/data/thumbs.bin with
 * Xenova/siglip-base-patch16-224 (q8 ONNX), L2-normalizes the 768-dim vectors,
 * and quantizes them to int8 in server/data/siglipImageEmb.bin + siglipImageIndex.json.
 *
 * Usage:
 *   node scripts/build-siglip-embeddings.mjs --slots legs,feet
 *   node scripts/build-siglip-embeddings.mjs                 # all slots (resumable!)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoProcessor, SiglipVisionModel, RawImage } from '@huggingface/transformers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CATALOG_PATH = path.join(ROOT, 'public/data/expandedDb2Catalog.json');
const THUMBS_BIN = path.join(ROOT, 'server/data/thumbs.bin');
const THUMBS_IDX = path.join(ROOT, 'server/data/thumbsIndex.json');
const EMB_BIN = path.join(ROOT, 'server/data/siglipImageEmb.bin');
const EMB_IDX = path.join(ROOT, 'server/data/siglipImageIndex.json');

const MODEL_ID = 'Xenova/siglip-base-patch16-224';
const DIM = 768;
const BATCH_SIZE = 16;

function parseArgs() {
  const args = process.argv.slice(2);
  let slots = null;
  let limit = 0;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--slots' && args[i + 1]) {
      slots = new Set(args[++i].split(',').map((s) => s.trim()).filter(Boolean));
    } else if (args[i] === '--limit' && args[i + 1]) {
      limit = Number(args[++i]) || 0;
    }
  }
  return { slots, limit };
}

function quantizeL2ToInt8(vec, offset, dim) {
  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    const v = vec[offset + i];
    normSq += v * v;
  }
  const inv = 1 / Math.sqrt(normSq || 1);
  const out = Buffer.allocUnsafe(dim);
  for (let i = 0; i < dim; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(vec[offset + i] * inv * 127)));
    out.writeInt8(q, i);
  }
  return out;
}

async function main() {
  const { slots, limit } = parseArgs();
  const rawCat = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const items = Array.isArray(rawCat) ? rawCat : rawCat.items;
  const thumbsIdx = JSON.parse(fs.readFileSync(THUMBS_IDX, 'utf8'));

  // Load existing embeddings if resuming
  let embIndex = { model: MODEL_ID, dim: DIM, ids: [] };
  let existingChunks = [];
  if (fs.existsSync(EMB_IDX) && fs.existsSync(EMB_BIN)) {
    embIndex = JSON.parse(fs.readFileSync(EMB_IDX, 'utf8'));
    existingChunks = [fs.readFileSync(EMB_BIN)];
  }
  const doneIds = new Set(embIndex.ids.map(Number));

  let todo = items.filter((it) => {
    if (doneIds.has(it.id)) return false;
    if (!thumbsIdx[String(it.id)]) return false;
    if (slots && !slots.has(it.slot)) return false;
    return true;
  });
  if (limit > 0) todo = todo.slice(0, limit);

  console.log(
    `[SigLIP Indexer] Already encoded=${doneIds.size}, todo=${todo.length}` +
      (slots ? ` (slots=${[...slots].join(',')})` : ' (all slots)')
  );
  if (todo.length === 0) return;

  const tLoad = Date.now();
  const [processor, visionModel] = await Promise.all([
    AutoProcessor.from_pretrained(MODEL_ID),
    SiglipVisionModel.from_pretrained(MODEL_ID, { dtype: 'q8' }),
  ]);
  console.log(`[SigLIP Indexer] Loaded ${MODEL_ID} (q8) in ${((Date.now() - tLoad) / 1000).toFixed(1)}s`);

  const thumbsFd = fs.openSync(THUMBS_BIN, 'r');
  const t0 = Date.now();
  let encoded = 0;

  for (let start = 0; start < todo.length; start += BATCH_SIZE) {
    const batch = todo.slice(start, start + BATCH_SIZE);
    const imgs = [];
    const validItems = [];
    for (const it of batch) {
      const [off, len] = thumbsIdx[String(it.id)];
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(thumbsFd, buf, 0, len, off);
      try {
        const rawImg = await RawImage.fromBlob(new Blob([buf], { type: 'image/jpeg' }));
        imgs.push(rawImg);
        validItems.push(it);
      } catch {
        // Skip corrupt thumbnail
      }
    }
    if (imgs.length === 0) continue;

    const imgInputs = await processor(imgs);
    const { pooler_output } = await visionModel(imgInputs);
    const data = pooler_output.data;

    for (let j = 0; j < validItems.length; j++) {
      existingChunks.push(quantizeL2ToInt8(data, j * DIM, DIM));
      embIndex.ids.push(validItems[j].id);
      encoded++;
    }

    if (encoded % 160 === 0 || start + BATCH_SIZE >= todo.length) {
      const elapsed = (Date.now() - t0) / 1000;
      const rate = encoded / Math.max(0.1, elapsed);
      const eta = (todo.length - encoded) / Math.max(0.1, rate);
      console.log(
        `  [SigLIP] ${encoded}/${todo.length} (${rate.toFixed(1)} img/s, ETA ${(eta / 60).toFixed(1)}m)`
      );
      // Checkpoint every ~320 items or at end
      if (encoded % 320 === 0 || start + BATCH_SIZE >= todo.length) {
        fs.writeFileSync(EMB_BIN, Buffer.concat(existingChunks));
        fs.writeFileSync(EMB_IDX, JSON.stringify(embIndex));
      }
    }
  }

  fs.closeSync(thumbsFd);
  const finalSizeMB = (fs.statSync(EMB_BIN).size / 1024 / 1024).toFixed(2);
  console.log(
    `[SigLIP Indexer] Done! Total indexed=${embIndex.ids.length} (${finalSizeMB} MB int8) in ${((Date.now() - t0) / 1000).toFixed(1)}s.`
  );
}

main().catch((err) => {
  console.error('[SigLIP Indexer] Fatal:', err);
  process.exit(1);
});
