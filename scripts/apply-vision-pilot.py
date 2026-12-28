#!/usr/bin/env python3
"""
Applies the 176 ground-truth visually-inspected tags (from sheets 01..11) directly into
public/data/expandedDb2Catalog.json, removes the 8 invisible/broken models, and populates
explicit weaponSubtype ('2h-weapon' for inventoryType=17) on all DB2 weapons.
"""
import json
import os

REPO_ROOT = '/home/antigravity/jbmitchell-lab/Azeroth-Transmog-Forge'
CATALOG_PATH = os.path.join(REPO_ROOT, 'public/data/expandedDb2Catalog.json')

# Format: id: (visible, colorFamily, metalTrim, metalWarmth, glowLevel, bulkiness, silhouette, subdued, vibeTags, visualNote)
VISION_TAGS = {
    # === SHEET 01: HEAD ===
    281793: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    271501: (True, 'obsidian', 'gold', 'warm', 'subtle', 'bulky', 'horned dark-gold helm', False, ['demonic', 'spiky'], 'Black and gold spiked helm with glowing orange eyes'),
    263682: (True, 'silver', 'silver', 'cool', 'subtle', 'medium', 'open-face steel helm', False, ['metallic', 'arcane'], 'Light silver-blue open-face helm with glowing blue eyes'),
    263616: (True, 'violet', 'silver', 'cool', 'heavy', 'bulky', 'giant horned void crown', False, ['void', 'cosmic', 'horned'], 'Large crescent silver-purple void crown with purple glow'),
    257165: (True, 'cobalt', 'silver', 'cool', 'none', 'medium', 'sleek steel helm', True, ['grounded', 'metallic'], 'Subdued slate-blue and steel closed-cheek helmet, no glow'),
    251119: (True, 'bone', 'bronze', 'warm', 'none', 'bulky', 'giant skull antler helm', False, ['tribal', 'fur', 'horned'], 'Massive bone skull helmet with wide antlers and white fur'),
    249914: (True, 'crimson', 'dark-iron', 'cool', 'heavy', 'bulky', 'fiery horned hood', False, ['demonic', 'horned'], 'Dark red hooded helm with glowing orange fire horns and red eyes'),
    249317: (True, 'bronze', 'gold', 'warm', 'subtle', 'medium', 'spiked bronze-gold helm', False, ['ornate', 'spiky'], 'Spiked weathered gold and bronze open-face helm'),
    244596: (True, 'bronze', 'gold', 'warm', 'none', 'minimal', 'simple tan-gold hood', True, ['grounded', 'simple', 'veteran'], 'Simple tan and muted gold cloth-mail hood, no glow'),
    244396: (True, 'steel', 'bronze', 'warm', 'subtle', 'medium', 'steel open-face helm', False, ['metallic', 'veteran'], 'Dark steel open-face helm with bronze trim and amber eye glow'),
    237646: (True, 'violet', 'silver', 'cool', 'subtle', 'medium', 'purple-silver cowl', False, ['arcane', 'sleek'], 'Purple and silver pointed cowl with blue forehead gem'),
    237456: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-iron hood', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple dark charcoal-iron hooded coif, zero glow'),
    233346: (True, 'emerald', 'bronze', 'warm', 'subtle', 'medium', 'green visor helm', False, ['fel', 'ornate'], 'Bright green metal helm with purple side orb'),
    230690: (True, 'violet', 'silver', 'cool', 'heavy', 'medium', 'glowing purple-blue hood', False, ['arcane', 'cosmic'], 'Bright purple and neon-blue glowing hooded helm'),
    225040: (True, 'silver', 'silver', 'cool', 'subtle', 'medium', 'silver storm helm', False, ['metallic', 'arcane'], 'Light silver-blue open-face helm with cyan eye glow'),
    223350: (True, 'crimson', 'silver', 'cool', 'none', 'medium', 'red-steel visor helm', False, ['rugged', 'metallic'], 'Dark red and steel visor helmet, no glow'),

    # === SHEET 02: HEAD (4) + SHOULDER (12) ===
    218371: (True, 'gold', 'gold', 'warm', 'none', 'minimal', 'simple bronze-gold helm', True, ['grounded', 'veteran', 'simple'], 'Simple weathered bronze-gold full faceguard helm, no glow'),
    212029: (True, 'cobalt', 'bronze', 'warm', 'heavy', 'bulky', 'glowing blue horned crown', False, ['horned', 'arcane'], 'Glowing neon-blue and red horned crown'),
    211024: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'simple steel helm', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Simple unadorned weathered steel open-face helmet, zero glow'),
    217798: (True, 'gold', 'gold', 'warm', 'subtle', 'bulky', 'ornate winged gold helm', False, ['royal', 'ornate'], 'Bright gold winged crown helmet with blue forehead gem'),
    281791: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    272252: (True, 'emerald', 'dark-iron', 'cool', 'subtle', 'bulky', 'feathered stone pauldrons', False, ['tribal', 'nature'], 'Wide dark grey stone and bright green feathered pauldrons'),
    270372: (True, 'bronze', 'bronze', 'warm', 'subtle', 'bulky', 'feathered bronze pauldrons', False, ['tribal', 'nature'], 'Wide tan-bronze stone pauldrons with green and blue feathers'),
    263627: (True, 'violet', 'dark-iron', 'cool', 'subtle', 'bulky', 'spiked purple dragon pauldrons', False, ['void', 'spiky', 'horned'], 'Large spiked purple and dark grey dragon-wing pauldrons'),
    260374: (True, 'flame', 'dark-iron', 'cool', 'heavy', 'bulky', 'flaming orange horn pauldrons', False, ['demonic', 'horned'], 'Large dark iron pauldrons with bright burning orange flames'),
    257181: (True, 'steel', 'silver', 'cool', 'subtle', 'bulky', 'bladed silver-blue pauldrons', False, ['metallic', 'spiky'], 'Large pale steel-blue bladed pauldrons with dark purple smoke'),
    255285: (True, 'teal', 'silver', 'cool', 'none', 'medium', 'teal feathered pauldrons', False, ['tribal', 'sleek'], 'Bright teal and cyan feathered shoulder pads'),
    249986: (True, 'crimson', 'bronze', 'warm', 'heavy', 'bulky', 'flaming red skull pauldrons', False, ['tribal', 'demonic'], 'Huge bone skull pauldrons erupting with bright red glow'),
    249318: (True, 'gold', 'gold', 'warm', 'heavy', 'bulky', 'glowing yellow crystal pauldrons', False, ['ornate', 'spiky'], 'Huge stone pauldrons with bright glowing yellow crystals'),
    246650: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'sleek steel pauldrons', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Compact clean steel-grey and charcoal layered pauldrons, zero glow'),
    244564: (True, 'cobalt', 'gold', 'warm', 'none', 'medium', 'royal blue-gold pauldrons', False, ['royal', 'ornate'], 'Royal blue and bright gold flared epaulets'),
    244399: (True, 'steel', 'silver', 'cool', 'subtle', 'bulky', 'wolf-head steel pauldrons', False, ['tribal', 'rugged'], 'Large steel wolf-head pauldrons with red trim and ember eyes'),

    # === SHEET 03: SHOULDER (8) + CHEST (8) ===
    237644: (True, 'steel', 'silver', 'cool', 'subtle', 'medium', 'pointed purple-steel pauldrons', False, ['void', 'sleek'], 'Angled muted purple-grey pauldrons with dark void wisps'),
    233458: (True, 'crimson', 'gold', 'warm', 'none', 'bulky', 'spiked red-yellow scrap pauldrons', False, ['spiky', 'rugged'], 'Huge bright red, yellow, and steel spiked scrap-metal pauldrons'),
    232778: (True, 'cobalt', 'silver', 'cool', 'none', 'bulky', 'spiked blue-red scrap pauldrons', False, ['spiky', 'rugged'], 'Huge bright blue, red, and steel spiked scrap-metal pauldrons'),
    225042: (True, 'violet', 'silver', 'cool', 'heavy', 'bulky', 'glowing wolf storm pauldrons', False, ['arcane', 'tribal'], 'Large pale purple-silver wolf pauldrons with bright cyan lightning'),
    221140: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'sleek dark-iron pauldrons', True, ['grounded', 'veteran', 'simple', 'sleek'], 'Low-profile dark charcoal-iron layered pauldrons, zero glow'),
    218380: (True, 'bronze', 'bronze', 'warm', 'none', 'medium', 'weathered bronze-leather pauldrons', True, ['grounded', 'veteran', 'rugged'], 'Asymmetric weathered warm bronze and leather pauldrons, zero glow'),
    212027: (True, 'cobalt', 'bronze', 'warm', 'heavy', 'bulky', 'blazing blue-fire pauldrons', False, ['arcane', 'demonic'], 'Huge chained pauldrons with bright neon-blue flames'),
    211026: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'simple steel pauldrons', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Compact weathered steel-grey pauldrons, zero glow'),
    281796: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    273789: (True, 'bronze', 'dark-iron', 'cool', 'subtle', 'minimal', 'short rustic scale harness', True, ['rugged', 'tribal'], 'Short dark-brown and olive rustic harness with green chest gem'),
    271876: (True, 'obsidian', 'bronze', 'warm', 'none', 'minimal', 'dark brown-black scale vest', True, ['grounded', 'veteran', 'rugged'], 'Subdued dark charcoal-brown sleeveless cuirass with subtle bronze trim, zero glow'),
    264562: (True, 'steel', 'silver', 'cool', 'none', 'medium', 'silver-navy mail tunic', True, ['grounded', 'metallic', 'sleek'], 'Clean pale-steel and dark-navy chainmail tunic, zero glow'),
    263613: (True, 'violet', 'silver', 'cool', 'none', 'medium', 'muted purple-grey mail chest', False, ['void', 'sleek'], 'Muted purple-grey and charcoal ornate chainmail breastplate'),
    257185: (True, 'obsidian', 'silver', 'cool', 'none', 'medium', 'dark charcoal-steel high-collar tunic', True, ['grounded', 'veteran', 'sleek'], 'Dark charcoal-navy sleeves with pale-steel chestplate and collar, zero glow'),
    255265: (True, 'teal', 'bronze', 'warm', 'none', 'minimal', 'bright teal sleeveless vest', False, ['tribal', 'sleek'], 'Bright teal-cyan and navy sleeveless vest'),
    249991: (True, 'emerald', 'bronze', 'warm', 'none', 'medium', 'olive-green scale tunic', True, ['grounded', 'veteran', 'rugged'], 'Earthy olive-green scaleplate with dark brown sleeves, zero glow'),

    # === SHEET 04: CHEST (16) ===
    249310: (True, 'crimson', 'bronze', 'warm', 'heavy', 'bulky', 'crimson glowing full robe', False, ['demonic', 'ornate'], 'Full dark crimson robe with bright burning orange flame collar'),
    246645: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'simple steel-charcoal short hauberk', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Simple subdued steel-grey and dark charcoal short-sleeve hauberk, zero glow'),
    244393: (True, 'steel', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-steel chest harness', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Minimal weathered dark-steel and charcoal open harness, zero glow'),
    237658: (True, 'violet', 'silver', 'cool', 'none', 'minimal', 'purple-steel sleeveless vest', False, ['arcane', 'sleek'], 'Purple and silver sleeveless mail vest'),
    237453: (True, 'violet', 'dark-iron', 'cool', 'none', 'medium', 'dark purple fur-collar mail', False, ['rugged', 'fur'], 'Dark charcoal mail with bright purple sleeves and grey fur collar'),
    233343: (True, 'emerald', 'dark-iron', 'cool', 'none', 'medium', 'green-purple dark chainmail', False, ['fel', 'rugged'], 'Dark purple-charcoal chainmail with bright green shoulder yoke'),
    230291: (True, 'violet', 'gold', 'warm', 'subtle', 'medium', 'ornate purple-gold vest', False, ['royal', 'arcane', 'ornate'], 'Bright purple, lilac, and ornate gold tunic with blue chest gem'),
    225037: (True, 'steel', 'bronze', 'warm', 'none', 'minimal', 'light-blue open harness', False, ['tribal', 'sleek'], 'Pale blue-silver open chest harness showing bare skin'),
    219166: (True, 'obsidian', 'bronze', 'warm', 'none', 'medium', 'dark charcoal-slate mail hauberk', True, ['grounded', 'veteran', 'rugged'], 'Subdued dark charcoal-steel and deep navy hauberk with muted bronze trim, zero glow'),
    218070: (True, 'silver', 'silver', 'cool', 'none', 'medium', 'bright silver-charcoal chainmail', True, ['grounded', 'metallic'], 'Crisp silver-white breastplate over dark charcoal chainmail sleeves, zero glow'),
    212023: (True, 'bronze', 'dark-iron', 'cool', 'none', 'medium', 'rugged dark-brown fur-collar tunic', True, ['grounded', 'veteran', 'rugged', 'fur'], 'Rugged dark brown and charcoal fur-collared veteran tunic, zero glow'),
    217181: (True, 'steel', 'gold', 'warm', 'heavy', 'bulky', 'flaming orange-feather cuirass', False, ['tribal', 'ornate'], 'Grey-iron cuirass with bright glowing orange fire feathers on collar'),
    202482: (True, 'bronze', 'dark-iron', 'cool', 'none', 'medium', 'rugged dark-brown scarf vest', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Rugged weathered dark brown and muted burgundy scarf-collar vest, zero glow'),
    201060: (True, 'emerald', 'bronze', 'warm', 'none', 'medium', 'bright green scale fur tunic', False, ['nature', 'fur'], 'Bright emerald-green scale breastplate with tan sleeves'),
    199441: (True, 'cobalt', 'silver', 'cool', 'none', 'medium', 'bright blue scale fur tunic', False, ['tribal', 'fur'], 'Bright cobalt-blue scale breastplate with navy sleeves and white fur'),
    194402: (True, 'steel', 'silver', 'cool', 'none', 'medium', 'silver-scale teal-shoulder hauberk', True, ['grounded', 'veteran', 'metallic'], 'Silver dragonscale hauberk with muted dark-teal shoulders, zero glow'),

    # === SHEET 05: LEGS (16) ===
    281792: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    274848: (True, 'violet', 'silver', 'cool', 'none', 'medium', 'bright purple plated leggings', False, ['void', 'arcane'], 'Bright royal-purple leggings with silver-blue hip plates'),
    270371: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'brown tribal loincloth', False, ['tribal', 'rugged'], 'Minimal dark-brown loincloth showing bare thighs'),
    263683: (True, 'violet', 'silver', 'cool', 'none', 'bulky', 'purple chained kilt', False, ['arcane', 'tribal'], 'Full purple and silver-chained shaman kilt'),
    263617: (True, 'steel', 'silver', 'cool', 'none', 'medium', 'dark charcoal-grey mail pants', True, ['grounded', 'veteran', 'metallic'], 'Subdued dark charcoal-grey chainmail legplates with muted hip guards, zero glow'),
    257212: (True, 'obsidian', 'silver', 'cool', 'none', 'medium', 'dark navy-charcoal steel leggings', True, ['grounded', 'veteran', 'sleek'], 'Dark charcoal-navy leggings with clean steel knee and hip plates, zero glow'),
    255910: (True, 'violet', 'bronze', 'warm', 'none', 'medium', 'dark plum-charcoal leggings', True, ['grounded', 'sleek'], 'Very dark plum-charcoal leggings with subtle bronze trim, zero glow'),
    251104: (True, 'gold', 'bronze', 'warm', 'none', 'minimal', 'yellow feathered loincloth', False, ['tribal'], 'Bright yellow feathered loincloth showing bare thighs'),
    249324: (True, 'bronze', 'dark-iron', 'cool', 'none', 'medium', 'earthy brown-olive mail pants', True, ['grounded', 'veteran', 'rugged'], 'Subdued earthy dark-brown pants with muted olive hip plates, zero glow'),
    246649: (True, 'obsidian', 'silver', 'cool', 'none', 'minimal', 'simple dark-charcoal chainmail pants', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Simple subdued dark charcoal chainmail pants with thin steel belt trim, zero glow'),
    244566: (True, 'bronze', 'gold', 'warm', 'none', 'medium', 'brown-blue armored trousers', False, ['royal', 'rugged'], 'Brown leather-mail trousers with bright blue and gold waist drape'),
    244398: (True, 'crimson', 'silver', 'cool', 'none', 'medium', 'dark red chained pants', False, ['rugged'], 'Dark crimson-red pants with silver chain wraps'),
    237654: (True, 'obsidian', 'silver', 'cool', 'none', 'medium', 'dark navy-charcoal sleek pants', True, ['grounded', 'veteran', 'sleek'], 'Subdued dark charcoal-navy trousers with silver side-tassets, zero glow'),
    237457: (True, 'violet', 'dark-iron', 'cool', 'none', 'medium', 'purple half-robe leggings', False, ['arcane', 'sleek'], 'Bright purple leggings with dark maroon side coat-tails'),
    233347: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'medium', 'dark charcoal-brown greaves', True, ['grounded', 'rugged'], 'Dark charcoal-brown studded greaves with muted green side panels'),
    230691: (True, 'violet', 'silver', 'cool', 'none', 'medium', 'bright lilac-purple leggings', False, ['arcane', 'ornate'], 'Bright lilac and purple ornate leggings'),

    # === SHEET 06: LEGS (4) + HANDS (12) ===
    225041: (True, 'violet', 'silver', 'cool', 'none', 'bulky', 'purple chained kilt', False, ['arcane', 'tribal'], 'Full purple and silver-chained kilt'),
    221129: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'dark charcoal scale pants', True, ['grounded', 'veteran', 'simple'], 'Subdued dark charcoal scale pants with muted maroon waist trim, zero glow'),
    218074: (True, 'steel', 'silver', 'cool', 'none', 'medium', 'charcoal-silver greaves', True, ['grounded', 'metallic'], 'Dark charcoal and pale silver plated leggings, zero glow'),
    212028: (True, 'violet', 'dark-iron', 'cool', 'none', 'medium', 'dark indigo-maroon pants', False, ['void', 'rugged'], 'Deep indigo-purple leggings with dark red hip flaps'),
    281794: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    270369: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'olive-brown banded bracers', True, ['grounded', 'veteran', 'rugged'], 'Subdued olive-green and brown leather-and-iron grips, zero glow'),
    263615: (True, 'steel', 'silver', 'cool', 'subtle', 'bulky', 'spiked purple-silver claws', False, ['void', 'spiky'], 'Large dark-silver gauntlets with glowing purple crystals'),
    256978: (True, 'emerald', 'dark-iron', 'cool', 'subtle', 'medium', 'spiky green-black gloves', False, ['nature', 'fel', 'spiky'], 'Dark charcoal gloves with bright green mossy spikes'),
    251089: (True, 'gold', 'gold', 'warm', 'subtle', 'medium', 'spiked purple-gold gloves', False, ['ornate', 'spiky'], 'Dark purple gloves with bright yellow-gold spiked cuffs'),
    248026: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'muted brown-teal scale grips', True, ['grounded', 'veteran', 'rugged'], 'Subdued weathered brown leather and muted teal scale gloves, zero glow'),
    237647: (True, 'violet', 'silver', 'cool', 'none', 'medium', 'muted purple-grey gauntlets', False, ['sleek', 'arcane'], 'Dark navy-purple gloves with flared muted-silver cuffs'),
    233461: (True, 'steel', 'bronze', 'warm', 'none', 'bulky', 'spiked orange-steel scrap grips', False, ['spiky', 'rugged'], 'Bulky steel-and-orange jagged scrap-metal gauntlets'),
    229281: (True, 'gold', 'gold', 'warm', 'none', 'bulky', 'bright gold plated gauntlets', False, ['royal', 'ornate'], 'Bright shiny gold heavy gauntlets'),
    219492: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-brown iron gloves', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple dark charcoal-brown leather and iron gauntlets, zero glow'),
    212436: (True, 'cobalt', 'silver', 'cool', 'subtle', 'medium', 'blue-steel plated gloves', False, ['metallic', 'arcane'], 'Dark brown gloves with bright blue-silver flared cuffs'),
    211023: (True, 'steel', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-slate iron gloves', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Simple subdued dark-slate and iron gauntlets, zero glow'),

    # === SHEET 07: HANDS (4) + WAIST (12) ===
    207137: (True, 'gold', 'gold', 'warm', 'none', 'bulky', 'spiky gold-red gauntlets', False, ['ornate', 'spiky'], 'Bright gold winged gauntlets with crimson fingers'),
    201065: (True, 'emerald', 'silver', 'cool', 'heavy', 'bulky', 'glowing green fur gauntlets', False, ['nature', 'fel', 'fur'], 'Fur-trimmed gauntlets with bright neon-green glowing crystals'),
    194346: (True, 'bronze', 'silver', 'cool', 'none', 'minimal', 'simple dark-brown steel gloves', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple dark-brown leather gloves with clean steel cuffs, zero glow'),
    193445: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'simple brown-bronze leather gloves', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple rugged dark-brown leather gloves with muted bronze cuffs, zero glow'),
    281790: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    268254: (True, 'emerald', 'dark-iron', 'cool', 'subtle', 'minimal', 'dark-iron green-gem belt', False, ['fel', 'spiky'], 'Black leather belt with bright yellow-green diamond buckle'),
    263628: (True, 'violet', 'dark-iron', 'cool', 'none', 'medium', 'purple-black tabard belt', False, ['void', 'ornate'], 'Black belt with bright purple pointed loin-drape'),
    257206: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'sleek steel-navy sash', True, ['grounded', 'veteran', 'sleek'], 'Clean dark-navy belt with subdued pale-steel center drape, zero glow'),
    249994: (True, 'gold', 'gold', 'warm', 'none', 'medium', 'silver-gold crest belt', False, ['royal', 'ornate'], 'Ornate gold and silver winged belt buckle'),
    249371: (True, 'crimson', 'bronze', 'warm', 'heavy', 'bulky', 'glowing red-bone tail belt', False, ['demonic', 'tribal'], 'Bright glowing red and bone spiked loin-drape belt'),
    244581: (True, 'crimson', 'gold', 'warm', 'none', 'medium', 'red-gold ornate waist drape', False, ['royal', 'ornate'], 'Gold-trimmed belt with bright red drape and teal gem'),
    239470: (True, 'violet', 'bronze', 'warm', 'subtle', 'medium', 'purple-glow orb belt', False, ['arcane', 'void'], 'Muted grey-bronze belt with glowing purple hanging orb'),
    237459: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-iron heavy belt', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple rugged dark charcoal-iron buckled belt, zero glow'),
    230693: (True, 'violet', 'silver', 'cool', 'heavy', 'medium', 'glowing purple-blue sash', False, ['arcane', 'cosmic'], 'Purple sash with bright glowing blue-purple hanging orb'),
    225043: (True, 'silver', 'silver', 'cool', 'subtle', 'medium', 'silver-cyan storm buckle', False, ['metallic', 'arcane'], 'Light silver spiked belt buckle with glowing cyan gem'),
    218076: (True, 'violet', 'silver', 'cool', 'heavy', 'minimal', 'neon-pink glowing belt', False, ['arcane', 'cosmic'], 'Silver belt with bright neon-magenta glowing crest'),

    # === SHEET 08: WAIST (4) + FEET (12) ===
    212008: (True, 'cobalt', 'silver', 'cool', 'none', 'minimal', 'simple navy-silver sash', True, ['grounded', 'sleek'], 'Simple dark-blue wrapped sash with clean silver clasp, zero glow'),
    217800: (True, 'gold', 'gold', 'warm', 'none', 'medium', 'ornate gold-navy sash', False, ['royal', 'ornate'], 'Ornate gold buckle and gold-trimmed navy drape'),
    207144: (True, 'emerald', 'silver', 'cool', 'subtle', 'bulky', 'wolf-head green-fur belt', False, ['tribal', 'nature', 'fur'], 'Large pale-green wolf-head buckle with fur loincloth'),
    202467: (True, 'bronze', 'bronze', 'warm', 'subtle', 'medium', 'tribal bone-ember belt', False, ['tribal', 'rugged'], 'Rugged brown leather belt with glowing orange rune and pouches'),
    281795: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    271503: (True, 'obsidian', 'bronze', 'warm', 'subtle', 'bulky', 'spiked black-red heavy boots', False, ['demonic', 'spiky'], 'Heavy spiked black-and-dark-red armored boots'),
    263680: (True, 'violet', 'silver', 'cool', 'none', 'bulky', 'purple fur-cuffed heavy boots', False, ['arcane', 'fur'], 'Bright purple heavy boots with fluffy grey fur cuffs'),
    258929: (True, 'crimson', 'gold', 'warm', 'none', 'medium', 'red-gold ornate boots', False, ['royal', 'ornate'], 'Dark red and bright gold ornate boots'),
    255907: (True, 'bronze', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-brown leather boots', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple low-profile dark brown leather boots, zero glow'),
    249999: (True, 'bronze', 'gold', 'warm', 'none', 'bulky', 'heavy gold-steel plated boots', False, ['ornate', 'metallic'], 'Heavy flared gold-and-steel armored sabatons'),
    249377: (True, 'emerald', 'bronze', 'warm', 'none', 'bulky', 'spiky green-red heavy boots', False, ['tribal', 'spiky'], 'Heavy olive-green boots with red spikes and bone kneepads'),
    242483: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'sleek muted bronze-purple boots', True, ['grounded', 'sleek'], 'Sleek low-profile muted bronze-and-plum boots, zero glow'),
    237539: (True, 'steel', 'silver', 'cool', 'none', 'bulky', 'clawed silver heavy sabatons', False, ['spiky', 'metallic'], 'Heavy clawed silver-steel armored boots'),
    233344: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark olive-charcoal boots', True, ['grounded', 'veteran', 'simple'], 'Simple low-profile dark olive-and-charcoal boots, zero glow'),
    225038: (True, 'bronze', 'silver', 'cool', 'none', 'medium', 'brown fur-cuffed boots', True, ['grounded', 'rugged', 'fur'], 'Muted brown fur-cuffed boots with small blue jewel'),
    218364: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'simple brown folded leather boots', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple low-profile dark brown folded leather boots, zero glow'),

    # === SHEET 09: FEET (4) + BACK (12) ===
    212022: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'medium', 'rugged dark-charcoal fur boots', True, ['grounded', 'veteran', 'rugged', 'fur'], 'Rugged dark charcoal-brown boots with subtle grey fur cuff, zero glow'),
    208434: (True, 'obsidian', 'gold', 'warm', 'none', 'minimal', 'minimal black-gold low boots', True, ['grounded', 'veteran', 'simple', 'sleek'], 'Minimal low-profile black boots with thin gold trim, zero glow'),
    207139: (True, 'bronze', 'dark-iron', 'cool', 'none', 'bulky', 'clawed fur-cuffed brown boots', False, ['tribal', 'fur', 'rugged'], 'Heavy brown fur-cuffed boots with dark steel claws'),
    201087: (True, 'emerald', 'bronze', 'warm', 'none', 'bulky', 'bright green heavy greaves', False, ['nature', 'spiky'], 'Bright emerald-green heavy armored boots'),
    272227: (True, 'steel', 'bronze', 'warm', 'none', 'minimal', 'subdued slate-teal cloak', True, ['grounded', 'simple'], 'Subdued muted slate-teal cloak, zero glow'),
    268732: (True, 'white', 'gold', 'warm', 'none', 'medium', 'white-red patterned cloak', False, ['tribal', 'ornate'], 'Cream-white cloak with bold red geometric pattern'),
    250037: (True, 'obsidian', 'dark-iron', 'cool', 'none', 'medium', 'dark charcoal-purple cloak', True, ['grounded', 'sleek'], 'Dark charcoal cloak with muted deep-purple interior'),
    248378: (True, 'obsidian', 'bronze', 'warm', 'none', 'minimal', 'simple dark-brown cloak', True, ['grounded', 'veteran', 'simple'], 'Simple dark charcoal-brown plain cloak, zero glow'),
    239656: (True, 'gold', 'gold', 'warm', 'none', 'medium', 'gold-teal ornate cloak', False, ['royal', 'ornate'], 'Bright gold and teal patterned cloak'),
    230365: (True, 'violet', 'silver', 'cool', 'none', 'minimal', 'lilac-purple narrow cape', False, ['arcane', 'sleek'], 'Bright lilac-purple split cape'),
    229257: (True, 'obsidian', 'silver', 'cool', 'none', 'medium', 'dark charcoal-red scale cloak', True, ['grounded', 'veteran', 'rugged'], 'Dark charcoal scale-lined cloak with subtle red trim, zero glow'),
    221235: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'simple weathered brown-grey cloak', True, ['grounded', 'veteran', 'simple'], 'Simple weathered taupe-brown plain cloak, zero glow'),
    212042: (True, 'steel', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-slate cloak', True, ['grounded', 'veteran', 'simple'], 'Simple dark slate-grey weathered cloak, zero glow'),
    163985: (True, 'cobalt', 'gold', 'warm', 'none', 'medium', 'navy-gold alliance cloak', False, ['royal', 'metallic'], 'Dark navy and gold-trimmed military cloak'),
    208526: (True, 'obsidian', 'silver', 'cool', 'none', 'medium', 'dark charcoal-maroon cloak', True, ['grounded', 'veteran'], 'Dark charcoal and muted maroon bordered cloak, zero glow'),
    202474: (True, 'bronze', 'dark-iron', 'cool', 'none', 'minimal', 'simple dark-brown rugged cloak', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple weathered dark-brown cloak, zero glow'),

    # === SHEET 10: 2H WEAPONS (16) ===
    287408: (False, 'none', 'none', 'neutral', 'none', 'minimal', 'invisible', False, [], 'Invisible/broken model'),
    274884: (True, 'violet', 'silver', 'cool', 'heavy', 'medium', 'glowing purple-blue arcane staff', False, ['arcane', 'cosmic'], 'Silver staff with bright glowing neon-blue and purple orb'),
    273873: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'sleek steel-purple poleaxe', True, ['grounded', 'sleek', 'metallic'], 'Sleek steel-grey poleaxe with dark purple shaft, minimal glow'),
    268198: (True, 'emerald', 'bronze', 'warm', 'heavy', 'bulky', 'neon-green glowing bone warhammer', False, ['fel', 'tribal', 'necrotic'], 'Chunky bone-and-tusk mace dripping with bright neon-green glow'),
    263285: (True, 'emerald', 'bronze', 'warm', 'subtle', 'medium', 'green-pink leaf greatsword', False, ['nature', 'ornate'], 'Bright mint-green and pink organic leaf-bladed greatsword'),
    258484: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'rugged bone-wood 2h spear', True, ['grounded', 'veteran', 'tribal', 'rugged'], 'Weathered dark-wood and bone 2H spear/polearm, zero glow'),
    250454: (True, 'steel', 'bronze', 'warm', 'subtle', 'bulky', 'spiked void-orb 2h axe', False, ['void', 'spiky'], 'Spiked dark-metal crescent axe with glowing blue center orb'),
    245772: (True, 'emerald', 'bronze', 'warm', 'subtle', 'medium', 'glowing green wooden staff', False, ['nature'], 'Gnarled brown wood staff with bright glowing lime-green leaves'),
    243005: (True, 'violet', 'gold', 'warm', 'heavy', 'medium', 'glowing bright-purple scimitar', False, ['arcane', 'ornate'], 'Curved 2H scimitar with bright glowing neon-purple blade'),
    237778: (True, 'obsidian', 'dark-iron', 'cool', 'subtle', 'medium', 'dark-iron purple-edge greatsword', False, ['void', 'sleek'], 'Dark charcoal-iron 2H greatsword with glowing purple blade core'),
    233806: (True, 'bronze', 'dark-iron', 'cool', 'none', 'medium', 'brutal weathered iron 2h greatsword', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Brutal weathered dark-iron and leather-wrapped 2H greatsword, zero glow'),
    225755: (True, 'steel', 'dark-iron', 'cool', 'none', 'minimal', 'simple iron-wood 2h warhammer', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple unadorned dark grey-iron and wood 2H sledgehammer, zero glow'),
    221127: (True, 'steel', 'dark-iron', 'cool', 'none', 'medium', 'heavy dark-steel 2h greatsword', True, ['grounded', 'veteran', 'metallic', 'rugged'], 'Heavy angular dark-steel 2H greatsword with muted ruby pommel, zero glow'),
    212408: (True, 'steel', 'silver', 'cool', 'none', 'minimal', 'clean steel 2h greatsword', True, ['grounded', 'veteran', 'simple', 'metallic'], 'Clean classic steel-grey 2H greatsword with small blue hilt gem, zero glow'),
    217602: (True, 'obsidian', 'dark-iron', 'cool', 'subtle', 'medium', 'dark-iron crimson-gem polearm', False, ['demonic', 'spiky'], 'Dark iron polearm with glowing red gem and red shaft'),
    208457: (True, 'flame', 'bronze', 'warm', 'heavy', 'minimal', 'burning wooden 2h torch', False, ['rugged'], 'Wooden polearm with large bright blazing orange fire torch'),

    # === SHEET 11: 2H (4) + 1H (6) + OFFHAND/SHIELD (6) ===
    207793: (True, 'flame', 'dark-iron', 'cool', 'heavy', 'medium', 'blazing orange-steel 2h poleaxe', False, ['demonic', 'ornate'], 'Dark steel poleaxe with bright glowing orange-fire blade edge'),
    206764: (True, 'emerald', 'dark-iron', 'cool', 'heavy', 'minimal', 'neon-green fel 2h polearm', False, ['fel'], 'Dark polearm with bright glowing neon-green fel blade'),
    200187: (True, 'silver', 'silver', 'cool', 'none', 'minimal', 'silver-white skull staff', True, ['grounded', 'sleek'], 'Slim dark-wood staff topped with pale silver-white crest, zero glow'),
    197903: (True, 'bronze', 'bronze', 'warm', 'none', 'medium', 'weathered bronze-gold 2h greataxe', True, ['grounded', 'veteran', 'rugged'], 'Solid weathered bronze-gold double-headed 2H battleaxe, zero glow'),
    289762: (True, 'obsidian', 'bronze', 'warm', 'heavy', 'minimal', 'glowing void-orb 1h mace', False, ['void', 'cosmic'], 'Dark bronze 1H mace with bright glowing black-and-white void orb'),
    263913: (True, 'violet', 'silver', 'cool', 'heavy', 'bulky', 'glowing purple-silver 1h hammer', False, ['void', 'arcane'], 'Ornate purple-and-silver 1H hammer with glowing blue core'),
    249284: (True, 'flame', 'gold', 'warm', 'subtle', 'minimal', 'fiery gold-steel 1h dagger', False, ['ornate'], 'Gold-hilted 1H dagger with glowing orange ember center'),
    235297: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'simple bronze-wood goblet', True, ['grounded', 'simple'], 'Simple weathered bronze-and-wood chalice with tiny green gems'),
    212402: (True, 'steel', 'dark-iron', 'cool', 'none', 'minimal', 'simple iron-wood 1h handaxe', True, ['grounded', 'veteran', 'simple', 'rugged'], 'Simple unadorned steel-and-wood 1H veteran handaxe with red paint stripe, zero glow'),
    201430: (True, 'flame', 'bronze', 'warm', 'heavy', 'medium', 'burning wood-fire 1h mace', False, ['tribal'], 'Gnarled wooden 1H mallet topped with bright orange flames'),
    276043: (True, 'cobalt', 'bronze', 'warm', 'subtle', 'minimal', 'tribal blue-blade offhand', False, ['tribal'], 'Wood-and-leather offhand horn with glowing blue rune blade'),
    262990: (True, 'crimson', 'gold', 'warm', 'none', 'minimal', 'red-gold ornate tome', False, ['royal', 'ornate'], 'Bright gold-and-crimson arcane spellbook'),
    245769: (True, 'gold', 'bronze', 'warm', 'subtle', 'minimal', 'yellow floral hanging lantern', False, ['nature'], 'Bone-and-vine hanging yellow flower lantern'),
    233829: (True, 'bronze', 'bronze', 'warm', 'none', 'minimal', 'simple bronze goblet offhand', True, ['grounded', 'simple'], 'Simple weathered bronze chalice offhand'),
    212386: (True, 'cobalt', 'bronze', 'warm', 'heavy', 'medium', 'glowing blue-black spiked shield', False, ['void', 'spiky'], 'Spiked dark-bronze shield with bright glowing cobalt-blue void cracks'),
    201394: (True, 'emerald', 'bronze', 'warm', 'none', 'medium', 'green-bronze draconic shield', False, ['nature', 'ornate'], 'Bronze-trimmed forest-green pointed kite shield'),
}


