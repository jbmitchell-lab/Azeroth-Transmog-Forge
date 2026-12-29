// Reorder a small set of verified catalog candidates using their actual thumbnails.
export async function rerankVisualAnchors({ apiKey, prompt, refinement, shortlistBySlot, loadThumb, callModel }) {
  const groups = [];
  const parts = [{ text: JSON.stringify({ prompt, refinement: refinement || null }) }];
  for (const slot of ['chest', 'shoulder', 'head', 'mainHand']) {
    const entries = [];
    for (const item of (shortlistBySlot[slot] || []).slice(0, 4)) {
      const data = loadThumb(item.id);
      if (!data) continue;
      entries.push(item.id);
      parts.push({ text: 'Slot ' + slot + ', item ID ' + item.id });
      parts.push({ inline_data: { mime_type: 'image/jpeg', data } });
    }
    if (entries.length > 1) groups.push({ slot, ids: entries });
  }
  if (!groups.length) return false;
  const response = await callModel(apiKey,
    'Compare the supplied item images to the player request. Score each labeled item from 0 to 10 for visual fit, considering silhouette, color roles, material and explicit exclusions. Return JSON {"scores":{"itemID":number}}.',
    '', 0.1, { modelTier: 'vision', userPartsOverride: parts });
  let used = false;
  for (const { slot, ids } of groups) {
    const pool = shortlistBySlot[slot];
    const scores = response?.scores || {};
    const valid = ids.filter(id => typeof scores[id] === 'number' && Number.isFinite(scores[id]));
    if (valid.length < 2) continue;
    const original = new Map(pool.map((item, i) => [item.id, i]));
    const ranked = pool.filter(item => valid.includes(item.id)).sort((a, b) =>
      (Math.max(0, Math.min(10, scores[b.id])) - Math.max(0, Math.min(10, scores[a.id]))) ||
      original.get(a.id) - original.get(b.id));
    const positions = pool.map((item, i) => valid.includes(item.id) ? i : -1).filter(i => i >= 0);
    positions.forEach((pos, i) => { pool[pos] = ranked[i]; });
    used = true;
  }
  return used;
}

