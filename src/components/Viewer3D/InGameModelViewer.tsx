import jQuery from 'jquery';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  User,
} from 'lucide-react';
import { getItemById } from '../../data/itemCatalog';
import { THEME_PALETTES } from '../../data/wowMetadata';
import {
  ensureWHCompatibilityGuard,
  ensureZamModelViewerLoaded,
  getChrModelId,
  getDefaultCharCustomization,
  type ZamModelViewerInstance,
} from '../../engine/wowheadRuntime';
import type {
  CharacterPosture,
  EquipSlot,
  RaceInfo,
  ResolvedCharacterProfile,
  SlotAssignment,
  WowTheme,
} from '../../types/transmog';

export type ViewerPreviewMode = 'forged' | 'current' | 'armory' | 'base';

interface InGameModelViewerProps {
  race: RaceInfo;
  gender: 0 | 1;
  posture: CharacterPosture;
  theme?: WowTheme;
  slots: Record<EquipSlot, SlotAssignment>;
  hideHead: boolean;
  onToggleHideHead: () => void;
  hideBack: boolean;
  onToggleHideBack: () => void;
  hiddenSlots: EquipSlot[];
  onToggleHiddenSlot: (slot: EquipSlot) => void;
  conceptTitle: string;
  wowheadUrl: string;
  resolvedCharacter?: ResolvedCharacterProfile;
  preferredViewMode?: ViewerPreviewMode;
  viewModeNonce?: number;
  captureRef?: React.MutableRefObject<(() => Promise<string | null>) | null>;
}

const ANIMATION_OPTIONS = [
  { id: 'Stand', label: 'Stand' },
  { id: 'Ready1H', label: 'Ready 1H' },
  { id: 'Ready2H', label: 'Ready 2H' },
  { id: 'SpellCastDirected', label: 'Cast Spell' },
  { id: 'Attack1H', label: 'Attack' },
  { id: 'Walk', label: 'Walk' },
  { id: 'EmoteRoar', label: 'Roar' },
] as const;

type WowAnimationName = (typeof ANIMATION_OPTIONS)[number]['id'];

const FALLBACK_INV_BY_SLOT: Record<EquipSlot, number> = {
  head: 1,
  shoulder: 3,
  back: 16,
  chest: 5,
  shirt: 4,
  tabard: 19,
  wrist: 9,
  hands: 10,
  waist: 6,
  legs: 7,
  feet: 8,
  mainHand: 21,
  offHand: 14,
};

function applyPostureCustomization(
  options: { optionId: number; choiceId: number }[],
  raceId: number,
  gender: 0 | 1,
  posture: CharacterPosture
): { optionId: number; choiceId: number }[] {
  // Male Orc (raceId=2, gender=0): option 24 (439=Upright, 438=Hunched)
  // Male Mag'har Orc (raceId=36, gender=0): option 353 (3427=Upright, 3426=Hunched)
  if (gender !== 0) return options;
  let targetOptionId: number | null = null;
  let targetChoiceId: number | null = null;
  if (raceId === 2) {
    targetOptionId = 24;
    targetChoiceId = posture === 'upright' ? 439 : 438;
  } else if (raceId === 36) {
    targetOptionId = 353;
    targetChoiceId = posture === 'upright' ? 3427 : 3426;
  }
  if (targetOptionId === null || targetChoiceId === null) return options;

  const filtered = options.filter((o) => o.optionId !== targetOptionId);
  return [...filtered, { optionId: targetOptionId, choiceId: targetChoiceId }];
}

