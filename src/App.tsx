import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApproachTabs } from './components/ApproachTabs';
import { ForgeHeader } from './components/ForgeHeader';
import { GeminiSettingsModal } from './components/GeminiSettingsModal';
import { OutfitInspector } from './components/OutfitInspector';
import { PromptForgeBar } from './components/PromptForgeBar';
import { DressingRoomCanvas } from './components/Sandbox3D/DressingRoomCanvas';
import { WowheadExportPanel } from './components/WowheadExportPanel';
import { THEME_PALETTES } from './data/wowMetadata';
import { matchWowRealm, toRealmSlug } from './data/wowRealms';
import { fetchCharacterFromRaiderIO } from './engine/armoryClient';
import {
  computeApproachMetricsAndUrls,
  forgeTransmogOptions,
} from './engine/forgeEngine';
import {
  enhanceWithGemini,
  getSavedGeminiKey,
  saveGeminiKey,
} from './engine/geminiBridge';
import {
  extractCharacterReference,
  parseTransmogPrompt,
  type PromptOverrides,
} from './engine/queryParser';
import type {
  ApproachType,
  CharacterAnchorState,
  CharacterReference,
  EquipSlot,
  ForgeResult,
  ResolvedCharacterProfile,
  TransmogItem,
  WowRegion,
  WowTheme,
} from './types/transmog';

const DEFAULT_PROMPT =
  'create a lightning themed transmog for my dark iron elemental shaman';

