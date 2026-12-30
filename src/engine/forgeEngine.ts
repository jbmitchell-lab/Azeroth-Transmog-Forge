import {
  getCatalogSize,
  getFullCatalog,
  getItemById,
  isCuratedItem,
} from '../data/itemCatalog';
import { ICONIC_TIER_SETS } from '../data/iconicTierSets';
import { SLOT_ORDER, THEME_PALETTES } from '../data/wowMetadata';
import type {
  EquipSlot,
  ExpansionId,
  ForgeResult,
  IconicTierDefinition,
  ParsedPrompt,
  PromptConstraints,
  SlotAssignment,
  TransmogApproach,
  TransmogItem,
} from '../types/transmog';
import {
  buildIngameOutfitMacro,
  buildWowheadDressingRoomUrl,
  formatWowheadParams,
} from './wowheadUrl';

const VISIBLE_SLOTS: EquipSlot[] = SLOT_ORDER.map((s) => s.slot);

/**
 * Checks whether a character of the parsed race/class can legally transmog an item.
 */
export function isItemCompatible(item: TransmogItem, parsed: ParsedPrompt): boolean {
  const isWeaponOrBack =
    item.slot === 'mainHand' || item.slot === 'offHand' || item.slot === 'back';
  if (
    !isWeaponOrBack &&
    item.armorType !== 'Cosmetic' &&
    item.armorType !== parsed.wowClass.armorType
  ) {
    return false;
  }

  if (item.classRestriction && !item.classRestriction.includes(parsed.wowClass.id)) {
    return false;
  }

  if (item.raceRestriction && !item.raceRestriction.includes(parsed.race.id)) {
    return false;
  }

  if (
    item.factionRestriction &&
    parsed.race.faction !== 'Neutral' &&
    item.factionRestriction !== parsed.race.faction
  ) {
    return false;
  }

  return true;
}

function isItemRobeOrKilt(item: TransmogItem): boolean {
  if (item.visual.isRobe) return true;
  if (item.inventoryType === 20) return true;
  if (item.tags.includes('robe-kilt') || item.tags.includes('kilt')) return true;
  return /\b(robe|robes|kilt|sarong|vestment|vestments|skirt|gown)\b/i.test(item.name);
}

function matchesWeaponSubtype(item: TransmogItem, targets: string[]): boolean {
  if (!targets.length) return false;
  const sub = (item.weaponSubtype || '').toLowerCase();
  const hay = `${sub} ${item.name} ${item.tags.join(' ')}`.toLowerCase();
  return targets.some((t) => {
    const clean = t.toLowerCase();
    if (clean === '2h-weapon') {
      return isTwoHandedWeapon(item);
    }
    if (sub && (sub === clean || sub.endsWith(`-${clean}`) || clean.endsWith(`-${sub}`))) {
      return true;
    }
    if (clean === '1h-axe' || clean === '2h-axe') return sub === clean || /\baxe\b/.test(hay);
    if (clean === '1h-mace' || clean === '2h-mace')
      return sub === clean || /\b(mace|hammer|maul)\b/.test(hay);
    if (clean === '1h-sword' || clean === '2h-sword')
      return sub === clean || /\b(sword|blade|greatsword|claymore)\b/.test(hay);
    if (clean === 'fist') return sub === 'fist' || item.visual.weaponStyle === 'fist-claw';
    if (clean === 'staff') return sub === 'staff' || item.visual.weaponStyle === 'storm-staff';
    if (clean === 'shield')
      return (
        sub === 'shield' ||
        item.inventoryType === 14 ||
        item.visual.offHandStyle === 'tower-shield' ||
        item.visual.offHandStyle === 'storm-ward'
      );
    return hay.includes(clean);
  });
}

function isTwoHandedWeapon(item: TransmogItem): boolean {
  if (item.inventoryType === 17 || item.inventoryType === 15 || item.inventoryType === 26) {
    return true;
  }
  if (
    item.weaponSubtype &&
    ['2h-axe', '2h-mace', '2h-sword', 'staff', 'polearm', 'bow', 'gun', 'crossbow'].includes(
      item.weaponSubtype
    )
  ) {
    return true;
  }
  return item.tags.includes('2h');
}

const PROMPT_SYNONYMS: Record<string, string[]> = {
  pirate: ['plunder', 'buccaneer', 'corsair', 'captain', 'kul tiras', 'freehold', 'deckhand', 'tricorn', 'cutlass', 'swashbuckler'],
  buccaneer: ['pirate', 'plunder', 'corsair', 'freehold', 'kul tiras'],
  crimson: ['blood', 'scarlet', 'ruby', 'red', 'sanguine', 'venthyr', 'revendreth', 'sinful', 'vampire'],
  red: ['crimson', 'blood', 'scarlet', 'ruby', 'flame', 'ember', 'infernal'],
  blood: ['crimson', 'sanguine', 'venthyr', 'revendreth', 'scarlet', 'red', 'bloodied'],
  gold: ['gilded', 'golden', 'radiant', 'sun', 'solar', 'lightforged', 'crusader', 'brass', 'auric'],
  golden: ['gold', 'gilded', 'radiant', 'sun', 'lightforged'],
  silver: ['steel', 'argent', 'moon', 'lunar', 'platinum', 'valkyr', 'chrome'],
  green: ['emerald', 'jade', 'fel', 'venom', 'moss', 'forest', 'plague', 'blight', 'nature'],
  emerald: ['green', 'dream', 'amirdrassil', 'wild', 'nature', 'jade'],
  blue: ['azure', 'cobalt', 'sapphire', 'frost', 'ice', 'storm', 'tide', 'ocean', 'glacier'],
  purple: ['violet', 'void', 'amethyst', 'shadow', 'arcane', 'twilight', 'cosmic', 'ethereal'],
  black: ['obsidian', 'ebony', 'dark', 'shadow', 'iron', 'basalt', 'ash', 'void'],
  white: ['ivory', 'pearl', 'argent', 'holy', 'light', 'alabaster', 'snow', 'angelic'],
  bone: ['skull', 'skeletal', 'maldraxxus', 'necrolord', 'death', 'undead', 'gravelord', 'rib'],
  skull: ['bone', 'skeletal', 'death', 'maldraxxus', 'necrolord', 'reaper'],
  wolf: ['fang', 'lupine', 'frostwolf', 'savage', 'feral', 'pelt', 'fur', 'pack', 'beast'],
  dragon: ['drake', 'wyrm', 'scale', 'draconic', 'aspect', 'obsidian', 'neltharion', 'dragonflight'],
  knight: ['crusader', 'vanguard', 'templar', 'paladin', 'justicar', 'sentinel', 'plate', 'royal'],
  royal: ['regal', 'crown', 'sovereign', 'imperial', 'noble', 'king', 'queen', 'gilded'],
  tribal: ['primal', 'savage', 'totem', 'zandalari', 'troll', 'fur', 'bone', 'fang', 'wild'],
  viking: ['valarjar', 'vrykul', 'stormheim', 'nordic', 'thane', 'frost', 'valkyr', 'rune'],
  valkyrie: ['valkyr', 'valarjar', 'angelic', 'wing', 'radiant', 'kyrian', 'bastion'],
  angel: ['kyrian', 'bastion', 'wing', 'halo', 'seraph', 'radiant', 'light'],
  demon: ['fel', 'infernal', 'demonic', 'legion', 'sargeras', 'abyssal', 'illidari', 'horned'],
  plague: ['blight', 'maldraxxus', 'pestilence', 'toxic', 'venom', 'rot', 'undead'],
  witch: ['drust', 'covens', 'hex', 'wicked', 'thorn', 'swamp', 'haunted', 'shadow'],
  swamp: ['marsh', 'bog', 'drust', 'moss', 'blight', 'venom', 'thorn'],
  desert: ['sand', 'dune', 'sun', 'uldum', 'scarab', 'bronze', 'nomad', 'wasteland'],
  ocean: ['tide', 'sea', 'nautical', 'abyssal', 'coral', 'kul tiras', 'storm', 'mariner'],
  ranger: ['scout', 'hunter', 'stalker', 'strider', 'hood', 'wild', 'forest', 'pathfinder'],
  assassin: ['shadow', 'nightblade', 'slayer', 'stealth', 'hood', 'mask', 'silent', 'venom'],
  steampunk: ['mechagon', 'clockwork', 'tinker', 'gear', 'brass', 'copper', 'goggles', 'gnome'],
  cosmic: ['celestial', 'astral', 'star', 'constellation', 'void', 'arcane', 'ethereal', 'midnight'],
};

function expandPromptKeywords(keywords: string[]): { direct: string[]; synonyms: string[] } {
  const direct = keywords.map((k) => k.toLowerCase());
  const synSet = new Set<string>();
  for (const kw of direct) {
    const mapped = PROMPT_SYNONYMS[kw];
    if (mapped) {
      for (const s of mapped) {
        if (!direct.includes(s)) synSet.add(s);
      }
    }
  }
  return { direct, synonyms: Array.from(synSet) };
}

