import { Sparkles, SlidersHorizontal } from 'lucide-react';

interface ForgeHeaderProps {
  hasGeminiKey: boolean;
  engineMode: 'grounded-local' | 'gemini-enhanced';
  onOpenSettings: () => void;
}

export function ForgeHeader({
  hasGeminiKey,
  engineMode,
  onOpenSettings,
}: ForgeHeaderProps) {
  return (
    <header className="forge-header">
      <div className="forge-header__brand">
        <div className="forge-crest" aria-hidden="true">
          <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
            <path
              d="M20 3L35 11.5V28.5L20 37L5 28.5V11.5L20 3Z"
              stroke="#d8a750"
              strokeWidth="1.6"
              fill="#151a22"
            />
            <path
              d="M11 16H29L25.5 22.5H14.5L11 16Z"
              fill="#d8a750"
              fillOpacity="0.88"
            />
            <path
              d="M16 22.5H24L25.5 28.5H14.5L16 22.5Z"
              fill="#9c7532"
            />
            <path
              d="M20 8.5L22.5 13.5H17.5L20 8.5Z"
              fill="#38c8ff"
            />
          </svg>
        </div>
        <div>
          <h1 className="forge-header__title">Azeroth Transmog Forge</h1>
          <p className="forge-header__subtitle">
            Data-Grounded Outfit Synthesizer &amp; 3D Dressing Room Engine
          </p>
        </div>
      </div>

      <div className="forge-header__actions">
        <div className="engine-status" title="Active Generation Engine">
          <Sparkles size={14} />
          <span>
            {engineMode === 'gemini-enhanced'
              ? 'Gemini AI + Verified Catalog'
              : 'Verified DBC Catalog Engine'}
          </span>
        </div>
        <button
          id="btn-open-settings"
          type="button"
          className={`btn-secondary ${hasGeminiKey ? 'btn-secondary--configured' : ''}`}
          onClick={onOpenSettings}
        >
          <SlidersHorizontal size={14} />
          <span>{hasGeminiKey ? 'Gemini Key Active' : 'AI Settings'}</span>
        </button>
      </div>
    </header>
  );
}
