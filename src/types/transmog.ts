export type ArmorType = 'Cloth' | 'Leather' | 'Mail' | 'Plate' | 'Cosmetic';

export type EquipSlot =
  | 'head'
  | 'shoulder'
  | 'back'
  | 'chest'
  | 'shirt'
  | 'tabard'
  | 'wrist'
  | 'hands'
  | 'waist'
  | 'legs'
  | 'feet'
  | 'mainHand'
  | 'offHand';

export type WowTheme =
  | 'lightning'
  | 'fire'
  | 'void'
  | 'frost'
  | 'light'
  | 'fel'
  | 'nature'
  | 'arcane'
  | 'iron';

export type ExpansionId =
  | 'classic'
  | 'tbc'
  | 'wotlk'
  | 'cataclysm'
  | 'mop'
  | 'wod'
  | 'legion'
  | 'bfa'
  | 'shadowlands'
  | 'dragonflight'
  | 'tww'
  | 'midnight';

export type AvailabilityCategory = 'obtainable' | 'seasonal' | 'legacy';

export type ApproachType = 'mixed-custom' | 'curated-hybrid' | 'iconic-tier';

export type CharacterAnimation = 'idle' | 'cast' | 'combat' | 'turntable';

export type CameraPreset = 'full' | 'shoulders' | 'weapons' | 'rear';

export type ShoulderGeometryStyle =
  | 'storm-spires'
  | 'floating-orbs'
  | 'anvil-plates'
  | 'wing-crests'
  | 'void-mantle'
  | 'crusader-pauldrons'
  | 'primal-horns'
  | 'crystal-nexi';

export type HelmGeometryStyle =
  | 'storm-crown'
  | 'horned-greathelm'
  | 'hooded-cowl'
  | 'halo-casque'
  | 'primal-visage'
  | 'open-circlet';

export type WeaponGeometryStyle =
  | 'fist-claw'
  | 'storm-staff'
  | 'warhammer'
  | 'greatsword'
  | 'runeblade'
  | 'dagger'
  | 'warglaive'
  | 'bow';

export type OffHandGeometryStyle =
  | 'storm-ward'
  | 'tower-shield'
  | 'tome'
  | 'floating-orb'
  | 'none';

export interface RaceInfo {
  id: number; // Official Blizzard Race ID (e.g., 34 = Dark Iron Dwarf)
  name: string;
  aliases: string[];
  faction: 'Alliance' | 'Horde' | 'Neutral';
  bodyProfile: {
    height: number;       // Relative vertical scale
    shoulderWidth: number;
    torsoWidth: number;
    skinColor: string;
    eyeGlow: string;
    hairColor: string;
    hasBeard: boolean;
    hasHorns?: boolean;
    hasTusks?: boolean;
    earStyle?: 'normal' | 'elf' | 'vulpera' | 'none';
  };
}

export interface ClassInfo {
  id: number; // Official Blizzard Class ID (1=Warrior .. 13=Evoker)
  name: string;
  armorType: ArmorType;
  classColor: string;
  defaultWeaponMode: 'mh-oh' | '2h' | 'dual' | 'ranged';
  specs: {
    name: string;
    aliases: string[];
    defaultThemes: WowTheme[];
    weaponMode: 'mh-oh' | '2h' | 'dual' | 'ranged';
  }[];
}

export interface ExpansionMeta {
  id: ExpansionId;
  name: string;
  shortName: string;
  year: number;
  baseFidelityScore: number; // 0-100 polygon & texture pixel density baseline
  fidelityTier: 'Ultra HD (Modern)' | 'High Poly (Legion+)' | 'Mid Poly (WoD/MoP)' | 'Legacy Low-Poly';
}