interface AnchorPalette {
  family?: string;
  hsl?: number[];
  palette3d?: number[][];
  metalTrim?: 'gold' | 'silver' | 'bronze' | 'dark-iron' | 'copper' | 'none';
  metalWarmth?: 'warm' | 'cool' | 'neutral';
  metalFinish?: import('../types/transmog').MetalFinishType;
  accentColor?: string;
}

const NEUTRAL_COLOR_FAMILIES = new Set(['obsidian', 'steel', 'silver', 'bronze', 'charcoal', 'black', 'white']);

const WORD_TO_COLOR_FAMILY: Record<string, string> = {
  crimson: 'crimson',
  red: 'crimson',
  scarlet: 'crimson',
  blood: 'crimson',
  ruby: 'crimson',
  orange: 'flame',
  ember: 'flame',
  flame: 'flame',
  amber: 'flame',
  gold: 'gold',
  golden: 'gold',
  gilded: 'gold',
  yellow: 'gold',
  brass: 'bronze',
  bronze: 'bronze',
  copper: 'bronze',
  brown: 'bronze',
  green: 'emerald',
  emerald: 'emerald',
  jade: 'emerald',
  fel: 'emerald',
  teal: 'teal',
  cyan: 'teal',
  turquoise: 'teal',
  blue: 'cobalt',
  cobalt: 'cobalt',
  azure: 'cobalt',
  sapphire: 'cobalt',
  purple: 'violet',
  violet: 'violet',
  amethyst: 'violet',
  black: 'obsidian',
  obsidian: 'obsidian',
  charcoal: 'obsidian',
  ebony: 'obsidian',
  iron: 'steel',
  steel: 'steel',
  gray: 'steel',
  grey: 'steel',
  silver: 'silver',
  white: 'silver',
  ivory: 'silver',
  pearl: 'silver',
};

const THEME_PREFERRED_FAMILIES: Record<string, string[]> = {
  lightning: ['cobalt', 'teal', 'steel', 'silver', 'gold'],
  fire: ['crimson', 'flame', 'gold', 'obsidian', 'bronze'],
  void: ['violet', 'obsidian', 'cobalt', 'silver'],
  frost: ['cobalt', 'teal', 'silver', 'steel'],
  light: ['gold', 'silver', 'bronze', 'crimson'],
  fel: ['emerald', 'obsidian', 'bronze', 'steel'],
  nature: ['emerald', 'bronze', 'gold', 'teal'],
  arcane: ['violet', 'cobalt', 'gold', 'silver'],
  iron: ['obsidian', 'steel', 'bronze', 'crimson', 'flame'],
};

function getRequestedColorFamilies(parsed: ParsedPrompt): string[] {
  const fams = new Set<string>();
  const words = [...parsed.constraints.colorKeywords, ...(parsed.constraints.promptKeywords ?? [])];
  for (const w of words) {
    const mapped = WORD_TO_COLOR_FAMILY[w.toLowerCase()];
    if (mapped) fams.add(mapped);
  }
  return Array.from(fams);
}

function getItemPalette3d(item: TransmogItem): number[][] | undefined {
  const vis = item.visual as TransmogItem['visual'] & {
    palette3d?: number[][];
    lab3d?: number[];
  };
  if (Array.isArray(vis.palette3d) && vis.palette3d.length > 0) return vis.palette3d;
  if (Array.isArray(vis.lab3d) && vis.lab3d.length === 3) {
    return [[vis.lab3d[0], vis.lab3d[1], vis.lab3d[2], 1]];
  }
  return undefined;
}

function paletteDistance3d(pA?: number[][], pB?: number[][]): number | null {
  if (!pA || !pB || pA.length === 0 || pB.length === 0) return null;
  const dist = (a: number[], b: number[]) => {
    const dL = (a[0] - b[0]) * 0.72;
    const da = a[1] - b[1];
    const db = a[2] - b[2];
    return Math.sqrt(dL * dL + da * da + db * db);
  };
  const oneWay = (src: number[][], dst: number[][]) => {
    let totalW = 0;
    let sum = 0;
    for (const c of src) {
      const w = c[3] ?? 1;
      let best = Infinity;
      for (const d of dst) {
        const dd = dist(c, d);
        if (dd < best) best = dd;
      }
      sum += best * w;
      totalW += w;
    }
    return totalW > 0 ? sum / totalW : 0;
  };
  return 0.5 * (oneWay(pA, pB) + oneWay(pB, pA));
}

function makeAnchorPalette(item: TransmogItem): AnchorPalette {
  return {
    family: item.visual.colorFamily,
    hsl: item.visual.paletteHsl,
    palette3d: getItemPalette3d(item),
    metalTrim: item.visual.metalTrim,
    metalWarmth: item.visual.metalWarmth,
    metalFinish: item.richVisual?.metalFinish,
    accentColor: item.visual.accentColor,
  };
}

function computeColorHarmonyScore(
  item: TransmogItem,
  parsed: ParsedPrompt,
  anchor?: AnchorPalette
): number {
  const fam = item.visual.colorFamily;
  const hsl = item.visual.paletteHsl;
  const trim = item.visual.metalTrim;
  const warmth = item.visual.metalWarmth;
  const accent = item.visual.accentColor;
  const isWeapon = item.slot === 'mainHand' || item.slot === 'offHand';
  const itemPal = getItemPalette3d(item);
  if (!fam && !hsl && !trim && !itemPal) return 0;

  let bonus = 0;
  const requested = getRequestedColorFamilies(parsed);

  // 1. Explicit user color request takes highest priority
  const wantsTrueBlack =
    requested.includes('obsidian') ||
    /\b(black|jet[\s-]?black|pitch[\s-]?black|all[\s-]?black|ebony|obsidian)\b/i.test(
      parsed.rawPrompt
    );
  if (wantsTrueBlack) {
    const primaryLab = itemPal && itemPal.length > 0 ? itemPal[0] : null;
    const L = primaryLab ? primaryLab[0] : null;
    const chroma = primaryLab ? Math.hypot(primaryLab[1], primaryLab[2]) : null;
    const dom0 = String(item.richVisual?.dominantColors?.[0] || '').toLowerCase();
    const domReadsBlack = /\b(black|jet|charcoal|ebony|obsidian|onyx|pitch|soot|dark\s+gr[ae]y|gunmetal)\b/i.test(dom0);
    const scale = isWeapon ? 0.55 : 1.0;
    if (L !== null && chroma !== null) {
      if (L <= 18 && chroma <= 8.5) bonus += Math.round(64 * scale);
      else if (L <= 25 && chroma <= 10.5) bonus += Math.round(34 * scale);
      else if (L > 38 || chroma > 14) bonus -= Math.round(82 * scale);
      else if (L > 30 || chroma > 11.5) bonus -= Math.round(44 * scale);
    }
    if (domReadsBlack) {
      bonus += Math.round(46 * scale);
    } else if (dom0) {
      bonus -= Math.round(52 * scale);
    }
    if (fam === 'obsidian') {
      bonus += Math.round(28 * scale);
    } else if (fam && !NEUTRAL_COLOR_FAMILIES.has(fam) && !requested.includes(fam)) {
      bonus -= Math.round(64 * scale);
    }
  } else if (requested.length > 0 && fam) {
    if (requested.includes(fam) || (accent && requested.includes(accent))) {
      bonus += 56;
    } else if (NEUTRAL_COLOR_FAMILIES.has(fam)) {
      bonus += 14; // Neutral metals pair cleanly with any requested color
    } else {
      bonus -= 68; // Hard-penalize clashing chromatic colors (e.g. emerald when crimson requested)
    }
  } else if (fam && parsed.primaryTheme) {
    // Soft theme-to-color alignment only when user explicitly mentioned an elemental theme
    const themeFams = THEME_PREFERRED_FAMILIES[parsed.primaryTheme] ?? [];
    if (themeFams.includes(fam) || (accent && themeFams.includes(accent))) {
      bonus += 16;
    } else if (!NEUTRAL_COLOR_FAMILIES.has(fam)) {
      bonus -= 28;
    }
  }

  // 2. Real perceptual color + 3-color CIELAB + metal-trim harmony against the outfit's focal anchor piece
  if (anchor && (anchor.family || anchor.hsl || anchor.palette3d || anchor.metalTrim)) {
    const aFam = anchor.family;
    const aHsl = anchor.hsl;
    const itemNeutral = fam ? NEUTRAL_COLOR_FAMILIES.has(fam) : false;
    const anchorNeutral = aFam ? NEUTRAL_COLOR_FAMILIES.has(aFam) : false;

    if (fam && aFam && fam === aFam) {
      bonus += 48;
    } else if (itemNeutral && anchorNeutral) {
      bonus += 26;
    } else if (itemNeutral && !anchorNeutral) {
      // Neutral item pairs cleanly with a chromatic anchor
      bonus += 16;
    } else if (!itemNeutral && anchorNeutral) {
      // Do NOT let an unrequested chromatic item (e.g. purple belt) sneak into a neutral dark/steel/bronze outfit!
      const isRequestedAccent = fam ? requested.includes(fam) : false;
      bonus += isRequestedAccent ? 18 : -48;
    } else if (hsl && aHsl) {
      // Both chromatic: measure circular hue distance (0..180 deg)
      const rawDiff = Math.abs(hsl[0] - aHsl[0]);
      const hDiff = Math.min(rawDiff, 360 - rawDiff);
      const lDiff = Math.abs(hsl[2] - aHsl[2]);
      if (hDiff <= 25) {
        bonus += 42 - lDiff * 0.25;
      } else if (hDiff <= 48) {
        bonus += 14 - lDiff * 0.2;
      } else if (hDiff > 72) {
        bonus -= 64; // Prevent clown-suit clashing hues
      } else {
        bonus -= 28;
      }
    }

    // 2b. 3-color CIELAB 3D perceptual palette distance
    const pDist = paletteDistance3d(itemPal, anchor.palette3d);
    if (pDist !== null) {
      if (pDist <= 14) bonus += 34;
      else if (pDist <= 24) bonus += 16;
      else if (pDist >= 48) bonus -= 78;
      else if (pDist >= 36) bonus -= 46;
    }

    // 3. Metal-trim warmth lock (stops warm gold/bronze trim from clashing with cool silver/iron trim)
    if (trim && trim !== 'none' && anchor.metalTrim && anchor.metalTrim !== 'none') {
      if (trim === anchor.metalTrim) {
        bonus += isWeapon ? 30 : 24;
      } else if (warmth && anchor.metalWarmth && warmth !== 'neutral' && anchor.metalWarmth !== 'neutral') {
        if (warmth === anchor.metalWarmth) {
          bonus += 10;
        } else {
          bonus -= isWeapon ? 36 : 32;
        }
      }
    }

    // 4. Weapon-to-armor accent/glow coordination
    if (isWeapon && accent) {
      const targetAccent = anchor.accentColor || anchor.family;
      if (targetAccent && accent === targetAccent) {
        bonus += 34;
      } else if (
        targetAccent &&
        !NEUTRAL_COLOR_FAMILIES.has(accent) &&
        !NEUTRAL_COLOR_FAMILIES.has(targetAccent)
      ) {
        bonus -= 28;
      }
    }
  }

  return bonus;
}

