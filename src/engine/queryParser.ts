import { CLASSES, RACES, THEME_PALETTES } from '../data/wowMetadata';
import { matchWowRealm, WOW_REALMS } from '../data/wowRealms';
import type {
  CharacterReference,
  ClassInfo,
  ParsedPrompt,
  RaceInfo,
  ResolvedCharacterProfile,
  WowRegion,
  WowTheme,
} from '../types/transmog';

const FEMALE_TOKENS = [
  'female',
  'woman',
  'lady',
  'girl',
  'she',
  'her',
  'body 2',
  'body2',
  'valkyrie',
  'priestess',
  'huntress',
  'sorceress',
  'empress',
  'queen',
];

const MALE_TOKENS = [
  'male',
  'man',
  'guy',
  'he',
  'him',
  'body 1',
  'body1',
  'king',
  'lord',
  'thane',
  'warlord',
  'bearded',
];

const STYLE_TOKENS = [
  'dark',
  'regal',
  'brutal',
  'minimalist',
  'armored',
  'heavy',
  'ethereal',
  'primal',
  'tribal',
  'royal',
  'battle-worn',
  'gleaming',
  'celestial',
  'mythic',
  'gladiator',
  'pvp',
];

const LEGACY_OPT_IN_TOKENS = [
  'legacy',
  'unobtainable',
  'elite',
  'veteran',
  'retired',
  'challenge mode',
  'mage tower',
];

// Words that must never be mistaken for a WoW character name before "on <Realm>"
const NAME_STOPWORDS = new Set([
  'a', 'an', 'the', 'my', 'our', 'your', 'this', 'that', 'for', 'to', 'in', 'at', 'of', 'on',
  'create', 'build', 'make', 'forge', 'design', 'generate', 'give', 'show', 'find', 'me',
  'transmog', 'mog', 'outfit', 'set', 'gear', 'armor', 'look', 'theme', 'themed', 'style',
  'character', 'toon', 'alt', 'main', 'player', 'hero',
  'shaman', 'paladin', 'warrior', 'mage', 'warlock', 'priest', 'druid', 'rogue', 'hunter',
  'monk', 'evoker', 'knight', 'dwarf', 'elf', 'orc', 'human', 'tauren', 'troll', 'undead',
  'gnome', 'goblin', 'draenei', 'worgen', 'pandaren', 'vulpera', 'dracthyr', 'earthen',
  'lightning', 'fire', 'frost', 'void', 'fel', 'holy', 'light', 'nature', 'arcane', 'iron',
  'male', 'female', 'elemental', 'enhancement', 'restoration', 'retribution', 'protection',
  'shadow', 'subtlety', 'havoc', 'vengeance', 'windwalker', 'balance', 'feral', 'fury', 'arms',
]);

function includesWord(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return regex.test(haystack);
}

function titleCaseCharacterName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function detectRegionHint(text: string): WowRegion | null {
  if (/(^|[\s,(/-])eu([\s,)/-]|$)/i.test(text)) return 'eu';
  if (/(^|[\s,(/-])us([\s,)/-]|$)/i.test(text)) return 'us';
  if (/(^|[\s,(/-])kr([\s,)/-]|$)/i.test(text)) return 'kr';
  if (/(^|[\s,(/-])tw([\s,)/-]|$)/i.test(text)) return 'tw';
  return null;
}

/**
 * Extracts a validated WoW character + realm reference from natural language:
 *   - "Tugwater on Moon Guard"
 *   - "Tugwater from Area 52 (US)"
 *   - "Tugwater-MoonGuard" / "Tugwater-Moon Guard"
 *   - "Tugwater (Moon Guard EU)"
 *
 * Returns null for general prompts so they incur zero network lookups or false positives.
 */
