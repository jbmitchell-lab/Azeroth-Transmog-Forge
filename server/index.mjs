import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const modelAssetCache = new BoundedCache(1200, 140 * 1024 * 1024);
const tooltipCache = new BoundedCache(2500, 12 * 1024 * 1024);

function getDiskCachePath(rawPath) {
  const hash = crypto.createHash('sha1').update(rawPath).digest('hex');
  const ext = path.extname(rawPath).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
  return path.join(DISK_CACHE_DIR, `${hash}${ext}`);
}

function readDiskCache(rawPath) {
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

// Load verified expanded DB2 catalog on startup and pre-populate compact
// per-armor-type catalogs (Cloth, Leather, Mail, Plate + Cosmetic/weapons)
// so every class gets its full, unfiltered eligible catalog in Gemini with zero premature pruning.
let expandedCatalog = [];
const catalogItemById = new Map();
const compactCatalogByArmorType = {
  Cloth: '',
  Leather: '',
  Mail: '',
  Plate: '',
};
const COMPACT_HEADER =
  'id|slot|name|baseHex|trimHex|glowHex|color|metalFinish|accent|silhouette|material|bulk|glow|vibes|set|exp|tier|fid|avail|wpn|vis';

function formatCompactCatalogRow(item) {
  const v = item.visual || {};
  const rv = item.richVisual || null;
  const s = item.source || {};
  const prov = item.provenance || {};
  const vibes = Array.isArray(v.vibeTags) ? v.vibeTags.slice(0, 3).join(',') : '';
  const name = String(item.name || '').replace(/\|/g, '/');
  const setName = String(item.setName || '').replace(/\|/g, '/');
  const metalCol = rv ? rv.metalFinish : (v.metalTrim || '');
  const matCol = rv
    ? `${rv.readsAsWeight || rv.readsAsForm || rv.primaryMaterial}${rv.weaponRole ? `(${rv.weaponRole})` : ''}`
    : (v.material || '');
  const visNote = rv
    ? `[2x2:${rv.ornateness},${rv.wearAndTear},${rv.tone},sat=${rv.saturation}] ${String(rv.visualSummary || '').replace(/\|/g, '/')} Match: ${String(rv.matchingGuidance || '').replace(/\|/g, '/')}`
    : v.visionVerified
      ? `[VERIFIED${v.subdued ? ',SUBDUED' : ''}] ${String(v.visualNote || '').replace(/\|/g, '/')}`
      : '';
  return [
    item.id,
    item.slot,
    name,
    v.primaryHex || '',
    v.secondaryHex || '',
    v.emissiveHex || '',
    v.colorFamily || '',
    metalCol,
    v.accentColor || '',
    rv ? rv.silhouette : (v.silhouette || ''),
    matCol,
    rv ? rv.bulkiness : (v.bulkiness || ''),
    v.glowLevel || '',
    vibes,
    setName,
    item.expansion || '',
    prov.tierClass || '',
    item.fidelityScore || 90,
    s.category || 'obtainable',
    item.weaponSubtype || '',
    visNote,
  ].join('|');
}

const catalogPath = path.join(ROOT, 'public', 'data', 'expandedDb2Catalog.json');
try {
  if (fs.existsSync(catalogPath)) {
    expandedCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'));
    for (const item of expandedCatalog) {
      catalogItemById.set(item.id, item);
    }
    for (const armor of ['Cloth', 'Leather', 'Mail', 'Plate']) {
      const eligible = expandedCatalog.filter(
        (it) =>
          it.armorType === armor ||
          it.armorType === 'Cosmetic' ||
          it.slot === 'mainHand' ||
          it.slot === 'offHand' ||
          it.slot === 'back'
      );
      compactCatalogByArmorType[armor] = [
        COMPACT_HEADER,
        ...eligible.map(formatCompactCatalogRow),
      ].join('\n');
    }
    console.log(
      `[Forge Server] Loaded ${expandedCatalog.length} verified DB2 items & pre-populated Cloth/Leather/Mail/Plate full catalogs.`
    );
  }
} catch (err) {
  console.warn('[Forge Server] Failed to load expandedDb2Catalog.json:', err.message);
}

// Load full Blizzard Retail itemId -> [inventoryType, displayId] index (127k+ items)
// so 100% of any character's currently equipped or transmogged gear renders in 3D.
let itemDisplayIndex = {};
const displayIndexPath = path.join(ROOT, 'server', 'data', 'itemDisplayIndex.json');
try {
  if (fs.existsSync(displayIndexPath)) {
    itemDisplayIndex = JSON.parse(fs.readFileSync(displayIndexPath, 'utf-8'));
    console.log(`[Forge Server] Indexed ${Object.keys(itemDisplayIndex).length} Blizzard item display IDs.`);
  }
} catch (err) {
  console.warn('[Forge Server] Failed to load itemDisplayIndex.json:', err.message);
}

// Load ItemModifiedAppearance.ID -> [inventoryType, displayId] (164k+ variants)
// so Heroic/Mythic/LFR/Normal transmog color variants render with 100% accuracy.
let modifiedAppearanceIndex = {};
const modIndexPath = path.join(ROOT, 'server', 'data', 'modifiedAppearanceIndex.json');
try {
  if (fs.existsSync(modIndexPath)) {
    modifiedAppearanceIndex = JSON.parse(fs.readFileSync(modIndexPath, 'utf-8'));
    console.log(`[Forge Server] Indexed ${Object.keys(modifiedAppearanceIndex).length} modified appearance variants.`);
  }
} catch (err) {
  console.warn('[Forge Server] Failed to load modifiedAppearanceIndex.json:', err.message);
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
    fullDisplayIndexCount: Object.keys(itemDisplayIndex).length,
  });
});

