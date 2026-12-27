import { ICONIC_TIER_SETS } from '../data/iconicTierSets';
import { getItemById, ITEM_CATALOG } from '../data/itemCatalog';
import { SLOT_ORDER, THEME_PALETTES } from '../data/wowMetadata';
import type {
  EquipSlot,
  ExpansionId,
  ForgeResult,
  IconicTierDefinition,
  ParsedPrompt,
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
  // Check armor type compatibility (Cosmetic fits all classes, weapons/back/cosmetic too)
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

/**
 * Multi-factor scoring function balancing Theme Synergy, Model Fidelity / Pixel Density,
 * Racial/Class Identity, and Active Obtainability.
 */
function scoreItem(
  item: TransmogItem,
  parsed: ParsedPrompt,
  options?: {
    preferExpansions?: Set<ExpansionId>;
    penalizeExpansions?: Set<ExpansionId>;
    penalizeSetIds?: Map<string, number>;
    allowLegacy?: boolean;
  }
): number {
  let score = 0;

  // 1. Theme Alignment (heavy weight)
  if (item.themes[0] === parsed.primaryTheme) {
    score += 48;
  } else if (item.themes.includes(parsed.primaryTheme)) {
    score += 35;
  }
  if (parsed.secondaryTheme && item.themes.includes(parsed.secondaryTheme)) {
    score += 14;
  }

  // 2. Model Fidelity & Pixel Density (Legion 88+ through Midnight 100 strongly favored)
  score += item.fidelityScore * 0.55;
  if (item.isLowPolyWarning || item.fidelityScore < 65) {
    score -= 42; // Strongly demote outdated low-res textures unless irreplaceable
  }

  // 3. Racial Heritage & Signature Class Identity Bonus
  if (item.raceRestriction?.includes(parsed.race.id)) {
    score += 16;
  }
  if (item.classRestriction?.includes(parsed.wowClass.id)) {
    score += 8;
  }
  if (item.visual.hasAnimatedFx) {
    score += 6;
  }

  // 4. Availability Weighting
  if (item.source.category === 'obtainable') {
    score += 10;
  } else if (item.source.category === 'seasonal') {
    score += 6;
  } else if (item.source.category === 'legacy') {
    score += options?.allowLegacy ? 4 : -26;
  }

  // 5. Expansion Diversity & Source Blending Controls
  if (options?.penalizeExpansions?.has(item.expansion)) {
    score -= 18;
  }
  if (options?.preferExpansions?.has(item.expansion)) {
    score += 12;
  }
  if (item.setId && options?.penalizeSetIds) {
    const usedCount = options.penalizeSetIds.get(item.setId) ?? 0;
    if (usedCount >= 2) {
      score -= 45; // Enforce strict anti-full-set blending for Approach 1
    } else if (usedCount === 1) {
      score -= 14;
    }
  }

  // 6. Spec & Live Armory Equipped Weapon Mode Alignment
  const specObj = parsed.wowClass.specs.find((s) => s.name === parsed.specName);
  const mode =
    parsed.resolvedCharacter?.equippedWeaponMode ??
    specObj?.weaponMode ??
    parsed.wowClass.defaultWeaponMode;
  if (item.slot === 'mainHand') {
    if (mode === 'ranged' && item.visual.weaponStyle === 'bow') score += 30;
    if (
      mode === 'mh-oh' &&
      (item.visual.weaponStyle === 'fist-claw' || item.visual.weaponStyle === 'warhammer')
    ) {
      score += 18;
    }
    if (
      mode === '2h' &&
      (item.visual.weaponStyle === 'storm-staff' || item.visual.weaponStyle === 'warhammer')
    ) {
      score += 22;
    }
  }

  return score;
}

function getSlotCandidates(slot: EquipSlot, parsed: ParsedPrompt): TransmogItem[] {
  // Ranged classes (Hunter) or Armory characters actively wielding a 2H weapon skip offHand
  if (
    slot === 'offHand' &&
    (parsed.wowClass.id === 3 || parsed.resolvedCharacter?.equippedWeaponMode === '2h')
  ) {
    return [];
  }

  const strict = ITEM_CATALOG.filter(
    (item) => item.slot === slot && isItemCompatible(item, parsed)
  );
  if (strict.length > 0) return strict;

  // For armor slots, gracefully fall back to class-agnostic armor/cosmetic of same slot
  if (slot === 'offHand') return [];
  return ITEM_CATALOG.filter(
    (item) =>
      item.slot === slot &&
      (item.armorType === 'Cosmetic' || item.armorType === parsed.wowClass.armorType) &&
      (!item.classRestriction || item.classRestriction.includes(parsed.wowClass.id)) &&
      (!item.raceRestriction || item.raceRestriction.includes(parsed.race.id))
  );
}

function buildAlternativesList(
  slot: EquipSlot,
  chosen: TransmogItem,
  parsed: ParsedPrompt
): TransmogItem[] {
  const candidates = getSlotCandidates(slot, parsed)
    .filter((c) => c.id !== chosen.id)
    .sort((a, b) => scoreItem(b, parsed, { allowLegacy: true }) - scoreItem(a, parsed, { allowLegacy: true }));

  // Ensure modern alternative is at the top if chosen item is legacy or low-poly
  if (chosen.modernAlternativeId) {
    const modern = getItemById(chosen.modernAlternativeId);
    if (modern && modern.id !== chosen.id) {
      const rest = candidates.filter((c) => c.id !== modern.id);
      return [modern, ...rest].slice(0, 5);
    }
  }
  return candidates.slice(0, 5);
}

export function computeApproachMetricsAndUrls(
  approach: TransmogApproach,
  parsed: ParsedPrompt,
  hideHead = false,
  hideBack = false
): TransmogApproach {
  const activeEntries = VISIBLE_SLOTS.map((slot) => approach.slots[slot]).filter(
    (entry): entry is SlotAssignment => Boolean(entry && entry.item)
  );

  const visibleForMetrics = activeEntries.filter((e) => {
    if (hideHead && e.slot === 'head') return false;
    if (hideBack && e.slot === 'back') return false;
    return true;
  });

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
  });

  const wowheadParamsDisplay = formatWowheadParams(
    parsed.race.id,
    parsed.gender,
    parsed.wowClass.id
  );
  const ingameOutfitMacro = buildIngameOutfitMacro(approach.slots, hideHead, hideBack);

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
 * raids, PvP vendors, and racial heritage sources with high-poly prioritization.
 */
