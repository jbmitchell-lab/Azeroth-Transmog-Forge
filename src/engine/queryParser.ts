import { CLASSES, RACES, THEME_PALETTES } from '../data/wowMetadata';
import { matchWowRealm, WOW_REALMS } from '../data/wowRealms';
import type {
  CharacterReference,
  ClassInfo,
  EquipSlot,
  ParsedPrompt,
  PromptConstraints,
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
  fallbackRaceId?: number;
  fallbackGender?: 0 | 1;
  fallbackClassId?: number;
  fallbackTheme?: WowTheme;
}

const COLOR_KEYWORDS = [
  'black',
  'charcoal',
  'obsidian',
  'silver',
  'steel',
  'gold',
  'gilded',
  'bronze',
  'copper',
  'brass',
  'crimson',
  'red',
  'scarlet',
  'cobalt',
  'blue',
  'azure',
  'teal',
  'emerald',
  'green',
  'violet',
  'purple',
  'white',
  'ivory',
  'bone',
  'ash',
  'slate',
];

const LORE_KEYWORDS = [
  'blackrock',
  'stormcaller',
  'stormrider',
  'primalist',
  'pirate',
  'buccaneer',
  'viking',
  'nordic',
  'gladiator',
  'crusader',
  'knight',
  'assassin',
  'warden',
  'ranger',
  'tribal',
  'troll',
  'elven',
  'thalassian',
  'dwarven',
  'titan',
  'dragon',
  'undead',
  'scourge',
  'weathered',
  'battle-worn',
  'regal',
  'royal',
  'savage',
  'barbaric',
  'samurai',
  'monastic',
  'inquisitor',
];

function mapWeaponWordToSubtypes(word: string): string[] {
  const w = word.toLowerCase().trim();
  if (/^2h[\s-]*axe|greataxe|battleaxe/.test(w)) return ['2h-axe'];
  if (/^1h[\s-]*axe|hatchet|tomahawk/.test(w)) return ['1h-axe'];
  if (/axe/.test(w)) return ['1h-axe', '2h-axe'];
  if (/^2h[\s-]*(mace|hammer)|warhammer|maul|greatmace/.test(w)) return ['2h-mace'];
  if (/^1h[\s-]*(mace|hammer)/.test(w)) return ['1h-mace'];
  if (/mace|hammer/.test(w)) return ['1h-mace', '2h-mace'];
  if (/greatsword|claymore|2h[\s-]*sword/.test(w)) return ['2h-sword'];
  if (/1h[\s-]*sword/.test(w)) return ['1h-sword'];
  if (/sword|blade|saber|scimitar/.test(w)) return ['1h-sword', '2h-sword'];
  if (/staff|stave/.test(w)) return ['staff'];
  if (/polearm|halberd|spear|glaive\s+polearm|pike|scythe/.test(w)) return ['polearm'];
  if (/warglaive|glaive/.test(w)) return ['warglaive'];
  if (/dagger|knife|dirk/.test(w)) return ['dagger'];
  if (/fist|claw|knuckle/.test(w)) return ['fist'];
  if (/crossbow/.test(w)) return ['crossbow'];
  if (/bow|longbow/.test(w)) return ['bow'];
  if (/gun|rifle|blunderbuss|musket/.test(w)) return ['gun'];
  if (/wand/.test(w)) return ['wand'];
  if (/shield|bulwark|buckler|ward/.test(w)) return ['shield'];
  return [];
}

