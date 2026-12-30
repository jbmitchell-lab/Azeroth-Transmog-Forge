import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
sharp.cache(false);
sharp.concurrency(1);
import { fileURLToPath } from 'node:url';
import {
  checkHardConstraintViolation,
  extractVisualConstraints,
  scoreItemVisualConstraints,
} from './visualConstraints.mjs';
import { encodeSiglipQuery, rerankSlotWithSiglipRrf } from './siglipRrf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DISK_CACHE_DIR = path.join(os.tmpdir(), 'atf-modelviewer-cache');
try {
  fs.mkdirSync(DISK_CACHE_DIR, { recursive: true });
} catch {
  // Non-fatal if tmpdir not writable
}

const PORT = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 8080 : 3001));
const USER_AGENT =
  'AzerothTransmogForge/2.0 (+https://github.com/jbmitchell-lab/Azeroth-Transmog-Forge)';
const MODELVIEWER_UPSTREAM = 'https://wow.zamimg.com/modelviewer/live';
const NETHER_TOOLTIP_UPSTREAM = 'https://nether.wowhead.com/tooltip/item';

const ALLOWED_MODELVIEWER_PATH =
  /^[a-z0-9]+(?:\/[a-z0-9_.-]+)*\.(?:json|m2|skin|webp|png|jpg|jpeg|bone|anim|skel|phys|js|wasm)$/i;

const MIME_BY_EXT = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.wasm': 'application/wasm',
};

// Simple bounded Map LRU cache
class BoundedCache {
  constructor(maxEntries, maxBytes = 64 * 1024 * 1024) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.totalBytes = 0;
    this.map = new Map();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key, value, byteSize = 1024) {
    if (byteSize > this.maxBytes / 4) return;
    if (this.map.has(key)) {
      const prev = this.map.get(key);
      this.totalBytes -= prev.byteSize;
      this.map.delete(key);
    }
    while (
      this.map.size >= this.maxEntries ||
      this.totalBytes + byteSize > this.maxBytes
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      this.totalBytes -= oldest.byteSize;
      this.map.delete(oldestKey);
    }
    this.map.set(key, { value, byteSize });
    this.totalBytes += byteSize;
  }
}

const IS_CLOUD_RUN = Boolean(process.env.K_SERVICE);
const modelAssetCache = new BoundedCache(
  IS_CLOUD_RUN ? 260 : 1200,
  (IS_CLOUD_RUN ? 24 : 140) * 1024 * 1024
);
const tooltipCache = new BoundedCache(
  IS_CLOUD_RUN ? 800 : 2500,
  (IS_CLOUD_RUN ? 4 : 12) * 1024 * 1024
);

function getDiskCachePath(rawPath) {
  const hash = crypto.createHash('sha1').update(rawPath).digest('hex');
  const ext = path.extname(rawPath).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
  return path.join(DISK_CACHE_DIR, `${hash}${ext}`);
}

function readDiskCache(rawPath) {
  if (IS_CLOUD_RUN) return null; // /tmp on Cloud Run is in-memory tmpfs; never double-cache in RAM
  try {
    const fp = getDiskCachePath(rawPath);
    if (!fs.existsSync(fp)) return null;
    const body = fs.readFileSync(fp);
    const ext = path.extname(rawPath).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
    return { status: 200, contentType, body };
  } catch {
    return null;
  }
}

function writeDiskCache(rawPath, body) {
  if (IS_CLOUD_RUN) return; // /tmp on Cloud Run is in-memory tmpfs
  try {
    const fp = getDiskCachePath(rawPath);
    fs.writeFileSync(fp, body);
  } catch {
    // Ignore disk cache write errors
  }
}

// Gentle concurrency queue + pacing + shared cooldown so parallel 3D asset bursts stay polite to CDN
const MAX_UPSTREAM_CONCURRENCY = 4;
const MIN_REQUEST_SPACING_MS = 45;
let activeUpstreamFetches = 0;
let lastLaunchTs = 0;
let cooldownUntilTs = 0;
const upstreamWaitQueue = [];
const inflightModelFetches = new Map();

function pumpUpstreamQueue() {
  if (activeUpstreamFetches >= MAX_UPSTREAM_CONCURRENCY || upstreamWaitQueue.length === 0) {
    return;
  }
  const now = Date.now();
  const earliest = Math.max(cooldownUntilTs, lastLaunchTs + MIN_REQUEST_SPACING_MS);
  if (now < earliest) {
    setTimeout(pumpUpstreamQueue, Math.min(250, earliest - now) + 5);
    return;
  }
  const job = upstreamWaitQueue.shift();
  if (!job) return;
  lastLaunchTs = Date.now();
  activeUpstreamFetches++;
  job();
}

function runWithUpstreamSlot(fn) {
  return new Promise((resolve, reject) => {
    upstreamWaitQueue.push(() => {
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeUpstreamFetches--;
          pumpUpstreamQueue();
        });
    });
    pumpUpstreamQueue();
  });
}

async function fetchModelAssetWithRetry(rawPath) {
  const upstreamUrl = `${MODELVIEWER_UPSTREAM}/${rawPath}`;
  let lastStatus = 502;
  let lastError = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) {
      const delay = 1000 * attempt + Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, delay));
    }
    try {
      const upstream = await runWithUpstreamSlot(() =>
        fetch(upstreamUrl, {
          method: 'GET',
          headers: {
            'User-Agent': USER_AGENT,
            Accept: '*/*',
          },
          signal: AbortSignal.timeout(20000),
        })
      );

      if (upstream.ok) {
        const arrayBuf = await upstream.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const ext = path.extname(rawPath).toLowerCase();
        const contentType =
          MIME_BY_EXT[ext] || upstream.headers.get('content-type') || 'application/octet-stream';
        return { ok: true, status: 200, contentType, body: buf };
      }

      lastStatus = upstream.status;
      if (upstream.status === 404) {
        return { ok: false, status: 404, error: 'Asset not found (404)' };
      }
      if (upstream.status === 403 || upstream.status === 429) {
        // Trigger shared gentle cooldown so queued bursts pause together instead of piling on
        cooldownUntilTs = Math.max(cooldownUntilTs, Date.now() + 1800);
        console.warn(`[Forge Proxy] Upstream ${upstream.status} on ${rawPath} (attempt ${attempt + 1}), pausing queue briefly.`);
      }
    } catch (err) {
      lastError = err;
    }
  }

  return {
    ok: false,
    status: lastStatus,
    error: lastError instanceof Error ? lastError.message : `Upstream HTTP ${lastStatus}`,
  };
}

// Load verified expanded DB2 catalog on startup and pre-populate per-armor-type lists
// plus optional pre-computed 256-dim int8 semantic embeddings over RichVisualSpec.
let expandedCatalog = [];
const catalogItemById = new Map();
const eligibleItemsByArmorType = {
  Cloth: [],
  Leather: [],
  Mail: [],
  Plate: [],
};
const COMPACT_HEADER =
  'id|slot|name|colors|trim|metalFinish|temp|sat|ornate|bulk|wear|tone|material|archetype|motif|glow|set|exp|tier|avail|wpn|summary';

function formatCompactCatalogRow(item) {
  const v = item.visual || {};
  const rv = item.richVisual || null;
  const s = item.source || {};
  const prov = item.provenance || {};
  const clean = (val) => String(val || '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  const colors = rv && Array.isArray(rv.dominantColors)
    ? rv.dominantColors.slice(0, 2).join(', ')
    : (v.colorFamily || '');
  const trim = rv && Array.isArray(rv.trimAndAccents)
    ? rv.trimAndAccents.slice(0, 2).join(', ')
    : (v.accentColor || '');
  const metalCol = rv ? rv.metalFinish : (v.metalTrim || '');
  const matCol = rv
    ? `${rv.readsAsWeight || rv.readsAsForm || rv.primaryMaterial || ''}${rv.weaponRole ? `(${rv.weaponRole})` : ''}${rv.materialMismatchNote ? ` [!${rv.materialMismatchNote}]` : ''}`
    : (v.material || '');
  const glowCol = rv?.glow?.level && rv.glow.level !== 'none'
    ? `${rv.glow.level}:${rv.glow.color || ''}`
    : (v.glowLevel || 'none');
  const summary = rv
    ? `${clean(rv.visualSummary)} Match: ${clean(rv.matchingGuidance)}`
    : clean(v.visualNote || '');
  return [
    item.id,
    item.slot,
    clean(item.name),
    clean(colors),
    clean(trim),
    clean(metalCol),
    clean(rv?.colorTemperature || ''),
    clean(rv?.saturation || ''),
    clean(rv?.ornateness || ''),
    clean(rv?.bulkiness || v.bulkiness || ''),
    clean(rv?.wearAndTear || ''),
    clean(rv?.tone || ''),
    clean(matCol),
    clean(rv?.visualArchetype || ''),
    clean(rv?.culturalMotif || ''),
    clean(glowCol),
    clean(item.setName),
    clean(item.expansion),
    clean(prov.tierClass),
    clean(s.category || 'obtainable'),
    clean(item.weaponSubtype),
    summary,
  ].join('|');
}

const VERIFIED_EXTRA_IDS = new Set([
  6835,   // Black Tuxedo Pants
  2014,   // Black Metal Greatsword
  226367, // Ugly Black Boots
  242452, // Snowy Sweatpants
  210862, // Trader's Snowy Sarong
]);

function hasRealVisionMetadata(it) {
  if (VERIFIED_EXTRA_IDS.has(Number(it.id))) return true;
  const sum = String(it?.richVisual?.visualSummary || '').trim();
  if (!sum) return false;
  // Synthetic pixel-guessed items end with " (<item.name>)"
  if (it.name && sum.endsWith(`(${it.name})`)) return false;
  return true;
}

const catalogPath = path.join(ROOT, 'public', 'data', 'expandedDb2Catalog.json');
try {
  if (fs.existsSync(catalogPath)) {
    expandedCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'));
    for (const item of expandedCatalog) {
      catalogItemById.set(item.id, item);
    }
    const aiEligibleCatalog = expandedCatalog.filter(hasRealVisionMetadata);
    for (const armor of ['Cloth', 'Leather', 'Mail', 'Plate']) {
      eligibleItemsByArmorType[armor] = aiEligibleCatalog.filter(
        (it) =>
          it.armorType === armor ||
          it.armorType === 'Cosmetic' ||
          it.slot === 'mainHand' ||
          it.slot === 'offHand' ||
          it.slot === 'back'
      );
    }
    console.log(
      `[Forge Server] Loaded ${expandedCatalog.length} DB2 items (${aiEligibleCatalog.length} Vision-verified for AI matching).`
    );
  }
} catch (err) {
  console.warn('[Forge Server] Failed to load expandedDb2Catalog.json:', err.message);
}

// Fast in-memory TF-IDF / BM25 semantic text index over all 6,190 verified 3D RichVisualSpec descriptions
// (works instantly with zero latency and zero API quota cost; blends seamlessly with Gemini embeddings when present)
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'onto', 'over', 'under',
  'are', 'was', 'were', 'has', 'have', 'had', 'not', 'but', 'its', 'his', 'her', 'their',
  'you', 'your', 'our', 'can', 'will', 'would', 'should', 'could', 'make', 'look', 'looks',
  'like', 'very', 'more', 'most', 'some', 'any', 'all', 'none', 'pairs', 'well', 'clashes',
]);
function tokenizeRichText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

const richDocTokensById = new Map();
const tokenIdf = new Map();
if (expandedCatalog.length > 0) {
  const df = new Map();
  for (const item of expandedCatalog) {
    const rv = item.richVisual || {};
    const docText = [
      item.name || '',
      item.setName || '',
      item.expansion || '',
      ...(Array.isArray(rv.dominantColors) ? rv.dominantColors : []),
      ...(Array.isArray(rv.trimAndAccents) ? rv.trimAndAccents : []),
      rv.metalFinish || '',
      rv.readsAsWeight || '',
      rv.readsAsForm || '',
      rv.primaryMaterial || '',
      rv.visualArchetype || '',
      rv.culturalMotif || '',
      rv.wearAndTear || '',
      rv.ornateness || '',
      rv.tone || '',
      rv.weaponRole || '',
      rv.visualSummary || '',
      ...(Array.isArray(rv.notableDetails) ? rv.notableDetails : []),
    ].join(' ');
    const toks = new Set(tokenizeRichText(docText));
    richDocTokensById.set(item.id, toks);
    for (const t of toks) {
      df.set(t, (df.get(t) || 0) + 1);
    }
  }
  const N = expandedCatalog.length;
  for (const [t, count] of df.entries()) {
    tokenIdf.set(t, Math.log((N + 1) / (count + 1)) + 1);
  }
}

function computeRichTfIdfScore(itemId, queryTokens) {
  if (!queryTokens.length) return 0;
  const docSet = richDocTokensById.get(itemId);
  if (!docSet) return 0;
  let sum = 0;
  for (const qt of queryTokens) {
    if (docSet.has(qt)) {
      sum += tokenIdf.get(qt) || 1;
    }
  }
  return sum;
}

// Load pre-computed 256-dim int8 semantic embeddings over RichVisualSpec (if generated)
let embeddingDim = 256;
let embeddingScale = 360.0;
const embeddingById = new Map();
const embeddingsPath = path.join(ROOT, 'server', 'data', 'richVisualEmbeddings.json');
try {
  if (fs.existsSync(embeddingsPath)) {
    const embData = JSON.parse(fs.readFileSync(embeddingsPath, 'utf-8'));
    embeddingDim = Number(embData.dim || 256);
    embeddingScale = Number(embData.scale || 360.0);
    const rawBuf = Buffer.from(embData.vectorsB64 || '', 'base64');
    const ids = Array.isArray(embData.ids) ? embData.ids : [];
    for (let i = 0; i < ids.length; i++) {
      const offset = i * embeddingDim;
      if (offset + embeddingDim <= rawBuf.length) {
        embeddingById.set(
          Number(ids[i]),
          new Int8Array(rawBuf.buffer, rawBuf.byteOffset + offset, embeddingDim)
        );
      }
    }
    console.log(
      `[Forge Server] Loaded ${embeddingById.size} semantic RichVisualSpec embeddings (${embeddingDim}-dim int8).`
    );
  }
} catch (err) {
  console.warn('[Forge Server] Failed to load richVisualEmbeddings.json:', err.message);
}

// Lazy-load full Blizzard Retail DB2 lookup indexes (127k+ items, 164k+ modified appearances, 41k+ color variants)
// only when /api/resolve-displays or /api/blizzard/character is called, and evict after 5 min idle to keep Cloud Run RAM lean.
const displayIndexPath = path.join(ROOT, 'server', 'data', 'itemDisplayIndex.json');
const modIndexPath = path.join(ROOT, 'server', 'data', 'modifiedAppearanceIndex.json');
const itemModIndexPath = path.join(ROOT, 'server', 'data', 'itemModifierDisplayIndex.json');

let lazyDisplayCache = null;
let lazyDisplayEvictTimer = null;