function buildApproach1MixedCustom(parsed: ParsedPrompt): TransmogApproach {
  const slots = {} as Record<EquipSlot, SlotAssignment>;
  const usedExpansions = new Set<ExpansionId>();
  const usedSetCounts = new Map<string, number>();

  // Assign silhouette-defining slots first so shoulders/head/chest anchor expansion diversity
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

  // Signature Dark Iron Lightning Shaman curated cross-expansion synergy (5+ expansions!)
  const isSignatureDarkIronLightningShaman =
    parsed.race.id === 34 &&
    parsed.wowClass.id === 7 &&
    parsed.primaryTheme === 'lightning';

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
            id: parsed.includeLegacyIfEarned ? 148335 : 229265, // Legion Elite (if veteran) or TWW Gale Sovereign
            rationale: parsed.includeLegacyIfEarned
              ? 'Veteran Legion S5–7 Elite PvP chest (Legacy/Unobtainable—active modern swap ready below).'
              : 'Liberation of Undermine Gale Sovereign mail bridges dark cobalt plating with gilded dwarven trim.',
          },
          back: {
            id: 199450, // Dragonflight Primal Storms
            rationale:
              'Dragonflight Primal Storms cloak adds wind-tattered storm gradients behind the broad dwarven shoulders.',
          },
          waist: {
            id: 161012, // BfA Dark Iron Heritage Belt
            rationale:
              'Battle for Azeroth Dark Iron Heritage anvil buckle grounds the silhouette in authentic Blackrock craftsmanship.',
          },
          hands: {
            id: 200398, // Dragonflight Vault of the Incarnates
            rationale:
              'Dragonflight Primalist gauntlets reinforce the stormy steel-and-cobalt forearm profile.',
          },
          legs: {
            id: 135659, // Legion PvP Vindictive Gladiator Kilt
            rationale:
              'Legion PvP Vindictive Ringmail kilt delivers classic Elemental Shaman battlemage lines for 12 Marks of Honor.',
          },
          feet: {
            id: 195517, // Dragonflight Kurog's Thunderhooves
            rationale:
              'Vault of the Incarnates Thunderhooves lock in heavy metallic boot geometry at Dragonflight texture resolution.',
          },
          wrist: {
            id: 161015, // BfA Dark Iron Bracers
            rationale: 'Racial Dark Iron bracers tie forearm seams seamlessly into gauntlets.',
          },
          mainHand: {
            id: 128935, // Legion Artifact: The Fist of Ra-den
            rationale:
              'Aman\'Thul\'s Titan-forged storm claw remains the single highest-impact Elemental lightning weapon silhouette.',
          },
          offHand: {
            id: 128936, // Legion Artifact: The Highkeeper's Ward
            rationale:
              'Floating Titan storm ward complements stocky dwarven shields without obscuring the chest or belt.',
          },
        }
      : {};

  for (const slot of buildOrder) {
    // Check for signature curated cross-expansion assignment
    const sig = signatureOverrides[slot];
    if (sig) {
      const item = getItemById(sig.id);
      if (item && isItemCompatible(item, parsed)) {
        usedExpansions.add(item.expansion);
        if (item.setId) usedSetCounts.set(item.setId, (usedSetCounts.get(item.setId) ?? 0) + 1);
        slots[slot] = {
          slot,
          item,
          rationale: sig.rationale,
          alternatives: buildAlternativesList(slot, item, parsed),
        };
        continue;
      }
    }

    const candidates = getSlotCandidates(slot, parsed);
    if (candidates.length === 0) continue;

    // Score with strong expansion-diversity pressure so Approach 1 spans 4+ sources
    const ranked = [...candidates].sort((a, b) => {
      const scoreA = scoreItem(a, parsed, {
        penalizeExpansions: usedExpansions,
        penalizeSetIds: usedSetCounts,
        allowLegacy: parsed.includeLegacyIfEarned,
      });
      const scoreB = scoreItem(b, parsed, {
        penalizeExpansions: usedExpansions,
        penalizeSetIds: usedSetCounts,
        allowLegacy: parsed.includeLegacyIfEarned,
      });
      return scoreB - scoreA;
    });

    const chosen = ranked[0];
    usedExpansions.add(chosen.expansion);
    if (chosen.setId) {
      usedSetCounts.set(chosen.setId, (usedSetCounts.get(chosen.setId) ?? 0) + 1);
    }

    const themeLabel = THEME_PALETTES[parsed.primaryTheme].label;
    const rationale = chosen.raceRestriction?.includes(parsed.race.id)
      ? `Racial ${parsed.race.name} heritage accent grounding the mixed-era silhouette.`
      : `Selected from ${chosen.source.sourceLabel} (${chosen.fidelityScore}/100 fidelity) to broaden expansion diversity while matching ${themeLabel.toLowerCase()} tones.`;

    slots[slot] = {
      slot,
      item: chosen,
      rationale,
      alternatives: buildAlternativesList(slot, chosen, parsed),
    };
  }

  const themeTitle = THEME_PALETTES[parsed.primaryTheme].label.split(' ')[0];
  const conceptName = isSignatureDarkIronLightningShaman
    ? 'Blackrock Stormcaller — Multi-Era Synthesis'
    : `${parsed.race.name} ${themeTitle} Artificer`;

  const baseApproach: TransmogApproach = {
    id: 'mixed-custom',
    badge: 'Approach 1 · Original Blend',
    title: 'Mixed-Source Custom',
    conceptName,
    summary: `An original, curated synthesis pulling high-polygon pieces across ${usedExpansions.size}+ expansions, raids, PvP ensembles, and racial heritage without leaning on a single tier set.`,
    designPhilosophy:
      'Maximizes originality and pixel density by pairing distinct expansion eras—using contrasting textures (forged metal, storm energy, woven capes) while keeping color temperature locked.',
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

  return computeApproachMetricsAndUrls(baseApproach, parsed);
}