export interface ItemSourceMeta {
  category: AvailabilityCategory;
  sourceLabel: string;        // e.g., "Tomb of Sargeras (Mythic)"
  encounterOrVendor: string;  // e.g., "Maiden of Vigilance" or "Provisioner Stoutforge"
  difficulty?: string;        // e.g., "Mythic", "Heroic", "Normal", "Gladiator", "Elite PvP"
  dropRate?: string;          // e.g., "~14% drop" or "12 Marks of Honor"
  seasonNote?: string;        // Extra context for Trading Post, Timewalking, Legacy/Unobtainable
}

export type ItemTierClass =
  | 'pve-tier'
  | 'pvp-gladiator'
  | 'pvp-elite'
  | 'artifact'
  | 'legendary'
  | 'heritage'
  | 'trading-post'
  | 'holiday-novelty'
  | 'cosmetic-ensemble'
  | 'dungeon-world';

export interface ItemProvenance {
  tierClass: ItemTierClass;
  expansion: ExpansionId;
  setFamilyId?: string;
  difficultyVariant?: 'LFR' | 'Normal' | 'Heroic' | 'Mythic' | 'Gladiator' | 'Elite' | 'Base';
  specialNotes?: string;
}

export type MetalFinishType =
  | 'none'
  | 'matte-dark-iron'
  | 'weathered-steel'
  | 'polished-chrome'
  | 'oxidized-teal-steel'
  | 'dull-bronze'
  | 'bright-gold'
  | 'copper';

export interface RichVisualSpec {
  dominantColors: string[];
  trimAndAccents: string[];
  metalFinish: MetalFinishType;
  saturation: 'muted' | 'rich' | 'vivid';
  colorTemperature: 'warm' | 'cool' | 'neutral' | 'mixed';
  glow: {
    level: 'none' | 'subtle' | 'heavy';
    color: string | null;
    location: string | null;
  };
  particleFx:
    | 'none'
    | 'sparks / lightning'
    | 'flames / embers'
    | 'smoke / shadow'
    | 'dripping / ooze'
    | 'floating runes / orbs'
    | 'petals / leaves';
  readsAsWeight?:
    | 'cloth / fabric'
    | 'leather / hide'
    | 'chainmail / scale'
    | 'heavy plate metal'
    | 'fur / bone / primal'
    | 'accessory / eyewear';
  readsAsForm?: string;
  primaryMaterial: string;
  secondaryMaterials: string[];
  materialMismatchNote?: string;
  ornateness: 'plain / utilitarian' | 'moderately detailed' | 'ornate / ceremonial' | 'extreme / monstrous';
  bulkiness: 'minimal' | 'moderate' | 'bulky' | 'oversized';
  coverage: 'minimal / exposed' | 'fitted' | 'full armor' | 'flowing robe / kilt';
  silhouette: string;
  layeringAndClipping?: {
    chestLength?: 'cropped' | 'standard' | 'long coat' | 'full robe';
    hidesHairOrBeard?: boolean;
  };
  visualArchetype: string;
  culturalMotif: string;
  wearAndTear: 'pristine / ceremonial' | 'clean / standard' | 'weathered / battle-worn' | 'tattered / ragged';
  tone: 'serious / grounded' | 'high-fantasy / heroic' | 'dark / menacing' | 'whimsical / novelty / silly';
  weaponRole?:
    | 'martial weapon'
    | 'caster staff / focus'
    | 'tool / improvised'
    | 'ceremonial / ornate'
    | 'trophy / monster-part'
    | 'novelty / joke';
  asymmetric: boolean;
  skinExposure: 'none / covered' | 'arms / midriff' | 'heavy / revealing';
  visualSummary: string;
  notableDetails: string[];
  matchingGuidance: string;
}

