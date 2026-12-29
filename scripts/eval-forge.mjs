#!/usr/bin/env node
/**
 * Automated Transmog Red-Team & Scoring Eval Harness (`npm run eval`).
 *
 * Tests 36+ diverse & adversarial prompts (including multi-turn refinements) against the
 * verified 6,190-item 3D DB2 catalog using our unified CIELAB + RichVisual constraint engine.
 *
 * Usage:
 *   node scripts/eval-forge.mjs              # Fast deterministic suite (<2s, $0)
 *   node scripts/eval-forge.mjs --verbose    # Show per-prompt picks & failures
 *   node scripts/eval-forge.mjs --generate 8 # Also generate 8 fresh tricky prompts via Gemini (needs GEMINI_API_KEY)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkHardConstraintViolation,
  extractVisualConstraints,
  scoreItemVisualConstraints,
} from '../server/visualConstraints.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VERBOSE = process.argv.includes('--verbose');
const GEN_IDX = process.argv.indexOf('--generate');
const GENERATE_COUNT = GEN_IDX >= 0 ? Math.max(0, Number(process.argv[GEN_IDX + 1] || 8)) : 0;

// 36-prompt adversarial benchmark covering all 11 colors, negative bans, zero-plate, bulk,
// glow, robes, skulls, weapons, cross-weight aesthetics, and multi-turn refinements.
const BENCHMARK_PROMPTS = [
  // 1. User's exact real-world prompt + refinement
  {
    id: 'user-black-simple-2h',
    armorType: 'Plate',
    classId: 1,
    prompt:
      'make a simple transmog with a simple 2h sword, no shirt, simple boots and pants. The entire aesthetic should use zero plate armor or anything bulky. Use as much black colored gear as you can.',
    refinement: 'Use black. none of the pieces are actually black.',
  },
  // 2-12. Every single explicit color target across armor types
  { id: 'all-black-leather', armorType: 'Leather', classId: 4, prompt: 'all black minimalist assassin with daggers, no glow, not bulky' },
  { id: 'all-black-cloth', armorType: 'Cloth', classId: 9, prompt: 'jet black minimalist warlock with staff, no robes, pants only' },
  { id: 'all-white-cloth', armorType: 'Cloth', classId: 5, prompt: 'pure white and ivory priest robes with staff, clean ceremonial look' },
  { id: 'all-white-plate', armorType: 'Plate', classId: 2, prompt: 'white and silver paladin knight with 2h sword, no gold' },
  { id: 'crimson-plate', armorType: 'Plate', classId: 1, prompt: 'crimson red blood knight with 2h axe, no purple, no green' },
  { id: 'crimson-gold-mail', armorType: 'Mail', classId: 7, prompt: 'crimson and gold storm shaman, ornate royal look, no helm' },
  { id: 'cobalt-mail', armorType: 'Mail', classId: 3, prompt: 'cobalt blue frost ranger with bow, sleek minimal shoulders, no cloak' },
  { id: 'cobalt-plate', armorType: 'Plate', classId: 6, prompt: 'frost blue death knight with 2h sword, no skulls, no bones' },
  { id: 'emerald-leather', armorType: 'Leather', classId: 11, prompt: 'forest green druid scout with staff, grounded, no glow, not bulky' },
  { id: 'violet-cloth', armorType: 'Cloth', classId: 8, prompt: 'void purple arcane mage with staff, glowing ethereal look' },
  { id: 'flame-mail', armorType: 'Mail', classId: 7, prompt: 'fiery orange ember shaman, glowing elemental look, no robes' },
  { id: 'teal-leather', armorType: 'Leather', classId: 10, prompt: 'teal and seafoam monk traveler with polearm, simple utilitarian look' },
  { id: 'bronze-leather', armorType: 'Leather', classId: 4, prompt: 'weathered brown leather explorer, simple boots and pants, no glow, no helm' },
  { id: 'steel-plate', armorType: 'Plate', classId: 1, prompt: 'weathered steel iron footman with 1h sword and shield, grounded low fantasy, no glow' },
  { id: 'gold-plate', armorType: 'Plate', classId: 2, prompt: 'golden radiant paladin champion with 2h mace, ornate royal armor' },

  // 17-24. Negative / exclusion constraints
  { id: 'no-plate-paladin', armorType: 'Plate', classId: 2, prompt: 'traveling pilgrim paladin with zero plate armor, simple brown cloth look, no glow, staff or 2h mace' },
  { id: 'no-skulls-dk', armorType: 'Plate', classId: 6, prompt: 'clean steel and blue knight with zero skulls and no bones, 2h sword' },
  { id: 'no-glow-dh', armorType: 'Leather', classId: 12, prompt: 'grounded black and iron demon hunter with warglaives, zero glow, not bulky' },
  { id: 'no-robes-mage', armorType: 'Cloth', classId: 8, prompt: 'cobalt blue battle mage with pants, no robes, no skirts, simple 1h sword' },
  { id: 'no-purple-warlock', armorType: 'Cloth', classId: 9, prompt: 'black and crimson warlock with no purple, no green, staff' },
  { id: 'no-gold-paladin', armorType: 'Plate', classId: 2, prompt: 'black and silver oathbreaker paladin, no gold, no yellow, 2h sword' },
  { id: 'minimal-hunter', armorType: 'Mail', classId: 3, prompt: 'sleek minimal wilderness hunter with bow, not bulky, no glow, no helm, no cloak' },
  { id: 'shirtless-barbarian', armorType: 'Plate', classId: 1, prompt: 'shirtless savage warrior with 2h axe, no shirt, no helm, no cloak, brown and iron' },

  // 25-30. Weapon subtype precision
  { id: 'wpn-polearm', armorType: 'Mail', classId: 3, prompt: 'dark iron and green survival hunter with a spear or polearm, not bulky' },
  { id: 'wpn-gun', armorType: 'Mail', classId: 3, prompt: 'dwarf rifleman in brown and bronze with a gun, grounded, no glow' },
  { id: 'wpn-daggers', armorType: 'Leather', classId: 4, prompt: 'stealthy black rogue with daggers, minimal sleek silhouette, no glow' },
  { id: 'wpn-fist', armorType: 'Leather', classId: 10, prompt: 'red and gold brawler monk with fist weapons, no helm' },
  { id: 'wpn-2h-mace', armorType: 'Plate', classId: 2, prompt: 'silver and blue crusader with a 2h warhammer, clean heroic look' },
  { id: 'wpn-shield', armorType: 'Plate', classId: 1, prompt: 'iron and crimson guard with shield, grounded low fantasy, no glow' },

  // 31-36. Multi-turn refinement overrides
  {
    id: 'refine-to-black',
    armorType: 'Mail',
    classId: 7,
    prompt: 'bright blue lightning shaman with glowing shoulders',
    refinement: 'Switch to all black gear, no glow, sleek and not bulky',
  },
  {
    id: 'refine-to-crimson',
    armorType: 'Plate',
    classId: 1,
    prompt: 'blue and silver stormwind knight with 2h sword',
    refinement: 'Make it crimson red instead, no blue',
  },
  {
    id: 'refine-to-white',
    armorType: 'Cloth',
    classId: 5,
    prompt: 'dark purple shadow priest robes with staff',
    refinement: 'Change everything to pure white and ivory, no purple',
  },
  {
    id: 'refine-remove-plate',
    armorType: 'Plate',
    classId: 1,
    prompt: 'heavy bulky dark iron juggernaut with 2h sword',
    refinement: 'Remove all heavy plate armor and anything bulky, make it simple black cloth/leather look',
  },
  {
    id: 'refine-no-robes',
    armorType: 'Cloth',
    classId: 8,
    prompt: 'arcane blue mage robes with staff',
    refinement: 'No robes or kilts, give me simple pants and boots',
  },
  {
    id: 'refine-hide-slots',
    armorType: 'Leather',
    classId: 4,
    prompt: 'brown leather bandit with daggers',
    refinement: 'No helm, no cloak, no shoulders, keep it black',
  },
];

function getItemPalette(item) {
  const v = item?.visual || {};
  if (Array.isArray(v.palette3d) && v.palette3d.length > 0) return v.palette3d;
  if (Array.isArray(v.lab3d) && v.lab3d.length === 3) return [[v.lab3d[0], v.lab3d[1], v.lab3d[2], 1]];
  return null;
}

function paletteDistance(pA, pB) {
  if (!pA || !pB) return null;
  const dist = (a, b) => {
    const dL = (a[0] - b[0]) * 0.72;
    const da = a[1] - b[1];
    const db = a[2] - b[2];
    return Math.sqrt(dL * dL + da * da + db * db);
  };
  const oneWay = (src, dst) => {
    let wSum = 0;
    let sum = 0;
    for (const c of src) {
      const w = c[3] ?? 1;
      let best = Infinity;
      for (const d of dst) {
        const dd = dist(c, d);
        if (dd < best) best = dd;
      }
      sum += best * w;
      wSum += w;
    }
    return wSum > 0 ? sum / wSum : 0;
  };
  return 0.5 * (oneWay(pA, pB) + oneWay(pB, pA));
}

function isCompatible(item, armorType, classId) {
  if (!item) return false;
  if (Array.isArray(item.classRestriction) && item.classRestriction.length > 0) {
    if (!item.classRestriction.includes(classId)) return false;
  }
  if (item.slot === 'mainHand' || item.slot === 'offHand' || item.slot === 'back') return true;
  if (item.armorType === 'Cosmetic') return true;
  return item.armorType === armorType;
}

function pickOutfitForTest(catalog, tc) {
  const constraints = extractVisualConstraints(tc.prompt, tc.refinement || '', {});
  const targetSlots = ['chest', 'legs', 'feet', 'hands', 'waist', 'shoulder', 'head', 'back', 'mainHand'];

  const picks = {};
  const anchorPalettes = [];

  for (const slot of targetSlots) {
    if (constraints.hiddenSlots.has(slot)) continue;
    const candidates = catalog.filter((it) => it.slot === slot && isCompatible(it, tc.armorType, tc.classId));
    if (candidates.length === 0) continue;

    let bestItem = null;
    let bestScore = -Infinity;

    for (const item of candidates) {
      let s = scoreItemVisualConstraints(item, constraints);

      // Weapon subtype alignment
      if (slot === 'mainHand' && constraints.preferredWeaponSubtypes.length > 0) {
        const sub = String(item.weaponSubtype || '').toLowerCase();
        const ok = constraints.preferredWeaponSubtypes.some((w) => {
          const cw = String(w).toLowerCase();
          if (cw === '2h-weapon') return item.inventoryType === 17 || sub.startsWith('2h-') || ['polearm', 'staff'].includes(sub);
          return sub === cw || sub.includes(cw);
        });
        s += ok ? 65 : -55;
      }

      // Perceptual 3-color CIELAB cohesion against already-picked armor anchors
      if (slot !== 'mainHand' && anchorPalettes.length > 0) {
        const pal = getItemPalette(item);
        if (pal) {
          let bestD = Infinity;
          for (const ap of anchorPalettes) {
            const d = paletteDistance(ap, pal);
            if (d !== null && d < bestD) bestD = d;
          }
          if (bestD <= 18) s += 20;
          else if (bestD <= 28) s += 10;
          else if (bestD > 46) s -= 24;
        }
      }

      // Slight fidelity tie-breaker
      s += ((item.fidelityScore || 85) - 85) * 0.15;

      if (s > bestScore) {
        bestScore = s;
        bestItem = item;
      }
    }

    if (bestItem) {
      picks[slot] = bestItem;
      if (slot !== 'mainHand' && anchorPalettes.length < 3) {
        const p = getItemPalette(bestItem);
        if (p) anchorPalettes.push(p);
      }
    }
  }

  return { picks, constraints };
}

async function generateExtraPrompts(count) {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GEMINI_VISION_RAW_KEY || '').trim();
  if (!apiKey || count <= 0) return [];
  const resp = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Generate ${count} diverse, tricky World of Warcraft transmog player prompts to stress-test a transmog recommender. Include explicit colors, negative constraints (no plate, no glow, no robes, no skulls, not bulky), specific weapons, and cross-weight aesthetics. Return JSON ONLY as an array of objects: [{"id":"gen-1","armorType":"Plate|Mail|Leather|Cloth","classId":1,"prompt":"..."}]`,
              },
            ],
          },
        ],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
      }),
      signal: AbortSignal.timeout(25000),
    }
  );
  if (!resp.ok) return [];
  const data = await resp.json();
  const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!txt) return [];
  const arr = JSON.parse(txt);
  return Array.isArray(arr) ? arr : [];
}

async function main() {
  const catalogPath = path.join(ROOT, 'public', 'data', 'expandedDb2Catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  let tests = [...BENCHMARK_PROMPTS];
  if (GENERATE_COUNT > 0) {
    try {
      const extra = await generateExtraPrompts(GENERATE_COUNT);
      if (extra.length > 0) {
        console.log(`Generated ${extra.length} additional adversarial prompts via Gemini.`);
        tests = [...tests, ...extra];
      }
    } catch (err) {
      console.warn(`Prompt generation skipped: ${err.message}`);
    }
  }

  let totalSlotsChecked = 0;
  let totalSlotsPassed = 0;
  let perfectPrompts = 0;
  const violationCounts = new Map();
  const failingPrompts = [];
  const cohesionDists = [];

  for (const tc of tests) {
    const { picks, constraints } = pickOutfitForTest(catalog, tc);
    const promptViolations = [];

    for (const [slot, item] of Object.entries(picks)) {
      totalSlotsChecked++;
      const violation = checkHardConstraintViolation(item, slot, constraints);
      if (violation) {
        promptViolations.push({ slot, item, violation });
        const bucket = violation.split(' (')[0];
        violationCounts.set(bucket, (violationCounts.get(bucket) || 0) + 1);
      } else {
        totalSlotsPassed++;
      }
    }

    // Compute outfit CIELAB cohesion across armor slots
    const armorPals = Object.entries(picks)
      .filter(([s]) => s !== 'mainHand' && s !== 'offHand')
      .map(([, it]) => getItemPalette(it))
      .filter(Boolean);
    if (armorPals.length >= 2) {
      let sum = 0;
      let n = 0;
      for (let i = 0; i < armorPals.length; i++) {
        for (let j = i + 1; j < armorPals.length; j++) {
          const d = paletteDistance(armorPals[i], armorPals[j]);
          if (d !== null) {
            sum += d;
            n++;
          }
        }
      }
      if (n > 0) cohesionDists.push(sum / n);
    }

    if (promptViolations.length === 0) {
      perfectPrompts++;
    } else {
      failingPrompts.push({ tc, promptViolations, picks });
    }

    if (VERBOSE) {
      const status = promptViolations.length === 0 ? 'PASS' : `FAIL (${promptViolations.length})`;
      console.log(`[${status}] ${tc.id}: "${tc.prompt}"${tc.refinement ? ` -> "${tc.refinement}"` : ''}`);
      for (const [slot, it] of Object.entries(picks)) {
        const p = it.visual?.palette3d?.[0] || it.visual?.lab3d || [];
        const vMsg = promptViolations.find((x) => x.slot === slot)?.violation;
        console.log(
          `    ${slot.padEnd(8)} ${String(it.id).padEnd(6)} ${it.name.slice(0, 34).padEnd(35)} fam=${String(it.visual?.colorFamily || '?').padEnd(8)} L=${p[0]?.toFixed?.(1) ?? '?'} ${vMsg ? `<< ${vMsg}` : ''}`
        );
      }
    }
  }

  const slotPassPct = totalSlotsChecked > 0 ? (totalSlotsPassed / totalSlotsChecked) * 100 : 0;
  const promptPassPct = tests.length > 0 ? (perfectPrompts / tests.length) * 100 : 0;
  const avgCohesion =
    cohesionDists.length > 0
      ? cohesionDists.reduce((a, b) => a + b, 0) / cohesionDists.length
      : 0;

  console.log('\n=======================================================');
  console.log('  AZEROTH LOST & FOUND — AUTOMATED SCORING EVAL REPORT');
  console.log('=======================================================');
  console.log(`Prompts Tested:        ${tests.length}`);
  console.log(`Perfect Prompts:       ${perfectPrompts}/${tests.length} (${promptPassPct.toFixed(1)}%)`);
  console.log(`Slot Constraint Pass:  ${totalSlotsPassed}/${totalSlotsChecked} (${slotPassPct.toFixed(1)}%)`);
  console.log(`Avg CIELAB Cohesion:   ${avgCohesion.toFixed(1)} ΔE (lower = tighter color match)`);

  if (violationCounts.size > 0) {
    console.log('\nFailure Breakdown by Constraint:');
    for (const [bucket, count] of Array.from(violationCounts.entries()).sort((a, b) => b[1] - a[1])) {
      console.log(`  - ${bucket}: ${count}`);
    }
    console.log('\nWorst Failing Prompts:');
    for (const fp of failingPrompts.slice(0, 12)) {
      console.log(`  * ${fp.tc.id} (${fp.tc.armorType}): ${fp.promptViolations.map((v) => `${v.slot}=${v.item.name} [${v.violation}]`).join(' | ')}`);
    }
  } else {
    console.log('\nAll benchmark constraints passed with 0 violations!');
  }

  if (slotPassPct < 95) {
    process.exitCode = 1;
  }
}

main();
