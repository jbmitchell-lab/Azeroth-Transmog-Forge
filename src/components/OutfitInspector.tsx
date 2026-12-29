import { type FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Database,
  ExternalLink,
  History,
  Info,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Unlock,
  Wand2,
  X,
} from 'lucide-react';
import { getItemById } from '../data/itemCatalog';
import { EXPANSION_META, SLOT_ORDER } from '../data/wowMetadata';
import { refreshWowheadTooltips } from '../engine/wowheadRuntime';
import { buildWowheadItemUrl } from '../engine/wowheadUrl';
import type {
  AvailabilityCategory,
  EquipSlot,
  ParsedPrompt,
  PromptConstraints,
  TransmogApproach,
  TransmogItem,
} from '../types/transmog';
import { SlotDatabasePicker } from './SlotDatabasePicker';

interface OutfitInspectorProps {
  approach: TransmogApproach;
  parsed: ParsedPrompt;
  constraints: PromptConstraints;
  selectedSlot: EquipSlot | null;
  onSelectSlot: (slot: EquipSlot | null) => void;
  onSwapSlotItem: (slot: EquipSlot, newItem: TransmogItem) => void;
  hideHead: boolean;
  hideBack: boolean;
  hiddenSlots: EquipSlot[];
  lockedSlots: Partial<Record<EquipSlot, number>>;
  onToggleLockSlot: (slot: EquipSlot, itemId: number) => void;
  onClearLockedSlots: () => void;
  onRefineOutfit: (instruction: string) => void;
  isRefining: boolean;
  onVisualPolish: (tweakText?: string) => void;
  isPolishing: boolean;
  canVisualPolish: boolean;
  autoPolishEnabled: boolean;
  onToggleAutoPolish: () => void;
  hasForgedOutfit?: boolean;
  onRateOutfit?: (rating: 'up' | 'down') => void;
  lastTweakNote?: string | null;
}

function AvailabilityBadge({ category }: { category: AvailabilityCategory }) {
  if (category === 'obtainable') {
    return (
      <span className="avail-pill avail-pill--obtainable">
        <ShieldCheck size={12} />
        Obtainable Now
      </span>
    );
  }
  if (category === 'seasonal') {
    return (
      <span className="avail-pill avail-pill--seasonal">
        <Clock size={12} />
        Seasonal / Limited
      </span>
    );
  }
  return (
    <span className="avail-pill avail-pill--legacy">
      <History size={12} />
      Legacy / Unobtainable
    </span>
  );
}

function ItemIconTile({ item }: { item: TransmogItem }) {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const itemKey = `${item.id}:${item.icon ?? ''}`;
  const iconUrl =
    item.icon && failedKey !== itemKey
      ? `https://wow.zamimg.com/images/wow/icons/large/${item.icon}.jpg`
      : null;

  if (iconUrl) {
    return (
      <div className="item-icon-tile">
        <img
          src={iconUrl}
          alt=""
          className="item-icon-tile__img"
          loading="lazy"
          onError={() => setFailedKey(itemKey)}
        />
      </div>
    );
  }

  return (
    <div
      className="item-swatch"
      style={{
        background: `linear-gradient(135deg, ${item.visual.primaryHex} 45%, ${item.visual.secondaryHex} 100%)`,
        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)',
      }}
    >
      <span
        className="item-swatch__core"
        style={{ backgroundColor: item.visual.emissiveHex }}
      />
    </div>
  );
}

