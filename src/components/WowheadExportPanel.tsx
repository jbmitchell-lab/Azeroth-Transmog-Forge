import { useState } from 'react';
import { Check, Copy, ExternalLink, FileText, Terminal } from 'lucide-react';
import { EXPANSION_META, SLOT_ORDER } from '../data/wowMetadata';
import type { TransmogApproach } from '../types/transmog';

interface WowheadExportPanelProps {
  approach: TransmogApproach;
  hideHead: boolean;
  hideBack: boolean;
  onExportSignal?: (event: 'export-macro' | 'wowhead-3d') => void;
}

export function WowheadExportPanel({
  approach,
  hideHead,
  hideBack,
  onExportSignal,
}: WowheadExportPanelProps) {
  const [copiedType, setCopiedType] = useState<'url' | 'macro' | 'markdown' | null>(null);

  const copyText = async (text: string, type: 'url' | 'macro' | 'markdown') => {
    onExportSignal?.('export-macro');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // Fallback if clipboard permissions blocked
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    }
  };

  const buildMarkdownList = () => {
    const lines = [
      `### ${approach.conceptName} (${approach.title})`,
      `**Wowhead 3D Dressing Room:** ${approach.wowheadUrl}`,
      `**Parameters:** \`${approach.wowheadParamsDisplay}\``,
      '',
      '| Slot | Item | Expansion | Availability | Source |',
      '| --- | --- | --- | --- | --- |',
    ];
    for (const meta of SLOT_ORDER) {
      if ((meta.slot === 'head' && hideHead) || (meta.slot === 'back' && hideBack)) continue;
      const entry = approach.slots[meta.slot];
      if (!entry) continue;
      const exp = EXPANSION_META[entry.item.expansion].shortName;
      lines.push(
        `| ${meta.label} | [${entry.item.name}](https://www.wowhead.com/item=${entry.item.id}) | ${exp} | ${entry.item.source.category} | ${entry.item.source.sourceLabel} (${entry.item.source.encounterOrVendor}) |`
      );
    }
    return lines.join('\n');
  };

  return (
    <section className="wowhead-panel" aria-label="Direct 3D Wowhead Integration and Audit">
      <div className="wowhead-panel__header">
        <div>
          <span className="panel-eyebrow">DIRECT 3D WOWHEAD INTEGRATION</span>
          <h3 className="panel-title">Client-Side Dressing Room &amp; Audit</h3>
        </div>
        <code className="wowhead-params">{approach.wowheadParamsDisplay}</code>
      </div>

      {/* Primary Action */}
      <div className="wowhead-cta-row">
        <a
          id="link-wowhead-dressing-room"
          href={approach.wowheadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-wowhead"
          onClick={() => onExportSignal?.('wowhead-3d')}
        >
          <ExternalLink size={16} />
          <span>Inspect in Wowhead 3D Dressing Room</span>
        </a>
      </div>

      {/* Encoded URL preview */}
      <div className="url-preview-box">
        <code className="url-preview-code" title={approach.wowheadUrl}>
          {approach.wowheadUrl}
        </code>
      </div>

      {/* Copy Actions */}
      <div className="export-actions">
        <button
          id="btn-copy-wowhead-url"
          type="button"
          className="export-btn"
          onClick={() => copyText(approach.wowheadUrl, 'url')}
        >
          {copiedType === 'url' ? <Check size={14} /> : <Copy size={14} />}
          <span>{copiedType === 'url' ? 'URL Copied' : 'Copy 3D URL'}</span>
        </button>

        <button
          id="btn-copy-ingame-macro"
          type="button"
          className="export-btn"
          onClick={() => copyText(approach.ingameOutfitMacro, 'macro')}
        >
          {copiedType === 'macro' ? <Check size={14} /> : <Terminal size={14} />}
          <span>{copiedType === 'macro' ? 'Macro Copied' : 'Copy In-Game /run'}</span>
        </button>

        <button
          id="btn-copy-markdown"
          type="button"
          className="export-btn"
          onClick={() => copyText(buildMarkdownList(), 'markdown')}
        >
          {copiedType === 'markdown' ? <Check size={14} /> : <FileText size={14} />}
          <span>{copiedType === 'markdown' ? 'Table Copied' : 'Copy Markdown'}</span>
        </button>
      </div>

      {/* Fidelity & Availability Breakdown */}
      <div className="audit-grid">
        <div className="audit-stat">
          <span className="audit-stat__label">Pixel Density</span>
          <strong className="audit-stat__val">{approach.metrics.averageFidelity}/100</strong>
          <span className="audit-stat__sub">
            {approach.metrics.modernPolyPercent}% Legion–Midnight HD
          </span>
        </div>

        <div className="audit-stat">
          <span className="audit-stat__label">Expansion Spread</span>
          <strong className="audit-stat__val">
            {approach.metrics.uniqueExpansions.length} Eras
          </strong>
          <span className="audit-stat__sub">
            {approach.metrics.uniqueExpansions
              .map((e) => EXPANSION_META[e].shortName)
              .join(' · ')}
          </span>
        </div>

        <div className="audit-stat">
          <span className="audit-stat__label">Availability</span>
          <div className="avail-counts">
            <span className="avail-dot avail-dot--now">
              {approach.metrics.obtainableNowCount} Now
            </span>
            {approach.metrics.seasonalCount > 0 && (
              <span className="avail-dot avail-dot--seasonal">
                {approach.metrics.seasonalCount} Seasonal
              </span>
            )}
            {approach.metrics.legacyCount > 0 && (
              <span className="avail-dot avail-dot--legacy">
                {approach.metrics.legacyCount} Legacy
              </span>
            )}
          </div>
          <span className="audit-stat__sub">
            {approach.metrics.lowPolyFlagCount === 0
              ? 'Zero low-res warnings'
              : `${approach.metrics.lowPolyFlagCount} low-poly flagged`}
          </span>
        </div>
      </div>
    </section>
  );
}
