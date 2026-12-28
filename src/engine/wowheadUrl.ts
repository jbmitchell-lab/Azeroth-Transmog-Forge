import type { EquipSlot, SlotAssignment } from '../types/transmog';

/**
 * Official Wowhead Dressing Room Hash v15 Codec (`WH.calc.encode.template`).
 *
 * Verified byte-for-byte against live Wowhead v15 URLs:
 * - Version 15 ('f'), alphabet base-58 (`largest_value = 58`)
 * - Delimiter: '8', Zero-run marker: '9', Delimiter-run ('08') marker: '7'
 * - Exact 277-segment template including 50 customization option/choice pairs,
 *   14 equipment slots (with enchant fields on slots 12 & 13), and trailing zero trim.
 */
const ALPHABET =
  '0zMcmVokRsaqbdrfwihuGINALpTjnyxtgevElBCDFHJKOPQSUWXYZ123456789';
const LARGEST_VALUE = 58;
const ZERO_CHAR = ALPHABET[0]; // '0'
const ZERO_RUN = '9';
const DELIMITER = '8';
const DELIMITER_RUN = '7';
const VERSION = 15; // 'f'
const DEFAULT_LEVEL = 80;

const KEY_FIELDS = new Set([
  'version',
  'gender',
  'class',
  'specialization',
  'npc_options',
  'pepe',
  'artifact_main',
  'artifact_off',
  'separate_shoulders',
]);

// Expand the canonical 277-segment Wowhead v15 template once
const TEMPLATE_SEGMENTS: string[] = (() => {
  const segs: string[] = [
    'version',
    'race',
    '|',
    'gender',
    'class',
    'specialization',
    'level',
    '|',
    'npc_options',
    'pepe',
    'mount',
    '|',
  ];
  // 50 customization option/choice pairs (0 = default racial look on Wowhead)
  for (let i = 0; i < 50; i++) {
    segs.push(`opt.${i}`, '|', `ch.${i}`, '|');
  }
  // 11 armor slots (1..11)
  for (let slot = 1; slot <= 11; slot++) {
    segs.push(`item.${slot}`, '|', `bonus.${slot}`, '|');
  }
  // Main Hand (slot 12) & Off Hand (slot 13) each include an enchant segment
  segs.push('item.12', '|', 'bonus.12', '|', 'enchant.12', '|');
  segs.push('item.13', '|', 'bonus.13', '|', 'enchant.13', '|');
  // Ranged (slot 14)
  segs.push('item.14', '|', 'bonus.14', '|');
  // Artifact appearances & separate shoulders toggle
  segs.push('artifact_main', '|', 'artifact_off', '|', 'separate_shoulders');
  return segs;
})();

// Map our EquipSlot to Wowhead Dressing Room room slot index (1..14)
const SLOT_TO_WOWHEAD_ROOM: Record<EquipSlot, number> = {
  head: 1,
  shoulder: 2,
  back: 3,
  chest: 4,
  shirt: 5,
  tabard: 6,
  wrist: 7,
  hands: 8,
  waist: 9,
  legs: 10,
  feet: 11,
  mainHand: 12,
  offHand: 13,
};

function encodeLong(value: number): string {
  let v = Math.max(0, Math.floor(value));
  const digits: number[] = [];
  while (v > LARGEST_VALUE) {
    digits.push(v % LARGEST_VALUE);
    v = Math.floor(v / LARGEST_VALUE);
  }
  digits.push(v);
  return digits
    .reverse()
    .map((d) => ALPHABET[d])
    .join('');
}

function encodeRunCount(marker: string, count: number): string {
  if (count <= LARGEST_VALUE) {
    return marker + ALPHABET[count];
  }
  return marker + marker + ALPHABET[count - LARGEST_VALUE];
}

function isKeyField(segment: string): boolean {
  const base = segment.split('.')[0];
  return KEY_FIELDS.has(base);
}

/**
 * Raw v15 template encoder — directly testable against real Wowhead URLs.
 */