export interface TransmogItem {
  id: number;                 // Verified Blizzard Item ID
  bonusId?: number;           // Optional Wowhead difficulty/recolor bonus ID (e.g., 3563 = ToS Mythic)
  displayId?: number;         // Verified Blizzard ItemDisplayInfoID for real in-game 3D model rendering
  inventoryType?: number;     // Verified Blizzard InventoryType (1=Head, 3=Shoulder, 5/20=Chest/Robe, 14=Shield, 16=Back, etc.)
  weaponSubtype?: string;     // e.g., '1h-axe', '2h-axe', '1h-mace', 'staff', 'fist', 'shield', 'bow'
  icon?: string;              // Verified Blizzard icon slug (e.g., inv_helm_mail_raidshaman_q_01)
  name: string;
  slot: EquipSlot;
  armorType: ArmorType;
  classRestriction?: number[]; // Optional Blizzard class IDs (empty = any of armorType)
  raceRestriction?: number[];  // Optional Blizzard race IDs (e.g., [34] for Dark Iron Heritage)
  factionRestriction?: 'Alliance' | 'Horde';
  expansion: ExpansionId;
  setId?: string;             // Links pieces belonging to the same tier/ensemble
  setName?: string;
  themes: WowTheme[];
  fidelityScore: number;      // 1-100 polygon count & pixel density score
  isLowPolyWarning?: boolean;
  lowPolyNote?: string;
  source: ItemSourceMeta;
  provenance?: ItemProvenance;
  modernAlternativeId?: number; // If legacy/unobtainable or low-poly, points to active modern high-poly swap
  visual: {
    primaryHex: string;
    secondaryHex: string;
    emissiveHex: string;
    colorFamily?: string;
    paletteHsl?: number[];
    silhouette?: string;
    material?: string;
    bulkiness?: 'minimal' | 'medium' | 'bulky';
    glowLevel?: 'none' | 'subtle' | 'heavy';
    vibeTags?: string[];
    metalTrim?: 'gold' | 'silver' | 'bronze' | 'dark-iron' | 'copper' | 'none';
    metalWarmth?: 'warm' | 'cool' | 'neutral';
    accentColor?: string;
    subdued?: boolean;
    lab3d?: [number, number, number];
    hex3d?: string;
    visualNote?: string;
    visionVerified?: boolean;
    metalness: number;
    roughness: number;
    shoulderStyle?: ShoulderGeometryStyle;
    helmStyle?: HelmGeometryStyle;
    weaponStyle?: WeaponGeometryStyle;
    offHandStyle?: OffHandGeometryStyle;
    isRobe?: boolean;
    hasAnimatedFx?: boolean;
    fxDescription?: string;
  };
  richVisual?: RichVisualSpec;
  tags: string[];
}

export interface IconicTierDefinition {
  id: string;
  name: string;
  subtitle: string;
  classId: number;
  armorType: ArmorType;
  themes: WowTheme[];
  expansion: ExpansionId;
  itemIds: Partial<Record<EquipSlot, number>>;
  availability: AvailabilityCategory;
  historicalNotes: string;
  whyUndeniable: string;
  ensembleItemId?: number;
}

export type WowRegion = 'us' | 'eu' | 'kr' | 'tw';

export interface CharacterReference {
  name: string;
  realmName: string;
  realmSlug: string;
  region: WowRegion;
  matchedPhrase: string;
}

export interface EquippedArmoryItem {
  itemId: number;
  name: string;
  icon?: string;
  itemLevel?: number;
  bonusId?: number;
  displayId?: number;
  inventoryType?: number;
  isTransmog?: boolean;
}

export type CharacterPosture = 'upright' | 'hunched';

export interface ResolvedCharacterProfile {
  name: string;
  realmName: string;
  realmSlug: string;
  region: WowRegion;
  raceName: string;
  raceId: number;
  gender: 0 | 1;
  className: string;
  classId: number;
  activeSpecName: string;
  faction: 'Alliance' | 'Horde';
  guildName?: string;
  itemLevel?: number;
  thumbnailUrl?: string;
  renderUrl?: string;
  profileUrl?: string;
  equippedWeaponMode?: 'mh-oh' | '2h' | 'dual' | 'ranged';
  mainHandName?: string;
  offHandName?: string;
  equippedItems?: Partial<Record<EquipSlot, EquippedArmoryItem>>;
  hiddenArmorySlots?: EquipSlot[];
  appearanceCustomizations?: { optionId: number; choiceId: number }[];
  provider: 'raider-io' | 'blizzard-api';
  blizzardNote?: string;
  armoryTransmogWarning?: string;
}

