import { CLASSES, RACES } from '../data/wowMetadata';
import type {
  CharacterReference,
  ResolvedCharacterProfile,
  WowRegion,
} from '../types/transmog';

interface RaiderIOGearItem {
  item_id?: number;
  item_level?: number;
  name?: string;
  icon?: string;
  bonuses?: number[];
}

interface RaiderIOProfileResponse {
  name: string;
  race: string;
  class: string;
  active_spec_name?: string;
  active_spec_role?: string;
  gender?: string;
  faction?: string;
  thumbnail_url?: string;
  profile_url?: string;
  region?: string;
  realm?: string;
  guild?: {
    name?: string;
    realm?: string;
  } | null;
  gear?: {
    item_level_equipped?: number;
    items?: Record<string, RaiderIOGearItem | undefined>;
  };
  statusCode?: number;
  error?: string;
  message?: string;
}

export type ArmoryLookupOutcome =
  | { ok: true; profile: ResolvedCharacterProfile }
  | { ok: false; kind: 'not-found' | 'error'; message: string };

const CACHE_TTL_MS = 5 * 60 * 1000;
const profileCache = new Map<
  string,
  { timestamp: number; outcome: ArmoryLookupOutcome }
>();

function cacheKey(ref: CharacterReference): string {
  return `${ref.region}:${ref.realmSlug}:${ref.name.toLowerCase()}`;
}

function resolveRaceId(raceName: string): number {
  const lower = raceName.trim().toLowerCase();
  const exact = RACES.find(
    (r) =>
      r.name.toLowerCase() === lower ||
      r.aliases.some((alias) => alias.toLowerCase() === lower)
  );
  if (exact) return exact.id;
  // Partial fallback (e.g., "Earthen Dwarf" -> Earthen)
  const partial = RACES.find(
    (r) => lower.includes(r.name.toLowerCase()) || r.name.toLowerCase().includes(lower)
  );
  return partial?.id ?? 1;
}

function resolveClassId(className: string): number {
  const lower = className.trim().toLowerCase();
  const exact = CLASSES.find((c) => c.name.toLowerCase() === lower);
  return exact?.id ?? 7;
}

function inferEquippedWeaponMode(
  classId: number,
  specName: string,
  hasMainHand: boolean,
  hasOffHand: boolean
): 'mh-oh' | '2h' | 'dual' | 'ranged' | undefined {
  if (!hasMainHand) return undefined;
  const specLower = specName.toLowerCase();

  if (classId === 3 && specLower !== 'survival') return 'ranged';
  if (!hasOffHand) return '2h';

  // Dual-wielding classes/specs when both mainhand and offhand are occupied
  const isDualWieldSpec =
    classId === 4 ||
    classId === 12 ||
    (classId === 10 && specLower === 'windwalker') ||
    (classId === 7 && specLower === 'enhancement') ||
    (classId === 1 && specLower === 'fury') ||
    (classId === 6 && specLower === 'frost');

  return isDualWieldSpec ? 'dual' : 'mh-oh';
}

const SAVED_CHARS_KEY = 'atf_saved_characters_v1';
const BNET_CLIENT_ID_KEY = 'atf_bnet_client_id';
const BNET_CLIENT_SECRET_KEY = 'atf_bnet_client_secret';

export interface SavedCharacterSummary {
  key: string;
  name: string;
  realmName: string;
  realmSlug: string;
  region: WowRegion;
  raceName: string;
  className: string;
  activeSpecName: string;
  itemLevel?: number;
  thumbnailUrl?: string;
  savedAt: number;
}

export function getSavedBlizzardCreds(): { clientId: string; clientSecret: string } {
  try {
    return {
      clientId: (window.localStorage.getItem(BNET_CLIENT_ID_KEY) || '').trim(),
      clientSecret: (window.localStorage.getItem(BNET_CLIENT_SECRET_KEY) || '').trim(),
    };
  } catch {
    return { clientId: '', clientSecret: '' };
  }
}

export function saveBlizzardCreds(clientId: string, clientSecret: string): void {
  try {
    const cid = clientId.trim();
    const sec = clientSecret.trim();
    if (cid && sec) {
      window.localStorage.setItem(BNET_CLIENT_ID_KEY, cid);
      window.localStorage.setItem(BNET_CLIENT_SECRET_KEY, sec);
    } else {
      window.localStorage.removeItem(BNET_CLIENT_ID_KEY);
      window.localStorage.removeItem(BNET_CLIENT_SECRET_KEY);
    }
    profileCache.clear();
  } catch {
    // Ignore storage errors
  }
}

