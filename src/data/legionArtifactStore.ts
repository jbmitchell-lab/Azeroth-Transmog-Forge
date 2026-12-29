import rawArtifacts from './legionArtifacts.json';
import type {
  CharacterReference,
  ResolvedCharacterProfile,
  TransmogItem,
} from '../types/transmog';

export interface LegionArtifactTint {
  id: number;
  mod: number;
  swatch: string;
  mh: [number, number]; // [inventoryType, displayId]
  oh?: [number, number]; // [inventoryType, displayId]
}

export interface LegionArtifactSet {
  id: number;
  name: string;
  tints: LegionArtifactTint[];
}

export interface LegionArtifactEntry {
  artifactId: number;
  classId: number;
  specId: number;
  specName: string;
  name: string;
  mainHand: { itemId: number; name: string };
  offHand: { itemId: number; name: string } | null;
  sets: LegionArtifactSet[];
}

export interface SavedCharacterArtifactSelection {
  artifactId: number;
  setId: number;
  modifierId: number;
}

const LEGION_ARTIFACTS = rawArtifacts as LegionArtifactEntry[];
const STORAGE_KEY = 'azeroth_forge_character_artifacts_v1';

export function getLegionArtifactsForClass(classId: number): LegionArtifactEntry[] {
  return LEGION_ARTIFACTS.filter((a) => a.classId === classId);
}

export function findLegionArtifactSelection(
  selection: SavedCharacterArtifactSelection | null | undefined
): {
  artifact: LegionArtifactEntry;
  set: LegionArtifactSet;
  tint: LegionArtifactTint;
} | null {
  if (!selection) return null;
  const artifact = LEGION_ARTIFACTS.find((a) => a.artifactId === selection.artifactId);
  if (!artifact) return null;
  const set = artifact.sets.find((s) => s.id === selection.setId) ?? artifact.sets[0];
  if (!set) return null;
  const tint = set.tints.find((t) => t.mod === selection.modifierId) ?? set.tints[0];
  if (!tint) return null;
  return { artifact, set, tint };
}

export function getCharacterArtifactKey(
  target: Pick<CharacterReference, 'region' | 'realmSlug' | 'name'>
): string {
  return `${target.region.toLowerCase()}:${target.realmSlug.toLowerCase()}:${target.name.trim().toLowerCase()}`;
}

function readAllSavedArtifacts(): Record<string, SavedCharacterArtifactSelection> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, SavedCharacterArtifactSelection>;
  } catch {
    return {};
  }
}

export function loadCharacterArtifact(
  target: Pick<CharacterReference, 'region' | 'realmSlug' | 'name'> | null | undefined
): SavedCharacterArtifactSelection | null {
  if (!target) return null;
  const all = readAllSavedArtifacts();
  return all[getCharacterArtifactKey(target)] ?? null;
}

export function saveCharacterArtifact(
  target: Pick<CharacterReference, 'region' | 'realmSlug' | 'name'>,
  selection: SavedCharacterArtifactSelection | null
): void {
  try {
    const all = readAllSavedArtifacts();
    const key = getCharacterArtifactKey(target);
    if (selection) {
      all[key] = selection;
    } else {
      delete all[key];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function applyLegionArtifactToProfile(
  baseProfile: ResolvedCharacterProfile,
  selection: SavedCharacterArtifactSelection | null
): ResolvedCharacterProfile {
  const resolved = findLegionArtifactSelection(selection);
  if (!resolved) return baseProfile;

  const { artifact, set, tint } = resolved;
  const nextEquipped = { ...(baseProfile.equippedItems ?? {}) };
  const labelSuffix = set.name !== artifact.mainHand.name ? ` · ${set.name}` : '';

  nextEquipped.mainHand = {
    itemId: artifact.mainHand.itemId,
    name: `${artifact.mainHand.name}${labelSuffix}`,
    displayId: tint.mh[1],
    inventoryType: tint.mh[0],
    isTransmog: true,
  };

  if (artifact.offHand && tint.oh) {
    nextEquipped.offHand = {
      itemId: artifact.offHand.itemId,
      name: `${artifact.offHand.name}${labelSuffix}`,
      displayId: tint.oh[1],
      inventoryType: tint.oh[0],
      isTransmog: true,
    };
  } else {
    delete nextEquipped.offHand;
  }

  // Clear weapon-specific Armory warning since the user explicitly supplied their Legion Artifact
  const nextWarning =
    baseProfile.armoryTransmogWarning &&
    /weapon\/off-hand transmog/i.test(baseProfile.armoryTransmogWarning)
      ? undefined
      : baseProfile.armoryTransmogWarning;

  return {
    ...baseProfile,
    equippedItems: nextEquipped,
    mainHandName: nextEquipped.mainHand.name,
    offHandName: nextEquipped.offHand?.name,
    equippedWeaponMode:
      artifact.offHand && tint.oh
        ? tint.oh[0] === 14 || tint.oh[0] === 23
          ? 'mh-oh'
          : 'dual'
        : tint.mh[0] === 15 || tint.mh[0] === 26
          ? 'ranged'
          : '2h',
    armoryTransmogWarning: nextWarning,
  };
}

export function buildLegionArtifactTransmogItems(
  artifact: LegionArtifactEntry,
  set: LegionArtifactSet,
  tint: LegionArtifactTint
): { mainHand: TransmogItem; offHand: TransmogItem | null } {
  const labelSuffix = set.name !== artifact.mainHand.name ? ` (${set.name})` : '';
  const mainHand: TransmogItem = {
    id: artifact.mainHand.itemId,
    displayId: tint.mh[1],
    inventoryType: tint.mh[0],
    name: `${artifact.mainHand.name}${labelSuffix}`,
    slot: 'mainHand',
    armorType: 'Cosmetic',
    classRestriction: [artifact.classId],
    expansion: 'legion',
    setName: `Legion Artifact · ${set.name}`,
    themes: ['arcane', 'light'],
    fidelityScore: 86,
    source: {
      category: 'obtainable',
      sourceLabel: `Legion Artifact · ${artifact.specName} (${set.name})`,
      encounterOrVendor: 'Legion Class Order Hall',
    },
    provenance: {
      tierClass: 'artifact',
      expansion: 'legion',
    },
    visual: {
      primaryHex: tint.swatch,
      secondaryHex: '#272b38',
      emissiveHex: tint.swatch,
      metalness: 0.75,
      roughness: 0.32,
    },
    tags: ['legion', 'artifact', artifact.specName.toLowerCase()],
  };

  let offHand: TransmogItem | null = null;
  if (artifact.offHand && tint.oh) {
    offHand = {
      id: artifact.offHand.itemId,
      displayId: tint.oh[1],
      inventoryType: tint.oh[0],
      name: `${artifact.offHand.name}${labelSuffix}`,
      slot: 'offHand',
      armorType: 'Cosmetic',
      classRestriction: [artifact.classId],
      expansion: 'legion',
      setName: `Legion Artifact · ${set.name}`,
      themes: ['arcane', 'light'],
      fidelityScore: 86,
      source: {
        category: 'obtainable',
        sourceLabel: `Legion Artifact · ${artifact.specName} (${set.name})`,
        encounterOrVendor: 'Legion Class Order Hall',
      },
      provenance: {
        tierClass: 'artifact',
        expansion: 'legion',
      },
      visual: {
        primaryHex: tint.swatch,
        secondaryHex: '#272b38',
        emissiveHex: tint.swatch,
        metalness: 0.75,
        roughness: 0.32,
      },
      tags: ['legion', 'artifact', artifact.specName.toLowerCase()],
    };
  }

  return { mainHand, offHand };
}
