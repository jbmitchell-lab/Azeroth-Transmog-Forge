import { CheckCircle2, Layers, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { ApproachType, TransmogApproach } from '../types/transmog';

interface ApproachTabsProps {
  approaches: TransmogApproach[];
  activeApproachId: ApproachType;
  activeVariantIndex: number;
  onSelectApproach: (id: ApproachType) => void;
  onSelectVariant: (index: number) => void;
  isEmpty?: boolean;
}

export function ApproachTabs({
  approaches,
  activeApproachId,
  activeVariantIndex,
  onSelectApproach,
  onSelectVariant,
  isEmpty = false,
}: ApproachTabsProps) {
  const currentCategory = approaches.find((a) => a.id === activeApproachId);
  const activeVariants =
    !isEmpty &&
    currentCategory?.available &&
    currentCategory.variants &&
    currentCategory.variants.length > 1
      ? currentCategory.variants
      : null;

  return (
    <div className="approach-wrap">
      <section className="approach-strip" aria-label="Strategic Transmog Approaches">
        {approaches.map((approach) => {
          const isActive = !isEmpty && approach.id === activeApproachId;
          const isLocked = isEmpty || !approach.available;
          const optionCount = approach.variants?.length ?? 1;

          return (
            <button
              key={approach.id}
              id={`approach-tab-${approach.id}`}
              type="button"
              className={`approach-card ${isActive ? 'approach-card--active' : ''} ${
                isLocked ? 'approach-card--omitted' : ''
              } ${isEmpty ? 'approach-card--blank' : ''}`}
              onClick={() => {
                if (!isLocked) onSelectApproach(approach.id);
              }}
              aria-pressed={isActive}
              aria-disabled={isLocked}
            >
              <div className="approach-card__top">
                <span className="approach-card__badge">{approach.badge}</span>
                {!isEmpty && (
                  <div className="approach-card__status-group">
                    {!isLocked && optionCount > 1 && (
                      <span className="approach-options-badge">
                        {optionCount} Options
                      </span>
                    )}
                    {isLocked ? (
                      <span className="approach-card__status approach-card__status--omitted">
                        <Lock size={12} /> Omitted
                      </span>
                    ) : isActive ? (
                      <span className="approach-card__status approach-card__status--active">
                        <CheckCircle2 size={12} /> Active
                      </span>
                    ) : null}
                  </div>
                )}
              </div>

              <h3 className="approach-card__title">{approach.title}</h3>
              {isEmpty ? (
                <p className="approach-card__reason">
                  Awaiting description — enter a prompt above to forge.
                </p>
              ) : (
                <>
                  <p className="approach-card__concept">{approach.conceptName}</p>

                  {isLocked ? (
                    <p className="approach-card__reason">{approach.unavailableReason}</p>
                  ) : (
                    <div className="approach-card__metrics">
                      <span className="approach-metric" title="Average Model Polygon & Pixel Density Score">
                        <Sparkles size={12} />
                        <strong>{approach.metrics.averageFidelity}</strong>/100 Fidelity
                      </span>
                      <span className="approach-metric" title="Distinct Expansions Blended">
                        <Layers size={12} />
                        <strong>{approach.metrics.uniqueExpansions.length}</strong>{' '}
                        {approach.metrics.uniqueExpansions.length === 1 ? 'Era' : 'Eras'}
                      </span>
                      <span className="approach-metric" title="Obtainable Items Now">
                        <ShieldCheck size={12} />
                        <strong>{approach.metrics.obtainableNowCount}</strong> Obtainable
                      </span>
                    </div>
                  )}
                </>
              )}
            </button>
          );
        })}
      </section>

      {activeVariants && (
        <div
          className="variant-bar"
          role="tablist"
          aria-label={`${currentCategory?.title} Transmog Variations`}
        >
          <span className="variant-bar__label">
            {currentCategory?.title} Options:
          </span>
          <div className="variant-bar__pills">
            {activeVariants.map((variant, idx) => {
              const isSelected = idx === activeVariantIndex;
              const focalHex =
                variant.slots.shoulder?.item?.visual?.primaryHex ??
                variant.slots.chest?.item?.visual?.primaryHex ??
                '#d4a853';
              return (
                <button
                  key={`${variant.id}-v-${idx}`}
                  id={`variant-btn-${variant.id}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`variant-pill ${isSelected ? 'variant-pill--active' : ''}`}
                  onClick={() => onSelectVariant(idx)}
                >
                  <span
                    className="variant-swatch"
                    style={{ backgroundColor: focalHex }}
                    aria-hidden="true"
                  />
                  <span className="variant-pill__index">Option {idx + 1}</span>
                  <span className="variant-pill__name">{variant.conceptName}</span>
                  <span className="variant-pill__meta">
                    {variant.metrics.averageFidelity}/100
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