function buildConstraintBadges(constraints: PromptConstraints): string[] {
  const badges: string[] = [];
  if (constraints.avoidRobeOrKilt) badges.push('No Robes / Kilts (Pants Only)');
  if (constraints.preferRobeOrKilt) badges.push('Robe / Kilt Silhouette');
  if (constraints.preferredWeaponSubtypes.length > 0) {
    badges.push(
      `Weapons: ${constraints.preferredWeaponSubtypes
        .map((w) => w.replace('1h-', '1H ').replace('2h-', '2H '))
        .join(', ')}`
    );
  }
  if (constraints.avoidWeaponSubtypes.length > 0) {
    badges.push(`Avoid: ${constraints.avoidWeaponSubtypes.join(', ')}`);
  }
  for (const s of constraints.hiddenSlots ?? []) {
    const label =
      s === 'head'
        ? 'Hide Helm'
        : s === 'shoulder'
          ? 'Hide Shoulders'
          : s === 'back'
            ? 'Hide Cloak'
            : `Hide ${s.charAt(0).toUpperCase() + s.slice(1)}`;
    if (!badges.includes(label)) badges.push(label);
  }
  if (constraints.obtainableOnly) badges.push('Obtainable Only');
  if (constraints.preferMinimalGlow) badges.push('Low-Glow / Grounded');
  if (constraints.colorKeywords.length > 0) {
    badges.push(`Palette: ${constraints.colorKeywords.join(', ')}`);
  }
  if (constraints.loreKeywords.length > 0) {
    badges.push(`Motifs: ${constraints.loreKeywords.join(', ')}`);
  }
  return badges;
}