/**
 * Multi-factor scoring function balancing Real Visual Color Harmony, Prompt Keywords,
 * Theme Synergy, Model Fidelity, Natural-Language Constraints, Racial/Class Identity,
 * and Active Obtainability.
 */
function scoreItem(
  item: TransmogItem,
  parsed: ParsedPrompt,
  options?: {
    preferExpansions?: Set<ExpansionId>;
    penalizeExpansions?: Set<ExpansionId>;
    penalizeSetIds?: Map<string, number>;
    allowLegacy?: boolean;
    anchorPalette?: AnchorPalette;
  }
): number {
  let score = 0;
  const c = parsed.constraints;

  // 0. Real Icon-Extracted Visual Color Harmony (stops mismatched clown-suit colors!)
  score += computeColorHarmonyScore(item, parsed, options?.anchorPalette);

  // 1. Theme Alignment (only when user explicitly mentioned an elemental theme)
  if (parsed.primaryTheme) {
    if (item.themes[0] === parsed.primaryTheme) {
      score += 62;
    } else if (item.themes.includes(parsed.primaryTheme)) {
      score += 44;
    } else {
      score -= 14;
    }
  }
  if (parsed.secondaryTheme && item.themes.includes(parsed.secondaryTheme)) {
    score += 18;
  }

  // 2. Model Fidelity & Pixel Density (Modern models favored without drowning out theme/prompt fit)
  score += item.fidelityScore * 0.35;
  if (item.isLowPolyWarning || item.fidelityScore < 65) {
    score -= 42;
  }

  // Slight preference for hand-curated flagship items when constraints are neutral
  if (isCuratedItem(item.id) && (c.promptKeywords?.length ?? 0) === 0) {
    score += 10;
  }

  // 3. Vision-Verified Ground Truth & Rich Visual Spec Discipline
  if (item.visual.visionVerified) {
    score += 52;
  }
  const rv = item.richVisual;
  if (rv) {
    score += 36; // High-res 2x2 close-up verified spec bonus
    const rawLower = parsed.rawPrompt.toLowerCase();
    const wantsNovelty = /\b(silly|funny|joke|goofy|whimsical|novelty|holiday|meme|ridiculous)\b/i.test(rawLower);
    if (rv.tone === 'whimsical / novelty / silly' && !wantsNovelty) {
      score -= 130;
    }
    const isWeaponItem = item.slot === 'mainHand' || item.slot === 'offHand';
    if (!isWeaponItem) {
      if (/\b(zero|no|without|avoid|not)\s+(heavy\s+|bulky\s+)?plate\b/i.test(rawLower)) {
        const w = String(rv.readsAsWeight || '').toLowerCase();
        if (w.includes('plate')) score -= 95;
        else if (w.includes('cloth') || w.includes('leather') || w.includes('fabric')) score += 28;
      }
      if (/\b(zero|no|not|without|avoid)\s+(anything\s+)?bulky\b|\bnot\s+bulky\b|\bsleek\b|\bminimal\b|\bsimple\b/i.test(rawLower)) {
        const b = String(rv.bulkiness || item.visual.bulkiness || '').toLowerCase();
        if (b === 'bulky' || b === 'oversized') score -= 55;
        else if (b === 'minimal') score += 22;
        if (String(rv.ornateness || '').toLowerCase().includes('plain')) score += 16;
      }
    }

    // Exact metalFinish lock against anchor (stops oxidized-teal-steel / chrome / matte-dark-iron clashes!)
    const aFinish = options?.anchorPalette?.metalFinish;
    if (aFinish && aFinish !== 'none' && rv.metalFinish !== 'none') {
      if (rv.metalFinish === aFinish) {
        score += 34;
      } else if (
        (aFinish === 'matte-dark-iron' && rv.metalFinish === 'dull-bronze') ||
        (aFinish === 'dull-bronze' && rv.metalFinish === 'matte-dark-iron')
      ) {
        score += 12; // Matte dark iron + subtle dull bronze pair cleanly on veteran gear
      } else {
        score -= 42;
      }
    }

    if (c.preferMinimalGlow) {
      if (rv.saturation === 'muted') score += 34;
      else if (rv.saturation === 'vivid') score -= 65;

      if (rv.ornateness === 'plain / utilitarian') score += 34;
      else if (rv.ornateness === 'ornate / ceremonial') score -= 45;
      else if (rv.ornateness === 'extreme / monstrous') score -= 85;

      if (rv.wearAndTear === 'weathered / battle-worn' || rv.wearAndTear === 'tattered / ragged') {
        score += 24;
      }
      if (rv.particleFx !== 'none') {
        score -= 80;
      }
      // For feet: when user asks for simple / no heavy boots, prefer leather/low-profile over heavy plate sabatons
      if (item.slot === 'feet') {
        if (rv.readsAsWeight === 'leather / hide' && rv.bulkiness === 'minimal') score += 42;
        else if (rv.readsAsWeight === 'heavy plate metal') score -= 60;
      }
    }

    // Weapon role matching (martial vs tool/improvised vs caster staff vs novelty)
    if (rv.weaponRole && (item.slot === 'mainHand' || item.slot === 'offHand')) {
      const wantsTool = /\b(tool|sledgehammer|shovel|pickaxe|wrench|smith|miner|worker|torch)\b/i.test(rawLower);
      const wantsMartial = /\b(dangerous|veteran|warrior|brawler|fighter|brutal|soldier|knight|blade|sword|axe)\b/i.test(rawLower);
      const wantsStaff = /\b(staff|stave|caster|wizard|mage)\b/i.test(rawLower);
      if (wantsTool && rv.weaponRole === 'tool / improvised') score += 50;
      else if (!wantsTool && rv.weaponRole === 'tool / improvised') score -= 18;

      if (wantsMartial && rv.weaponRole === 'martial weapon') score += 45;
      if (wantsMartial && !wantsStaff && rv.weaponRole === 'caster staff / focus') score -= 32;
    }
  }

  if (c.preferMinimalGlow) {
    if (item.visual.subdued === true) score += 78;
    else if (item.visual.visionVerified && item.visual.subdued === false) score -= 95;

    if (item.visual.glowLevel === 'none') score += 32;
    else if (item.visual.glowLevel === 'subtle') score -= 45;
    else if (item.visual.glowLevel === 'heavy') score -= 140;

    if (item.visual.bulkiness === 'minimal') score += 26;
    else if (item.visual.bulkiness === 'bulky') score -= 55;
  }

  // Racial Heritage & Signature Class Identity Bonus
  if (item.raceRestriction?.includes(parsed.race.id)) {
    score += 16;
  }
  if (item.classRestriction?.includes(parsed.wowClass.id)) {
    score += 8;
  }
  if (item.visual.hasAnimatedFx) {
    score += c.preferMinimalGlow ? -65 : 6;
  }

  // 4. Availability Weighting
  if (item.source.category === 'obtainable') {
    score += 10;
  } else if (item.source.category === 'seasonal') {
    score += c.obtainableOnly ? -12 : 6;
  } else if (item.source.category === 'legacy') {
    if (c.obtainableOnly) {
      score -= 140;
    } else {
      score += options?.allowLegacy ? 4 : -26;
    }
  }

  // 5. Explicit Silhouette & Weapon Constraints (High Priority!)
  const robeFlag = isItemRobeOrKilt(item);
  if (c.avoidRobeOrKilt && robeFlag) {
    score -= 120;
  } else if (c.preferRobeOrKilt && robeFlag && (item.slot === 'chest' || item.slot === 'legs')) {
    score += 36;
  }

  if (item.slot === 'mainHand' || item.slot === 'offHand') {
    if (c.preferredWeaponSubtypes.length > 0) {
      if (matchesWeaponSubtype(item, c.preferredWeaponSubtypes)) {
        score += 85;
      } else if (item.slot === 'mainHand') {
        score -= 40;
      }
    }
    if (c.avoidWeaponSubtypes.length > 0 && matchesWeaponSubtype(item, c.avoidWeaponSubtypes)) {
      score -= 95;
    }
  }

  // 6. Direct Prompt Keyword, Synonym, Color & Lore Resonance (Drives true prompt coordination!)
  const allKeywords = Array.from(
    new Set([...(c.promptKeywords ?? []), ...c.colorKeywords, ...c.loreKeywords])
  );
  if (allKeywords.length > 0) {
    const searchable = `${item.name} ${item.setName ?? ''} ${item.source.sourceLabel} ${item.tags.join(' ')}`.toLowerCase();
    const { direct, synonyms } = expandPromptKeywords(allKeywords);
    let directHits = 0;
    for (const kw of direct) {
      if (searchable.includes(kw)) {
        score += 34;
        directHits++;
      }
    }
    let synHits = 0;
    for (const syn of synonyms) {
      if (searchable.includes(syn)) {
        score += 16;
        synHits++;
        if (synHits >= 3) break;
      }
    }
    if (directHits > 0) {
      score += 12; // Extra coherence bonus for matching the user's exact words
    }
  }

  // 7. Expansion Diversity & Source Blending Controls (gentle so it never overrides color harmony!)
  if (options?.penalizeExpansions?.has(item.expansion)) {
    score -= 8;
  }
  if (options?.preferExpansions?.has(item.expansion)) {
    score += 10;
  }
  if (item.setId && options?.penalizeSetIds) {
    const usedCount = options.penalizeSetIds.get(item.setId) ?? 0;
    if (usedCount >= 2) {
      score -= 36;
    } else if (usedCount === 1) {
      score -= 10;
    }
  }

  // 8. Spec & Live Armory Equipped Weapon Mode Alignment (when user didn't override weapon subtype)
  const specObj = parsed.wowClass.specs.find((s) => s.name === parsed.specName);
  const mode =
    parsed.resolvedCharacter?.equippedWeaponMode ??
    specObj?.weaponMode ??
    parsed.wowClass.defaultWeaponMode;

  if (item.slot === 'mainHand' && c.preferredWeaponSubtypes.length === 0) {
    if (mode === 'ranged' && (item.weaponSubtype === 'bow' || item.weaponSubtype === 'gun' || item.weaponSubtype === 'crossbow')) {
      score += 32;
    }
    if (mode === 'mh-oh' && !isTwoHandedWeapon(item)) {
      score += 20;
    }
    if (mode === '2h' && isTwoHandedWeapon(item)) {
      score += 24;
    }
  } else if (item.slot === 'mainHand' && mode === 'mh-oh' && !isTwoHandedWeapon(item)) {
    // Still slightly prefer 1H matching weapons for mh-oh specs (e.g. 1H axe + shield for Elemental Shaman)
    score += 14;
  }

  return score;
}