function getBlizzardDisplayIndexes() {
  if (!lazyDisplayCache) {
    let itemDisplayIndex = {};
    let modifiedAppearanceIndex = {};
    let itemModifierDisplayIndex = {};
    try {
      if (fs.existsSync(displayIndexPath)) {
        itemDisplayIndex = JSON.parse(fs.readFileSync(displayIndexPath, 'utf-8'));
      }
      if (fs.existsSync(modIndexPath)) {
        modifiedAppearanceIndex = JSON.parse(fs.readFileSync(modIndexPath, 'utf-8'));
      }
      if (fs.existsSync(itemModIndexPath)) {
        itemModifierDisplayIndex = JSON.parse(fs.readFileSync(itemModIndexPath, 'utf-8'));
      }
      console.log(
        `[Forge Server] Lazy-loaded Blizzard DB2 indexes (${Object.keys(itemDisplayIndex).length} items, ${Object.keys(modifiedAppearanceIndex).length} modApps, ${Object.keys(itemModifierDisplayIndex).length} variants).`
      );
    } catch (err) {
      console.warn('[Forge Server] Failed to lazy-load Blizzard DB2 indexes:', err.message);
    }
    lazyDisplayCache = { itemDisplayIndex, modifiedAppearanceIndex, itemModifierDisplayIndex };
  }
  if (lazyDisplayEvictTimer) clearTimeout(lazyDisplayEvictTimer);
  lazyDisplayEvictTimer = setTimeout(() => {
    lazyDisplayCache = null;
    lazyDisplayEvictTimer = null;
  }, 5 * 60 * 1000);
  if (typeof lazyDisplayEvictTimer.unref === 'function') lazyDisplayEvictTimer.unref();
  return lazyDisplayCache;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// =========================================================================
// 1. Health & Runtime Capability Discovery
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    modelViewerProxy: true,
    tooltipProxy: true,
    serverGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    serverBlizzardConfigured: Boolean(
      process.env.BLIZZARD_CLIENT_ID?.trim() && process.env.BLIZZARD_CLIENT_SECRET?.trim()
    ),
    expandedCatalogCount: expandedCatalog.length,
    fullDisplayIndexCount: lazyDisplayCache
      ? Object.keys(lazyDisplayCache.itemDisplayIndex).length
      : fs.existsSync(displayIndexPath)
        ? 127516
        : 0,
  });
});

// =========================================================================
// 1b. Full Blizzard Item ID -> [inventoryType, displayId] Resolver
// =========================================================================
app.post('/api/resolve-displays', (req, res) => {
  const { itemDisplayIndex } = getBlizzardDisplayIndexes();
  const ids = Array.isArray(req.body?.itemIds) ? req.body.itemIds.slice(0, 60) : [];
  const displays = {};
  for (const raw of ids) {
    const key = String(Number(raw));
    if (itemDisplayIndex[key]) {
      displays[key] = itemDisplayIndex[key];
    }
  }
  res.json({ ok: true, displays });
});

// =========================================================================
// 1c. Official Blizzard Battle.net Profile API (True Active In-Game Transmog!)
// =========================================================================
const bnetTokenCache = new Map(); // clientId -> { token, expiresAt }

async function getBlizzardAccessToken(clientId, clientSecret) {
  const cached = bnetTokenCache.get(clientId);
  if (cached && Date.now() < cached.expiresAt - 60000) {
    return cached.token;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const resp = await fetch('https://oauth.battle.net/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`Battle.net OAuth HTTP ${resp.status}: ${txt.slice(0, 120)}`);
  }
  const data = await resp.json();
  if (!data?.access_token) throw new Error('Battle.net OAuth returned no token');
  bnetTokenCache.set(clientId, {
    token: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  });
  return data.access_token;
}

const BNET_SLOT_MAP = {
  HEAD: 'head',
  SHOULDER: 'shoulder',
  BACK: 'back',
  CHEST: 'chest',
  SHIRT: 'shirt',
  TABARD: 'tabard',
  WRIST: 'wrist',
  HANDS: 'hands',
  WAIST: 'waist',
  LEGS: 'legs',
  FEET: 'feet',
  MAIN_HAND: 'mainHand',
  OFF_HAND: 'offHand',
};

app.post('/api/armory/blizzard', async (req, res) => {
  const clientId =
    (typeof req.headers['x-blizzard-client-id'] === 'string'
      ? req.headers['x-blizzard-client-id'].trim()
      : '') || (process.env.BLIZZARD_CLIENT_ID || '').trim();
  const clientSecret =
    (typeof req.headers['x-blizzard-client-secret'] === 'string'
      ? req.headers['x-blizzard-client-secret'].trim()
      : '') || (process.env.BLIZZARD_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    res.status(400).json({ error: 'Blizzard API credentials not configured.' });
    return;
  }

  const name = String(req.body?.name || '').trim().toLowerCase();
  const realmSlug = String(req.body?.realmSlug || '').trim().toLowerCase();
  const region = ['us', 'eu', 'kr', 'tw'].includes(String(req.body?.region || '').toLowerCase())
    ? String(req.body.region).toLowerCase()
    : 'us';

  if (!name || !realmSlug) {
    res.status(400).json({ error: 'Missing character name or realmSlug' });
    return;
  }

  try {
    const token = await getBlizzardAccessToken(clientId, clientSecret);
    const ns = `profile-${region}`;
    const base = `https://${region}.api.blizzard.com/profile/wow/character/${encodeURIComponent(
      realmSlug
    )}/${encodeURIComponent(name)}`;
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };

    const [profRes, eqRes, appRes, mediaRes] = await Promise.all([
      fetch(`${base}?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }),
      fetch(`${base}/equipment?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }),
      fetch(`${base}/appearance?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }).catch(() => null),
      fetch(`${base}/character-media?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }).catch(() => null),
    ]);

    if (!profRes.ok) {
      res.status(profRes.status).json({ error: `Blizzard Armory returned HTTP ${profRes.status}` });
      return;
    }

    const prof = await profRes.json();
    const eq = eqRes.ok ? await eqRes.json() : { equipped_items: [] };
    const appearance = appRes && appRes.ok ? await appRes.json().catch(() => null) : null;
    const media = mediaRes && mediaRes.ok ? await mediaRes.json().catch(() => null) : null;

    // Official WoW Hidden-slot transmog item IDs
    const HIDDEN_TRANSMOG_IDS = new Set([
      134110, 134111, 134112, 143539, 158329, 168659, 168660, 168661, 168662, 168663, 168664, 168665, 142503, 142504,
    ]);

    // Index /equipment by slotKey for names, item levels, and transmog.item_modified_appearance_id
    const eqBySlot = {};
    for (const item of eq.equipped_items || []) {
      const slotKey = BNET_SLOT_MAP[item?.slot?.type];
      if (slotKey) eqBySlot[slotKey] = item;
    }

    const equippedItems = {};
    const hiddenArmorySlots = [];
    const appearanceItems = Array.isArray(appearance?.items) ? appearance.items : [];

    const appBySlot = {};
    for (const appItem of appearanceItems) {
      const slotKey = BNET_SLOT_MAP[appItem?.slot?.type];
      if (slotKey) appBySlot[slotKey] = appItem;
    }

    const HIDDEN_NAME_RX =
      /\bhidden\s+(helm|helmet|shoulder|shoulders|cloak|cape|chest|shirt|tabard|bracer|bracers|wrist|gloves|belt|waist|pants|legs|boots|feet)\b/i;

    const normalizeInvType = (slotKey, inv) =>
      slotKey === 'offHand' && (inv === 13 || inv === 21) ? 22 : inv;

    const { itemDisplayIndex, modifiedAppearanceIndex, itemModifierDisplayIndex } =
      getBlizzardDisplayIndexes();

    // Priority order per slot:
    // 1. /equipment's explicit `transmog` field (the purple corner / "Transmogrified to: ..." tooltip)
    //    is fresher and more reliable than Blizzard's /appearance graphical cache, which often lags.
    // 2. If /equipment has NO explicit `transmog`, smart-merge with /appearance (catches hidden slots
    //    omitted from /appearance, Midnight Outfit/Slot transmogs, and exact difficulty modifier tints).
    // 3. Fallback to /equipment's base item if /appearance is unavailable.
    for (const slotKey of Object.values(BNET_SLOT_MAP)) {
      const eqItem = eqBySlot[slotKey];
      const appItem = appBySlot[slotKey];

      const eqTransmogId = Number(eqItem?.transmog?.item?.id || 0);
      const eqTransmogModAppId = Number(eqItem?.transmog?.item_modified_appearance_id || 0);
      const eqTransmogRawName = String(
        eqItem?.transmog?.item?.name || eqItem?.transmog?.display_string || ''
      );
      const eqTransmogCleanName = eqTransmogRawName
        .replace(/^Transmogrified to:\s*/i, '')
        .trim();

      // 1. Explicit hidden transmog in /equipment
      if (
        (eqTransmogId > 0 && HIDDEN_TRANSMOG_IDS.has(eqTransmogId)) ||
        HIDDEN_NAME_RX.test(eqTransmogRawName)
      ) {
        hiddenArmorySlots.push(slotKey);
        continue;
      }

      // 2. Explicit transmog in /equipment (always overrides stale /appearance item!)
      if (eqTransmogId > 0 || eqTransmogModAppId > 0) {
        const effectiveId = eqTransmogId || Number(eqItem?.item?.id || 0);
        const appModId =
          appItem && Number(appItem?.id || 0) === effectiveId
            ? Number(appItem?.item_appearance_modifier_id || 0)
            : 0;

        const disp =
          (eqTransmogModAppId > 0 && modifiedAppearanceIndex[String(eqTransmogModAppId)]) ||
          (appModId > 0 && itemModifierDisplayIndex[`${effectiveId}:${appModId}`]) ||
          (effectiveId > 0 && itemDisplayIndex[String(effectiveId)]);

        equippedItems[slotKey] = {
          itemId: effectiveId,
          name: eqTransmogCleanName || eqItem?.name || `Item #${effectiveId}`,
          itemLevel: eqItem?.level?.value,
          displayId: disp ? disp[1] : undefined,
          inventoryType: disp ? normalizeInvType(slotKey, disp[0]) : undefined,
          isTransmog: true,
        };
        continue;
      }

      // 3. No explicit transmog in /equipment -> smart-merge with /appearance
      if (appearanceItems.length > 0) {
        if (!appItem) {
          // Equipped in /equipment but omitted from /appearance -> hidden in-game
          if (eqItem) hiddenArmorySlots.push(slotKey);
          continue;
        }

        const effectiveId = Number(appItem?.id || 0);
        if (!effectiveId || HIDDEN_TRANSMOG_IDS.has(effectiveId)) {
          hiddenArmorySlots.push(slotKey);
          continue;
        }

        const modifierId = Number(appItem?.item_appearance_modifier_id || 0);
        const eqBaseModAppId =
          Number(eqItem?.item?.id || 0) === effectiveId
            ? Number(eqItem?.modified_appearance_id || 0)
            : 0;

        const disp =
          (modifierId > 0 && itemModifierDisplayIndex[`${effectiveId}:${modifierId}`]) ||
          (eqBaseModAppId > 0 && modifiedAppearanceIndex[String(eqBaseModAppId)]) ||
          itemDisplayIndex[String(effectiveId)];

        equippedItems[slotKey] = {
          itemId: effectiveId,
          name:
            (Number(eqItem?.item?.id || 0) === effectiveId && eqItem?.name) ||
            `Item #${effectiveId}`,
          itemLevel: eqItem?.level?.value,
          displayId: disp ? disp[1] : undefined,
          inventoryType: disp ? normalizeInvType(slotKey, disp[0]) : undefined,
          isTransmog: Boolean(eqItem && Number(eqItem?.item?.id || 0) !== effectiveId),
        };
        continue;
      }

      // 4. Fallback if /appearance was unavailable: use /equipment base item
      if (eqItem) {
        const effectiveId = Number(eqItem?.item?.id || 0);
        if (!effectiveId) continue;
        const modAppId = Number(eqItem?.modified_appearance_id || 0);
        const disp =
          (modAppId > 0 && modifiedAppearanceIndex[String(modAppId)]) ||
          itemDisplayIndex[String(effectiveId)];

        equippedItems[slotKey] = {
          itemId: effectiveId,
          name: eqItem?.name || `Item #${effectiveId}`,
          itemLevel: eqItem?.level?.value,
          displayId: disp ? disp[1] : undefined,
          inventoryType: disp ? normalizeInvType(slotKey, disp[0]) : undefined,
          isTransmog: false,
        };
      }
    }

    // Extract real character facial/skin/hair/posture customizations from Blizzard /appearance!
    const appearanceCustomizations = Array.isArray(appearance?.customizations)
      ? appearance.customizations
          .map((c) => ({
            optionId: Number(c?.option?.id || 0),
            choiceId: Number(c?.choice?.id || 0),
          }))
          .filter((c) => c.optionId > 0 && c.choiceId > 0)
      : undefined;

    const mediaAssets = Array.isArray(media?.assets) ? media.assets : [];
    const avatarAsset = mediaAssets.find((a) => a.key === 'avatar')?.value;
    const renderAsset =
      mediaAssets.find((a) => a.key === 'main-raw')?.value ||
      mediaAssets.find((a) => a.key === 'main')?.value;

    // Detect when Blizzard's Armory omitted transmog data (caching delay or Legion Artifact weapons)
    const equippedList = Object.entries(equippedItems);
    const anyTransmogged = equippedList.some(([, it]) => it.isTransmog);
    const missingWeaponTransmog =
      (equippedItems.mainHand && !equippedItems.mainHand.isTransmog) ||
      (equippedItems.offHand && !equippedItems.offHand.isTransmog);
    let armoryTransmogWarning;
    if (equippedList.length > 0 && !anyTransmogged) {
      armoryTransmogWarning =
        "Blizzard's Armory didn't report any transmogs for this character — this is usually an Armory caching delay or Blizzard API omission.";
    } else if (missingWeaponTransmog) {
      armoryTransmogWarning =
        "Blizzard's Armory didn't report a weapon/off-hand transmog (Legion Artifact transmogs and recent weapon swaps are frequently omitted by Blizzard's API).";
    }

    res.json({
      ok: true,
      profile: {
        name: prof.name,
        realmName: prof.realm?.name || realmSlug,
        realmSlug: prof.realm?.slug || realmSlug,
        region,
        raceName: prof.race?.name || 'Human',
        raceId: Number(prof.race?.id || 1),
        gender: prof.gender?.type === 'FEMALE' ? 1 : 0,
        className: prof.character_class?.name || 'Shaman',
        classId: Number(prof.character_class?.id || 7),
        activeSpecName: prof.active_spec?.name || 'Elemental',
        faction: prof.faction?.type === 'HORDE' ? 'Horde' : 'Alliance',
        guildName: prof.guild?.name || undefined,
        itemLevel: prof.equipped_item_level || undefined,
        thumbnailUrl: avatarAsset || undefined,
        renderUrl: renderAsset || undefined,
        profileUrl: `https://worldofwarcraft.blizzard.com/en-us/character/${region}/${realmSlug}/${encodeURIComponent(name)}`,
        equippedItems,
        hiddenArmorySlots,
        appearanceCustomizations,
        armoryTransmogWarning,
        provider: 'blizzard-api',
      },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Blizzard API lookup failed',
    });
  }
});

// =========================================================================
// 2. Strict Allowlisted Asset Proxy for Real In-Game 3D ZamModelViewer
//    Sends an honest User-Agent with ZERO Origin/Referer spoofing.
// =========================================================================
function logProxyEvent(msg) {
  if (!process.env.FORGE_PROXY_LOG) return; // opt-in diagnostics: FORGE_PROXY_LOG=1
  try {
    fs.appendFileSync(path.join(os.tmpdir(), 'atf-proxy.log'), `${new Date().toISOString()} ${msg}\n`);
  } catch {
    // Ignore log errors
  }
}

app.use('/api/modelviewer', (req, res, next) => {
  res.on('finish', () => {
    logProxyEvent(`ACCESS ${res.statusCode} ${req.method} ${req.path} cache=${res.getHeader('X-Forge-Cache') || '-'} origin=${req.headers.origin || '-'} ref=${req.headers.referer || '-'}`);
  });
  next();
});

