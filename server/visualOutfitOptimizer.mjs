import { checkHardConstraintViolation, extractVisualConstraints, COLOR_TARGETS } from './visualConstraints.mjs';

const COLORS = [
  ['black', 'obsidian'], ['obsidian', 'obsidian'], ['charcoal', 'obsidian'],
  ['white', 'silver'], ['ivory', 'silver'], ['silver', 'silver'],
  ['gold', 'gold'], ['golden', 'gold'], ['red', 'crimson'], ['crimson', 'crimson'],
  ['blue', 'cobalt'], ['cobalt', 'cobalt'], ['green', 'emerald'], ['emerald', 'emerald'],
  ['purple', 'violet'], ['violet', 'violet'], ['orange', 'flame'], ['steel', 'steel'],
];
const escapeRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Color roles are assigned only when the player supplies a role cue.
export function buildVisualIntent(prompt, refinement = '', stage1 = {}) {
  const visual = extractVisualConstraints(prompt, refinement, stage1);
  const text = String(refinement || '').trim() || String(prompt || '');
  const primary = new Set();
  const accent = new Set();
  for (const [word, family] of COLORS) {
    const w = escapeRx(word);
    if (new RegExp('\\b(?:no|without|avoid|not)\\s+(?:any\\s+)?' + w + '\\b', 'i').test(text)) continue;
    if (new RegExp('\\b' + w + '\\s+(?:accents?|trim|details?|detailing|highlights?)\\b|\\b(?:accents?|trim|highlights?)\\s+(?:of\\s+)?' + w + '\\b', 'i').test(text)) accent.add(family);
    else if (new RegExp('\\b' + w + '\\b', 'i').test(text)) primary.add(family);
  }
  for (const color of accent) if (!primary.has(color)) visual.requestedColors.delete(color);
  const excludedWeapons = new Set(Array.isArray(stage1.avoidWeaponSubtypes) ? stage1.avoidWeaponSubtypes : []);
  const weaponWords = { staff: ['staff'], staves: ['staff'], dagger: ['dagger'], daggers: ['dagger'],
    sword: ['1h-sword', '2h-sword'], swords: ['1h-sword', '2h-sword'],
    axe: ['1h-axe', '2h-axe'], axes: ['1h-axe', '2h-axe'],
    hammer: ['1h-mace', '2h-mace'], mace: ['1h-mace', '2h-mace'],
    bow: ['bow'], shield: ['shield'], warglaive: ['warglaive'], fist: ['fist'] };
  for (const [word, subtypes] of Object.entries(weaponWords)) {
    if (new RegExp('\\b(?:no|without|avoid|not|instead of|rather than)\\s+(?:a\\s+|any\\s+)?' + word + '\\b', 'i').test(text))
      for (const subtype of subtypes) excludedWeapons.add(subtype);
  }
  visual.excludedWeapons = excludedWeapons;
  visual.accentColors = [...accent];
  visual.scopedRules = [];
  const slotNames = { shoulders: 'shoulder', shoulder: 'shoulder', helm: 'head', head: 'head',
    boots: 'feet', feet: 'feet', gloves: 'hands', chest: 'chest', cloak: 'back', back: 'back' };
  for (const [word, slot] of Object.entries(slotNames)) {
    const bulk = new RegExp('\\b(?:no|without|avoid|not)\\s+(?:any\\s+)?(?:bulky|oversized|massive)\\s+' + word + '\\b', 'i');
    const glow = new RegExp('\\b(?:no|without|avoid|not)\\s+(?:any\\s+)?(?:glowing|glow)\\s+' + word + '\\b', 'i');
    if (bulk.test(text)) visual.scopedRules.push({ slot, rule: 'bulk' });
    if (glow.test(text)) visual.scopedRules.push({ slot, rule: 'glow' });
  }
  const withoutScoped = text.replace(/\b(?:no|without|avoid|not)\s+(?:any\s+)?(?:bulky|oversized|massive|glowing|glow)\s+(?:shoulders?|helm|head|boots|feet|gloves|chest|cloak|back)\b/gi, ' ');
  if (visual.scopedRules.some(r => r.rule === 'bulk') && !/\b(bulky|oversized|slim|sleek|minimal(?:ist)?|simple|understated)\b/i.test(withoutScoped)) visual.forbidBulky = false;
  if (visual.scopedRules.some(r => r.rule === 'glow') && !/\b(glow|glowing|neon|flashy|grounded|mundane|practical)\b/i.test(withoutScoped)) visual.forbidGlow = false;
  visual.preferredWeaponSubtypes = visual.preferredWeaponSubtypes.filter(w => !excludedWeapons.has(w));
  return {
    visual,
    summary: {
      fantasy: String(stage1.artDirectionBrief?.fantasy || stage1.creativeBrief || '').slice(0, 240),
      dominantColors: [...primary], accentColors: [...accent],
      excludedColors: [...visual.forbiddenColors], hiddenSlots: [...visual.hiddenSlots],
      requireObtainable: Boolean(stage1.obtainableOnly || /\b(?:obtainable|farmable)\s+only\b|\bonly\s+obtainable\b/i.test(text)),
    },
  };
}