function getSlotCandidates(slot: EquipSlot, parsed: ParsedPrompt): TransmogItem[] {
  const catalog = getFullCatalog();
  const c = parsed.constraints;

  // Ranged classes (Hunter) or Armory characters actively wielding a 2H weapon skip offHand
  // unless the user explicitly asked for a shield
  const wantsShield = c.preferredWeaponSubtypes.includes('shield');
  const wants2hOnly =
    c.preferredWeaponSubtypes.length > 0 &&
    c.preferredWeaponSubtypes.every((w) =>
      ['2h-axe', '2h-mace', '2h-sword', 'staff', 'polearm', 'bow', 'gun', 'crossbow'].includes(w)
    );

  if (
    slot === 'offHand' &&
    !wantsShield &&
    (parsed.wowClass.id === 3 ||
      parsed.resolvedCharacter?.equippedWeaponMode === '2h' ||
      wants2hOnly)
  ) {
    return [];
  }

  let strict = catalog.filter((item) => item.slot === slot && isItemCompatible(item, parsed));

  if (c.obtainableOnly) {
    const nonLegacy = strict.filter((i) => i.source.category !== 'legacy');
    if (nonLegacy.length > 0) strict = nonLegacy;
  }
  if (c.avoidRobeOrKilt && (slot === 'chest' || slot === 'legs')) {
    const noRobes = strict.filter((i) => !isItemRobeOrKilt(i));
    if (noRobes.length > 0) strict = noRobes;
  }

  if (strict.length > 0) return strict;

  if (slot === 'offHand') return [];
  return catalog.filter(
    (item) =>
      item.slot === slot &&
      (item.armorType === 'Cosmetic' || item.armorType === parsed.wowClass.armorType) &&
      (!item.classRestriction || item.classRestriction.includes(parsed.wowClass.id)) &&
      (!item.raceRestriction || item.raceRestriction.includes(parsed.race.id))
  );
}

/**
 * Returns ALL compatible database items for a given slot, pre-sorted by coordination with the
 * active prompt so users can browse/search the full 6,116-item Blizzard DB2 catalog per slot.
 */
export function getDatabaseItemsForSlot(
  slot: EquipSlot,
  parsed: ParsedPrompt
): TransmogItem[] {
  const catalog = getFullCatalog();
  const canDualWield = [1, 4, 6, 7, 10, 12].includes(parsed.wowClass.id);
  const compatible = catalog.filter((item) => {
    if (!isItemCompatible(item, parsed)) return false;
    if (item.slot === slot) return true;
    // Allow dual-wielding classes to pick any compatible 1H weapon in the Off-Hand slot too
    if (
      slot === 'offHand' &&
      canDualWield &&
      item.slot === 'mainHand' &&
      !isTwoHandedWeapon(item)
    ) {
      return true;
    }
    return false;
  });
  return compatible.sort(
    (a, b) =>
      scoreItem(b, parsed, { allowLegacy: true }) -
      scoreItem(a, parsed, { allowLegacy: true })
  );
}

function buildAlternativesList(
  slot: EquipSlot,
  chosen: TransmogItem,
  parsed: ParsedPrompt,
  anchorPalette?: AnchorPalette
): TransmogItem[] {
  const paletteRef: AnchorPalette | undefined =
    anchorPalette ??
    (chosen.visual.colorFamily || chosen.visual.paletteHsl || getItemPalette3d(chosen)
      ? makeAnchorPalette(chosen)
      : undefined);

  const candidates = getSlotCandidates(slot, parsed)
    .filter((c) => c.id !== chosen.id)
    .sort(
      (a, b) =>
        scoreItem(b, parsed, {
          allowLegacy: !parsed.constraints.obtainableOnly,
          anchorPalette: paletteRef,
        }) -
        scoreItem(a, parsed, {
          allowLegacy: !parsed.constraints.obtainableOnly,
          anchorPalette: paletteRef,
        })
    );

  // Deduplicate by name so alternatives show distinct models, strongly preferring theme/prompt matches
  const unique: TransmogItem[] = [];
  const seenNames = new Set<string>([chosen.name]);
  if (chosen.modernAlternativeId) {
    const modern = getItemById(chosen.modernAlternativeId);
    if (modern && modern.id !== chosen.id) {
      unique.push(modern);
      seenNames.add(modern.name);
    }
  }
  for (const cand of candidates) {
    if (seenNames.has(cand.name)) continue;
    seenNames.add(cand.name);
    unique.push(cand);
    if (unique.length >= 6) break;
  }
  return unique;
}

