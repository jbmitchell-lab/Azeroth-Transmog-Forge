// Offline comparison on identical catalog pools. This isolates the optimizer;
// it does not measure Gemini or human preference.
import fs from 'node:fs';
import { buildVisualIntent, optimizeOutfit } from '../server/visualOutfitOptimizer.mjs';
import { checkHardConstraintViolation, scoreItemVisualConstraints } from '../server/visualConstraints.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('../public/data/expandedDb2Catalog.json', import.meta.url), 'utf8'));
const cases = [
  ['Plate', 1, 'black armor with gold trim, no purple'],
  ['Leather', 4, 'sleek black rogue, no bulky shoulders, no glow'],
  ['Mail', 7, 'crimson shaman, no green, obtainable only'],
  ['Cloth', 8, 'white and silver mage robes, no gold'],
  ['Plate', 6, 'frost blue knight, no skulls'],
  ['Leather', 11, 'emerald ranger, no glow, no helm'],
  ['Mail', 3, 'steel hunter, minimal shoulders, no purple'],
  ['Cloth', 9, 'purple warlock, no robes, no green'],
];
const slots = ['chest', 'shoulder', 'legs', 'head', 'back', 'hands', 'waist', 'feet', 'wrist'];
function metrics(items, intent) {
  const list = Object.values(items);
  let violations = 0, sum = 0, pairs = 0;
  for (const item of list) if (checkHardConstraintViolation(item, item.slot, intent.visual)) violations++;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i].visual?.lab3d, b = list[j].visual?.lab3d;
    if (a?.length >= 3 && b?.length >= 3) {
      sum += Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]); pairs++;
    }
  }
  return { slots: list.length, violations, deltaE: pairs ? sum / pairs : 0 };
}
const totals = { greedy: [], beam: [] };
for (const [armor, classId, prompt] of cases) {
  const intent = buildVisualIntent(prompt);
  const pools = {};
  for (const slot of slots) {
    if (intent.visual.hiddenSlots.has(slot)) continue;
    pools[slot] = catalog.filter(item => item.slot === slot &&
      (item.armorType === armor || item.armorType === 'Cosmetic') &&
      (!item.classRestriction || item.classRestriction.includes(classId)) &&
      !checkHardConstraintViolation(item, slot, intent.visual) &&
      (!intent.summary.requireObtainable || item.source?.category !== 'legacy'))
      .map(item => ({ item, score: scoreItemVisualConstraints(item, intent.visual) }))
      .sort((a,b) => b.score-a.score).slice(0, 12).map(x => x.item);
  }
  const greedy = Object.fromEntries(Object.entries(pools).filter(([,p]) => p.length).map(([s,p]) => [s,p[0]]));
  const beam = optimizeOutfit({ shortlistBySlot: pools, intent });
  const assembled = Object.fromEntries(Object.entries(beam.picks).map(([slot,pick]) =>
    [slot, pools[slot].find(i => i.id === pick.id)]));
  totals.greedy.push(metrics(greedy, intent));
  totals.beam.push(metrics(assembled, intent));
}
for (const [name, rows] of Object.entries(totals)) {
  const slots = rows.reduce((n,r) => n+r.slots, 0);
  const violations = rows.reduce((n,r) => n+r.violations, 0);
  const delta = rows.reduce((n,r) => n+r.deltaE, 0) / rows.length;
  console.log(name, { cases: rows.length, slots, violations, meanDeltaE: Number(delta.toFixed(2)) });
}

