#!/usr/bin/env python3
"""
Populates structured ItemProvenance (PvE Tier, PvP Gladiator/Elite, Artifacts, Legendaries,
Heritage, Trading Post, Holiday/Novelty, expansion, difficultyVariant, setFamilyId) across
all 6,215 items in public/data/expandedDb2Catalog.json, and merges the 36 high-res 2x2
close-up RichVisualSpec entries inspected from closeup_01..09.png.
"""
import json
import os
import re

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')

# Known iconic Legendary & Legion Artifact IDs in WoW
ARTIFACT_KEYWORDS = re.compile(
    r"\b(fist of ra-den|highkeeper's ward|doomhammer|sharas'dal|ashbringer|truthguard|silver hand|"
    r"aluneth|felo'melorn|ebonchill|ulthalesh|skull of the man'ari|scepter of sargeras|"
    r"twinblades of the deceiver|aldrachi warblades|fangs of ashamane|claws of ursoc|g'hanir|"
    r"scythe of elune|thas'dorah|titanstrike|talonclaw|sheilun|fu zan|fists of the heavens|"
    r"t'uure|light's wrath|xal'atath|kingslayers|dreadblades|fangs of the devourer|"
    r"maw of the damned|blades of the fallen prince|apocalypse|strom'kar|warswords of the valarjar|"
    r"scale of the earth-warder)\b",
    re.I,
)
LEGENDARY_KEYWORDS = re.compile(
    r"\b(thunderfury|sulfuras|warglaive of azzinoth|thori'dal|val'anyr|shadowmourne|"
    r"dragonwrath|fangs of the father|rae'shalare|nasz'uro|fyr'alath)\b",
    re.I,
)


def classify_provenance(item: dict) -> dict:
    name = item.get('name') or ''
    set_name = item.get('setName') or ''
    src = item.get('source') or {}
    src_label = src.get('sourceLabel') or ''
    diff = src.get('difficulty') or ''
    cat = src.get('category') or 'obtainable'
    hay = f'{name} {set_name} {src_label} {diff}'.lower()

    tier_class = 'dungeon-world'
    difficulty_variant = 'Base'
    special_notes = None

    if LEGENDARY_KEYWORDS.search(name):
        tier_class = 'legendary'
        special_notes = 'Iconic World of Warcraft Legendary weapon.'
    elif ARTIFACT_KEYWORDS.search(name):
        tier_class = 'artifact'
        special_notes = 'Legion Class Hall Artifact appearance.'
    elif item.get('raceRestriction') or 'heritage' in hay:
        tier_class = 'heritage'
        special_notes = 'Racial Heritage armor set.'
    elif 'elite' in hay and ('pvp' in hay or 'gladiator' in hay or 'combatant' in hay or 'aspirant' in hay):
        tier_class = 'pvp-elite'
        difficulty_variant = 'Elite'
        if cat == 'legacy':
            special_notes = 'Retired seasonal Rated PvP Elite recolor.'
    elif any(k in hay for k in ['gladiator', 'aspirant', 'combatant', 'warmonger', 'competitor', 'pvp']):
        tier_class = 'pvp-gladiator'
        difficulty_variant = 'Gladiator'
    elif any(k in hay for k in ['trading post', 'trader', 'plunder']):
        tier_class = 'trading-post'
    elif any(k in hay for k in ['brewfest', 'hallow', 'winter veil', 'midsummer', 'noblegarden', 'lunar festival', 'love is in the air', 'pirates\' day', 'murloc']):
        tier_class = 'holiday-novelty'
    elif item.get('setId') or item.get('setName'):
        if any(k in hay for k in ['raid', 'tier', 'mythic', 'heroic', 'lfr', 'catalyst', 'regalia', 'battlegear', 'vestments', 'plate', 'armor']):
            tier_class = 'pve-tier'
        else:
            tier_class = 'cosmetic-ensemble'

    if difficulty_variant == 'Base':
        if 'mythic' in hay:
            difficulty_variant = 'Mythic'
        elif 'heroic' in hay:
            difficulty_variant = 'Heroic'
        elif 'lfr' in hay or 'raid finder' in hay:
            difficulty_variant = 'LFR'
        elif 'normal' in hay:
            difficulty_variant = 'Normal'

    prov = {
        'tierClass': tier_class,
        'expansion': item.get('expansion') or 'tww',
        'difficultyVariant': difficulty_variant,
    }
    if item.get('setId'):
        prov['setFamilyId'] = str(item['setId'])
    elif item.get('setName'):
        prov['setFamilyId'] = re.sub(r'[^a-z0-9]+', '-', set_name.lower()).strip('-')
    if special_notes:
        prov['specialNotes'] = special_notes
    return prov


