/**
 * Cross-Modal SigLIP Text Encoder + Reciprocal Rank Fusion (RRF) — Phase 1 PoC.
 *
 * Non-destructive module wired behind USE_SIGLIP_RRF=1 or request retrievalMode='siglip-rrf'.
 * Loads int8-quantized 3D item image embeddings (server/data/siglipImageEmb.bin) into memory
 * and encodes user prompts on CPU (~130ms, $0.00) using Xenova/siglip-base-patch16-224 (q8 ONNX).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EMB_BIN = path.join(ROOT, 'server/data/siglipImageEmb.bin');
const EMB_IDX = path.join(ROOT, 'server/data/siglipImageIndex.json');
const BANK_BIN = path.join(ROOT, 'server/data/siglipConceptBank.bin');
const BANK_JSON = path.join(ROOT, 'server/data/siglipConceptBank.json');

let loadedIndex = null;
let embMatrix = null; // Int8Array (N * dim)
let idToRow = null;   // Map<number, number>
let dim = 768;
let modelId = 'Xenova/siglip-base-patch16-224';

let conceptBank = null;    // { concepts: [...] }
let conceptMatrix = null;  // Int8Array (M * dim)

let textEncoderPromise = null;

export function loadSiglipImageStore() {
  if (idToRow !== null) return idToRow.size > 0;
  idToRow = new Map();
  try {
    if (!fs.existsSync(EMB_IDX) || !fs.existsSync(EMB_BIN)) return false;
    loadedIndex = JSON.parse(fs.readFileSync(EMB_IDX, 'utf8'));
    dim = Number(loadedIndex.dim || 768);
    modelId = loadedIndex.model || modelId;
    const raw = fs.readFileSync(EMB_BIN);
    embMatrix = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    const ids = Array.isArray(loadedIndex.ids) ? loadedIndex.ids : [];
    for (let i = 0; i < ids.length; i++) {
      idToRow.set(Number(ids[i]), i);
    }
    console.log(`[SigLIP RRF] Loaded ${idToRow.size} int8 visual embeddings (${dim}-dim, ${(raw.byteLength / 1024 / 1024).toFixed(2)} MB).`);
    return idToRow.size > 0;
  } catch (err) {
    console.warn('[SigLIP RRF] Failed to load embedding store:', err instanceof Error ? err.message : err);
    return false;
  }
}

function loadConceptBank() {
  if (conceptBank !== null) return conceptBank.concepts.length > 0;
  conceptBank = { concepts: [] };
  try {
    if (!fs.existsSync(BANK_JSON) || !fs.existsSync(BANK_BIN)) return false;
    conceptBank = JSON.parse(fs.readFileSync(BANK_JSON, 'utf8'));
    const raw = fs.readFileSync(BANK_BIN);
    conceptMatrix = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    console.log(`[SigLIP RRF] Loaded ${conceptBank.concepts.length} concept-bank vectors (${(raw.byteLength / 1024).toFixed(1)} KB, 0 MB ONNX RAM).`);
    return conceptBank.concepts.length > 0;
  } catch (err) {
    console.warn('[SigLIP RRF] Failed to load concept bank:', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * 0-MB-ONNX query vector synthesis from our pre-computed SigLIP concept bank (< 0.5 ms).
 * Handles positive concept matches AND negative polarity ("no glow", "not bulky", "no gold").
 */
export function synthesizeConceptQueryVec(text) {
  if (!loadSiglipImageStore() || !loadConceptBank()) return null;
  const hay = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ')} `;
  if (hay.trim().length === 0) return null;

  const acc = new Float32Array(dim);
  let matched = 0;

  for (let idx = 0; idx < conceptBank.concepts.length; idx++) {
    const c = conceptBank.concepts[idx];
    let weight = 0;
    for (const kw of c.keywords || []) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const negRx = new RegExp(`\\b(?:no|not|without|zero|avoid|never|don't use|do not use)\\s+(?:\\w+\\s+){0,2}${escaped}\\b`, 'i');
      const posRx = new RegExp(`\\b${escaped}\\b`, 'i');
      if (negRx.test(hay)) {
        // Explicit negation of a concept (unless the concept itself is already a "no X" concept like glow_none)
        if (!kw.startsWith('no ') && !kw.startsWith('non-') && !kw.startsWith('zero ')) {
          weight = Math.min(weight, -0.45);
        } else {
          weight = Math.max(weight, 1.0);
        }
      } else if (posRx.test(hay)) {
        weight = Math.max(weight, 1.0);
      }
    }
    if (weight !== 0) {
      const base = idx * dim;
      for (let i = 0; i < dim; i++) {
        acc[i] += weight * (conceptMatrix[base + i] / 127);
      }
      matched++;
    }
  }

  if (matched === 0) return null;
  let normSq = 0;
  for (let i = 0; i < dim; i++) normSq += acc[i] * acc[i];
  const inv = 1 / Math.sqrt(normSq || 1);
  for (let i = 0; i < dim; i++) acc[i] *= inv;
  return acc;
}