export interface CharacterAnchorState {
  status: 'idle' | 'loading' | 'resolved' | 'not-found' | 'error';
  reference?: CharacterReference;
  profile?: ResolvedCharacterProfile;
  errorMessage?: string;
}

export interface PromptConstraints {
  avoidRobeOrKilt: boolean;
  preferRobeOrKilt: boolean;
  preferredWeaponSubtypes: string[];
  avoidWeaponSubtypes: string[];
  hideHeadRequested: boolean;
  hideBackRequested: boolean;
  hiddenSlots: EquipSlot[];
  obtainableOnly: boolean;
  preferMinimalGlow: boolean;
  colorKeywords: string[];
  loreKeywords: string[];
  promptKeywords: string[];
  creativeBrief?: string;
}

export interface ParsedPrompt {
  mode: 'general' | 'character-anchored';
  rawPrompt: string;
  cleanedPrompt: string;
  characterRef?: CharacterReference;
  resolvedCharacter?: ResolvedCharacterProfile;
  race: RaceInfo;
  gender: 0 | 1; // 0 = Male (Body 1), 1 = Female (Body 2)
  wowClass: ClassInfo;
  specName: string;
  primaryTheme?: WowTheme;
  secondaryTheme?: WowTheme;
  styleDescriptors: string[];
  detectedSignals: string[];
  includeLegacyIfEarned: boolean;
  constraints: PromptConstraints;
}

export interface SlotAssignment {
  slot: EquipSlot;
  item: TransmogItem;
  rationale: string;
  isAnchorPiece?: boolean;
  isSubstitutedFromLegacy?: boolean;
  originalLegacyItem?: TransmogItem;
  alternatives: TransmogItem[];
}

export interface ArtDirectionBrief {
  fantasy: string;
  silhouette: string;
  baseColor: string;
  metalTrim: string;
  accentGlow: string;
  forbiddenColors: string[];
  materialFamily: string;
  colorAudit?: string;
}

export interface TransmogApproach {
  id: ApproachType;
  badge: string;
  title: string;
  conceptName: string;
  summary: string;
  designPhilosophy: string;
  available: boolean;          // For Approach 3: false when no undeniable iconic tier exists
  unavailableReason?: string;
  anchorSetName?: string;
  historicalEnsembleNote?: string;
  slots: Record<EquipSlot, SlotAssignment>;
  metrics: {
    averageFidelity: number;
    modernPolyPercent: number; // % of pieces Legion+ (>=82 fidelity)
    uniqueExpansions: ExpansionId[];
    uniqueSourcesCount: number;
    obtainableNowCount: number;
    seasonalCount: number;
    legacyCount: number;
    lowPolyFlagCount: number;
  };
  wowheadUrl: string;
  wowheadParamsDisplay: string;
  ingameOutfitMacro: string;
  aiCommentary?: string;
  artDirectionBrief?: ArtDirectionBrief;
  variants?: TransmogApproach[];
}

export type ForgeQualityMode = 'fast' | 'visual' | 'deep';

export interface VisualIntentSummary {
  fantasy: string;
  dominantColors: string[];
  accentColors: string[];
  excludedColors: string[];
  hiddenSlots: string[];
  requireObtainable: boolean;
}

export interface ForgeResult {
  visualIntent?: VisualIntentSummary;
  optimizationWarnings?: string[];
  visualRetrievalUsed?: boolean;
  parsed: ParsedPrompt;
  approaches: TransmogApproach[];
  generatedAt: string;
  engineMode: 'grounded-local' | 'gemini-enhanced';
  catalogSize?: number;
}