export function computeApproachMetricsAndUrls(
  approach: TransmogApproach,
  parsed: ParsedPrompt,
  hideHead = false,
  hideBack = false,
  hiddenSlots?: EquipSlot[]
): TransmogApproach {
  const hiddenSet = new Set<EquipSlot>(hiddenSlots ?? parsed.constraints.hiddenSlots ?? []);
  if (hideHead) hiddenSet.add('head');
  if (hideBack) hiddenSet.add('back');
  const hiddenList = Array.from(hiddenSet);

  const activeEntries = VISIBLE_SLOTS.map((slot) => approach.slots[slot]).filter(
    (entry): entry is SlotAssignment => Boolean(entry && entry.item)
  );

  const visibleForMetrics = activeEntries.filter((e) => !hiddenSet.has(e.slot));

  const count = Math.max(1, visibleForMetrics.length);
  const avgFidelity = Math.round(
    visibleForMetrics.reduce((acc, e) => acc + e.item.fidelityScore, 0) / count
  );
  const modernCount = visibleForMetrics.filter((e) => e.item.fidelityScore >= 85).length;
  const uniqueExpansions = Array.from(
    new Set(visibleForMetrics.map((e) => e.item.expansion))
  );
  const uniqueSources = new Set(visibleForMetrics.map((e) => e.item.source.sourceLabel));

  const obtainableNowCount = visibleForMetrics.filter(
    (e) => e.item.source.category === 'obtainable'
  ).length;
  const seasonalCount = visibleForMetrics.filter(
    (e) => e.item.source.category === 'seasonal'
  ).length;
  const legacyCount = visibleForMetrics.filter(
    (e) => e.item.source.category === 'legacy'
  ).length;
  const lowPolyFlagCount = visibleForMetrics.filter(
    (e) => e.item.isLowPolyWarning || e.item.fidelityScore < 65
  ).length;

  const wowheadUrl = buildWowheadDressingRoomUrl({
    raceId: parsed.race.id,
    gender: parsed.gender,
    classId: parsed.wowClass.id,
    slots: approach.slots,
    hideHead,
    hideBack,
    hiddenSlots: hiddenList,
  });

  const wowheadParamsDisplay = formatWowheadParams(
    parsed.race.id,
    parsed.gender,
    parsed.wowClass.id
  );
  const ingameOutfitMacro = buildIngameOutfitMacro(
    approach.slots,
    hideHead,
    hideBack,
    hiddenList
  );

  return {
    ...approach,
    metrics: {
      averageFidelity: avgFidelity,
      modernPolyPercent: Math.round((modernCount / count) * 100),
      uniqueExpansions,
      uniqueSourcesCount: uniqueSources.size,
      obtainableNowCount,
      seasonalCount,
      legacyCount,
      lowPolyFlagCount,
    },
    wowheadUrl,
    wowheadParamsDisplay,
    ingameOutfitMacro,
  };
}

/**
 * APPROACH 1: Mixed-Source Custom (Original)
 * Synthesizes an original ensemble strictly blended across 4+ distinct expansions,
 * honoring every natural-language silhouette, weapon, and availability directive.
 */
function buildApproach1MixedCustom(
  parsed: ParsedPrompt,
  excludeItemIds?: Set<number>
): TransmogApproach {
  const slots = {} as Record<EquipSlot, SlotAssignment>;
  const usedExpansions = new Set<ExpansionId>();
  const usedSetCounts = new Map<string, number>();
  const c = parsed.constraints;

  const buildOrder: EquipSlot[] = [
    'shoulder',
    'chest',
    'head',
    'legs',
    'mainHand',
    'offHand',
    'waist',
    'hands',
    'feet',
    'back',
    'wrist',
  ];

  // Only apply the curated Dark Iron Lightning signature blend on Option 1 when the user
  // hasn't entered custom aesthetic/color/lore keywords.
  const hasCustomAestheticKeywords =
    (c.promptKeywords?.length ?? 0) > 0 ||
    c.colorKeywords.length > 0 ||
    c.loreKeywords.length > 0;
  const isSignatureDarkIronLightningShaman =
    !excludeItemIds?.size &&
    parsed.race.id === 34 &&
    parsed.wowClass.id === 7 &&
    parsed.primaryTheme === 'lightning' &&
    !c.preferMinimalGlow &&
    !hasCustomAestheticKeywords;

  const hasCustomWeaponRequest =
    c.preferredWeaponSubtypes.length > 0 || c.avoidWeaponSubtypes.length > 0;

  const signatureOverrides: Partial<Record<EquipSlot, { id: number; rationale: string }>> =
    isSignatureDarkIronLightningShaman
      ? {
          shoulder: {
            id: 249977, // Midnight: Tempests of the Primal Core
            rationale:
              'Midnight-era 100% pixel-density focal anchor—spinning primal cores bridge Dark Iron basalt with crackling arc lightning.',
          },
          head: {
            id: 220699, // TWW: Deep Stormrider's Helmet
            rationale:
              'Khaz Algar dwarven storm-visor frames a Dark Iron Dwarf beard cleanly without clipping.',
          },
          chest: {
            id:
              parsed.includeLegacyIfEarned && !c.obtainableOnly
                ? 148335
                : 229265,
            rationale:
              parsed.includeLegacyIfEarned && !c.obtainableOnly
                ? 'Veteran Legion S5–7 Elite PvP chest (Legacy/Unobtainable—active modern swap ready below).'
                : 'Liberation of Undermine Gale Sovereign mail bridges dark cobalt plating with gilded dwarven trim.',
          },
          back: {
            id: 199450,
            rationale:
              'Dragonflight Primal Storms cloak adds wind-tattered storm gradients behind the broad dwarven shoulders.',
          },
          waist: {
            id: 161012,
            rationale:
              'Battle for Azeroth Dark Iron Heritage anvil buckle grounds the silhouette in authentic Blackrock craftsmanship.',
          },
          hands: {
            id: 200398,
            rationale:
              'Dragonflight Primalist gauntlets reinforce the stormy steel-and-cobalt forearm profile.',
          },
          // Only apply the kilt override when user did NOT request "no kilt / pants only"
          ...(!c.avoidRobeOrKilt
            ? {
                legs: {
                  id: 135659,
                  rationale:
                    'Legion PvP Vindictive Ringmail kilt delivers classic Elemental Shaman battlemage lines for 12 Marks of Honor.',
                },
              }
            : {}),
          feet: {
            id: 195517,
            rationale:
              'Vault of the Incarnates Thunderhooves lock in heavy metallic boot geometry at Dragonflight texture resolution.',
          },
          wrist: {
            id: 161015,
            rationale: 'Racial Dark Iron bracers tie forearm seams seamlessly into gauntlets.',
          },
          // Only apply fist/ward overrides when user did NOT request a different weapon subtype (e.g., axes, mace, staff)
          ...(!hasCustomWeaponRequest
            ? {
                mainHand: {
                  id: 128935,
                  rationale:
                    "Aman'Thul's Titan-forged storm claw remains the single highest-impact Elemental lightning weapon silhouette.",
                },
                offHand: {
                  id: 128936,
                  rationale:
                    'Floating Titan storm ward complements stocky dwarven shields without obscuring the chest or belt.',
                },
              }
            : {}),
        }
      : {};

  let anchorPalette: AnchorPalette | undefined;

  for (const slot of buildOrder) {
    const sig = signatureOverrides[slot];
    if (sig) {
      const item = getItemById(sig.id);
      if (item && isItemCompatible(item, parsed)) {
        usedExpansions.add(item.expansion);
        if (item.setId) usedSetCounts.set(item.setId, (usedSetCounts.get(item.setId) ?? 0) + 1);
        if (!anchorPalette && (item.visual.colorFamily || item.visual.paletteHsl || item.visual.metalTrim)) {
          anchorPalette = makeAnchorPalette(item);
        }
        slots[slot] = {
          slot,
          item,
          rationale: sig.rationale,
          alternatives: buildAlternativesList(slot, item, parsed, anchorPalette),
        };
        continue;
      }
    }

    const rawCandidates = getSlotCandidates(slot, parsed);
    if (rawCandidates.length === 0) continue;
    const filteredCandidates =
      excludeItemIds && excludeItemIds.size > 0
        ? rawCandidates.filter((cand) => !excludeItemIds.has(cand.id))
        : rawCandidates;
    const candidates = filteredCandidates.length > 0 ? filteredCandidates : rawCandidates;

    // If mainHand ended up being a 2H weapon, skip offHand cleanly
    if (slot === 'offHand' && slots.mainHand && isTwoHandedWeapon(slots.mainHand.item)) {
      continue;
    }

    const ranked = [...candidates].sort((a, b) => {
      const scoreA = scoreItem(a, parsed, {
        penalizeExpansions: usedExpansions,
        penalizeSetIds: usedSetCounts,
        allowLegacy: parsed.includeLegacyIfEarned && !c.obtainableOnly,
        anchorPalette,
      });
      const scoreB = scoreItem(b, parsed, {
        penalizeExpansions: usedExpansions,
        penalizeSetIds: usedSetCounts,
        allowLegacy: parsed.includeLegacyIfEarned && !c.obtainableOnly,
        anchorPalette,
      });
      return scoreB - scoreA;
    });

    const chosen = ranked[0];
    usedExpansions.add(chosen.expansion);
    if (chosen.setId) {
      usedSetCounts.set(chosen.setId, (usedSetCounts.get(chosen.setId) ?? 0) + 1);
    }
    if (!anchorPalette && (chosen.visual.colorFamily || chosen.visual.paletteHsl || chosen.visual.metalTrim)) {
      anchorPalette = makeAnchorPalette(chosen);
    }

    const themeLabel = parsed.primaryTheme
      ? THEME_PALETTES[parsed.primaryTheme].label
      : 'your description';
    const colorNote = chosen.visual.colorFamily ? ` (${chosen.visual.colorFamily} palette)` : '';
    let rationale: string;
    if (chosen.raceRestriction?.includes(parsed.race.id)) {
      rationale = `Racial ${parsed.race.name} heritage accent grounding the mixed-era silhouette.`;
    } else if (slot === 'legs' && c.avoidRobeOrKilt) {
      rationale = `Honors your no-kilt directive with high-poly ${chosen.expansion.toUpperCase()} trousers${colorNote} matching ${themeLabel.toLowerCase()}.`;
    } else if (
      (slot === 'mainHand' || slot === 'offHand') &&
      c.preferredWeaponSubtypes.length > 0 &&
      matchesWeaponSubtype(chosen, c.preferredWeaponSubtypes)
    ) {
      rationale = `Matched your requested ${chosen.weaponSubtype?.replace('1h-', '1H ').replace('2h-', '2H ') ?? 'weapon'} directive from ${chosen.source.sourceLabel}${colorNote}.`;
    } else {
      rationale = `Color-harmonized ${chosen.expansion.toUpperCase()} piece${colorNote} from ${chosen.source.sourceLabel} (${chosen.fidelityScore}/100 fidelity).`;
    }

    slots[slot] = {
      slot,
      item: chosen,
      rationale,
      alternatives: buildAlternativesList(slot, chosen, parsed, anchorPalette),
    };
  }

  const focalColor = anchorPalette?.family
    ? anchorPalette.family.charAt(0).toUpperCase() + anchorPalette.family.slice(1)
    : undefined;
  const themeTitle = parsed.primaryTheme
    ? THEME_PALETTES[parsed.primaryTheme].label.split(' ')[0]
    : focalColor ??
      (c.colorKeywords[0]
        ? c.colorKeywords[0].charAt(0).toUpperCase() + c.colorKeywords[0].slice(1)
        : 'Custom');
  const conceptName = isSignatureDarkIronLightningShaman
    ? c.avoidRobeOrKilt
      ? 'Blackrock Stormcaller — Armored Vanguard'
      : 'Blackrock Stormcaller — Multi-Era Synthesis'
    : `${parsed.race.name} ${themeTitle} ${parsed.wowClass.name}`;

  const baseApproach: TransmogApproach = {
    id: 'mixed-custom',
    badge: 'Path 1 · Grounded & Practical',
    title: 'Grounded & Practical',
    conceptName,
    summary: `A low-fantasy, battle-worn take blending realistic materials and minimal glow across ${usedExpansions.size}+ expansions while keeping silhouette and metal finish locked.`,
    designPhilosophy:
      'Prioritizes authentic, practical silhouettes—understated proportions, weathered textures, and subdued color harmony without oversized fantasy clutter.',
    available: true,
    slots,
    metrics: {
      averageFidelity: 0,
      modernPolyPercent: 0,
      uniqueExpansions: [],
      uniqueSourcesCount: 0,
      obtainableNowCount: 0,
      seasonalCount: 0,
      legacyCount: 0,
      lowPolyFlagCount: 0,
    },
    wowheadUrl: '',
    wowheadParamsDisplay: '',
    ingameOutfitMacro: '',
  };

  return computeApproachMetricsAndUrls(
    baseApproach,
    parsed,
    c.hideHeadRequested,
    c.hideBackRequested
  );
}