export function hasSiglipEmbedding(itemId) {
  if (idToRow === null) loadSiglipImageStore();
  return idToRow.has(Number(itemId));
}

async function getSiglipTextEncoder() {
  if (!textEncoderPromise) {
    textEncoderPromise = (async () => {
      const { env, AutoTokenizer, SiglipTextModel } = await import('@huggingface/transformers');
      if (process.env.HF_CACHE_DIR) {
        env.cacheDir = process.env.HF_CACHE_DIR;
      } else if (process.env.K_SERVICE) {
        env.cacheDir = '/tmp/.hf-cache';
      }
      const [tokenizer, textModel] = await Promise.all([
        AutoTokenizer.from_pretrained(modelId),
        SiglipTextModel.from_pretrained(modelId, { dtype: 'q8' }),
      ]);
      return { tokenizer, textModel };
    })();
  }
  return textEncoderPromise;
}

/**
 * Encodes a visual prompt into an L2-normalized 768-dim Float32Array.
 * On 512 MiB Cloud Run (K_SERVICE without USE_SIGLIP_ONNX=1), uses the 0-MB-RAM concept bank (< 1 ms).
 * Locally (or with USE_SIGLIP_ONNX=1), uses the full ONNX SigLIP text encoder with concept-bank fallback.
 */
export async function encodeSiglipQuery(text) {
  if (!loadSiglipImageStore()) return null;
  const clean = String(text || '').trim();
  if (!clean) return null;

  const useConceptBankOnly = Boolean(process.env.K_SERVICE) && process.env.USE_SIGLIP_ONNX !== '1';
  if (useConceptBankOnly) {
    return synthesizeConceptQueryVec(clean);
  }

  try {
    const { tokenizer, textModel } = await getSiglipTextEncoder();
    const inputs = tokenizer([clean], { padding: 'max_length', truncation: true });
    const { pooler_output } = await textModel(inputs);
    const data = pooler_output.data;
    let normSq = 0;
    for (let i = 0; i < dim; i++) normSq += data[i] * data[i];
    const inv = 1 / Math.sqrt(normSq || 1);
    const out = new Float32Array(dim);
    for (let i = 0; i < dim; i++) out[i] = data[i] * inv;
    return out;
  } catch {
    return synthesizeConceptQueryVec(clean);
  }
}

export function siglipCosineSim(itemId, queryVec) {
  if (!queryVec || !embMatrix || !idToRow) return null;
  const row = idToRow.get(Number(itemId));
  if (row === undefined) return null;
  const base = row * dim;
  let dot = 0;
  for (let i = 0; i < dim; i++) {
    dot += queryVec[i] * embMatrix[base + i];
  }
  return dot / 127;
}

/**
 * Blends existing metadata/CIELAB rank with SigLIP visual similarity rank via Reciprocal Rank Fusion (RRF).
 * Expects `entries` already sorted descending by metadata score and hard-pre-filtered.
 * Returns a new re-ordered array (or the original array if < 4 items have SigLIP embeddings).
 */
export function rerankSlotWithSiglipRrf(entries, queryVec, options = {}) {
  const { rrfK = 60, siglipWeight = 0.55, metaWeight = 1.0, topK = 48 } = options;
  if (!queryVec || !Array.isArray(entries) || entries.length < 2) return { entries, used: false };

  const head = entries.slice(0, topK);
  const tail = entries.slice(topK);

  const scored = [];
  let hits = 0;
  for (let i = 0; i < head.length; i++) {
    const sim = siglipCosineSim(head[i].item.id, queryVec);
    if (sim !== null) hits++;
    scored.push({ entry: head[i], metaRank: i + 1, sim });
  }
  if (hits < 4) return { entries, used: false };

  const withSim = scored.filter((x) => x.sim !== null).sort((a, b) => b.sim - a.sim);
  const siglipRankMap = new Map();
  for (let i = 0; i < withSim.length; i++) {
    siglipRankMap.set(withSim[i].entry.item.id, i + 1);
  }

  const fused = scored.map((x) => {
    const sRank = siglipRankMap.get(x.entry.item.id) ?? (withSim.length + x.metaRank);
    const rrf = metaWeight / (rrfK + x.metaRank) + siglipWeight / (rrfK + sRank);
    return { ...x, siglipRank: sRank, rrf };
  });
  fused.sort((a, b) => b.rrf - a.rrf);

  return {
    entries: [
      ...fused.map((x) => ({
        ...x.entry,
        siglipSim: x.sim,
        siglipRank: x.siglipRank,
        rrfScore: x.rrf,
      })),
      ...tail,
    ],
    used: true,
  };
}