// Item types whose ZamModelViewer metadata lives under meta/armor/{inv}/{id}.json;
// everything else (weapons, shields, held items) uses meta/item/{id}.json.
const ARMOR_INVENTORY_TYPES = new Set([1, 3, 4, 5, 6, 7, 8, 9, 10, 16, 19, 20]);

// Pre-warm: fetch a forged build's item metadata one at a time (polite to the CDN) so the
// browser's parallel metadata burst is then answered entirely from the local cache.
app.post('/api/modelviewer-prewarm', async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 24) : [];
  const results = [];
  for (const pair of items) {
    const inv = Number(pair?.[0]);
    const displayId = Number(pair?.[1]);
    if (!Number.isInteger(inv) || !Number.isInteger(displayId) || displayId <= 0) continue;
    const rawPath = ARMOR_INVENTORY_TYPES.has(inv)
      ? `meta/armor/${inv}/${displayId}.json`
      : `meta/item/${displayId}.json`;
    if (modelAssetCache.get(rawPath) || readDiskCache(rawPath)) {
      results.push({ path: rawPath, status: 'cached' });
      continue;
    }
    let pending = inflightModelFetches.get(rawPath);
    if (!pending) {
      pending = fetchModelAssetWithRetry(rawPath).finally(() => inflightModelFetches.delete(rawPath));
      inflightModelFetches.set(rawPath, pending);
    }
    const result = await pending;
    if (result.ok) {
      modelAssetCache.set(rawPath, { status: 200, contentType: result.contentType, body: result.body }, result.body.length);
      writeDiskCache(rawPath, result.body);
    }
    results.push({ path: rawPath, status: result.ok ? 'warmed' : result.status });
  }
  res.json({ ok: true, results });
});

app.use('/api/modelviewer', async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawPath = req.path.replace(/^\/+/, '');
  if (!rawPath || rawPath.includes('..') || !ALLOWED_MODELVIEWER_PATH.test(rawPath)) {
    logProxyEvent(`400 INVALID ${rawPath}`);
    res.status(400).json({ error: 'Invalid model viewer asset path' });
    return;
  }

  const cached = modelAssetCache.get(rawPath);
  if (cached) {
    res.setHeader('Content-Type', cached.value.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Forge-Cache', 'RAM');
    res.status(cached.value.status).send(cached.value.body);
    return;
  }

  const diskHit = readDiskCache(rawPath);
  if (diskHit) {
    modelAssetCache.set(rawPath, diskHit, diskHit.body.length);
    res.setHeader('Content-Type', diskHit.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Forge-Cache', 'DISK');
    res.status(200).send(diskHit.body);
    return;
  }

  let pending = inflightModelFetches.get(rawPath);
  if (!pending) {
    pending = fetchModelAssetWithRetry(rawPath).finally(() => {
      inflightModelFetches.delete(rawPath);
    });
    inflightModelFetches.set(rawPath, pending);
  }

  const result = await pending;
  if (!result.ok) {
    // ZamModelViewer probes optional enchant visuals (e.g. meta/itemvisual/309.json) without a .catch();
    // returning a schema-valid empty visual on upstream 404 avoids both the 404 error and unhandled rejection.
    if (result.status === 404 && /^meta\/itemvisual\/\d+\.json$/.test(rawPath)) {
      const emptyVisual = Buffer.from(
        JSON.stringify({
          Model: 0,
          Textures: null,
          Textures2: null,
          TextureFiles: null,
          ModelFiles: null,
          Item: null,
          Creature: null,
          Character: null,
          ItemEffects: [],
          Equipment: {},
          ComponentTextures: null,
          ComponentModels: null,
          StateKits: null,
          Decor: null,
          Scale: 1,
        })
      );
      const fallbackRecord = {
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: emptyVisual,
      };
      modelAssetCache.set(rawPath, fallbackRecord, emptyVisual.length);
      logProxyEvent(`200 FALLBACK ${rawPath} (empty itemvisual)`);
      res.setHeader('Content-Type', fallbackRecord.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Forge-Cache', 'EMPTY-FALLBACK');
      res.status(200).send(emptyVisual);
      return;
    }

    logProxyEvent(`${result.status} FAIL ${rawPath} (${result.error})`);
    res.status(result.status).json({ error: result.error });
    return;
  }

  logProxyEvent(`200 OK ${rawPath} (${result.body.length}B)`);
  const cacheRecord = { status: 200, contentType: result.contentType, body: result.body };
  modelAssetCache.set(rawPath, cacheRecord, result.body.length);
  writeDiskCache(rawPath, result.body);

  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('X-Forge-Cache', 'MISS');
  res.status(200).send(result.body);
});

// =========================================================================
// 3. Cached Official Item Icon & Tooltip Metadata Proxy (nether.wowhead.com)
// =========================================================================
app.get('/api/wowhead/tooltip/:itemId', async (req, res) => {
  const itemId = String(req.params.itemId || '').trim();
  const bonus = typeof req.query.bonus === 'string' ? req.query.bonus.trim() : '';

  if (!/^\d{1,8}$/.test(itemId)) {
    res.status(400).json({ error: 'Invalid itemId' });
    return;
  }
  if (bonus && !/^\d+(?::\d+)*$/.test(bonus)) {
    res.status(400).json({ error: 'Invalid bonus parameter' });
    return;
  }

  const cacheKey = bonus ? `${itemId}:${bonus}` : itemId;
  const cached = tooltipCache.get(cacheKey);
  if (cached) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.json(cached.value);
    return;
  }

  const upstreamUrl = `${NETHER_TOOLTIP_UPSTREAM}/${itemId}?dataEnv=1&locale=0${
    bonus ? `&bonus=${encodeURIComponent(bonus)}` : ''
  }`;

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });

    if (!upstream.ok) {
      res.status(upstream.status).json({ error: `Tooltip lookup failed (${upstream.status})` });
      return;
    }

    const data = await upstream.json();
    const icon = typeof data.icon === 'string' && data.icon ? data.icon : null;
    const payload = {
      id: Number(itemId),
      name: data.name || null,
      quality: data.quality ?? null,
      icon,
      iconUrl: icon ? `https://wow.zamimg.com/images/wow/icons/large/${icon}.jpg` : null,
    };

    tooltipCache.set(cacheKey, payload, 512);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: `Tooltip proxy error: ${err instanceof Error ? err.message : 'network error'}`,
    });
  }
});

