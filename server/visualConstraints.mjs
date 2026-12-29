/**
 * Unified CIELAB Color Target & Visual Constraint Engine.
 * Shared by server/index.mjs (shortlister + Coherence Auditor) and scripts/eval-forge.mjs (automated grader).
 */

export const NEUTRAL_COLOR_FAMILIES = new Set([
  'obsidian',
  'steel',
  'silver',
  'bronze',
  'charcoal',
  'black',
  'white',
  'grey',
  'gray',
]);

export const COLOR_TARGETS = {
  obsidian: {
    label: 'black / obsidian',
    promptRx: /\b(black|jet[\s-]?black|pitch[\s-]?black|all[\s-]?black|ebony|obsidian|charcoal|onyx)\b/i,
    domRx: /\b(black|jet|charcoal|ebony|obsidian|onyx|pitch|soot|dark\s+gr[ae]y|gunmetal)\b/i,
    labMatch: (L, _a, _b, chroma) => {
      if (L <= 20 && chroma <= 9.0) return 'strong';
      if (L <= 27 && chroma <= 11.5) return 'soft';
      if (L > 36 || chroma > 14.0) return 'mismatch';
      return 'neutral';
    },
  },
  silver: {
    label: 'white / silver',
    promptRx: /\b(white|all[\s-]?white|pure[\s-]?white|ivory|snow|pearl|silver|platinum|alabaster)\b/i,
    domRx: /\b(white|ivory|snow|pearl|cream|silver|platinum|pale\s+gr[ae]y|light\s+gr[ae]y|alabaster)\b/i,
    labMatch: (L, _a, _b, chroma) => {
      if (L >= 38 && chroma <= 11.5) return 'strong';
      if (L >= 28 && chroma <= 13.5) return 'soft';
      if (L < 19 || chroma > 17.0) return 'mismatch';
      return 'neutral';
    },
  },
  steel: {
    label: 'steel / iron grey',
    promptRx: /\b(steel|iron|grey|gray|slate|pewter|gunmetal)\b/i,
    domRx: /\b(steel|iron|grey|gray|slate|pewter|gunmetal|silver)\b/i,
    labMatch: (L, _a, _b, chroma) => {
      if (L >= 20 && L <= 54 && chroma <= 9.5) return 'strong';
      if (L >= 15 && L <= 62 && chroma <= 12.5) return 'soft';
      if (chroma > 16.0) return 'mismatch';
      return 'neutral';
    },
  },
  crimson: {
    label: 'crimson / red',
    promptRx: /\b(crimson|red|scarlet|maroon|burgundy|ruby|blood[\s-]?red)\b/i,
    domRx: /\b(crimson|red|scarlet|maroon|burgundy|ruby|wine|garnet)\b/i,
    labMatch: (_L, a, b) => {
      if (a >= 10 && b >= -6 && b <= 24) return 'strong';
      if (a >= 5 && b >= -8) return 'soft';
      if (a < 1) return 'mismatch';
      return 'neutral';
    },
  },
  flame: {
    label: 'orange / flame',
    promptRx: /\b(orange|ember|flame|amber|fiery|burnt[\s-]?orange)\b/i,
    domRx: /\b(orange|ember|flame|amber|fiery|rust|copper)\b/i,
    labMatch: (_L, a, b) => {
      if (a >= 8 && b >= 14) return 'strong';
      if (a >= 4 && b >= 9) return 'soft';
      if (b < 4 || a < 0) return 'mismatch';
      return 'neutral';
    },
  },
  gold: {
    label: 'gold / yellow',
    promptRx: /\b(gold|golden|yellow|gilded)\b/i,
    domRx: /\b(gold|golden|yellow|gilded|brass|ochre|mustard)\b/i,
    labMatch: (L, a, b) => {
      if (b >= 14 && a >= -4 && a <= 16 && L >= 24) return 'strong';
      if (b >= 9 && a >= -6 && a <= 18) return 'soft';
      if (b < 3) return 'mismatch';
      return 'neutral';
    },
  },
  bronze: {
    label: 'brown / bronze',
    promptRx: /\b(brown|bronze|copper|leather[\s-]?brown|tan|chestnut|earthy|earth[\s-]?tone)\b/i,
    domRx: /\b(brown|bronze|copper|tan|chestnut|leather|umber|khaki|ochre|rust)\b/i,
    labMatch: (L, a, b) => {
      if (a >= 2 && a <= 16 && b >= 6 && b <= 26 && L <= 48) return 'strong';
      if (a >= 0 && b >= 4 && L <= 56) return 'soft';
      if (b < -2 || a < -4) return 'mismatch';
      return 'neutral';
    },
  },
  emerald: {
    label: 'green / emerald',
    promptRx: /\b(green|emerald|fel|jade|olive|moss|forest[\s-]?green)\b/i,
    domRx: /\b(green|emerald|fel|jade|olive|moss|forest|lime|sage)\b/i,
    labMatch: (_L, a, b) => {
      if (a <= -6 && b >= 2) return 'strong';
      if (a <= -2 && b >= -4) return 'soft';
      if (a > 4) return 'mismatch';
      return 'neutral';
    },
  },
  teal: {
    label: 'teal / cyan',
    promptRx: /\b(teal|cyan|turquoise|aqua|seafoam)\b/i,
    domRx: /\b(teal|cyan|turquoise|aqua|seafoam|verdigris)\b/i,
    labMatch: (_L, a, b) => {
      if (a <= -4 && b <= 4) return 'strong';
      if (a <= -1 && b <= 8) return 'soft';
      if (a > 5 || b > 14) return 'mismatch';
      return 'neutral';
    },
  },
  cobalt: {
    label: 'blue / cobalt',
    promptRx: /\b(blue|cobalt|navy|sapphire|azure|royal[\s-]?blue|frost[\s-]?blue|ice[\s-]?blue)\b/i,
    domRx: /\b(blue|cobalt|navy|sapphire|azure|indigo|slate[\s-]?blue|frost)\b/i,
    labMatch: (_L, _a, b) => {
      if (b <= -8) return 'strong';
      if (b <= -3) return 'soft';
      if (b > 5) return 'mismatch';
      return 'neutral';
    },
  },
  violet: {
    label: 'purple / violet',
    promptRx: /\b(purple|violet|magenta|amethyst|lavender|void[\s-]?purple|plum)\b/i,
    domRx: /\b(purple|violet|magenta|amethyst|lavender|plum|indigo|lilac)\b/i,
    labMatch: (_L, a, b) => {
      if (a >= 6 && b <= -4) return 'strong';
      if (a >= 3 && b <= 2) return 'soft';
      if (b > 10 || a < -2) return 'mismatch';
      return 'neutral';
    },
  },
};

