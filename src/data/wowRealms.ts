import type { WowRegion } from '../types/transmog';

export interface WowRealmEntry {
  name: string;
  slug: string;
  defaultRegion: WowRegion;
  aliases?: string[];
}

/**
 * Curated registry of official World of Warcraft retail realms (US, Oceanic, LatAm, & EU)
 * used to validate natural-language character+server references (e.g. "Tugwater on Moon Guard")
 * without causing false positives on general prompts like "warrior on fire".
 */
const RAW_US_REALMS: string[] = [
  'Aegwynn', 'Aerie Peak', 'Agamaggan', 'Aggramar', 'Akama', 'Alexstrasza', 'Alleria',
  'Altar of Storms', 'Alterac Mountains', 'Aman\'Thul', 'Andorhal', 'Anetheron', 'Antonidas',
  'Anub\'arak', 'Anvilmar', 'Arathor', 'Archimonde', 'Area 52', 'Argent Dawn', 'Arthas',
  'Arygos', 'Auchindoun', 'Azgalor', 'Azjol-Nerub', 'Azralon', 'Azshara', 'Azuremyst',
  'Baelgun', 'Balnazzar', 'Barthilas', 'Black Dragonflight', 'Blackhand', 'Blackrock',
  'Blackwater Raiders', 'Blackwing Lair', 'Blade\'s Edge', 'Bladefist', 'Bleeding Hollow',
  'Blood Furnace', 'Bloodhoof', 'Bloodscalp', 'Bonechewer', 'Borean Tundra', 'Boulderfist',
  'Bronzebeard', 'Burning Blade', 'Burning Legion', 'Caelestrasz', 'Cairne', 'Cenarion Circle',
  'Cenarius', 'Cho\'gall', 'Chromaggus', 'Coilfang', 'Crushridge', 'Daggerspine', 'Dalaran',
  'Dalvengyr', 'Dark Iron', 'Darkspear', 'Darrowmere', 'Dath\'Remar', 'Dawnbringer', 'Deathwing',
  'Demon Soul', 'Dentarg', 'Destromath', 'Dethecus', 'Detheroc', 'Doomhammer', 'Draenor',
  'Dragonblight', 'Dragonmaw', 'Drak\'Tharon', 'Drak\'thul', 'Draka', 'Drakkari', 'Dreadmaul',
  'Drenden', 'Dunemaul', 'Durotan', 'Duskwood', 'Earthen Ring', 'Echo Isles', 'Eitrigg',
  'Eldre\'Thalas', 'Elune', 'Emerald Dream', 'Eonar', 'Eredar', 'Executus', 'Exodar',
  'Farstriders', 'Feathermoon', 'Fenris', 'Firetree', 'Fizzcrank', 'Frostmane', 'Frostmourne',
  'Frostwolf', 'Galakrond', 'Gallywix', 'Garithos', 'Garona', 'Garrosh', 'Ghostlands',
  'Gilneas', 'Gnomeregan', 'Goldrinn', 'Gorefiend', 'Gorgonnash', 'Greymane', 'Grizzly Hills',
  'Gul\'dan', 'Gundrak', 'Gurubashi', 'Hakkar', 'Haomarush', 'Hellscream', 'Hydraxis', 'Hyjal',
  'Icecrown', 'Illidan', 'Jaedenar', 'Jubei\'Thos', 'Kael\'thas', 'Kalecgos', 'Kargath',
  'Kel\'Thuzad', 'Khadgar', 'Khaz Modan', 'Khaz\'goroth', 'Kil\'jaeden', 'Kilrogg', 'Kirin Tor',
  'Korgath', 'Korialstrasz', 'Kul Tiras', 'Laughing Skull', 'Lethon', 'Lightbringer',
  'Lightning\'s Blade', 'Lightninghoof', 'Llane', 'Lothar', 'Madoran', 'Maelstrom', 'Magtheridon',
  'Maiev', 'Mal\'Ganis', 'Malfurion', 'Malorne', 'Malygos', 'Mannoroth', 'Medivh', 'Misha',
  'Mok\'Nathal', 'Moon Guard', 'Moonrunner', 'Mug\'thol', 'Muradin', 'Nagrand', 'Nathrezim',
  'Nazgrel', 'Nazjatar', 'Nemesis', 'Ner\'zhul', 'Nesingwary', 'Nordrassil', 'Norgannon',
  'Onyxia', 'Perenolde', 'Proudmoore', 'Quel\'Thalas', 'Quel\'dorei', 'Ragnaros', 'Ravencrest',
  'Ravenholdt', 'Rexxar', 'Rivendare', 'Runetotem', 'Sargeras', 'Saurfang', 'Scarlet Crusade',
  'Scilla', 'Sen\'jin', 'Sentinels', 'Shadow Council', 'Shadowmoon', 'Shadowsong', 'Shandris',
  'Shattered Halls', 'Shattered Hand', 'Shu\'halo', 'Silver Hand', 'Silvermoon', 'Sisters of Elune',
  'Skullcrusher', 'Skywall', 'Smolderthorn', 'Spinebreaker', 'Spirestone', 'Staghelm', 'Steamwheedle Cartel',
  'Stonemaul', 'Stormrage', 'Stormreaver', 'Stormscale', 'Suramar', 'Tanaris', 'Terenas',
  'Terokkar', 'Thaurissan', 'The Forgotten Coast', 'The Scryers', 'The Underbog', 'The Venture Co',
  'Thorium Brotherhood', 'Thrall', 'Thunderhorn', 'Thunderlord', 'Tichondrius', 'Tol Barad',
  'Tortheldrin', 'Trollbane', 'Turalyon', 'Twisting Nether', 'Uldaman', 'Uldum', 'Undermine',
  'Ursin', 'Uther', 'Vashj', 'Vek\'nilash', 'Velen', 'Warsong', 'Whisperwind', 'Wildhammer',
  'Windrunner', 'Winterhoof', 'Wyrmrest Accord', 'Ysera', 'Ysondre', 'Zangarmarsh', 'Zul\'jin',
  'Zuluhed',
];