/**
 * APPROACH 2: Curated Masterpiece (Mixed / Partial Hybrid)
 * Locks a commanding 2–3 piece visual anchor from a top high-poly set,
 * then blends external pieces across other eras & racial heritage.
 */
function buildApproach2CuratedHybrid(
  parsed: ParsedPrompt,
  excludeSetIds?: Set<string>
): TransmogApproach | null {
  const slots = {} as Record<EquipSlot, SlotAssignment>;
  const c = parsed.constraints;
  const catalog = getFullCatalog();

  const shoulderCandidates = getSlotCandidates('shoulder', parsed)
    .filter(
      (i) =>
        Boolean(i.setId) &&
        !i.isLowPolyWarning &&
        i.source.category !== 'legacy' &&
        !(excludeSetIds && i.setId && excludeSetIds.has(i.setId))
    )
    .sort((a, b) => scoreItem(b, parsed) - scoreItem(a, parsed));

  const skybreakerAnchor =
    !excludeSetIds?.has('skybreaker-mythic') &&
    parsed.wowClass.id === 7 &&
    parsed.primaryTheme === 'lightning' &&
    !c.preferMinimalGlow
      ? getItemById(147180)
      : undefined;

  const anchorShoulder = skybreakerAnchor ?? shoulderCandidates[0];
  if (!anchorShoulder && excludeSetIds && excludeSetIds.size > 0) {
    return null;
  }
  const anchorSetId = anchorShoulder?.setId;
  const anchorSetName = anchorShoulder?.setName ?? 'High-Fidelity Anchor Set';

  // If user requested no-kilt, use hands + chest (non-robe) as companions instead of legs kilt!
  const anchorSlots: EquipSlot[] = c.avoidRobeOrKilt
    ? ['shoulder', 'hands', 'chest']
    : ['shoulder', 'legs', 'hands'];
  const usedExternalExpansions = new Set<ExpansionId>();

  if (anchorShoulder) {
    slots.shoulder = {
      slot: 'shoulder',
      item: anchorShoulder,
      isAnchorPiece: true,
      rationale: `Primary 3-piece silhouette anchor (${anchorSetName})—establishes unmistakable class presence and sculpted detail.`,
      alternatives: buildAlternativesList('shoulder', anchorShoulder, parsed),
    };
  }

  for (const anchorSlot of anchorSlots.slice(1)) {
    const match = catalog.find(
      (i) =>
        i.setId === anchorSetId &&
        i.slot === anchorSlot &&
        isItemCompatible(i, parsed) &&
        !(c.avoidRobeOrKilt && isItemRobeOrKilt(i))
    );
    if (match) {
      slots[anchorSlot] = {
        slot: anchorSlot,
        item: match,
        isAnchorPiece: true,
        rationale: `Anchor set companion (${anchorSetName}) locking consistent metallic shading across the silhouette.`,
        alternatives: buildAlternativesList(anchorSlot, match, parsed),
      };
    }
  }

  const hasCustomWeaponRequest =
    c.preferredWeaponSubtypes.length > 0 || c.avoidWeaponSubtypes.length > 0;

  for (const slot of VISIBLE_SLOTS) {
    if (slots[slot] || slot === 'shirt' || slot === 'tabard') continue;

    if (slot === 'offHand' && slots.mainHand && isTwoHandedWeapon(slots.mainHand.item)) {
      continue;
    }

    const candidates = getSlotCandidates(slot, parsed);
    if (candidates.length === 0) continue;

    const externalOnly = candidates.filter((cand) => cand.setId !== anchorSetId);
    const pool = externalOnly.length > 0 ? externalOnly : candidates;

    let chosen: TransmogItem | undefined;
    if (parsed.race.id === 34 && slot === 'waist') {
      chosen = pool.find((i) => i.id === 161012);
    } else if (
      parsed.race.id === 34 &&
      parsed.wowClass.id === 7 &&
      parsed.primaryTheme === 'lightning' &&
      !c.preferMinimalGlow
    ) {
      const hybridPicks: Partial<Record<EquipSlot, number>> = {
        head: 229262,
        chest: 161010,
        back: 220697,
        feet: 195517,
        wrist: 220703,
        ...(!hasCustomWeaponRequest ? { mainHand: 200180 } : {}),
      };
      const pickId = hybridPicks[slot];
      if (pickId) chosen = pool.find((i) => i.id === pickId);
    }

    if (!chosen) {
      const ranked = [...pool].sort(
        (a, b) =>
          scoreItem(b, parsed, {
            penalizeExpansions: usedExternalExpansions,
            allowLegacy: false,
          }) -
          scoreItem(a, parsed, {
            penalizeExpansions: usedExternalExpansions,
            allowLegacy: false,
          })
      );
      chosen = ranked[0];
    }

    usedExternalExpansions.add(chosen.expansion);
    slots[slot] = {
      slot,
      item: chosen,
      isAnchorPiece: false,
      rationale: chosen.raceRestriction?.includes(parsed.race.id)
        ? `External ${parsed.race.name} racial accent fusing clan identity directly into the ${anchorSetName} anchor.`
        : `High-poly external accent from ${chosen.source.sourceLabel} engineered to complement ${anchorSetName} without full-set monotony.`,
      alternatives: buildAlternativesList(slot, chosen, parsed),
    };
  }

  const baseApproach: TransmogApproach = {
    id: 'curated-hybrid',
    badge: 'Path 2 · Heroic & Iconic',
    title: 'Heroic & Iconic',
    conceptName: `${anchorSetName.replace(/\s*\([^)]*\)/, '')} × ${parsed.race.name} Champion`,
    summary: `A classic Warcraft champion silhouette anchoring 2–3 signature pieces from ${anchorSetName} with high-detail accents and rich color coordination across all slots.`,
    designPhilosophy:
      'Delivers unmistakable heroic presence—richer ornate detailing, balanced fantasy accents, and a commanding focal silhouette without full-set monotony.',
    available: true,
    anchorSetName,
    slots,
    metrics: {
      averageFidelity: 0,
      modernPolyPercent: 0,
      uniqueExpansions: [],
      uniqueSourcesCount: 0,
      obtainableNowCount: 0,
      seasonalCount: 0,
      legacyCount: 0,
      lowPolyFlagCount: 0,
    },
    wowheadUrl: '',
    wowheadParamsDisplay: '',
    ingameOutfitMacro: '',
  };

  return computeApproachMetricsAndUrls(
    baseApproach,
    parsed,
    c.hideHeadRequested,
    c.hideBackRequested
  );
}