export function getSavedCharacters(): SavedCharacterSummary[] {
  try {
    const raw = window.localStorage.getItem(SAVED_CHARS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentCharacter(profile: ResolvedCharacterProfile): SavedCharacterSummary[] {
  const key = `${profile.region}:${profile.realmSlug}:${profile.name.toLowerCase()}`;
  const entry: SavedCharacterSummary = {
    key,
    name: profile.name,
    realmName: profile.realmName,
    realmSlug: profile.realmSlug,
    region: profile.region,
    raceName: profile.raceName,
    className: profile.className,
    activeSpecName: profile.activeSpecName,
    itemLevel: profile.itemLevel,
    thumbnailUrl: profile.thumbnailUrl,
    savedAt: Date.now(),
  };
  const next = [entry, ...getSavedCharacters().filter((c) => c.key !== key)].slice(0, 12);
  try {
    window.localStorage.setItem(SAVED_CHARS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function removeSavedCharacter(key: string): SavedCharacterSummary[] {
  const next = getSavedCharacters().filter((c) => c.key !== key);
  try {
    window.localStorage.setItem(SAVED_CHARS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

async function hydrateEquippedDisplays(
  equippedItems: NonNullable<ResolvedCharacterProfile['equippedItems']>
): Promise<void> {
  const ids = Object.values(equippedItems)
    .map((e) => e?.itemId)
    .filter((id): id is number => typeof id === 'number' && id > 0);
  if (ids.length === 0) return;

  try {
    const res = await fetch('/api/resolve-displays', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIds: ids }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { displays?: Record<string, [number, number]> };
    if (!data?.displays) return;
    for (const entry of Object.values(equippedItems)) {
      if (!entry) continue;
      const resolved = data.displays[String(entry.itemId)];
      if (resolved) {
        entry.inventoryType = resolved[0];
        entry.displayId = resolved[1];
      }
    }
  } catch {
    // Non-fatal on static GitHub Pages
  }
}

/**
 * Resolves a WoW character profile + equipped/transmogged 3D display IDs.
 * Prefers official Blizzard Battle.net Profile API when credentials are configured
 * (for true active in-game transmog appearances), falling back cleanly to Raider.IO +
 * our 127k-item server DB2 displayId index.
 */
export async function fetchCharacterFromRaiderIO(
  ref: CharacterReference,
  signal?: AbortSignal
): Promise<ArmoryLookupOutcome> {
  const key = cacheKey(ref);
  const cached = profileCache.get(key);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.outcome;
  }

  // 1. Try official Blizzard Battle.net Profile API if credentials are saved (true active transmogs!)
  const bnetCreds = getSavedBlizzardCreds();
  let blizzardNote: string | undefined;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (bnetCreds.clientId && bnetCreds.clientSecret) {
      headers['x-blizzard-client-id'] = bnetCreds.clientId;
      headers['x-blizzard-client-secret'] = bnetCreds.clientSecret;
    }
    const bnetRes = await fetch('/api/armory/blizzard', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: ref.name,
        realmSlug: ref.realmSlug,
        region: ref.region,
      }),
      signal,
    });
    if (bnetRes.ok) {
      const bnetData = (await bnetRes.json()) as { ok?: boolean; profile?: ResolvedCharacterProfile };
      if (bnetData?.ok && bnetData.profile) {
        const p = bnetData.profile;
        const hasMh = Boolean(p.equippedItems?.mainHand?.itemId);
        const hasOh = Boolean(p.equippedItems?.offHand?.itemId);
        p.equippedWeaponMode = inferEquippedWeaponMode(
          p.classId,
          p.activeSpecName,
          hasMh,
          hasOh
        );
        p.mainHandName = p.equippedItems?.mainHand?.name;
        p.offHandName = p.equippedItems?.offHand?.name;
        saveRecentCharacter(p);
        const outcome: ArmoryLookupOutcome = { ok: true, profile: p };
        profileCache.set(key, { timestamp: Date.now(), outcome });
        return outcome;
      }
    } else if (bnetCreds.clientId && bnetCreds.clientSecret) {
      const errBody = (await bnetRes.json().catch(() => null)) as { error?: string } | null;
      blizzardNote = `Blizzard API error (${errBody?.error || `HTTP ${bnetRes.status}`}) — showing Raider.IO base stat gear instead of active transmog.`;
    } else {
      blizzardNote =
        'Raider.IO only provides base stat gear (not active transmogs). Add your Blizzard Battle.net API key in AI Settings for exact in-game transmog & Armory render.';
    }
  } catch (err) {
    if (bnetCreds.clientId && bnetCreds.clientSecret) {
      blizzardNote = `Blizzard API unreachable (${err instanceof Error ? err.message : 'network error'}) — showing Raider.IO base gear.`;
    }
  }

  // 2. Fallback: Raider.IO public Armory + full 127k Blizzard displayId resolution
  const params = new URLSearchParams({
    region: ref.region,
    realm: ref.realmSlug,
    name: ref.name,
    fields: 'gear,guild',
  });
  const url = `https://raider.io/api/v1/characters/profile?${params.toString()}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });

    const data = (await response.json().catch(() => null)) as
      | RaiderIOProfileResponse
      | null;

    if (!response.ok || !data || !data.name) {
      const apiMsg = data?.message || '';
      const isNotFound =
        response.status === 400 ||
        response.status === 404 ||
        /could not find/i.test(apiMsg);

      const outcome: ArmoryLookupOutcome = isNotFound
        ? {
            ok: false,
            kind: 'not-found',
            message: `Could not find ${ref.name} on ${ref.realmName} (${ref.region.toUpperCase()}) on Raider.IO. Check spelling, switch region, or customize Race/Class manually below.`,
          }
        : {
            ok: false,
            kind: 'error',
            message: apiMsg || `Armory lookup failed (HTTP ${response.status}). Falling back to general prompt mode.`,
          };

      if (isNotFound) {
        profileCache.set(key, { timestamp: Date.now(), outcome });
      }
      return outcome;
    }

    const raceId = resolveRaceId(data.race);
    const classId = resolveClassId(data.class);
    const gender: 0 | 1 =
      data.gender?.toLowerCase() === 'female' ? 1 : 0;
    const faction: 'Alliance' | 'Horde' =
      data.faction?.toLowerCase() === 'horde' ? 'Horde' : 'Alliance';
    const activeSpecName =
      data.active_spec_name ||
      CLASSES.find((c) => c.id === classId)?.specs[0].name ||
      'Elemental';

    const rawItems = data.gear?.items ?? {};
    const mh = rawItems.mainhand;
    const oh = rawItems.offhand;
    const equippedWeaponMode = inferEquippedWeaponMode(
      classId,
      activeSpecName,
      Boolean(mh?.item_id),
      Boolean(oh?.item_id)
    );

    const RAIDER_SLOT_MAP: Record<string, import('../types/transmog').EquipSlot> = {
      head: 'head',
      shoulder: 'shoulder',
      back: 'back',
      chest: 'chest',
      shirt: 'shirt',
      tabard: 'tabard',
      wrist: 'wrist',
      hands: 'hands',
      waist: 'waist',
      legs: 'legs',
      feet: 'feet',
      mainhand: 'mainHand',
      offhand: 'offHand',
    };
    const equippedItems: NonNullable<ResolvedCharacterProfile['equippedItems']> = {};
    for (const [rioKey, slot] of Object.entries(RAIDER_SLOT_MAP)) {
      const entry = rawItems[rioKey];
      if (entry?.item_id) {
        equippedItems[slot] = {
          itemId: entry.item_id,
          name: entry.name || `Item #${entry.item_id}`,
          icon: entry.icon,
          itemLevel: entry.item_level ? Math.round(entry.item_level) : undefined,
          bonusId: Array.isArray(entry.bonuses) && entry.bonuses.length > 0 ? entry.bonuses[0] : undefined,
        };
      }
    }

    // Resolve all equipped item IDs to exact [inventoryType, displayId] via our 127k server index!
    await hydrateEquippedDisplays(equippedItems);

    const profile: ResolvedCharacterProfile = {
      name: data.name,
      realmName: data.realm || ref.realmName,
      realmSlug: ref.realmSlug,
      region: (data.region?.toLowerCase() as WowRegion) || ref.region,
      raceName: data.race,
      raceId,
      gender,
      className: data.class,
      classId,
      activeSpecName,
      faction,
      guildName: data.guild?.name || undefined,
      itemLevel: data.gear?.item_level_equipped
        ? Math.round(data.gear.item_level_equipped)
        : undefined,
      thumbnailUrl: data.thumbnail_url || undefined,
      profileUrl:
        data.profile_url ||
        `https://raider.io/characters/${ref.region}/${ref.realmSlug}/${encodeURIComponent(data.name)}`,
      equippedWeaponMode,
      mainHandName: mh?.name || undefined,
      offHandName: oh?.name || undefined,
      equippedItems: Object.keys(equippedItems).length > 0 ? equippedItems : undefined,
      provider: 'raider-io',
      blizzardNote,
    };

    saveRecentCharacter(profile);
    const outcome: ArmoryLookupOutcome = { ok: true, profile };
    profileCache.set(key, { timestamp: Date.now(), outcome });
    return outcome;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, kind: 'error', message: 'Lookup superseded.' };
    }
    return {
      ok: false,
      kind: 'error',
      message: `Unable to reach Raider.IO Armory for ${ref.name}-${ref.realmName} (${ref.region.toUpperCase()}). Falling back to general prompt parsing.`,
    };
  }
}
