import type { ArtDirectionBrief, ForgeResult, PromptConstraints } from '../types/transmog';
import { applyAiCuratedResult, buildClientCandidatesForAi } from './forgeEngine';
import { getBackendCapabilities } from './wowheadRuntime';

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

interface AiForgeApiResponse {
  meta?: { optimizer?: string; visualRetrievalUsed?: boolean; intent?: import('../types/transmog').VisualIntentSummary; warnings?: string[] };
  stage1?: Partial<PromptConstraints> & { artDirectionBrief?: ArtDirectionBrief };
  approaches?: {
    id: string;
    conceptName?: string;
    aiCommentary?: string;
    anchorSlots?: string[];
    colorAudit?: string;
    picks?: Record<string, { id: number; rationale?: string }>;
  }[];
}

/**
 * Two-Stage Grounded Gemini 2.5 Flash Transmog Director:
 *   Stage 1 — Extracts nuanced creative brief, silhouette rules, weapon subtypes, colors & lore motifs.
 *   Stage 2 — Actively curates verified Blizzard DB2 Item IDs across all 11 slots (never hallucinating IDs)
 *             and writes tailored visual-synergy critiques.
 *
 * Uses the Express backend `/api/ai/forge` (supporting server GEMINI_API_KEY or user BYOK header)
 * when available, and gracefully falls back to direct browser Gemini curation on static deployments.
 */
export async function enhanceWithGemini(
  result: ForgeResult,
  apiKey: string,
  options?: {
    lockedItems?: Partial<Record<import('../types/transmog').EquipSlot, number>>;
    refinementInstruction?: string;
    qualityMode?: import('../types/transmog').ForgeQualityMode;
  }
): Promise<ForgeResult> {
  const caps = await getBackendCapabilities();
  const trimmedKey = apiKey.trim();

  if (!trimmedKey && !caps.serverGeminiConfigured) {
    return result;
  }

  const specObj = result.parsed.wowClass.specs.find(
    (s) => s.name === result.parsed.specName
  );
  const weaponMode =
    result.parsed.resolvedCharacter?.equippedWeaponMode ??
    specObj?.weaponMode ??
    result.parsed.wowClass.defaultWeaponMode;

  const clientCandidatesBySlot = buildClientCandidatesForAi(result.parsed);
  const approachesSummary = result.approaches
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
    }));

  // Path A: Full-Stack Express Backend Two-Stage Hybrid Semantic + RichVisualSpec Director
  if (caps.ok) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (trimmedKey) {
      headers['x-gemini-api-key'] = trimmedKey;
    }

    const res = await fetch('/api/ai/forge', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: result.parsed.rawPrompt,
        context: {
          raceId: result.parsed.race.id,
          raceName: result.parsed.race.name,
          faction: result.parsed.race.faction,
          gender: result.parsed.gender,
          classId: result.parsed.wowClass.id,
          className: result.parsed.wowClass.name,
          specName: result.parsed.specName,
          armorType: result.parsed.wowClass.armorType,
          weaponMode,
          primaryTheme: result.parsed.primaryTheme,
        },
        clientCandidatesBySlot,
        approachesSummary,
        lockedItems: options?.lockedItems,
        refinementInstruction: options?.refinementInstruction,
        qualityMode: options?.qualityMode ?? 'fast',
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errBody.error || `AI Forge endpoint returned HTTP ${res.status}`);
    }

    const data = (await res.json()) as AiForgeApiResponse;
    const enhanced = applyAiCuratedResult(result, data.stage1, data.approaches ?? [], data.meta?.optimizer === 'beam-search');
    return { ...enhanced, visualIntent: data.meta?.intent, optimizationWarnings: data.meta?.warnings, visualRetrievalUsed: data.meta?.visualRetrievalUsed };
  }

  // Path B: Direct Browser Fallback (for static GitHub Pages with BYOK key)
  if (!trimmedKey) return result;

  const compactMenu: Record<
    string,
    { id: number; name: string; exp: string; robe: boolean; weapon: string | null }[]
  > = {};
  for (const [slot, items] of Object.entries(clientCandidatesBySlot)) {
    compactMenu[slot] = (items ?? []).slice(0, 8).map((item) => ({
      id: item.id,
      name: item.name,
      exp: item.expansion,
      robe: Boolean(item.visual.isRobe),
      weapon: item.weaponSubtype ?? null,
    }));
  }

  const systemInstruction = `You are the Master Artificer of the Azeroth Transmog Forge.
Analyze the player's prompt carefully and select ONLY verified Item IDs present in menuBySlot for each slot (never invent IDs).
Return JSON ONLY matching:
{
  "stage1": {
    "creativeBrief": "2 crisp sentences capturing the mood, silhouette, colors, and constraints requested.",
    "avoidRobeOrKilt": boolean,
    "hideHeadRequested": boolean,
    "hideBackRequested": boolean
  },
  "approaches": [
    {
      "id": "mixed-custom",
      "conceptName": "2-5 evocative words",
      "aiCommentary": "2 expert sentences explaining color flow, race proportions, and how the request was honored.",
      "picks": { "head": { "id": 12345, "rationale": "1 short sentence" } }
    },
    {
      "id": "curated-hybrid",
      "conceptName": "...",
      "aiCommentary": "...",
      "picks": { ... }
    },
    {
      "id": "iconic-tier",
      "conceptName": "...",
      "aiCommentary": "..."
    }
  ]
}`;

  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': trimmedKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: JSON.stringify({
                  prompt: result.parsed.rawPrompt,
                  character: `${result.parsed.gender === 0 ? 'Male' : 'Female'} ${result.parsed.race.name} ${result.parsed.specName} ${result.parsed.wowClass.name}`,
                  approachesSummary,
                  menuBySlot: compactMenu,
                }),
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.5,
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

  const parsedResp = JSON.parse(rawText) as AiForgeApiResponse;
  return applyAiCuratedResult(result, parsedResp.stage1, parsedResp.approaches ?? []);
}