export const COLOR_ENTRIES = Object.entries(COLOR_TARGETS);

const WEAPON_SUBTYPE_PATTERNS = [
  ['2h-sword', /\b(2h[\s-]?sword|two[\s-]?handed\s+sword|greatsword|claymore|bastard\s+sword)\b/i],
  ['1h-sword', /\b(1h[\s-]?sword|one[\s-]?handed\s+sword|shortsword|rapier|scimitar|cutlass|saber)\b/i],
  ['2h-axe', /\b(2h[\s-]?axe|two[\s-]?handed\s+axe|greataxe|battleaxe)\b/i],
  ['1h-axe', /\b(1h[\s-]?axe|one[\s-]?handed\s+axe|hatchet|handaxe)\b/i],
  ['2h-mace', /\b(2h[\s-]?mace|two[\s-]?handed\s+(mace|hammer)|warhammer|maul|greatmace)\b/i],
  ['1h-mace', /\b(1h[\s-]?mace|one[\s-]?handed\s+(mace|hammer)|scepter|flail)\b/i],
  ['polearm', /\b(polearm|spear|halberd|glaive|lance|pike|scythe|trident)\b/i],
  ['staff', /\b(staff|staves|greatstaff)\b/i],
  ['dagger', /\b(dagger|daggers|dirk|stiletto|knife|knives)\b/i],
  ['fist', /\b(fist\s+weapon|claw|claws|knuckle)\b/i],
  ['bow', /\b(bow|longbow|shortbow)\b/i],
  ['crossbow', /\b(crossbow)\b/i],
  ['gun', /\b(gun|rifle|blunderbuss|musket|shotgun)\b/i],
  ['warglaive', /\b(warglaive|warglaives)\b/i],
  ['shield', /\b(shield|bulwark|buckler|aegis)\b/i],
];

