import { useEffect, useMemo, useState } from 'react';
import { Check, Database, Search, ShieldCheck, X } from 'lucide-react';
import { EXPANSION_META } from '../data/wowMetadata';
import { getDatabaseItemsForSlot } from '../engine/forgeEngine';
import type { EquipSlot, ExpansionId, ParsedPrompt, TransmogItem } from '../types/transmog';

interface SlotDatabasePickerProps {
  slot: EquipSlot;
  slotLabel: string;
  currentItemId: number;
  parsed: ParsedPrompt;
  onSelectItem: (slot: EquipSlot, item: TransmogItem) => void;
  onClose: () => void;
}

const PAGE_SIZE = 60;

const COLOR_FAMILIES = [
  'bronze',
  'crimson',
  'cobalt',
  'gold',
  'flame',
  'violet',
  'teal',
  'emerald',
  'obsidian',
  'steel',
  'silver',
];

export function SlotDatabasePicker({
  slot,
  slotLabel,
  currentItemId,
  parsed,
  onSelectItem,
  onClose,
}: SlotDatabasePickerProps) {
  const [query, setQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [obtainableOnly, setObtainableOnly] = useState(false);
  const [expansionFilter, setExpansionFilter] = useState<ExpansionId | 'all'>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const allCompatible = useMemo(
    () => getDatabaseItemsForSlot(slot, parsed),
    [slot, parsed]
  );

  const availableExpansions = useMemo(() => {
    const set = new Set<ExpansionId>();
    for (const item of allCompatible) set.add(item.expansion);
    return Array.from(set).sort(
      (a, b) => EXPANSION_META[b].year - EXPANSION_META[a].year
    );
  }, [allCompatible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCompatible.filter((item) => {
      if (colorFilter !== 'all' && item.visual.colorFamily !== colorFilter) return false;
      if (obtainableOnly && item.source.category === 'legacy') return false;
      if (expansionFilter !== 'all' && item.expansion !== expansionFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.setName ?? ''} ${item.source.sourceLabel} ${item.weaponSubtype ?? ''} ${item.visual.colorFamily ?? ''} ${item.tags.join(' ')} ${item.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allCompatible, query, colorFilter, obtainableOnly, expansionFilter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const visibleItems = filtered.slice(0, visibleCount);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Browse ${slotLabel} Database`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="db-picker-modal">
        <div className="db-picker-header">
          <div className="db-picker-header__title">
            <Database size={18} />
            <div>
              <h3>Browse {slotLabel} Database</h3>
              <p>
                Showing {filtered.length} of {allCompatible.length} verified Blizzard DB2{' '}
                {parsed.wowClass.armorType} / {parsed.wowClass.name} items · sorted by prompt &amp; 3D color fit
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close database picker"
          >
            <X size={18} />
          </button>
        </div>

        <div className="db-picker-toolbar">
          <div className="db-picker-search">
            <Search size={15} />
            <input
              id="db-picker-search-input"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder={`Search ${slotLabel.toLowerCase()} by name, color, set, source, weapon type, or Item ID…`}
              autoFocus
            />
          </div>

          <div className="db-picker-filters">
            <select
              className="db-exp-select"
              value={colorFilter}
              onChange={(e) => {
                setColorFilter(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by 3D Armor Color"
            >
              <option value="all">All 3D Colors</option>
              {COLOR_FAMILIES.map((cf) => (
                <option key={cf} value={cf}>
                  {cf.charAt(0).toUpperCase() + cf.slice(1)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`db-filter-pill ${obtainableOnly ? 'db-filter-pill--active' : ''}`}
              onClick={() => {
                setObtainableOnly((v) => !v);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <ShieldCheck size={12} /> Obtainable Only
            </button>
            <select
              className="db-exp-select"
              value={expansionFilter}
              onChange={(e) => {
                setExpansionFilter(e.target.value as ExpansionId | 'all');
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by Expansion"
            >
              <option value="all">All Expansions</option>
              {availableExpansions.map((exp) => (
                <option key={exp} value={exp}>
                  {EXPANSION_META[exp].name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="db-picker-grid">
          {visibleItems.length === 0 ? (
            <div className="db-picker-empty">
              No items match your filters. Try clearing the search or turning off Theme Only.
            </div>
          ) : (
            visibleItems.map((item) => {
              const isEquipped = item.id === currentItemId;
              const exp = EXPANSION_META[item.expansion];
              return (
                <button
                  key={`${item.id}-${item.displayId ?? 0}`}
                  type="button"
                  className={`db-item-card ${isEquipped ? 'db-item-card--equipped' : ''}`}
                  onClick={() => {
                    onSelectItem(slot, item);
                    onClose();
                  }}
                >
                  <div className="db-item-card__icon">
                    {item.icon ? (
                      <img
                        src={`https://wow.zamimg.com/images/wow/icons/large/${item.icon}.jpg`}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      <span
                        className="db-item-card__swatch"
                        style={{ backgroundColor: item.visual.primaryHex }}
                      />
                    )}
                  </div>
                  <div className="db-item-card__body">
                    <div className="db-item-card__top">
                      <strong className="db-item-card__name">{item.name}</strong>
                      {isEquipped && (
                        <span className="db-equipped-badge">
                          <Check size={11} /> Equipped
                        </span>
                      )}
                    </div>
                    <div className="db-item-card__meta">
                      <span>{exp.shortName}</span>
                      <span>·</span>
                      <span>{item.setName ?? item.source.sourceLabel}</span>
                      {item.weaponSubtype && (
                        <>
                          <span>·</span>
                          <span>{item.weaponSubtype}</span>
                        </>
                      )}
                    </div>
                    <div className="db-item-card__foot">
                      <span className="db-item-card__id">#{item.id}</span>
                      {item.isLowPolyWarning && (
                        <span className="db-item-card__fid">Classic</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {filtered.length > visibleCount && (
          <div className="db-picker-more">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            >
              Show More ({filtered.length - visibleCount} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
