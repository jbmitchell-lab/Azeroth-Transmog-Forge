import { type FormEvent, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Hammer,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { CLASSES, RACES } from '../data/wowMetadata';
import { POPULAR_REALMS } from '../data/wowRealms';
import {
  getSavedCharacters,
  removeSavedCharacter,
  type SavedCharacterSummary,
} from '../engine/armoryClient';
import type {
  CharacterAnchorState,
  CharacterPosture,
  ParsedPrompt,
  WowRegion,
} from '../types/transmog';

interface PromptForgeBarProps {
  promptValue: string;
  onPromptChange: (value: string) => void;
  onSubmitPrompt: (promptText: string) => void;
  parsed: ParsedPrompt;
  posture: CharacterPosture;
  onOverridePosture: (posture: CharacterPosture) => void;
  characterAnchor: CharacterAnchorState;
  onImportCharacter: (name: string, realm: string, region: WowRegion) => void;
  onChangeAnchorRegion: (region: WowRegion) => void;
  onRetryAnchor: () => void;
  onDetachCharacter: () => void;
  onOverrideRace: (raceId: number) => void;
  onOverrideGender: (gender: 0 | 1) => void;
  onOverrideClass: (classId: number) => void;
  onToggleLegacy: (include: boolean) => void;
  isEnhancingAi: boolean;
  isForging: boolean;
  lastForgedPrompt: string | null;
  hasAiEnabled: boolean;
  onOpenAiSettings: () => void;
}

const REGIONS: WowRegion[] = ['us', 'eu', 'kr', 'tw'];

function formatWeaponModeLabel(mode?: 'mh-oh' | '2h' | 'dual' | 'ranged'): string | null {
  if (!mode) return null;
  if (mode === 'mh-oh') return '1H + Off-Hand / Shield';
  if (mode === '2h') return '2H Weapon';
  if (mode === 'dual') return 'Dual-Wield';
  return 'Ranged Weapon';
}

export function PromptForgeBar({
  promptValue,
  onPromptChange,
  onSubmitPrompt,
  parsed,
  posture,
  onOverridePosture,
  characterAnchor,
  onImportCharacter,
  onChangeAnchorRegion,
  onRetryAnchor,
  onDetachCharacter,
  onOverrideRace,
  onOverrideGender,
  onOverrideClass,
  onToggleLegacy,
  isEnhancingAi,
  isForging,
  lastForgedPrompt,
  hasAiEnabled,
  onOpenAiSettings,
}: PromptForgeBarProps) {
  const [importOpen, setImportOpen] = useState(false);
  const [charNameInput, setCharNameInput] = useState('');
  const [realmInput, setRealmInput] = useState('Moon Guard');
  const [regionInput, setRegionInput] = useState<WowRegion>('us');
  const [removedKeys, setRemovedKeys] = useState<string[]>([]);
  const savedChars: SavedCharacterSummary[] = getSavedCharacters().filter(
    (c) => !removedKeys.includes(c.key)
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmitPrompt(promptValue);
  };

  const handleImportSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!charNameInput.trim() || !realmInput.trim()) return;
    onImportCharacter(charNameInput.trim(), realmInput.trim(), regionInput);
    setImportOpen(false);
  };

  const activeRegion =
    characterAnchor.profile?.region ?? characterAnchor.reference?.region ?? 'us';

  const isBusy = isForging || isEnhancingAi || characterAnchor.status === 'loading';

  return (
    <section className="prompt-forge" aria-label="Natural-Language Transmog Request">
      <form className="prompt-form" onSubmit={handleSubmit}>
        <div className="prompt-input-wrap">
          <Search className="prompt-input-icon" size={18} aria-hidden="true" />
          <label htmlFor="transmog-prompt-input" className="sr-only">
            Describe your desired World of Warcraft transmog or specify a character and server
          </label>
          <input
            id="transmog-prompt-input"
            type="text"
            className="prompt-input"
            value={promptValue}
            onChange={(e) => onPromptChange(e.target.value)}
            placeholder='Describe your transmog (e.g. "crimson pirate warrior, no helm, axes") or name a toon ("Tugwater on Moon Guard")…'
          />
          <button
            id="btn-toggle-armory-import"
            type="button"
            className={`btn-armory-toggle ${importOpen ? 'btn-armory-toggle--open' : ''}`}
            onClick={() => setImportOpen((v) => !v)}
            title="Import a WoW character by Name & Realm via Raider.IO"
          >
            <UserPlus size={15} />
            <span>Import Toon</span>
          </button>
          <button
            id="btn-forge-transmog"
            type="submit"
            className="btn-primary"
            disabled={isBusy}
          >
            {isBusy ? (
              <Loader2 size={16} className="spin-icon" />
            ) : (
              <Hammer size={16} />
            )}
            <span>
              {characterAnchor.status === 'loading'
                ? 'Lookup…'
                : isEnhancingAi
                  ? 'AI Directing…'
                  : isForging
                    ? 'Forging…'
                    : 'Forge Concepts'}
            </span>
          </button>
        </div>
      </form>

      {/* Collapsible Manual Armory Character Import Form */}
      {importOpen && (
        <form
          className="armory-import-bar"
          onSubmit={handleImportSubmit}
          aria-label="Import Character from Raider.IO Armory"
        >
          <div className="armory-import-bar__fields">
            <div className="intent-field">
              <label htmlFor="armory-name-input">Character Name</label>
              <input
                id="armory-name-input"
                type="text"
                className="armory-text-input"
                value={charNameInput}
                onChange={(e) => setCharNameInput(e.target.value)}
                placeholder="e.g. Tugwater"
                required
              />
            </div>

            <div className="intent-field">
              <label htmlFor="armory-realm-input">Realm / Server</label>
              <input
                id="armory-realm-input"
                type="text"
                list="popular-wow-realms"
                className="armory-text-input"
                value={realmInput}
                onChange={(e) => setRealmInput(e.target.value)}
                placeholder="e.g. Moon Guard"
                required
              />
              <datalist id="popular-wow-realms">
                {POPULAR_REALMS.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>

            <div className="intent-field intent-field--compact">
              <label htmlFor="armory-region-select">Region</label>
              <select
                id="armory-region-select"
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value as WowRegion)}
              >
                {REGIONS.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="armory-import-bar__actions">
            <button id="btn-submit-armory-import" type="submit" className="btn-primary">
              <UserCheck size={14} />
              <span>Anchor Character Base</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setImportOpen(false)}
            >
              Cancel
            </button>
          </div>

          {savedChars.length > 0 && (
            <div className="saved-roster">
              <span className="saved-roster__label">Recent / Saved Characters:</span>
              <div className="saved-roster__list">
                {savedChars.map((sc) => (
                  <div key={sc.key} className="saved-char-chip">
                    <button
                      type="button"
                      className="saved-char-chip__select"
                      onClick={() => {
                        onImportCharacter(sc.name, sc.realmName, sc.region);
                        setImportOpen(false);
                      }}
                    >
                      {sc.thumbnailUrl && (
                        <img src={sc.thumbnailUrl} alt="" className="saved-char-chip__avatar" />
                      )}
                      <span>
                        <strong>{sc.name}</strong> · {sc.realmName} ({sc.region.toUpperCase()})
                      </span>
                      <span className="saved-char-chip__meta">
                        {sc.className}
                        {sc.itemLevel ? ` · ${sc.itemLevel}` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="saved-char-chip__remove"
                      title="Remove from recent characters"
                      onClick={() => {
                        removeSavedCharacter(sc.key);
                        setRemovedKeys((prev) => [...prev, sc.key]);
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      )}

      {/* Active Character Anchor Banner (Shown ONLY in character-anchored mode) */}
      {characterAnchor.status !== 'idle' && (
        <div
          id="character-anchor-card"
          className={`character-anchor character-anchor--${characterAnchor.status}`}
          role="status"
        >
          {characterAnchor.status === 'loading' && characterAnchor.reference && (
            <div className="character-anchor__row">
              <div className="character-anchor__left">
                <Loader2 size={18} className="spin-icon" />
                <div>
                  <strong className="character-anchor__title">
                    Resolving {characterAnchor.reference.name} on{' '}
                    {characterAnchor.reference.realmName} (
                    {characterAnchor.reference.region.toUpperCase()})…
                  </strong>
                  <span className="character-anchor__sub">
                    Querying Armory for race, body type, class, active spec &amp; equipped gear
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="anchor-close-btn"
                onClick={onDetachCharacter}
                title="Cancel lookup and use General Prompt Mode"
              >
                <X size={14} />
                <span>General Mode</span>
              </button>
            </div>
          )}

          {characterAnchor.status === 'resolved' && characterAnchor.profile && (
            <div className="character-anchor__row">
              <div className="character-anchor__left">
                {characterAnchor.profile.thumbnailUrl ? (
                  <img
                    src={characterAnchor.profile.thumbnailUrl}
                    alt={`${characterAnchor.profile.name} portrait`}
                    className="character-anchor__avatar"
                  />
                ) : (
                  <div className="character-anchor__avatar-fallback" aria-hidden="true">
                    {characterAnchor.profile.name.slice(0, 2).toUpperCase()}
                  </div>
                )}

                <div className="character-anchor__info">
                  <div className="character-anchor__headline">
                    <span className="mode-pill mode-pill--anchored">
                      <UserCheck size={11} />{' '}
                      {characterAnchor.profile.provider === 'blizzard-api'
                        ? 'Blizzard Active Transmog'
                        : 'Raider.IO Armory'}
                    </span>
                    <strong className="character-anchor__title">
                      {characterAnchor.profile.name} · {characterAnchor.profile.realmName} (
                      {characterAnchor.profile.region.toUpperCase()})
                    </strong>
                    {characterAnchor.profile.guildName && (
                      <span className="character-anchor__guild">
                        &lt;{characterAnchor.profile.guildName}&gt;
                      </span>
                    )}
                    {characterAnchor.profile.profileUrl && (
                      <a
                        href={characterAnchor.profile.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="character-anchor__link"
                      >
                        {characterAnchor.profile.provider === 'blizzard-api'
                          ? 'Blizzard Armory'
                          : 'Raider.IO'}{' '}
                        <ExternalLink size={11} />
                      </a>
                    )}
                  </div>

                  <div className="character-anchor__meta">
                    <span>
                      Base: <strong>{characterAnchor.profile.raceName}</strong> ·{' '}
                      {characterAnchor.profile.gender === 0 ? 'Male (Body 1)' : 'Female (Body 2)'} ·{' '}
                      <strong>
                        {characterAnchor.profile.activeSpecName}{' '}
                        {characterAnchor.profile.className}
                      </strong>{' '}
                      · {characterAnchor.profile.faction}
                    </span>
                    {characterAnchor.profile.itemLevel && (
                      <span className="meta-dot">· iLvl {characterAnchor.profile.itemLevel}</span>
                    )}
                    {characterAnchor.profile.equippedWeaponMode && (
                      <span className="meta-dot">
                        · Equipped:{' '}
                        <strong>
                          {formatWeaponModeLabel(characterAnchor.profile.equippedWeaponMode)}
                        </strong>
                      </span>
                    )}
                  </div>

                  {characterAnchor.profile.blizzardNote && (
                    <div className="character-anchor__bnet-note">
                      <AlertCircle size={12} />
                      <span>{characterAnchor.profile.blizzardNote}</span>
                      <button
                        type="button"
                        className="bnet-note-btn"
                        onClick={onOpenAiSettings}
                      >
                        Configure Blizzard API
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="character-anchor__controls">
                <div className="region-switcher" role="group" aria-label="Switch Armory Region">
                  {REGIONS.map((reg) => (
                    <button
                      key={reg}
                      type="button"
                      className={`region-btn ${activeRegion === reg ? 'region-btn--active' : ''}`}
                      onClick={() => onChangeAnchorRegion(reg)}
                    >
                      {reg.toUpperCase()}
                    </button>
                  ))}
                </div>

                <button
                  id="btn-detach-character"
                  type="button"
                  className="anchor-close-btn"
                  onClick={onDetachCharacter}
                  title="Detach character and return to general prompt mode"
                >
                  <X size={14} />
                  <span>Detach</span>
                </button>
              </div>
            </div>
          )}

          {(characterAnchor.status === 'not-found' || characterAnchor.status === 'error') && (
            <div className="character-anchor__row">
              <div className="character-anchor__left">
                <AlertCircle size={17} className="anchor-warn-icon" />
                <div className="character-anchor__info">
                  <div className="character-anchor__headline">
                    <span className="mode-pill mode-pill--fallback">
                      <Shield size={11} /> General Fallback Active
                    </span>
                    {characterAnchor.reference && (
                      <strong className="character-anchor__title">
                        {characterAnchor.reference.name} · {characterAnchor.reference.realmName} (
                        {characterAnchor.reference.region.toUpperCase()})
                      </strong>
                    )}
                  </div>
                  <span className="character-anchor__sub">
                    {characterAnchor.errorMessage}
                  </span>
                </div>
              </div>

              <div className="character-anchor__controls">
                <div className="region-switcher" role="group" aria-label="Try Different Region">
                  {REGIONS.map((reg) => (
                    <button
                      key={reg}
                      type="button"
                      className={`region-btn ${activeRegion === reg ? 'region-btn--active' : ''}`}
                      onClick={() => onChangeAnchorRegion(reg)}
                    >
                      {reg.toUpperCase()}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="anchor-close-btn"
                  onClick={onRetryAnchor}
                  title="Retry Raider.IO lookup"
                >
                  <RefreshCw size={13} />
                  <span>Retry</span>
                </button>
                <button
                  id="btn-dismiss-anchor-error"
                  type="button"
                  className="anchor-close-btn"
                  onClick={onDetachCharacter}
                  title="Dismiss and stay in general mode"
                >
                  <X size={14} />
                  <span>Dismiss</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Forge Processing & Prompt Comprehension Strip (Replaces unsolicited presets) */}
      {(isBusy || lastForgedPrompt) && (
        <div
          className={`forge-feedback ${isBusy ? 'forge-feedback--busy' : 'forge-feedback--ready'}`}
          role="status"
          aria-live="polite"
        >
          {isBusy ? (
            <div className="forge-feedback__row">
              <Loader2 size={15} className="spin-icon" />
              <span>
                {characterAnchor.status === 'loading'
                  ? 'Querying Raider.IO Armory for character profile & equipped gear…'
                  : isEnhancingAi
                    ? 'Gemini Artificer is curating verified Blizzard DB2 pieces for your description…'
                    : 'Analyzing your description & coordinating gear across the Blizzard DB2 catalog…'}
              </span>
            </div>
          ) : (
            <div className="forge-feedback__row">
              <CheckCircle2 size={15} className="forge-feedback__ok-icon" />
              <div className="forge-feedback__content">
                <span className="forge-feedback__summary">
                  <strong>Forged:</strong> {parsed.race.name} {parsed.gender === 0 ? 'Male' : 'Female'}{' '}
                  {parsed.specName} {parsed.wowClass.name}
                </span>
                <div className="forge-feedback__chips">
                  {parsed.constraints.promptKeywords.map((kw) => (
                    <span key={`kw-${kw}`} className="feedback-chip feedback-chip--kw">
                      <Sparkles size={10} /> {kw}
                    </span>
                  ))}
                  {parsed.constraints.avoidRobeOrKilt && (
                    <span className="feedback-chip">No Robes / Kilts</span>
                  )}
                  {parsed.constraints.preferredWeaponSubtypes.map((w) => (
                    <span key={`wpn-${w}`} className="feedback-chip">
                      Weapon: {w.replace('1h-', '1H ').replace('2h-', '2H ')}
                    </span>
                  ))}
                  {parsed.constraints.obtainableOnly && (
                    <span className="feedback-chip">Obtainable Only</span>
                  )}
                  {(parsed.constraints.hiddenSlots ?? []).map((slot) => (
                    <span key={`hide-${slot}`} className="feedback-chip">
                      {slot === 'head'
                        ? 'Helm'
                        : slot === 'shoulder'
                          ? 'Shoulders'
                          : slot === 'back'
                            ? 'Cloak'
                            : slot.charAt(0).toUpperCase() + slot.slice(1)}{' '}
                      Hidden
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!hasAiEnabled && (
        <div className="ai-mode-hint">
          <div className="ai-mode-hint__copy">
            <Sparkles size={14} />
            <span>
              <strong>Local Color-Harmony Mode:</strong> Matching keywords &amp; 3D armor texture colors offline. For full natural-language reading of nuanced descriptions, connect a free Gemini API key.
            </span>
          </div>
          <button
            type="button"
            className="btn-browse-db"
            onClick={onOpenAiSettings}
          >
            <Sparkles size={13} />
            <span>Enable Gemini AI</span>
          </button>
        </div>
      )}

      {/* Live Parsed Intent & Character Parameter Override Strip */}
      <div className="intent-bar" aria-label="Detected Character and Theme Parameters">
        <div className="intent-field">
          <label htmlFor="select-race">Race (Wowhead ID)</label>
          <select
            id="select-race"
            value={parsed.race.id}
            onChange={(e) => onOverrideRace(Number(e.target.value))}
          >
            {RACES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (race={r.id})
              </option>
            ))}
          </select>
        </div>

        <div className="intent-field">
          <label htmlFor="select-gender">Body / Gender</label>
          <select
            id="select-gender"
            value={parsed.gender}
            onChange={(e) => onOverrideGender(Number(e.target.value) as 0 | 1)}
          >
            <option value={0}>Male · Body 1 (gender=0)</option>
            <option value={1}>Female · Body 2 (gender=1)</option>
          </select>
        </div>

        {parsed.gender === 0 && (parsed.race.id === 2 || parsed.race.id === 36) && (
          <div className="intent-field">
            <label htmlFor="select-posture">Posture</label>
            <select
              id="select-posture"
              value={posture}
              onChange={(e) => onOverridePosture(e.target.value as CharacterPosture)}
            >
              <option value="upright">Upright (Straight Back)</option>
              <option value="hunched">Hunched (Classic Orc)</option>
            </select>
          </div>
        )}

        <div className="intent-field">
          <label htmlFor="select-class">Class &amp; Armor</label>
          <select
            id="select-class"
            value={parsed.wowClass.id}
            onChange={(e) => onOverrideClass(Number(e.target.value))}
          >
            {CLASSES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.armorType})
              </option>
            ))}
          </select>
        </div>

        <label
          className="legacy-check"
          htmlFor="check-legacy-veteran"
          title="Allow retired/unobtainable items (Elite PvP, Mage Tower, Challenge Mode) in recommendations"
        >
          <input
            id="check-legacy-veteran"
            type="checkbox"
            checked={parsed.includeLegacyIfEarned}
            onChange={(e) => onToggleLegacy(e.target.checked)}
          />
          <span>Include Unobtainable / Retired Gear</span>
        </label>
      </div>
    </section>
  );
}