/**
 * APPROACH 3: Iconic Full-Tier / Ensemble (The Complete Concept)
 * Included IF AND ONLY IF an undeniable, world-class thematic tier set matches
 * the user's exact class and theme.
 */
function buildApproach3IconicTier(parsed: ParsedPrompt): TransmogApproach {
  const c = parsed.constraints;
  const matchingTiers = parsed.primaryTheme
    ? ICONIC_TIER_SETS.filter(
        (tier) =>
          tier.classId === parsed.wowClass.id &&
          tier.themes.includes(parsed.primaryTheme!)
      )
    : [];

  const bestTier: IconicTierDefinition | undefined = matchingTiers.sort((a, b) => {
    const aExact = a.themes[0] === parsed.primaryTheme ? 1 : 0;
    const bExact = b.themes[0] === parsed.primaryTheme ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    if (
      parsed.styleDescriptors.includes('pvp') ||
      parsed.styleDescriptors.includes('gladiator')
    ) {
      if (a.id.includes('vindictive')) return -1;
      if (b.id.includes('vindictive')) return 1;
    }
    return 0;
  })[0];

  if (!bestTier) {
    // Always available! Exclude Direction 1's primary focal pieces so Direction 3 builds a distinct alternate concept
    const firstPass = buildApproach1MixedCustom(parsed);
    const excludeFocal = new Set<number>(
      (['head', 'shoulder', 'chest', 'mainHand'] as EquipSlot[])
        .map((s) => firstPass.slots[s]?.item?.id)
        .filter((id): id is number => typeof id === 'number')
    );
    const altBuild = buildApproach1MixedCustom(parsed, excludeFocal);
    return {
      ...altBuild,
      id: 'iconic-tier',
      badge: 'Path 3 · Bold Twist / Set',
      title: 'Bold Twist / Set',
      conceptName: `${parsed.race.name} Bold Alternate`,
      summary: `A bolder, alternate-anchor creative twist on your prompt using a distinct focal silhouette and palette compared to Directions 1 and 2.`,
      designPhilosophy:
        'Explores a striking alternate colorway, bolder silhouette, or cohesive set-anchored ensemble so you always have 3 genuinely distinct visual directions to compare.',
      available: true,
      unavailableReason: undefined,
    };
  }

  const slots = {} as Record<EquipSlot, SlotAssignment>;
  for (const slot of VISIBLE_SLOTS) {
    if ((slot === 'shirt' || slot === 'tabard') && !bestTier.itemIds[slot]) {
      continue;
    }
    if (slot === 'offHand' && slots.mainHand && isTwoHandedWeapon(slots.mainHand.item)) {
      continue;
    }
    if (
      slot === 'offHand' &&
      (parsed.wowClass.id === 3 || parsed.resolvedCharacter?.equippedWeaponMode === '2h')
    ) {
      continue;
    }

    const explicitId = bestTier.itemIds[slot];
    let item = explicitId ? getItemById(explicitId) : undefined;

    // Respect explicit weapon subtype requests even on Direction 3
    if (
      item &&
      (slot === 'mainHand' || slot === 'offHand') &&
      c.preferredWeaponSubtypes.length > 0 &&
      !matchesWeaponSubtype(item, c.preferredWeaponSubtypes)
    ) {
      item = undefined;
    }

    if (!item) {
      const fallbackPool = getSlotCandidates(slot, parsed).sort(
        (a, b) => scoreItem(b, parsed) - scoreItem(a, parsed)
      );
      item = fallbackPool[0];
    }
    if (!item) continue;

    const belongsToTier = item.setId === bestTier.id;
    slots[slot] = {
      slot,
      item,
      isAnchorPiece: belongsToTier,
      rationale: belongsToTier
        ? `Core piece of the unified ${bestTier.name} full-tier ensemble.`
        : `Curated high-poly matching accent completing the ${bestTier.name} look.`,
      alternatives: buildAlternativesList(slot, item, parsed),
    };
  }

  const baseApproach: TransmogApproach = {
    id: 'iconic-tier',
    badge: 'Path 3 · Bold Twist / Set',
    title: 'Bold Twist / Set',
    conceptName: bestTier.name,
    summary: bestTier.whyUndeniable,
    designPhilosophy: bestTier.subtitle,
    available: true,
    anchorSetName: bestTier.name,
    historicalEnsembleNote: bestTier.historicalNotes,
    slots,
    metrics: {
      averageFidelity: 0,
      modernPolyPercent: 0,
      uniqueExpansions: [],
      uniqueSourcesCount: 0,
      obtainableNowCount: 0,
      seasonalCount: 0,
      legacyCount: 0,
      lowPolyFlagCount: 0,
    },
    wowheadUrl: '',
    wowheadParamsDisplay: '',
    ingameOutfitMacro: '',
  };

  return computeApproachMetricsAndUrls(
    baseApproach,
    parsed,
    c.hideHeadRequested,
    c.hideBackRequested
  );
}

/**
 * Prepares compact pre-filtered top candidates per slot for Stage-2 Grounded Gemini Curation.
 */
export function buildClientCandidatesForAi(
  parsed: ParsedPrompt
): Partial<Record<EquipSlot, TransmogItem[]>> {
  const result: Partial<Record<EquipSlot, TransmogItem[]>> = {};
  for (const slot of VISIBLE_SLOTS) {
    const candidates = getSlotCandidates(slot, parsed)
      .sort(
        (a, b) =>
          scoreItem(b, parsed, {
            allowLegacy: parsed.includeLegacyIfEarned && !parsed.constraints.obtainableOnly,
          }) -
          scoreItem(a, parsed, {
            allowLegacy: parsed.includeLegacyIfEarned && !parsed.constraints.obtainableOnly,
          })
      )
      .slice(0, 12);
    if (candidates.length > 0) {
      result[slot] = candidates;
    }
  }
  return result;
}

/**
 * Applies Stage-1 constraints + Stage-2 verified Item IDs from Gemini onto a ForgeResult,
 * recomputing metrics and Wowhead v15 URLs cleanly.
 */
