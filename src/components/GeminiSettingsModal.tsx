import { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, X } from 'lucide-react';
import { getSavedBlizzardCreds, saveBlizzardCreds } from '../engine/armoryClient';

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
  const [bnetId, setBnetId] = useState(() => getSavedBlizzardCreds().clientId);
  const [bnetSecret, setBnetSecret] = useState(() => getSavedBlizzardCreds().clientSecret);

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
            <h2 id="settings-modal-title">AI &amp; Blizzard Armory Settings</h2>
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
          <strong>Gemini AI Director:</strong> Connects live{' '}
          <code>gemini-3.5-flash-lite</code> (with automatic Flash fallback) to read nuanced
          descriptions and pick verified Blizzard Item IDs across{' '}
          <strong>{catalogSize.toLocaleString()} DB2 items</strong> using real 3D armor texture
          colors and visual silhouette attributes.
        </p>

        {serverGeminiConfigured && (
          <div className="modal-note modal-note--active">
            <CheckCircle2 size={15} />
            <span>
              <strong>Server-side Gemini is already active!</strong> Your backend has{' '}
              <code>GEMINI_API_KEY</code> configured.
            </span>
          </div>
        )}

        <label className="modal-label" htmlFor="gemini-api-key-input">
          Gemini API Key (stored only in your browser)
        </label>
        <input
          id="gemini-api-key-input"
          type="password"
          className="modal-input"
          placeholder="AIza..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />

        <hr className="modal-divider" />

        <p className="modal-copy">
          <strong>Blizzard Battle.net API (Optional — True Active In-Game Transmog):</strong>{' '}
          Raider.IO only exposes raw stat gear. Adding your Battle.net Client ID &amp; Secret
          (from{' '}
          <a
            href="https://develop.battle.net/access/clients"
            target="_blank"
            rel="noopener noreferrer"
          >
            develop.battle.net
          </a>
          ) lets <strong>Current Equipped</strong> render your character&apos;s exact active
          in-game transmog (including Shirt &amp; Tabard). Stored only in your browser.
        </p>

        <label className="modal-label" htmlFor="bnet-client-id-input">
          Blizzard Client ID
        </label>
        <input
          id="bnet-client-id-input"
          type="text"
          className="modal-input"
          placeholder="32-character Client ID"
          value={bnetId}
          onChange={(e) => setBnetId(e.target.value)}
        />

        <label className="modal-label" htmlFor="bnet-client-secret-input">
          Blizzard Client Secret
        </label>
        <input
          id="bnet-client-secret-input"
          type="password"
          className="modal-input"
          placeholder="Client Secret"
          value={bnetSecret}
          onChange={(e) => setBnetSecret(e.target.value)}
        />

        <div className="modal-note">
          <ShieldCheck size={15} />
          <span>
            Keys are saved only in your browser&apos;s localStorage and sent over HTTPS solely to
            this app&apos;s backend proxy — never committed to GitHub.
          </span>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setDraft('');
              setBnetId('');
              setBnetSecret('');
              saveBlizzardCreds('', '');
              onSaveKey('');
              onClose();
            }}
          >
            Clear All Keys
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              saveBlizzardCreds(bnetId, bnetSecret);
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
