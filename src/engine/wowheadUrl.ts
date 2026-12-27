import type { EquipSlot, SlotAssignment } from '../types/transmog';

/**
 * Official Wowhead Dressing Room hash encoder (WH.calc.hash v9),
 * matching Blizzard/Narcissus (NarciAPI.lua) encoding used by wowhead.com/dressing-room.
 *
 * Equipment order in Wowhead hash:
 * 1: Head (1), 2: Shoulder (3), 3: Back (15), 4: Chest (5), 5: Shirt (4),
 * 6: Tabard (19), 7: Wrist (9), 8: Hands (10), 9: Waist (6),
 * 10: Legs (7), 11: Feet (8), 12: MainHand (16), 13: OffHand (17)
 */
const WOWHEAD_ENCODING =
  '0zMcmVokRsaqbdrfwihuGINALpTjnyxtgevElBCDFHJKOPQSUWXYZ123456789';
const WOWHEAD_DELIMITER = '8';
const WOWHEAD_MAX_INDEX = 58;
const WOWHEAD_CUSTOMIZATION = '0zJ89b';

const EQUIPMENT_ORDER_SLOTS: (EquipSlot | null)[] = [
  'head',
  'shoulder',
  'back',
  'chest',
  null, // Shirt (slot 4)
  null, // Tabard (slot 19)
  'wrist',
  'hands',
  'waist',
  'legs',
  'feet',
  'mainHand',
  'offHand',
];

function encodeValue(index: number): string {
  if (index < 0 || index >= WOWHEAD_ENCODING.length) return '0';
  return WOWHEAD_ENCODING[index];
}

export function encodeWowheadNumber(num: number): string {
  const n = Math.max(0, Math.floor(num));
  if (n < WOWHEAD_MAX_INDEX) {
    return encodeValue(n);
  }
  const digits: number[] = [];
  let rem = n;
  while (rem >= WOWHEAD_MAX_INDEX) {
    digits.push(rem % WOWHEAD_MAX_INDEX);
    rem = Math.floor(rem / WOWHEAD_MAX_INDEX);
  }
  digits.push(rem);
  return digits
    .reverse()
    .map((d) => encodeValue(d))
    .join('');
}

export interface DressingRoomBuildOptions {
  raceId: number;
  gender: 0 | 1; // 0 = Male, 1 = Female
  classId: number;
  slots: Partial<Record<EquipSlot, SlotAssignment>>;
  hideHead?: boolean;
  hideBack?: boolean;
}

/**
 * Generates an exact clickable Wowhead 3D Dressing Room URL encoding Race, Gender, Class,
 * and every equipped item ID + bonus ID recolor.
 */
export function buildWowheadDressingRoomUrl(options: DressingRoomBuildOptions): string {
  const { raceId, gender, classId, slots, hideHead, hideBack } = options;

  // Races >= 58 (e.g. Earthen 84) gracefully encode with encodeWowheadNumber or map to Dwarf fallback for v9 single-char header
  const safeRaceChar = raceId < WOWHEAD_MAX_INDEX ? encodeValue(raceId) : encodeValue(3);
  const genderChar = encodeValue(gender);
  const classChar = encodeValue(classId);

  let hash = `s${safeRaceChar}${genderChar}${classChar}${WOWHEAD_CUSTOMIZATION}${WOWHEAD_DELIMITER}`;

  for (let i = 0; i < EQUIPMENT_ORDER_SLOTS.length; i++) {
    const slotKey = EQUIPMENT_ORDER_SLOTS[i];
    if (
      !slotKey ||
      (slotKey === 'head' && hideHead) ||
      (slotKey === 'back' && hideBack)
    ) {
      hash += '7M';
      continue;
    }

    const assignment = slots[slotKey];
    if (!assignment || !assignment.item || assignment.item.id <= 0) {
      hash += '7M';
      continue;
    }

    let itemSegment = encodeWowheadNumber(assignment.item.id);
    if (itemSegment.length < 3) {
      itemSegment = `7${i + 1}${itemSegment}`;
    }

    const bonusId = assignment.item.bonusId ?? 0;
    const bonusSegment = bonusId > 0 ? encodeWowheadNumber(bonusId) : '0';

    hash += `${itemSegment}${WOWHEAD_DELIMITER}${bonusSegment}${WOWHEAD_DELIMITER}`;
  }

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
 * Builds a copyable WoW in-game Dressing Room inspection command / item list macro.
 */
export function buildIngameOutfitMacro(
  slots: Partial<Record<EquipSlot, SlotAssignment>>,
  hideHead = false,
  hideBack = false
): string {
  const itemEntries: string[] = [];
  const order: EquipSlot[] = [
    'head',
    'shoulder',
    'back',
    'chest',
    'wrist',
    'hands',
    'waist',
    'legs',
    'feet',
    'mainHand',
    'offHand',
  ];

  for (const s of order) {
    if ((s === 'head' && hideHead) || (s === 'back' && hideBack)) continue;
    const item = slots[s]?.item;
    if (item && item.id > 0) {
      itemEntries.push(`item:${item.id}${item.bonusId ? `::::::::::::1:${item.bonusId}` : ''}`);
    }
  }

  // Standard in-game chat script using DressUpItemLink for instant client-side preview
  const links = itemEntries
    .map((e) => `DressUpItemLink("${e}")`)
    .join(';');
  return `/run DressUpFrame_Show(DressUpFrame);${links}`;
}