export interface VisualPolishResponse {
  critique: string;
  flaggedSlots: {
    slot: import('../types/transmog').EquipSlot;
    issue: string;
    targetStyleOrShade?: string;
  }[];
  replacements: Partial<
    Record<
      import('../types/transmog').EquipSlot,
      { id: number; name: string; issue: string; rationale: string }
    >
  >;
  sideBySideUsed?: boolean;
}

/**
 * Method C + #3: Sends a live 3D WebGL screenshot of the assembled outfit to Gemini Vision
 * (/api/ai/visual-critique), searches the full eligible database excluding previously tried IDs,
 * and uses the Side-by-Side Gemini Vision Picker + 3-color CIELAB palettes to swap clashing slots.
 */
export async function requestVisualPolish(params: {
  imageBase64: string;
  currentSlots: Partial<Record<import('../types/transmog').EquipSlot, number>>;
  lockedItems: Partial<Record<import('../types/transmog').EquipSlot, number>>;
  prompt: string;
  refinementText?: string;
  excludeIdsBySlot?: Partial<Record<import('../types/transmog').EquipSlot, number[]>>;
  result: ForgeResult;
  apiKey: string;
}): Promise<VisualPolishResponse> {
  const caps = await getBackendCapabilities();
  if (!caps.ok) {
    throw new Error('Visual Polish requires the live server.');
  }

  const trimmedKey = params.apiKey.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (trimmedKey) {
    headers['x-gemini-api-key'] = trimmedKey;
  }

  const specObj = params.result.parsed.wowClass.specs.find(
    (s) => s.name === params.result.parsed.specName
  );
  const weaponMode =
    params.result.parsed.resolvedCharacter?.equippedWeaponMode ??
    specObj?.weaponMode ??
    params.result.parsed.wowClass.defaultWeaponMode;

  const res = await fetch('/api/ai/visual-critique', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      imageBase64: params.imageBase64,
      currentSlots: params.currentSlots,
      lockedItems: params.lockedItems,
      prompt: params.prompt,
      refinementText: params.refinementText?.trim() || undefined,
      excludeIdsBySlot: params.excludeIdsBySlot,
      context: {
        raceId: params.result.parsed.race.id,
        raceName: params.result.parsed.race.name,
        faction: params.result.parsed.race.faction,
        gender: params.result.parsed.gender,
        classId: params.result.parsed.wowClass.id,
        className: params.result.parsed.wowClass.name,
        specName: params.result.parsed.specName,
        armorType: params.result.parsed.wowClass.armorType,
        weaponMode,
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `Visual Polish returned HTTP ${res.status}`);
  }

  return (await res.json()) as VisualPolishResponse;
}

export type FeedbackEventType =
  | 'export-macro'
  | 'wowhead-3d'
  | 'pin-item'
  | 'thumbs-up'
  | 'thumbs-down'
  | 'manual-swap';

/**
 * Sends a lightweight, non-blocking feedback signal so the server learns
 * which items users pin, export, swap in, or rate positively for a prompt.
 */
export function sendFeedbackSignal(
  event: FeedbackEventType,
  prompt: string,
  itemIds: number[],
  replacedItemId?: number
): void {
  if (!prompt.trim() || itemIds.length === 0) return;
  fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, prompt, itemIds, replacedItemId }),
  }).catch(() => {
    // Silent fire-and-forget
  });
}