def rv(
    dominantColors,
    trimAndAccents,
    metalFinish,
    saturation,
    colorTemperature,
    glowLevel,
    glowColor,
    glowLoc,
    particleFx,
    readsAsWeight,
    primaryMaterial,
    secondaryMaterials,
    ornateness,
    bulkiness,
    coverage,
    silhouette,
    visualArchetype,
    culturalMotif,
    wearAndTear,
    tone,
    asymmetric,
    skinExposure,
    visualSummary,
    notableDetails,
    matchingGuidance,
    *,
    readsAsForm=None,
    weaponRole=None,
    materialMismatchNote=None,
    chestLength=None,
    hidesHairOrBeard=None,
):
    spec = {
        'dominantColors': dominantColors,
        'trimAndAccents': trimAndAccents,
        'metalFinish': metalFinish,
        'saturation': saturation,
        'colorTemperature': colorTemperature,
        'glow': {'level': glowLevel, 'color': glowColor, 'location': glowLoc},
        'particleFx': particleFx,
        'primaryMaterial': primaryMaterial,
        'secondaryMaterials': secondaryMaterials,
        'ornateness': ornateness,
        'bulkiness': bulkiness,
        'coverage': coverage,
        'silhouette': silhouette,
        'visualArchetype': visualArchetype,
        'culturalMotif': culturalMotif,
        'wearAndTear': wearAndTear,
        'tone': tone,
        'asymmetric': asymmetric,
        'skinExposure': skinExposure,
        'visualSummary': visualSummary,
        'notableDetails': notableDetails,
        'matchingGuidance': matchingGuidance,
    }
    if readsAsWeight:
        spec['readsAsWeight'] = readsAsWeight
    if readsAsForm:
        spec['readsAsForm'] = readsAsForm
    if weaponRole:
        spec['weaponRole'] = weaponRole
    if materialMismatchNote:
        spec['materialMismatchNote'] = materialMismatchNote
    if chestLength is not None or hidesHairOrBeard is not None:
        spec['layeringAndClipping'] = {}
        if chestLength is not None:
            spec['layeringAndClipping']['chestLength'] = chestLength
        if hidesHairOrBeard is not None:
            spec['layeringAndClipping']['hidesHairOrBeard'] = hidesHairOrBeard
    return spec