export function OutfitInspector({
  approach,
  parsed,
  constraints,
  selectedSlot,
  onSelectSlot,
  onSwapSlotItem,
  hideHead,
  hideBack,
  hiddenSlots,
  lockedSlots,
  onToggleLockSlot,
  onClearLockedSlots,
  onRefineOutfit,
  isRefining,
  onVisualPolish,
  isPolishing,
  canVisualPolish,
  autoPolishEnabled,
  onToggleAutoPolish,
  hasForgedOutfit = true,
  onRateOutfit,
  lastTweakNote,
}: OutfitInspectorProps) {
  const [pickerSlot, setPickerSlot] = useState<{
    slot: EquipSlot;
    label: string;
    currentItemId: number;
  } | null>(null);
  const [refineText, setRefineText] = useState('');
  const [ratingByConcept, setRatingByConcept] = useState<Record<string, 'up' | 'down'>>({});
  const constraintBadges = buildConstraintBadges(constraints);
  const lockedCount = Object.keys(lockedSlots).length;
  const currentRating = ratingByConcept[`${approach.id}:${approach.conceptName}`] ?? null;

  const handleRefineSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = refineText.trim();
    if (!cleaned && lockedCount === 0) return;
    onRefineOutfit(cleaned || 'Rebuild all unlocked slots to match my pinned anchor pieces.');
  };

  // Refresh Wowhead hover tooltips whenever outfit items change
  useEffect(() => {
    if (!hasForgedOutfit) return;
    const id = window.setTimeout(() => refreshWowheadTooltips(), 120);
    return () => window.clearTimeout(id);
  }, [approach, hasForgedOutfit]);

  if (!hasForgedOutfit) {
    return (
      <section className="inspector-shell inspector-shell--empty" aria-label="Armor and Weapon Slot Ledger">
        <div className="concept-banner concept-banner--empty">
          <div className="concept-banner__head">
            <div>
              <span className="panel-eyebrow">Awaiting Transmog Description</span>
              <h2 className="concept-banner__title">Ready to Curate Paths 1–3</h2>
            </div>
          </div>
          <p className="concept-banner__summary">
            Enter a natural-language description in the prompt bar above (colors, mood, weapon
            style, or hidden slots) and click <strong>Discover Paths</strong> to populate{' '}
            <strong>Path 1 (Grounded &amp; Practical)</strong>,{' '}
            <strong>Path 2 (Heroic &amp; Iconic)</strong>, and{' '}
            <strong>Path 3 (Bold Twist / Set)</strong>.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="inspector-shell" aria-label="Armor and Weapon Slot Ledger">
      {/* Concept Summary Banner */}
      <div className="concept-banner">
        <div className="concept-banner__head">
          <div>
            <span className="panel-eyebrow">{approach.badge}</span>
            <h2 className="concept-banner__title">{approach.conceptName}</h2>
          </div>
          <div className="concept-banner__head-right">
            {approach.anchorSetName && (
              <span className="anchor-callout">
                Anchor: <strong>{approach.anchorSetName}</strong>
              </span>
            )}
            {onRateOutfit && (
              <div className="feedback-thumbs" role="group" aria-label="Rate this outfit">
                <button
                  type="button"
                  className={`thumb-btn ${currentRating === 'up' ? 'thumb-btn--up' : ''}`}
                  title="Great match — teach Azeroth Lost & Found to favor these pieces for similar prompts"
                  onClick={() => {
                    setRatingByConcept((prev) => ({
                      ...prev,
                      [`${approach.id}:${approach.conceptName}`]: 'up',
                    }));
                    onRateOutfit('up');
                  }}
                >
                  <ThumbsUp size={13} />
                </button>
                <button
                  type="button"
                  className={`thumb-btn ${currentRating === 'down' ? 'thumb-btn--down' : ''}`}
                  title="Not quite right — gently down-rank these picks for similar prompts"
                  onClick={() => {
                    setRatingByConcept((prev) => ({
                      ...prev,
                      [`${approach.id}:${approach.conceptName}`]: 'down',
                    }));
                    onRateOutfit('down');
                  }}
                >
                  <ThumbsDown size={13} />
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="concept-banner__summary">{approach.summary}</p>
        <p className="concept-banner__philosophy">{approach.designPhilosophy}</p>

        {(constraints.creativeBrief || constraintBadges.length > 0) && (
          <div className="brief-banner">
            <div className="brief-banner__head">
              <Compass size={14} />
              <strong>Prompt Comprehension &amp; Active Directives</strong>
            </div>
            {constraints.creativeBrief && (
              <p className="brief-banner__copy">{constraints.creativeBrief}</p>
            )}
            {constraintBadges.length > 0 && (
              <div className="brief-badges">
                {constraintBadges.map((b) => (
                  <span key={b} className="brief-badge">
                    {b}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {approach.historicalEnsembleNote && (
          <div className="ensemble-note">
            <Info size={15} />
            <div>
              <strong>Unified Full-Tier / Historical Ensemble Note:</strong>{' '}
              {approach.historicalEnsembleNote}
            </div>
          </div>
        )}

        {approach.artDirectionBrief && (
          <div className="art-brief-card">
            <div className="art-brief-card__title">
              <Sparkles size={13} />
              <strong>Art Direction Brief (Concept → Palette Lock)</strong>
            </div>
            <div className="art-brief-card__grid">
              <span><strong>Base:</strong> {approach.artDirectionBrief.baseColor}</span>
              <span><strong>Metal Trim:</strong> {approach.artDirectionBrief.metalTrim}</span>
              <span><strong>Accent / Glow:</strong> {approach.artDirectionBrief.accentGlow}</span>
              <span><strong>Materials:</strong> {approach.artDirectionBrief.materialFamily}</span>
            </div>
            {approach.artDirectionBrief.silhouette && (
              <p className="art-brief-card__line">
                <strong>Silhouette:</strong> {approach.artDirectionBrief.silhouette}
              </p>
            )}
            {approach.artDirectionBrief.colorAudit && (
              <p className="art-brief-card__line">
                <strong>Color &amp; Metal Audit:</strong> {approach.artDirectionBrief.colorAudit}
              </p>
            )}
          </div>
        )}

        {approach.aiCommentary && (
          <div className="ai-commentary">
            <Sparkles size={15} />
            <div>
              <strong>Gemini Art Director Critique:</strong> {approach.aiCommentary}
            </div>
          </div>
        )}

        {/* Conversational Refinement & Pinned-Slot Anchor Bar */}
        <form className="refine-bar" onSubmit={handleRefineSubmit}>
          <div className="refine-bar__head">
            <span className="refine-bar__label">
              <Wand2 size={13} />
              <strong>Refine Outfit</strong>
              {lockedCount > 0 ? (
                <span className="refine-bar__pin-count">
                  {lockedCount} slot{lockedCount > 1 ? 's' : ''} pinned as anchor
                </span>
              ) : (
                <span className="refine-bar__hint">
                  Pin any piece below to keep it, then tweak the rest
                </span>
              )}
            </span>
            {lockedCount > 0 && (
              <button
                type="button"
                className="refine-bar__clear"
                onClick={onClearLockedSlots}
                title="Unpin all locked slots"
              >
                <X size={12} />
                Clear Pins
              </button>
            )}
          </div>
          <div className="refine-bar__controls">
            <input
              type="text"
              className="refine-bar__input"
              value={refineText}
              onChange={(e) => setRefineText(e.target.value)}
              placeholder='e.g. "make the boots darker", "smaller shoulders", "swap weapon to a polearm"…'
              disabled={isRefining}
            />
            <button
              type="submit"
              className="btn-secondary refine-bar__submit"
              disabled={isRefining || isPolishing || (!refineText.trim() && lockedCount === 0)}
            >
              {isRefining ? <Loader2 size={13} className="spin-icon" /> : <Wand2 size={13} />}
              <span>{isRefining ? 'Refining…' : 'Refine'}</span>
            </button>
            <button
              type="button"
              className="btn-secondary refine-bar__polish"
              disabled={!canVisualPolish || isRefining || isPolishing}
              onClick={() => onVisualPolish(refineText.trim() || undefined)}
              title="Inspect the live 3D render with Gemini Vision, search the full DB for fresh pieces, and compare 3D thumbnails side-by-side"
            >
              {isPolishing ? <Loader2 size={13} className="spin-icon" /> : <Sparkles size={13} />}
              <span>{isPolishing ? 'Inspecting 3D…' : 'Visual Polish'}</span>
            </button>
            {canVisualPolish && (
              <button
                type="button"
                className={`refine-bar__autopolish ${autoPolishEnabled ? 'refine-bar__autopolish--on' : ''}`}
                onClick={onToggleAutoPolish}
                title="Automatically run 1 live 3D Visual Polish pass after each Forge finishes rendering"
                aria-pressed={autoPolishEnabled}
              >
                <span>Auto-Polish: {autoPolishEnabled ? 'ON' : 'OFF'}</span>
              </button>
            )}
          </div>
          {lastTweakNote && (
            <div className="refine-bar__result" role="status">
              <Sparkles size={12} />
              <span>{lastTweakNote}</span>
            </div>
          )}
        </form>
      </div>

      {/* Slot-by-Slot Item Ledger */}
      <div className="ledger-list">
        {SLOT_ORDER.map((meta) => {
          const assignment = approach.slots[meta.slot];
          if (!assignment) {
            if (meta.slot !== 'offHand' && meta.slot !== 'shirt' && meta.slot !== 'tabard') {
              return null;
            }
            const emptyHint =
              meta.slot === 'shirt'
                ? 'Optional undershirt — click to choose a shirt from the database.'
                : meta.slot === 'tabard'
                  ? 'Optional tabard — click to choose a guild, faction, or cosmetic tabard from the database.'
                  : 'No off-hand or shield equipped — click to choose a shield, off-hand, or 1H weapon from the database.';
            return (
              <article
                key={meta.slot}
                id={`slot-row-${meta.slot}`}
                className="slot-row slot-row--empty"
              >
                <div
                  className="slot-row__main"
                  onClick={() =>
                    setPickerSlot({
                      slot: meta.slot,
                      label: meta.label,
                      currentItemId: -1,
                    })
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setPickerSlot({
                        slot: meta.slot,
                        label: meta.label,
                        currentItemId: -1,
                      });
                    }
                  }}
                >
                  <div className="slot-row__left">
                    <div className="item-swatch" style={{ background: '#171b26', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)' }} />
                    <div className="slot-row__identity">
                      <div className="slot-row__meta-line">
                        <span className="slot-label">{meta.label}</span>
                        <span className="era-tag">Optional / Empty</span>
                      </div>
                      <div className="slot-row__source-line">
                        <span>{emptyHint}</span>
                      </div>
                    </div>
                  </div>
                  <div className="slot-row__right">
                    <button
                      type="button"
                      className="btn-browse-db"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPickerSlot({
                          slot: meta.slot,
                          label: meta.label,
                          currentItemId: -1,
                        });
                      }}
                    >
                      <Database size={13} />
                      <span>Browse DB</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          }

          const item = assignment.item;
          const expMeta = EXPANSION_META[item.expansion];
          const isHidden =
            (meta.slot === 'head' && hideHead) ||
            (meta.slot === 'back' && hideBack) ||
            hiddenSlots.includes(meta.slot);
          const isExpanded = selectedSlot === meta.slot;
          const modernSwap = item.modernAlternativeId
            ? getItemById(item.modernAlternativeId)
            : undefined;
          const whAttr = `item=${item.id}${item.bonusId ? `&bonus=${item.bonusId}` : ''}`;

          return (
            <article
              key={meta.slot}
              id={`slot-row-${meta.slot}`}
              className={`slot-row ${isExpanded ? 'slot-row--selected' : ''} ${
                isHidden ? 'slot-row--hidden' : ''
              }`}
            >
              <div
                className="slot-row__main"
                onClick={() => onSelectSlot(isExpanded ? null : meta.slot)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectSlot(isExpanded ? null : meta.slot);
                  }
                }}
              >
                {/* Official WoW Icon + Slot Meta */}
                <div className="slot-row__left">
                  <ItemIconTile item={item} />

                  <div className="slot-row__identity">
                    <div className="slot-row__meta-line">
                      <span className="slot-label">{meta.label}</span>
                      <span className="era-tag">{expMeta.shortName}</span>
                      {item.weaponSubtype && (
                        <span className="era-tag">
                          {item.weaponSubtype.replace('1h-', '1H ').replace('2h-', '2H ')}
                        </span>
                      )}
                      {assignment.isAnchorPiece && (
                        <span className="anchor-tag">Anchor Piece</span>
                      )}
                      {isHidden && <span className="hidden-tag">Hidden in Preview</span>}
                    </div>

                    <div className="slot-row__item-line">
                      <a
                        href={buildWowheadItemUrl(item.id, item.bonusId)}
                        data-wowhead={whAttr}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="item-link"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span>{item.name}</span>
                        <ExternalLink size={12} />
                      </a>
                      <code className="item-id-code">
                        #{item.id}
                        {item.bonusId ? `:b${item.bonusId}` : ''}
                      </code>
                    </div>

                    <div className="slot-row__source-line">
                      <span>
                        {item.source.sourceLabel} — <strong>{item.source.encounterOrVendor}</strong>
                      </span>
                      {item.source.difficulty && (
                        <span className="source-sep">· {item.source.difficulty}</span>
                      )}
                      {item.source.dropRate && (
                        <span className="source-sep">· {item.source.dropRate}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right-side Availability & Actions Column */}
                <div className="slot-row__right">
                  <AvailabilityBadge category={item.source.category} />

                  {item.isLowPolyWarning && (
                    <span
                      className="avail-pill avail-pill--legacy"
                      title="Older Classic/TBC lower-resolution texture model"
                    >
                      Classic Low-Res
                    </span>
                  )}

                  <button
                    type="button"
                    className={`btn-lock-slot ${
                      lockedSlots[meta.slot] === item.id ? 'btn-lock-slot--locked' : ''
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLockSlot(meta.slot, item.id);
                    }}
                    title={
                      lockedSlots[meta.slot] === item.id
                        ? 'Unpin this slot so Refine can change it'
                        : 'Pin this piece as a visual anchor when refining'
                    }
                  >
                    {lockedSlots[meta.slot] === item.id ? <Lock size={12} /> : <Unlock size={12} />}
                    <span>{lockedSlots[meta.slot] === item.id ? 'Pinned' : 'Pin'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn-browse-db"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPickerSlot({
                        slot: meta.slot,
                        label: meta.label,
                        currentItemId: item.id,
                      });
                    }}
                    title={`Browse all ${meta.label} items in the Blizzard DB2 database`}
                  >
                    <Database size={13} />
                    <span>Browse DB</span>
                  </button>

                  <span className="expand-chevron" aria-hidden="true">
                    {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </span>
                </div>
              </div>

              {/* Legacy / Low-Poly Inline Warning Banner with 1-Click Modern Swap */}
              {(item.source.category === 'legacy' || item.isLowPolyWarning) && (
                <div className="slot-alert">
                  <div className="slot-alert__copy">
                    <AlertTriangle size={14} />
                    <span>
                      {item.isLowPolyWarning
                        ? item.lowPolyNote
                        : item.source.seasonNote ??
                          'Retired / Legacy item—assumed earned when current.'}
                    </span>
                  </div>
                  {modernSwap && (
                    <button
                      type="button"
                      className="btn-swap-modern"
                      onClick={() => onSwapSlotItem(meta.slot, modernSwap)}
                    >
                      <ArrowRightLeft size={13} />
                      <span>Swap to Modern HD: {modernSwap.name}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Expanded Slot Inspector & Verified Alternatives Drawer */}
              {isExpanded && (
                <div className="slot-drawer">
                  <div className="slot-drawer__top">
                    <div className="slot-drawer__rationale">
                      <strong>Artificer Rationale:</strong> {assignment.rationale}
                      {item.visual.fxDescription && (
                        <span className="fx-note"> · Visual FX: {item.visual.fxDescription}</span>
                      )}
                      {item.source.seasonNote && item.source.category === 'seasonal' && (
                        <span className="fx-note"> · Seasonal Note: {item.source.seasonNote}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-browse-db btn-browse-db--drawer"
                      onClick={() =>
                        setPickerSlot({
                          slot: meta.slot,
                          label: meta.label,
                          currentItemId: item.id,
                        })
                      }
                    >
                      <Database size={13} />
                      <span>Choose Any {meta.label} from Database…</span>
                    </button>
                  </div>

                  {assignment.alternatives.length > 0 && (
                    <div className="alt-section">
                      <span className="alt-section__title">
                        Prompt-Coordinated Alternatives (Click to Swap Live in 3D &amp; Wowhead URL)
                      </span>
                      <div className="alt-grid">
                        {assignment.alternatives.map((alt) => {
                          const altExp = EXPANSION_META[alt.expansion];
                          return (
                            <button
                              key={alt.id}
                              type="button"
                              className="alt-item-btn"
                              onClick={() => onSwapSlotItem(meta.slot, alt)}
                            >
                              <div className="alt-item-btn__top">
                                <span
                                  className="alt-dot"
                                  style={{ backgroundColor: alt.visual.emissiveHex }}
                                />
                                <span className="alt-item-btn__name">{alt.name}</span>
                              </div>
                              <div className="alt-item-btn__meta">
                                <span>
                                  {altExp.shortName} · {alt.source.sourceLabel}
                                </span>
                                <span className={`alt-cat alt-cat--${alt.source.category}`}>
                                  {alt.isLowPolyWarning
                                    ? 'Low-Poly'
                                    : alt.source.category === 'obtainable'
                                      ? 'Obtainable'
                                      : alt.source.category === 'seasonal'
                                        ? 'Seasonal'
                                        : 'Legacy'}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {pickerSlot && (
        <SlotDatabasePicker
          slot={pickerSlot.slot}
          slotLabel={pickerSlot.label}
          currentItemId={pickerSlot.currentItemId}
          parsed={parsed}
          onSelectItem={onSwapSlotItem}
          onClose={() => setPickerSlot(null)}
        />
      )}
    </section>
  );
}
