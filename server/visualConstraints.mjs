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
    promptRx: /\b(white|all[\s-]?white|pure[\s-]?white|ivory|snow|pearl|silver|platinum|alabaster|shiny|polished|chrome|mirror[\s-]?finish|gleaming)\b/i,
    domRx: /\b(white|ivory|snow|pearl|cream|silver|platinum|chrome|polished|pale\s+gr[ae]y|light\s+gr[ae]y|alabaster)\b/i,
    labMatch: (L, _a, _b, chroma) => {
      if (L >= 32 && chroma <= 11.5) return 'strong';
      if (L >= 21 && chroma <= 13.0) return 'soft';
      if (L < 16 || chroma > 16.0) return 'mismatch';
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
    promptRx: /\b(orange|ember|flame|amber|fiery|fire|flaming|burning|molten|lava|magma|infernal|burnt[\s-]?orange)\b/i,
    domRx: /\b(orange|ember|flame|amber|fiery|fire|molten|lava|rust|copper)\b/i,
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
    promptRx: /\b(brown|bronze|copper|leather[\s-]?brown|tan|sand|sandy|beige|khaki|desert|chestnut|earthy|earth[\s-]?tone)\b/i,
    domRx: /\b(brown|bronze|copper|tan|sand|beige|chestnut|leather|umber|khaki|ochre|rust)\b/i,
    labMatch: (L, a, b) => {
      if (a >= 2 && a <= 16 && b >= 6 && b <= 26 && L <= 48) return 'strong';
      if (a >= 0 && b >= 4 && L <= 56) return 'soft';
      if (b < -2 || a < -4) return 'mismatch';
      return 'neutral';
    },
  },
  emerald: {
    label: 'green / emerald',
    promptRx: /\b(green|emerald|fel|jade|olive|moss|forest[\s-]?green|necrotic|plague|toxic|venom|blight)\b/i,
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

const HARMONIOUS_GLOW_NEIGHBORS = {
  cobalt: new Set(['cobalt', 'cyan', 'violet', 'silver']),
  cyan: new Set(['cyan', 'cobalt', 'emerald', 'silver']),
  crimson: new Set(['crimson', 'flame', 'gold']),
  flame: new Set(['flame', 'crimson', 'gold', 'bronze']),
  gold: new Set(['gold', 'flame', 'bronze', 'silver']),
  violet: new Set(['violet', 'cobalt', 'pink', 'crimson']),
  emerald: new Set(['emerald', 'cyan', 'gold']),
  bronze: new Set(['bronze', 'gold', 'flame']),
};

function hasClashingGlowColor(glowColorText, requestedColors) {
  if (!glowColorText || !requestedColors || requestedColors.size === 0) return false;
  const glowFams = extractColorsFromText(glowColorText).found;
  if (glowFams.size === 0) return false;
  for (const gf of glowFams) {
    if (NEUTRAL_COLOR_FAMILIES.has(gf) || gf === 'gold') continue;
    let allowed = false;
    for (const rc of requestedColors) {
      if (rc === gf || HARMONIOUS_GLOW_NEIGHBORS[rc]?.has(gf)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) return true;
  }
  return false;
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

  // Slot-scoped color phrases (e.g. "black cloak", "fiery weapon", "red hood", "brown gloves")
  // Prevent a color assigned ONLY to cloak/weapon from bleeding onto the rest of the armor!
  const SLOT_COLOR_NOUNS = [
    ['back', /\b(cloak|cape|shroud|drape)\b/i],
    ['mainHand', /\b(weapon|weapons|sword|greatsword|axe|greataxe|mace|hammer|staff|stave|bow|longbow|crossbow|gun|dagger|daggers|blade|polearm|spear|warglaive)\b/i],
    ['offHand', /\b(shield|buckler|bulwark|aegis|off[\s-]?hand|tome)\b/i],
    ['head', /\b(helm|helmet|hood|cowl|hat|crown|circlet|mask)\b/i],
    ['hands', /\b(gloves?|gauntlets?|handguards?)\b/i],
    ['feet', /\b(boots?|sabatons?|treads?|slippers?)\b/i],
    ['legs', /\b(pants|trousers|leggings|breeches|kilt)\b/i],
  ];
  const slotColorOverrides = {};
  let strippedPrompt = promptStr;
  for (const [slotName, nounRx] of SLOT_COLOR_NOUNS) {
    const phraseRx = new RegExp(`((?:\\b[a-z-]+\\b[\\s,]+){1,3})(${nounRx.source.slice(2, -2)})\\b`, 'gi');
    let m;
    while ((m = phraseRx.exec(promptStr)) !== null) {
      const prefix = m[1] || '';
      const subC = extractColorsFromText(prefix);
      if (subC.found.size > 0) {
        if (!slotColorOverrides[slotName]) slotColorOverrides[slotName] = new Set();
        for (const f of subC.found) slotColorOverrides[slotName].add(f);
        // Strip back/weapon-only color phrases when computing global armor colors
        if (slotName === 'back' || slotName === 'mainHand' || slotName === 'offHand') {
          strippedPrompt = strippedPrompt.replace(m[0], ' ');
        }
      }
    }
  }
  const armorOnlyPromptC = extractColorsFromText(strippedPrompt);

  // Refinement colors take override priority over prompt colors (e.g. "Use black. none of the pieces are actually black.")
  const requestedColors =
    refC.found.size > 0
      ? refC.found
      : armorOnlyPromptC.found.size > 0
        ? armorOnlyPromptC.found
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

  const allowNoveltyBack =
    /\b(wings?|totem|backpack|quiver|lantern|cape\s+wings|angel|valkyr|dragon|dracthyr|tauren|beach|tropical|sandals?)\b/i.test(
      combined
    );

  const preferClassic =
    /\b(classic|vanilla|retro|vintage|old[\s-]?school|nostalgic|tbc|burning\s+crusade|wotlk)\b/i.test(
      combined
    );

  // Primary vs Accent color roles (e.g. "black armor with gold accents" -> gold is accent, not dominant)
  const accentColors = new Set();
  const primaryOnlyColors = new Set();
  for (const [fam, cfg] of COLOR_ENTRIES) {
    if (forbiddenColors.has(fam)) continue;
    const inner = cfg.promptRx.source.slice(2, -2);
    const accentRx = new RegExp(
      `\\b(?:${inner})\\s+(?:accents?|trim|details?|detailing|highlights?|filigree|gems?)\\b|\\b(?:accents?|trim|highlights?)\\s+(?:of\\s+)?(?:${inner})\\b`,
      'i'
    );
    if (accentRx.test(combined)) {
      accentColors.add(fam);
    } else if (cfg.promptRx.test(combined)) {
      primaryOnlyColors.add(fam);
    }
  }
  for (const ac of accentColors) {
    if (!primaryOnlyColors.has(ac) && requestedColors.size > 1) {
      requestedColors.delete(ac);
    }
  }

  // Explicit excluded weapon subtypes (e.g. "no staff", "sword instead of axe")
  const excludedWeapons = new Set(
    Array.isArray(stage1?.avoidWeaponSubtypes) ? stage1.avoidWeaponSubtypes : []
  );
  const EXCLUDE_WEAPON_MAP = {
    staff: ['staff'],
    staves: ['staff'],
    dagger: ['dagger'],
    daggers: ['dagger'],
    sword: ['1h-sword', '2h-sword'],
    swords: ['1h-sword', '2h-sword'],
    axe: ['1h-axe', '2h-axe'],
    axes: ['1h-axe', '2h-axe'],
    mace: ['1h-mace', '2h-mace'],
    hammer: ['1h-mace', '2h-mace'],
    bow: ['bow'],
    crossbow: ['crossbow'],
    gun: ['gun'],
    shield: ['shield'],
    warglaive: ['warglaive'],
    fist: ['fist'],
  };
  for (const [word, subs] of Object.entries(EXCLUDE_WEAPON_MAP)) {
    const exRx = new RegExp(
      `\\b(?:no|without|avoid|not|instead\\s+of|rather\\s+than)\\s+(?:a\\s+|any\\s+)?${word}\\b`,
      'i'
    );
    if (exRx.test(combined)) {
      for (const s of subs) excludedWeapons.add(s);
    }
  }
  for (const ex of excludedWeapons) preferredWeaponSubtypes.delete(ex);

  // Slot-scoped bulk/glow rules (e.g. "no bulky shoulders" scopes bulk check to shoulder unless global bulk was also requested)
  const scopedRules = [];
  const SLOT_SCOPE_MAP = {
    shoulders: 'shoulder',
    shoulder: 'shoulder',
    pauldrons: 'shoulder',
    helm: 'head',
    helmet: 'head',
    head: 'head',
    boots: 'feet',
    feet: 'feet',
    gloves: 'hands',
    gauntlets: 'hands',
    chest: 'chest',
    cloak: 'back',
    back: 'back',
  };
  for (const [word, slotName] of Object.entries(SLOT_SCOPE_MAP)) {
    if (new RegExp(`\\b(?:no|without|avoid|not)\\s+(?:any\\s+)?(?:bulky|oversized|massive)\\s+${word}\\b`, 'i').test(combined)) {
      scopedRules.push({ slot: slotName, rule: 'bulk' });
    }
    if (new RegExp(`\\b(?:no|without|avoid|not)\\s+(?:any\\s+)?(?:glowing|glow)\\s+${word}\\b`, 'i').test(combined)) {
      scopedRules.push({ slot: slotName, rule: 'glow' });
    }
  }
  const withoutScoped = combined.replace(
    /\b(?:no|without|avoid|not)\s+(?:any\s+)?(?:bulky|oversized|massive|glowing|glow)\s+(?:shoulders?|pauldrons?|helm(?:et)?|head|boots?|feet|gloves?|gauntlets?|chest|cloak|back)\b/gi,
    ' '
  );
  const finalForbidBulky =
    scopedRules.some((r) => r.rule === 'bulk') &&
    !/\b(bulky|oversized|slim|sleek|minimal(?:ist)?|simple|understated)\b/i.test(withoutScoped)
      ? false
      : forbidBulky;
  const finalForbidGlow =
    scopedRules.some((r) => r.rule === 'glow') &&
    !/\b(glow|glowing|neon|flashy|grounded|mundane|practical)\b/i.test(withoutScoped)
      ? false
      : forbidGlow;

  return {
    requestedColors,
    slotColorOverrides,
    accentColors,
    forbiddenColors,
    wantsTrueBlack: requestedColors.has('obsidian'),
    forbidPlate,
    preferClothOrLeather,
    preferHeavyPlate,
    forbidBulky: finalForbidBulky,
    preferBulky,
    forbidGlow: finalForbidGlow,
    preferGlow,
    preferPlain,
    preferOrnate,
    forbidSkulls,
    forbidRobe,
    preferRobe,
    allowNoveltyBack,
    preferClassic,
    excludedWeapons,
    scopedRules,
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

const CHROMATIC_SECONDARY_RX =
  /\b(purple|violet|plum|magenta|lavender|green|emerald|olive|lime|fel|red|crimson|maroon|scarlet|orange|amber|fiery|gold|golden|yellow|bronze|brown|tan|rust|blue|cobalt|navy|cyan|teal|aqua)\b/i;

const NOVELTY_ITEM_RX =
  /\b(wings|totem|tropical|beads|sandals|flip-flops|slippers)\b/i;

/**
 * Checks if an item visibly contains a forbidden color ANYWHERE (dominantColors, trimAndAccents,
 * glow.color, notableDetails, visualSummary, or metalFinish for gold/bronze).
 */
export function hasForbiddenColorAnywhere(item, forbidFam) {
  const cfg = COLOR_TARGETS[forbidFam];
  if (!cfg || !item) return false;
  const v = item.visual || {};
  const rv = item.richVisual || {};
  if (String(v.colorFamily || '').toLowerCase() === forbidFam) return true;
  if (forbidFam === 'gold' && /gold|brass/i.test(String(rv.metalFinish || v.metalTrim || ''))) {
    return true;
  }
  if (forbidFam === 'bronze' && /bronze|copper/i.test(String(rv.metalFinish || v.metalTrim || ''))) {
    return true;
  }
  const fullColorText = [
    ...(Array.isArray(rv.dominantColors) ? rv.dominantColors : []),
    ...(Array.isArray(rv.trimAndAccents) ? rv.trimAndAccents : []),
    rv.glow?.color || '',
    ...(Array.isArray(rv.notableDetails) ? rv.notableDetails : []),
    rv.visualSummary || '',
  ].join(' ');
  return cfg.domRx.test(fullColorText);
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

  // For true black/white, reject chromatic or brown items (stops bronze leather or silver-lavender violet from passing!)
  if (targetFamily === 'obsidian') {
    if (fam && fam !== 'obsidian' && fam !== 'steel') return 'mismatch';
    if (labStatus === 'strong' && (dom0Match || famMatch || !dom0)) return 'strong';
    if (labStatus === 'strong') return 'soft';
    if (labStatus === 'soft' && (dom0Match || famMatch)) return 'strong';
    if (labStatus === 'soft' && domAnyMatch) return 'soft';
    if (labStatus === 'mismatch') return 'mismatch';
    if (dom0Match && famMatch) return 'soft';
    return 'mismatch';
  }
  if (targetFamily === 'silver') {
    if (fam && fam !== 'silver' && fam !== 'steel') return 'mismatch';
    if ((dom0Match || famMatch) && (chroma === null || chroma <= 13.5) && (L === null || L >= 19)) {
      return labStatus === 'strong' || dom0Match ? 'strong' : 'soft';
    }
    if (labStatus === 'strong' && !dom0) return 'strong';
    if (labStatus === 'soft' && domAnyMatch) return 'soft';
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
  const hasSlotOverride = Boolean(constraints.slotColorOverrides?.[item.slot]?.size);
  const slotRequestedColors = hasSlotOverride
    ? constraints.slotColorOverrides[item.slot]
    : constraints.requestedColors;
  const scale = isWeapon && !hasSlotOverride ? 0.65 : 1.0;
  let score = 0;

  // 1. Requested colors (CIELAB + dominantColors[0] + colorFamily across ALL 11 color families)
  if (slotRequestedColors && slotRequestedColors.size > 0) {
    let bestMatch = 'mismatch';
    for (const targetFam of slotRequestedColors) {
      const m = matchItemToColorFamily(item, targetFam);
      if (m === 'strong') {
        bestMatch = 'strong';
        break;
      }
      if (m === 'soft' && bestMatch !== 'strong') bestMatch = 'soft';
      else if (m === 'neutral' && bestMatch === 'mismatch') bestMatch = 'neutral';
    }

    const fam = String(v.colorFamily || '').toLowerCase();
    const strictAchromatic =
      slotRequestedColors.size === 1 &&
      (slotRequestedColors.has('obsidian') || slotRequestedColors.has('silver'));

    if (bestMatch === 'strong') {
      score += Math.round(92 * scale);
    } else if (bestMatch === 'soft') {
      score += Math.round(44 * scale);
    } else if (bestMatch === 'neutral') {
      if (strictAchromatic) {
        score -= Math.round(48 * scale);
      } else if (fam && NEUTRAL_COLOR_FAMILIES.has(fam)) {
        score += Math.round(8 * scale);
      } else {
        score -= Math.round(32 * scale);
      }
    } else {
      score -= Math.round(88 * scale);
    }

    // Monochrome purity: when user asks ONLY for black or ONLY for white, strongly penalize chromatic secondary colors/glow
    // (stops "charcoal + blood red" or "silver + royal blue" from beating truly pure black/white gear!)
    if (strictAchromatic && !isWeapon) {
      const secondaryDom = (Array.isArray(rv.dominantColors) ? rv.dominantColors.slice(1) : []).join(' ');
      const trimText = (Array.isArray(rv.trimAndAccents) ? rv.trimAndAccents : []).join(' ');
      if (CHROMATIC_SECONDARY_RX.test(secondaryDom)) {
        score -= 115;
      } else {
        score += 22;
      }
      if (CHROMATIC_SECONDARY_RX.test(trimText)) {
        score -= 32;
      }
      if (rv.glow?.color && CHROMATIC_SECONDARY_RX.test(String(rv.glow.color))) {
        score -= 95;
      }
    }
  }

  // 2. Forbidden colors (checked across dominantColors, trimAndAccents, glow, gems, and metalFinish!)
  if (constraints.forbiddenColors && constraints.forbiddenColors.size > 0) {
    for (const forbidFam of constraints.forbiddenColors) {
      if (hasForbiddenColorAnywhere(item, forbidFam)) {
        score -= Math.round(110 * scale);
      }
    }
  }

  // 3. Novelty / wings / totems / tropical beads / sandals guard on serious/grounded outfits
  if (!constraints.allowNoveltyBack && !isWeapon) {
    const nameAndForm = `${item.name || ''} ${rv.readsAsForm || ''} ${rv.silhouette || ''}`;
    if (NOVELTY_ITEM_RX.test(nameAndForm) && !(item.slot === 'feet' && /slippers/i.test(item.name || '') && item.armorType === 'Cloth' && !constraints.forbidRobe)) {
      score -= 80;
    }
    if (String(rv.readsAsWeight || '').toLowerCase().includes('accessory') && item.slot !== 'head' && item.slot !== 'back') {
      score -= 65;
    }
  }

  // 4. Material weight, bulkiness, glow, ornateness, robes, skulls (armor slots)
  if (!isWeapon) {
    const weightStr = String(rv.readsAsWeight || '').toLowerCase();
    const bulk = String(rv.bulkiness || v.bulkiness || '').toLowerCase();
    const ornate = String(rv.ornateness || '').toLowerCase();
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();

    if (constraints.forbidPlate) {
      if (weightStr.includes('plate')) score -= 115;
      else if (weightStr.includes('cloth') || weightStr.includes('leather') || weightStr.includes('fabric')) {
        score += 34;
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
      if (bulk === 'oversized') score -= 78;
      else if (bulk === 'bulky') score -= 62;
      else if (bulk === 'minimal') score += 28;
    } else if (constraints.preferBulky) {
      if (bulk === 'bulky' || bulk === 'oversized') score += 24;
      else if (bulk === 'minimal') score -= 18;
    }

    if (constraints.preferPlain) {
      if (ornate.includes('plain')) score += 28;
      else if (ornate.includes('extreme')) score -= 68;
      else if (ornate.includes('ornate')) score -= 28;
    } else if (constraints.preferOrnate) {
      if (ornate.includes('ornate')) score += 22;
      else if (ornate.includes('plain')) score -= 18;
    }

    if (constraints.forbidGlow) {
      if (glow === 'none') score += 18;
      else if (glow === 'subtle') score -= 34;
      else if (glow === 'heavy') score -= 85;
    } else {
      if (constraints.preferGlow && (glow === 'heavy' || glow === 'subtle')) score += 20;
      if ((glow === 'heavy' || glow === 'subtle') && hasClashingGlowColor(rv.glow?.color, constraints.requestedColors)) {
        score -= glow === 'heavy' ? 75 : 42;
      }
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
    // Weapon glow/ornateness/bulk constraints
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    const ornate = String(rv.ornateness || '').toLowerCase();
    const bulk = String(rv.bulkiness || v.bulkiness || '').toLowerCase();
    if (constraints.forbidGlow) {
      if (glow === 'heavy') score -= 95;
      else if (glow === 'subtle') score -= 50;
      else score += 16;
    } else {
      if ((glow === 'heavy' || glow === 'subtle') && hasClashingGlowColor(rv.glow?.color, slotRequestedColors)) {
        score -= glow === 'heavy' ? 80 : 48;
      }
      if (slotRequestedColors?.has('flame')) {
        const fireGlowRx = /\b(orange|fire|fiery|flame|amber|red|molten|lava|magma|ember|yellow|gold)\b/i;
        const fireMotifRx = /\b(fire|fiery|flame|flaming|molten|lava|magma|ember|burning|inferno|blaze|blazing|pyre|cinder|sun|solar)\b/i;
        const glowColorStr = String(rv.glow?.color || '');
        const fireHay = `${item.name || ''} ${rv.visualSummary || ''} ${(rv.notableDetails || []).join(' ')}`;
        const hasFireGlow = (glow === 'heavy' || glow === 'subtle') && fireGlowRx.test(glowColorStr);
        const hasFireMotif = fireMotifRx.test(fireHay);
        if (hasFireGlow) score += glow === 'heavy' ? 78 : 42;
        if (hasFireMotif) score += 36;
        if (!hasFireGlow && !hasFireMotif && glow === 'none') score -= 35;
      }
    }
    if (constraints.preferPlain) {
      if (ornate.includes('plain')) score += 28;
      if (ornate.includes('extreme') || ornate.includes('ornate')) score -= 38;
    }
    if (constraints.forbidBulky && (bulk === 'bulky' || bulk === 'oversized')) {
      score -= 42;
    }
  }

  if (constraints.forbidSkulls) {
    const detailHay = `${item.name || ''} ${rv.visualSummary || ''} ${(rv.notableDetails || []).join(' ')}`.toLowerCase();
    if (/\b(skull|skulls|bone|bones|ribcage|horned|spiked)\b/i.test(detailHay)) {
      score -= 85;
    }
  }

  // 5. Accent color role scoring (rewards items carrying the requested accent in trim/secondary colors without dominating)
  if (constraints.accentColors && constraints.accentColors.size > 0) {
    const domArr = Array.isArray(rv.dominantColors) ? rv.dominantColors : [];
    const dom0 = String(domArr[0] || '').toLowerCase();
    const secondaryAndTrim = [
      ...domArr.slice(1),
      ...(Array.isArray(rv.trimAndAccents) ? rv.trimAndAccents : []),
      rv.metalFinish || '',
    ].join(' ');
    for (const accFam of constraints.accentColors) {
      const cfg = COLOR_TARGETS[accFam];
      if (!cfg) continue;
      if (cfg.domRx.test(secondaryAndTrim)) score += 18;
      if (!constraints.requestedColors.has(accFam) && cfg.domRx.test(dom0)) score -= 20;
    }
  }

  // 6. Era / 3D Polygon & Texture Fidelity (WoW DB2 IDs increase monotonically by expansion)
  const itemId = Number(item.id || 0);
  if (itemId > 0) {
    if (constraints.preferClassic) {
      if (itemId < 90000) score += 20;
      else if (itemId >= 180000) score -= 8;
    } else {
      if (itemId >= 180000) score += isWeapon ? 18 : 14;
      else if (itemId >= 130000) score += 6;
      else if (itemId < 90000) score -= isWeapon ? 26 : 16;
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

  if (
    (slot === 'mainHand' || slot === 'offHand') &&
    constraints.excludedWeapons &&
    constraints.excludedWeapons.size > 0 &&
    constraints.excludedWeapons.has(String(item.weaponSubtype || '').toLowerCase())
  ) {
    return `excluded weapon subtype (${item.weaponSubtype})`;
  }

  const hasSlotOverride = Boolean(constraints.slotColorOverrides?.[slot]?.size);
  const slotRequestedColors = hasSlotOverride
    ? constraints.slotColorOverrides[slot]
    : constraints.requestedColors;

  const strictAchromatic =
    slotRequestedColors &&
    slotRequestedColors.size === 1 &&
    (slotRequestedColors.has('obsidian') || slotRequestedColors.has('silver'));

  if ((isArmor || hasSlotOverride) && slotRequestedColors && slotRequestedColors.size > 0) {
    let anyPass = false;
    for (const targetFam of slotRequestedColors) {
      const m = matchItemToColorFamily(item, targetFam);
      if (m === 'strong' || m === 'soft') {
        anyPass = true;
        break;
      }
      if (!strictAchromatic && m === 'neutral' && NEUTRAL_COLOR_FAMILIES.has(String(v.colorFamily || '').toLowerCase())) {
        anyPass = true;
        break;
      }
    }
    if (!anyPass) {
      const reqList = Array.from(slotRequestedColors).join('/');
      return `color mismatch (requested ${reqList}, got ${v.colorFamily || 'unknown'})`;
    }
    if (strictAchromatic && rv.glow?.color && CHROMATIC_SECONDARY_RX.test(String(rv.glow.color))) {
      return `chromatic glow on monochrome request (${rv.glow.color})`;
    }
  }

  if (slot === 'mainHand' && constraints.requestedColors && constraints.requestedColors.size > 0) {
    const fam = String(v.colorFamily || '').toLowerCase();
    if (strictAchromatic) {
      const targetFam = Array.from(constraints.requestedColors)[0];
      // Neutral steel blades are always valid on black or white/silver themes; only reject clashing chromatic or opposite-end blades
      if (fam && fam !== 'steel' && fam !== targetFam) {
        const m = matchItemToColorFamily(item, targetFam);
        if (m === 'mismatch') {
          return `weapon color mismatch (requested ${targetFam}, got ${fam})`;
        }
      }
    } else if (
      fam &&
      !NEUTRAL_COLOR_FAMILIES.has(fam) &&
      !slotRequestedColors.has(fam) &&
      !(fam === 'gold' && slotRequestedColors.has('bronze')) &&
      !(fam === 'bronze' && slotRequestedColors.has('gold'))
    ) {
      const reqList = Array.from(slotRequestedColors).join('/');
      return `weapon color clash (requested ${reqList}, got ${fam})`;
    }
  }

  if (constraints.forbiddenColors && constraints.forbiddenColors.size > 0) {
    for (const forbidFam of constraints.forbiddenColors) {
      if (hasForbiddenColorAnywhere(item, forbidFam)) {
        return `forbidden color (${forbidFam})`;
      }
    }
  }

  if (!constraints.allowNoveltyBack) {
    const nameAndForm = `${item.name || ''} ${rv.readsAsForm || ''} ${rv.silhouette || ''}`;
    if (
      /\b(wings|totem|tropical|beads|sandals|flip-flops|hoofguards|bare\s*feet|stew|kettle|cauldron|frying\s*pan|teacup|teapot|goblet|stein|tankard|mug|bouquet|basket|plush|balloon)\b/i.test(
        nameAndForm
      )
    ) {
      return `novelty/mismatched accessory (${item.name})`;
    }
    if (isArmor && String(rv.readsAsWeight || '').toLowerCase().includes('accessory') && slot !== 'head' && slot !== 'back') {
      return `accessory item in ${slot} (${item.name})`;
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

  if (constraints.forbidGlow) {
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    if (glow === 'heavy' || (!isArmor && glow === 'subtle')) {
      return `${glow} glow (no glow requested)`;
    }
  } else if (slotRequestedColors && slotRequestedColors.size > 0) {
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    const glowColor = String(rv.glow?.color || '').trim();
    if ((glow === 'heavy' || (!isArmor && glow === 'subtle')) && hasClashingGlowColor(glowColor, slotRequestedColors)) {
      return `glow color clash (${glowColor} glow)`;
    }
  }

  for (const rule of constraints.scopedRules || []) {
    if (rule.slot !== slot) continue;
    const bulk = String(rv.bulkiness || v.bulkiness || '').toLowerCase();
    const glow = String(rv.glow?.level || v.glowLevel || 'none').toLowerCase();
    if (rule.rule === 'bulk' && (bulk === 'bulky' || bulk === 'oversized')) {
      return `bulky ${slot} (${bulk})`;
    }
    if (rule.rule === 'glow' && (glow === 'heavy' || glow === 'subtle')) {
      return `glowing ${slot} (${glow})`;
    }
  }

  if (
    isArmor &&
    constraints.forbidRobe &&
    (v.isRobe || item.inventoryType === 20 || /\b(robe|kilt|skirt)\b/i.test(rv.coverage || ''))
  ) {
    return 'robe/kilt (pants requested)';
  }

  if (
    slot === 'chest' &&
    constraints.preferRobe &&
    !(v.isRobe || item.inventoryType === 20 || /\b(full[\s-]?length\s+robe|long\s*coat)\b/i.test(`${rv.coverage || ''} ${rv.silhouette || ''}`))
  ) {
    return 'non-robe chest (robes requested)';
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
        if (sub === cw) return true;
        if (['sword', 'axe', 'mace'].includes(cw) && (sub === `1h-${cw}` || sub === `2h-${cw}`)) return true;
        return false;
      });
      if (!ok) {
        return `weapon subtype mismatch (requested ${mhTargets.join('/')}, got ${sub || 'unknown'})`;
      }
    }
  }

  if (slot === 'offHand' && constraints.preferredWeaponSubtypes.length > 0) {
    const wanted = constraints.preferredWeaponSubtypes.map((w) => String(w).toLowerCase());
    const wantsShield = wanted.includes('shield');
    const wantsFrill = wanted.includes('offhand-frill') || wanted.includes('off-hand') || wanted.includes('held-in-off-hand');
    const sub = String(item.weaponSubtype || '').toLowerCase();
    if (!wantsShield && sub === 'shield') {
      return `shield offHand mismatch (requested ${wanted.join('/')})`;
    }
    if (!wantsShield && !wantsFrill) {
      const ohTargets = wanted.filter((w) => ['dagger', '1h-sword', '1h-axe', '1h-mace', 'fist', 'warglaive'].includes(w));
      if (ohTargets.length > 0 && sub && !ohTargets.includes(sub)) {
        return `offHand weapon subtype mismatch (requested ${ohTargets.join('/')}, got ${sub})`;
      }
    }
  }

  return null;
}
