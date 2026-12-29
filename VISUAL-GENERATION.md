# Visual outfit generation

The server combines the existing Gemini art-direction brief and catalog retrieval with a bounded beam search over verified item IDs. Explicit color roles, exclusions, hidden slots, and obtainable-only requests guide filtering. The search balances catalog rank, the curator's picks, palette distance, and metal finish. Pinned items are preserved when available. Missing compliant slots are reported.

Generation quality offers three modes when the live server and Gemini are configured.

- Fast uses catalog metadata and outfit ranking.
- Visual matching also compares catalog thumbnails for up to four candidates in each of the chest, shoulder, head, and main-hand slots. Missing images or failed model calls fall back to catalog ranking.
- Deep review adds one rendered review of the active outfit using the existing Visual Polish endpoint. The preview must finish loading. The review may make additional Gemini calls.

The interpretation summary appears after generation. Edit the prompt to correct it and generate again. The static deployment and offline paths retain the existing generation behavior.

## Verification

Run `node --test scripts/visual-outfit.test.mjs` for deterministic tests and `node scripts/compare-outfit-optimizer.mjs` for an offline comparison on eight catalog prompts. The comparison isolates greedy selection and beam search using the same candidate pools. It measures constraint violations, slot coverage, and mean CIELAB distance. It does not measure subjective quality, rendered accuracy, or live model performance.

The visual matching and deep review modes require a configured Gemini key and the live server. Validate these with actual character renders and player preference tests before treating the new ranking as an accuracy improvement. The existing `npm run eval` checks the original constraint harness.