// =========================================================================
// 4. Two-Stage Grounded Gemini Transmog Director
//    Stage 1: Deep comprehension -> structured RichVisualSpec Art Direction Brief
//    Hybrid Shortlister: 256-dim semantic embeddings + exact RichVisualSpec scoring (top ~42/slot)
//    Stage 2: Anchor-first curation from focused shortlist (supports locked slots & refinement)
//    Post-Pass: Deterministic Coherence Auditor & Outlier Swapper
// =========================================================================
async function callGeminiJson(
  apiKey,
  systemInstruction,
  userPayload,
  temperature = 0.45,
  options = {}
) {
  const { modelTier = 'fast', inlineImages = [], userPartsOverride = null } = options || {};
  const envPrimary = (process.env.GEMINI_MODEL || '').trim();
  const baseChain =
    modelTier === 'curator'
      ? [
          'gemini-3-flash-preview',
          'gemini-3.1-flash-lite-preview',
        ]
      : modelTier === 'vision'
        ? [
            'gemini-3-flash-preview',
            'gemini-3.1-flash-lite-preview',
          ]
        : [
            envPrimary || 'gemini-3.1-flash-lite-preview',
            'gemini-3-flash-preview',
          ];
  const modelChain = Array.from(new Set(baseChain.filter(Boolean)));
  const payloadText = typeof userPayload === 'string' ? userPayload : JSON.stringify(userPayload);
  const userParts = Array.isArray(userPartsOverride) && userPartsOverride.length > 0
    ? userPartsOverride
    : [{ text: payloadText }];
  if (!userPartsOverride) {
    for (const img of Array.isArray(inlineImages) ? inlineImages : []) {
      if (img?.data && img?.mimeType) {
        userParts.push({
          inline_data: {
            mime_type: img.mimeType,
            data: img.data,
          },
        });
      }
    }
  }

  let lastMessage = 'Gemini temporarily unavailable';
  const perCallTimeoutMs = modelTier === 'fast' ? 20000 : 28000;

  for (const modelId of modelChain) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 1000));
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent`;

      const generationConfig = {
        responseMimeType: 'application/json',
        temperature,
      };
      // Keep Gemini 3 Flash thinking concise so curation stays fast and never hits request timeouts
      if (modelId === 'gemini-3-flash-preview') {
        generationConfig.thinkingConfig = { thinkingLevel: 'low' };
      }

      let resp;
      try {
        resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: userParts }],
            generationConfig,
          }),
          signal: AbortSignal.timeout(perCallTimeoutMs),
        });
      } catch (fetchErr) {
        const msg = fetchErr instanceof Error ? fetchErr.message : 'network timeout';
        lastMessage = `${modelId} (${msg})`;
        // On timeout, immediately fall back to the next faster model instead of waiting again
        break;
      }

      if (resp.ok) {
        try {
          const json = await resp.json();
          const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!rawText) {
            lastMessage = `${modelId} (empty response)`;
            continue;
          }
          return JSON.parse(rawText);
        } catch (parseErr) {
          lastMessage = `${modelId} (${parseErr instanceof Error ? parseErr.message : 'invalid JSON'})`;
          continue;
        }
      }

      const errText = await resp.text().catch(() => '');
      let cleanMsg = `HTTP ${resp.status}`;
      try {
        const parsedErr = JSON.parse(errText);
        if (parsedErr?.error?.message) {
          cleanMsg = `HTTP ${resp.status}: ${parsedErr.error.message}`;
        }
      } catch {
        if (errText) cleanMsg = `HTTP ${resp.status}: ${errText.slice(0, 140)}`;
      }
      lastMessage = `${modelId} (${cleanMsg})`;

      // Auth/key errors should fail immediately without retrying other models
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(cleanMsg);
      }
      if (resp.status === 400 || resp.status === 404 || resp.status === 429) {
        break;
      }
    }
  }

  throw new Error(`Gemini temporarily busy across Flash models (${lastMessage})`);
}

async function embedQueryText(apiKey, text) {
  if (embeddingById.size === 0 || !text) return null;
  try {
    const resp = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text }] },
          taskType: 'RETRIEVAL_QUERY',
          outputDimensionality: embeddingDim,
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== embeddingDim) return null;
    let norm = 0;
    for (let i = 0; i < values.length; i++) norm += values[i] * values[i];
    norm = Math.sqrt(norm) || 1;
    const unit = new Float32Array(embeddingDim);
    for (let i = 0; i < embeddingDim; i++) unit[i] = values[i] / norm;
    return unit;
  } catch {
    return null;
  }
}

function cosineSimQueryToInt8(qUnit, int8Vec) {
  if (!qUnit || !int8Vec || int8Vec.length !== qUnit.length) return 0;
  let dot = 0;
  for (let i = 0; i < qUnit.length; i++) {
    dot += qUnit[i] * int8Vec[i];
  }
  return dot / embeddingScale;
}

const METAL_WARMTH_MAP = {
  'bright-gold': 'warm',
  'dull-bronze': 'warm',
  copper: 'warm',
  'polished-chrome': 'cool',
  'weathered-steel': 'cool',
  'oxidized-teal-steel': 'cool',
  'matte-dark-iron': 'neutral',
  none: 'neutral',
};

function normalizeMetalFamily(metal) {
  const m = String(metal || '').toLowerCase();
  if (m.includes('gold')) return 'bright-gold';
  if (m.includes('bronze')) return 'dull-bronze';
  if (m.includes('copper')) return 'copper';
  if (m.includes('chrome') || m.includes('silver')) return 'polished-chrome';
  if (m.includes('oxidized') || m.includes('teal')) return 'oxidized-teal-steel';
  if (m.includes('steel')) return 'weathered-steel';
  if (m.includes('dark-iron') || m.includes('iron')) return 'matte-dark-iron';
  return 'none';
}

function isCompatibleForServerRag(item, ctx) {
  if (!item || /\b(raid\s+template|dungeon\s+template|template\s+-|deprecated|unused|test\s+item)\b/i.test(item.name || '')) {
    return false;
  }
  const isWeaponOrBack =
    item.slot === 'mainHand' || item.slot === 'offHand' || item.slot === 'back';
  if (!isWeaponOrBack && item.armorType !== 'Cosmetic' && item.armorType !== ctx.armorType) {
    return false;
  }
  if (item.classRestriction && !item.classRestriction.includes(ctx.classId)) {
    return false;
  }
  if (item.raceRestriction && !item.raceRestriction.includes(ctx.raceId)) {
    return false;
  }
  if (
    item.factionRestriction &&
    ctx.faction !== 'Neutral' &&
    item.factionRestriction !== ctx.faction
  ) {
    return false;
  }
  return true;
}

function labDeltaE(lab1, lab2) {
  if (!Array.isArray(lab1) || !Array.isArray(lab2) || lab1.length < 3 || lab2.length < 3) {
    return null;
  }
  return Math.hypot(lab1[0] - lab2[0], lab1[1] - lab2[1], lab1[2] - lab2[2]);
}

function getItemPalette(item) {
  const pal = item?.visual?.palette3d;
  if (Array.isArray(pal) && pal.length > 0) return pal;
  const lab = item?.visual?.lab3d;
  if (Array.isArray(lab) && lab.length >= 3) return [[lab[0], lab[1], lab[2], 1.0]];
  return null;
}

/**
 * Symmetric weighted minimum CIELAB distance between two 3-color palettes.
 * Compares primary-to-primary AND trim-to-trim without collapsing multi-color armor into one muddy average.
 */
function paletteDistance(palA, palB) {
  if (!Array.isArray(palA) || !Array.isArray(palB) || palA.length === 0 || palB.length === 0) {
    return null;
  }
  const oneWay = (src, dst) => {
    let total = 0;
    let wSum = 0;
    for (const cA of src) {
      const w = Number(cA[3] ?? 0.33);
      let best = Infinity;
      for (const cB of dst) {
        const d = Math.hypot(cA[0] - cB[0], cA[1] - cB[1], cA[2] - cB[2]);
        if (d < best) best = d;
      }
      if (Number.isFinite(best)) {
        total += best * w;
        wSum += w;
      }
    }
    return wSum > 0 ? total / wSum : null;
  };
  const d1 = oneWay(palA, palB);
  const d2 = oneWay(palB, palA);
  if (d1 === null || d2 === null) return null;
  return (d1 + d2) * 0.5;
}

function averageLabs(labs) {
  const valid = (labs || []).filter((l) => Array.isArray(l) && l.length >= 3);
  if (valid.length === 0) return null;
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  for (const [l, a, b] of valid) {
    sumL += l;
    sumA += a;
    sumB += b;
  }
  const n = valid.length;
  return [sumL / n, sumA / n, sumB / n];
}

// Lightweight feedback learning store: maps prompt token -> { itemId: cumulativeScore }
// Updated by implicit positive signals (copy /outfit, Wowhead 3D, pin item, thumbs up, manual DB swap)
const FEEDBACK_STORE_PATH = path.join(ROOT, 'server', 'data', 'feedbackWeights.json');
let feedbackByToken = {};
try {
  if (fs.existsSync(FEEDBACK_STORE_PATH)) {
    feedbackByToken = JSON.parse(fs.readFileSync(FEEDBACK_STORE_PATH, 'utf-8')) || {};
  }
} catch {
  feedbackByToken = {};
}

function recordFeedbackSignal(event, promptText, itemIds, replacedItemId) {
  const tokens = Array.from(new Set(tokenizeRichText(promptText))).slice(0, 12);
  if (tokens.length === 0) return;
  const weightByEvent = {
    'export-macro': 2.5,
    'wowhead-3d': 2.0,
    'pin-item': 2.5,
    'thumbs-up': 3.0,
    'manual-swap': 3.0,
    'thumbs-down': -2.0,
  };
  const delta = weightByEvent[event] ?? 0;
  if (!delta) return;

  for (const tok of tokens) {
    const bucket = feedbackByToken[tok] || (feedbackByToken[tok] = {});
    for (const rawId of itemIds || []) {
      const idStr = String(Number(rawId));
      if (!idStr || idStr === '0' || idStr === 'NaN') continue;
      bucket[idStr] = Math.max(-12, Math.min(20, (bucket[idStr] || 0) + delta));
    }
    if (event === 'manual-swap' && replacedItemId) {
      const repStr = String(Number(replacedItemId));
      if (repStr && repStr !== '0' && repStr !== 'NaN') {
        bucket[repStr] = Math.max(-12, Math.min(20, (bucket[repStr] || 0) - 1.5));
      }
    }
  }
  try {
    fs.writeFile(FEEDBACK_STORE_PATH, JSON.stringify(feedbackByToken), () => {});
  } catch {
    // Non-fatal on read-only fs
  }
}

function getFeedbackBoost(itemId, queryTokens) {
  if (!queryTokens || queryTokens.length === 0) return 0;
  const idStr = String(itemId);
  let sum = 0;
  for (const tok of queryTokens) {
    const val = feedbackByToken[tok]?.[idStr];
    if (typeof val === 'number') sum += val;
  }
  return Math.max(-8, Math.min(16, sum * 1.4));
}

function scoreItemForBrief(
  item,
  stage1,
  queryVec,
  queryTokens,
  anchorMetal,
  anchorTemp,
  anchorLab = null,
  anchorPalettes = null,
  visualReqs = null
) {
  const rv = item.richVisual || {};
  const v = item.visual || {};
  const brief = stage1.artDirectionBrief || {};
  const reqs = visualReqs || extractVisualConstraints('', '', stage1);
  let score = 0;

  // 1. Hybrid semantic retrieval: Gemini 256-dim embedding similarity + IDF-weighted RichVisualSpec match
  if (queryVec) {
    const emb = embeddingById.get(item.id);
    if (emb) {
      score += cosineSimQueryToInt8(queryVec, emb) * 65;
    }
  }
  if (queryTokens && queryTokens.length > 0) {
    score += Math.min(48, computeRichTfIdfScore(item.id, queryTokens) * 2.4);
    score += getFeedbackBoost(item.id, queryTokens);
  }

  // 1b. Exact 3-color CIELAB palette alignment with locked anchor items (fallback to single lab3d)
  const itemPal = getItemPalette(item);
  if (Array.isArray(anchorPalettes) && anchorPalettes.length > 0 && itemPal) {
    let bestD = Infinity;
    for (const aPal of anchorPalettes) {
      const d = paletteDistance(aPal, itemPal);
      if (d !== null && d < bestD) bestD = d;
    }
    if (Number.isFinite(bestD)) {
      if (bestD <= 18) score += 24;
      else if (bestD <= 30) score += 12;
      else if (bestD > 46) score -= 18;
    }
  } else if (anchorLab && Array.isArray(v.lab3d)) {
    const dE = labDeltaE(anchorLab, v.lab3d);
    if (dE !== null) {
      if (dE <= 20) score += 18;
      else if (dE <= 32) score += 9;
      else if (dE > 50) score -= 14;
    }
  }

  // 1c. Unified perceptual CIELAB color + material/bulk/glow/ornateness/robe/skull constraints
  const isWeaponSlot = item.slot === 'mainHand' || item.slot === 'offHand';
  score += scoreItemVisualConstraints(item, reqs);

  // 2. Tone & silly/novelty guard
  const targetTone = String(stage1.targetTone || '').toLowerCase();
  const itemTone = String(rv.tone || '').toLowerCase();
  if (itemTone) {
    if (targetTone && itemTone.includes(targetTone.split('/')[0].trim())) {
      score += 14;
    } else if (
      itemTone.includes('whimsical') &&
      !targetTone.includes('whimsical') &&
      !targetTone.includes('novelty') &&
      !targetTone.includes('silly')
    ) {
      score -= 35;
    }
  }

  // 3. Metal finish & warmth lock
  const desiredMetals = new Set(
    [
      ...(Array.isArray(stage1.targetMetalFinishes) ? stage1.targetMetalFinishes : []),
      brief.metalTrim,
      anchorMetal,
    ]
      .filter(Boolean)
      .map(normalizeMetalFamily)
      .filter((m) => m !== 'none')
  );
  const itemMetal = normalizeMetalFamily(rv.metalFinish || v.metalTrim);
  if (desiredMetals.size > 0 && itemMetal !== 'none') {
    if (desiredMetals.has(itemMetal)) {
      score += 22;
    } else {
      const itemW = METAL_WARMTH_MAP[itemMetal] || 'neutral';
      const anyWarm = Array.from(desiredMetals).some((m) => METAL_WARMTH_MAP[m] === 'warm');
      const anyCool = Array.from(desiredMetals).some((m) => METAL_WARMTH_MAP[m] === 'cool');
      if ((anyWarm && !anyCool && itemW === 'cool') || (anyCool && !anyWarm && itemW === 'warm')) {
        score -= 24;
      }
    }
  }

  // 4. Saturation, glow, temperature, wear & ornateness
  const targetSat = String(stage1.targetSaturation || '').toLowerCase();
  if (targetSat && rv.saturation && rv.saturation.toLowerCase() === targetSat) {
    score += 12;
  }
  const targetTemp = String(stage1.targetColorTemperature || anchorTemp || '').toLowerCase();
  if (targetTemp && rv.colorTemperature && rv.colorTemperature !== 'neutral' && targetTemp !== 'neutral') {
    if (rv.colorTemperature === targetTemp) score += 10;
    else if (
      (targetTemp === 'warm' && rv.colorTemperature === 'cool') ||
      (targetTemp === 'cool' && rv.colorTemperature === 'warm')
    ) {
      score -= 14;
    }
  }

  const itemGlow = rv.glow?.level || v.glowLevel || 'none';
  if (stage1.preferMinimalGlow || stage1.glowLevel === 'none' || targetSat === 'muted') {
    if (itemGlow === 'none') score += 12;
    else if (itemGlow === 'heavy') score -= 26;
  } else if (stage1.glowLevel && itemGlow === stage1.glowLevel) {
    score += 12;
  }

  const targetOrnate = String(stage1.targetOrnateness || '').toLowerCase();
  if (targetOrnate && rv.ornateness) {
    if (rv.ornateness.toLowerCase().includes(targetOrnate.split('/')[0].trim())) score += 10;
    else if (targetOrnate.includes('plain') && rv.ornateness.includes('extreme')) score -= 18;
  }

  const targetWear = String(stage1.targetWearAndTear || '').toLowerCase();
  if (targetWear && rv.wearAndTear) {
    if (rv.wearAndTear.toLowerCase().includes(targetWear.split('/')[0].trim())) score += 8;
  }

  // 5. Dominant colors, forbidden colors, archetype & cultural motif
  const haystack = [
    ...(Array.isArray(rv.dominantColors) ? rv.dominantColors : []),
    ...(Array.isArray(rv.trimAndAccents) ? rv.trimAndAccents : []),
    rv.visualSummary || '',
    rv.visualArchetype || '',
    rv.culturalMotif || '',
    rv.readsAsWeight || '',
    rv.readsAsForm || '',
    item.name || '',
  ]
    .join(' ')
    .toLowerCase();

  const colorTerms = [
    ...(Array.isArray(stage1.colorKeywords) ? stage1.colorKeywords : []),
    ...(brief.baseColor ? String(brief.baseColor).split(/[\s,/]+/) : []),
  ]
    .map((w) => String(w).toLowerCase().trim())
    .filter((w) => w.length >= 3);
  for (const cw of colorTerms.slice(0, 6)) {
    if (haystack.includes(cw)) score += 9;
  }

  const forbidden = Array.isArray(brief.forbiddenColors) ? brief.forbiddenColors : [];
  const domText = (Array.isArray(rv.dominantColors) ? rv.dominantColors.join(' ') : '').toLowerCase();
  for (const fc of forbidden) {
    const cleanFc = String(fc || '').toLowerCase().trim();
    if (cleanFc.length >= 3 && domText.includes(cleanFc)) {
      score -= 22;
    }
  }

  for (const arch of Array.isArray(stage1.targetArchetypes) ? stage1.targetArchetypes : []) {
    const token = String(arch || '').toLowerCase().split('/')[0].trim();
    if (token.length >= 3 && haystack.includes(token)) score += 10;
  }
  for (const motif of Array.isArray(stage1.targetCulturalMotifs) ? stage1.targetCulturalMotifs : []) {
    const token = String(motif || '').toLowerCase().split('/')[0].trim();
    if (token.length >= 3 && haystack.includes(token)) score += 10;
  }

  // 6. Hard constraints (obtainability, shoulder bulk, weapon subtypes)
  if (stage1.obtainableOnly && item.source?.category === 'legacy') {
    score -= 45;
  }
  if (item.slot === 'shoulder' && stage1.shoulderBulk) {
    const bulk = (rv.bulkiness || v.bulkiness || '').toLowerCase();
    if (stage1.shoulderBulk === 'minimal' && (bulk === 'minimal' || bulk === 'moderate')) score += 16;
    if (stage1.shoulderBulk === 'minimal' && (bulk === 'bulky' || bulk === 'oversized')) score -= 24;
    if (stage1.shoulderBulk === 'bulky' && (bulk === 'bulky' || bulk === 'oversized')) score += 14;
  }
  if (isWeaponSlot) {
    const sub = String(item.weaponSubtype || '').toLowerCase();
    const prefWpn = Array.from(
      new Set([
        ...(Array.isArray(stage1.preferredWeaponSubtypes) ? stage1.preferredWeaponSubtypes : []),
        ...(Array.isArray(reqs.preferredWeaponSubtypes) ? reqs.preferredWeaponSubtypes : []),
      ])
    );
    const avoidWpn = Array.isArray(stage1.avoidWeaponSubtypes) ? stage1.avoidWeaponSubtypes : [];
    if (prefWpn.length > 0) {
      const matched = prefWpn.some((w) => {
        const cleanW = String(w).toLowerCase();
        if (cleanW === '2h-weapon') {
          return ['2h-axe', '2h-mace', '2h-sword', 'polearm', 'staff', 'bow', 'gun', 'crossbow'].includes(sub) || item.inventoryType === 17;
        }
        return sub === cleanW || sub.includes(cleanW) || haystack.includes(cleanW.replace('1h-', '').replace('2h-', ''));
      });
      score += matched ? 48 : -36;
    }
    if (avoidWpn.some((w) => sub.includes(String(w).toLowerCase()))) {
      score -= 50;
    }
    if (stage1.weaponRole && rv.weaponRole && rv.weaponRole.toLowerCase().includes(String(stage1.weaponRole).toLowerCase().split('/')[0].trim())) {
      score += 12;
    }
  }

  // Slight fidelity tie-breaker
  score += ((item.fidelityScore || 90) - 85) * 0.15;
  return score;
}

function shortlistCatalogForBrief(
  eligibleItems,
  stage1,
  context,
  queryVec,
  semanticQueryText,
  lockedItems,
  extraCuratedById,
  visualReqs = null,
  siglipQueryVec = null
) {
  const queryTokens = Array.from(new Set(tokenizeRichText(semanticQueryText)));
  const lockedBySlot = lockedItems && typeof lockedItems === 'object' ? lockedItems : {};
  let anchorMetal = null;
  let anchorTemp = null;
  const lockedLabs = [];
  const lockedPalettes = [];
  for (const id of Object.values(lockedBySlot)) {
    const it = catalogItemById.get(Number(id)) || extraCuratedById.get(Number(id));
    if (it?.richVisual) {
      if (!anchorMetal && it.richVisual.metalFinish && it.richVisual.metalFinish !== 'none') {
        anchorMetal = it.richVisual.metalFinish;
      }
      if (!anchorTemp && it.richVisual.colorTemperature && it.richVisual.colorTemperature !== 'neutral') {
        anchorTemp = it.richVisual.colorTemperature;
      }
    }
    if (Array.isArray(it?.visual?.lab3d)) {
      lockedLabs.push(it.visual.lab3d);
    }
    const pal = getItemPalette(it);
    if (pal) lockedPalettes.push(pal);
  }
  const anchorLab = averageLabs(lockedLabs);

  const bySlot = new Map();
  const seenIds = new Set();
  const pushCandidate = (item) => {
    if (!item || seenIds.has(item.id)) return;
    if (!isCompatibleForServerRag(item, context)) return;
    seenIds.add(item.id);
    const list = bySlot.get(item.slot) || [];
    list.push({
      item,
      score: scoreItemForBrief(
        item,
        stage1,
        queryVec,
        queryTokens,
        anchorMetal,
        anchorTemp,
        anchorLab,
        lockedPalettes,
        visualReqs
      ),
    });
    bySlot.set(item.slot, list);
  };

  for (const item of eligibleItems) pushCandidate(item);
  for (const item of extraCuratedById.values()) pushCandidate(item);

  const shortlistBySlot = {};
  const rows = [COMPACT_HEADER];
  const PER_SLOT_LIMIT = 22;
  const siglipRrfSlots = [];

  for (const [slot, entries] of bySlot.entries()) {
    entries.sort((a, b) => b.score - a.score);
    // Pre-shortlist Hard Constraint Filter: if >= 4 candidates strictly satisfy all hard constraints
    // (exact weapon subtype, zero plate, no robes, no forbidden colors, no novelty wings/sandals, true color),
    // restrict the shortlist to compliant items so Gemini Stage 2 can focus purely on aesthetic harmony!
    const compliant = visualReqs
      ? entries.filter((e) => !checkHardConstraintViolation(e.item, slot, visualReqs))
      : entries;
    let activePool = compliant.length >= 2 ? compliant : entries;
    if (siglipQueryVec) {
      const rrfRes = rerankSlotWithSiglipRrf(activePool, siglipQueryVec);
      if (rrfRes.used) {
        activePool = rrfRes.entries;
        siglipRrfSlots.push(slot);
      }
    }
    const picked = activePool.slice(0, PER_SLOT_LIMIT);
    const lockedId = Number(lockedBySlot[slot] || 0);
    if (lockedId && !picked.some((e) => e.item.id === lockedId)) {
      const found = entries.find((e) => e.item.id === lockedId);
      if (found) picked.unshift(found);
    }
    shortlistBySlot[slot] = picked.map((e) => e.item);
    for (const e of picked) {
      rows.push(formatCompactCatalogRow(e.item));
    }
  }

  // Dual-wielding and non-shield/non-frill classes (Rogue, Demon Hunter, Death Knight, Hunter)
  // must NEVER receive shields or caster off-hand frills in offHand; mirror eligible 1H weapons instead.
  const clsLower = String(context?.wowClass || '').toLowerCase();
  const wantsDualWeapons =
    context?.weaponMode === 'dual' ||
    ['rogue', 'demon hunter', 'death knight', 'hunter'].includes(clsLower);
  if (wantsDualWeapons && !lockedBySlot.offHand) {
    const oneHanders = (shortlistBySlot.mainHand || []).filter((it) => !isTwoHandedServerItem(it));
    shortlistBySlot.offHand = oneHanders.slice(0, PER_SLOT_LIMIT);
  }

  return {
    shortlistBySlot,
    compactText: rows.join('\n'),
    totalShortlisted: rows.length - 1,
    siglipRrfSlots,
  };
}

const NEUTRAL_FAMILIES = new Set(['obsidian', 'steel', 'silver', 'bronze', 'charcoal', 'black', 'white', 'grey', 'gray']);

function isTwoHandedServerItem(item) {
  if (!item) return false;
  if (item.inventoryType === 17 || item.inventoryType === 15 || item.inventoryType === 26) return true;
  const sub = String(item.weaponSubtype || '').toLowerCase();
  return ['2h-axe', '2h-mace', '2h-sword', 'polearm', 'staff', 'bow', 'gun', 'crossbow'].includes(sub);
}

function classifyVisualWeightTier(readsAsWeight) {
  const w = String(readsAsWeight || '').toLowerCase();
  if (!w || w.includes('accessory') || w.includes('eyewear')) return 'neutral';
  if (w.includes('heavy plate') || w.includes('plate')) return 'heavy';
  if (w.includes('cloth') || w.includes('fabric')) return 'soft';
  if (w.includes('leather') || w.includes('hide') || w.includes('chainmail') || w.includes('scale') || w.includes('fur') || w.includes('bone')) {
    return 'medium';
  }
  return 'neutral';
}

const ARMOR_WEIGHT_CHECK_SLOTS = new Set(['chest', 'legs', 'feet', 'hands', 'waist', 'shoulder', 'wrist']);

function auditAndRepairCoherence(
  cleanPicks,
  shortlistBySlot,
  stage1,
  lockedItems,
  hiddenSet,
  context,
  visualReqs = null
) {
  const lockedBySlot = lockedItems && typeof lockedItems === 'object' ? lockedItems : {};
  const brief = stage1.artDirectionBrief || {};
  const repairs = [];

  // 1. Determine the outfit's Anchor Visual Fingerprint from locked items first, else chest/shoulder/head/legs
  const anchorOrder = [...Object.keys(lockedBySlot), 'chest', 'legs', 'shoulder', 'head', 'mainHand'];
  let anchorMetalWarmth = METAL_WARMTH_MAP[normalizeMetalFamily(brief.metalTrim)] || 'neutral';
  if (visualReqs?.forbiddenColors?.has('gold')) {
    anchorMetalWarmth = 'cool';
  }
  let anchorColorTemp = String(stage1.targetColorTemperature || '').toLowerCase();
  let anchorSat = String(stage1.targetSaturation || '').toLowerCase();
  let anchorVisualWeight = 'neutral';
  const allowedChromaticFamilies = new Set();

  // Seed allowed chromatic families from explicit user color keywords + brief baseColor/accentGlow
  const colorHints = [
    ...(Array.isArray(stage1.colorKeywords) ? stage1.colorKeywords : []),
    brief.baseColor || '',
    brief.accentGlow && brief.accentGlow !== 'none' ? brief.accentGlow : '',
  ]
    .join(' ')
    .toLowerCase();
  const COLOR_MAP_LIST = [
    ['crimson', /\b(crimson|red|scarlet|maroon|burgundy|ruby|blood)\b/],
    ['flame', /\b(orange|ember|flame|amber|fiery)\b/],
    ['gold', /\b(gold|golden|yellow|gilded)\b/],
    ['emerald', /\b(green|emerald|fel|jade|olive|moss|forest)\b/],
    ['teal', /\b(teal|cyan|turquoise|aqua)\b/],
    ['cobalt', /\b(blue|cobalt|navy|sapphire|azure|frost|ice)\b/],
    ['violet', /\b(purple|violet|magenta|amethyst|void|pink)\b/],
  ];
  for (const [fam, rx] of COLOR_MAP_LIST) {
    if (rx.test(colorHints)) allowedChromaticFamilies.add(fam);
  }

  const anchorLabs = [];
  const anchorPalettes = [];
  for (const slot of anchorOrder) {
    const id = Number(lockedBySlot[slot] || cleanPicks[slot]?.id || 0);
    if (!id) continue;
    const it = catalogItemById.get(id);
    if (!it) continue;
    const rv = it.richVisual || {};
    const v = it.visual || {};
    if (lockedBySlot[slot] || (anchorLabs.length < 3 && ['chest', 'legs', 'shoulder'].includes(slot))) {
      if (Array.isArray(v.lab3d)) anchorLabs.push(v.lab3d);
      const pal = getItemPalette(it);
      if (pal) anchorPalettes.push(pal);
    }
    const fam = String(v.colorFamily || '').toLowerCase();
    if (fam && !NEUTRAL_FAMILIES.has(fam) && allowedChromaticFamilies.size < 2) {
      allowedChromaticFamilies.add(fam);
    }
    if (anchorMetalWarmth === 'neutral') {
      const mf = normalizeMetalFamily(rv.metalFinish || v.metalTrim);
      const w = METAL_WARMTH_MAP[mf];
      if (w && w !== 'neutral') anchorMetalWarmth = w;
    }
    if (!anchorColorTemp || anchorColorTemp === 'neutral' || anchorColorTemp === 'mixed') {
      if (rv.colorTemperature && rv.colorTemperature !== 'neutral' && rv.colorTemperature !== 'mixed') {
        anchorColorTemp = rv.colorTemperature;
      }
    }
    if (!anchorSat && rv.saturation) {
      anchorSat = rv.saturation;
    }
    if (anchorVisualWeight === 'neutral' && ARMOR_WEIGHT_CHECK_SLOTS.has(slot)) {
      const wt = classifyVisualWeightTier(rv.readsAsWeight);
      if (wt !== 'neutral') anchorVisualWeight = wt;
    }
  }
  const anchorLab = averageLabs(anchorLabs);

  const bestAnchorPaletteDist = (item) => {
    const pal = getItemPalette(item);
    if (!pal || anchorPalettes.length === 0) return null;
    let best = Infinity;
    for (const aPal of anchorPalettes) {
      const d = paletteDistance(aPal, pal);
      if (d !== null && d < best) best = d;
    }
    return Number.isFinite(best) ? best : null;
  };

  const wantsSubdued =
    Boolean(stage1.preferMinimalGlow) ||
    stage1.glowLevel === 'none' ||
    anchorSat === 'muted';
  const targetTone = String(stage1.targetTone || '').toLowerCase();
  const forbidWhimsical =
    !targetTone.includes('whimsical') && !targetTone.includes('novelty') && !targetTone.includes('silly');

  const checkClashReason = (item, slot) => {
    const rv = item?.richVisual;
    const v = item?.visual || {};
    if (!rv) return null;

    if (forbidWhimsical && String(rv.tone || '').toLowerCase().includes('whimsical')) {
      return 'whimsical tone clash';
    }
    if (visualReqs) {
      const hardViolation = checkHardConstraintViolation(item, slot, visualReqs);
      if (hardViolation) return hardViolation;
      if (visualReqs.slotColorOverrides?.[slot]?.size > 0) return null;
    }
    if (wantsSubdued && rv.glow?.level === 'heavy') {
      return 'heavy glow on subdued outfit';
    }
    if (anchorSat === 'muted' && rv.saturation === 'vivid') {
      return 'vivid saturation on muted outfit';
    }
    const mf = normalizeMetalFamily(rv.metalFinish || v.metalTrim);
    const w = METAL_WARMTH_MAP[mf] || 'neutral';
    if (anchorMetalWarmth !== 'neutral' && w !== 'neutral' && w !== anchorMetalWarmth) {
      return `${mf} (${w}) clashes with ${anchorMetalWarmth} metal`;
    }
    const isAchromaticPrompt =
      visualReqs?.requestedColors?.has('silver') || visualReqs?.requestedColors?.has('obsidian');
    if (
      !isAchromaticPrompt &&
      ((anchorColorTemp === 'warm' && rv.colorTemperature === 'cool') ||
        (anchorColorTemp === 'cool' && rv.colorTemperature === 'warm'))
    ) {
      return `${rv.colorTemperature} tone clashes with ${anchorColorTemp} palette`;
    }
    const fam = String(v.colorFamily || '').toLowerCase();
    if (
      fam &&
      !NEUTRAL_FAMILIES.has(fam) &&
      allowedChromaticFamilies.size > 0 &&
      !allowedChromaticFamilies.has(fam)
    ) {
      return `${fam} color clashes with ${Array.from(allowedChromaticFamilies).join('/')} palette`;
    }
    // Exact 3-color CIELAB palette outlier guard on chromatic non-neutral armor pieces
    if (ARMOR_WEIGHT_CHECK_SLOTS.has(slot) && fam && !NEUTRAL_FAMILIES.has(fam)) {
      const pDist = bestAnchorPaletteDist(item);
      if (pDist !== null && pDist > 48) {
        return `3D palette mismatch (ΔE=${Math.round(pDist)}) vs anchor palette`;
      } else if (pDist === null && anchorLab && Array.isArray(v.lab3d)) {
        const dE = labDeltaE(anchorLab, v.lab3d);
        if (dE !== null && dE > 52) {
          return `3D shade mismatch (ΔE=${Math.round(dE)}) vs anchor palette`;
        }
      }
    }
    // Visual material weight lock: only flag heavy-vs-soft clash on Cloth/Leather classes (or when forbidPlate is set),
    // so a Plate class chest with cloth trim (e.g. Arathi Crusader's Breastplate) never wipes out plate shoulders/waists!
    if (
      ARMOR_WEIGHT_CHECK_SLOTS.has(slot) &&
      anchorVisualWeight !== 'neutral' &&
      (context?.armorType === 'Cloth' || context?.armorType === 'Leather' || visualReqs?.forbidPlate)
    ) {
      const itemWeight = classifyVisualWeightTier(rv.readsAsWeight);
      if (
        (anchorVisualWeight === 'heavy' && itemWeight === 'soft') ||
        (anchorVisualWeight === 'soft' && itemWeight === 'heavy')
      ) {
        return `${rv.readsAsWeight} visually clashes with ${anchorVisualWeight} armor anchor`;
      }
    }
    return null;
  };

  // Score how cohesively a candidate fits BOTH the player's visual constraints AND the Anchor Fingerprint
  const cohesionFitScore = (item, slot) => {
    const rv = item?.richVisual || {};
    const v = item?.visual || {};
    let s = visualReqs ? scoreItemVisualConstraints(item, visualReqs) : 0;
    const fam = String(v.colorFamily || '').toLowerCase();
    if (fam && allowedChromaticFamilies.has(fam)) s += 26;
    else if (fam && NEUTRAL_FAMILIES.has(fam)) s += 14;
    const pDist = bestAnchorPaletteDist(item);
    if (pDist !== null) {
      if (pDist <= 16) s += 30;
      else if (pDist <= 28) s += 16;
      else if (pDist > 44) s -= 20;
    } else if (anchorLab && Array.isArray(v.lab3d)) {
      const dE = labDeltaE(anchorLab, v.lab3d);
      if (dE !== null) {
        if (dE <= 18) s += 24;
        else if (dE <= 30) s += 12;
        else if (dE > 48) s -= 18;
      }
    }
    const mf = normalizeMetalFamily(rv.metalFinish || v.metalTrim);
    const w = METAL_WARMTH_MAP[mf] || 'neutral';
    if (anchorMetalWarmth !== 'neutral' && w === anchorMetalWarmth) s += 16;
    if (anchorColorTemp && rv.colorTemperature === anchorColorTemp) s += 12;
    if (anchorSat && rv.saturation === anchorSat) s += 10;
    if (wantsSubdued && (rv.glow?.level || 'none') === 'none') s += 10;
    if (ARMOR_WEIGHT_CHECK_SLOTS.has(slot) && anchorVisualWeight !== 'neutral') {
      if (classifyVisualWeightTier(rv.readsAsWeight) === anchorVisualWeight) s += 10;
    }
    // Era/HD polygon coherence: prefer modern HD geometry when not explicitly requesting classic/retro
    if (!visualReqs?.preferClassic) {
      const cid = Number(item.id || 0);
      if (cid >= 180000) s += 10;
      else if (cid < 90000) s -= 12;
    }
    return s;
  };

  const pickBestCoherent = (slot, excludeId = 0, allowFallbackPool = false) => {
    const candidates = (shortlistBySlot[slot] || []).filter((c) => c.id !== excludeId);
    const clean = candidates.filter((c) => !checkClashReason(c, slot));
    const pool = clean.length > 0 ? clean : allowFallbackPool ? candidates : [];
    if (pool.length === 0) return null;
    return [...pool].sort((a, b) => cohesionFitScore(b, slot) - cohesionFitScore(a, slot))[0];
  };

  // 2. Fill any required visible slots that Stage 2 omitted so the frontend NEVER falls back to stale pre-AI picks!
  const REQUIRED_VISIBLE_SLOTS = ['head', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet', 'mainHand'];
  const mainHandItem = cleanPicks.mainHand ? catalogItemById.get(cleanPicks.mainHand.id) : null;
  const needsOffHand =
    context?.weaponMode !== '2h' &&
    context?.weaponMode !== 'ranged' &&
    (!mainHandItem || !isTwoHandedServerItem(mainHandItem));
  const slotsToEnsure = needsOffHand ? [...REQUIRED_VISIBLE_SLOTS, 'offHand'] : REQUIRED_VISIBLE_SLOTS;

  for (const slot of slotsToEnsure) {
    if (hiddenSet.has(slot) || cleanPicks[slot]) continue;
    const filled = pickBestCoherent(slot, 0, true);
    if (filled) {
      cleanPicks[slot] = {
        id: filled.id,
        rationale: `Anchor-matched ${slot}: ${filled.richVisual?.visualSummary || filled.name}`.slice(0, 240),
      };
    }
  }

  // 3. Audit every unlocked slot against the Anchor Visual Fingerprint and auto-swap any clashing outlier!
  for (const [slot, pick] of Object.entries(cleanPicks)) {
    if (lockedBySlot[slot]) continue;
    const current = catalogItemById.get(pick.id);
    const reason = checkClashReason(current, slot);
    if (!reason) continue;

    const replacement = pickBestCoherent(slot, pick.id);
    if (replacement) {
      cleanPicks[slot] = {
        id: replacement.id,
        rationale: `Auto-harmonized (${reason}): ${replacement.richVisual?.visualSummary || replacement.name}`.slice(0, 240),
      };
      repairs.push(`${slot} -> ${replacement.name} (${reason})`);
    }
  }

  return repairs;
}

app.post('/api/ai/forge', async (req, res) => {
  const headerKey = typeof req.headers['x-gemini-api-key'] === 'string'
    ? req.headers['x-gemini-api-key'].trim()
    : '';
  const apiKey = headerKey || (process.env.GEMINI_API_KEY || '').trim();

  if (!apiKey) {
    res.status(400).json({
      error: 'No Gemini API key provided. Configure GEMINI_API_KEY on the server or add your key in AI Settings.',
    });
    return;
  }

  const {
    prompt,
    context,
    clientCandidatesBySlot,
    approachesSummary,
    lockedItems,
    refinementInstruction,
  } = req.body || {};
  if (!prompt || !context) {
    res.status(400).json({ error: 'Missing prompt or character context' });
    return;
  }

  try {
    // Describe any user-locked items with their verified 3D RichVisualSpec so Stage 1 & 2 build around them
    const lockedSummary = {};
    if (lockedItems && typeof lockedItems === 'object') {
      for (const [slot, rawId] of Object.entries(lockedItems)) {
        const it = catalogItemById.get(Number(rawId));
        if (it) {
          lockedSummary[slot] = {
            id: it.id,
            name: it.name,
            dominantColors: it.richVisual?.dominantColors,
            metalFinish: it.richVisual?.metalFinish,
            colorTemperature: it.richVisual?.colorTemperature,
            saturation: it.richVisual?.saturation,
            tone: it.richVisual?.tone,
            visualSummary: it.richVisual?.visualSummary,
          };
        }
      }
    }

    // STAGE 1: Concept Expansion -> Structured RichVisualSpec Art Direction Brief
    const stage1System = `You are the Master Transmog Art Director for World of Warcraft.
