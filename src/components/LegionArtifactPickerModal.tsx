import { useMemo, useState } from 'react';
import { Check, RotateCcw, Sparkles, Swords, X } from 'lucide-react';
import {
  getLegionArtifactsForClass,
  type LegionArtifactEntry,
  type LegionArtifactSet,
  type LegionArtifactTint,
  type SavedCharacterArtifactSelection,
} from '../data/legionArtifactStore';

interface LegionArtifactPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  classId: number;
  className: string;
  activeSpecName?: string;
  characterLabel?: string;
  currentSelection: SavedCharacterArtifactSelection | null;
  hasForgedOutfit: boolean;
  onSelectArtifact: (
    artifact: LegionArtifactEntry,
    set: LegionArtifactSet,
    tint: LegionArtifactTint,
    applyToForged: boolean
  ) => void;
  onResetArtifact: () => void;
}

export function LegionArtifactPickerModal({
  isOpen,
  onClose,
  classId,
  className,
  activeSpecName,
  characterLabel,
  currentSelection,
  hasForgedOutfit,
  onSelectArtifact,
  onResetArtifact,
}: LegionArtifactPickerModalProps) {
  const artifacts = useMemo(() => getLegionArtifactsForClass(classId), [classId]);

  const defaultArtifactId = useMemo(() => {
    if (currentSelection && artifacts.some((a) => a.artifactId === currentSelection.artifactId)) {
      return currentSelection.artifactId;
    }
    if (activeSpecName) {
      const lower = activeSpecName.toLowerCase();
      const specMatch = artifacts.find((a) => a.specName.toLowerCase() === lower);
      if (specMatch) return specMatch.artifactId;
    }
    return artifacts[0]?.artifactId ?? 0;
  }, [artifacts, activeSpecName, currentSelection]);

  const [selectedArtifactId, setSelectedArtifactId] = useState<number>(defaultArtifactId);
  const [applyToForged, setApplyToForged] = useState<boolean>(false);

  if (!isOpen) return null;

  const activeArtifact =
    artifacts.find((a) => a.artifactId === selectedArtifactId) ??
    artifacts.find((a) => a.artifactId === defaultArtifactId) ??
    artifacts[0];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Legion Artifact Appearance Picker"
      onClick={onClose}
    >
      <div
        className="modal-card legion-artifact-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-card__header">
          <div className="legion-artifact-modal__title">
            <Swords size={18} />
            <div>
              <h3>{className} Legion Artifacts</h3>
              <p className="legion-artifact-modal__sub">
                {characterLabel
                  ? `Saved automatically for ${characterLabel} across Armory reloads.`
                  : 'Equip any Legion Artifact appearance and color tint in the 3D viewer.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close Legion Artifact Picker"
          >
            <X size={16} />
          </button>
        </div>

        {artifacts.length === 0 ? (
          <div className="legion-artifact-modal__empty">
            <Sparkles size={18} />
            <span>{className} does not have Legion Artifact weapons.</span>
          </div>
        ) : (
          <div className="legion-artifact-modal__body">
            {/* Spec / Artifact tabs */}
            <div className="legion-spec-tabs" role="tablist" aria-label="Class Specializations">
              {artifacts.map((art) => {
                const isSelected = activeArtifact?.artifactId === art.artifactId;
                const isEquipped = currentSelection?.artifactId === art.artifactId;
                return (
                  <button
                    key={art.artifactId}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`legion-spec-tab ${isSelected ? 'legion-spec-tab--active' : ''}`}
                    onClick={() => setSelectedArtifactId(art.artifactId)}
                  >
                    <span className="legion-spec-tab__spec">{art.specName}</span>
                    <span className="legion-spec-tab__name">{art.name}</span>
                    {isEquipped && <span className="legion-spec-tab__badge">Equipped</span>}
                  </button>
                );
              })}
            </div>

            {activeArtifact && (
              <>
                <div className="legion-pair-banner">
                  <span className="legion-pair-banner__label">Equips:</span>
                  <strong>{activeArtifact.mainHand.name}</strong>
                  {activeArtifact.offHand && (
                    <>
                      <span className="legion-pair-banner__plus">+</span>
                      <strong>{activeArtifact.offHand.name}</strong>
                    </>
                  )}
                </div>

                {/* Appearance Sets Grid */}
                <div className="legion-sets-grid">
                  {activeArtifact.sets.map((set, idx) => (
                    <div key={set.id} className="legion-set-card">
                      <div className="legion-set-card__head">
                        <span className="legion-set-card__name">{set.name}</span>
                        <span className="legion-set-card__tier">
                          {idx === 0
                            ? 'Classic'
                            : idx === 1
                              ? 'Upgraded'
                              : idx === 2
                                ? 'Valorous'
                                : idx === 3
                                  ? 'War-Torn'
                                  : idx === 4
                                    ? 'Hidden'
                                    : 'Challenge'}
                        </span>
                      </div>
                      <div className="legion-tints-row">
                        {set.tints.map((tint, tintIdx) => {
                          const isActiveTint =
                            currentSelection?.artifactId === activeArtifact.artifactId &&
                            currentSelection?.setId === set.id &&
                            currentSelection?.modifierId === tint.mod;
                          return (
                            <button
                              key={tint.id}
                              type="button"
                              className={`legion-tint-btn ${isActiveTint ? 'legion-tint-btn--active' : ''}`}
                              title={`${set.name} — Tint ${tintIdx + 1} (${tint.swatch})`}
                              onClick={() =>
                                onSelectArtifact(activeArtifact, set, tint, applyToForged)
                              }
                            >
                              <span
                                className="legion-tint-swatch"
                                style={{ backgroundColor: tint.swatch }}
                              >
                                {isActiveTint && <Check size={12} className="legion-tint-check" />}
                              </span>
                              <span className="legion-tint-label">Tint {tintIdx + 1}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="legion-artifact-modal__footer">
              {hasForgedOutfit && (
                <label className="legion-apply-forged-check">
                  <input
                    type="checkbox"
                    checked={applyToForged}
                    onChange={(e) => setApplyToForged(e.target.checked)}
                  />
                  <span>Also apply to active Forged Path</span>
                </label>
              )}
              <div className="legion-artifact-modal__footer-actions">
                {currentSelection && characterLabel && (
                  <button
                    type="button"
                    className="btn-secondary legion-reset-btn"
                    onClick={onResetArtifact}
                  >
                    <RotateCcw size={13} />
                    Reset to Armory Weapon
                  </button>
                )}
                <button type="button" className="btn-primary" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