function extractColorsFromText(text) {
  const found = new Set();
  const forbidden = new Set();
  const raw = String(text || '');
  if (!raw.trim()) return { found, forbidden };

  for (const [fam, cfg] of COLOR_ENTRIES) {
    // Check explicit negation before color word (e.g. "no purple", "avoid gold", "without red")
    const negRx = new RegExp(
      `\\b(?:no|zero|without|avoid|not|never)\\s+(?:any\\s+|bright\\s+|vivid\\s+)?(?:${cfg.promptRx.source.slice(2, -2)})\\b`,
      'i'
    );
    if (negRx.test(raw)) {
      forbidden.add(fam);
    } else if (cfg.promptRx.test(raw)) {
      found.add(fam);
    }
  }
  return { found, forbidden };
}

export function extractVisualConstraints(promptText = '', refinementText = '', stage1 = {}) {
  const promptStr = String(promptText || '');
  const refStr = String(refinementText || '');
  const combined = `${promptStr} ${refStr}`.trim();
  const brief = stage1?.artDirectionBrief || {};

  const refC = extractColorsFromText(refStr);
  const promptC = extractColorsFromText(promptStr);
  const stage1C = extractColorsFromText(
    [
      ...(Array.isArray(stage1?.colorKeywords) ? stage1.colorKeywords : []),
      brief.baseColor || '',
    ].join(' ')
  );

  // Refinement colors take override priority over prompt colors (e.g. "Use black. none of the pieces are actually black.")
  const requestedColors =
    refC.found.size > 0
      ? refC.found
      : promptC.found.size > 0
        ? promptC.found
        : stage1C.found;

  const forbiddenColors = new Set([...promptC.forbidden, ...refC.forbidden]);
  for (const fc of Array.isArray(brief.forbiddenColors) ? brief.forbiddenColors : []) {
    const sub = extractColorsFromText(fc);
    for (const f of sub.found) {
      if (!requestedColors.has(f)) forbiddenColors.add(f);
    }
  }
  // Never mark a requested color as forbidden
  for (const rc of requestedColors) forbiddenColors.delete(rc);

  const forbidPlate =
    /\b(zero|no|without|avoid|not)\s+(heavy\s+|bulky\s+)?plate\b/i.test(combined);
  const preferClothOrLeather =
    forbidPlate ||
    /\b(cloth[\s-]?look|leather[\s-]?look|civilian|casual|simple\s+clothes|streetwear|rogue[\s-]?like|ranger[\s-]?like)\b/i.test(
      combined
    );
  const preferHeavyPlate =
    !forbidPlate &&
    /\b(heavy\s+plate|full\s+plate|juggernaut|armored\s+tank|bulky\s+plate)\b/i.test(combined);

  const forbidBulky =
    /\b(zero|no|not|without|avoid)\s+(anything\s+)?bulky\b|\bnot\s+bulky\b|\bsleek\b|\bminimal(?:ist)?\b|\bslim\b|\bsimple\b|\bunderstated\b/i.test(
      combined
    );
  const preferBulky =
    !forbidBulky && /\b(bulky|massive|oversized|hulking|colossal|juggernaut)\b/i.test(combined);

  const forbidGlow =
    /\b(no|zero|without|avoid|non)\s*[\s-]?(glow|glowing|neon|flashy|magic|magical|particles|fx)\b|\blow[\s-]?fantasy\b|\bgrounded\b|\bmundane\b|\bpractical\b/i.test(
      combined
    ) ||
    Boolean(stage1?.preferMinimalGlow) ||
    stage1?.glowLevel === 'none';

  const preferGlow =
    !forbidGlow && /\b(glowing|radiant|luminous|bright\s+glow|neon|ethereal|celestial)\b/i.test(combined);

  const preferPlain =
    /\b(simple|plain|utilitarian|minimalist|humble|civilian|rugged|practical|peasant|traveler)\b/i.test(
      combined
    );
  const preferOrnate =
    !preferPlain && /\b(ornate|royal|regal|ceremonial|imperial|elaborate|gilded|grand)\b/i.test(combined);

  const forbidSkulls = /\b(no|zero|without|avoid)\s+(skulls?|bones?|spikes?|horns?)\b/i.test(combined);

  const forbidRobe =
    Boolean(stage1?.avoidRobeOrKilt) ||
    /\b(no|zero|without|avoid)\s+(robes?|kilts?|skirts?|dresses?)\b|\bsimple\s+boots\s+and\s+pants\b|\bpants\b/i.test(
      combined
    );
  const preferRobe =
    !forbidRobe &&
    (Boolean(stage1?.preferRobeOrKilt) || /\b(robes?|vestments?|longcoat|trench\s*coat)\b/i.test(combined));

  const preferredWeaponSubtypes = new Set(
    Array.isArray(stage1?.preferredWeaponSubtypes) ? stage1.preferredWeaponSubtypes : []
  );
  for (const [sub, rx] of WEAPON_SUBTYPE_PATTERNS) {
    if (rx.test(combined)) preferredWeaponSubtypes.add(sub);
  }

  const hiddenSlots = new Set(Array.isArray(stage1?.hiddenSlots) ? stage1.hiddenSlots : []);
  if (/\b(no|hide|without)\s+(helm|helmet|hat|headpiece)\b/i.test(combined)) hiddenSlots.add('head');
  if (/\b(no|hide|without)\s+(cloak|cape|back)\b/i.test(combined)) hiddenSlots.add('back');
  if (/\b(no|hide|without)\s+(shoulders?|pauldrons?)\b/i.test(combined)) hiddenSlots.add('shoulder');
  if (/\b(no|hide|without)\s+(shirt|chest|tunic)\b|\bshirtless\b|\bbare[\s-]?chest/i.test(combined)) {
    hiddenSlots.add('shirt');
    if (/\b(no|hide|without)\s+(shirt|chest|tunic)\b|\bshirtless\b|\bbare[\s-]?chest/i.test(combined)) {
      hiddenSlots.add('chest');
    }
  }
  if (/\b(no|hide|without)\s+(belt|waist)\b/i.test(combined)) hiddenSlots.add('waist');
  if (/\b(no|hide|without)\s+(gloves?|gauntlets?|hands?)\b/i.test(combined)) hiddenSlots.add('hands');

  return {
    requestedColors,
    forbiddenColors,
    wantsTrueBlack: requestedColors.has('obsidian'),
    forbidPlate,
    preferClothOrLeather,
    preferHeavyPlate,
    forbidBulky,
    preferBulky,
    forbidGlow,
    preferGlow,
    preferPlain,
    preferOrnate,
    forbidSkulls,
    forbidRobe,
    preferRobe,
    preferredWeaponSubtypes: Array.from(preferredWeaponSubtypes),
    hiddenSlots,
  };
}

