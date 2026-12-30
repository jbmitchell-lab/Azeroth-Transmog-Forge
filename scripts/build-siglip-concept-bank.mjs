#!/usr/bin/env node
/**
 * Builds a compact (~120 KB) pre-computed SigLIP text concept bank so Cloud Run (512 MiB)
 * can synthesize accurate 768-dim SigLIP query vectors in < 1 ms with 0 MB ONNX RAM!
 *
 * Output:
 *   server/data/siglipConceptBank.bin   (N * 768 int8, L2-normalized)
 *   server/data/siglipConceptBank.json  ({ model, dim, concepts: [{ id, text, keywords, polarity }] })
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoTokenizer, SiglipTextModel } from '@huggingface/transformers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_BIN = path.join(ROOT, 'server/data/siglipConceptBank.bin');
const OUT_JSON = path.join(ROOT, 'server/data/siglipConceptBank.json');

const MODEL_ID = 'Xenova/siglip-base-patch16-224';
const DIM = 768;

// Rich, visually grounded WoW transmog concepts spanning colors, materials, silhouettes, glows, weapons, and vibes
const CONCEPTS = [
  // Colors & palettes
  { id: 'color_black', text: 'pure jet black dark obsidian gear', keywords: ['black', 'obsidian', 'pitch', 'ebony', 'midnight', 'jet', 'dark'] },
  { id: 'color_charcoal', text: 'dark charcoal slate grey iron gear', keywords: ['charcoal', 'dark grey', 'slate', 'ash', 'smoke'] },
  { id: 'color_white', text: 'pure white snowy ivory pristine gear', keywords: ['white', 'ivory', 'snow', 'snowy', 'alabaster', 'pure white'] },
  { id: 'color_silver', text: 'bright polished silver chrome steel armor', keywords: ['silver', 'chrome', 'platinum', 'steel', 'pale metal'] },
  { id: 'color_gold', text: 'polished radiant gold brass ornate armor', keywords: ['gold', 'golden', 'gilded', 'brass', 'sun'] },
  { id: 'color_crimson', text: 'deep crimson blood red scarlet armor', keywords: ['red', 'crimson', 'scarlet', 'blood', 'ruby', 'burgundy', 'maroon'] },
  { id: 'color_cobalt', text: 'cobalt sapphire royal blue armor', keywords: ['blue', 'cobalt', 'sapphire', 'azure', 'navy', 'indigo'] },
  { id: 'color_frost', text: 'icy pale frost light blue crystal gear', keywords: ['frost', 'ice', 'icy', 'glacier', 'frozen', 'winter', 'cold', 'celestial'] },
  { id: 'color_emerald', text: 'forest emerald dark green druid ranger gear', keywords: ['green', 'emerald', 'forest', 'moss', 'olive', 'jade'] },
  { id: 'color_necrotic', text: 'sickly toxic fel necrotic neon green glowing gear', keywords: ['necrotic', 'fel', 'plague', 'toxic', 'venom', 'unholy', 'blight', 'sickly green'] },
  { id: 'color_purple', text: 'deep void violet purple shadow arcane gear', keywords: ['purple', 'violet', 'void', 'amethyst', 'plum', 'lavender', 'shadow'] },
  { id: 'color_orange', text: 'fiery ember flame orange magma lava gear', keywords: ['orange', 'ember', 'fire', 'fiery', 'flame', 'molten', 'lava', 'magma'] },
  { id: 'color_brown', text: 'warm brown leather earth rustic wood gear', keywords: ['brown', 'leather', 'earth', 'earthy', 'rustic', 'mahogany', 'chestnut'] },
  { id: 'color_tan', text: 'tan sand beige desert khaki worn cloth and mail', keywords: ['tan', 'sand', 'sandy', 'desert', 'beige', 'khaki', 'nomad', 'nomadic', 'dune'] },
  { id: 'color_bronze', text: 'weathered bronze copper aged metal gear', keywords: ['bronze', 'copper', 'rusted', 'rust', 'aged', 'tarnished'] },
  { id: 'color_teal', text: 'teal cyan turquoise sea aqua gear', keywords: ['teal', 'cyan', 'turquoise', 'aqua', 'sea'] },
  { id: 'color_pink', text: 'rose pink magenta pastel gear', keywords: ['pink', 'rose', 'magenta'] },

  // Armor weights & materials
  { id: 'mat_plate', text: 'heavy metallic knight plate armor', keywords: ['plate', 'knight', 'paladin', 'juggernaut', 'crusader', 'armored'] },
  { id: 'mat_mail', text: 'chainmail scale mail ranger hunter armor', keywords: ['mail', 'chainmail', 'scale', 'ranger', 'hunter', 'shaman'] },
  { id: 'mat_leather', text: 'fitted sleek leather rogue assassin tunic and pants', keywords: ['leather', 'rogue', 'assassin', 'stealth', 'monk', 'druid', 'scout', 'hide'] },
  { id: 'mat_cloth', text: 'flowing cloth silk caster mage priest robes', keywords: ['cloth', 'silk', 'mage', 'priest', 'warlock', 'caster', 'linen', 'wizard'] },
  { id: 'mat_robe', text: 'full length long ceremonial flowing floor robe', keywords: ['robe', 'robes', 'monastic', 'vestments', 'ceremonial', 'cleric', 'archmage'] },
  { id: 'mat_pants', text: 'simple fitted trousers pants and boots, no robe', keywords: ['pants', 'trousers', 'slacks', 'breeches', 'boots', 'no robe', 'no skirt'] },

  // Silhouettes & proportions
  { id: 'sil_minimal', text: 'simple minimalist plain understated low profile sleek gear', keywords: ['simple', 'minimal', 'minimalist', 'plain', 'sleek', 'slim', 'snug', 'understated', 'clean'] },
  { id: 'sil_grounded', text: 'grounded practical realistic battle worn low fantasy medieval gear', keywords: ['grounded', 'practical', 'realistic', 'low fantasy', 'low-fantasy', 'battle-worn', 'weathered', 'travel-worn', 'veteran', 'grizzled', 'medieval', 'utilitarian'] },
  { id: 'sil_bulky', text: 'massive oversized bulky heavily spiked heavy fantasy armor', keywords: ['bulky', 'massive', 'oversized', 'spiked', 'spikes', 'huge', 'juggernaut', 'heavy'] },
  { id: 'sil_regal', text: 'regal noble ornate ceremonial royal gilded armor', keywords: ['regal', 'noble', 'ornate', 'royal', 'ceremonial', 'elegant', 'majestic', 'holy'] },
  { id: 'sil_gothic', text: 'dark gothic sinister spiked crypt death knight armor', keywords: ['gothic', 'sinister', 'crypt', 'undead', 'dark knight', 'vampire', 'skull', 'death knight'] },
  { id: 'sil_hood', text: 'hooded cloak cowl face mask stealth headwear', keywords: ['hood', 'hooded', 'cowl', 'mask', 'bandana'] },
  { id: 'sil_circlet', text: 'delicate thin crown circlet tiara headband', keywords: ['circlet', 'crown', 'tiara', 'diadem'] },
  { id: 'sil_fullhelm', text: 'closed full face metal visor knight helmet', keywords: ['full-face', 'full face', 'visor', 'greathelm', 'closed helm'] },
  { id: 'sil_cloak', text: 'flowing weathered cape cloak mantle', keywords: ['cloak', 'cape', 'shroud', 'drape'] },

  // Glow & finish
  { id: 'glow_none', text: 'matte non-glowing realistic mundane steel leather fabric with zero magic glow', keywords: ['no glow', 'non-glowing', 'zero glow', 'matte', 'mundane', 'no magic'] },
  { id: 'glow_bright', text: 'brightly glowing magical ethereal radiant energy aura gear', keywords: ['glow', 'glowing', 'ethereal', 'radiant', 'aura', 'infused', 'arcane', 'crystalline', 'luminous'] },

  // Weapons
  { id: 'weap_2hsword', text: 'classic realistic metal two-handed greatsword claymore blade', keywords: ['2h sword', 'greatsword', 'claymore', 'two-handed sword', 'runeblade', 'sword'] },
  { id: 'weap_1hsword', text: 'sleek one-handed arming sword blade', keywords: ['1h sword', 'one-handed sword', 'longsword', 'rapier', 'cutlass'] },
  { id: 'weap_dagger', text: 'sleek sharp curved assassin dagger knife', keywords: ['dagger', 'daggers', 'shiv', 'knife', 'stiletto'] },
  { id: 'weap_axe', text: 'heavy metal battle axe cleaver', keywords: ['axe', '2h axe', 'greataxe', 'cleaver', 'hatchet'] },
  { id: 'weap_mace', text: 'heavy iron warhammer mace maul', keywords: ['mace', 'hammer', 'warhammer', 'maul', 'flail'] },
  { id: 'weap_staff', text: 'tall elegant wizard priest wooden or crystal staff', keywords: ['staff', 'stave', 'crozier', 'rod'] },
  { id: 'weap_bow', text: 'sleek wooden hunter longbow archery bow', keywords: ['bow', 'longbow', 'shortbow', 'recurve'] },
  { id: 'weap_crossbow', text: 'compact mechanical crossbow', keywords: ['crossbow'] },
  { id: 'weap_gun', text: 'iron blunderbuss flintlock rifle gun', keywords: ['gun', 'rifle', 'musket', 'blunderbuss'] },
  { id: 'weap_shield', text: 'classic metal kite tower heater shield buckler', keywords: ['shield', 'kite shield', 'buckler', 'bulwark', 'aegis'] },
  { id: 'weap_polearm', text: 'long metal spear halberd glaive polearm', keywords: ['polearm', 'spear', 'halberd', 'glaive', 'lance', 'scythe'] },
  { id: 'weap_warglaive', text: 'curved twin demon hunter warglaive blade', keywords: ['warglaive', 'warglaives'] },
];

function quantizeL2ToInt8(vec, offset, dim) {
  let normSq = 0;
  for (let i = 0; i < dim; i++) {
    const v = vec[offset + i];
    normSq += v * v;
  }
  const inv = 1 / Math.sqrt(normSq || 1);
  const out = Buffer.allocUnsafe(dim);
  for (let i = 0; i < dim; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(vec[offset + i] * inv * 127)));
    out.writeInt8(q, i);
  }
  return out;
}

async function main() {
  const t0 = Date.now();
  const [tokenizer, textModel] = await Promise.all([
    AutoTokenizer.from_pretrained(MODEL_ID),
    SiglipTextModel.from_pretrained(MODEL_ID, { dtype: 'q8' }),
  ]);

  const chunks = [];
  const meta = [];
  for (const c of CONCEPTS) {
    const inputs = tokenizer([c.text], { padding: 'max_length', truncation: true });
    const { pooler_output } = await textModel(inputs);
    chunks.push(quantizeL2ToInt8(pooler_output.data, 0, DIM));
    meta.push({ id: c.id, text: c.text, keywords: c.keywords });
  }

  fs.writeFileSync(OUT_BIN, Buffer.concat(chunks));
  fs.writeFileSync(OUT_JSON, JSON.stringify({ model: MODEL_ID, dim: DIM, concepts: meta }, null, 2));
  const kb = (fs.statSync(OUT_BIN).size / 1024).toFixed(1);
  console.log(`[Concept Bank] Built ${meta.length} SigLIP concepts (${kb} KB int8) in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);
}

main().catch((err) => {
  console.error('[Concept Bank] Fatal:', err);
  process.exit(1);
});