export function extractCharacterReference(
  rawPrompt: string,
  regionOverride?: WowRegion
): { reference: CharacterReference; cleanedPrompt: string } | null {
  const prompt = rawPrompt.trim();
  if (!prompt) return null;

  const globalRegionHint = regionOverride ?? detectRegionHint(prompt);

  // Pattern 1: Explicit Name-Realm (e.g., "Tugwater-MoonGuard" or "Tugwater-Moon Guard")
  // Try matching against known realms after a hyphen or preposition
  for (const realm of WOW_REALMS) {
    const escapedRealm = realm.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const compactRealm = realm.name.replace(/[\s'-]+/g, '');
    const realmPattern =
      compactRealm.toLowerCase() !== realm.name.toLowerCase()
        ? `(?:${escapedRealm}|${compactRealm})`
        : escapedRealm;

    // Match: "<Name> (on|from|@|-) [US|EU]? <Realm> [US|EU]?"
    // WoW character names are 2-12 letters (including accented Latin characters)
    const prepRegex = new RegExp(
      `\\b([A-Za-zÀ-ÖØ-öø-ÿ]{2,14})\\s*(?:(?:\\bon\\b|\\bfrom\\b|\\bof\\b|@)\\s+(?:(?:us|eu|kr|tw)\\s+)?|-\\s*)${realmPattern}(?:\\s*\\(?\\b(us|eu|kr|tw)\\b\\)?)?(?=$|[\\s,.;:!?)'"])`,
      'i'
    );

    const match = prompt.match(prepRegex);
    if (match) {
      const candidateName = match[1];
      if (!NAME_STOPWORDS.has(candidateName.toLowerCase())) {
        const inlineRegion = match[2]?.toLowerCase() as WowRegion | undefined;
        const region: WowRegion =
          regionOverride ?? inlineRegion ?? globalRegionHint ?? realm.defaultRegion;
        const matchedPhrase = match[0];
        const cleanedPrompt = prompt
          .replace(matchedPhrase, ' ')
          .replace(/\b(for my character|for my toon|my character|my toon)\b/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        return {
          reference: {
            name: titleCaseCharacterName(candidateName),
            realmName: realm.name,
            realmSlug: realm.slug,
            region,
            matchedPhrase,
          },
          cleanedPrompt,
        };
      }
    }

    // Pattern 2: "<Name> (<Realm>)" e.g. "Tugwater (Moon Guard)" or "Tugwater (Moon Guard US)"
    const parenRegex = new RegExp(
      `\\b([A-Za-zÀ-ÖØ-öø-ÿ]{2,14})\\s*\\(\\s*(?:(us|eu|kr|tw)\\s*[-:]?\\s*)?${realmPattern}(?:\\s*[-,]?\\s*(us|eu|kr|tw))?\\s*\\)`,
      'i'
    );
    const parenMatch = prompt.match(parenRegex);
    if (parenMatch) {
      const candidateName = parenMatch[1];
      if (!NAME_STOPWORDS.has(candidateName.toLowerCase())) {
        const inlineRegion = (parenMatch[2] || parenMatch[3])?.toLowerCase() as
          | WowRegion
          | undefined;
        const region: WowRegion =
          regionOverride ?? inlineRegion ?? globalRegionHint ?? realm.defaultRegion;
        const matchedPhrase = parenMatch[0];
        const cleanedPrompt = prompt
          .replace(matchedPhrase, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        return {
          reference: {
            name: titleCaseCharacterName(candidateName),
            realmName: realm.name,
            realmSlug: realm.slug,
            region,
            matchedPhrase,
          },
          cleanedPrompt,
        };
      }
    }
  }

  // Pattern 3: Shorthand realm aliases like "Tugwater on MG" or "Tugwater-A52"
  const shorthandRegex =
    /\b([A-Za-zÀ-ÖØ-öø-ÿ]{2,14})\s*(?:(?:\bon\b|\bfrom\b|@)\s+|-\s*)(mg|wra|a52|kt|ed|bh|ad|tm|tn)\b(?:\s*\(?(us|eu|kr|tw)\)?)?/i;
  const shortMatch = prompt.match(shorthandRegex);
  if (shortMatch) {
    const candidateName = shortMatch[1];
    const realm = matchWowRealm(shortMatch[2]);
    if (realm && !NAME_STOPWORDS.has(candidateName.toLowerCase())) {
      const inlineRegion = shortMatch[3]?.toLowerCase() as WowRegion | undefined;
      const region: WowRegion =
        regionOverride ?? inlineRegion ?? globalRegionHint ?? realm.defaultRegion;
      const matchedPhrase = shortMatch[0];
      return {
        reference: {
          name: titleCaseCharacterName(candidateName),
          realmName: realm.name,
          realmSlug: realm.slug,
          region,
          matchedPhrase,
        },
        cleanedPrompt: prompt.replace(matchedPhrase, ' ').replace(/\s+/g, ' ').trim(),
      };
    }
  }

  return null;
}

export interface PromptOverrides {
  raceId?: number;
  gender?: 0 | 1;
  classId?: number;
  specName?: string;
  primaryTheme?: WowTheme;
  includeLegacyIfEarned?: boolean;
  region?: WowRegion;
}

export function parseTransmogPrompt(
  rawPrompt: string,
  overrides?: PromptOverrides,
  resolvedCharacter?: ResolvedCharacterProfile | null
): ParsedPrompt {
  // Stage 1: Extract & strip any validated Character + Realm reference BEFORE theme/race parsing
  // so realms like "Frostmourne", "Blackrock", or "Stormrage" never bias theme scoring!
  const charExtraction = extractCharacterReference(rawPrompt, overrides?.region);
  const characterRef = resolvedCharacter
    ? {
        name: resolvedCharacter.name,
        realmName: resolvedCharacter.realmName,
        realmSlug: resolvedCharacter.realmSlug,
        region: resolvedCharacter.region,
        matchedPhrase:
          charExtraction?.reference.matchedPhrase ??
          `${resolvedCharacter.name} on ${resolvedCharacter.realmName}`,
      }
    : charExtraction?.reference;

  const cleanedPrompt = charExtraction ? charExtraction.cleanedPrompt : rawPrompt.trim();
  const lower = cleanedPrompt.toLowerCase();
  const detectedSignals: string[] = [];

  const mode: 'general' | 'character-anchored' =
    resolvedCharacter || characterRef ? 'character-anchored' : 'general';

  if (resolvedCharacter) {
    detectedSignals.push(
      `Armory Base: ${resolvedCharacter.name}-${resolvedCharacter.realmName} (${resolvedCharacter.region.toUpperCase()})`
    );
  } else if (characterRef) {
    detectedSignals.push(
      `Detected Character: ${characterRef.name} on ${characterRef.realmName} (${characterRef.region.toUpperCase()})`
    );
  }

  // Stage 2: Detect Race (Priority: Manual Override > Resolved Armory Character > Prompt Text > Default)
  let promptRace: RaceInfo | undefined;
  let longestRaceAlias = 0;
  for (const race of RACES) {
    for (const alias of race.aliases) {
      if (alias.length > longestRaceAlias && includesWord(lower, alias)) {
        promptRace = race;
        longestRaceAlias = alias.length;
      }
    }
  }

  let detectedRace: RaceInfo | undefined =
    overrides?.raceId !== undefined
      ? RACES.find((r) => r.id === overrides.raceId)
      : resolvedCharacter
        ? RACES.find((r) => r.id === resolvedCharacter.raceId)
        : promptRace;

  if (!detectedRace) {
    detectedRace = promptRace ?? RACES.find((r) => r.id === 34)!;
  } else {
    detectedSignals.push(`Race: ${detectedRace.name} (ID ${detectedRace.id})`);
  }

  // Stage 3: Detect Gender (Priority: Manual Override > Resolved Armory Character > Prompt Text > Default Male)
  let gender: 0 | 1 = 0;
  if (overrides?.gender !== undefined) {
    gender = overrides.gender;
  } else if (resolvedCharacter) {
    gender = resolvedCharacter.gender;
  } else if (FEMALE_TOKENS.some((t) => includesWord(lower, t))) {
    gender = 1;
    detectedSignals.push('Body: Female (gender=1)');
  } else if (MALE_TOKENS.some((t) => includesWord(lower, t))) {
    gender = 0;
    detectedSignals.push('Body: Male (gender=0)');
  }

  // Stage 4: Detect Class & Spec
  let promptClass: ClassInfo | undefined;
  let promptSpecName: string | undefined;

  const classesByLength = [...CLASSES].sort((a, b) => b.name.length - a.name.length);
  for (const cls of classesByLength) {
    if (includesWord(lower, cls.name.toLowerCase())) {
      promptClass = cls;
      break;
    }
  }

  for (const cls of CLASSES) {
    if (promptClass && cls.id !== promptClass.id) continue;
    for (const spec of cls.specs) {
      for (const alias of spec.aliases) {
        if (includesWord(lower, alias)) {
          promptClass = cls;
          promptSpecName = spec.name;
          break;
        }
      }
      if (promptSpecName) break;
    }
    if (promptSpecName) break;
  }

  if (!promptClass) {
    for (const cls of CLASSES) {
      for (const spec of cls.specs) {
        if (spec.aliases.some((alias) => includesWord(lower, alias))) {
          promptClass = cls;
          promptSpecName = spec.name;
          break;
        }
      }
      if (promptClass) break;
    }
  }

  const detectedClass: ClassInfo =
    (overrides?.classId !== undefined
      ? CLASSES.find((c) => c.id === overrides.classId)
      : undefined) ??
    (resolvedCharacter
      ? CLASSES.find((c) => c.id === resolvedCharacter.classId)
      : undefined) ??
    promptClass ??
    CLASSES.find((c) => c.id === 7)!;

  // Spec priority: Manual override > explicit spec mentioned in prompt (if valid for class) > Armory active spec > default spec
  const validPromptSpec = promptSpecName
    ? detectedClass.specs.find((s) => s.name === promptSpecName)
    : undefined;
  const armorySpec = resolvedCharacter
    ? detectedClass.specs.find(
        (s) => s.name.toLowerCase() === resolvedCharacter.activeSpecName.toLowerCase()
      )
    : undefined;

  const matchedSpec =
    (overrides?.specName
      ? detectedClass.specs.find((s) => s.name === overrides.specName)
      : undefined) ??
    validPromptSpec ??
    armorySpec ??
    detectedClass.specs[0];

  detectedSignals.push(
    `Class: ${matchedSpec.name} ${detectedClass.name} (${detectedClass.armorType})`
  );

  // Stage 5: Score Themes from cleanedPrompt (stripped of server name!)
  const themeScores: Record<WowTheme, number> = {
    lightning: 0,
    fire: 0,
    void: 0,
    frost: 0,
    light: 0,
    fel: 0,
    nature: 0,
    arcane: 0,
    iron: 0,
  };

  for (const [themeId, palette] of Object.entries(THEME_PALETTES) as [
    WowTheme,
    (typeof THEME_PALETTES)[WowTheme],
  ][]) {
    for (const kw of palette.keywords) {
      if (includesWord(lower, kw)) {
        const weight = kw === 'dark' || kw === 'elemental' || kw === 'dwarf' ? 1.5 : 3;
        themeScores[themeId] += weight;
      }
    }
  }

  if (detectedRace.id === 34) {
    themeScores.iron += 0.7;
    themeScores.fire += 0.6;
  } else if (detectedRace.id === 29) {
    themeScores.void += 0.8;
  } else if (detectedRace.id === 30) {
    themeScores.light += 0.8;
  }
  for (const specTheme of matchedSpec.defaultThemes) {
    themeScores[specTheme] += 0.5;
  }

  const sortedThemes = (Object.entries(themeScores) as [WowTheme, number][]).sort(
    (a, b) => b[1] - a[1]
  );

  const primaryTheme: WowTheme = overrides?.primaryTheme ?? sortedThemes[0][0];
  const secondaryTheme: WowTheme | undefined = sortedThemes.find(
    ([t, s]) => t !== primaryTheme && s >= 1.2
  )?.[0];

  detectedSignals.push(`Theme: ${THEME_PALETTES[primaryTheme].label}`);
  if (secondaryTheme) {
    detectedSignals.push(`Sub-Theme: ${THEME_PALETTES[secondaryTheme].label}`);
  }

  const styleDescriptors = STYLE_TOKENS.filter((token) => includesWord(lower, token));
  const includeLegacyIfEarned =
    overrides?.includeLegacyIfEarned ??
    LEGACY_OPT_IN_TOKENS.some((token) => includesWord(lower, token));

  return {
    mode,
    rawPrompt,
    cleanedPrompt,
    characterRef,
    resolvedCharacter: resolvedCharacter ?? undefined,
    race: detectedRace,
    gender,
    wowClass: detectedClass,
    specName: matchedSpec.name,
    primaryTheme,
    secondaryTheme,
    styleDescriptors,
    detectedSignals,
    includeLegacyIfEarned,
  };
}