// =========================================================================
// 1b. Full Blizzard Item ID -> [inventoryType, displayId] Resolver
// =========================================================================
app.post('/api/resolve-displays', (req, res) => {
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

    const [profRes, eqRes, mediaRes] = await Promise.all([
      fetch(`${base}?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }),
      fetch(`${base}/equipment?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }),
      fetch(`${base}/character-media?namespace=${ns}&locale=en_US`, { headers, signal: AbortSignal.timeout(12000) }).catch(() => null),
    ]);

    if (!profRes.ok) {
      res.status(profRes.status).json({ error: `Blizzard Armory returned HTTP ${profRes.status}` });
      return;
    }

    const prof = await profRes.json();
    const eq = eqRes.ok ? await eqRes.json() : { equipped_items: [] };
    const media = mediaRes && mediaRes.ok ? await mediaRes.json().catch(() => null) : null;

    // Official WoW Hidden-slot transmog item IDs (Hidden Helm, Cloak, Shoulders, Belt, Gloves, Chest, Shirt, Tabard, Bracers, Boots, Pants)
    const HIDDEN_TRANSMOG_IDS = new Set([
      134110, 134111, 134112, 143539, 158329, 168659, 168660, 168661, 168662, 168663, 168664, 168665, 142503, 142504,
    ]);

    const equippedItems = {};
    const hiddenArmorySlots = [];
    for (const item of eq.equipped_items || []) {
      const slotKey = BNET_SLOT_MAP[item?.slot?.type];
      if (!slotKey) continue;

      const transmogId = Number(item?.transmog?.item?.id || 0);
      const transmogName = String(item?.transmog?.item?.name || item?.transmog?.display_string || '');
      const isHiddenTransmog =
        (transmogId > 0 && HIDDEN_TRANSMOG_IDS.has(transmogId)) ||
        /\bhidden\s+(helm|helmet|shoulder|shoulders|cloak|cape|chest|shirt|tabard|bracer|bracers|wrist|gloves|belt|waist|pants|legs|boots|feet)\b/i.test(transmogName);

      if (isHiddenTransmog) {
        hiddenArmorySlots.push(slotKey);
        continue;
      }

      const effectiveId = Number(transmogId || item?.item?.id || 0);
      if (!effectiveId) continue;

      // Prefer exact modified appearance ID (captures Heroic/Mythic/LFR/Normal color variant!)
      const modAppId = Number(
        item?.transmog?.item_modified_appearance_id ||
          item?.modified_appearance_id ||
          0
      );
      const disp =
        (modAppId > 0 && modifiedAppearanceIndex[String(modAppId)]) ||
        itemDisplayIndex[String(effectiveId)];

      equippedItems[slotKey] = {
        itemId: effectiveId,
        name: item?.transmog?.item?.name || item?.name || `Item #${effectiveId}`,
        itemLevel: item?.level?.value,
        displayId: disp ? disp[1] : undefined,
        inventoryType: disp ? disp[0] : undefined,
        isTransmog: Boolean(transmogId),
      };
    }

    const mediaAssets = Array.isArray(media?.assets) ? media.assets : [];
    const avatarAsset = mediaAssets.find((a) => a.key === 'avatar')?.value;
    const renderAsset =
      mediaAssets.find((a) => a.key === 'main-raw')?.value ||
      mediaAssets.find((a) => a.key === 'main')?.value;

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
// 4. Two-Stage Grounded Gemini 2.5 Flash Transmog Director
//    Stage 1: Deep comprehension (mood, silhouette, negatives, weapon subtypes, colors)
//    Stage 2: Grounded item curation choosing verified Blizzard DB2 Item IDs
// =========================================================================
async function callGeminiJson(apiKey, systemInstruction, userPayload, temperature = 0.45) {
  const primary = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const modelChain = Array.from(
    new Set([primary, 'gemini-3.5-flash', 'gemini-2.5-flash-lite'])
  );
  const payloadText = typeof userPayload === 'string' ? userPayload : JSON.stringify(userPayload);

  let lastMessage = 'Gemini temporarily unavailable';

  for (const modelId of modelChain) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 1200));
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: payloadText }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature,
          },
        }),
        signal: AbortSignal.timeout(60000),
      });

      if (resp.ok) {
        const json = await resp.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          throw new Error('Gemini returned an empty response');
        }
        return JSON.parse(rawText);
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
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        throw new Error(cleanMsg);
      }
      // 404 (model unavailable) -> jump straight to the next fallback model
      if (resp.status === 404) {
        break;
      }
      // 503 / 429 / 500 -> retry once, then try the next fallback model
    }
  }

  throw new Error(`Gemini temporarily busy across Flash models (${lastMessage})`);
}