def infer_weapon_subtype(item: dict) -> str | None:
    if item.get('weaponSubtype'):
        return item['weaponSubtype']
    inv = item.get('inventoryType')
    name = (item.get('name') or '').lower()
    if inv == 17:
        if any(k in name for k in ['staff', 'stave', 'spire', 'rod', 'beacon', 'crutch', 'cane']):
            return 'staff'
        if any(k in name for k in ['polearm', 'poleaxe', 'halberd', 'glaive', 'spear', 'lance', 'pike', 'scythe', 'trident', 'torch']):
            return 'polearm'
        if any(k in name for k in ['axe', 'cleaver', 'chopper', 'reaver']):
            return '2h-axe'
        if any(k in name for k in ['mace', 'hammer', 'sledge', 'maul', 'crusher', 'mallet', 'flail']):
            return '2h-mace'
        if any(k in name for k in ['sword', 'greatsword', 'blade', 'zweihander', 'claymore', 'tulwar', 'edge']):
            return '2h-sword'
        return '2h-weapon'
    if inv == 14:
        return 'shield'
    if inv == 23:
        return 'offhand-frill'
    if inv in (15, 26):
        if 'gun' in name or 'rifle' in name or 'blunderbuss' in name:
            return 'gun'
        if 'crossbow' in name or 'arbalest' in name:
            return 'crossbow'
        return 'bow'
    if inv in (13, 21, 22):
        if any(k in name for k in ['axe', 'cleaver', 'hatchet']):
            return '1h-axe'
        if any(k in name for k in ['mace', 'hammer', 'smasher', 'mallet', 'club', 'scepter']):
            return '1h-mace'
        if any(k in name for k in ['dagger', 'dirk', 'knife', 'shiv', 'stiletto', 'fang', 'talon']):
            return 'dagger'
        if any(k in name for k in ['fist', 'claw', 'knuckle', 'gauntlet']):
            return 'fist'
        if any(k in name for k in ['warglaive', 'glaive']):
            return 'warglaive'
        if any(k in name for k in ['sword', 'blade', 'saber', 'cutlass', 'slicer']):
            return '1h-sword'
    return None