export function getPrimaryLab(item) {
  const v = item?.visual || {};
  if (Array.isArray(v.palette3d) && v.palette3d.length > 0 && Array.isArray(v.palette3d[0]) && v.palette3d[0].length >= 3) {
    return v.palette3d[0];
  }
  if (Array.isArray(v.lab3d) && v.lab3d.length === 3) {
    return v.lab3d;
  }
  return null;
}

/**
 * Checks whether an item visually satisfies a target color family using
 * 3D CIELAB pixels + RichVisual dominantColors[0] + colorFamily.
 * Returns 'strong' | 'soft' | 'mismatch' | 'neutral'.
 */
export function matchItemToColorFamily(item, targetFamily) {
  const cfg = COLOR_TARGETS[targetFamily];
  if (!cfg) return 'neutral';
  const v = item?.visual || {};
  const rv = item?.richVisual || {};
  const fam = String(v.colorFamily || '').toLowerCase();
  const domArr = Array.isArray(rv.dominantColors) ? rv.dominantColors : [];
  const dom0 = String(domArr[0] || '').toLowerCase();
  const domAll = domArr.join(' ').toLowerCase();

  const lab = getPrimaryLab(item);
  const L = lab ? lab[0] : null;
  const a = lab ? lab[1] : null;
  const b = lab ? lab[2] : null;
  const chroma = lab ? Math.hypot(a, b) : null;

  const labStatus = lab ? cfg.labMatch(L, a, b, chroma) : 'neutral';
  const dom0Match = cfg.domRx.test(dom0);
  const domAnyMatch = cfg.domRx.test(domAll);
  const famMatch = fam === targetFamily;

  // For true black/white, CIELAB lightness + chroma is ground truth (prevents light grey/brown from passing as black)
  if (targetFamily === 'obsidian' || targetFamily === 'silver') {
    if (labStatus === 'strong' && (dom0Match || famMatch || !dom0)) return 'strong';
    if (labStatus === 'strong') return 'soft';
    if (labStatus === 'soft' && (dom0Match || famMatch)) return 'strong';
    if (labStatus === 'soft' && domAnyMatch) return 'soft';
    if (labStatus === 'mismatch') return 'mismatch';
    if (dom0Match && famMatch) return 'soft';
    return 'mismatch';
  }

  // Chromatic colors (crimson, cobalt, emerald, violet, gold, flame, teal, bronze)
  if ((labStatus === 'strong' && (dom0Match || famMatch)) || (dom0Match && famMatch && labStatus !== 'mismatch')) {
    return 'strong';
  }
  if (dom0Match || famMatch || (labStatus === 'strong' && domAnyMatch)) {
    return 'soft';
  }
  if (domAnyMatch && labStatus !== 'mismatch') {
    return 'soft';
  }
  if (labStatus === 'mismatch' && !domAnyMatch && !famMatch) {
    return 'mismatch';
  }
  return 'neutral';
}