const RAW_EU_EXCLUSIVE_REALMS: string[] = [
  'Al\'Akir', 'Alonsus', 'Anachronos', 'Aszune', 'Aerie Peak', 'Chamber of Aspects',
  'Chants éternels', 'Confrérie du Thorium', 'Conseil des Ombres', 'Culte de la Rive noire',
  'Darkmoon Faire', 'Darksorrow', 'Defias Brotherhood', 'Die Aldor', 'Die Arguswacht',
  'Die Nachtwache', 'Die Silberne Hand', 'Die Todeskrallen', 'Die ewige Wacht', 'Doomhammer',
  'Dun Modr', 'Dun Morogh', 'Echsenkessel', 'Elune', 'Emeriss', 'Festung der Stürme',
  'Forscherliga', 'Frostwhisper', 'Genjuros', 'Gordunni', 'Grim Batol', 'Hakkar', 'Hellfire',
  'Howling Fjord', 'Kazzak', 'Khadgar', 'Khaz Modan', 'Kirin Tor', 'Krag\'jin', 'Krasus',
  'Kult der Verdammten', 'La Croisade écarlate', 'Les Clairvoyants', 'Les Sentinelles',
  'Lordaeron', 'Los Errantes', 'Madmortem', 'Magtheridon', 'Malfurion', 'Malorne', 'Marécage de Zangar',
  'Minahonda', 'Moonglade', 'Nefarian', 'Nera\'thor', 'Nethersturm', 'Nozdormu', 'Onyxia',
  'Outland', 'Pozzo dell\'Eternità', 'Rajaxx', 'Rashgarroth', 'Rat von Dalaran', 'Razuvious',
  'Sanguino', 'Sargeras', 'Saurfang', 'Scarshield Legion', 'Sen\'jin', 'Shattrath', 'Shen\'dralar',
  'Sinstralis', 'Soulflayer', 'Sporeggar', 'Sunstrider', 'Sylvanas', 'Taerar', 'Talnivarr',
  'Tarren Mill', 'Teldrassil', 'Temple noir', 'Terrordar', 'The Maelstrom', 'The Sha\'tar',
  'Throk\'Feroth', 'Tirion', 'Todeswache', 'Trois Rivières', 'Twilight\'s Hammer', 'Tyrande',
  'Ulduar', 'Un\'Goro', 'Varimathras', 'Vek\'lor', 'Vol\'jin', 'Wildhammer', 'Wrathbringer',
  'Xavius', 'Ysera', 'Zenedar', 'Zirkel des Cenarius', 'Zul\'jin',
];

export function toRealmSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeRealmKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const realmMap = new Map<string, WowRealmEntry>();

for (const name of RAW_US_REALMS) {
  const key = normalizeRealmKey(name);
  if (!realmMap.has(key)) {
    realmMap.set(key, {
      name,
      slug: toRealmSlug(name),
      defaultRegion: 'us',
    });
  }
}

for (const name of RAW_EU_EXCLUSIVE_REALMS) {
  const key = normalizeRealmKey(name);
  if (!realmMap.has(key)) {
    realmMap.set(key, {
      name,
      slug: toRealmSlug(name),
      defaultRegion: 'eu',
    });
  }
}

// Common abbreviations / shorthand community names
const SHORTHAND_ALIASES: Record<string, string> = {
  mg: 'Moon Guard',
  wra: 'Wyrmrest Accord',
  a52: 'Area 52',
  kt: 'Kel\'Thuzad',
  ed: 'Emerald Dream',
  bh: 'Bleeding Hollow',
  ad: 'Argent Dawn',
  tm: 'Tarren Mill',
  tn: 'Twisting Nether',
};

export const WOW_REALMS: WowRealmEntry[] = Array.from(realmMap.values()).sort(
  (a, b) => b.name.length - a.name.length
);

export const POPULAR_REALMS: string[] = [
  'Moon Guard',
  'Area 52',
  'Stormrage',
  'Illidan',
  'Wyrmrest Accord',
  'Sargeras',
  'Proudmoore',
  'Tichondrius',
  'Mal\'Ganis',
  'Thrall',
  'Zul\'jin',
  'Frostmourne',
  'Silvermoon',
  'Kazzak',
  'Tarren Mill',
  'Draenor',
  'Argent Dawn',
  'Twisting Nether',
];

/**
 * Resolves a candidate realm string against official WoW realms.
 * Returns null if the string is not a valid WoW server (preventing false positives).
 */
export function matchWowRealm(candidate: string): WowRealmEntry | null {
  const cleaned = candidate.trim().replace(/[.,!?;:]+$/, '');
  if (!cleaned) return null;

  const key = normalizeRealmKey(cleaned);
  if (realmMap.has(key)) {
    return realmMap.get(key)!;
  }

  const shorthandTarget = SHORTHAND_ALIASES[key];
  if (shorthandTarget) {
    return realmMap.get(normalizeRealmKey(shorthandTarget)) ?? null;
  }

  return null;
}
