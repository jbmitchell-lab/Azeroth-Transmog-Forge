import type { ForgeResult } from '../types/transmog';

const STORAGE_KEY = 'azeroth_forge_gemini_key';

export function getSavedGeminiKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(STORAGE_KEY, key.trim());
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface GeminiEnhancementResponse {
  approaches: {
    id: string;
    conceptName: string;
    aiCommentary: string;
  }[];
}

/**
 * Optional BYOK Gemini API enhancer.
 * Strictly grounded: Gemini receives our verified item IDs and builds bespoke
 * art-direction critique, lore framing, and silhouette theory without ever
 * hallucinating unverified item IDs.
 */
export async function enhanceWithGemini(
  result: ForgeResult,
  apiKey: string
): Promise<ForgeResult> {
  if (!apiKey.trim()) return result;

  const summaryPayload = {
    prompt: result.parsed.rawPrompt,
    character: `${result.parsed.gender === 0 ? 'Male' : 'Female'} ${result.parsed.race.name} ${result.parsed.specName} ${result.parsed.wowClass.name}`,
    theme: result.parsed.primaryTheme,
    approaches: result.approaches
      .filter((a) => a.available)
      .map((a) => ({
        id: a.id,
        currentName: a.conceptName,
        items: Object.values(a.slots).map((s) => ({
          slot: s.slot,
          id: s.item.id,
          name: s.item.name,
          expansion: s.item.expansion,
          availability: s.item.source.category,
        })),
      })),
  };

  const systemInstruction = `You are the Master Artificer of the Azeroth Transmog Forge. Given a player's transmog prompt and three data-grounded World of Warcraft outfit builds (with verified Blizzard item IDs), return JSON ONLY matching:
{"approaches":[{"id":"mixed-custom","conceptName":"...","aiCommentary":"2 concise sentences critiquing color harmony, silhouette proportions for this race, and why these specific pieces work together."}]}
Never invent item IDs. Keep conceptName evocative (2-5 words) and aiCommentary crisp and expert.`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [
          {
            role: 'user',
            parts: [{ text: JSON.stringify(summaryPayload) }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.7,
        },
      }),
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini API returned HTTP ${response.status}`);
  }

  const json = await response.json();
  const rawText: string | undefined = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) return result;

  const parsedResp = JSON.parse(rawText) as GeminiEnhancementResponse;
  const enhancedApproaches = result.approaches.map((app) => {
    const match = parsedResp.approaches?.find((e) => e.id === app.id);
    if (!match || !app.available) return app;
    return {
      ...app,
      conceptName: match.conceptName || app.conceptName,
      aiCommentary: match.aiCommentary,
    };
  });

  return {
    ...result,
    approaches: enhancedApproaches,
    engineMode: 'gemini-enhanced',
  };
}
