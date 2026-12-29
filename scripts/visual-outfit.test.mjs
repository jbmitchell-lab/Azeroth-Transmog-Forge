import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVisualIntent, optimizeOutfit } from '../server/visualOutfitOptimizer.mjs';
import { rerankVisualAnchors } from '../server/visualRetrieval.mjs';

const item = (id, slot, lab = [20, 0, 0], metal = 'matte-dark-iron') => ({
  id, slot, name: 'Item ' + id, visual: { lab3d: lab }, richVisual: { metalFinish: metal },
  source: { category: 'obtainable' }
});

test('separates accent colors and excludes negated weapons', () => {
  const intent = buildVisualIntent('black armor with gold trim, no purple, no staff, obtainable only');
  assert.deepEqual(intent.summary.dominantColors, ['obsidian']);
  assert.deepEqual(intent.summary.accentColors, ['gold']);
  assert.ok(intent.summary.excludedColors.includes('violet'));
  assert.ok(intent.visual.excludedWeapons.has('staff'));
  assert.equal(intent.summary.requireObtainable, true);
  assert.ok(!intent.visual.requestedColors.has('gold'));
});

test('preserves locks and excludes legacy when obtainable is required', () => {
  const chest = item(1, 'chest');
  const old = { ...item(2, 'shoulder'), source: { category: 'legacy' } };
  const result = optimizeOutfit({
    shortlistBySlot: { chest: [chest], shoulder: [old, item(3, 'shoulder')] },
    lockedItems: { chest: 1 }, intent: buildVisualIntent('obtainable only')
  });
  assert.equal(result.picks.chest.id, 1);
  assert.equal(result.picks.shoulder.id, 3);
});

test('does not silently restore a forbidden item', () => {
  const intent = buildVisualIntent('no staff');
  const result = optimizeOutfit({
    shortlistBySlot: { mainHand: [{ ...item(7, 'mainHand'), weaponSubtype: 'staff' }] }, intent
  });
  assert.equal(result.picks.mainHand, undefined);
  assert.ok(result.warnings.includes('No compliant candidate for mainHand'));
});

test('omits offhand for two-handed weapons', () => {
  const result = optimizeOutfit({
    shortlistBySlot: { mainHand: [item(1, 'mainHand')], offHand: [item(2, 'offHand')] },
    isTwoHanded: () => true
  });
  assert.equal(result.picks.mainHand.id, 1);
  assert.equal(result.picks.offHand, undefined);
});

test('compares compatible alternatives across the outfit', () => {
  const result = optimizeOutfit({
    shortlistBySlot: {
      chest: [item(1, 'chest'), item(2, 'chest', [70, 50, 30], 'bright-gold')],
      shoulder: [item(3, 'shoulder', [70, 50, 30], 'bright-gold')],
      legs: [item(4, 'legs', [70, 50, 30], 'bright-gold')]
    }
  });
  assert.equal(result.picks.chest.id, 2);
});

test('visual reranking only reorders known image candidates', async () => {
  const pools = { chest: [item(1, 'chest'), item(2, 'chest'), item(3, 'chest')] };
  const used = await rerankVisualAnchors({
    prompt: 'black armor', shortlistBySlot: pools,
    loadThumb: id => id === 3 ? null : 'image',
    callModel: async () => ({ scores: { 1: 2, 2: 9, 999: 10 } })
  });
  assert.equal(used, true);
  assert.deepEqual(pools.chest.map(i => i.id), [2, 1, 3]);
});


test('scopes shoulder restrictions to shoulders', () => {
  const intent = buildVisualIntent('heavy plate, no bulky shoulders');
  const bulky = { bulkiness: 'bulky' };
  const result = optimizeOutfit({
    shortlistBySlot: {
      chest: [{ ...item(1, 'chest'), richVisual: bulky }],
      shoulder: [{ ...item(2, 'shoulder'), richVisual: bulky }, item(3, 'shoulder')]
    }, intent
  });
  assert.equal(result.picks.chest.id, 1);
  assert.equal(result.picks.shoulder.id, 3);
});