export function applyAiCuratedResult(
  baseResult: ForgeResult,
  stage1: (Partial<PromptConstraints> & { artDirectionBrief?: import('../types/transmog').ArtDirectionBrief }) | undefined,
  aiApproaches: {
    id: string;
    conceptName?: string;
    aiCommentary?: string;
    anchorSlots?: string[];
    colorAudit?: string;
    picks?: Record<string, { id: number; rationale?: string }>;
  }[]
): ForgeResult {
  const mergedConstraints: PromptConstraints = {
    ...baseResult.parsed.constraints,
    ...(stage1
      ? {
          avoidRobeOrKilt:
            typeof stage1.avoidRobeOrKilt === 'boolean'
              ? stage1.avoidRobeOrKilt
              : baseResult.parsed.constraints.avoidRobeOrKilt,
          preferRobeOrKilt:
            typeof stage1.preferRobeOrKilt === 'boolean'
              ? stage1.preferRobeOrKilt
              : baseResult.parsed.constraints.preferRobeOrKilt,
          preferredWeaponSubtypes:
            Array.isArray(stage1.preferredWeaponSubtypes) &&
            stage1.preferredWeaponSubtypes.length > 0
              ? stage1.preferredWeaponSubtypes
              : baseResult.parsed.constraints.preferredWeaponSubtypes,
          avoidWeaponSubtypes:
            Array.isArray(stage1.avoidWeaponSubtypes) && stage1.avoidWeaponSubtypes.length > 0
              ? stage1.avoidWeaponSubtypes
              : baseResult.parsed.constraints.avoidWeaponSubtypes,
          hideHeadRequested:
            typeof stage1.hideHeadRequested === 'boolean'
              ? stage1.hideHeadRequested
              : baseResult.parsed.constraints.hideHeadRequested,
          hideBackRequested:
            typeof stage1.hideBackRequested === 'boolean'
              ? stage1.hideBackRequested
              : baseResult.parsed.constraints.hideBackRequested,
          hiddenSlots:
            Array.isArray(stage1.hiddenSlots) && stage1.hiddenSlots.length > 0
              ? Array.from(
                  new Set([
                    ...baseResult.parsed.constraints.hiddenSlots,
                    ...stage1.hiddenSlots,
                  ])
                )
              : baseResult.parsed.constraints.hiddenSlots,
          obtainableOnly:
            typeof stage1.obtainableOnly === 'boolean'
              ? stage1.obtainableOnly
              : baseResult.parsed.constraints.obtainableOnly,
          preferMinimalGlow:
            typeof stage1.preferMinimalGlow === 'boolean'
              ? stage1.preferMinimalGlow
              : baseResult.parsed.constraints.preferMinimalGlow,
          colorKeywords:
            Array.isArray(stage1.colorKeywords) && stage1.colorKeywords.length > 0
              ? stage1.colorKeywords
              : baseResult.parsed.constraints.colorKeywords,
          loreKeywords:
            Array.isArray(stage1.loreKeywords) && stage1.loreKeywords.length > 0
              ? stage1.loreKeywords
              : baseResult.parsed.constraints.loreKeywords,
          creativeBrief:
            typeof stage1.creativeBrief === 'string' && stage1.creativeBrief.trim()
              ? stage1.creativeBrief.trim()
              : baseResult.parsed.constraints.creativeBrief,
        }
      : {}),
  };

  const nextParsed: ParsedPrompt = {
    ...baseResult.parsed,
    constraints: mergedConstraints,
  };

  const nextApproaches = baseResult.approaches.map((app) => {
    const match = aiApproaches.find((a) => a.id === app.id);
    if (!match || !app.available) return app;

    const anchorSlotSet = new Set(match.anchorSlots ?? []);
    const updatedSlots: Partial<Record<EquipSlot, SlotAssignment>> = { ...app.slots };
    let aiAnchorPalette: AnchorPalette | undefined;

    if (match.picks) {
      // Capture anchor palette from first AI anchor pick for color-coordinated alternatives
      for (const aSlot of match.anchorSlots ?? ['chest', 'shoulder', 'head', 'mainHand']) {
        const pick = match.picks[aSlot];
        const verified = pick && typeof pick.id === 'number' ? getItemById(pick.id) : undefined;
        if (verified) {
          aiAnchorPalette = makeAnchorPalette(verified);
          break;
        }
      }

      for (const slot of VISIBLE_SLOTS) {
        const pick = match.picks[slot];
        if (pick && typeof pick.id === 'number') {
          const verifiedItem = getItemById(pick.id);
          if (verifiedItem && verifiedItem.slot === slot && isItemCompatible(verifiedItem, nextParsed)) {
            updatedSlots[slot] = {
              slot,
              item: verifiedItem,
              isAnchorPiece: anchorSlotSet.has(slot) || app.slots[slot]?.isAnchorPiece,
              rationale:
                pick.rationale && pick.rationale.trim()
                  ? pick.rationale.trim()
                  : `Curated by Gemini Art Director from ${verifiedItem.source.sourceLabel} (${verifiedItem.fidelityScore}/100 fidelity).`,
              alternatives: buildAlternativesList(slot, verifiedItem, nextParsed, aiAnchorPalette),
            };
            continue;
          }
        }

        // Never leave a stale, unrelated pre-AI local piece in a visible slot if AI omitted it
        if (
          slot !== 'shirt' &&
          slot !== 'tabard' &&
          !(mergedConstraints.hiddenSlots ?? []).includes(slot) &&
          aiAnchorPalette
        ) {
          const reharmonized = getSlotCandidates(slot, nextParsed).sort(
            (a, b) =>
              scoreItem(b, nextParsed, { anchorPalette: aiAnchorPalette }) -
              scoreItem(a, nextParsed, { anchorPalette: aiAnchorPalette })
          )[0];
          if (reharmonized) {
            updatedSlots[slot] = {
              slot,
              item: reharmonized,
              isAnchorPiece: false,
              rationale: `Anchor-harmonized ${slot} matching ${aiAnchorPalette.metalFinish || aiAnchorPalette.family || 'outfit palette'}.`,
              alternatives: buildAlternativesList(slot, reharmonized, nextParsed, aiAnchorPalette),
            };
          }
        }
      }
      // If Gemini picked a 2H weapon in mainHand, drop offHand cleanly
      if (updatedSlots.mainHand && isTwoHandedWeapon(updatedSlots.mainHand.item)) {
        delete updatedSlots.offHand;
      }
    }

    const brief = stage1?.artDirectionBrief
      ? {
          ...stage1.artDirectionBrief,
          colorAudit: match.colorAudit || stage1.artDirectionBrief.colorAudit,
        }
      : undefined;

    const updatedPrimary = computeApproachMetricsAndUrls(
      {
        ...app,
        variants: undefined,
        conceptName: match.conceptName?.trim() || app.conceptName,
        aiCommentary: match.aiCommentary?.trim() || app.aiCommentary,
        artDirectionBrief: brief ?? app.artDirectionBrief,
        slots: updatedSlots as Record<EquipSlot, SlotAssignment>,
      },
      nextParsed,
      mergedConstraints.hideHeadRequested,
      mergedConstraints.hideBackRequested,
      mergedConstraints.hiddenSlots
    );

    const nextVariants =
      app.variants && app.variants.length > 0
        ? [updatedPrimary, ...app.variants.slice(1)]
        : undefined;

    return nextVariants ? { ...updatedPrimary, variants: nextVariants } : updatedPrimary;
  });

  return {
    ...baseResult,
    parsed: nextParsed,
    approaches: nextApproaches,
    engineMode: 'gemini-enhanced',
    catalogSize: getCatalogSize(),
  };
}

function countDistinctSlots(a: TransmogApproach, b: TransmogApproach): number {
  let diff = 0;
  for (const slot of VISIBLE_SLOTS) {
    if (a.slots[slot]?.item?.id !== b.slots[slot]?.item?.id) diff++;
  }
  return diff;
}

function buildApproach1WithVariants(parsed: ParsedPrompt): TransmogApproach {
  const v1 = buildApproach1MixedCustom(parsed);
  const variants: TransmogApproach[] = [v1];
  const excluded = new Set<number>();

  for (const attempt of [2, 3]) {
    const prev = variants[variants.length - 1];
    for (const focalSlot of ['shoulder', 'chest', 'head', 'legs', 'mainHand'] as EquipSlot[]) {
      const id = prev.slots[focalSlot]?.item?.id;
      if (id) excluded.add(id);
    }
    const next = buildApproach1MixedCustom(parsed, excluded);
    const isDistinct = variants.every((existing) => countDistinctSlots(existing, next) >= 5);
    if (isDistinct) {
      // Ensure conceptName is visually distinguishable if two variants share a color family
      if (variants.some((v) => v.conceptName === next.conceptName)) {
        const expTag = next.slots.shoulder?.item?.expansion?.toUpperCase() || `Option ${attempt}`;
        next.conceptName = `${next.conceptName} (${expTag})`;
      }
      variants.push(next);
    }
  }

  return variants.length > 1 ? { ...v1, variants } : v1;
}

function buildApproach2WithVariants(parsed: ParsedPrompt): TransmogApproach {
  const v1 = buildApproach2CuratedHybrid(parsed)!;
  const variants: TransmogApproach[] = [v1];
  const usedSets = new Set<string>();
  const firstSetId = v1.slots.shoulder?.item?.setId;
  if (firstSetId) usedSets.add(firstSetId);

  for (let i = 0; i < 2; i++) {
    const next = buildApproach2CuratedHybrid(parsed, usedSets);
    if (!next) break;
    const nextSetId = next.slots.shoulder?.item?.setId;
    if (nextSetId) usedSets.add(nextSetId);
    const isDistinct =
      next.anchorSetName !== v1.anchorSetName &&
      variants.every((existing) => countDistinctSlots(existing, next) >= 4);
    if (isDistinct) {
      variants.push(next);
    }
  }

  return variants.length > 1 ? { ...v1, variants } : v1;
}

function buildApproach3WithVariants(parsed: ParsedPrompt): TransmogApproach {
  const primary = buildApproach3IconicTier(parsed);
  if (!primary.available || !parsed.primaryTheme) return primary;

  const matchingTiers = ICONIC_TIER_SETS.filter(
    (tier) =>
      tier.classId === parsed.wowClass.id &&
      tier.themes.includes(parsed.primaryTheme!)
  );
  if (matchingTiers.length <= 1) return primary;

  // Build additional iconic tier variants for any other matching tiers (up to 3 total)
  const variants: TransmogApproach[] = [primary];
  for (const tier of matchingTiers.slice(0, 3)) {
    if (tier.name === primary.anchorSetName || tier.name === primary.conceptName) continue;
    const altParsed: ParsedPrompt = {
      ...parsed,
      styleDescriptors: tier.id.includes('vindictive')
        ? [...parsed.styleDescriptors, 'pvp']
        : parsed.styleDescriptors.filter((d) => d !== 'pvp' && d !== 'gladiator'),
    };
    const alt = buildApproach3IconicTier(altParsed);
    if (alt.available && alt.conceptName !== primary.conceptName && !variants.some((v) => v.conceptName === alt.conceptName)) {
      variants.push(alt);
    }
  }

  return variants.length > 1 ? { ...primary, variants } : primary;
}

/**
 * Main entry point: synthesizes all 3 strategic transmog approaches (each with multiple
 * distinct, meaningful variations when the catalog supports them).
 */
export function forgeTransmogOptions(parsed: ParsedPrompt): ForgeResult {
  const approach1 = buildApproach1WithVariants(parsed);
  const approach2 = buildApproach2WithVariants(parsed);
  const approach3 = buildApproach3WithVariants(parsed);

  return {
    parsed,
    approaches: [approach1, approach2, approach3],
    generatedAt: new Date().toISOString(),
    engineMode: 'grounded-local',
    catalogSize: getCatalogSize(),
  };
}