export function InGameModelViewer({
  race,
  gender,
  posture,
  theme,
  slots,
  hideHead,
  onToggleHideHead,
  hideBack,
  onToggleHideBack,
  hiddenSlots,
  onToggleHiddenSlot,
  conceptTitle,
  wowheadUrl,
  resolvedCharacter,
  preferredViewMode,
  viewModeNonce,
  captureRef,
}: InGameModelViewerProps) {
  const stageMountRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<ZamModelViewerInstance | null>(null);

  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = () =>
      new Promise<string | null>((resolve) => {
        const canvas = stageMountRef.current?.querySelector('canvas');
        if (!canvas) {
          resolve(null);
          return;
        }
        // Wait for ZamModelViewer's active rAF draw cycle so the WebGL buffer is fresh
        // without ever forcing preserveDrawingBuffer: true (which corrupts ZamModelViewer's depth buffer).
        window.requestAnimationFrame(() => {
          try {
            const renderer = viewerRef.current?.renderer as
              | { draw?: () => void; render?: () => void }
              | undefined;
            if (typeof renderer?.draw === 'function') renderer.draw();
            else if (typeof renderer?.render === 'function') renderer.render();
          } catch {
            // Non-fatal; canvas already rendered in this rAF tick
          }
          try {
            resolve(canvas.toDataURL('image/jpeg', 0.88));
          } catch {
            resolve(null);
          }
        });
      });
    return () => {
      captureRef.current = null;
    };
  }, [captureRef]);

  const [animation, setAnimation] = useState<WowAnimationName>('Stand');
  const [localViewOverride, setLocalViewOverride] = useState<{
    nonce: number;
    mode: ViewerPreviewMode;
  } | null>(null);
  const [viewerStatus, setViewerStatus] = useState<
    'loading' | 'ready' | 'static-fallback' | 'error'
  >('loading');
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

  const currentNonce = viewModeNonce ?? 0;
  const viewMode: ViewerPreviewMode =
    localViewOverride && localViewOverride.nonce === currentNonce
      ? localViewOverride.mode
      : (preferredViewMode ?? 'forged');

  const setViewMode = (nextMode: ViewerPreviewMode) => {
    setLocalViewOverride({ nonce: currentNonce, mode: nextMode });
  };

  const hasEquippedArmoryGear = Boolean(
    resolvedCharacter?.equippedItems && Object.keys(resolvedCharacter.equippedItems).length > 0
  );
  const hasOfficialRender = Boolean(resolvedCharacter?.renderUrl);

  const effectiveViewMode: ViewerPreviewMode =
    viewMode === 'armory' && !hasOfficialRender
      ? hasEquippedArmoryGear
        ? 'current'
        : 'forged'
      : viewMode === 'current' && !hasEquippedArmoryGear
        ? 'base'
        : viewMode;

  const palette = theme ? THEME_PALETTES[theme] : null;
  const chrModelId = getChrModelId(race.id, gender);

  // Build exact [inventoryType, displayId] pairs from verified Blizzard DB2 Display IDs
  const modelItems = useMemo<[number, number][]>(() => {
    if (effectiveViewMode === 'base' || effectiveViewMode === 'armory') {
      return [];
    }

    const hiddenSet = new Set<EquipSlot>(hiddenSlots);
    if (hideHead) hiddenSet.add('head');
    if (hideBack) hiddenSet.add('back');

    const order: EquipSlot[] = [
      'head',
      'shoulder',
      'back',
      'chest',
      'shirt',
      'tabard',
      'wrist',
      'hands',
      'waist',
      'legs',
      'feet',
      'mainHand',
      'offHand',
    ];
    const pairs: [number, number][] = [];

    if (effectiveViewMode === 'current' && resolvedCharacter?.equippedItems) {
      const armoryHidden = new Set<EquipSlot>(resolvedCharacter.hiddenArmorySlots ?? []);
      for (const slot of order) {
        if (armoryHidden.has(slot)) continue;
        const eq = resolvedCharacter.equippedItems[slot];
        if (!eq) continue;
        const dbItem = getItemById(eq.itemId);
        const displayId = eq.displayId ?? dbItem?.displayId;
        if (!displayId) continue;
        let invType =
          eq.inventoryType ??
          dbItem?.inventoryType ??
          (slot === 'chest' && dbItem?.visual.isRobe ? 20 : FALLBACK_INV_BY_SLOT[slot]);
        if (slot === 'offHand' && (invType === 13 || invType === 21)) {
          invType = 22;
        }
        pairs.push([invType, displayId]);
      }
      return pairs;
    }

    const seenArmorInv = new Set<number>();
    for (const slot of order) {
      if (hiddenSet.has(slot)) continue;
      const entry = slots[slot];
      if (!entry?.item?.displayId) continue;

      let invType =
        entry.item.inventoryType ??
        (slot === 'chest' && entry.item.visual.isRobe ? 20 : FALLBACK_INV_BY_SLOT[slot]);
      if (slot === 'offHand' && (invType === 13 || invType === 21)) {
        invType = 22;
      }
      // Never allow duplicate armor inventoryTypes (e.g., two waist=6 belts) in ZamModelViewer
      const isWeaponSlot = slot === 'mainHand' || slot === 'offHand';
      if (!isWeaponSlot) {
        if (seenArmorInv.has(invType)) continue;
        seenArmorInv.add(invType);
      }
      pairs.push([invType, entry.item.displayId]);
    }
    return pairs;
  }, [slots, hideHead, hideBack, hiddenSlots, effectiveViewMode, resolvedCharacter]);

  const itemsSignature = useMemo(
    () => `${effectiveViewMode}|` + modelItems.map(([inv, did]) => `${inv}:${did}`).join(','),
    [effectiveViewMode, modelItems]
  );

  useEffect(() => {
    let cancelled = false;
    const mountEl = stageMountRef.current;

    async function mountViewer() {
      setViewerStatus('loading');
      setErrorDetail(null);

      // Tear down any previous WebGL viewer cleanly
      if (viewerRef.current) {
        try {
          viewerRef.current.destroy();
        } catch {
          // Ignore teardown errors
        }
        viewerRef.current = null;
      }
      if (mountEl) {
        mountEl.replaceChildren();
      }

      const loaded = await ensureZamModelViewerLoaded();
      if (cancelled) return;

      if (!loaded || typeof window.ZamModelViewer !== 'function') {
        setViewerStatus('static-fallback');
        return;
      }

      if (effectiveViewMode === 'armory') {
        setViewerStatus('ready');
        return;
      }

      const rawDefaultOptions = await getDefaultCharCustomization(chrModelId);
      const mergedOptions = (() => {
        const realOpts = resolvedCharacter?.appearanceCustomizations;
        if (!realOpts || realOpts.length === 0) return rawDefaultOptions;
        if (resolvedCharacter.raceId !== race.id || resolvedCharacter.gender !== gender) {
          return rawDefaultOptions;
        }
        const byId = new Map(rawDefaultOptions.map((o) => [o.optionId, o.choiceId]));
        for (const opt of realOpts) {
          if (byId.has(opt.optionId)) {
            byId.set(opt.optionId, opt.choiceId);
          }
        }
        return Array.from(byId.entries()).map(([optionId, choiceId]) => ({
          optionId,
          choiceId,
        }));
      })();
      const customOptions = applyPostureCustomization(
        mergedOptions,
        race.id,
        gender,
        posture
      );
      if (cancelled || !mountEl) return;

      // Warm the proxy's cache serially so the viewer's parallel metadata burst is served locally.
      try {
        await fetch('/api/modelviewer-prewarm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: modelItems }),
          signal: AbortSignal.timeout(20000),
        });
      } catch {
        // Non-fatal: the viewer will fetch directly through the proxy
      }
      if (cancelled || !mountEl) return;

      try {
        ensureWHCompatibilityGuard();
        // Always mount into a brand-new child host element so no stale canvas or jQuery state lingers
        const host = document.createElement('div');
        host.style.width = '100%';
        host.style.height = '100%';
        mountEl.replaceChildren(host);

        const rect = mountEl.getBoundingClientRect();
        const width = Math.max(320, Math.round(rect.width || 560));
        const height = Math.max(420, Math.round(rect.height || 520));

        // Deep-copy items so ZamModelViewer cannot mutate our React memoized tuples
        const freshItems: [number, number][] = modelItems.map(([inv, did]) => [inv, did]);

        const viewer = new window.ZamModelViewer({
          type: 2, // ZamModelViewer.WOW
          contentPath: '/api/modelviewer/',
          container: jQuery(host),
          aspect: width / height,
          hd: true,
          models: {
            id: chrModelId,
            type: 16, // Character model
          },
          charCustomization: {
            options: customOptions,
            sheathMain: -1,
            sheathOff: -1,
          },
          items: freshItems,
        });

        viewerRef.current = viewer;
        setViewerStatus('ready');

        // Apply selected animation once the actor finishes loading
        if (animation !== 'Stand') {
          window.setTimeout(() => {
            if (!cancelled && viewerRef.current === viewer) {
              try {
                viewer.method('setAnimation', animation);
              } catch {
                // Ignore if actor still streaming
              }
            }
          }, 900);
        }
      } catch (err) {
        setErrorDetail(
          err instanceof Error ? err.message : 'Unable to initialize WebGL2 WoW model viewer'
        );
        setViewerStatus('error');
      }
    }

    mountViewer();

    return () => {
      cancelled = true;
      if (viewerRef.current) {
        try {
          viewerRef.current.destroy();
        } catch {
          // Ignore cleanup errors
        }
        viewerRef.current = null;
      }
      if (mountEl) {
        mountEl.replaceChildren();
      }
    };
    // Intentionally omit `animation` so switching animations never reloads meshes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chrModelId, itemsSignature, posture, effectiveViewMode, resetNonce, resolvedCharacter?.appearanceCustomizations]);

  const handleChangeAnimation = (nextAnim: WowAnimationName) => {
    setAnimation(nextAnim);
    if (viewerRef.current) {
      try {
        viewerRef.current.method('setAnimation', nextAnim);
      } catch {
        // Ignore if actor still initializing
      }
    }
  };

  return (
    <section className="sandbox-shell" aria-label="In-Game 3D Character Dressing Room">
      {/* Top Bar */}
      <div className="sandbox-header">
        <div className="sandbox-header__title">
          <span className="sandbox-eyebrow">IN-GAME 3D DRESSING ROOM</span>
          <h2 className="sandbox-heading">
            {effectiveViewMode === 'current' && resolvedCharacter
              ? `${resolvedCharacter.name} — Current In-Game Gear`
              : effectiveViewMode === 'armory' && resolvedCharacter
                ? `${resolvedCharacter.name} — Official Blizzard Armory Render`
                : conceptTitle}
          </h2>
        </div>
        <div className="sandbox-header__badges">
          {palette && (
            <span className="meta-chip" style={{ borderColor: palette.accentHex }}>
              <Sparkles size={13} />
              {palette.label}
            </span>
          )}
          <span className="meta-chip">
            {race.name} · {gender === 0 ? 'Male' : 'Female'}
            {gender === 0 && (race.id === 2 || race.id === 36)
              ? ` · ${posture === 'upright' ? 'Upright' : 'Hunched'}`
              : ''}
          </span>
          {effectiveViewMode !== 'armory' && (
            <span className="meta-chip">
              {modelItems.length} 3D Models
            </span>
          )}
        </div>
      </div>

      {/* Real Blizzard In-Game 3D Model Viewport */}
      <div className="sandbox-viewport sandbox-viewport--ingame">
        {effectiveViewMode === 'armory' && resolvedCharacter?.renderUrl ? (
          <div className="armory-render-stage">
            <img
              src={resolvedCharacter.renderUrl}
              alt={`${resolvedCharacter.name} official Blizzard Armory render`}
              className="armory-render-stage__img"
            />
            <div className="sandbox-hint">
              <span>Official Blizzard Armory Snapshot · Exact face, hair, posture, enchants &amp; active transmog</span>
            </div>
          </div>
        ) : (
          <div
            ref={stageMountRef}
            id="wow-ingame-model-mount"
            className="ingame-model-mount"
            aria-label="Interactive World of Warcraft 3D Character Model"
          />
        )}

        {effectiveViewMode !== 'armory' && viewerStatus === 'loading' && (
          <div className="ingame-overlay">
            <Loader2 size={24} className="spin-icon" />
            <span>Loading Blizzard M2 character &amp; {modelItems.length} armor models…</span>
          </div>
        )}

        {effectiveViewMode !== 'armory' && viewerStatus === 'static-fallback' && (
          <div className="ingame-fallback">
            {resolvedCharacter?.thumbnailUrl && (
              <img
                src={resolvedCharacter.thumbnailUrl}
                alt={resolvedCharacter.name}
                className="ingame-fallback__avatar"
              />
            )}
            <h3>Live In-App 3D Requires the Forge Backend Server</h3>
            <p>
              This static preview cannot proxy Blizzard M2 binary assets directly from the browser
              due to CORS. Open the fully populated, exact race/gender build directly in Wowhead’s
              3D Dressing Room below—or run <code>npm run dev:full</code> / Docker for live in-app
              3D rendering.
            </p>
            <a
              href={wowheadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-wowhead"
            >
              <ExternalLink size={15} />
              <span>Open Live 3D Character in Wowhead</span>
            </a>
          </div>
        )}

        {effectiveViewMode !== 'armory' && viewerStatus === 'error' && (
          <div className="ingame-fallback">
            <AlertCircle size={24} />
            <h3>3D Renderer Unavailable</h3>
            <p>{errorDetail ?? 'WebGL2 could not initialize on this device.'}</p>
            <a
              href={wowheadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-wowhead"
            >
              <ExternalLink size={15} />
              <span>Inspect in Wowhead 3D Dressing Room</span>
            </a>
          </div>
        )}

        {effectiveViewMode !== 'armory' && viewerStatus === 'ready' && (
          <div className="sandbox-hint">
            <span>Left-drag to rotate · Right-drag to pan · Scroll to zoom</span>
          </div>
        )}
      </div>

      {/* Controls Bar: View Mode + Real WoW Animations + Slot Visibility */}
      <div className="sandbox-controls">
        <div className="control-group">
          <span className="control-group__label">
            <User size={11} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
            View
          </span>
          <div className="segmented segmented-row--wrap" role="group" aria-label="Character Preview Mode">
            <button
              id="btn-view-forged"
              type="button"
              className={`seg-btn ${effectiveViewMode === 'forged' ? 'seg-btn--active' : ''}`}
              onClick={() => setViewMode('forged')}
            >
              Forged Outfit
            </button>
            {hasEquippedArmoryGear && (
              <button
                id="btn-view-current"
                type="button"
                className={`seg-btn ${effectiveViewMode === 'current' ? 'seg-btn--active' : ''}`}
                onClick={() => setViewMode('current')}
                title="View the character's currently equipped / transmogged 3D gear"
              >
                Current Equipped ({resolvedCharacter?.name})
              </button>
            )}
            {hasOfficialRender && (
              <button
                id="btn-view-armory"
                type="button"
                className={`seg-btn ${effectiveViewMode === 'armory' ? 'seg-btn--active' : ''}`}
                onClick={() => setViewMode('armory')}
                title="Official Blizzard Armory full-body snapshot"
              >
                Armory Render
              </button>
            )}
            <button
              id="btn-view-base"
              type="button"
              className={`seg-btn ${effectiveViewMode === 'base' ? 'seg-btn--active' : ''}`}
              onClick={() => setViewMode('base')}
              title="View the default unarmored character model right now"
            >
              Base / Default Model
            </button>
          </div>
        </div>

        <div className="control-group">
          <span className="control-group__label">
            <Play size={11} style={{ verticalAlign: '-1px', marginRight: '4px' }} />
            Pose
          </span>
          <div className="segmented segmented-row--wrap">
            {ANIMATION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${animation === opt.id ? 'seg-btn--active' : ''}`}
                onClick={() => handleChangeAnimation(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-group">
          <span className="control-group__label">Slots</span>
          <div className="toggle-row">
            <button
              type="button"
              className={`mini-toggle ${!hideHead ? 'mini-toggle--on' : ''}`}
              onClick={onToggleHideHead}
              title="Hide/Show Helm in both 3D preview and Wowhead URL"
            >
              {hideHead ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{hideHead ? 'Helm Hidden' : 'Show Helm'}</span>
            </button>

            <button
              id="btn-toggle-hide-shoulder"
              type="button"
              className={`mini-toggle ${!hiddenSlots.includes('shoulder') ? 'mini-toggle--on' : ''}`}
              onClick={() => onToggleHiddenSlot('shoulder')}
              title="Hide/Show Shoulders in both 3D preview and Wowhead URL"
            >
              {hiddenSlots.includes('shoulder') ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{hiddenSlots.includes('shoulder') ? 'Shoulders Hidden' : 'Show Shoulders'}</span>
            </button>

            <button
              type="button"
              className={`mini-toggle ${!hideBack ? 'mini-toggle--on' : ''}`}
              onClick={onToggleHideBack}
              title="Hide/Show Cloak in both 3D preview and Wowhead URL"
            >
              {hideBack ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{hideBack ? 'Cloak Hidden' : 'Show Cloak'}</span>
            </button>

            <button
              type="button"
              className="mini-toggle"
              onClick={() => {
                setAnimation('Stand');
                setResetNonce((n) => n + 1);
              }}
              title="Reset 3D camera angle and animation"
            >
              <RotateCcw size={13} />
              <span>Reset View</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
