import { CheckCircle2, Layers, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { ApproachType, TransmogApproach } from '../types/transmog';

interface ApproachTabsProps {
  approaches: TransmogApproach[];
  activeApproachId: ApproachType;
  onSelectApproach: (id: ApproachType) => void;
}

export function ApproachTabs({
  approaches,
  activeApproachId,
  onSelectApproach,
}: ApproachTabsProps) {
  return (
    <section className="approach-strip" aria-label="Strategic Transmog Approaches">
      {approaches.map((approach) => {
        const isActive = approach.id === activeApproachId;
        const isLocked = !approach.available;

        return (
          <button
            key={approach.id}
            id={`approach-tab-${approach.id}`}
            type="button"
            className={`approach-card ${isActive ? 'approach-card--active' : ''} ${
              isLocked ? 'approach-card--omitted' : ''
            }`}
            onClick={() => {
              if (!isLocked) onSelectApproach(approach.id);
            }}
            aria-pressed={isActive}
            aria-disabled={isLocked}
          >
            <div className="approach-card__top">
              <span className="approach-card__badge">{approach.badge}</span>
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

            <h3 className="approach-card__title">{approach.title}</h3>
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
          </button>
        );
      })}
    </section>
  );
}
