import { type FormEvent } from 'react';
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
  Swords,
  UserCheck,
  X,
} from 'lucide-react';
import { CLASSES, RACES } from '../data/wowMetadata';
import type {
  CharacterAnchorState,
  CharacterPosture,
  ParsedPrompt,
  ForgeQualityMode,
  VisualIntentSummary,
  WowRegion,
} from '../types/transmog';
import { CharacterSwitcherDropdown } from './CharacterSwitcherDropdown';

interface PromptForgeBarProps {
  qualityMode: ForgeQualityMode;
  onQualityModeChange: (mode: ForgeQualityMode) => void;
  visualIntent?: VisualIntentSummary;
  optimizationWarnings?: string[];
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
  hasLegionArtifacts: boolean;
  activeArtifactLabel?: string | null;
  activeArtifactSwatch?: string | null;
  onOpenArtifactPicker: () => void;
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
  qualityMode, onQualityModeChange, visualIntent, optimizationWarnings,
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
  hasLegionArtifacts,
  activeArtifactLabel,
  activeArtifactSwatch,
  onOpenArtifactPicker,
}: PromptForgeBarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmitPrompt(promptValue);
  };

  const activeRegion =
    characterAnchor.profile?.region ?? characterAnchor.reference?.region ?? 'us';

  const isBusy = isForging || isEnhancingAi || characterAnchor.status === 'loading';
  const hasResolvedChar = characterAnchor.status === 'resolved' && Boolean(characterAnchor.profile);
  const showOrcPosture = parsed.gender === 0 && (parsed.race.id === 2 || parsed.race.id === 36);

  return (
    <section className="prompt-forge" aria-label="Natural-Language Transmog Request">
      {/* Compact Character Bar + Active Character Info (Combined right above the prompt!) */}
      <div className="forge-char-strip">
        <CharacterSwitcherDropdown
          characterAnchor={characterAnchor}
          onImportCharacter={onImportCharacter}
          onDetachCharacter={onDetachCharacter}
        />

        {characterAnchor.status === 'loading' && characterAnchor.reference && (
          <div className="char-strip-inline char-strip-inline--loading" role="status">
            <Loader2 size={14} className="spin-icon" />
            <span>
              Resolving <strong>{characterAnchor.reference.name}</strong> ({characterAnchor.reference.realmName} · {characterAnchor.reference.region.toUpperCase()})…
            </span>
            <button type="button" className="anchor-close-btn" onClick={onDetachCharacter}>
              <X size={12} /> Cancel
            </button>
          </div>
        )}

        {hasResolvedChar && characterAnchor.profile && (
          <div className="char-strip-inline char-strip-inline--resolved" role="status">
            {characterAnchor.profile.thumbnailUrl && (
              <img
                src={characterAnchor.profile.thumbnailUrl}
                alt={`${characterAnchor.profile.name} portrait`}
                className="char-strip-avatar"
              />
            )}
            <div className="char-strip-meta">
              <span className="mode-pill mode-pill--anchored">
                <UserCheck size={11} />
                {characterAnchor.profile.provider === 'blizzard-api' ? 'Armory' : 'Raider.IO'}
              </span>
              <strong>{characterAnchor.profile.raceName}</strong>
              <span>· {characterAnchor.profile.activeSpecName} {characterAnchor.profile.className}</span>
              {characterAnchor.profile.equippedWeaponMode && (
                <span>· {formatWeaponModeLabel(characterAnchor.profile.equippedWeaponMode)}</span>
              )}
              {characterAnchor.profile.profileUrl && (
                <a
                  href={characterAnchor.profile.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="character-anchor__link"
                >
                  Armory <ExternalLink size={11} />
                </a>
              )}
            </div>
            <div className="char-strip-actions">
              {hasLegionArtifacts && (
                <button
                  type="button"
                  className={`char-strip-artifact-btn ${activeArtifactLabel ? 'char-strip-artifact-btn--active' : ''}`}
                  onClick={onOpenArtifactPicker}
                  title="Choose a Legion Artifact weapon appearance (saved per character)"
                >
                  {activeArtifactSwatch ? (
                    <span
                      className="char-strip-artifact-dot"
                      style={{ backgroundColor: activeArtifactSwatch }}
                    />
                  ) : (
                    <Swords size={12} />
                  )}
                  <span>{activeArtifactLabel || 'Legion Artifact'}</span>
                </button>
              )}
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
              {showOrcPosture && (
                <select
                  aria-label="Posture"
                  className="char-strip-posture"
                  value={posture}
                  onChange={(e) => onOverridePosture(e.target.value as CharacterPosture)}
                >
                  <option value="upright">Upright</option>
                  <option value="hunched">Hunched</option>
                </select>
              )}
              <label
                className="legacy-check legacy-check--compact"
                htmlFor="check-legacy-veteran"
                title="Allow retired/unobtainable items (Elite PvP, Mage Tower, Challenge Mode)"
              >
                <input
                  id="check-legacy-veteran"
                  type="checkbox"
                  checked={parsed.includeLegacyIfEarned}
                  onChange={(e) => onToggleLegacy(e.target.checked)}
                />
                <span>Include Retired</span>
              </label>
            </div>
          </div>
        )}

        {(characterAnchor.status === 'not-found' || characterAnchor.status === 'error') && (
          <div className="char-strip-inline char-strip-inline--error" role="status">
            <AlertCircle size={14} className="anchor-warn-icon" />
            <span>
              <strong>{characterAnchor.reference?.name}</strong>: {characterAnchor.errorMessage}
            </span>
            <button type="button" className="anchor-close-btn" onClick={onRetryAnchor}>
              <RefreshCw size={12} /> Retry
            </button>
            <button type="button" className="anchor-close-btn" onClick={onDetachCharacter}>
              <X size={12} /> General
            </button>
          </div>
        )}

        {characterAnchor.status === 'idle' && (
          <div className="char-strip-general-hint">
            <Shield size={13} />
            <span>General Model Mode — customize race, body type &amp; class below, or load a character.</span>
          </div>
        )}
      </div>

      {/* Armory Transmog Notice (Shown when Blizzard's Armory omitted transmogs or Legion Artifact weapons) */}
      {hasResolvedChar && characterAnchor.profile?.armoryTransmogWarning && (
        <div className="armory-transmog-warning" role="status">
          <AlertCircle size={14} />
          <span>{characterAnchor.profile.armoryTransmogWarning}</span>
          {hasLegionArtifacts && (
            <button
              type="button"
              className="armory-warning-artifact-btn"
              onClick={onOpenArtifactPicker}
            >
              <Swords size={12} />
              Choose Legion Artifact
            </button>
          )}
        </div>
      )}

      {hasResolvedChar && characterAnchor.profile?.blizzardNote && (
        <div className="character-anchor__bnet-note">
          <AlertCircle size={12} />
          <span>{characterAnchor.profile.blizzardNote}</span>
          <button type="button" className="bnet-note-btn" onClick={onOpenAiSettings}>
            Configure Blizzard API
          </button>
        </div>
      )}

      {/* Model Overrides — Shown ONLY in General Model Mode (hidden when an existing character is loaded) */}
      {!hasResolvedChar && (
        <div className="intent-bar" aria-label="General Model Character Parameters">
          <div className="intent-field">
            <label htmlFor="select-race">Race</label>
            <select
              id="select-race"
              value={parsed.race.id}
              onChange={(e) => onOverrideRace(Number(e.target.value))}
            >
              {RACES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div className="intent-field">
            <label htmlFor="select-gender">Body</label>
            <select
              id="select-gender"
              value={parsed.gender}
              onChange={(e) => onOverrideGender(Number(e.target.value) as 0 | 1)}
            >
              <option value={0}>Male · Body 1</option>
              <option value={1}>Female · Body 2</option>
            </select>
          </div>

          {showOrcPosture && (
            <div className="intent-field">
              <label htmlFor="select-posture">Posture</label>
              <select
                id="select-posture"
                value={posture}
                onChange={(e) => onOverridePosture(e.target.value as CharacterPosture)}
              >
                <option value="upright">Upright</option>
                <option value="hunched">Hunched</option>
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
            <span>Include Retired Gear</span>
          </label>
        </div>
      )}

      {/* Prompt Entry Bar — Sits directly above Path 1-3 and the 3D Viewer */}
      <form className="prompt-form" onSubmit={handleSubmit}>
        <div className="prompt-input-wrap">
          <Search className="prompt-input-icon" size={18} aria-hidden="true" />
          <label htmlFor="transmog-prompt-input" className="sr-only">
            Describe your desired World of Warcraft transmog
          </label>
          <input
            id="transmog-prompt-input"
            type="text"
            className="prompt-input"
            value={promptValue}
            onChange={(e) => onPromptChange(e.target.value)}
            placeholder='Describe the look you want (e.g. "grizzled veteran with a 2H axe, subdued dark colors, no bulky shoulders")…'
          />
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
                ? 'Loading…'
                : isEnhancingAi
                  ? 'Curating…'
                  : isForging
                    ? 'Searching…'
                    : 'Discover Paths'}
            </span>
          </button>
        </div>
      </form>
      <div className="intent-bar">
        <div className="intent-field">
          <label htmlFor="forge-quality">Generation quality</label>
          <select id="forge-quality" value={qualityMode} onChange={e => onQualityModeChange(e.target.value as ForgeQualityMode)}>
            <option value="fast">Fast</option>
            <option value="visual">Visual matching</option>
            <option value="deep">Deep review</option>
          </select>
        </div>
        <span>{qualityMode === 'fast' ? 'Catalog and outfit ranking' : qualityMode === 'visual' ? 'Adds AI thumbnail comparison' : 'Adds thumbnail comparison and one rendered review'}</span>
      </div>
      {visualIntent && (
        <details className="ai-mode-hint">
          <summary>Interpretation of the last request</summary>
          <p>{visualIntent.fantasy}</p>
          <p>Dominant colors {visualIntent.dominantColors.join(', ') || 'unspecified'} · Accent colors {visualIntent.accentColors.join(', ') || 'unspecified'}</p>
          <p>Excluded colors {visualIntent.excludedColors.join(', ') || 'none'} · Hidden slots {visualIntent.hiddenSlots.join(', ') || 'none'}</p>
          <p>Edit the prompt above to correct the interpretation.</p>
        </details>
      )}
      {optimizationWarnings?.map(warning => <p className="armory-transmog-warning" key={warning}>{warning}</p>)}

      {/* Compact inline status strip (only while busy or as a subtle 1-line summary) */}
      {isBusy && (
        <div className="forge-inline-status forge-inline-status--busy" role="status" aria-live="polite">
          <Loader2 size={13} className="spin-icon" />
          <span>
            {characterAnchor.status === 'loading'
              ? 'Loading Armory character profile & equipped transmogs…'
              : isEnhancingAi
                ? 'Curating 3 cohesive paths with 3-color 3D palette matching…'
                : 'Searching verified Blizzard DB2 catalog…'}
          </span>
        </div>
      )}

      {!isBusy && lastForgedPrompt && (
        <div className="forge-inline-status" role="status">
          <CheckCircle2 size={13} className="forge-feedback__ok-icon" />
          <span className="forge-inline-status__prompt">
            Active brief: <em>&ldquo;{lastForgedPrompt}&rdquo;</em>
          </span>
          {(parsed.constraints.hiddenSlots ?? []).map((slot) => (
            <span key={`hide-${slot}`} className="feedback-chip">
              {slot === 'head' ? 'Helm' : slot === 'shoulder' ? 'Shoulders' : slot === 'back' ? 'Cloak' : slot} Hidden
            </span>
          ))}
        </div>
      )}

      {!hasAiEnabled && (
        <div className="ai-mode-hint">
          <div className="ai-mode-hint__copy">
            <Sparkles size={14} />
            <span>
              <strong>Local Color-Harmony Mode:</strong> Matching 3D armor palettes offline. Connect a free Gemini API key for full natural-language curation.
            </span>
          </div>
          <button type="button" className="btn-browse-db" onClick={onOpenAiSettings}>
            <Sparkles size={13} />
            <span>Enable Gemini AI</span>
          </button>
        </div>
      )}
    </section>
  );
}