/**
 * Generalized scoring delta for an item against all extracted visual constraints.
 * Replaces one-off color/material/bulk hacks with uniform perceptual CIELAB + RichVisual scoring.
 */
export function scoreItemVisualConstraints(item, constraints) {
  if (!constraints) return 0;
  const v = item?.visual || {};
  const rv = item?.richVisual || {};
  const isWeapon = item.slot === 'mainHand' || item.slot === 'offHand';
  const scale = isWeapon ? 0.55 : 1.0;
  let score = 0;

  // 1. Requested colors (CIELAB + dominantColors[0] + colorFamily across ALL 11 color families)
  if (constraints.requestedColors && constraints.requestedColors.size > 0) {
    let bestMatch = 'mismatch';
    for (const targetFam of constraints.requestedColors) {
      const m = matchItemToColorFamily(item, targetFam);
      if (m === 'strong') {
        bestMatch = 'strong';
        break;
      }
      if (m === 'soft' && bestMatch !== 'strong') bestMatch = 'soft';
      else if (m === 'neutral' && bestMatch === 'mismatch') bestMatch = 'neutral';
    }

    const fam = String(v.colorFamily || '').toLowerCase();
    if (bestMatch === 'strong') {
      score += Math.round(92 * scale);
    } else if (bestMatch === 'soft') {
      score += Math.round(44 * scale);
    } else if (bestMatch === 'neutral') {
      // Allow neutral metals/darks gently unless the user specifically asked for pure black or pure white
      const strictAchromatic =
        (constraints.requestedColors.size === 1 &&
          (constraints.requestedColors.has('obsidian') || constraints.requestedColors.has('silver')));
      if (strictAchromatic) {
        score -= Math.round(48 * scale);
      } else if (fam && NEUTRAL_COLOR_FAMILIES.has(fam)) {
        score += Math.round(8 * scale);
      } else {
        score -= Math.round(32 * scale);
      }
    } else {
      // Hard penalty for mismatching the requested color!
      score -= Math.round(88 * scale);
    }
  }

  // 2. Forbidden colors
  if (constraints.forbiddenColors && constraints.forbiddenColors.size > 0) {
    for (const forbidFam of constraints.forbiddenColors) {
      const m = matchItemToColorFamily(item, forbidFam);
      if (m === 'strong') score -= Math.round(95 * scale);
      else if (m === 'soft') score -= Math.round(52 * scale);
    }
  }

  // 3. Material weight, bulkiness, glow, ornateness, robes, skulls (armor slots)
  if (!isWeapon) {
    const weightStr = String(rv.readsAsWeight || '').toLowerCase();
    const bulk = String(rv.bulkiness || v.bulkiness || '').toLowerCase();
    const ornate = String(rv.ornateness || '').toLowerCase();
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();

    if (constraints.forbidPlate) {
      if (weightStr.includes('plate')) score -= 110;
      else if (weightStr.includes('cloth') || weightStr.includes('leather') || weightStr.includes('fabric')) {
        score += 32;
      }
    } else if (constraints.preferClothOrLeather) {
      if (weightStr.includes('cloth') || weightStr.includes('leather') || weightStr.includes('fabric')) {
        score += 24;
      } else if (weightStr.includes('plate')) {
        score -= 48;
      }
    } else if (constraints.preferHeavyPlate) {
      if (weightStr.includes('plate')) score += 28;
      else if (weightStr.includes('cloth')) score -= 35;
    }

    if (constraints.forbidBulky) {
      if (bulk === 'oversized') score -= 72;
      else if (bulk === 'bulky') score -= 58;
      else if (bulk === 'minimal') score += 26;
    } else if (constraints.preferBulky) {
      if (bulk === 'bulky' || bulk === 'oversized') score += 24;
      else if (bulk === 'minimal') score -= 18;
    }

    if (constraints.preferPlain) {
      if (ornate.includes('plain')) score += 26;
      else if (ornate.includes('extreme')) score -= 64;
      else if (ornate.includes('ornate')) score -= 24;
    } else if (constraints.preferOrnate) {
      if (ornate.includes('ornate')) score += 22;
      else if (ornate.includes('plain')) score -= 18;
    }

    if (constraints.forbidGlow) {
      if (glow === 'none') score += 16;
      else if (glow === 'subtle') score -= 24;
      else if (glow === 'heavy') score -= 75;
    } else if (constraints.preferGlow) {
      if (glow === 'heavy' || glow === 'subtle') score += 20;
    }

    if (
      constraints.forbidRobe &&
      (v.isRobe || item.inventoryType === 20 || /\b(robe|kilt|skirt)\b/i.test(rv.coverage || ''))
    ) {
      score -= 95;
    } else if (constraints.preferRobe && item.slot === 'chest' && (v.isRobe || item.inventoryType === 20)) {
      score += 30;
    }
  } else {
    // Weapon glow/ornateness constraints
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    const ornate = String(rv.ornateness || '').toLowerCase();
    if (constraints.forbidGlow && glow === 'heavy') score -= 45;
    if (constraints.preferPlain && ornate.includes('plain')) score += 20;
    if (constraints.preferPlain && ornate.includes('extreme')) score -= 42;
  }

  if (constraints.forbidSkulls) {
    const detailHay = `${item.name || ''} ${rv.visualSummary || ''} ${(rv.notableDetails || []).join(' ')}`.toLowerCase();
    if (/\b(skull|skulls|bone|bones|ribcage|horned|spiked)\b/i.test(detailHay)) {
      score -= 80;
    }
  }

  return score;
}

