import { useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';

interface GeminiSettingsModalProps {
  open: boolean;
  currentKey: string;
  onSaveKey: (key: string) => void;
  onClose: () => void;
}

export function GeminiSettingsModal({
  open,
  currentKey,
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
            <h2 id="settings-modal-title">AI Forge Settings (Optional BYOK)</h2>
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
          The Forge runs immediately offline using its built-in natural-language parser and
          verified Blizzard item database. Optionally supply a <strong>Gemini API Key</strong>{' '}
          (stored locally in your browser) to layer live <code>gemini-2.5-flash</code>{' '}
          art-direction critiques and bespoke outfit titles on top of our verified item IDs.
        </p>

        <label className="modal-label" htmlFor="gemini-api-key-input">
          Gemini API Key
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
            Strict grounding enabled: Gemini only critiques and titles builds composed from
            verified Blizzard Item IDs so Wowhead links never break.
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
