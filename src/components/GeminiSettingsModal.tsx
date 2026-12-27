import { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, X } from 'lucide-react';

interface GeminiSettingsModalProps {
  open: boolean;
  currentKey: string;
  serverGeminiConfigured: boolean;
  catalogSize: number;
  onSaveKey: (key: string) => void;
  onClose: () => void;
}

export function GeminiSettingsModal({
  open,
  currentKey,
  serverGeminiConfigured,
  catalogSize,
  onSaveKey,
  onClose,
}: GeminiSettingsModalProps) {
  const [draft, setDraft] = useState(currentKey);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <div className="modal-card__title-wrap">
            <KeyRound size={18} />
            <h2 id="settings-modal-title">AI Artificer Settings (Gemini 2.5 Flash)</h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        <p className="modal-copy">
          <strong>Without an API key (Built-In Mode):</strong> The Forge runs immediately using its
          local constraint engine (detecting race, class, kilts vs. pants, weapon types, colors, and
          availability across <strong>{catalogSize.toLocaleString()} verified Blizzard DB2 items</strong>).
        </p>

        <p className="modal-copy">
          <strong>With a Gemini API key (Two-Stage AI Director):</strong> Live{' '}
          <code>gemini-3.5-flash-lite</code> reads nuanced lore, mood, and silhouette descriptions that
          keyword rules miss, then <strong>actively selects real verified Blizzard Item IDs</strong>{' '}
          from our DB2 catalog across all 11 slots and explains how the pieces work together.
        </p>

        {serverGeminiConfigured && (
          <div className="modal-note modal-note--active">
            <CheckCircle2 size={15} />
            <span>
              <strong>Server-side Gemini is already active!</strong> Your backend has{' '}
              <code>GEMINI_API_KEY</code> configured, so you don’t need to paste a key here unless
              you want to override it with your own.
            </span>
          </div>
        )}

        <label className="modal-label" htmlFor="gemini-api-key-input">
          Personal Gemini API Key (optional override, stored only in your browser)
        </label>
        <input
          id="gemini-api-key-input"
          type="password"
          className="modal-input"
          placeholder="AIza..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />

        <div className="modal-note">
          <ShieldCheck size={15} />
          <span>
            Strict grounding enforced: Gemini can only pick verified Blizzard Item IDs from our
            live DB2 catalog, so both the 3D in-game model and Wowhead Dressing Room links stay 100%
            accurate.
          </span>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setDraft('');
              onSaveKey('');
              onClose();
            }}
          >
            Clear Key
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              onSaveKey(draft);
              onClose();
            }}
          >
            Save &amp; Apply
          </button>
        </div>
      </div>
    </div>
  );
}