const ARMOR_SLOTS = new Set(['head', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist', 'legs', 'feet']);

/**
 * Hard constraint violation check used by BOTH auditAndRepairCoherence (runtime auto-repair)
 * and scripts/eval-forge.mjs (automated test grader).
 * Returns a human-readable violation string, or null if compliant.
 */
export function checkHardConstraintViolation(item, slot, constraints) {
  if (!item || !constraints) return null;
  const v = item.visual || {};
  const rv = item.richVisual || {};
  const isArmor = ARMOR_SLOTS.has(slot);

  if (isArmor && constraints.requestedColors && constraints.requestedColors.size > 0) {
    let anyPass = false;
    for (const targetFam of constraints.requestedColors) {
      const m = matchItemToColorFamily(item, targetFam);
      if (m === 'strong' || m === 'soft') {
        anyPass = true;
        break;
      }
      // Allow neutral pieces when the user asked for a chromatic color (e.g. "crimson" + dark iron pants)
      const strictAchromatic =
        constraints.requestedColors.size === 1 &&
        (constraints.requestedColors.has('obsidian') || constraints.requestedColors.has('silver'));
      if (!strictAchromatic && m === 'neutral' && NEUTRAL_COLOR_FAMILIES.has(String(v.colorFamily || '').toLowerCase())) {
        anyPass = true;
        break;
      }
    }
    if (!anyPass) {
      const reqList = Array.from(constraints.requestedColors).join('/');
      return `color mismatch (requested ${reqList}, got ${v.colorFamily || 'unknown'})`;
    }
  }

  if (isArmor && constraints.forbiddenColors && constraints.forbiddenColors.size > 0) {
    for (const forbidFam of constraints.forbiddenColors) {
      if (matchItemToColorFamily(item, forbidFam) === 'strong') {
        return `forbidden color (${forbidFam})`;
      }
    }
  }

  if (isArmor && constraints.forbidPlate) {
    if (String(rv.readsAsWeight || '').toLowerCase().includes('plate')) {
      return 'heavy plate armor (zero plate requested)';
    }
  }

  if (isArmor && constraints.forbidBulky) {
    const bulk = String(rv.bulkiness || v.bulkiness || '').toLowerCase();
    if (bulk === 'bulky' || bulk === 'oversized') {
      return `bulky silhouette (${bulk})`;
    }
  }

  if (isArmor && constraints.forbidGlow) {
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    if (glow === 'heavy') {
      return 'heavy glow (no glow requested)';
    }
  }

  if (
    isArmor &&
    constraints.forbidRobe &&
    (v.isRobe || item.inventoryType === 20 || /\b(robe|kilt|skirt)\b/i.test(rv.coverage || ''))
  ) {
    return 'robe/kilt (pants requested)';
  }

  if (constraints.forbidSkulls) {
    const detailHay = `${item.name || ''} ${rv.visualSummary || ''} ${(rv.notableDetails || []).join(' ')}`.toLowerCase();
    if (/\b(skull|skulls|bone|bones)\b/i.test(detailHay)) {
      return 'skull/bone motif (forbidden)';
    }
  }

  if (slot === 'mainHand' && constraints.preferredWeaponSubtypes.length > 0) {
    const mhTargets = constraints.preferredWeaponSubtypes.filter(
      (w) => !['shield', 'off-hand', 'held-in-off-hand'].includes(String(w).toLowerCase())
    );
    if (mhTargets.length > 0) {
      const sub = String(item.weaponSubtype || '').toLowerCase();
      const ok = mhTargets.some((w) => {
        const cw = String(w).toLowerCase();
        if (cw === '2h-weapon') return item.inventoryType === 17 || sub.startsWith('2h-') || ['polearm', 'staff'].includes(sub);
        return sub === cw || sub.includes(cw);
      });
      if (!ok) {
        return `weapon subtype mismatch (requested ${mhTargets.join('/')}, got ${sub || 'unknown'})`;
      }
    }
  }

  return null;
}
