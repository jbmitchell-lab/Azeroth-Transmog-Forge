import type { FormEvent } from 'react';
import { Hammer, Search, Sparkles } from 'lucide-react';
import { CLASSES, EXAMPLE_PROMPTS, RACES, THEME_PALETTES } from '../data/wowMetadata';
import type { ParsedPrompt, WowTheme } from '../types/transmog';

interface PromptForgeBarProps {
  promptValue: string;
  onPromptChange: (value: string) => void;
  onSubmitPrompt: (promptText: string) => void;
  parsed: ParsedPrompt;
  onOverrideRace: (raceId: number) => void;
  onOverrideGender: (gender: 0 | 1) => void;
  onOverrideClass: (classId: number) => void;
  onOverrideTheme: (theme: WowTheme) => void;
  onToggleLegacy: (include: boolean) => void;
  isEnhancingAi: boolean;
}

export function PromptForgeBar({
  promptValue,
  onPromptChange,
  onSubmitPrompt,
  parsed,
  onOverrideRace,
  onOverrideGender,
  onOverrideClass,
  onOverrideTheme,
  onToggleLegacy,
  isEnhancingAi,
}: PromptForgeBarProps) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!promptValue.trim()) return;
    onSubmitPrompt(promptValue);
  };

  return (
    <section className="prompt-forge" aria-label="Natural-Language Transmog Request">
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
            placeholder='Describe any mog, e.g. "create a lightning themed transmog for my dark iron elemental shaman"'
          />
          <button
            id="btn-forge-transmog"
            type="submit"
            className="btn-primary"
            disabled={isEnhancingAi}
          >
            {isEnhancingAi ? <Sparkles size={16} /> : <Hammer size={16} />}
            <span>{isEnhancingAi ? 'Forging…' : 'Forge Concepts'}</span>
          </button>
        </div>
      </form>

      {/* Preset Prompt Chips */}
      <div className="preset-row" aria-label="Curated Example Prompts">
        <span className="preset-row__label">Presets:</span>
        <div className="preset-chips">
          {EXAMPLE_PROMPTS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={`preset-chip ${
                promptValue.toLowerCase() === preset.prompt.toLowerCase()
                  ? 'preset-chip--active'
                  : ''
              }`}
              onClick={() => {
                onPromptChange(preset.prompt);
                onSubmitPrompt(preset.prompt);
              }}
            >
              <span>{preset.label}</span>
              <span className="preset-chip__tag">{preset.tag}</span>
            </button>
          ))}
        </div>
      </div>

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

        <div className="intent-field">
          <label htmlFor="select-theme">Primary Theme</label>
          <select
            id="select-theme"
            value={parsed.primaryTheme}
            onChange={(e) => onOverrideTheme(e.target.value as WowTheme)}
          >
            {Object.values(THEME_PALETTES).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <label className="legacy-check" htmlFor="check-legacy-veteran">
          <input
            id="check-legacy-veteran"
            type="checkbox"
            checked={parsed.includeLegacyIfEarned}
            onChange={(e) => onToggleLegacy(e.target.checked)}
          />
          <span>Veteran Legacy Mode</span>
        </label>
      </div>
    </section>
  );
}