Treat explicit requests and exclusions as authoritative. Invent details only for unspecified attributes. Never turn an excluded word into a positive theme.
Even if the player only wrote 4–10 words, invent a complete, opinionated, cohesive Art Direction Brief for ALL unspecified slots so the final outfit looks intentionally designed from head to toe.
If lockedItems or a refinementInstruction are provided, treat the locked items' verified 3D colors/metalFinish as the immutable visual anchor and apply the refinementInstruction to all unlocked slots.
Honor all explicit negations strictly (e.g. "do not show his shoulders" -> hiddenSlots: ["shoulder"]).

Return JSON ONLY with this exact schema:
{
  "creativeBrief": "2 crisp sentences describing the cohesive character fantasy, silhouette, material finish, and color story.",
  "artDirectionBrief": {
    "fantasy": "1 crisp sentence describing the character archetype/theme",
    "silhouette": "1 sentence describing overall proportions",
    "baseColor": "1 primary armor color (e.g. charcoal, obsidian, crimson, cobalt, emerald, bone, white)",
    "metalTrim": "EXACTLY ONE metal finish locked across armor & weapons: matte-dark-iron, weathered-steel, polished-chrome, oxidized-teal-steel, dull-bronze, bright-gold, copper, or none",
    "accentGlow": "1 accent/glow color (or 'none' for low-fantasy grounded looks)",
    "forbiddenColors": ["2-4 colors that would clash with this concept"],
    "materialFamily": "e.g. forged dark iron & weathered leather, gilded plate, tattered cloth & bone"
  },
  "targetMetalFinishes": ["1-2 allowed metalFinish values from: none, matte-dark-iron, weathered-steel, polished-chrome, oxidized-teal-steel, dull-bronze, bright-gold, copper"],
  "targetColorTemperature": "one of: warm, cool, neutral, mixed",
  "targetSaturation": "one of: muted, rich, vivid",
  "targetOrnateness": "one of: plain / utilitarian, moderately detailed, ornate / ceremonial, extreme / monstrous",
  "targetWearAndTear": "one of: pristine / ceremonial, clean / standard, weathered / battle-worn, tattered / ragged",
  "targetTone": "one of: serious / grounded, high-fantasy / heroic, dark / menacing, whimsical / novelty / silly",
  "targetArchetypes": ["1-2 e.g. frontline soldier, wilderness scout, tribal hunter / shaman, dark assassin / rogue, regal noble, battle-mage / caster, monstrous / corrupted, civilian / worker"],
  "targetCulturalMotifs": ["1-2 e.g. universal / generic, orcish / horde, dwarven / dark-iron, elven / thalassian, human / alliance, troll / zandalari, tribal / primal, vrykul / nordic, undead / necrotic, demonic / fel, draconic, goblin / steampunk, pirate / nautical, cosmic / void"],
  "weaponRole": "one of: martial weapon, caster staff / focus, tool / improvised, ceremonial / ornate, trophy / monster-part, novelty / joke, or null",
  "primaryTheme": "ONLY if explicitly elemental (lightning, fire, void, frost, light, fel, nature, arcane, iron), otherwise null",
  "secondaryTheme": "one of those 9 themes or null",
  "headSilhouette": "desired headpiece shape or null",
  "shoulderBulk": "one of: minimal, medium, bulky, or null",
  "material": "desired material or null",
  "glowLevel": "one of: none, subtle, heavy, or null",
  "vibeTags": ["subset of: pirate, royal, tribal, knight, necrotic, gothic, angelic, viking, ranger, demonic, draconic, cosmic, weathered, steampunk"],
  "avoidRobeOrKilt": boolean,
  "preferRobeOrKilt": boolean,
  "preferredWeaponSubtypes": ["subset of: 1h-axe, 2h-axe, 1h-mace, 2h-mace, 1h-sword, 2h-sword, 2h-weapon, staff, polearm, dagger, fist, warglaive, bow, gun, crossbow, shield, offhand-frill"],
  "avoidWeaponSubtypes": ["same vocabulary if player explicitly rejected a weapon type"],
  "hideHeadRequested": boolean,
  "hideBackRequested": boolean,
  "hiddenSlots": ["subset of: head, shoulder, back, chest, shirt, tabard, wrist, hands, waist, feet"],
  "obtainableOnly": boolean,
  "preferMinimalGlow": boolean,
  "colorKeywords": ["up to 5 lowercase single words"],
  "loreKeywords": ["up to 5 lowercase lore/aesthetic terms"]
}`;

    // Parallelize Stage 1 + initial semantic query embedding to cut /api/ai/forge latency by ~30-40%
    const initialEmbedText = [
      prompt,
      refinementInstruction ? `${refinementInstruction}. ${refinementInstruction}. ${refinementInstruction}` : '',
      `${context?.armorType || ''} ${context?.wowClass || ''} transmog`,
    ]
      .filter(Boolean)
      .join('. ');

    const useSiglipRrf =
      req.body?.retrievalMode === 'siglip-rrf' ||
      (req.body?.retrievalMode !== 'legacy' && process.env.USE_SIGLIP_RRF !== '0');

    const [stage1, queryVec, siglipQueryVec] = await Promise.all([
      callGeminiJson(
        apiKey,
        stage1System,
        {
          prompt,
          refinementInstruction: refinementInstruction || null,
          lockedItems: Object.keys(lockedSummary).length > 0 ? lockedSummary : null,
          character: context,
        },
        0.35
      ),
      embedQueryText(apiKey, initialEmbedText).catch(() => null),
      useSiglipRrf
        ? encodeSiglipQuery(
            `${prompt}${refinementInstruction ? '. ' + refinementInstruction : ''}`
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    // Build semantic query text from prompt + 3x-weighted refinement + Stage 1 brief for BM25/keyword ranking
    const semanticQueryText = [
      prompt,
      refinementInstruction ? `${refinementInstruction}. ${refinementInstruction}. ${refinementInstruction}` : '',
      stage1.creativeBrief || '',
      stage1.artDirectionBrief?.fantasy || '',
      stage1.artDirectionBrief?.materialFamily || '',
      `Colors: ${stage1.artDirectionBrief?.baseColor || ''} ${(stage1.colorKeywords || []).join(' ')}`,
      `Metal: ${stage1.artDirectionBrief?.metalTrim || ''} Tone: ${stage1.targetTone || ''} Wear: ${stage1.targetWearAndTear || ''}`,
    ]
      .filter(Boolean)
      .join('. ');

    // Include any curated client items not already in expandedCatalog
    const extraCuratedById = new Map();
    if (clientCandidatesBySlot && typeof clientCandidatesBySlot === 'object') {
      for (const items of Object.values(clientCandidatesBySlot)) {
        for (const item of items || []) {
          if (!item?.id || catalogItemById.has(item.id) || extraCuratedById.has(item.id)) continue;
          extraCuratedById.set(item.id, item);
        }
      }
    }

    // HYBRID SHORTLISTER: Top ~22 verified 3D items per slot (+ optional SigLIP RRF)
    const armorKey = ['Cloth', 'Leather', 'Mail', 'Plate'].includes(context.armorType)
      ? context.armorType
      : 'Mail';
    const eligibleItems = eligibleItemsByArmorType[armorKey] || [];
    const visualReqs = extractVisualConstraints(prompt, refinementInstruction, stage1);
    const { shortlistBySlot, compactText, totalShortlisted, siglipRrfSlots } = shortlistCatalogForBrief(
      eligibleItems,
      stage1,
      context,
      queryVec,
      semanticQueryText,
      lockedItems,
      extraCuratedById,
      visualReqs,
      siglipQueryVec
    );

    const hiddenPreviewSet = new Set([
      ...(Array.isArray(stage1.hiddenSlots) ? stage1.hiddenSlots : []),
      ...visualReqs.hiddenSlots,
    ]);

    // VISUAL-FIRST STAGE 2: Stitch top 8 3D thumbnails per visible slot into 1 labeled contact sheet
    const contactSheet = await buildStage2ContactSheet(shortlistBySlot, hiddenPreviewSet, context).catch(() => null);

    const stage2System = `You are the Master Transmog Art Director for Azeroth Lost & Found (World of Warcraft).
