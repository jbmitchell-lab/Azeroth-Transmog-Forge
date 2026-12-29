import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Loader2,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { POPULAR_REALMS } from '../data/wowRealms';
import {
  getSavedCharacters,
  removeSavedCharacter,
  type SavedCharacterSummary,
} from '../engine/armoryClient';
import type { CharacterAnchorState, WowRegion } from '../types/transmog';

interface CharacterSwitcherDropdownProps {
  characterAnchor: CharacterAnchorState;
  onImportCharacter: (name: string, realm: string, region: WowRegion) => void;
  onDetachCharacter: () => void;
}

const REGIONS: WowRegion[] = ['us', 'eu', 'kr', 'tw'];

const CLASS_COLOR: Record<string, string> = {
  'death knight': '#C41E3A',
  'demon hunter': '#A330C9',
  druid: '#FF7C0A',
  evoker: '#33937F',
  hunter: '#AAD372',
  mage: '#3FC7EB',
  monk: '#00FF98',
  paladin: '#F48CBA',
  priest: '#FFFFFF',
  rogue: '#FFF468',
  shaman: '#0070DD',
  warlock: '#8788EE',
  warrior: '#C69B6D',
};

function getClassColor(className?: string): string {
  if (!className) return '#d4a853';
  return CLASS_COLOR[className.toLowerCase()] ?? '#d4a853';
}