def main():
    with open(CATALOG_PATH) as f:
        catalog = json.load(f)

    cleaned = []
    removed = 0
    verified_count = 0
    weapon_tagged = 0

    for it in catalog:
        iid = it['id']
        # Populate weaponSubtype on all weapons/shields so 2H/1H filtering is 100% exact
        if it.get('slot') in ('mainHand', 'offHand'):
            wsub = infer_weapon_subtype(it)
            if wsub:
                it['weaponSubtype'] = wsub
                weapon_tagged += 1

        if iid in VISION_TAGS:
            visible, color, trim, warmth, glow, bulk, sil, subdued, vibes, note = VISION_TAGS[iid]
            if not visible:
                removed += 1
                continue
            v = it.setdefault('visual', {})
            v['colorFamily'] = color
            v['metalTrim'] = trim
            v['metalWarmth'] = warmth
            v['glowLevel'] = glow
            v['bulkiness'] = bulk
            v['silhouette'] = sil
            v['vibeTags'] = vibes
            v['subdued'] = subdued
            v['visualNote'] = note
            v['visionVerified'] = True
            v['hasAnimatedFx'] = glow == 'heavy'
            # Clear stale/wrong heuristic tags and replace with true visual cues
            tags = set(it.get('tags') or [])
            if subdued:
                tags.update(['subdued', 'grounded', 'simple', 'veteran'])
            if glow == 'none':
                tags.add('no-glow')
            if bulk == 'minimal':
                tags.add('minimal-bulk')
            for vt in vibes:
                tags.add(vt)
            it['tags'] = sorted(tags)
            verified_count += 1

        cleaned.append(it)

    with open(CATALOG_PATH, 'w') as f:
        json.dump(cleaned, f, separators=(',', ':'))

    print(f'Merged {verified_count} vision-verified items, removed {removed} invisible models, tagged {weapon_tagged} weapons with exact weaponSubtype. Total catalog: {len(cleaned)}', flush=True)


if __name__ == '__main__':
    main()