function extractPromptConstraints(
  cleanedPrompt: string,
  lower: string,
  primaryTheme: WowTheme | undefined,
  race: RaceInfo,
  wowClass: ClassInfo,
  specName: string
): PromptConstraints {
  const avoidRobeOrKilt =
    /\b(no|not|without|avoid|skip|ditch|hate|minus)\s+(?:a\s+|any\s+)?(kilts?|robes?|skirts?|dresses?|vestments?)\b/i.test(
      lower
    ) || /\b(pants|trousers|leggings)\s+(only|instead)\b/i.test(lower);

  const preferRobeOrKilt =
    !avoidRobeOrKilt &&
    /\b(kilt|robe|robes|vestments|skirt|long\s+coat)\b/i.test(lower);

  // Separate rejected weapon clauses ("instead of fist weapons", "no fists", "without staff")
  // BEFORE extracting positive weapon requests so "axes instead of fist weapons" parses 100% cleanly!
  const avoidSet = new Set<string>();
  const negativeWeaponRegex =
    /\b(?:instead\s+of|rather\s+than|no|not|without|avoid|skip|ditch)\s+(?:a\s+|any\s+)?(fist\s+weapons?|fists?|claws?|staves?|staffs?|greataxes?|battleaxes?|2h[\s-]*axes?|1h[\s-]*axes?|axes?|warhammers?|mauls?|maces?|hammers?|greatswords?|claymores?|swords?|daggers?|polearms?|halberds?|spears?|warglaives?|glaives?|crossbows?|bows?|guns?|rifles?|shields?|wands?)\b/gi;

  let positiveWeaponText = lower;
  for (const match of lower.matchAll(negativeWeaponRegex)) {
    for (const sub of mapWeaponWordToSubtypes(match[1])) {
      avoidSet.add(sub);
    }
    positiveWeaponText = positiveWeaponText.replace(match[0], ' ');
  }

  const preferSet = new Set<string>();
  const positiveWeaponRegex =
    /\b(fist\s+weapons?|fists?|claws?|staves?|staffs?|greataxes?|battleaxes?|2h[\s-]*axes?|1h[\s-]*axes?|axes?|warhammers?|mauls?|maces?|hammers?|greatswords?|claymores?|swords?|daggers?|polearms?|halberds?|spears?|warglaives?|glaives?|crossbows?|bows?|guns?|rifles?|shields?|bulwarks?|wands?)\b/gi;

  for (const match of positiveWeaponText.matchAll(positiveWeaponRegex)) {
    for (const sub of mapWeaponWordToSubtypes(match[1])) {
      if (!avoidSet.has(sub)) {
        preferSet.add(sub);
      }
    }
  }
  if (
    preferSet.size === 0 &&
    /\b(2h(?:\s+weapons?)?|two[\s-]?handed(?:\s+weapons?)?)\b/i.test(positiveWeaponText)
  ) {
    preferSet.add('2h-weapon');
  }

  // Detect natural-language hide-slot directives across ALL hideable WoW transmog slots
  // e.g. "do not show his shoulders", "don't show helm", "no cloak", "without gloves", "barefoot", "shirtless"
  const hiddenSlotSet = new Set<EquipSlot>();
  let textWithoutNegations = lower;

  const SLOT_HIDE_PATTERNS: { slot: EquipSlot; nouns: string; extras?: RegExp }[] = [
    {
      slot: 'head',
      nouns: 'helmets?|helms?|headpiece|head|hats?|hoods?|masks?|crowns?',
      extras: /\bbareheaded\b|\bno\s+headgear\b/gi,
    },
    {
      slot: 'shoulder',
      nouns: 'shoulders?|pauldrons?|spaulders?|mantles?|shoulderpads?',
    },
    {
      slot: 'back',
      nouns: 'cloaks?|capes?|backpiece|back',
    },
    {
      slot: 'chest',
      nouns: 'chestpiece|chest|shirts?|tunics?|breastplates?',
      extras: /\bshirtless\b|\bbare[\s-]?chested\b/gi,
    },
    {
      slot: 'wrist',
      nouns: 'wrists?|bracers?|armguards?|vambraces?',
    },
    {
      slot: 'hands',
      nouns: 'hands?|gloves?|gauntlets?|grips?',
      extras: /\bbare[\s-]?handed\b/gi,
    },
    {
      slot: 'waist',
      nouns: 'waist|belts?|girdles?|sashes?|clasps?',
    },
    {
      slot: 'feet',
      nouns: 'feet|boots?|shoes?|sabatons?|greaves?',
      extras: /\bbarefoot\b|\bbare[\s-]?footed\b/gi,
    },
  ];

  for (const { slot, nouns, extras } of SLOT_HIDE_PATTERNS) {
    const negPrefixRe = new RegExp(
      `\\b(?:do\\s+not|don't|dont|never|no|hide|hidden|without|remove|skip|omit|bare|off|invisible)\\s+(?:show\\s+|display\\s+|wear\\s+|equip\\s+|include\\s+|use\\s+)?(?:his\\s+|her\\s+|their\\s+|my\\s+|the\\s+|any\\s+|a\\s+)?(?:${nouns})\\b`,
      'gi'
    );
    const negSuffixRe = new RegExp(
      `\\b(?:his\\s+|her\\s+|their\\s+|my\\s+|the\\s+)?(?:${nouns})\\s+(?:off|hidden|removed|disabled|invisible)\\b`,
      'gi'
    );
    if (negPrefixRe.test(lower) || negSuffixRe.test(lower) || (extras && extras.test(lower))) {
      hiddenSlotSet.add(slot);
      textWithoutNegations = textWithoutNegations
        .replace(negPrefixRe, ' ')
        .replace(negSuffixRe, ' ');
      if (extras) {
        textWithoutNegations = textWithoutNegations.replace(extras, ' ');
      }
    }
  }

  const hiddenSlots = Array.from(hiddenSlotSet);
  const hideHeadRequested = hiddenSlotSet.has('head');
  const hideBackRequested = hiddenSlotSet.has('back');

  const obtainableOnly =
    /\b(obtainable\s+only|farmable\s+only|no\s+legacy|no\s+unobtainable|only\s+obtainable|available\s+now|still\s+obtainable)\b/i.test(
      lower
    );

  const preferMinimalGlow =
    /\b(minimal|minimalist|subtle|subdued|simple|plain|muted|grounded|low[\s-]glow|no\s+glow|low[\s-]fantasy|realistic|gritty|grizzled|veteran|weathered|rugged|tactical|understated|clean|sleek)\b/i.test(
      lower
    );

  const colorKeywords = COLOR_KEYWORDS.filter((kw) => includesWord(textWithoutNegations, kw));
  const loreKeywords = LORE_KEYWORDS.filter((kw) => includesWord(textWithoutNegations, kw));

  // Extract all meaningful descriptive tokens from the non-negated portion of the user's text
  const IGNORE_TOKENS = new Set([
    ...NAME_STOPWORDS,
    'with', 'without', 'using', 'wearing', 'want', 'need', 'like', 'some', 'very', 'more',
    'less', 'only', 'just', 'that', 'this', 'from', 'into', 'over', 'under', 'based',
    'instead', 'rather', 'than', 'dont', 'doesn', 'should', 'would', 'could', 'please',
    'not', 'his', 'her', 'their', 'him', 'them', 'has', 'have', 'had', 'are', 'was', 'were',
    'cool', 'nice', 'good', 'best', 'epic', 'awesome', 'great', 'new', 'modern', 'high',
    'poly', 'pieces', 'piece', 'items', 'item', 'slot', 'slots', 'transmogs', 'outfits',
    'sets', 'looks', 'colors', 'color', 'colour', 'vibe', 'vibes', 'aesthetic', 'style',
    'inspired', 'body', 'race', 'class', 'spec', 'server', 'realm', 'kilt', 'kilts',
    'robe', 'robes', 'pants', 'trousers', 'obtainable', 'farmable', 'available',
    'helm', 'helmet', 'helmets', 'cloak', 'cape', 'hide', 'hidden', 'show', 'display',
    'bare', 'weapon', 'weapons', 'shoulder', 'shoulders', 'pauldron', 'pauldrons',
    'spaulder', 'spaulders', 'chest', 'shirt', 'gloves', 'gauntlets', 'boots', 'feet',
    'belt', 'waist', 'bracers', 'wrists', 'hands', 'legs', 'off', 'remove', 'skip',
  ]);
  const promptKeywords = Array.from(
    new Set(
      textWithoutNegations
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .map((w) => w.replace(/^-+|-+$/g, ''))
        .filter((w) => w.length >= 3 && !IGNORE_TOKENS.has(w))
    )
  ).slice(0, 12);

  // Synthesize a concise creative brief that directly reflects what the user typed
  const briefParts: string[] = [];
  if (hiddenSlots.length > 0) {
    briefParts.push(`hiding ${hiddenSlots.join(', ')}`);
  }
  if (avoidRobeOrKilt) briefParts.push('armored trousers silhouette (no robes/kilts)');
  else if (preferRobeOrKilt) briefParts.push('robed/kilted caster silhouette');
  if (preferSet.size > 0) {
    briefParts.push(
      `${Array.from(preferSet)
        .map((w) => w.replace('1h-', '1H ').replace('2h-', '2H '))
        .join('/')} weaponry`
    );
  }
  if (preferMinimalGlow) briefParts.push('grounded low-glow finish');
  if (colorKeywords.length > 0) briefParts.push(`${colorKeywords.join(' & ')} palette`);
  if (loreKeywords.length > 0) briefParts.push(`${loreKeywords.join(' / ')} aesthetic`);
  const extraTokens = promptKeywords.filter(
    (k) => !colorKeywords.includes(k) && !loreKeywords.includes(k)
  );
  if (extraTokens.length > 0) briefParts.push(`keywords: ${extraTokens.slice(0, 6).join(', ')}`);
  if (obtainableOnly) briefParts.push('strictly farmable pieces only');

  const themePrefix = primaryTheme ? `${THEME_PALETTES[primaryTheme].label.toLowerCase()} ` : '';
  const creativeBrief =
    briefParts.length > 0
      ? `Targeting a ${themePrefix}${race.name} ${specName} ${wowClass.name} look featuring ${briefParts.join(', ')}.`
      : cleanedPrompt.length > 3
        ? `Synthesizing ${themePrefix}builds for ${race.name} ${specName} ${wowClass.name} from "${cleanedPrompt.slice(0, 80)}".`
        : undefined;

  return {
    avoidRobeOrKilt,
    preferRobeOrKilt,
    preferredWeaponSubtypes: Array.from(preferSet),
    avoidWeaponSubtypes: Array.from(avoidSet),
    hideHeadRequested,
    hideBackRequested,
    hiddenSlots,
    obtainableOnly,
    preferMinimalGlow,
    colorKeywords,
    loreKeywords,
    promptKeywords,
    creativeBrief,
  };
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
    detectedRace =
      (overrides?.fallbackRaceId !== undefined
        ? RACES.find((r) => r.id === overrides.fallbackRaceId)
        : undefined) ?? RACES.find((r) => r.id === 34)!;
  } else {
    detectedSignals.push(`Race: ${detectedRace.name} (ID ${detectedRace.id})`);
  }

  // Stage 3: Detect Gender (Priority: Manual Override > Resolved Armory Character > Prompt Text > Fallback > Default Male)
  let gender: 0 | 1 = overrides?.fallbackGender ?? 0;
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
    (overrides?.fallbackClassId !== undefined
      ? CLASSES.find((c) => c.id === overrides.fallbackClassId)
      : undefined) ??
    CLASSES.find((c) => c.id === 7)!;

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

  let explicitThemeHits = 0;
  for (const [themeId, palette] of Object.entries(THEME_PALETTES) as [
    WowTheme,
    (typeof THEME_PALETTES)[WowTheme],
  ][]) {
    for (const kw of palette.keywords) {
      if (includesWord(lower, kw)) {
        const weight = kw === 'dark' || kw === 'elemental' || kw === 'dwarf' ? 1.5 : 3;
        themeScores[themeId] += weight;
        explicitThemeHits++;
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

  const primaryTheme: WowTheme | undefined =
    overrides?.primaryTheme ??
    (explicitThemeHits > 0 ? sortedThemes[0][0] : undefined);
  const secondaryTheme: WowTheme | undefined =
    primaryTheme && explicitThemeHits > 1
      ? sortedThemes.find(([t, s]) => t !== primaryTheme && s >= 2.0)?.[0]
      : undefined;

  if (primaryTheme) {
    detectedSignals.push(`Theme: ${THEME_PALETTES[primaryTheme].label}`);
  }
  if (secondaryTheme) {
    detectedSignals.push(`Sub-Theme: ${THEME_PALETTES[secondaryTheme].label}`);
  }

  // Stage 6: Extract deep silhouette, weapon, glow, color & availability directives
  const constraints = extractPromptConstraints(
    cleanedPrompt,
    lower,
    primaryTheme,
    detectedRace,
    detectedClass,
    matchedSpec.name
  );

  if (constraints.avoidRobeOrKilt) detectedSignals.push('Directive: No Robes / Kilts');
  if (constraints.preferredWeaponSubtypes.length > 0) {
    detectedSignals.push(
      `Weapons: ${constraints.preferredWeaponSubtypes.join(', ')}`
    );
  }
  if (constraints.obtainableOnly) detectedSignals.push('Directive: Obtainable Only');

  const styleDescriptors = STYLE_TOKENS.filter((token) => includesWord(lower, token));
  const includeLegacyIfEarned =
    overrides?.includeLegacyIfEarned ??
    (!constraints.obtainableOnly &&
      LEGACY_OPT_IN_TOKENS.some((token) => includesWord(lower, token)));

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
    constraints,
  };
}