export function CharacterSwitcherDropdown({
  characterAnchor,
  onImportCharacter,
  onDetachCharacter,
}: CharacterSwitcherDropdownProps) {
  const [open, setOpen] = useState(false);
  const [charNameInput, setCharNameInput] = useState('');
  const [realmInput, setRealmInput] = useState('Moon Guard');
  const [regionInput, setRegionInput] = useState<WowRegion>('us');
  const [removedKeys, setRemovedKeys] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const savedChars: SavedCharacterSummary[] = getSavedCharacters().filter(
    (c) => !removedKeys.includes(c.key)
  );

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activeProfile =
    characterAnchor.status === 'resolved' ? characterAnchor.profile : undefined;
  const activeKey = activeProfile
    ? `${activeProfile.region}:${activeProfile.realmSlug}:${activeProfile.name.toLowerCase()}`
    : null;

  const submitImport = () => {
    if (!charNameInput.trim() || !realmInput.trim()) return;
    onImportCharacter(charNameInput.trim(), realmInput.trim(), regionInput);
    setCharNameInput('');
    setOpen(false);
  };

  return (
    <div className="char-switcher" ref={containerRef}>
      <button
        id="btn-character-switcher"
        type="button"
        className={`char-switcher__trigger ${open ? 'char-switcher__trigger--open' : ''} ${
          activeProfile ? 'char-switcher__trigger--active' : ''
        }`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Switch WoW character or import a new toon"
      >
        {characterAnchor.status === 'loading' ? (
          <>
            <Loader2 size={15} className="spin-icon" />
            <span className="char-switcher__trigger-text">
              <strong>{characterAnchor.reference?.name || 'Loading'}…</strong>
            </span>
          </>
        ) : activeProfile ? (
          <>
            {activeProfile.thumbnailUrl ? (
              <img
                src={activeProfile.thumbnailUrl}
                alt=""
                className="char-switcher__avatar"
              />
            ) : (
              <span
                className="char-switcher__dot"
                style={{ backgroundColor: getClassColor(activeProfile.className) }}
              />
            )}
            <span className="char-switcher__trigger-text">
              <strong style={{ color: getClassColor(activeProfile.className) }}>
                {activeProfile.name}
              </strong>
              <span className="char-switcher__trigger-sub">
                {activeProfile.realmName}
              </span>
            </span>
          </>
        ) : (
          <>
            <User size={15} />
            <span className="char-switcher__trigger-text">
              <strong>{savedChars.length > 0 ? 'Characters' : 'Import Toon'}</strong>
              {savedChars.length > 0 && (
                <span className="char-switcher__count">{savedChars.length}</span>
              )}
            </span>
          </>
        )}
        <ChevronDown
          size={14}
          className={`char-switcher__chevron ${open ? 'char-switcher__chevron--open' : ''}`}
        />
      </button>

      {open && (
        <div
          className="char-switcher__menu"
          role="dialog"
          aria-label="Character Switcher"
        >
          {/* Section 1: Saved / Recently Used Characters */}
          <div className="char-switcher__section">
            <div className="char-switcher__section-title">
              <span>Your Characters</span>
              {savedChars.length > 0 && (
                <span className="char-switcher__section-hint">Click to switch</span>
              )}
            </div>

            {savedChars.length === 0 ? (
              <p className="char-switcher__empty">
                No saved characters yet. Import a toon below and it will appear here for 1-click switching.
              </p>
            ) : (
              <div className="char-switcher__roster" role="listbox">
                {savedChars.map((sc) => {
                  const isCurrent = activeKey === sc.key;
                  const color = getClassColor(sc.className);
                  return (
                    <div
                      key={sc.key}
                      className={`char-switcher__item ${
                        isCurrent ? 'char-switcher__item--current' : ''
                      }`}
                    >
                      <button
                        type="button"
                        className="char-switcher__item-btn"
                        onClick={() => {
                          onImportCharacter(sc.name, sc.realmName, sc.region);
                          setOpen(false);
                        }}
                      >
                        {sc.thumbnailUrl ? (
                          <img
                            src={sc.thumbnailUrl}
                            alt=""
                            className="char-switcher__item-avatar"
                          />
                        ) : (
                          <span
                            className="char-switcher__item-avatar-fallback"
                            style={{ borderColor: color, color }}
                          >
                            {sc.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span className="char-switcher__item-info">
                          <span className="char-switcher__item-top">
                            <strong style={{ color }}>{sc.name}</strong>
                            <span className="char-switcher__item-realm">
                              {sc.realmName} · {sc.region.toUpperCase()}
                            </span>
                          </span>
                          <span className="char-switcher__item-meta">
                            {sc.raceName} · {sc.activeSpecName} {sc.className}
                            {sc.itemLevel ? ` · iLvl ${sc.itemLevel}` : ''}
                          </span>
                        </span>
                        {isCurrent && <Check size={14} className="char-switcher__check" />}
                      </button>

                      <button
                        type="button"
                        className="char-switcher__item-remove"
                        title={`Remove ${sc.name} from saved characters`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeSavedCharacter(sc.key);
                          setRemovedKeys((prev) => [...prev, sc.key]);
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* General / Custom Model option */}
            <button
              type="button"
              className={`char-switcher__general-btn ${
                !activeProfile ? 'char-switcher__general-btn--current' : ''
              }`}
              onClick={() => {
                onDetachCharacter();
                setOpen(false);
              }}
            >
              <Sparkles size={13} />
              <span>Custom / General Model (Any Race &amp; Class)</span>
              {!activeProfile && <Check size={13} className="char-switcher__check" />}
            </button>
          </div>

          {/* Section 2: Inline Import New Character */}
          <div className="char-switcher__import">
            <div className="char-switcher__section-title">
              <span>+ Import Character</span>
            </div>
            <div className="char-switcher__import-grid">
              <input
                id="armory-name-input"
                type="text"
                className="char-switcher__input"
                value={charNameInput}
                onChange={(e) => setCharNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitImport();
                  }
                }}
                placeholder="Character name (e.g. Tugwater)"
              />
              <div className="char-switcher__import-row">
                <input
                  id="armory-realm-input"
                  type="text"
                  list="popular-wow-realms"
                  className="char-switcher__input"
                  value={realmInput}
                  onChange={(e) => setRealmInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitImport();
                    }
                  }}
                  placeholder="Realm (e.g. Moon Guard)"
                />
                <datalist id="popular-wow-realms">
                  {POPULAR_REALMS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
                <select
                  id="armory-region-select"
                  className="char-switcher__select"
                  value={regionInput}
                  onChange={(e) => setRegionInput(e.target.value as WowRegion)}
                  aria-label="Region"
                >
                  {REGIONS.map((reg) => (
                    <option key={reg} value={reg}>
                      {reg.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <button
                id="btn-submit-armory-import"
                type="button"
                className="btn-primary char-switcher__submit"
                onClick={submitImport}
                disabled={!charNameInput.trim() || !realmInput.trim()}
              >
                <UserPlus size={14} />
                <span>Load Character</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