function isCompatibleForServerRag(item, ctx) {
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

  const { prompt, context, clientCandidatesBySlot, approachesSummary } = req.body || {};
  if (!prompt || !context) {
    res.status(400).json({ error: 'Missing prompt or character context' });
    return;
  }

  try {
    // STAGE 1: Concept Expansion — treat user prompt as starter clues and expand into a complete,
    // opinionated Art Direction Brief (palette, metal trim lock, silhouette, forbidden colors, hidden slots).
    const stage1System = `You are the Master Transmog Art Director for World of Warcraft.
TREAT THE USER'S PROMPT AS STARTER CLUES, NOT A LITERAL FILTER LIST.
Even if the player only wrote 4–10 words (e.g. "dark iron shaman, no shoulders, sea witch"), invent a complete, opinionated, cohesive Art Direction Brief for ALL unspecified slots so the final outfit looks intentionally designed from head to toe.
Honor all explicit negations strictly (e.g. "do not show his shoulders" -> hiddenSlots: ["shoulder"]).

Return JSON ONLY with this exact schema:
{
  "creativeBrief": "2 crisp sentences describing the cohesive character fantasy, silhouette, material finish, and color story.",
  "artDirectionBrief": {
    "fantasy": "1 crisp sentence describing the character archetype/theme",
    "silhouette": "1 sentence describing overall proportions (e.g. exposed-arm brawler kilt, sleek hooded coat, heavy spiked plate)",
    "baseColor": "1 primary armor color (e.g. charcoal, obsidian, crimson, cobalt, emerald, bone, white)",
    "metalTrim": "EXACTLY ONE metal trim locked across armor & weapons: gold, silver, bronze, dark-iron, or copper",
    "accentGlow": "1 accent/glow color (or 'none' for low-fantasy grounded looks)",
    "forbiddenColors": ["2-4 colors that would clash with this concept"],
    "materialFamily": "e.g. forged dark iron & weathered fur, gilded plate, tattered cloth & bone"
  },
  "primaryTheme": "ONLY if explicitly elemental (lightning, fire, void, frost, light, fel, nature, arcane, iron), otherwise null",
  "secondaryTheme": "one of those 9 themes or null",
  "headSilhouette": "desired headpiece shape (e.g. 'pirate hat', 'hood', 'open crown / circlet', 'face mask', 'horned', 'full helmet'), or null",
  "shoulderBulk": "one of: minimal, medium, bulky, or null",
  "material": "desired material (e.g. 'forged metal', 'leather', 'cloth', 'bone', 'fur', 'crystal'), or null",
  "glowLevel": "one of: none, subtle, heavy, or null",
  "vibeTags": ["subset of: pirate, royal, tribal, knight, necrotic, gothic, angelic, viking, ranger, demonic, draconic, cosmic, weathered, steampunk"],
  "avoidRobeOrKilt": boolean,
  "preferRobeOrKilt": boolean,
  "preferredWeaponSubtypes": ["subset of: 1h-axe, 2h-axe, 1h-mace, 2h-mace, 1h-sword, 2h-sword, staff, polearm, dagger, fist, warglaive, bow, gun, crossbow, shield, offhand-frill"],
  "avoidWeaponSubtypes": ["same vocabulary if player explicitly rejected a weapon type"],
  "hideHeadRequested": boolean,
  "hideBackRequested": boolean,
  "hiddenSlots": ["subset of: head, shoulder, back, chest, shirt, tabard, wrist, hands, waist, feet — include every slot the player asked to hide or not show"],
  "obtainableOnly": boolean,
  "preferMinimalGlow": boolean,
  "colorKeywords": ["up to 5 lowercase single words e.g. charcoal, bronze, crimson, teal, gold, silver, emerald, bone"],
  "loreKeywords": ["up to 5 lowercase lore/aesthetic terms e.g. blackrock, stormrider, primalist, pirate, knight, tribal, weathered, regal"]
}`;

    const stage1 = await callGeminiJson(
      apiKey,
      stage1System,
      {
        prompt,
        character: context,
      },
      0.4
    );

    // STAGE 2: Anchor-First Full-Catalog Selection using the pre-populated per-armor-type catalog!
    // ZERO premature 24-item heuristic filtering — Gemini sees the entire eligible catalog for this armor class.
    const armorKey = ['Cloth', 'Leather', 'Mail', 'Plate'].includes(context.armorType)
      ? context.armorType
      : 'Mail';
    const baseCatalogText = compactCatalogByArmorType[armorKey] || '';

    // Include any curated client items not already in expandedCatalog
    const extraCuratedById = new Map();
    const extraLines = [];
    if (clientCandidatesBySlot && typeof clientCandidatesBySlot === 'object') {
      for (const items of Object.values(clientCandidatesBySlot)) {
        for (const item of items || []) {
          if (!item?.id || catalogItemById.has(item.id) || extraCuratedById.has(item.id)) continue;
          extraCuratedById.set(item.id, item);
          extraLines.push(formatCompactCatalogRow(item));
        }
      }
    }
    const fullCatalogForClass =
      extraLines.length > 0 ? `${baseCatalogText}\n${extraLines.join('\n')}` : baseCatalogText;

    const stage2System = `You are the Master Transmog Art Director for World of Warcraft.
You have been given the COMPLETE, UNFILTERED pipe-delimited catalog of verified Blizzard items eligible for this character's armor class (${armorKey} + Cosmetic + Weapons), with their REAL 3D model texture hex colors (baseHex, trimHex, glowHex), color, metalTrim, accent, silhouette, material, bulk, glow, vibes, set, exp, fid, avail, and wpn.

CRITICAL RULES:
1. NEVER invent or modify an Item ID. Every ID you output MUST appear verbatim in the attached catalog for that exact slot.
2. ANCHOR-FIRST DESIGN:
   - First pick 1-2 Hero Anchor Pieces (typically chest + mainHand, or head + chest) that best embody the Art Direction Brief.
   - Read their ACTUAL baseHex, trimHex, metalTrim, and accent from the catalog.
   - Build EVERY remaining visible slot strictly around those anchors so the entire outfit reads as one unified silhouette and palette.
3. STRICT METAL-TRIM & WEAPON-TO-ARMOR COORDINATION:
   - NEVER mix warm metal trim (gold / bronze / copper) with cool metal trim (silver / dark-iron) unless explicitly requested.
   - Your mainHand (and offHand/shield if not 2H) MUST echo the armor's metalTrim or accent/glow hex — never pick a clashing weapon just for its name.
4. HONOR ALL CONSTRAINTS:
   - Omit (do not pick) any slot listed in stage1.hiddenSlots.
   - If avoidRobeOrKilt is true, NEVER pick items with silhouette "full robe" or "kilt / skirt".
   - If obtainableOnly is true, avoid avail="legacy".
   - Leave "shirt" and "tabard" omitted unless the concept genuinely benefits from an undershirt or tabard.
5. APPROACH RULES:
   - "mixed-custom": Cohesive custom transmog spanning at least 4 distinct expansions (exp) with max 2 pieces from any single set.
   - "curated-hybrid": Lock 2-3 anchor pieces from one strong set and fill the remaining slots from other sets/expansions matching the exact baseColor, metalTrim, and accent.
   - "iconic-tier": Do NOT change items — only write conceptName and aiCommentary if iconic-tier is present in currentApproaches.

Return JSON ONLY matching:
{
  "approaches": [
    {
      "id": "mixed-custom",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences explaining the concept, silhouette proportions for this race, and how armor + weapons coordinate.",
      "anchorSlots": ["chest", "mainHand"],
      "colorAudit": "1 crisp sentence confirming base color, metalTrim lock, and weapon-to-armor harmony.",
      "picks": {
        "head": { "id": 12345, "rationale": "1 short visual reason" },
        "chest": { "id": 12346, "rationale": "1 short visual reason" }
      }
    },
    {
      "id": "curated-hybrid",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences...",
      "anchorSlots": ["shoulder", "chest"],
      "colorAudit": "1 crisp sentence...",
      "picks": { ... }
    },
    {
      "id": "iconic-tier",
      "conceptName": "2-5 words",
      "aiCommentary": "2 expert sentences..."
    }
  ]
}`;

    const stage2UserPrompt = [
      `PLAYER PROMPT: ${prompt}`,
      `CHARACTER: ${JSON.stringify(context)}`,
      `STAGE 1 ART DIRECTION BRIEF & CONSTRAINTS: ${JSON.stringify(stage1)}`,
      `CURRENT APPROACHES SUMMARY: ${JSON.stringify(approachesSummary || [])}`,
      '',
      `FULL ELIGIBLE ${armorKey.toUpperCase()} + COSMETIC + WEAPONS CATALOG (${fullCatalogForClass.split('\n').length - 1} items):`,
      fullCatalogForClass,
    ].join('\n');

    const stage2 = await callGeminiJson(apiKey, stage2System, stage2UserPrompt, 0.45);

    const hiddenSet = new Set(Array.isArray(stage1.hiddenSlots) ? stage1.hiddenSlots : []);

    // Strictly validate every single ID returned by Gemini against the real catalog + compatibility
    const sanitizedApproaches = (stage2.approaches || []).map((app) => {
      const cleanPicks = {};
      if (app.picks && typeof app.picks === 'object') {
        for (const [slot, pick] of Object.entries(app.picks)) {
          if (hiddenSet.has(slot)) continue;
          const id = Number(pick?.id);
          if (!id) continue;
          const item = catalogItemById.get(id) || extraCuratedById.get(id);
          if (!item || item.slot !== slot) continue;
          if (!isCompatibleForServerRag(item, context)) continue;
          cleanPicks[slot] = {
            id,
            rationale: typeof pick.rationale === 'string' ? pick.rationale.slice(0, 240) : '',
          };
        }
      }
      return {
        id: app.id,
        conceptName: typeof app.conceptName === 'string' ? app.conceptName.slice(0, 90) : '',
        aiCommentary: typeof app.aiCommentary === 'string' ? app.aiCommentary.slice(0, 500) : '',
        anchorSlots: Array.isArray(app.anchorSlots) ? app.anchorSlots.slice(0, 3) : undefined,
        colorAudit: typeof app.colorAudit === 'string' ? app.colorAudit.slice(0, 260) : undefined,
        picks: cleanPicks,
      };
    });

    res.json({
      stage1,
      approaches: sanitizedApproaches,
    });
  } catch (err) {
    console.error('[Forge Server] /api/ai/forge error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gemini orchestration failed',
    });
  }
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
