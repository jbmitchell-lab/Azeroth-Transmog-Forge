import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApproachTabs } from './components/ApproachTabs';
import { ForgeHeader } from './components/ForgeHeader';
import { GeminiSettingsModal } from './components/GeminiSettingsModal';
import { LegionArtifactPickerModal } from './components/LegionArtifactPickerModal';
import { OutfitInspector } from './components/OutfitInspector';
import { PromptForgeBar } from './components/PromptForgeBar';
import {
  InGameModelViewer,
  type ViewerPreviewMode,
} from './components/Viewer3D/InGameModelViewer';
import { WowheadExportPanel } from './components/WowheadExportPanel';
import { getCatalogSize, getItemById, loadExpandedDb2Catalog } from './data/itemCatalog';
import {
  applyLegionArtifactToProfile,
  buildLegionArtifactTransmogItems,
  findLegionArtifactSelection,
  getLegionArtifactsForClass,
  loadCharacterArtifact,
  saveCharacterArtifact,
  type LegionArtifactEntry,
  type LegionArtifactSet,
  type LegionArtifactTint,
  type SavedCharacterArtifactSelection,
} from './data/legionArtifactStore';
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
  requestVisualPolish,
  saveGeminiKey,
  sendFeedbackSignal,
} from './engine/geminiBridge';
import {
  extractCharacterReference,
  parseTransmogPrompt,
  type PromptOverrides,
} from './engine/queryParser';
import {
  ensureWowheadTooltipsScript,
  getBackendCapabilities,
} from './engine/wowheadRuntime';
import type {
  ApproachType,
  CharacterAnchorState,
  CharacterPosture,
  CharacterReference,
  EquipSlot,
  ForgeResult,
  ForgeQualityMode,
  ResolvedCharacterProfile,
  TransmogItem,
  WowRegion,
} from './types/transmog';

const INITIAL_BOOTSTRAP_PROMPT =
  'dark iron elemental shaman stormcaller';

const ACTIVE_CHARACTER_STORAGE_KEY = 'azeroth_forge_active_character';