${
  contactSheet
    ? `ATTACHED IMAGE: You are looking at an ACTUAL 3D VISUAL CONTACT SHEET of the top shortlisted items per slot (${contactSheet.tileCount} rendered 3D thumbnails, each labeled with a code like H1, S1, C1, L1, F1, M1). TRUST YOUR EYES OVER TEXT METADATA: inspect the real rendered colors, true darkness/whiteness, bulkiness, polygon sharpness, and silhouette of each thumbnail so the pieces you pick ACTUALLY match each other visually in 3D!`
    : `You have been given a focused, high-relevance shortlist of ${totalShortlisted} verified Blizzard items eligible for this character (${armorKey} + Cosmetic + Weapons), where EVERY item has been visually inspected in 3D.`
}

CRITICAL RULES:
1. NEVER invent or modify an Item ID. Every ID you output MUST appear verbatim in the attached shortlist for that exact slot.
2. LOCKED SLOTS: If lockedItems are provided, you MUST keep those exact slot->id picks unchanged in ALL THREE paths, and match all unlocked slots to their verified colors, metalFinish, and tone.
3. REFINEMENT TWEAK: If REFINEMENT TWEAK is provided, prioritize it decisively across unlocked slots — visibly change the slots the player asked to tweak!
4. ANCHOR-FIRST VISUAL DESIGN:
   - For each of the 3 paths, pick a DIFFERENT 1-2 Hero Anchor Pieces (unless lockedItems are provided) and match EVERY remaining visible slot to their ACTUAL visual color, shade, bulk, and silhouette.
   - Reject any thumbnail that visually looks brown/blue/purple when black was requested, or olive/muddy when white was requested, or oversized/jagged when sleek/minimal was requested!
5. STRICT METAL-FINISH, TONE & WEAPON COORDINATION:
   - NEVER mix warm metal finishes (bright-gold / dull-bronze / copper) with cool metal finishes (polished-chrome / weathered-steel / oxidized-teal-steel) unless explicitly requested.
   - NEVER include whimsical/novelty pieces on a serious/grounded concept.
   - Your mainHand (and offHand/shield if not 2H) MUST echo the armor's metalFinish or dominant colors.
6. HONOR ALL CONSTRAINTS:
   - Omit (do not pick) any slot listed in stage1.hiddenSlots.
   - If avoidRobeOrKilt is true, NEVER pick robes or kilts.
   - If obtainableOnly is true, avoid avail="legacy".
   - Leave "shirt" and "tabard" omitted unless the concept genuinely benefits from an undershirt or tabard.