export function App() {
  const [promptInput, setPromptInput] = useState(DEFAULT_PROMPT);
  const [forgeResult, setForgeResult] = useState<ForgeResult>(() => {
    const initialParsed = parseTransmogPrompt(DEFAULT_PROMPT);
    return forgeTransmogOptions(initialParsed);
  });
  const [characterAnchor, setCharacterAnchor] = useState<CharacterAnchorState>({
    status: 'idle',
  });
  const [activeApproachId, setActiveApproachId] =
    useState<ApproachType>('mixed-custom');
  const [selectedSlot, setSelectedSlot] = useState<EquipSlot | null>('shoulder');
  const [hideHead, setHideHead] = useState(false);
  const [hideBack, setHideBack] = useState(false);

  const [geminiKey, setGeminiKey] = useState<string>(() => getSavedGeminiKey());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isEnhancingAi, setIsEnhancingAi] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const armoryAbortRef = useRef<AbortController | null>(null);

  const activeApproach = useMemo(() => {
    const found = forgeResult.approaches.find((a) => a.id === activeApproachId);
    if (found && found.available) return found;
    return forgeResult.approaches[0];
  }, [forgeResult, activeApproachId]);

  useEffect(() => {
    const pal = THEME_PALETTES[forgeResult.parsed.primaryTheme];
    document.documentElement.style.setProperty('--theme-accent', pal.accentHex);
  }, [forgeResult.parsed.primaryTheme]);

  useEffect(() => {
    return () => {
      armoryAbortRef.current?.abort();
    };
  }, []);

  const displayApproach = useMemo(
    () =>
      computeApproachMetricsAndUrls(
        activeApproach,
        forgeResult.parsed,
        hideHead,
        hideBack
      ),
    [activeApproach, forgeResult.parsed, hideHead, hideBack]
  );

  const synthesizeAndMaybeEnhance = useCallback(
    async (
      text: string,
      overrides?: PromptOverrides,
      resolvedProfile?: ResolvedCharacterProfile | null,
      keyOverride?: string
    ) => {
      const parsed = parseTransmogPrompt(text, overrides, resolvedProfile);
      const baseResult = forgeTransmogOptions(parsed);
      setForgeResult(baseResult);
      setSelectedSlot('shoulder');

      const nextActive = baseResult.approaches.find((a) => a.id === activeApproachId);
      if (!nextActive || !nextActive.available) {
        setActiveApproachId('mixed-custom');
      }

      const activeKey = keyOverride !== undefined ? keyOverride : geminiKey;
      if (activeKey.trim()) {
        setIsEnhancingAi(true);
        try {
          const enhanced = await enhanceWithGemini(baseResult, activeKey);
          setForgeResult(enhanced);
        } catch (err) {
          setStatusNotice(
            `Gemini enhancement skipped (${
              err instanceof Error ? err.message : 'network error'
            }). Displaying verified local Forge results.`
          );
        } finally {
          setIsEnhancingAi(false);
        }
      }
    },
    [activeApproachId, geminiKey]
  );

  /**
   * Resolves a CharacterReference via Option A (Raider.IO public Armory API),
   * updating the base character identity cleanly or falling back gracefully.
   */
  const resolveCharacterAnchor = useCallback(
    async (
      ref: CharacterReference,
      promptText: string,
      overrides?: PromptOverrides
    ) => {
      armoryAbortRef.current?.abort();
      const controller = new AbortController();
      armoryAbortRef.current = controller;

      setCharacterAnchor({ status: 'loading', reference: ref });

      // Render an immediate optimistic general build while lookup runs
      await synthesizeAndMaybeEnhance(promptText, overrides, null);

      const outcome = await fetchCharacterFromRaiderIO(ref, controller.signal);
      if (controller.signal.aborted) return;

      if (outcome.ok) {
        setCharacterAnchor({
          status: 'resolved',
          reference: ref,
          profile: outcome.profile,
        });
        await synthesizeAndMaybeEnhance(promptText, overrides, outcome.profile);
      } else {
        setCharacterAnchor({
          status: outcome.kind,
          reference: ref,
          errorMessage: outcome.message,
        });
      }
    },
    [synthesizeAndMaybeEnhance]
  );

  /**
   * Main dual-mode entry point:
   * - If the prompt mentions a validated "<Name> on <Realm>" or "<Name>-<Realm>", triggers Character-Anchored Armory lookup.
   * - If a character is already pinned via manual Import and the new prompt is general, keeps that pinned character as the base.
   * - Otherwise runs fast synchronous General Prompt mode with zero network calls.
   */
  const runForge = useCallback(
    async (
      text: string,
      overrides?: PromptOverrides,
      options?: { keyOverride?: string; forceGeneral?: boolean }
    ) => {
      setStatusNotice(null);

      if (options?.forceGeneral) {
        armoryAbortRef.current?.abort();
        setCharacterAnchor({ status: 'idle' });
        await synthesizeAndMaybeEnhance(text, overrides, null, options.keyOverride);
        return;
      }

      const extracted = extractCharacterReference(text, overrides?.region);
      if (extracted) {
        const ref = extracted.reference;
        // Reuse already-resolved profile immediately if same character+realm+region
        if (
          characterAnchor.status === 'resolved' &&
          characterAnchor.profile &&
          characterAnchor.profile.name.toLowerCase() === ref.name.toLowerCase() &&
          characterAnchor.profile.realmSlug === ref.realmSlug &&
          characterAnchor.profile.region === ref.region
        ) {
          await synthesizeAndMaybeEnhance(
            text,
            overrides,
            characterAnchor.profile,
            options?.keyOverride
          );
          return;
        }

        await resolveCharacterAnchor(ref, text, overrides);
        return;
      }

      // No character mentioned in this prompt:
      // If user clicked a general preset that specifies its own race/class or explicitly switched away,
      // keep a resolved pinned character ONLY if they didn't type a different explicit race/class,
      // or detach if the prompt came from an error state.
      if (characterAnchor.status === 'resolved' && characterAnchor.profile) {
        // Check if prompt explicitly names a different race/class (e.g. clicking another preset chip)
        const probeGeneral = parseTransmogPrompt(text);
        const promptMentionsOwnRaceOrClass =
          probeGeneral.detectedSignals.some((s) => s.startsWith('Race:')) &&
          (probeGeneral.race.id !== characterAnchor.profile.raceId ||
            probeGeneral.wowClass.id !== characterAnchor.profile.classId);

        if (promptMentionsOwnRaceOrClass) {
          setCharacterAnchor({ status: 'idle' });
          await synthesizeAndMaybeEnhance(text, overrides, null, options?.keyOverride);
        } else {
          await synthesizeAndMaybeEnhance(
            text,
            overrides,
            characterAnchor.profile,
            options?.keyOverride
          );
        }
        return;
      }

      // Pure general prompt mode
      if (characterAnchor.status !== 'idle') {
        setCharacterAnchor({ status: 'idle' });
      }
      await synthesizeAndMaybeEnhance(text, overrides, null, options?.keyOverride);
    },
    [characterAnchor, resolveCharacterAnchor, synthesizeAndMaybeEnhance]
  );

  const handleImportCharacter = useCallback(
    (name: string, realmRaw: string, region: WowRegion) => {
      const matched = matchWowRealm(realmRaw);
      const realmName = matched?.name ?? realmRaw.trim();
      const realmSlug = matched?.slug ?? toRealmSlug(realmRaw);
      const cleanName =
        name.trim().charAt(0).toUpperCase() + name.trim().slice(1).toLowerCase();

      const ref: CharacterReference = {
        name: cleanName,
        realmName,
        realmSlug,
        region,
        matchedPhrase: `${cleanName} on ${realmName}`,
      };

      resolveCharacterAnchor(ref, promptInput);
    },
    [promptInput, resolveCharacterAnchor]
  );

  const handleChangeAnchorRegion = useCallback(
    (newRegion: WowRegion) => {
      const baseRef = characterAnchor.reference;
      if (!baseRef) return;
      const updatedRef: CharacterReference = { ...baseRef, region: newRegion };
      resolveCharacterAnchor(updatedRef, promptInput);
    },
    [characterAnchor.reference, promptInput, resolveCharacterAnchor]
  );

  const handleRetryAnchor = useCallback(() => {
    if (!characterAnchor.reference) return;
    resolveCharacterAnchor(characterAnchor.reference, promptInput);
  }, [characterAnchor.reference, promptInput, resolveCharacterAnchor]);

  const handleDetachCharacter = useCallback(() => {
    armoryAbortRef.current?.abort();
    setCharacterAnchor({ status: 'idle' });
    synthesizeAndMaybeEnhance(promptInput, undefined, null);
  }, [promptInput, synthesizeAndMaybeEnhance]);

  const handleOverride = useCallback(
    (patch: PromptOverrides) => {
      const current = forgeResult.parsed;
      const activeProfile =
        characterAnchor.status === 'resolved' ? characterAnchor.profile : null;
      synthesizeAndMaybeEnhance(
        promptInput,
        {
          raceId: patch.raceId ?? current.race.id,
          gender: patch.gender ?? current.gender,
          classId: patch.classId ?? current.wowClass.id,
          primaryTheme: patch.primaryTheme ?? current.primaryTheme,
          includeLegacyIfEarned:
            patch.includeLegacyIfEarned ?? current.includeLegacyIfEarned,
        },
        activeProfile
      );
    },
    [characterAnchor, forgeResult.parsed, promptInput, synthesizeAndMaybeEnhance]
  );

  const handleSwapSlotItem = useCallback(
    (slot: EquipSlot, newItem: TransmogItem) => {
      setForgeResult((prev) => {
        const nextApproaches = prev.approaches.map((app) => {
          if (app.id !== activeApproach.id) return app;
          const prevSlot = app.slots[slot];
          if (!prevSlot) return app;

          const prevItem = prevSlot.item;
          const nextAlts = [
            prevItem,
            ...prevSlot.alternatives.filter((a) => a.id !== newItem.id),
          ].slice(0, 6);

          const updatedSlots = {
            ...app.slots,
            [slot]: {
              ...prevSlot,
              item: newItem,
              isAnchorPiece: false,
              rationale:
                prevItem.source.category === 'legacy' || prevItem.isLowPolyWarning
                  ? `Swapped from ${prevItem.name} to active modern high-poly alternative (${newItem.fidelityScore}/100 fidelity).`
                  : `Custom slot override selected from ${newItem.source.sourceLabel} (${newItem.fidelityScore}/100 fidelity).`,
              alternatives: nextAlts,
            },
          };

          return computeApproachMetricsAndUrls(
            { ...app, slots: updatedSlots },
            prev.parsed,
            hideHead,
            hideBack
          );
        });

        return { ...prev, approaches: nextApproaches };
      });
    },
    [activeApproach.id, hideHead, hideBack]
  );

  const handleSaveGeminiKey = (newKey: string) => {
    saveGeminiKey(newKey);
    setGeminiKey(newKey);
    if (newKey.trim()) {
      runForge(promptInput, undefined, { keyOverride: newKey });
    } else {
      setForgeResult((prev) => ({
        ...prev,
        engineMode: 'grounded-local',
        approaches: prev.approaches.map((a) => ({ ...a, aiCommentary: undefined })),
      }));
    }
  };

  return (
    <div className="forge-app">
      <ForgeHeader
        hasGeminiKey={Boolean(geminiKey.trim())}
        engineMode={forgeResult.engineMode}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main
        className="forge-main"
        style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
      >
        <PromptForgeBar
          promptValue={promptInput}
          onPromptChange={setPromptInput}
          onSubmitPrompt={(text) => runForge(text)}
          parsed={forgeResult.parsed}
          characterAnchor={characterAnchor}
          onImportCharacter={handleImportCharacter}
          onChangeAnchorRegion={handleChangeAnchorRegion}
          onRetryAnchor={handleRetryAnchor}
          onDetachCharacter={handleDetachCharacter}
          onOverrideRace={(raceId) => handleOverride({ raceId })}
          onOverrideGender={(gender) => handleOverride({ gender })}
          onOverrideClass={(classId) => handleOverride({ classId })}
          onOverrideTheme={(primaryTheme: WowTheme) => handleOverride({ primaryTheme })}
          onToggleLegacy={(includeLegacyIfEarned) =>
            handleOverride({ includeLegacyIfEarned })
          }
          isEnhancingAi={isEnhancingAi}
        />

        {statusNotice && (
          <div className="status-banner" role="status">
            {statusNotice}
          </div>
        )}

        <ApproachTabs
          approaches={forgeResult.approaches}
          activeApproachId={activeApproach.id}
          onSelectApproach={(id) => {
            setActiveApproachId(id);
            setSelectedSlot('shoulder');
          }}
        />

        <div className="workspace-grid">
          <div className="workspace-left">
            <DressingRoomCanvas
              race={forgeResult.parsed.race}
              gender={forgeResult.parsed.gender}
              theme={forgeResult.parsed.primaryTheme}
              slots={displayApproach.slots}
              selectedSlot={selectedSlot}
              onSelectSlot={(slot) => setSelectedSlot(slot)}
              hideHead={hideHead}
              onToggleHideHead={() => setHideHead((v) => !v)}
              hideBack={hideBack}
              onToggleHideBack={() => setHideBack((v) => !v)}
              conceptTitle={displayApproach.conceptName}
            />

            <WowheadExportPanel
              approach={displayApproach}
              hideHead={hideHead}
              hideBack={hideBack}
            />
          </div>

          <OutfitInspector
            approach={displayApproach}
            selectedSlot={selectedSlot}
            onSelectSlot={setSelectedSlot}
            onSwapSlotItem={handleSwapSlotItem}
            hideHead={hideHead}
            hideBack={hideBack}
          />
        </div>
      </main>

      <GeminiSettingsModal
        open={settingsOpen}
        currentKey={geminiKey}
        onSaveKey={handleSaveGeminiKey}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}

export default App;
