import { CLASSES, RACES, THEME_PALETTES } from '../data/wowMetadata';
import type { ClassInfo, ParsedPrompt, RaceInfo, WowTheme } from '../types/transmog';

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

function includesWord(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return regex.test(haystack);
}

export function parseTransmogPrompt(
  rawPrompt: string,
  overrides?: Partial<{
    raceId: number;
    gender: 0 | 1;
    classId: number;
    specName: string;
    primaryTheme: WowTheme;
    includeLegacyIfEarned: boolean;
  }>
): ParsedPrompt {
  const lower = rawPrompt.trim().toLowerCase();
  const detectedSignals: string[] = [];

  // 1. Detect Race (longest alias wins so "dark iron dwarf" beats "dwarf")
  let detectedRace: RaceInfo | undefined;
  let longestRaceAlias = 0;
  for (const race of RACES) {
    for (const alias of race.aliases) {
      if (alias.length > longestRaceAlias && includesWord(lower, alias)) {
        detectedRace = race;
        longestRaceAlias = alias.length;
      }
    }
  }
  if (overrides?.raceId !== undefined) {
    detectedRace = RACES.find((r) => r.id === overrides.raceId) ?? detectedRace;
  }
  if (!detectedRace) {
    detectedRace = RACES.find((r) => r.id === 34)!; // Default signature: Dark Iron Dwarf
  } else {
    detectedSignals.push(`Race: ${detectedRace.name} (ID ${detectedRace.id})`);
  }

  // 2. Detect Gender (0 = Male, 1 = Female)
  let gender: 0 | 1 = 0;
  if (overrides?.gender !== undefined) {
    gender = overrides.gender;
  } else if (FEMALE_TOKENS.some((t) => includesWord(lower, t))) {
    gender = 1;
    detectedSignals.push('Body: Female (gender=1)');
  } else if (MALE_TOKENS.some((t) => includesWord(lower, t))) {
    gender = 0;
    detectedSignals.push('Body: Male (gender=0)');
  }

  // 3. Detect Class & Spec
  let detectedClass: ClassInfo | undefined;
  let detectedSpecName: string | undefined;

  // Match explicit class names first (longest first, e.g., "death knight", "demon hunter")
  const classesByLength = [...CLASSES].sort((a, b) => b.name.length - a.name.length);
  for (const cls of classesByLength) {
    if (includesWord(lower, cls.name.toLowerCase())) {
      detectedClass = cls;
      break;
    }
  }

  // Match spec aliases (can also infer class if class name omitted!)
  for (const cls of CLASSES) {
    if (detectedClass && cls.id !== detectedClass.id) continue;
    for (const spec of cls.specs) {
      for (const alias of spec.aliases) {
        if (includesWord(lower, alias)) {
          detectedClass = cls;
          detectedSpecName = spec.name;
          break;
        }
      }
      if (detectedSpecName) break;
    }
    if (detectedSpecName) break;
  }

  // Fallback spec search across all classes if still undetected
  if (!detectedClass) {
    for (const cls of CLASSES) {
      for (const spec of cls.specs) {
        if (spec.aliases.some((alias) => includesWord(lower, alias))) {
          detectedClass = cls;
          detectedSpecName = spec.name;
          break;
        }
      }
      if (detectedClass) break;
    }
  }

  if (overrides?.classId !== undefined) {
    detectedClass = CLASSES.find((c) => c.id === overrides.classId) ?? detectedClass;
  }
  if (!detectedClass) {
    detectedClass = CLASSES.find((c) => c.id === 7)!; // Default signature: Shaman
  }

  const matchedSpec =
    (overrides?.specName
      ? detectedClass.specs.find((s) => s.name === overrides.specName)
      : undefined) ??
    detectedClass.specs.find((s) => s.name === detectedSpecName) ??
    detectedClass.specs[0];

  detectedSignals.push(
    `Class: ${matchedSpec.name} ${detectedClass.name} (${detectedClass.armorType})`
  );

  // 4. Score Themes from natural-language keywords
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
        // Specific primary nouns score higher than generic words like "elemental" or "dark"
        const weight = kw === 'dark' || kw === 'elemental' || kw === 'dwarf' ? 1.5 : 3;
        themeScores[themeId] += weight;
      }
    }
  }

  // Subtle racial & spec tie-breakers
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

  let primaryTheme: WowTheme = overrides?.primaryTheme ?? sortedThemes[0][0];
  let secondaryTheme: WowTheme | undefined =
    sortedThemes.find(([t, s]) => t !== primaryTheme && s >= 1.2)?.[0];

  detectedSignals.push(`Theme: ${THEME_PALETTES[primaryTheme].label}`);
  if (secondaryTheme) {
    detectedSignals.push(`Sub-Theme: ${THEME_PALETTES[secondaryTheme].label}`);
  }

  // 5. Extract style descriptors & legacy opt-in
  const styleDescriptors = STYLE_TOKENS.filter((token) => includesWord(lower, token));
  const includeLegacyIfEarned =
    overrides?.includeLegacyIfEarned ??
    LEGACY_OPT_IN_TOKENS.some((token) => includesWord(lower, token));

  return {
    rawPrompt,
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