/**
 * APPROACH 2: Curated Masterpiece (Mixed / Partial Hybrid)
 * Locks a commanding 2–3 piece visual anchor from a top high-poly set (Shoulders + Chest/Legs/Helm),
 * then blends external pieces across other eras & racial heritage for an optimized hybrid.
 */
function buildApproach2CuratedHybrid(parsed: ParsedPrompt): TransmogApproach {
  const slots = {} as Record<EquipSlot, SlotAssignment>;

  // Find the strongest visual anchor set for this class + theme
  const shoulderCandidates = getSlotCandidates('shoulder', parsed)
    .filter((i) => Boolean(i.setId) && !i.isLowPolyWarning && i.source.category !== 'legacy')
    .sort((a, b) => scoreItem(b, parsed) - scoreItem(a, parsed));

  // For Dark Iron Lightning Shaman, prioritize Mythic Regalia of the Skybreaker 3-piece anchor!
  const skybreakerAnchor =
    parsed.wowClass.id === 7 && parsed.primaryTheme === 'lightning'
      ? getItemById(147180)
      : undefined;

  const anchorShoulder = skybreakerAnchor ?? shoulderCandidates[0];
  const anchorSetId = anchorShoulder?.setId;
  const anchorSetName = anchorShoulder?.setName ?? 'High-Fidelity Anchor Set';

  // Pick 2-3 anchor slots from that set (Always Shoulder + Legs or Chest + Head/Hands)
  const anchorSlots: EquipSlot[] = ['shoulder', 'legs', 'hands'];
  const usedExternalExpansions = new Set<ExpansionId>();

  if (anchorShoulder) {
    slots.shoulder = {
      slot: 'shoulder',
      item: anchorShoulder,
      isAnchorPiece: true,
      rationale: `Primary 3-piece silhouette anchor (${anchorSetName})—establishes unmistakable class presence and animated elemental FX.`,
      alternatives: buildAlternativesList('shoulder', anchorShoulder, parsed),
    };
  }

  for (const anchorSlot of anchorSlots.slice(1)) {
    const match = ITEM_CATALOG.find(
      (i) => i.setId === anchorSetId && i.slot === anchorSlot && isItemCompatible(i, parsed)
    );
    if (match) {
      slots[anchorSlot] = {
        slot: anchorSlot,
        item: match,
        isAnchorPiece: true,
        rationale: `Anchor set companion (${anchorSetName}) locking consistent metallic shading across the torso/lower silhouette.`,
        alternatives: buildAlternativesList(anchorSlot, match, parsed),
      };
    }
  }

  // Fill all remaining slots strictly from EXTERNAL sets/sources!
  for (const slot of VISIBLE_SLOTS) {
    if (slots[slot]) continue;

    const candidates = getSlotCandidates(slot, parsed);
    if (candidates.length === 0) continue;

    // Prefer items NOT in anchorSetId
    const externalOnly = candidates.filter((c) => c.setId !== anchorSetId);
    const pool = externalOnly.length > 0 ? externalOnly : candidates;

    // Special Dark Iron hybrid synergy: use Dark Iron Heritage Belt/Chest/Helm where awesome
    let chosen: TransmogItem | undefined;
    if (parsed.race.id === 34 && slot === 'waist') {
      chosen = pool.find((i) => i.id === 161012);
    } else if (parsed.race.id === 34 && parsed.wowClass.id === 7 && parsed.primaryTheme === 'lightning') {
      const hybridPicks: Partial<Record<EquipSlot, number>> = {
        head: 229262, // Gale Sovereign Charged Hood (TWW)
        chest: 161010, // Dark Iron Mantle (BfA Heritage)
        back: 220697, // Deep Stormrider's Cape (TWW)
        feet: 195517, // Kurog's Thunderhooves (Dragonflight)
        wrist: 220703, // Deep Stormrider's Wristguards
        mainHand: 200180, // Crystallized Lightning Staff (Primal Storms)
        offHand: 128936, // The Highkeeper's Ward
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
    badge: 'Approach 2 · 3-Piece Anchor Hybrid',
    title: 'Curated Masterpiece',
    conceptName: `${anchorSetName.replace(/\s*\([^)]*\)/, '')} × ${parsed.race.name} Hybrid`,
    summary: `Locks a commanding 3-piece visual anchor from ${anchorSetName} and elevates the remaining slots with modern Dragonflight, War Within, Midnight, and racial pieces.`,
    designPhilosophy:
      'Preserves the unmistakable silhouette and animated VFX of a top-tier Blizzard set while breaking up uniform "full-set syndrome" with higher-polygon modern accents.',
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

  return computeApproachMetricsAndUrls(baseApproach, parsed);
}

/**
 * APPROACH 3: Iconic Full-Tier / Ensemble (The Complete Concept)
 * Included IF AND ONLY IF an undeniable, world-class thematic tier set matches
 * the user's exact class and theme. Otherwise cleanly marked unavailable with curator rationale.
 */
function buildApproach3IconicTier(parsed: ParsedPrompt): TransmogApproach {
  // Strictly require classId match AND primaryTheme match!
  const matchingTiers = ICONIC_TIER_SETS.filter(
    (tier) =>
      tier.classId === parsed.wowClass.id && tier.themes.includes(parsed.primaryTheme)
  );

  // Prefer tier where primaryTheme is index 0, or highest fidelity
  let bestTier: IconicTierDefinition | undefined = matchingTiers.sort((a, b) => {
    const aExact = a.themes[0] === parsed.primaryTheme ? 1 : 0;
    const bExact = b.themes[0] === parsed.primaryTheme ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    // If prompt explicitly mentions PvP / Gladiator, prioritize Vindictive Gladiator's Ringmail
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
    const themeLabel = THEME_PALETTES[parsed.primaryTheme].label;
    return {
      id: 'iconic-tier',
      badge: 'Approach 3 · Conditional Threshold Not Met',
      title: 'Iconic Full-Tier / Ensemble',
      conceptName: 'No Undeniable Single-Tier Match',
      summary: `Blizzard has not released a dedicated, high-polygon unified full-tier set specifically matching "${themeLabel}" for ${parsed.wowClass.name}.`,
      designPhilosophy:
        'Approach 3 is only unlocked when a world-class, unmistakable thematic full-tier set exists. Rather than forcing a weak recolor, use Approach 1 (Mixed-Source Custom) or Approach 2 (Curated Hybrid).',
      available: false,
      unavailableReason: `No world-class unified ${parsed.wowClass.name} tier set strictly matches the "${themeLabel}" theme at high-poly standards. Choose Approach 1 or 2 for an authentic custom blend.`,
      slots: {} as Record<EquipSlot, SlotAssignment>,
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
      wowheadParamsDisplay: formatWowheadParams(
        parsed.race.id,
        parsed.gender,
        parsed.wowClass.id
      ),
      ingameOutfitMacro: '',
    };
  }

  const slots = {} as Record<EquipSlot, SlotAssignment>;
  for (const slot of VISIBLE_SLOTS) {
    if (
      slot === 'offHand' &&
      (parsed.wowClass.id === 3 || parsed.resolvedCharacter?.equippedWeaponMode === '2h')
    ) {
      continue;
    }
    const explicitId = bestTier.itemIds[slot];
    let item = explicitId ? getItemById(explicitId) : undefined;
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
    badge: 'Approach 3 · Unified Full Ensemble',
    title: 'Iconic Full-Tier / Ensemble',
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

  return computeApproachMetricsAndUrls(baseApproach, parsed);
}

/**
 * Main entry point: synthesizes all 3 strategic transmog approaches for any parsed request.
 */
export function forgeTransmogOptions(parsed: ParsedPrompt): ForgeResult {
  const approach1 = buildApproach1MixedCustom(parsed);
  const approach2 = buildApproach2CuratedHybrid(parsed);
  const approach3 = buildApproach3IconicTier(parsed);

  return {
    parsed,
    approaches: [approach1, approach2, approach3],
    generatedAt: new Date().toISOString(),
    engineMode: 'grounded-local',
  };
}