function palette(item) {
  const v = item?.visual || {};
  const p = v.palette3d?.[0] || v.lab3d;
  return Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? p : null;
}
function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
export function checkVisualIntentViolation(item, slot, visual) {
  if (['mainHand', 'offHand'].includes(slot) && visual?.excludedWeapons?.has(item.weaponSubtype)) return 'excluded weapon subtype';
  const base = checkHardConstraintViolation(item, slot, visual);
  if (base) return base;
  for (const rule of visual?.scopedRules || []) {
    if (rule.slot !== slot) continue;
    const bulk = String(item.richVisual?.bulkiness || item.visual?.bulkiness || '').toLowerCase();
    const glow = String(item.richVisual?.glow?.level || item.visual?.glowLevel || '').toLowerCase();
    if (rule.rule === 'bulk' && ['bulky', 'oversized'].includes(bulk)) return 'bulky ' + slot;
    if (rule.rule === 'glow' && ['heavy', 'subtle', 'glowing'].includes(glow)) return 'glowing ' + slot;
  }
  return null;
}
export function scoreColorRoles(item, visual) {
  const accents = visual?.accentColors || [];
  const colors = Array.isArray(item.richVisual?.dominantColors) ? item.richVisual.dominantColors : [];
  let score = 0;
  for (const family of accents) {
    const rx = COLOR_TARGETS[family]?.domRx;
    if (!rx) continue;
    if (rx.test(String(colors[0] || ''))) score -= 1;
    else if (colors.slice(1).some(c => rx.test(String(c)))) score += 1;
  }
  return score;
}
function pairScore(a, b) {
  let score = 0;
  const pa = palette(a), pb = palette(b);
  if (pa && pb) {
    const d = distance(pa, pb);
    score += d < 22 ? 2 : d > 55 ? -2 : 0;
  }
  const ma = a.richVisual?.metalFinish, mb = b.richVisual?.metalFinish;
  if (ma && mb && ma !== 'none' && mb !== 'none') score += ma === mb ? 2 : -1;
  return score;
}

// Beam search retains multiple partial outfits. Scores are relative to each
// slot's retrieval rank so the existing retrieval signals remain useful.
export function optimizeOutfit({ shortlistBySlot, picks = {}, lockedItems = {}, hiddenSlots = new Set(),
  intent, weaponMode, isTwoHanded = () => false, beamWidth = 24 }) {
  const order = ['chest', 'shoulder', 'legs', 'head', 'mainHand', 'back', 'hands', 'waist', 'feet', 'wrist', 'offHand', 'shirt', 'tabard'];
  let beam = [{ items: {}, score: 0 }];
  const warnings = [];
  for (const slot of order) {
    if (hiddenSlots.has(slot) || intent?.visual?.hiddenSlots?.has(slot)) continue;
    if ((slot === 'shirt' || slot === 'tabard') && !lockedItems[slot] && !picks[slot]) continue;
    if (slot === 'offHand' && (!picks.offHand && !lockedItems.offHand || weaponMode === '2h' || weaponMode === 'ranged')) continue;
    const pool = shortlistBySlot[slot] || [];
    const locked = Number(lockedItems[slot] || 0);
    const preferred = Number(picks[slot]?.id || 0);
    let candidates = pool.filter(item => item.slot === slot && (!locked || item.id === locked));
    if (!locked && intent?.visual) candidates = candidates.filter(item =>
      (!intent.summary.requireObtainable || item.source?.category !== 'legacy') &&
      (!['mainHand', 'offHand'].includes(slot) || !intent.visual.excludedWeapons?.has(item.weaponSubtype)) &&
      !checkVisualIntentViolation(item, slot, intent.visual));
    if (!candidates.length) {
      if (locked) warnings.push('Locked item unavailable for ' + slot);
      else if (slot !== 'shirt' && slot !== 'tabard') warnings.push('No compliant candidate for ' + slot);
      continue;
    }
    candidates = candidates.slice(0, 12);
    const next = [];
    for (const state of beam) {
      if (slot === 'offHand' && state.items.mainHand && isTwoHanded(state.items.mainHand)) {
        next.push(state);
        continue;
      }
      for (const item of candidates) {
        let score = state.score + (item.id === preferred ? 3 : 0) - pool.indexOf(item) * 0.35;
        score += scoreColorRoles(item, intent?.visual);
        for (const other of Object.values(state.items)) score += pairScore(item, other) / Math.max(1, Object.keys(state.items).length);
        next.push({ items: { ...state.items, [slot]: item }, score });
      }
    }
    beam = next.sort((a, b) => b.score - a.score).slice(0, Math.max(1, Math.min(64, beamWidth)));
  }
  const best = beam[0] || { items: {}, score: 0 };
  const result = {};
  for (const [slot, item] of Object.entries(best.items)) {
    result[slot] = { id: item.id, rationale: Number(picks[slot]?.id) === item.id
      ? (picks[slot].rationale || 'Selected for outfit harmony.')
      : 'Selected for visual compatibility with the complete outfit.' };
  }
  return { picks: result, score: best.score, warnings };
}