function loadActiveCharacterRef(): CharacterReference | null {
  try {
    const raw = localStorage.getItem(ACTIVE_CHARACTER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CharacterReference>;
    if (
      typeof parsed?.name === 'string' &&
      parsed.name.trim() &&
      typeof parsed?.realmSlug === 'string' &&
      parsed.realmSlug.trim() &&
      (parsed.region === 'us' || parsed.region === 'eu' || parsed.region === 'kr' || parsed.region === 'tw')
    ) {
      return {
        name: parsed.name.trim(),
        realmName: parsed.realmName || parsed.realmSlug,
        realmSlug: parsed.realmSlug.trim(),
        region: parsed.region,
        matchedPhrase: parsed.matchedPhrase || `${parsed.name.trim()} on ${parsed.realmName || parsed.realmSlug}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveActiveCharacterRef(ref: CharacterReference | null): void {
  try {
    if (ref) {
      localStorage.setItem(ACTIVE_CHARACTER_STORAGE_KEY, JSON.stringify(ref));
    } else {
      localStorage.removeItem(ACTIVE_CHARACTER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function App() {
  const [promptInput, setPromptInput] = useState('');
  const [forgeResult, setForgeResult] = useState<ForgeResult>(() => {
    const initialParsed = parseTransmogPrompt(INITIAL_BOOTSTRAP_PROMPT);
    return forgeTransmogOptions(initialParsed);
  });
  const [catalogSize, setCatalogSize] = useState<number>(() => getCatalogSize());
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);

  const [characterAnchor, setCharacterAnchor] = useState<CharacterAnchorState>({
    status: 'idle',
  });
  const [activeApproachId, setActiveApproachId] =
    useState<ApproachType>('mixed-custom');
  const [activeVariantByApproach, setActiveVariantByApproach] = useState<
    Record<ApproachType, number>
  >({
    'mixed-custom': 0,
    'curated-hybrid': 0,
    'iconic-tier': 0,
  });
  const [selectedSlot, setSelectedSlot] = useState<EquipSlot | null>('shoulder');
  const [hideHead, setHideHead] = useState(false);
  const [hideBack, setHideBack] = useState(false);
  const [hiddenSlots, setHiddenSlots] = useState<EquipSlot[]>([]);
  const [lockedSlots, setLockedSlots] = useState<Partial<Record<EquipSlot, number>>>({});
  const [posture, setPosture] = useState<CharacterPosture>('upright');
  const [preferredViewMode, setPreferredViewMode] = useState<ViewerPreviewMode>('base');
  const [viewModeNonce, setViewModeNonce] = useState(0);
  const [hasForgedOutfit, setHasForgedOutfit] = useState(false);
  const [lastTweakNote, setLastTweakNote] = useState<string | null>(null);

  const handleToggleHiddenSlot = useCallback((slot: EquipSlot) => {
    setHiddenSlots((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot]
    );
    if (slot === 'head') setHideHead((v) => !v);
    if (slot === 'back') setHideBack((v) => !v);
  }, []);

  const handleToggleLockSlot = useCallback((slot: EquipSlot, itemId: number) => {
    setLockedSlots((prev) => {
      if (prev[slot] === itemId) {
        const next = { ...prev };
        delete next[slot];
        return next;
      }
      if (promptInputRef.current.trim()) {
        sendFeedbackSignal('pin-item', promptInputRef.current, [itemId]);
      }
      return { ...prev, [slot]: itemId };
    });
  }, []);

  const handleClearLockedSlots = useCallback(() => {
    setLockedSlots({});
  }, []);

  const [geminiKey, setGeminiKey] = useState<string>(() => getSavedGeminiKey());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [artifactPickerOpen, setArtifactPickerOpen] = useState(false);
  const [activeArtifactSelection, setActiveArtifactSelection] =
    useState<SavedCharacterArtifactSelection | null>(null);
  const [isEnhancingAi, setIsEnhancingAi] = useState(false);
  const [isForging, setIsForging] = useState(false);
  const [isPolishing, setIsPolishing] = useState(false);
  const [qualityMode, setQualityMode] = useState<ForgeQualityMode>('fast');
  const pendingDeepReview = useRef(false);
  const [lastForgedPrompt, setLastForgedPrompt] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const armoryAbortRef = useRef<AbortController | null>(null);
  const rawArmoryProfileRef = useRef<ResolvedCharacterProfile | null>(null);
  const viewerCaptureRef = useRef<(() => Promise<string | null>) | null>(null);
  const seenPolishIdsRef = useRef<Partial<Record<EquipSlot, number[]>>>({});
  const restoredCharOnMountRef = useRef(false);
  const promptInputRef = useRef(promptInput);
  const parsedRef = useRef(forgeResult.parsed);

  useEffect(() => {
    parsedRef.current = forgeResult.parsed;
  }, [forgeResult.parsed]);

  useEffect(() => {
    promptInputRef.current = promptInput;
  }, [promptInput]);

  const activeCategory = useMemo(() => {
    const found = forgeResult.approaches.find((a) => a.id === activeApproachId);
    if (found && found.available) return found;
    return forgeResult.approaches[0];
  }, [forgeResult, activeApproachId]);

  const activeVariantIndex = useMemo(() => {
    const requested = activeVariantByApproach[activeCategory.id] ?? 0;
    const maxIdx = Math.max(0, (activeCategory.variants?.length ?? 1) - 1);
    return Math.min(requested, maxIdx);
  }, [activeCategory, activeVariantByApproach]);

  const activeApproach = useMemo(() => {
    if (activeCategory.variants && activeCategory.variants[activeVariantIndex]) {
      return activeCategory.variants[activeVariantIndex];
    }
    return activeCategory;
  }, [activeCategory, activeVariantIndex]);

  useEffect(() => {
    const pal = THEME_PALETTES[forgeResult.parsed.primaryTheme ?? 'iron'];
    document.documentElement.style.setProperty('--theme-accent', pal.accentHex);
  }, [forgeResult.parsed.primaryTheme]);

  // Hydrate the 6,100-item verified DB2 catalog, backend capabilities, and Wowhead tooltips on startup
  useEffect(() => {
    let active = true;

    ensureWowheadTooltipsScript();

    getBackendCapabilities().then((caps) => {
      if (active) {
        setServerGeminiConfigured(caps.serverGeminiConfigured);
      }
    });

    loadExpandedDb2Catalog().then((total) => {
      if (!active) return;
      setCatalogSize(total);
      // Refresh slot alternatives & DB2 picks for the current prompt once full catalog loads
      setForgeResult((prev) => {
        if (prev.engineMode === 'gemini-enhanced') {
          return { ...prev, catalogSize: total };
        }
        const refreshed = forgeTransmogOptions(prev.parsed);
        return { ...refreshed, catalogSize: total };
      });
    });

    return () => {
      active = false;
      armoryAbortRef.current?.abort();
    };
  }, []);

  const displayApproach = useMemo(
    () =>
      computeApproachMetricsAndUrls(
        activeApproach,
        forgeResult.parsed,
        hideHead,
        hideBack,
        hiddenSlots
      ),
    [activeApproach, forgeResult.parsed, hideHead, hideBack, hiddenSlots]
  );

  const synthesizeAndMaybeEnhance = useCallback(
    async (
      text: string,
      overrides?: PromptOverrides,
      resolvedProfile?: ResolvedCharacterProfile | null,
      keyOverride?: string
    ) => {
      const prevParsed = parsedRef.current;
      const mergedOverrides: PromptOverrides = {
        fallbackRaceId: prevParsed.race.id,
        fallbackGender: prevParsed.gender,
        fallbackClassId: prevParsed.wowClass.id,
        ...overrides,
      };
      const parsed = parseTransmogPrompt(text, mergedOverrides, resolvedProfile);

      // Sync all hidden slots (head, shoulder, back, chest, etc.) from the prompt
      const nextHidden = parsed.constraints.hiddenSlots ?? [];
      setHiddenSlots(nextHidden);
      setHideHead(parsed.constraints.hideHeadRequested || nextHidden.includes('head'));
      setHideBack(parsed.constraints.hideBackRequested || nextHidden.includes('back'));

      const baseResult = forgeTransmogOptions(parsed);
      setForgeResult(baseResult);
      const hasDescription = text.trim().length > 0;
      if (!hasDescription) {
        return;
      }

      setHasForgedOutfit(true);
      setLastForgedPrompt(text.trim());
      setSelectedSlot('shoulder');

      const nextActive = baseResult.approaches.find((a) => a.id === activeApproachId);
      if (!nextActive || !nextActive.available) {
        setActiveApproachId('mixed-custom');
      }

      const activeKey = keyOverride !== undefined ? keyOverride : geminiKey;
      if (activeKey.trim() || serverGeminiConfigured) {
        setIsEnhancingAi(true);
        try {
          const enhanced = await enhanceWithGemini(baseResult, activeKey, { qualityMode });
          pendingDeepReview.current = qualityMode === 'deep' && Boolean(enhanced.visualIntent);
          setForgeResult(enhanced);
          const aiHidden = enhanced.parsed.constraints.hiddenSlots ?? [];
          if (aiHidden.length > 0) setHiddenSlots(aiHidden);
          if (enhanced.parsed.constraints.hideHeadRequested || aiHidden.includes('head')) setHideHead(true);
          if (enhanced.parsed.constraints.hideBackRequested || aiHidden.includes('back')) setHideBack(true);
        } catch (err) {
          setStatusNotice(
            `Gemini AI Director skipped (${
              err instanceof Error ? err.message : 'network error'
            }). Displaying verified local DB2 Forge results.`
          );
        } finally {
          setIsEnhancingAi(false);
        }
      }
    },
    [activeApproachId, geminiKey, serverGeminiConfigured, qualityMode]
  );

  const resolveCharacterAnchor = useCallback(
    async (
      ref: CharacterReference,
      promptText: string,
      overrides?: PromptOverrides,
      showCurrentOnResolve = false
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
        saveActiveCharacterRef(ref);
        rawArmoryProfileRef.current = outcome.profile;
        const savedArt = loadCharacterArtifact(ref);
        setActiveArtifactSelection(savedArt);
        const effectiveProfile = applyLegionArtifactToProfile(outcome.profile, savedArt);
        setCharacterAnchor({
          status: 'resolved',
          reference: ref,
          profile: effectiveProfile,
        });
        if (showCurrentOnResolve) {
          setPreferredViewMode('current');
          setViewModeNonce((n) => n + 1);
        }
        await synthesizeAndMaybeEnhance(promptText, overrides, effectiveProfile);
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

  // Restore the last active character across browser refreshes
  useEffect(() => {
    if (restoredCharOnMountRef.current) return;
    restoredCharOnMountRef.current = true;
    const saved = loadActiveCharacterRef();
    if (!saved) return;
    const timer = window.setTimeout(() => {
      void resolveCharacterAnchor(saved, '', undefined, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [resolveCharacterAnchor]);

  const runForge = useCallback(
    async (
      text: string,
      overrides?: PromptOverrides,
      options?: { keyOverride?: string; forceGeneral?: boolean }
    ) => {
      setStatusNotice(null);
      setLastTweakNote(null);
      seenPolishIdsRef.current = {};
      setIsForging(true);
      setPreferredViewMode('forged');
      setViewModeNonce((n) => n + 1);

      if (/\b(hunched|slouched|stooped)\b/i.test(text)) {
        setPosture('hunched');
      } else if (/\b(upright|straight[\s-]?back)\b/i.test(text)) {
        setPosture('upright');
      }

      try {
        // Ensure expanded DB2 catalog has finished loading before synthesizing
        await loadExpandedDb2Catalog();
        // Yield briefly so the user sees immediate visual processing feedback
        await new Promise((r) => window.setTimeout(r, 160));

        if (options?.forceGeneral) {
          armoryAbortRef.current?.abort();
          setCharacterAnchor({ status: 'idle' });
          await synthesizeAndMaybeEnhance(text, overrides, null, options.keyOverride);
          return;
        }

        const extracted = extractCharacterReference(text, overrides?.region);
        if (extracted) {
          const ref = extracted.reference;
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

          await resolveCharacterAnchor(ref, text, overrides, false);
          return;
        }

        if (characterAnchor.status === 'resolved' && characterAnchor.profile) {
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

        if (characterAnchor.status !== 'idle') {
          setCharacterAnchor({ status: 'idle' });
        }
        await synthesizeAndMaybeEnhance(text, overrides, null, options?.keyOverride);
      } finally {
        setIsForging(false);
      }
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

      setLockedSlots({});
      if (!promptInputRef.current.trim()) {
        setHasForgedOutfit(false);
      }
      resolveCharacterAnchor(ref, promptInputRef.current, undefined, true);
    },
    [resolveCharacterAnchor]
  );

  const handleChangeAnchorRegion = useCallback(
    (newRegion: WowRegion) => {
      const baseRef = characterAnchor.reference;
      if (!baseRef) return;
      const updatedRef: CharacterReference = { ...baseRef, region: newRegion };
      resolveCharacterAnchor(updatedRef, promptInputRef.current, undefined, true);
    },
    [characterAnchor.reference, resolveCharacterAnchor]
  );

  const handleRetryAnchor = useCallback(() => {
    if (!characterAnchor.reference) return;
    resolveCharacterAnchor(characterAnchor.reference, promptInputRef.current, undefined, true);
  }, [characterAnchor.reference, resolveCharacterAnchor]);

  const handleDetachCharacter = useCallback(() => {
    armoryAbortRef.current?.abort();
    saveActiveCharacterRef(null);
    rawArmoryProfileRef.current = null;
    setActiveArtifactSelection(null);
    setCharacterAnchor({ status: 'idle' });
    synthesizeAndMaybeEnhance(promptInputRef.current, undefined, null);
  }, [synthesizeAndMaybeEnhance]);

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
          if (app.id !== activeCategory.id) return app;

          const applySwap = (target: typeof app) => {
            const prevSlot = target.slots[slot];
            const prevItem = prevSlot?.item;
            const nextAlts =
              prevSlot && prevItem
                ? [
                    prevItem,
                    ...prevSlot.alternatives.filter((a) => a.id !== newItem.id),
                  ].slice(0, 6)
                : [];

            const updatedSlots = {
              ...target.slots,
              [slot]: {
                slot,
                item: newItem,
                isAnchorPiece: false,
                rationale:
                  prevItem &&
                  (prevItem.source.category === 'legacy' || prevItem.isLowPolyWarning)
                    ? `Swapped from ${prevItem.name} to active modern high-poly alternative (${newItem.fidelityScore}/100 fidelity).`
                    : `Selected from ${newItem.source.sourceLabel} (${newItem.fidelityScore}/100 fidelity).`,
                alternatives: nextAlts,
              },
            };

            return computeApproachMetricsAndUrls(
              { ...target, slots: updatedSlots },
              prev.parsed,
              hideHead,
              hideBack,
              hiddenSlots
            );
          };

          if (app.variants && app.variants.length > 0) {
            const nextVariants = app.variants.map((v, idx) =>
              idx === activeVariantIndex ? applySwap(v) : v
            );
            const primary = nextVariants[0];
            return { ...primary, variants: nextVariants };
          }

          return applySwap(app);
        });

        return { ...prev, approaches: nextApproaches };
      });
    },
    [activeCategory.id, activeVariantIndex, hideHead, hideBack, hiddenSlots]
  );

  const handleSaveGeminiKey = (newKey: string) => {
    saveGeminiKey(newKey);
    setGeminiKey(newKey);
    if (newKey.trim() || serverGeminiConfigured) {
      runForge(promptInput, undefined, { keyOverride: newKey });
    } else {
      setForgeResult((prev) => ({
        ...prev,
        engineMode: 'grounded-local',
        approaches: prev.approaches.map((a) => ({ ...a, aiCommentary: undefined })),
      }));
    }
  };

  const activeClassId =
    characterAnchor.status === 'resolved' && characterAnchor.profile
      ? characterAnchor.profile.classId
      : forgeResult.parsed.wowClass.id;
  const activeClassName =
    characterAnchor.status === 'resolved' && characterAnchor.profile
      ? characterAnchor.profile.className
      : forgeResult.parsed.wowClass.name;
  const hasLegionArtifacts = useMemo(
    () => getLegionArtifactsForClass(activeClassId).length > 0,
    [activeClassId]
  );
  const resolvedActiveArtifact = useMemo(
    () => findLegionArtifactSelection(activeArtifactSelection),
    [activeArtifactSelection]
  );

  const handleSelectLegionArtifact = useCallback(
    (
      artifact: LegionArtifactEntry,
      set: LegionArtifactSet,
      tint: LegionArtifactTint,
      applyToForged: boolean
    ) => {
      const sel: SavedCharacterArtifactSelection = {
        artifactId: artifact.artifactId,
        setId: set.id,
        modifierId: tint.mod,
      };
      setActiveArtifactSelection(sel);

      if (
        characterAnchor.status === 'resolved' &&
        characterAnchor.reference &&
        rawArmoryProfileRef.current
      ) {
        saveCharacterArtifact(characterAnchor.reference, sel);
        const effectiveProfile = applyLegionArtifactToProfile(rawArmoryProfileRef.current, sel);
        setCharacterAnchor({
          status: 'resolved',
          reference: characterAnchor.reference,
          profile: effectiveProfile,
        });
        setForgeResult((prev) => ({
          ...prev,
          parsed: {
            ...prev.parsed,
            resolvedCharacter: effectiveProfile,
          },
        }));
      }

      if (applyToForged || characterAnchor.status !== 'resolved') {
        const { mainHand, offHand } = buildLegionArtifactTransmogItems(artifact, set, tint);
        handleSwapSlotItem('mainHand', mainHand);
        if (offHand) {
          handleSwapSlotItem('offHand', offHand);
        }
      }
    },
    [characterAnchor, handleSwapSlotItem]
  );

  const handleResetLegionArtifact = useCallback(() => {
    if (
      characterAnchor.status === 'resolved' &&
      characterAnchor.reference &&
      rawArmoryProfileRef.current
    ) {
      saveCharacterArtifact(characterAnchor.reference, null);
      setActiveArtifactSelection(null);
      const rawProfile = rawArmoryProfileRef.current;
      setCharacterAnchor({
        status: 'resolved',
        reference: characterAnchor.reference,
        profile: rawProfile,
      });
      setForgeResult((prev) => ({
        ...prev,
        parsed: {
          ...prev.parsed,
          resolvedCharacter: rawProfile,
        },
      }));
    }
  }, [characterAnchor]);

  async function runVisualPolish(tweakText?: string, capturedSnapshot?: string) {
              const snapshot = capturedSnapshot || await viewerCaptureRef.current?.();
              if (!snapshot) {
                setLastTweakNote(
                  'Wait for the 3D character to finish rendering before running Visual Polish.'
                );
                return;
              }
              const currentSlots: Partial<Record<EquipSlot, number>> = {};
              const nextSeen: Partial<Record<EquipSlot, number[]>> = {
                ...seenPolishIdsRef.current,
              };
              for (const [slotKey, assignment] of Object.entries(displayApproach.slots)) {
                const s = slotKey as EquipSlot;
                if (
                  assignment?.item?.id &&
                  !hiddenSlots.includes(s) &&
                  !(s === 'head' && hideHead) &&
                  !(s === 'back' && hideBack)
                ) {
                  currentSlots[s] = assignment.item.id;
                  const existing = nextSeen[s] ?? [];
                  if (!existing.includes(assignment.item.id)) {
                    nextSeen[s] = [...existing, assignment.item.id].slice(-18);
                  }
                }
              }
              seenPolishIdsRef.current = nextSeen;

              setIsPolishing(true);
              setStatusNotice(null);
              setLastTweakNote(
                tweakText
                  ? `Inspecting 3D render & searching full DB for "${tweakText}"…`
                  : 'Inspecting live 3D render & comparing fresh DB candidates side-by-side…'
              );
              try {
                const polish = await requestVisualPolish({
                  imageBase64: snapshot,
                  currentSlots,
                  lockedItems: lockedSlots,
                  prompt: forgeResult.parsed.rawPrompt,
                  refinementText: tweakText,
                  excludeIdsBySlot: nextSeen,
                  result: forgeResult,
                  apiKey: geminiKey,
                });

                const swaps = Object.entries(polish.replacements || {});
                if (swaps.length > 0) {
                  for (const [slotKey, rep] of swaps) {
                    const s = slotKey as EquipSlot;
                    if (rep?.id) {
                      const prevArr = seenPolishIdsRef.current[s] ?? [];
                      if (!prevArr.includes(rep.id)) {
                        seenPolishIdsRef.current[s] = [...prevArr, rep.id].slice(-18);
                      }
                    }
                  }
                  setForgeResult((prev) => {
                    const nextApproaches = prev.approaches.map((app) => {
                      if (app.id !== activeCategory.id) return app;

                      const applyPolish = (target: typeof app) => {
                        const updatedSlots = { ...target.slots };
                        for (const [slotKey, rep] of swaps) {
                          const s = slotKey as EquipSlot;
                          if (!rep?.id) continue;
                          const newItem = getItemById(rep.id);
                          if (!newItem) continue;
                          const prevSlot = updatedSlots[s];
                          const prevItem = prevSlot?.item;
                          const nextAlts =
                            prevSlot && prevItem
                              ? [
                                  prevItem,
                                  ...prevSlot.alternatives.filter((a) => a.id !== newItem.id),
                                ].slice(0, 6)
                              : [];
                          updatedSlots[s] = {
                            slot: s,
                            item: newItem,
                            isAnchorPiece: false,
                            rationale: rep.rationale,
                            alternatives: nextAlts,
                          };
                        }

                        return computeApproachMetricsAndUrls(
                          {
                            ...target,
                            slots: updatedSlots,
                            artDirectionBrief: target.artDirectionBrief
                              ? {
                                  ...target.artDirectionBrief,
                                  colorAudit: `Visual Polish (${swaps.length} swap${swaps.length === 1 ? '' : 's'}): ${polish.critique}`,
                                }
                              : undefined,
                          },
                          prev.parsed,
                          hideHead,
                          hideBack,
                          hiddenSlots
                        );
                      };

                      if (app.variants && app.variants.length > 0) {
                        const nextVariants = app.variants.map((v, idx) =>
                          idx === activeVariantIndex ? applyPolish(v) : v
                        );
                        return { ...nextVariants[0], variants: nextVariants };
                      }
                      return applyPolish(app);
                    });
                    return { ...prev, approaches: nextApproaches };
                  });
                  const badge = polish.sideBySideUsed ? 'Side-by-Side 3D Match' : 'Visual Polish';
                  setLastTweakNote(
                    `${badge} swapped ${swaps.length} slot${swaps.length === 1 ? '' : 's'} (${swaps.map(([s]) => s).join(', ')}): ${polish.critique}`
                  );
                } else {
                  setLastTweakNote(`Visual Polish check passed: ${polish.critique}`);
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'network error';
                setLastTweakNote(`Visual Polish skipped (${msg}).`);
                setStatusNotice(`Visual Polish skipped (${msg}).`);
              } finally {
                setIsPolishing(false);
              }
  }
  useEffect(() => {
    if (!pendingDeepReview.current) return;
    let cancelled = false;
    let timer: number;
    let attempts = 0;
    const review = async () => {
      if (cancelled || !pendingDeepReview.current) return;
      let snapshot: string | null | undefined;
      try { snapshot = await viewerCaptureRef.current?.(); } catch { snapshot = null; }
      if (cancelled) return;
      if (!snapshot && ++attempts < 12) { timer = window.setTimeout(review, 1000); return; }
      pendingDeepReview.current = false;
      if (snapshot) await runVisualPolish(undefined, snapshot);
      else setStatusNotice('Deep review skipped because the 3D preview was not ready.');
    };
    timer = window.setTimeout(review, 1800);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [forgeResult]);
  return (
    <div className="forge-app">
      <ForgeHeader
        hasGeminiKey={Boolean(geminiKey.trim())}
        serverGeminiConfigured={serverGeminiConfigured}
        engineMode={forgeResult.engineMode}
        catalogSize={catalogSize}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main
        className="forge-main"
        style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
      >
        <PromptForgeBar
          qualityMode={qualityMode}
          onQualityModeChange={setQualityMode}
          visualIntent={forgeResult.visualIntent}
          optimizationWarnings={forgeResult.optimizationWarnings}
          promptValue={promptInput}
          onPromptChange={setPromptInput}
          onSubmitPrompt={(text) => runForge(text)}
          parsed={forgeResult.parsed}
          posture={posture}
          onOverridePosture={setPosture}
          characterAnchor={characterAnchor}
          onImportCharacter={handleImportCharacter}
          onChangeAnchorRegion={handleChangeAnchorRegion}
          onRetryAnchor={handleRetryAnchor}
          onDetachCharacter={handleDetachCharacter}
          onOverrideRace={(raceId) => handleOverride({ raceId })}
          onOverrideGender={(gender) => handleOverride({ gender })}
          onOverrideClass={(classId) => handleOverride({ classId })}
          onToggleLegacy={(includeLegacyIfEarned) =>
            handleOverride({ includeLegacyIfEarned })
          }
          isEnhancingAi={isEnhancingAi}
          isForging={isForging}
          lastForgedPrompt={lastForgedPrompt}
          hasAiEnabled={Boolean(geminiKey.trim() || serverGeminiConfigured)}
          onOpenAiSettings={() => setSettingsOpen(true)}
          hasLegionArtifacts={hasLegionArtifacts}
          activeArtifactLabel={resolvedActiveArtifact?.set.name ?? null}
          activeArtifactSwatch={resolvedActiveArtifact?.tint.swatch ?? null}
          onOpenArtifactPicker={() => setArtifactPickerOpen(true)}
        />

        {statusNotice && (
          <div className="status-banner" role="status">
            {statusNotice}
          </div>
        )}

        <ApproachTabs
          approaches={forgeResult.approaches}
          activeApproachId={activeCategory.id}
          activeVariantIndex={activeVariantIndex}
          isEmpty={!hasForgedOutfit}
          onSelectApproach={(id) => {
            setActiveApproachId(id);
            setSelectedSlot('shoulder');
          }}
          onSelectVariant={(idx) => {
            setActiveVariantByApproach((prev) => ({
              ...prev,
              [activeCategory.id]: idx,
            }));
          }}
        />

        <div className="workspace-grid">
          <div className="workspace-left">
            <InGameModelViewer
              race={forgeResult.parsed.race}
              gender={forgeResult.parsed.gender}
              posture={posture}
              theme={forgeResult.parsed.primaryTheme}
              slots={displayApproach.slots}
              hideHead={hideHead}
              onToggleHideHead={() => handleToggleHiddenSlot('head')}
              hideBack={hideBack}
              onToggleHideBack={() => handleToggleHiddenSlot('back')}
              hiddenSlots={hiddenSlots}
              onToggleHiddenSlot={handleToggleHiddenSlot}
              conceptTitle={hasForgedOutfit ? displayApproach.conceptName : 'Character Preview'}
              wowheadUrl={displayApproach.wowheadUrl}
              resolvedCharacter={forgeResult.parsed.resolvedCharacter}
              preferredViewMode={preferredViewMode}
              viewModeNonce={viewModeNonce}
              captureRef={viewerCaptureRef}
            />

            {hasForgedOutfit && (
              <WowheadExportPanel
                approach={displayApproach}
                hideHead={hideHead}
                hideBack={hideBack}
                onExportSignal={(ev) => {
                  const ids = Object.values(displayApproach.slots)
                    .map((s) => s?.item?.id)
                    .filter((id): id is number => Boolean(id));
                  sendFeedbackSignal(ev, forgeResult.parsed.rawPrompt, ids);
                }}
              />
            )}
          </div>

          <OutfitInspector
            approach={displayApproach}
            parsed={forgeResult.parsed}
            constraints={forgeResult.parsed.constraints}
            selectedSlot={selectedSlot}
            onSelectSlot={setSelectedSlot}
            onSwapSlotItem={(slot, newItem) => {
              const prevId = displayApproach.slots[slot]?.item?.id;
              if (forgeResult.parsed.rawPrompt.trim()) {
                sendFeedbackSignal(
                  'manual-swap',
                  forgeResult.parsed.rawPrompt,
                  [newItem.id],
                  prevId
                );
              }
              handleSwapSlotItem(slot, newItem);
            }}
            hideHead={hideHead}
            hideBack={hideBack}
            hiddenSlots={hiddenSlots}
            lockedSlots={lockedSlots}
            onToggleLockSlot={handleToggleLockSlot}
            onClearLockedSlots={handleClearLockedSlots}
            hasForgedOutfit={hasForgedOutfit}
            lastTweakNote={lastTweakNote}
            onRateOutfit={(rating) => {
              const ids = Object.values(displayApproach.slots)
                .map((s) => s?.item?.id)
                .filter((id): id is number => Boolean(id));
              sendFeedbackSignal(
                rating === 'up' ? 'thumbs-up' : 'thumbs-down',
                forgeResult.parsed.rawPrompt,
                ids
              );
              setLastTweakNote(
                rating === 'up'
                  ? 'Saved positive feedback — Azeroth Lost & Found will favor these pieces for similar prompts.'
                  : 'Feedback noted — we will down-rank these picks on future similar prompts.'
              );
            }}
            onRefineOutfit={async (instruction) => {
              const activeKey = geminiKey;
              setPreferredViewMode('forged');
              setViewModeNonce((n) => n + 1);
              setLastTweakNote(`Applying refinement: "${instruction}"…`);
              if (!activeKey.trim() && !serverGeminiConfigured) {
                const combined = `${forgeResult.parsed.rawPrompt}. ${instruction}`.trim();
                await synthesizeAndMaybeEnhance(
                  combined,
                  undefined,
                  characterAnchor.profile ?? null
                );
                setLastTweakNote(`Rebuilt locally with "${instruction}".`);
                return;
              }
              const beforeIds: Record<string, number> = {};
              for (const [k, v] of Object.entries(displayApproach.slots)) {
                if (v?.item?.id) beforeIds[k] = v.item.id;
              }
              setIsEnhancingAi(true);
              setStatusNotice(null);
              try {
                const refined = await enhanceWithGemini(forgeResult, activeKey, {
                  lockedItems: lockedSlots,
                  refinementInstruction: instruction,
                });
                setForgeResult(refined);
                const aiHidden = refined.parsed.constraints.hiddenSlots ?? [];
                if (aiHidden.length > 0) setHiddenSlots(aiHidden);
                if (refined.parsed.constraints.hideHeadRequested || aiHidden.includes('head')) {
                  setHideHead(true);
                }
                if (refined.parsed.constraints.hideBackRequested || aiHidden.includes('back')) {
                  setHideBack(true);
                }
                const afterApp =
                  refined.approaches.find((a) => a.id === activeCategory.id) ??
                  refined.approaches[0];
                const changedSlots = Object.entries(afterApp?.slots || {})
                  .filter(([k, v]) => v?.item?.id && beforeIds[k] && v.item.id !== beforeIds[k])
                  .map(([k]) => k);
                setLastTweakNote(
                  changedSlots.length > 0
                    ? `Refined ${changedSlots.length} slot${changedSlots.length === 1 ? '' : 's'} (${changedSlots.join(', ')}) for "${instruction}".`
                    : `Applied "${instruction}" — all unlocked slots already matched or try Visual Polish to force fresh 3D swaps.`
                );
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'network error';
                setLastTweakNote(`Refinement skipped (${msg}).`);
                setStatusNotice(`Refinement skipped (${msg}).`);
              } finally {
                setIsEnhancingAi(false);
              }
            }}
            isRefining={isEnhancingAi || isForging}
            canVisualPolish={Boolean(geminiKey.trim() || serverGeminiConfigured)}
            isPolishing={isPolishing}
            onVisualPolish={runVisualPolish}
          />
        </div>
      </main>

      <GeminiSettingsModal
        open={settingsOpen}
        currentKey={geminiKey}
        serverGeminiConfigured={serverGeminiConfigured}
        catalogSize={catalogSize}
        onSaveKey={handleSaveGeminiKey}
        onClose={() => setSettingsOpen(false)}
      />

      <LegionArtifactPickerModal
        isOpen={artifactPickerOpen}
        onClose={() => setArtifactPickerOpen(false)}
        classId={activeClassId}
        className={activeClassName}
        activeSpecName={
          characterAnchor.status === 'resolved'
            ? characterAnchor.profile?.activeSpecName
            : undefined
        }
        characterLabel={
          characterAnchor.status === 'resolved' && characterAnchor.profile
            ? `${characterAnchor.profile.name} (${characterAnchor.profile.realmName})`
            : undefined
        }
        currentSelection={activeArtifactSelection}
        hasForgedOutfit={hasForgedOutfit}
        onSelectArtifact={handleSelectLegionArtifact}
        onResetArtifact={handleResetLegionArtifact}
      />
    </div>
  );
}

export default App;
