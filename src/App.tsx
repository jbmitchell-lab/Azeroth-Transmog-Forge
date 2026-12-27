import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApproachTabs } from './components/ApproachTabs';
import { ForgeHeader } from './components/ForgeHeader';
import { GeminiSettingsModal } from './components/GeminiSettingsModal';
import { OutfitInspector } from './components/OutfitInspector';
import { PromptForgeBar } from './components/PromptForgeBar';
import { DressingRoomCanvas } from './components/Sandbox3D/DressingRoomCanvas';
import { WowheadExportPanel } from './components/WowheadExportPanel';
import { THEME_PALETTES } from './data/wowMetadata';
import {
  computeApproachMetricsAndUrls,
  forgeTransmogOptions,
} from './engine/forgeEngine';
import {
  enhanceWithGemini,
  getSavedGeminiKey,
  saveGeminiKey,
} from './engine/geminiBridge';
import { parseTransmogPrompt } from './engine/queryParser';
import type {
  ApproachType,
  EquipSlot,
  ForgeResult,
  TransmogItem,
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
  const [activeApproachId, setActiveApproachId] =
    useState<ApproachType>('mixed-custom');
  const [selectedSlot, setSelectedSlot] = useState<EquipSlot | null>('shoulder');
  const [hideHead, setHideHead] = useState(false);
  const [hideBack, setHideBack] = useState(false);

  const [geminiKey, setGeminiKey] = useState<string>(() => getSavedGeminiKey());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isEnhancingAi, setIsEnhancingAi] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const activeApproach = useMemo(() => {
    const found = forgeResult.approaches.find((a) => a.id === activeApproachId);
    if (found && found.available) return found;
    return forgeResult.approaches[0];
  }, [forgeResult, activeApproachId]);

  // Sync subtle CSS theme accent with the active theme palette
  useEffect(() => {
    const pal = THEME_PALETTES[forgeResult.parsed.primaryTheme];
    document.documentElement.style.setProperty('--theme-accent', pal.accentHex);
  }, [forgeResult.parsed.primaryTheme]);

  // Recalculate Wowhead URLs & metrics when hideHead/hideBack toggles change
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

  const runForge = useCallback(
    async (
      text: string,
      overrides?: Parameters<typeof parseTransmogPrompt>[1],
      keyOverride?: string
    ) => {
      setStatusNotice(null);
      const parsed = parseTransmogPrompt(text, overrides);
      const baseResult = forgeTransmogOptions(parsed);
      setForgeResult(baseResult);
      setSelectedSlot('shoulder');

      // If current approach is Approach 3 and it became unavailable for the new prompt, fall back to Approach 1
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

  const handleOverride = useCallback(
    (patch: NonNullable<Parameters<typeof parseTransmogPrompt>[1]>) => {
      const current = forgeResult.parsed;
      runForge(promptInput, {
        raceId: patch.raceId ?? current.race.id,
        gender: patch.gender ?? current.gender,
        classId: patch.classId ?? current.wowClass.id,
        primaryTheme: patch.primaryTheme ?? current.primaryTheme,
        includeLegacyIfEarned:
          patch.includeLegacyIfEarned ?? current.includeLegacyIfEarned,
      });
    },
    [forgeResult.parsed, promptInput, runForge]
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
      runForge(promptInput, undefined, newKey);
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

      <main className="forge-main" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <PromptForgeBar
          promptValue={promptInput}
          onPromptChange={setPromptInput}
          onSubmitPrompt={(text) => runForge(text)}
          parsed={forgeResult.parsed}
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