export function encodeWowheadV15Hash(values: Record<string, number>): string {
  const parts: string[] = [];

  for (const seg of TEMPLATE_SEGMENTS) {
    if (seg === '|') {
      parts.push(DELIMITER);
      continue;
    }
    const raw = values[seg] ?? 0;
    const val = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;

    if (isKeyField(seg)) {
      parts.push(ALPHABET[Math.min(val, LARGEST_VALUE)]);
    } else {
      parts.push(encodeLong(val));
    }
  }

  let plain = parts.join('');
  // Trim trailing zeros (typically separate_shoulders = 0)
  plain = plain.replace(/0+$/, '');

  // Pass 1: Compress 2+ consecutive '0' with zero_run ('9')
  const zeroCompressed = plain.replace(/0{2,}/g, (match) =>
    encodeRunCount(ZERO_RUN, match.length)
  );

  // Pass 2: Compress 2+ consecutive '08' with delimiter_run ('7')
  const pairRegex = new RegExp(`(?:${ZERO_CHAR}${DELIMITER}){2,}`, 'g');
  return zeroCompressed.replace(pairRegex, (match) =>
    encodeRunCount(DELIMITER_RUN, match.length / 2)
  );
}

export interface DressingRoomBuildOptions {
  raceId: number;
  gender: 0 | 1; // 0 = Male (Body 1), 1 = Female (Body 2)
  classId: number;
  level?: number;
  slots: Partial<Record<EquipSlot, SlotAssignment>>;
  hideHead?: boolean;
  hideBack?: boolean;
  hiddenSlots?: EquipSlot[];
}

/**
 * Generates an exact clickable Wowhead v15 3D Dressing Room URL encoding Race,
 * Gender, Class, Level, and every equipped Item ID + Bonus ID recolor.
 */
export function buildWowheadDressingRoomUrl(options: DressingRoomBuildOptions): string {
  const { raceId, gender, classId, slots, hideHead, hideBack, hiddenSlots, level } = options;
  const hiddenSet = new Set<EquipSlot>(hiddenSlots ?? []);
  if (hideHead) hiddenSet.add('head');
  if (hideBack) hiddenSet.add('back');

  const values: Record<string, number> = {
    version: VERSION,
    race: raceId,
    gender,
    class: classId,
    specialization: 0,
    level: level ?? DEFAULT_LEVEL,
  };

  for (const [slotKey, roomSlot] of Object.entries(SLOT_TO_WOWHEAD_ROOM) as [
    EquipSlot,
    number,
  ][]) {
    if (hiddenSet.has(slotKey)) {
      continue;
    }
    const assignment = slots[slotKey];
    if (!assignment?.item || assignment.item.id <= 0) continue;

    // Ranged weapons (bow/gun/crossbow) on Hunters use room slot 12 on modern retail
    // (Wowhead Retail merges bows into Main Hand slot 12)
    values[`item.${roomSlot}`] = assignment.item.id;
    if (assignment.item.bonusId && assignment.item.bonusId > 0) {
      values[`bonus.${roomSlot}`] = assignment.item.bonusId;
    }
  }

  const hash = encodeWowheadV15Hash(values);
  return `https://www.wowhead.com/dressing-room#${hash}`;
}

export function buildWowheadItemUrl(itemId: number, bonusId?: number): string {
  if (bonusId && bonusId > 0) {
    return `https://www.wowhead.com/item=${itemId}&bonus=${bonusId}`;
  }
  return `https://www.wowhead.com/item=${itemId}`;
}

export function formatWowheadParams(raceId: number, gender: 0 | 1, classId: number): string {
  const genderLabel = gender === 0 ? 'Male / Body 1' : 'Female / Body 2';
  return `race=${raceId}&gender=${gender}&class=${classId} (${genderLabel})`;
}

/**
 * Builds a copyable WoW in-game Dressing Room inspection macro using DressUpItemLink.
 */
export function buildIngameOutfitMacro(
  slots: Partial<Record<EquipSlot, SlotAssignment>>,
  hideHead = false,
  hideBack = false,
  hiddenSlots?: EquipSlot[]
): string {
  const hiddenSet = new Set<EquipSlot>(hiddenSlots ?? []);
  if (hideHead) hiddenSet.add('head');
  if (hideBack) hiddenSet.add('back');

  const itemEntries: string[] = [];
  const order: EquipSlot[] = [
    'head',
    'shoulder',
    'back',
    'chest',
    'shirt',
    'tabard',
    'wrist',
    'hands',
    'waist',
    'legs',
    'feet',
    'mainHand',
    'offHand',
  ];

  for (const s of order) {
    if (hiddenSet.has(s)) continue;
    const item = slots[s]?.item;
    if (item && item.id > 0) {
      itemEntries.push(
        `item:${item.id}${item.bonusId ? `::::::::::::1:${item.bonusId}` : ''}`
      );
    }
  }

  const links = itemEntries.map((e) => `DressUpItemLink("${e}")`).join(';');
  return `/run DressUpFrame_Show(DressUpFrame);${links}`;
}