7. THREE DISTINCT CREATIVE PATHS (make each one visibly different in silhouette, ornateness, or colorway while honoring the player's prompt!):
   - "mixed-custom" (Path 1 · Grounded & Practical): Low-fantasy, battle-worn or utilitarian silhouette. Prefer glow="none", plain/moderately detailed pieces, realistic materials, and understated shoulders/boots.
   - "curated-hybrid" (Path 2 · Heroic & Iconic): Classic Warcraft champion silhouette. Richer detailing, ornate/heroic proportions, optional subtle glow matching the theme, and a commanding focal anchor (may anchor 2-3 pieces from one strong set).
   - "iconic-tier" (Path 3 · Bold Twist / Set): A striking alternate interpretation — either a cohesive full-set-anchored ensemble from the shortlist that fits the prompt, OR a bolder/darker/wilder alternate colorway & silhouette (different anchor and different accent color than Paths 1 & 2!).

Return JSON ONLY matching:
{
  "approaches": [
    {
      "id": "mixed-custom",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences explaining this Grounded & Practical take, silhouette proportions for this race, and how armor + weapons coordinate.",
      "anchorSlots": ["chest", "mainHand"],
      "colorAudit": "1 crisp sentence confirming dominant colors, metalFinish lock, and weapon-to-armor harmony.",
      "picks": {
        "head": { "id": 12345, "rationale": "1 short visual reason" },
        "chest": { "id": 12346, "rationale": "1 short visual reason" }
      }
    },
    {
      "id": "curated-hybrid",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences explaining this Heroic & Iconic take...",
      "anchorSlots": ["shoulder", "chest"],
      "colorAudit": "1 crisp sentence...",
      "picks": { ... }
    },
    {
      "id": "iconic-tier",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences explaining this Bold Twist / Set take...",
      "anchorSlots": ["head", "chest"],
      "colorAudit": "1 crisp sentence...",
      "picks": { ... }
    }
  ]
}`;

    const hardDirectiveLines = [];
    if (visualReqs.requestedColors.size > 0) {
      const colorList = Array.from(visualReqs.requestedColors).join(', ');
      hardDirectiveLines.push(
        `HARD COLOR DIRECTIVE: The player explicitly requested [${colorList}] gear. Pick items whose actual 3D colors match [${colorList}] — do NOT substitute unrelated colors.`
      );
    }
    if (visualReqs.accentColors && visualReqs.accentColors.size > 0) {
      hardDirectiveLines.push(
        `ACCENT COLOR ROLE: Use [${Array.from(visualReqs.accentColors).join(', ')}] as secondary trim/accent detail, NOT as the dominant body color.`
      );
    }
    if (visualReqs.forbiddenColors.size > 0) {
      hardDirectiveLines.push(
        `HARD FORBIDDEN COLORS: NEVER pick items containing [${Array.from(visualReqs.forbiddenColors).join(', ')}].`
      );
    }
    if (visualReqs.forbidPlate) {
      hardDirectiveLines.push(
        'HARD MATERIAL DIRECTIVE: ZERO heavy plate armor. Only pick items that visually read as cloth, leather, or sleek non-plate fabric.'
      );
    }
    if (visualReqs.forbidBulky) {
      hardDirectiveLines.push(
        'HARD SILHOUETTE DIRECTIVE: NO bulky or oversized pieces — prefer minimal, plain, sleek silhouettes.'
      );
    }
    if (visualReqs.forbidGlow) {
      hardDirectiveLines.push(
        'HARD GLOW DIRECTIVE: NO heavy/bright glowing effects — prefer glow="none".'
      );
    }
    if (visualReqs.forbidSkulls) {
      hardDirectiveLines.push(
        'HARD MOTIF DIRECTIVE: NO skulls, bones, or horned/spiked motifs.'
      );
    }
    if (visualReqs.hiddenSlots.size > 0) {
      hardDirectiveLines.push(
        `HARD HIDDEN SLOTS: Omit [${Array.from(visualReqs.hiddenSlots).join(', ')}] completely.`
      );
    }

    const stage2UserPrompt = [
      `PLAYER PROMPT: ${prompt}`,
      refinementInstruction ? `REFINEMENT TWEAK: ${refinementInstruction}` : '',
      ...hardDirectiveLines,
      Object.keys(lockedSummary).length > 0
        ? `LOCKED SLOTS (MUST KEEP EXACT IDs): ${JSON.stringify(lockedSummary)}`
        : '',
      `CHARACTER: ${JSON.stringify(context)}`,
      `STAGE 1 ART DIRECTION BRIEF & CONSTRAINTS: ${JSON.stringify(stage1)}`,
      `CURRENT APPROACHES SUMMARY: ${JSON.stringify(approachesSummary || [])}`,
      '',
      contactSheet
        ? `CONTACT SHEET LEGEND (code -> item ID | name | family | metal | bulk — visually inspect the attached grid!):\n${contactSheet.legendText}`
        : `VERIFIED 3D SHORTLIST (${totalShortlisted} top-ranked ${armorKey.toUpperCase()} + COSMETIC + WEAPONS items${queryVec ? ', semantic + RichVisualSpec ranked' : ', RichVisualSpec ranked'}):\n${compactText}`,
    ]
      .filter(Boolean)
      .join('\n');

    let visualStage2Used = false;
    let stage2 = null;
    if (contactSheet) {
      try {
        stage2 = await callGeminiJson(apiKey, stage2System, stage2UserPrompt, 0.4, {
          modelTier: 'vision',
          inlineImages: [{ mimeType: 'image/jpeg', data: contactSheet.base64 }],
        });
        if (Array.isArray(stage2?.approaches) && stage2.approaches.length > 0) {
          visualStage2Used = true;
        }
      } catch (err) {
        console.warn(
          '[Forge Server] Visual Stage 2 contact-sheet call failed, falling back to text Stage 2:',
          err instanceof Error ? err.message : 'unknown error'
        );
      }
    }
    if (!Array.isArray(stage2?.approaches) || stage2.approaches.length === 0) {
      const textFallbackPrompt = contactSheet
        ? stage2UserPrompt.replace(
            /CONTACT SHEET LEGEND[\s\S]*$/,
            `VERIFIED 3D SHORTLIST (${totalShortlisted} top-ranked ${armorKey.toUpperCase()} + COSMETIC + WEAPONS items):\n${compactText}`
          )
        : stage2UserPrompt;
      try {
        stage2 = await callGeminiJson(apiKey, stage2System, textFallbackPrompt, 0.35, {
          modelTier: 'fast',
        });
      } catch {
        // Fall through to deterministic shortlist synthesis below
      }
    }

    const hiddenSet = new Set([
      ...(Array.isArray(stage1.hiddenSlots) ? stage1.hiddenSlots : []),
      ...visualReqs.hiddenSlots,
    ]);
    stage1.hiddenSlots = Array.from(hiddenSet);

    const extractApproaches = (obj) => {
      if (Array.isArray(obj)) return obj;
      if (Array.isArray(obj?.approaches)) return obj.approaches;
      if (Array.isArray(obj?.paths)) return obj.paths;
      if (Array.isArray(obj?.outfits)) return obj.outfits;
      return [];
    };

    let rawApproaches = extractApproaches(stage2);
    if (rawApproaches.length === 0) {
      // Deterministic safety net: build Path 1 from top-ranked shortlist items so /api/ai/forge never returns empty
      const fallbackPicks = {};
      const mhCandidate = shortlistBySlot.mainHand?.[0];
      const omitOh =
        context?.weaponMode === '2h' ||
        context?.weaponMode === 'ranged' ||
        (mhCandidate && isTwoHandedServerItem(mhCandidate));
      for (const [slot, items] of Object.entries(shortlistBySlot)) {
        if (hiddenSet.has(slot) || slot === 'shirt' || slot === 'tabard') continue;
        if (slot === 'offHand' && omitOh) continue;
        if (items && items[0]) {
          fallbackPicks[slot] = { id: items[0].id, rationale: 'Top CIELAB & RichVisual match.' };
        }
      }
      rawApproaches = [
        {
          id: 'mixed-custom',
          conceptName: stage1.artDirectionBrief?.fantasy?.slice(0, 48) || 'Grounded Ensemble',
          aiCommentary: stage1.creativeBrief || 'Curated from top-ranked 3D visual matches.',
          picks: fallbackPicks,
        },
      ];
    }

    // Strictly validate every single ID, enforce lockedItems, and run the deterministic Coherence Auditor on ALL 3 directions!
    const sanitizedApproaches = rawApproaches.map((app) => {
      const cleanPicks = {};
      const rawPicksObj =
        (app.picks && typeof app.picks === 'object' && app.picks) ||
        (app.slots && typeof app.slots === 'object' && app.slots) ||
        (app.items && typeof app.items === 'object' && app.items) ||
        null;
      if (rawPicksObj) {
        for (const [slot, pick] of Object.entries(rawPicksObj)) {
          if (hiddenSet.has(slot)) continue;
          const id = Number(typeof pick === 'object' && pick !== null ? pick.id : pick);
          if (!id) continue;
          const item = catalogItemById.get(id) || extraCuratedById.get(id);
          if (!item || item.slot !== slot) continue;
          if (!isCompatibleForServerRag(item, context)) continue;
          cleanPicks[slot] = {
            id,
            rationale:
              typeof pick === 'object' && pick !== null && typeof pick.rationale === 'string'
                ? pick.rationale.slice(0, 240)
                : '',
          };
        }
      }
      // Guarantee non-empty outfit if Gemini returned empty/unrecognized pick keys
      if (Object.keys(cleanPicks).length === 0) {
        const mhCandidate = shortlistBySlot.mainHand?.[0];
        const omitOh =
          context?.weaponMode === '2h' ||
          context?.weaponMode === 'ranged' ||
          (mhCandidate && isTwoHandedServerItem(mhCandidate));
        for (const [slot, items] of Object.entries(shortlistBySlot)) {
          if (hiddenSet.has(slot) || slot === 'shirt' || slot === 'tabard') continue;
          if (slot === 'offHand' && omitOh) continue;
          if (items && items[0]) {
            cleanPicks[slot] = { id: items[0].id, rationale: 'Top CIELAB & RichVisual match.' };
          }
        }
      }
      // Never leave an off-hand shield/tome equipped alongside a 2H or ranged mainHand!
      const pickedMh = cleanPicks.mainHand ? catalogItemById.get(cleanPicks.mainHand.id) : null;
      const pickedOh = cleanPicks.offHand ? catalogItemById.get(cleanPicks.offHand.id) : null;
      if (
        cleanPicks.offHand &&
        !lockedItems?.offHand &&
        (context?.weaponMode === '2h' ||
          context?.weaponMode === 'ranged' ||
          (pickedMh && isTwoHandedServerItem(pickedMh)))
      ) {
        delete cleanPicks.offHand;
      } else if (
        !lockedItems?.offHand &&
        (context?.weaponMode === 'dual' ||
          ['rogue', 'demon hunter', 'death knight', 'hunter'].includes(String(context?.wowClass || '').toLowerCase())) &&
        pickedOh &&
        ['shield', 'offhand-frill'].includes(String(pickedOh.weaponSubtype || '').toLowerCase())
      ) {
        if (pickedMh && !isTwoHandedServerItem(pickedMh)) {
          cleanPicks.offHand = { id: pickedMh.id, rationale: 'Matched dual-wield off-hand weapon.' };
        } else {
          delete cleanPicks.offHand;
        }
      }
      // Enforce any user-locked slots verbatim across all 3 directions
      if (lockedItems && typeof lockedItems === 'object') {
        for (const [slot, rawId] of Object.entries(lockedItems)) {
          if (hiddenSet.has(slot)) continue;
          const lid = Number(rawId);
          const item = catalogItemById.get(lid) || extraCuratedById.get(lid);
          if (item && item.slot === slot) {
            cleanPicks[slot] = {
              id: lid,
              rationale: 'Pinned by user as visual anchor.',
            };
          }
        }
      }

      // Deterministic Full-Spectrum Coherence Auditor, Anchor-Filler & Outlier Swapper
      let colorAudit = typeof app.colorAudit === 'string' ? app.colorAudit.slice(0, 260) : undefined;
      if (Object.keys(cleanPicks).length > 0) {
        const repairs = auditAndRepairCoherence(
          cleanPicks,
          shortlistBySlot,
          stage1,
          lockedItems,
          hiddenSet,
          context,
          visualReqs
        );
        if (repairs.length > 0) {
          const note = `Auto-repaired ${repairs.length} outlier(s): ${repairs.slice(0, 2).join('; ')}.`;
          colorAudit = colorAudit ? `${colorAudit} ${note}`.slice(0, 340) : note;
        }
      }

      return {
        id: app.id,
        conceptName: typeof app.conceptName === 'string' ? app.conceptName.slice(0, 90) : '',
        aiCommentary: typeof app.aiCommentary === 'string' ? app.aiCommentary.slice(0, 500) : '',
        anchorSlots: Array.isArray(app.anchorSlots) ? app.anchorSlots.slice(0, 3) : undefined,
        colorAudit,
        picks: cleanPicks,
      };
    });

    res.json({
      stage1,
      approaches: sanitizedApproaches,
      meta: {
        shortlistedCount: totalShortlisted,
        semanticRetrievalUsed: Boolean(queryVec),
        visualStage2Used,
        siglipRrfSlots,
      },
    });
  } catch (err) {
    console.error('[Forge Server] /api/ai/forge error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gemini orchestration failed',
    });
  }
});

// =========================================================================
// 4b. Method C: Live 3D Assembled-Outfit Visual Self-Check ("Visual Polish")
//     Inspects the actual rendered 3D WebGL screenshot of the full character,
//     flags 1-3 visually clashing unlocked slots, and replaces only those
//     slots using exact 3D CIELAB ΔE + RichVisualSpec coherence.
// =========================================================================
const THUMBS_BIN_PATH = path.join(ROOT, 'server', 'data', 'thumbs.bin');
const THUMBS_INDEX_PATH = path.join(ROOT, 'server', 'data', 'thumbsIndex.json');
let thumbsIndex = {};
let thumbsFd = null;
try {
  if (fs.existsSync(THUMBS_INDEX_PATH) && fs.existsSync(THUMBS_BIN_PATH)) {
    thumbsIndex = JSON.parse(fs.readFileSync(THUMBS_INDEX_PATH, 'utf-8'));
    thumbsFd = fs.openSync(THUMBS_BIN_PATH, 'r');
  }
} catch {
  thumbsIndex = {};
  thumbsFd = null;
}

function loadItemThumbBuffer(itemId) {
  if (thumbsFd === null) return null;
  const entry = thumbsIndex[String(Number(itemId))];
  if (!entry) return null;
  try {
    const [offset, length] = entry;
    const buf = Buffer.allocUnsafe(length);
    fs.readSync(thumbsFd, buf, 0, length, offset);
    return buf;
  } catch {
    return null;
  }
}

function loadItemThumbBase64(itemId) {
  const buf = loadItemThumbBuffer(itemId);
  return buf ? buf.toString('base64') : null;
}

const CONTACT_SHEET_SLOTS = [
  ['head', 'H'],
  ['shoulder', 'S'],
  ['back', 'B'],
  ['chest', 'C'],
  ['wrist', 'R'],
  ['hands', 'G'],
  ['waist', 'W'],
  ['legs', 'L'],
  ['feet', 'F'],
  ['mainHand', 'M'],
  ['offHand', 'O'],
];

async function buildStage2ContactSheet(shortlistBySlot, hiddenSet, context) {
  if (thumbsFd === null) return null;
  const omitOh = context?.weaponMode === '2h' || context?.weaponMode === 'ranged';
  const MAX_COLS = 6;
  const THUMB = 192;
  const LABEL_H = 24;
  const PAD = 5;
  const CELL_W = THUMB + PAD * 2;
  const CELL_H = THUMB + LABEL_H + PAD * 2;

  const rowsData = [];
  const legendLines = [];

  for (const [slot, prefix] of CONTACT_SHEET_SLOTS) {
    if (hiddenSet.has(slot)) continue;
    if (slot === 'offHand' && omitOh) continue;
    const pool = shortlistBySlot[slot] || [];
    const tiles = [];
    for (const item of pool) {
      if (tiles.length >= MAX_COLS) break;
      const buf = loadItemThumbBuffer(item.id);
      if (!buf) continue;
      const code = `${prefix}${tiles.length + 1}`;
      tiles.push({ code, item, buf });
      const rv = item.richVisual || {};
      const fam = item.visual?.colorFamily || '?';
      const metal = rv.metalFinish || item.visual?.metalTrim || 'none';
      const bulk = rv.bulkiness || item.visual?.bulkiness || 'moderate';
      legendLines.push(`${code}=${item.id}|${slot}|${item.name}|${fam}|${metal}|${bulk}`);
    }
    if (tiles.length > 0) rowsData.push({ slot, tiles });
  }

  if (rowsData.length === 0) return null;
  const totalTiles = rowsData.reduce((acc, r) => acc + r.tiles.length, 0);
  const width = MAX_COLS * CELL_W;
  const height = rowsData.length * CELL_H;

  const composites = [];
  const svgRects = [];
  for (let r = 0; r < rowsData.length; r++) {
    const { tiles } = rowsData[r];
    for (let c = 0; c < tiles.length; c++) {
      const { code, buf } = tiles[c];
      const left = c * CELL_W + PAD;
      const top = r * CELL_H + PAD;
      svgRects.push(
        `<rect x="${left}" y="${top}" width="${THUMB}" height="${LABEL_H}" fill="#181c24"/>` +
          `<text x="${left + 6}" y="${top + 17}" font-family="DejaVu Sans,Arial,sans-serif" font-size="15" font-weight="bold" fill="#f8fafc">${code}</text>`
      );
      composites.push({ input: buf, left, top: top + LABEL_H });
    }
  }

  const labelOverlaySvg = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${svgRects.join('')}</svg>`
  );

  const jpegBuf = await sharp({
    create: { width, height, channels: 3, background: { r: 12, g: 14, b: 20 } },
  })
    .composite([{ input: labelOverlaySvg, left: 0, top: 0 }, ...composites])
    .jpeg({ quality: 84 })
    .toBuffer();

  return {
    base64: jpegBuf.toString('base64'),
    legendText: legendLines.join('\n'),
    tileCount: totalTiles,
  };
}