# All 36 high-res 2x2 close-up visually verified specs
CLOSEUP_SPECS = {
    # === HEAD ===
    237456: rv(
        ['matte dark gunmetal charcoal', 'muted deep maroon-brown'],
        ['dark maroon brow crest', 'riveted grill faceplate'],
        'matte-dark-iron', 'muted', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'matte dark iron', ['dark leather under-hood'],
        'plain / utilitarian', 'minimal', 'full armor', 'compact dark-iron grill helmet',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Compact dark gunmetal-iron full-face grill helmet with a muted maroon-brown brow rim and zero glow.',
        ['covers full face and beard', 'reads as utilitarian dark iron'],
        'Pairs seamlessly with matte dark-iron, charcoal, and muted maroon/brown veteran pieces.',
        materialMismatchNote='Mail slot, but visually reads as a compact dark-iron plate grill helmet.',
        hidesHairOrBeard=True,
    ),
    211024: rv(
        ['oxidized greenish-teal cloth', 'muted pale blue-steel'],
        ['oxidized teal hood & face wrap', 'pale silver-grey visor'],
        'oxidized-teal-steel', 'muted', 'cool', 'none', None, None, 'none',
        'cloth / fabric', 'matte oxidized teal cloth', ['weathered blue-steel visor'],
        'moderately detailed', 'moderate', 'full armor', 'hooded teal cloth & steel coif',
        'wilderness scout', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Oxidized greenish-teal fabric coif and lower face wrap paired with a weathered pale-steel visor.',
        ['distinct greenish-teal tint clashes with neutral charcoal or warm brown'],
        'Pairs only with oxidized-teal or cool weathered-steel pieces; clashes with dark gunmetal or warm bronze.',
        hidesHairOrBeard=True,
    ),
    244596: rv(
        ['warm cream-tan cloth', 'muted satin gold'],
        ['small royal-blue forehead gem', 'small blue chin gem'],
        'bright-gold', 'rich', 'warm', 'none', None, None, 'none',
        'cloth / fabric', 'stiff cream cloth hood', ['gold metallic edging', 'blue gems'],
        'ornate / ceremonial', 'minimal', 'fitted', 'pointed cream-and-gold open hood',
        'regal noble', 'elven / thalassian', 'pristine / ceremonial', 'high-fantasy / heroic',
        False, 'none / covered',
        'Clean cream-and-tan cloth hood framed with polished gold piping and two small royal-blue gems.',
        ['leaves face and beard open'],
        'Pairs with regal gold, ivory, or royal-blue sets; clashes with gritty dark-iron veteran looks.',
        hidesHairOrBeard=False,
    ),
    218371: rv(
        ['weathered warm bronze-gold'],
        ['crescent brow crest', 'perforated gold faceplate'],
        'dull-bronze', 'rich', 'warm', 'none', None, None, 'none',
        'heavy plate metal', 'weathered bronze-gold metal', ['brown leather neck lining'],
        'moderately detailed', 'minimal', 'full armor', 'compact weathered bronze-gold grill helm',
        'frontline soldier', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Compact weathered warm bronze-gold full-face grill helmet with no glow.',
        ['covers full face and beard'],
        'Pairs with dull-bronze and warm brown leather sets; clashes with cool silver or dark gunmetal.',
        materialMismatchNote='Mail slot, visually reads as a bronze-gold metal visor helm.',
        hidesHairOrBeard=True,
    ),

    # === SHOULDERS ===
    221140: rv(
        ['matte dark gunmetal charcoal', 'dark slate grey'],
        ['tiny muted dark-red top rivets', 'dark plum under-trim'],
        'matte-dark-iron', 'muted', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'matte dark charcoal metal', ['muted dark-plum edging'],
        'plain / utilitarian', 'minimal', 'fitted', 'low-profile layered dark-iron pauldrons',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Sleek, low-profile layered dark gunmetal-iron pauldrons with subtle dark-plum border and tiny muted red rivets.',
        ['very compact silhouette — not bulky'],
        'Pairs cleanly with matte dark-iron, charcoal, and muted maroon pieces; clashes with bright chrome or gold.',
    ),
    211026: rv(
        ['weathered cool pale steel', 'muted slate purple'],
        ['pointed upward inner rim', 'oxidized teal lower corner'],
        'weathered-steel', 'muted', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'weathered steel plates', ['muted plum/teal trim'],
        'moderately detailed', 'moderate', 'fitted', 'flared upturned weathered-steel pauldrons',
        'frontline soldier', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Angled weathered pale-steel pauldrons with subtle muted-plum striping and tiny oxidized-teal accents.',
        ['upturned inner ridge frames the neck'],
        'Pairs with weathered cool steel and oxidized-teal armor; clashes with warm bronze/gold.',
    ),
    246650: rv(
        ['bright polished chrome silver', 'dark charcoal under-layer'],
        ['bright emerald-green top gems', 'dark maroon trim lines'],
        'polished-chrome', 'rich', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'bright polished silver metal', ['green gems', 'maroon inlay'],
        'ornate / ceremonial', 'moderate', 'fitted', 'layered bright-silver pauldrons with green gems',
        'regal noble', 'elven / thalassian', 'pristine / ceremonial', 'high-fantasy / heroic',
        False, 'none / covered',
        'Bright polished chrome-silver layered pauldrons featuring distinct emerald-green gems on top and dark maroon inlays.',
        ['chrome finish and green gems clash with weathered matte dark-iron'],
        'Pairs with polished chrome silver and emerald/maroon accents; clashes with matte dark-iron or warm brown.',
    ),
    218380: rv(
        ['warm weathered bronze-gold', 'dark brown leather'],
        ['leather utility pouch on left shoulder', 'gold sunburst emblem on right shoulder'],
        'dull-bronze', 'rich', 'warm', 'none', None, None, 'none',
        'heavy plate metal', 'weathered bronze-gold plates', ['stitched brown leather pouch'],
        'moderately detailed', 'moderate', 'fitted', 'asymmetric weathered-bronze & pouch pauldrons',
        'wilderness scout', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        True, 'none / covered',
        'Asymmetric weathered bronze-gold pauldrons featuring a strapped brown leather pouch on the left and a sunburst crest on the right.',
        ['asymmetric left/right silhouette', 'practical utility pouch'],
        'Pairs cleanly with warm bronze, chestnut leather, and brown veteran sets; clashes with cool silver.',
    ),

    # === CHESTS ===
    202482: rv(
        ['dark espresso brown', 'muted deep burgundy-maroon'],
        ['weathered dark-iron chest diamond plates', 'subtle dull-bronze stitching'],
        'matte-dark-iron', 'muted', 'warm', 'none', None, None, 'none',
        'leather / hide', 'weathered dark espresso leather', ['muted maroon wrapped cloth scarf', 'dark-iron center plates'],
        'plain / utilitarian', 'moderate', 'fitted', 'high-collar draped scarf & rugged leather-mail vest',
        'wilderness scout', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Rugged dark espresso-brown leather-and-mail tunic topped with a heavy muted-burgundy cloth scarf and matte dark-iron center plates.',
        ['high collar looks great with shoulders hidden', 'zero glow'],
        'Anchors grounded dark-brown, muted-maroon, and matte dark-iron veteran outfits; clashes with bright chrome or neon.',
        materialMismatchNote='Mail slot, visually reads as rugged dark leather and wrapped cloth over mail.',
        chestLength='standard',
    ),
    212023: rv(
        ['dark charcoal brown', 'slate grey scales', 'muted dusty blue waist'],
        ['weathered grey fur collar', 'dark red cuff lacing'],
        'matte-dark-iron', 'muted', 'cool', 'none', None, None, 'none',
        'chainmail / scale', 'dark charcoal scale & leather', ['weathered grey wolf fur collar'],
        'moderately detailed', 'moderate', 'fitted', 'fur-collared rugged dark-scale veteran tunic',
        'tribal hunter / shaman', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Rugged dark brown-and-charcoal scale tunic with a thick weathered grey fur collar and subtle slate-blue lower abdomen.',
        ['grey fur collar frames hidden-shoulder looks cleanly'],
        'Pairs with weathered charcoal, dark brown leather, and fur-trimmed pieces.',
        chestLength='standard',
    ),
    219166: rv(
        ['dark slate steel', 'deep navy-teal forearms', 'dark espresso upper arms'],
        ['dull weathered bronze chest filigree', 'dark grey fur collar'],
        'dull-bronze', 'muted', 'mixed', 'none', None, None, 'none',
        'chainmail / scale', 'dark slate metal & dark leather', ['dark fur collar', 'dull bronze scrollwork'],
        'moderately detailed', 'moderate', 'fitted', 'fur-collared dark-slate & navy maritime hauberk',
        'wilderness scout', 'pirate / nautical', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Subdued dark slate-steel breastplate with a dark grey fur collar, dull bronze scrollwork, and deep navy-teal sleeves.',
        ['deep navy sleeves need dark charcoal or navy pants'],
        'Pairs with dark slate, deep navy, and dull-bronze veteran pieces.',
        chestLength='standard',
    ),
    246645: rv(
        ['oxidized pale grey-green', 'dark charcoal chainmail sleeves', 'muted maroon chest diamonds'],
        ['bright silver-grey chevron yoke'],
        'weathered-steel', 'muted', 'cool', 'none', None, None, 'none',
        'chainmail / scale', 'dark charcoal chainmail', ['pale steel-grey plated yoke', 'muted maroon panels'],
        'moderately detailed', 'minimal', 'fitted', 'short-sleeve charcoal-and-silver scale hauberk',
        'frontline soldier', 'elven / thalassian', 'clean / standard', 'serious / grounded',
        False, 'arms / midriff',
        'Short-sleeved dark charcoal chainmail hauberk with a pale silver-grey patterned chest yoke and muted maroon diamond inlays.',
        ['leaves forearms bare'],
        'Pairs with weathered silver-grey and dark charcoal chainmail; clashes with warm brown/bronze.',
        chestLength='standard',
    ),
    271876: rv(
        ['deep charcoal plum-black', 'dark espresso scales'],
        ['thin muted bronze-gold collar piping', 'tiny dark-red chest eye accents'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'chainmail / scale', 'dark charcoal scale armor', ['thin bronze trim'],
        'moderately detailed', 'minimal', 'fitted', 'sleeveless high-collar dark-scale cuirass',
        'dark assassin / rogue', 'universal / generic', 'clean / standard', 'dark / menacing',
        False, 'arms / midriff',
        'Sleeveless high-collared dark charcoal-brown scale cuirass edged with thin dull-bronze piping.',
        ['leaves full arms exposed — great for tattooed Orcs or Brawlers'],
        'Pairs with matte dark-iron, espresso brown, and dull-bronze pieces.',
        chestLength='standard',
    ),

    # === HANDS ===
    219492: rv(
        ['dark espresso brown', 'matte dark gunmetal iron'],
        ['thin dull-bronze cuff rim', 'dark-iron riveted forearm straps'],
        'matte-dark-iron', 'muted', 'warm', 'none', None, None, 'none',
        'leather / hide', 'thick dark espresso leather', ['riveted dark-iron plates', 'thin dull-bronze trim'],
        'plain / utilitarian', 'minimal', 'fitted', 'riveted dark-brown leather & iron veteran gloves',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Utilitarian dark espresso-brown leather gloves reinforced with riveted matte dark-iron bracers and thin dull-bronze edging.',
        ['zero glow', 'matches dark-iron and warm espresso-brown sets cleanly'],
        'Pairs seamlessly with espresso leather, matte dark-iron, and thin dull-bronze trim.',
        materialMismatchNote='Mail slot, visually reads as rugged riveted leather gloves.',
    ),
    211023: rv(
        ['muted plum-brown leather', 'oxidized teal-grey cuff edge'],
        ['fingerless glove tips', 'pale steel wrist plate', 'brass cuff rivets'],
        'oxidized-teal-steel', 'muted', 'mixed', 'none', None, None, 'none',
        'leather / hide', 'heavy brown-plum leather', ['oxidized teal trim', 'steel forearm guard'],
        'moderately detailed', 'moderate', 'fitted', 'wide-cuffed fingerless brown-plum gloves',
        'wilderness scout', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Wide flared brown-plum leather cuffs with oxidized teal trim and fingerless dark gloves.',
        ['wide bell cuffs add forearm bulk', 'exposed fingertips'],
        'Pairs with oxidized-teal and weathered plum-brown sets.',
    ),
    193445: rv(
        ['warm chocolate brown leather', 'muted antique gold cuff'],
        ['smooth pointed leather gauntlet cuffs'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'leather / hide', 'smooth chocolate-brown leather', ['dull bronze-gold cuff rim'],
        'plain / utilitarian', 'minimal', 'fitted', 'clean brown leather gloves with bronze cuffs',
        'wilderness scout', 'universal / generic', 'clean / standard', 'serious / grounded',
        False, 'none / covered',
        'Simple warm chocolate-brown leather gauntlets with clean dull-bronze cuff edging and zero glow.',
        ['very clean, low-bulk silhouette'],
        'Pairs cleanly with warm brown leather and dull-bronze trim.',
        materialMismatchNote='Mail slot, visually reads as simple leather gloves.',
    ),
    194346: rv(
        ['warm reddish-brown leather', 'pale cool steel-silver cuffs'],
        ['silver diamond cuff rivets'],
        'weathered-steel', 'muted', 'mixed', 'none', None, None, 'none',
        'leather / hide', 'reddish-brown leather', ['pale cool-steel flared cuffs'],
        'plain / utilitarian', 'minimal', 'fitted', 'brown leather gloves with pale-steel cuffs',
        'wilderness scout', 'universal / generic', 'clean / standard', 'serious / grounded',
        False, 'none / covered',
        'Simple reddish-brown leather gloves topped with bright pale-steel flared cuffs.',
        ['bright steel cuffs stand out against all-dark arms'],
        'Pairs with weathered cool steel and warm brown leather.',
    ),

    # === WAIST ===
    237459: rv(
        ['matte dark gunmetal charcoal', 'muted deep maroon-brown'],
        ['circular dark-iron buckle', 'dark iron chain links', 'layered matte iron tasset'],
        'matte-dark-iron', 'muted', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'matte dark gunmetal iron', ['dark leather strap', 'iron chain'],
        'plain / utilitarian', 'moderate', 'fitted', 'rugged dark-iron chained veteran belt',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Heavy matte dark gunmetal-iron belt with a round iron buckle, dark chain links, and a muted maroon-edged front plate.',
        ['ties dark-iron, charcoal, and muted maroon pieces together'],
        'Pairs seamlessly with matte dark-iron, espresso brown, and muted maroon veteran armor.',
    ),
    257206: rv(
        ['cool pale blue-silver', 'bright royal indigo-blue'],
        ['long pointed pale-silver loin-drape'],
        'weathered-steel', 'rich', 'cool', 'none', None, None, 'none',
        'heavy plate metal', 'pale blue-silver metal', ['bright royal-blue waist band'],
        'moderately detailed', 'moderate', 'fitted', 'royal-blue belt with long pale-silver drape',
        'regal noble', 'universal / generic', 'clean / standard', 'high-fantasy / heroic',
        False, 'none / covered',
        'Royal-blue waist sash with a pointed cool pale-silver metal buckle and long hanging pale-silver cloth drape.',
        ['royal-blue band clashes with neutral charcoal/brown outfits'],
        'Pairs only with royal-blue and cool pale-silver sets; clashes with dark brown/maroon.',
    ),
    202467: rv(
        ['warm amber-brown fur', 'dark charcoal iron'],
        ['glowing orange ember rune buckle', 'bone tusks & leather pouch'],
        'dull-bronze', 'rich', 'warm', 'subtle', 'orange', 'center rune buckle and left tusk', 'none',
        'fur / bone / primal', 'fur-and-leather belt', ['bone tusks', 'glowing orange rune'],
        'ornate / ceremonial', 'moderate', 'fitted', 'tribal tusk-and-fur belt with glowing ember rune',
        'tribal hunter / shaman', 'tribal / primal', 'weathered / battle-worn', 'high-fantasy / heroic',
        True, 'none / covered',
        'Asymmetric tribal belt with a glowing orange rune buckle, ivory tusks, yellow-brown fur drape, and a leather pouch.',
        ['visible orange glow — NOT subdued/no-glow'],
        'Great for primal/fire shamans; avoid for subdued no-glow veteran requests.',
    ),

    # === LEGS ===
    246649: rv(
        ['dark weathered charcoal-brown scales', 'muted sage-grey hip trim'],
        ['pale oxidized sage-grey side hip strips'],
        'matte-dark-iron', 'muted', 'neutral', 'none', None, None, 'none',
        'chainmail / scale', 'matte dark charcoal-brown metal scales', ['muted sage-grey border strips'],
        'plain / utilitarian', 'minimal', 'fitted', 'simple dark charcoal-brown scale leggings',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Clean dark charcoal-brown overlapping scale leggings with thin muted sage-grey strips along the upper outer hips.',
        ['subtle sage-grey hip strips may peek out under narrow belts'],
        'Pairs cleanly with dark charcoal, espresso brown, and weathered iron armor.',
    ),
    221129: rv(
        ['dark charcoal-grey scales', 'muted deep maroon-red', 'dark plum hip strips'],
        ['muted maroon knee cuffs', 'dark plum outer hip border'],
        'matte-dark-iron', 'muted', 'mixed', 'none', None, None, 'none',
        'chainmail / scale', 'dark charcoal metal scales', ['muted maroon cloth trim'],
        'plain / utilitarian', 'minimal', 'fitted', 'dark charcoal scale leggings with muted maroon trim',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Fitted dark charcoal-grey scale leggings accented with muted deep-maroon knee bands and dark plum waist trim.',
        ['matches dark gunmetal and muted maroon tops cleanly'],
        'Pairs seamlessly with matte dark-iron and muted burgundy/maroon chests and belts.',
    ),
    249324: rv(
        ['earthy dark chocolate brown', 'muted olive-moss green'],
        ['olive-green layered hip plates with bone claw tips', 'rust-brown knee straps'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'leather / hide', 'matte dark brown leather', ['muted olive-green bone-tipped hip guards'],
        'moderately detailed', 'moderate', 'fitted', 'rugged brown leather & olive hip-guard pants',
        'wilderness scout', 'tribal / primal', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Weathered dark brown leather trousers topped with muted olive-green scale hip guards and small bone claw tips.',
        ['zero fire/flame visuals despite the item name'],
        'Pairs with earthy brown, olive-green, and tribal/ranger looks.',
    ),
    263617: rv(
        ['muted blue-grey chainmail', 'dark charcoal-violet'],
        ['flared pale blue-steel hip plates'],
        'weathered-steel', 'muted', 'cool', 'none', None, None, 'none',
        'chainmail / scale', 'grey-violet chainmail', ['angled pale blue-steel hip tassets'],
        'moderately detailed', 'moderate', 'fitted', 'flared hip-plate cool-grey chainmail pants',
        'battle-mage / caster', 'cosmic / void', 'clean / standard', 'high-fantasy / heroic',
        False, 'none / covered',
        'Muted cool grey-violet chainmail trousers flanked by wide angled pale blue-steel hip plates.',
        ['cool lavender-grey tint clashes with warm brown/espresso sets'],
        'Pairs with cool pale-steel and muted violet/void armor.',
    ),

    # === FEET ===
    255907: rv(
        ['muted reddish-bronze', 'dark aubergine purple'],
        ['pointed bronze shin peaks', 'recessed dark purple shin panels'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'heavy plate metal', 'heavy plated reddish-bronze metal', ['dark purple recessed metal panels'],
        'moderately detailed', 'moderate', 'full armor', 'pointed mid-calf plated bronze sabatons',
        'frontline soldier', 'universal / generic', 'clean / standard', 'serious / grounded',
        False, 'none / covered',
        'Pointed reddish-bronze plated metal boots with dark purple recessed shin panels and flared knee-peaks. Clearly rigid metal armor, NOT soft leather.',
        ['rigid plated metal sabatons — avoid when user asks for no heavy boots or leather boots'],
        'Pairs with dull-bronze or dark plum armor; clashes with matte black/gunmetal or cool steel.',
        materialMismatchNote='Mail slot, but visually reads as pointed heavy plated bronze metal sabatons.',
    ),
    218364: rv(
        ['warm chestnut brown leather'],
        ['wide folded leather cuffs', 'muted bronze ankle buckles'],
        'dull-bronze', 'rich', 'warm', 'none', None, None, 'none',
        'leather / hide', 'thick chestnut-brown leather', ['dull bronze ankle clasps'],
        'plain / utilitarian', 'minimal', 'fitted', 'folded-cuff chestnut brown leather boots',
        'wilderness scout', 'human / alliance', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Simple warm chestnut-brown leather boots with soft folded-over cuffs and muted bronze ankle clasps.',
        ['zero metal shin plates — genuinely reads as leather boots'],
        'Pairs cleanly with warm brown leather, bronze, and rugged scout/veteran outfits.',
        materialMismatchNote='Mail slot, visually reads as classic folded leather boots.',
    ),
    212022: rv(
        ['matte dark charcoal leather', 'weathered medium brown leather'],
        ['grey fur inner cuff lining', 'strapped bone boot-knife on right calf'],
        'matte-dark-iron', 'muted', 'neutral', 'none', None, None, 'none',
        'leather / hide', 'stitched dark charcoal & brown leather', ['grey fur lining', 'bone utility knife'],
        'plain / utilitarian', 'moderate', 'fitted', 'rugged fur-lined leather boots with boot-knife',
        'wilderness scout', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        True, 'none / covered',
        'Rugged stitched charcoal-and-brown leather boots with subtle grey fur cuff lining and a strapped bone knife on the right boot.',
        ['asymmetric strapped boot-knife adds dangerous veteran detail'],
        'Pairs cleanly with dark charcoal, weathered brown leather, and fur-collared veteran armor.',
        materialMismatchNote='Mail slot, visually reads as rugged stitched leather boots.',
    ),
    208434: rv(
        ['matte charcoal black leather'],
        ['thin dull antique-bronze ankle rim and toe trim'],
        'dull-bronze', 'muted', 'neutral', 'none', None, None, 'none',
        'leather / hide', 'matte black leather', ['thin dull-bronze trim'],
        'plain / utilitarian', 'minimal', 'fitted', 'low-profile matte black ankle boots',
        'wilderness scout', 'universal / generic', 'clean / standard', 'serious / grounded',
        False, 'none / covered',
        'Ultra low-profile matte black ankle boots edged with a thin line of dull antique bronze. Zero heavy boot bulk.',
        ['ideal when user asks for simple/minimal boots or no heavy boots'],
        'Pairs effortlessly with matte black, dark charcoal, espresso brown, and thin dull-bronze trim.',
        materialMismatchNote='Mail slot, visually reads as minimal low-profile black leather ankle boots.',
    ),

    # === BACK ===
    202474: rv(
        ['dark espresso brown', 'muted deep burgundy'],
        ['tattered jagged bottom hem', 'dull bronze shoulder clasps'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'cloth / fabric', 'weathered dark brown cloth', ['muted burgundy inner lining'],
        'plain / utilitarian', 'minimal', 'fitted', 'tattered dark-brown & burgundy rugged cloak',
        'wilderness scout', 'universal / generic', 'tattered / ragged', 'dark / menacing',
        False, 'none / covered',
        'Weathered dark espresso-brown cloak with a tattered hem and muted deep-burgundy lining.',
        ['zero glow', 'matches dark-brown and muted maroon veteran sets'],
        'Pairs seamlessly with espresso brown, muted burgundy, and matte dark-iron armor.',
    ),
    221235: rv(
        ['weathered taupe-grey', 'muted dark crimson inner border'],
        ['small dull-steel shoulder clasps'],
        'weathered-steel', 'muted', 'neutral', 'none', None, None, 'none',
        'cloth / fabric', 'plain matte grey-brown cloth', ['muted dark red collar trim'],
        'plain / utilitarian', 'minimal', 'fitted', 'simple weathered grey-brown cloak',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Simple matte weathered taupe-grey cloak with subtle dark crimson trim at the collar.',
        ['plain and understated'],
        'Pairs with muted charcoal, dark brown, and dark red accents.',
    ),
    212042: rv(
        ['dark charcoal slate', 'muted pale grey-blue lining'],
        ['dark-iron ring clasps'],
        'matte-dark-iron', 'muted', 'cool', 'none', None, None, 'none',
        'cloth / fabric', 'heavy dark slate cloth', ['dark-iron ring clasps'],
        'plain / utilitarian', 'minimal', 'fitted', 'simple dark slate-charcoal veteran cloak',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Simple heavy dark slate-charcoal cloak fastened with plain matte dark-iron rings.',
        ['zero glow'],
        'Pairs cleanly with matte dark-iron, cool slate, and dark charcoal outfits.',
    ),
    248378: rv(
        ['dark charcoal-brown', 'muted olive-teal shoulder gems'],
        ['thin dull-gold shoulder trim'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        'cloth / fabric', 'dark brown cloth', ['small teal shoulder clasps'],
        'moderately detailed', 'minimal', 'fitted', 'dark brown cloak with dull-gold clasps',
        'wilderness scout', 'universal / generic', 'clean / standard', 'serious / grounded',
        False, 'none / covered',
        'Plain dark charcoal-brown cloak fastened with small dull-gold clasps holding muted teal stones.',
        ['minimal bulk'],
        'Pairs with dark brown, dull-bronze, and muted teal armor.',
    ),

    # === 2H WEAPONS ===
    233806: rv(
        ['weathered matte dark iron', 'dark weathered brown fur & leather'],
        ['criss-crossed leather straps over blade', 'hanging brown fur pommel tassel', 'iron studs'],
        'matte-dark-iron', 'muted', 'warm', 'none', None, None, 'none',
        None, 'weathered dark iron', ['brown fur hide', 'leather bindings'],
        'plain / utilitarian', 'moderate', 'fitted', 'brutal fur-and-leather wrapped 2H greatsword',
        'frontline soldier', 'vrykul / nordic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Brutal, heavy weathered dark-iron 2H greatsword wrapped in brown fur and leather straps with a fur pommel tassel. Zero glow.',
        ['reads as a dangerous, battle-worn veteran weapon'],
        'Pairs effortlessly with matte dark-iron, espresso brown, fur, and muted maroon veteran transmogs.',
        readsAsForm='brutal fur-wrapped iron greatsword',
        weaponRole='martial weapon',
    ),
    225755: rv(
        ['weathered matte slate-grey iron', 'plain medium brown wood'],
        ['subtle rust patches on iron corners'],
        'weathered-steel', 'muted', 'neutral', 'none', None, None, 'none',
        None, 'heavy blocky weathered iron', ['unadorned wooden shaft'],
        'plain / utilitarian', 'moderate', 'fitted', 'blocky industrial 2H iron sledgehammer',
        'civilian / worker', 'dwarven / dark-iron', 'weathered / battle-worn', 'serious / grounded',
        False, 'none / covered',
        'Plain heavy industrial 2H sledgehammer with a rectangular weathered slate-iron head showing light rust on an unadorned wood handle.',
        ['reads explicitly as a working smith/miner tool rather than a ceremonial warhammer'],
        'Ideal for utilitarian smith, miner, worker, or grounded low-fantasy brawler concepts.',
        readsAsForm='industrial two-handed sledgehammer',
        weaponRole='tool / improvised',
        materialMismatchNote='2H Mace slot, visually reads as a plain industrial sledgehammer tool.',
    ),
    221127: rv(
        ['oxidized greenish-grey steel blade', 'dark matte charcoal-iron spine'],
        ['dark purple leather grip', 'faceted dark crimson ruby pommel & crossguard gem'],
        'oxidized-teal-steel', 'muted', 'cool', 'none', None, None, 'none',
        None, 'heavy notched steel', ['dark iron frame', 'dark purple grip', 'crimson gems'],
        'moderately detailed', 'moderate', 'fitted', 'heavy notched dark-steel cleaver greatsword',
        'frontline soldier', 'universal / generic', 'weathered / battle-worn', 'dark / menacing',
        False, 'none / covered',
        'Heavy notched oxidized-steel 2H cleaver greatsword framed in matte dark iron with a dark purple grip and deep crimson gems.',
        ['slight greenish oxidation on blade edge'],
        'Pairs with matte dark-iron, oxidized steel, dark charcoal, and deep crimson/plum accents.',
        readsAsForm='heavy notched cleaver greatsword',
        weaponRole='martial weapon',
    ),
    258484: rv(
        ['aged yellowed bone', 'dark wrapped leather & wood'],
        ['frayed dark-red cloth tail ribbon', 'hanging dark metal beads'],
        'dull-bronze', 'muted', 'warm', 'none', None, None, 'none',
        None, 'carved monster jawbone', ['dark leather-wrapped wood shaft', 'frayed crimson cloth'],
        'moderately detailed', 'minimal', 'fitted', 'weathered monster-jawbone 2H spear',
        'tribal hunter / shaman', 'tribal / primal', 'weathered / battle-worn', 'dark / menacing',
        True, 'none / covered',
        'Weathered tribal 2H spear tipped with a toothed monster jawbone lashed to a dark leather-wrapped wooden shaft with frayed red cloth.',
        ['zero glow', 'distinct primitive monster-trophy look'],
        'Pairs with tribal, primal, bone, brown leather, and muted dark-red outfits.',
        readsAsForm='monster-jawbone tribal spear',
        weaponRole='trophy / monster-part',
    ),
}


def main():
    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    prov_counts = {}
    rich_count = 0
    for it in catalog:
        prov = classify_provenance(it)
        it['provenance'] = prov
        tc = prov['tierClass']
        prov_counts[tc] = prov_counts.get(tc, 0) + 1

        spec = CLOSEUP_SPECS.get(it['id'])
        if spec:
            it['richVisual'] = spec
            # Sync core visual fields cleanly from the high-res 2x2 close-up inspection!
            v = it.setdefault('visual', {})
            v['visionVerified'] = True
            v['glowLevel'] = spec['glow']['level']
            v['hasAnimatedFx'] = spec['particleFx'] != 'none' or spec['glow']['level'] == 'heavy'
            v['bulkiness'] = 'minimal' if spec['bulkiness'] == 'minimal' else ('bulky' if spec['bulkiness'] in ('bulky', 'oversized') else 'medium')
            v['silhouette'] = spec['silhouette']
            v['material'] = spec['primaryMaterial']
            v['subdued'] = spec['saturation'] == 'muted' and spec['glow']['level'] == 'none' and spec['tone'] != 'whimsical / novelty / silly'
            v['visualNote'] = spec['visualSummary']
            # Map metalFinish cleanly onto metalTrim/metalWarmth
            mf = spec['metalFinish']
            if mf in ('bright-gold',):
                v['metalTrim'], v['metalWarmth'] = 'gold', 'warm'
            elif mf in ('dull-bronze',):
                v['metalTrim'], v['metalWarmth'] = 'bronze', 'warm'
            elif mf == 'copper':
                v['metalTrim'], v['metalWarmth'] = 'copper', 'warm'
            elif mf == 'matte-dark-iron':
                v['metalTrim'], v['metalWarmth'] = 'dark-iron', 'cool'
            elif mf in ('weathered-steel', 'polished-chrome', 'oxidized-teal-steel'):
                v['metalTrim'], v['metalWarmth'] = 'silver', 'cool'
            else:
                v['metalTrim'], v['metalWarmth'] = 'none', 'neutral'
            rich_count += 1

    with open(CATALOG_PATH, 'w') as f:
        json.dump(catalog, f, separators=(',', ':'))

    print(f'Populated provenance on {len(catalog):,} items: {prov_counts}', flush=True)
    print(f'Merged {rich_count} high-res 2x2 close-up RichVisualSpec entries!', flush=True)


if __name__ == '__main__':
    main()