app.post('/api/ai/visual-critique', async (req, res) => {
  const headerKey = typeof req.headers['x-gemini-api-key'] === 'string'
    ? req.headers['x-gemini-api-key'].trim()
    : '';
  const apiKey = headerKey || (process.env.GEMINI_API_KEY || '').trim();

  if (!apiKey) {
    res.status(400).json({
      error: 'No Gemini API key provided. Configure GEMINI_API_KEY on the server or add your key in AI Settings.',
    });
    return;
  }

  const {
    imageBase64,
    currentSlots,
    lockedItems,
    prompt,
    refinementText,
    excludeIdsBySlot,
    context,
  } = req.body || {};
  if (!imageBase64 || typeof imageBase64 !== 'string' || !currentSlots || !context) {
    res.status(400).json({ error: 'Missing imageBase64, currentSlots, or character context' });
    return;
  }

  const match = imageBase64.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  const mimeType = match ? match[1] : 'image/jpeg';
  const rawBase64 = match ? match[2] : imageBase64;
  if (!rawBase64 || rawBase64.length < 100) {
    res.status(400).json({ error: 'Invalid or empty 3D canvas snapshot' });
    return;
  }

  const lockedBySlot = lockedItems && typeof lockedItems === 'object' ? lockedItems : {};
  const excludedMap = excludeIdsBySlot && typeof excludeIdsBySlot === 'object' ? excludeIdsBySlot : {};
  const equippedSummary = {};
  for (const [slot, itemId] of Object.entries(currentSlots)) {
    const id = Number(itemId || 0);
    if (!id) continue;
    const it = catalogItemById.get(id);
    equippedSummary[slot] = {
      id,
      name: it?.name || `Item #${id}`,
      locked: Boolean(lockedBySlot[slot]),
      colors: it?.richVisual?.dominantColors || [],
      metalFinish: it?.richVisual?.metalFinish || it?.visual?.metalTrim || 'none',
      readsAsWeight: it?.richVisual?.readsAsWeight || it?.armorType || '',
      hex3d: it?.visual?.hex3d || it?.visual?.primaryHex || '',
    };
  }

  const critiqueSystem = `You are a Master World of Warcraft Transmog Art Director inspecting a LIVE 3D RENDERED SCREENSHOT of an assembled outfit on the player's actual character.
Look closely at the FULL ASSEMBLED OUTFIT in the image:
- If the player supplied a "refinementRequest", prioritize flagging the 1 to 3 unlocked slots that must change to fulfill that request!
- Check for color/shade mismatches between adjacent armor pieces (e.g., helmet or boots noticeably warmer/cooler/brighter/darker than chest & legs).
- Check for metal finish clashes (gold trim vs steel/iron trim), glow outliers (one glowing piece on a grounded set), or silhouette/proportion clashes (oversized boots or shoulders when the prompt asked for simple/grounded).
- NEVER flag any slot where "locked": true.
- If there is no refinementRequest AND the outfit already looks cohesive, return flaggedSlots: [] and explain why it works in "critique".
- Otherwise, flag ONLY the 1 to 3 worst offending UNLOCKED slots so we can replace them with fresh pieces from the full database.

Return JSON ONLY:
{
  "critique": "2 concise sentences describing what you visually see on the 3D character and what stands out (or why it already looks cohesive).",
  "flaggedSlots": [
    {
      "slot": "one of: head, shoulder, back, chest, wrist, hands, waist, legs, feet, mainHand, offHand",
      "issue": "short concrete visual flaw seen in the 3D screenshot",
      "targetStyleOrShade": "concise description of the exact color, shade, metal finish, and weight/bulk the replacement should have to match the rest of the outfit"
    }
  ]
}`;

  try {
    const visionResult = await callGeminiJson(
      apiKey,
      critiqueSystem,
      {
        playerPrompt: prompt || '',
        refinementRequest: refinementText || null,
        character: {
          raceName: context.raceName,
          className: context.className,
          armorType: context.armorType,
          weaponMode: context.weaponMode,
        },
        equippedSlots: equippedSummary,
      },
      0.3,
      {
        modelTier: 'vision',
        inlineImages: [{ mimeType, data: rawBase64 }],
      }
    );

    const critique = typeof visionResult?.critique === 'string'
      ? visionResult.critique.slice(0, 420)
      : 'Visual inspection complete.';

    const rawFlagged = Array.isArray(visionResult?.flaggedSlots)
      ? visionResult.flaggedSlots.slice(0, 3)
      : [];

    const flaggedSlots = rawFlagged.filter(
      (f) => f && typeof f.slot === 'string' && equippedSummary[f.slot] && !lockedBySlot[f.slot]
    );

    const flaggedSet = new Set(flaggedSlots.map((f) => f.slot));

    // Build Anchor Visual Fingerprint + exact 3-color CIELAB palettes from all NON-FLAGGED equipped slots
    const anchorLabs = [];
    const anchorPalettes = [];
    let anchorMetalWarmth = 'neutral';
    let anchorColorTemp = '';
    let anchorSat = '';
    let anchorVisualWeight = 'neutral';
    const anchorFamilies = new Set();

    const anchorPriority = [
      ...Object.keys(lockedBySlot),
      'chest',
      'legs',
      'shoulder',
      'head',
      'hands',
      'feet',
      'waist',
      'mainHand',
    ];
    for (const slot of anchorPriority) {
      if (flaggedSet.has(slot)) continue;
      const id = Number(currentSlots[slot] || 0);
      if (!id) continue;
      const it = catalogItemById.get(id);
      if (!it) continue;
      const rv = it.richVisual || {};
      const v = it.visual || {};
      if (Array.isArray(v.lab3d)) anchorLabs.push(v.lab3d);
      const pal = getItemPalette(it);
      if (pal && anchorPalettes.length < 4) anchorPalettes.push(pal);
      const fam = String(v.colorFamily || '').toLowerCase();
      if (fam && !NEUTRAL_FAMILIES.has(fam) && anchorFamilies.size < 2) anchorFamilies.add(fam);
      if (anchorMetalWarmth === 'neutral') {
        const w = METAL_WARMTH_MAP[normalizeMetalFamily(rv.metalFinish || v.metalTrim)];
        if (w && w !== 'neutral') anchorMetalWarmth = w;
      }
      if (!anchorColorTemp && rv.colorTemperature && rv.colorTemperature !== 'neutral' && rv.colorTemperature !== 'mixed') {
        anchorColorTemp = rv.colorTemperature;
      }
      if (!anchorSat && rv.saturation) anchorSat = rv.saturation;
      if (anchorVisualWeight === 'neutral' && ARMOR_WEIGHT_CHECK_SLOTS.has(slot)) {
        const wt = classifyVisualWeightTier(rv.readsAsWeight);
        if (wt !== 'neutral') anchorVisualWeight = wt;
      }
    }
    const anchorLab = averageLabs(anchorLabs);

    const armorKey = ['Cloth', 'Leather', 'Mail', 'Plate'].includes(context.armorType)
      ? context.armorType
      : 'Mail';
    const eligibleItems = (eligibleItemsByArmorType[armorKey] || []).filter((it) =>
      isCompatibleForServerRag(it, context)
    );

    // Search the ENTIRE eligible catalog for fresh candidates per flagged slot (excluding previously tried IDs)
    const topCandidatesBySlot = {};
    for (const flag of flaggedSlots) {
      const slot = flag.slot;
      const currentId = Number(currentSlots[slot] || 0);
      const currentItem = catalogItemById.get(currentId);
      const prevExcluded = new Set(
        (Array.isArray(excludedMap[slot]) ? excludedMap[slot] : []).map(Number)
      );
      prevExcluded.add(currentId);

      const targetText = `${flag.targetStyleOrShade || ''} ${refinementText || ''}`.trim();
      const slotReqs = extractVisualConstraints(
        targetText || prompt || '',
        refinementText || '',
        {}
      );
      const wantsNewColor = slotReqs.requestedColors.size > 0;
      const targetTokens = Array.from(
        new Set(
          tokenizeRichText(
            `${flag.targetStyleOrShade || ''} ${flag.targetStyleOrShade || ''} ${refinementText || ''} ${refinementText || ''} ${prompt || ''}`
          )
        )
      );

      const currentIs2H = slot === 'mainHand' && isTwoHandedServerItem(currentItem);
      const allSlotCandidates = eligibleItems.filter((it) => {
        if (it.slot !== slot || prevExcluded.has(it.id)) return false;
        if (slot === 'mainHand') {
          if (currentIs2H && !isTwoHandedServerItem(it)) return false;
          if (!currentIs2H && currentSlots.offHand && isTwoHandedServerItem(it)) return false;
        }
        return true;
      });
      const compliantCandidates = allSlotCandidates.filter(
        (it) => !checkHardConstraintViolation(it, slot, slotReqs)
      );
      const candidates = compliantCandidates.length >= 4 ? compliantCandidates : allSlotCandidates;

      const scored = [];
      for (const cand of candidates) {
        const rv = cand.richVisual || {};
        const v = cand.visual || {};
        let s = scoreItemVisualConstraints(cand, slotReqs) * 1.15;

        if (targetTokens.length > 0) {
          s += Math.min(55, computeRichTfIdfScore(cand.id, targetTokens) * 2.8);
          s += getFeedbackBoost(cand.id, targetTokens);
        }
        // Only pull toward the old outfit's anchor palette when the slot is NOT explicitly asking for a new color/finish
        const anchorScale = wantsNewColor ? 0.25 : 1.0;
        const candPal = getItemPalette(cand);
        if (anchorPalettes.length > 0 && candPal) {
          let bestD = Infinity;
          for (const aPal of anchorPalettes) {
            const d = paletteDistance(aPal, candPal);
            if (d !== null && d < bestD) bestD = d;
          }
          if (Number.isFinite(bestD)) {
            if (bestD <= 16) s += 38 * anchorScale;
            else if (bestD <= 26) s += 22 * anchorScale;
            else if (bestD <= 38) s += 8 * anchorScale;
            else if (bestD > 46) s -= 26 * anchorScale;
          }
        } else if (anchorLab && Array.isArray(v.lab3d)) {
          const dE = labDeltaE(anchorLab, v.lab3d);
          if (dE !== null) {
            if (dE <= 16) s += 34 * anchorScale;
            else if (dE <= 26) s += 20 * anchorScale;
            else if (dE <= 38) s += 6 * anchorScale;
            else if (dE > 48) s -= 24 * anchorScale;
          }
        }
        const fam = String(v.colorFamily || '').toLowerCase();
        if (!wantsNewColor) {
          if (fam && anchorFamilies.has(fam)) s += 20;
          else if (fam && NEUTRAL_FAMILIES.has(fam)) s += 10;
          else if (fam && anchorFamilies.size > 0) s -= 22;
        }

        const w = METAL_WARMTH_MAP[normalizeMetalFamily(rv.metalFinish || v.metalTrim)] || 'neutral';
        if (!wantsNewColor && anchorMetalWarmth !== 'neutral' && w !== 'neutral') {
          s += w === anchorMetalWarmth ? 16 : -24;
        }
        if (!wantsNewColor && anchorColorTemp && rv.colorTemperature && rv.colorTemperature !== 'neutral') {
          s += rv.colorTemperature === anchorColorTemp ? 12 : -14;
        }
        if (!wantsNewColor && anchorSat && rv.saturation === anchorSat) s += 10;
        if (slotReqs.forbidGlow && (rv.glow?.level || 'none') === 'heavy') s -= 40;
        if (ARMOR_WEIGHT_CHECK_SLOTS.has(slot) && anchorVisualWeight !== 'neutral') {
          const wt = classifyVisualWeightTier(rv.readsAsWeight);
          if (wt === anchorVisualWeight) s += 12;
          else if (
            (anchorVisualWeight === 'heavy' && wt === 'soft') ||
            (anchorVisualWeight === 'soft' && wt === 'heavy')
          ) {
            s -= 28;
          }
        }
        if (String(rv.tone || '').toLowerCase().includes('whimsical')) s -= 30;
        s += ((cand.fidelityScore || 90) - 85) * 0.15;

        scored.push({ cand, score: s });
      }

      scored.sort((a, b) => b.score - a.score);
      const top6 = scored.slice(0, 6).map((x) => x.cand);
      if (top6.length > 0) {
        topCandidatesBySlot[slot] = { flag, candidates: top6 };
      }
    }

    // Method #3: Side-by-Side Gemini Vision Picker!
    // Send the live 3D character screenshot + the 3D thumbnails of the top 6 fresh candidates per flagged slot
    // so Gemini Vision literally compares the 3D images side-by-side and chooses the truest visual match.
    const visionPickedBySlot = {};
    const slotsToPick = Object.keys(topCandidatesBySlot);
    if (slotsToPick.length > 0) {
      const pickerParts = [
        {
          text: `LIVE 3D CHARACTER SCREENSHOT (Prompt: "${prompt || ''}"${refinementText ? `, Tweak: "${refinementText}"` : ''}):`,
        },
        { inline_data: { mime_type: mimeType, data: rawBase64 } },
      ];
      let thumbCount = 0;
      for (const slot of slotsToPick) {
        const { flag, candidates } = topCandidatesBySlot[slot];
        pickerParts.push({
          text: `\n--- FLAGGED SLOT: ${slot.toUpperCase()} (Issue: ${flag.issue || 'clash'}; Goal: ${flag.targetStyleOrShade || 'match anchor'}) ---`,
        });
        for (const c of candidates) {
          const tb64 = loadItemThumbBase64(c.id);
          pickerParts.push({
            text: `Candidate ID ${c.id}: ${c.name} [${(c.richVisual?.dominantColors || []).slice(0, 2).join(', ')}; metal: ${c.richVisual?.metalFinish || 'none'}; ${c.richVisual?.readsAsWeight || c.armorType}]`,
          });
          if (tb64) {
            pickerParts.push({ inline_data: { mime_type: 'image/jpeg', data: tb64 } });
            thumbCount++;
          }
        }
      }

      if (thumbCount > 0) {
        try {
          const pickerSystem = `You are a World of Warcraft Transmog Visual Colorist comparing a LIVE 3D CHARACTER screenshot side-by-side with 3D item thumbnails.
For EACH flagged slot, visually inspect the candidate 3D thumbnails next to the live 3D character and pick the SINGLE candidate ID whose ACTUAL RENDERED 3D COLOR, SHADE, METAL FINISH, AND WEIGHT matches the rest of the character best (and honors any Tweak).
Return JSON ONLY:
{
  "picks": {
    "slotName": { "id": 12345, "reason": "1 short visual sentence explaining why this 3D thumbnail matches best" }
  }
}`;
          const pickedRes = await callGeminiJson(apiKey, pickerSystem, '', 0.2, {
            modelTier: 'vision',
            userPartsOverride: pickerParts,
          });
          if (pickedRes?.picks && typeof pickedRes.picks === 'object') {
            for (const slot of slotsToPick) {
              const p = pickedRes.picks[slot];
              const pid = Number(p?.id || 0);
              const valid = topCandidatesBySlot[slot].candidates.find((c) => c.id === pid);
              if (valid) {
                visionPickedBySlot[slot] = {
                  cand: valid,
                  reason: typeof p?.reason === 'string' ? p.reason.slice(0, 180) : '',
                };
              }
            }
          }
        } catch (pickerErr) {
          console.warn('[Forge Server] Side-by-Side Vision Picker fallback:', pickerErr?.message);
        }
      }
    }

    const replacements = {};
    for (const slot of slotsToPick) {
      const { flag, candidates } = topCandidatesBySlot[slot];
      const chosen = visionPickedBySlot[slot]?.cand || candidates[0];
      const visionReason = visionPickedBySlot[slot]?.reason;
      if (chosen) {
        replacements[slot] = {
          id: chosen.id,
          name: chosen.name,
          issue: flag.issue || 'visual outlier',
          rationale: visionReason
            ? `Visual Match: ${visionReason}`
            : `Visual Polish swap (${flag.issue || 'cohesion fix'}): ${chosen.richVisual?.visualSummary || chosen.name}`.slice(0, 240),
        };
      }
    }

    res.json({
      critique,
      flaggedSlots,
      replacements,
      sideBySideUsed: Object.keys(visionPickedBySlot).length > 0,
    });
  } catch (err) {
    console.error('[Forge Server] /api/ai/visual-critique error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Visual critique failed',
    });
  }
});

// =========================================================================
// 4c. Learning / Feedback Signal Endpoint (#8)
//     Records implicit positive signals (copy /outfit, Wowhead 3D, pin item,
//     manual DB swap) and explicit thumbs up/down to refine future ranking.
// =========================================================================
app.post('/api/feedback', (req, res) => {
  const { event, prompt, itemIds, replacedItemId } = req.body || {};
  const validEvents = new Set([
    'export-macro',
    'wowhead-3d',
    'pin-item',
    'thumbs-up',
    'thumbs-down',
    'manual-swap',
  ]);
  if (!validEvents.has(event) || typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({ ok: false, error: 'Invalid feedback payload' });
    return;
  }
  const cleanIds = Array.isArray(itemIds) ? itemIds.map(Number).filter((n) => n > 0).slice(0, 15) : [];
  recordFeedbackSignal(event, prompt, cleanIds, Number(replacedItemId || 0) || undefined);
  res.json({ ok: true });
});

// =========================================================================
// 5. Production Static Frontend Serving (when dist/ is built)
// =========================================================================
const distDir = path.join(ROOT, 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[Azeroth Transmog Forge Server] Listening on http://127.0.0.1:${PORT} (ModelViewer Proxy + Tooltip Proxy + Two-Stage Gemini Director)`
  );
});
