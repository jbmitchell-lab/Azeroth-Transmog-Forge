import jQuery from 'jquery';

export interface BackendCapabilities {
  ok: boolean;
  modelViewerProxy: boolean;
  tooltipProxy: boolean;
  serverGeminiConfigured: boolean;
  expandedCatalogCount: number;
}

export interface TooltipIconMeta {
  id: number;
  name: string | null;
  quality: number | null;
  icon: string | null;
  iconUrl: string | null;
}

export interface ZamModelViewerInstance {
  destroy: () => void;
  method: (name: string, args?: unknown) => unknown;
  setZoom?: (zoom: number) => void;
  setOffset?: (x: number, y: number) => void;
  renderer?: {
    distance?: number;
    azimuth?: number;
    zenith?: number;
    setTranslation?: (x: number, y: number, z: number) => void;
  };
}

export interface ZamModelViewerOptions {
  type: number;
  contentPath: string;
  container: JQuery<HTMLElement>;
  aspect: number;
  hd?: boolean;
  models: {
    id: number;
    type: number;
  };
  items?: [number, number][];
  charCustomization?: {
    options: { optionId: number; choiceId: number }[];
    sheathMain?: number;
    sheathOff?: number;
  };
}

declare global {
  interface Window {
    $?: typeof jQuery;
    jQuery?: typeof jQuery;
    WH?: {
      debug?: (...args: unknown[]) => void;
      defaultAnimation?: string;
      WebP?: { getImageExtension: () => string };
      Tooltips?: { refreshLinks?: () => void };
      [key: string]: unknown;
    };
    whTooltips?: {
      colorLinks?: boolean;
      iconizeLinks?: boolean;
      renameLinks?: boolean;
    };
    ZamModelViewer?: new (options: ZamModelViewerOptions) => ZamModelViewerInstance;
  }
}

let capabilitiesPromise: Promise<BackendCapabilities> | null = null;
let viewerRuntimePromise: Promise<boolean> | null = null;
let tooltipsLoaded = false;

const customizationCache = new Map<
  number,
  Promise<{ optionId: number; choiceId: number }[]>
>();
const iconMetaCache = new Map<string, Promise<TooltipIconMeta | null>>();

/**
 * Checks whether our Express backend (/api/health) is running alongside the frontend.
 * Returns { ok: false, ... } cleanly when hosted on static-only GitHub Pages.
 */
export function getBackendCapabilities(): Promise<BackendCapabilities> {
  if (capabilitiesPromise) return capabilitiesPromise;

  capabilitiesPromise = fetch('/api/health', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Not JSON');
      }
      const data = (await res.json()) as Partial<BackendCapabilities>;
      return {
        ok: Boolean(data.ok),
        modelViewerProxy: Boolean(data.modelViewerProxy),
        tooltipProxy: Boolean(data.tooltipProxy),
        serverGeminiConfigured: Boolean(data.serverGeminiConfigured),
        expandedCatalogCount: Number(data.expandedCatalogCount || 0),
      };
    })
    .catch(() => ({
      ok: false,
      modelViewerProxy: false,
      tooltipProxy: false,
      serverGeminiConfigured: false,
      expandedCatalogCount: 0,
    }));

  return capabilitiesPromise;
}

/**
 * Loads official Wowhead hover tooltips script (works both full-stack and on static GitHub Pages).
 */
export function ensureWowheadTooltipsScript(): Promise<void> {
  if (tooltipsLoaded) return Promise.resolve();
  if (typeof window === 'undefined') return Promise.resolve();

  return new Promise((resolve) => {
    window.whTooltips = {
      colorLinks: false,
      iconizeLinks: false,
      renameLinks: false,
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-forge-wh-tooltips="true"]'
    );
    if (existing) {
      tooltipsLoaded = true;
      resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://wow.zamimg.com/js/tooltips.js';
    script.async = true;
    script.dataset.forgeWhTooltips = 'true';
    script.onload = () => {
      tooltipsLoaded = true;
      resolve();
    };
    script.onerror = () => {
      // Non-fatal if offline or blocked
      tooltipsLoaded = true;
      resolve();
    };
    document.head.appendChild(script);
  });
}

export function refreshWowheadTooltips(): void {
  try {
    window.WH?.Tooltips?.refreshLinks?.();
  } catch {
    // Ignore if tooltip runtime not yet ready
  }
}

let whGuardInstalled = false;
let webglPreservePatched = false;

function ensureWebGLPreserveDrawingBuffer(): void {
  if (webglPreservePatched || typeof HTMLCanvasElement === 'undefined') return;
  const origGetContext = HTMLCanvasElement.prototype.getContext as unknown as (
    this: HTMLCanvasElement,
    type: string,
    attrs?: Record<string, unknown>
  ) => RenderingContext | null;
  if (typeof origGetContext !== 'function') return;
  webglPreservePatched = true;
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value(this: HTMLCanvasElement, type: string, attrs?: Record<string, unknown>) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
        return origGetContext.call(this, type, { ...(attrs || {}), preserveDrawingBuffer: true });
      }
      return origGetContext.call(this, type, attrs);
    },
  });
}

/**
 * Ensures window.jQuery, window.$, and window.WH (debug, defaultAnimation, WebP) stay intact
 * even if Wowhead's async tooltips.js / basic.js later replaces window.WH.
 */
export function ensureWHCompatibilityGuard(): void {
  if (typeof window === 'undefined') return;
  ensureWebGLPreserveDrawingBuffer();
  window.jQuery = jQuery;
  window.$ = jQuery;

  const augment = (obj: Record<string, unknown>) => {
    if (typeof obj.debug !== 'function') {
      obj.debug = () => {};
    }
    if (!obj.defaultAnimation) {
      obj.defaultAnimation = 'Stand';
    }
    const webp = obj.WebP as { getImageExtension?: () => string } | undefined;
    if (!webp || typeof webp.getImageExtension !== 'function') {
      obj.WebP = { getImageExtension: () => '.webp' };
    }
    return obj;
  };

  if (whGuardInstalled) {
    if (window.WH && typeof window.WH === 'object') {
      augment(window.WH as Record<string, unknown>);
    }
    return;
  }

  let currentWH: Record<string, unknown> = augment(
    (window.WH && typeof window.WH === 'object'
      ? (window.WH as Record<string, unknown>)
      : {}) as Record<string, unknown>
  );

  try {
    Object.defineProperty(window, 'WH', {
      configurable: true,
      enumerable: true,
      get() {
        return augment(currentWH);
      },
      set(next: unknown) {
        if (next && typeof next === 'object') {
          currentWH = augment(next as Record<string, unknown>);
        }
      },
    });
    whGuardInstalled = true;
  } catch {
    window.WH = currentWH;
  }
}

/**
 * Loads jQuery global, protects window.WH against tooltips.js overwrites,
 * and loads ZamModelViewer via our backend proxy (/api/modelviewer/viewer/viewer.min.js).
 */
export function ensureZamModelViewerLoaded(): Promise<boolean> {
  if (viewerRuntimePromise) return viewerRuntimePromise;

  viewerRuntimePromise = (async () => {
    const caps = await getBackendCapabilities();
    if (!caps.ok || !caps.modelViewerProxy) {
      return false;
    }

    ensureWHCompatibilityGuard();
    await ensureWowheadTooltipsScript();
    ensureWHCompatibilityGuard();

    if (typeof window.ZamModelViewer === 'function') {
      return true;
    }

    return new Promise<boolean>((resolve) => {
      const script = document.createElement('script');
      script.src = '/api/modelviewer/viewer/viewer.min.js';
      script.async = true;
      script.onload = () => {
        ensureWHCompatibilityGuard();
        resolve(typeof window.ZamModelViewer === 'function');
      };
      script.onerror = () => {
        resolve(false);
      };
      document.head.appendChild(script);
    });
  })();

  return viewerRuntimePromise;
}

/**
 * Maps Blizzard Race ID + Gender (0=Male, 1=Female) to Blizzard ChrModelID used by ZamModelViewer.
 */
export function getChrModelId(raceId: number, gender: 0 | 1): number {
  if (raceId === 52 || raceId === 70) {
    // Dracthyr dragon form
    return 89;
  }
  if (raceId === 84 || raceId === 85) {
    // Earthen
    return gender === 1 ? 196 : 195;
  }
  if (raceId === 24 || raceId === 25 || raceId === 26) {
    // Pandaren
    return gender === 1 ? 48 : 47;
  }
  return raceId * 2 - 1 + gender;
}

interface RawCustOption {
  Id: number;
  Name?: string;
  Choices?: { Id: number; Name?: string }[];
}

/**
 * Fetches default character customization choices for a Blizzard ChrModelID via our proxy,
 * selecting heroic defaults (e.g. ember hair & braided beard for Dark Iron Dwarf instead of bald).
 */
export function getDefaultCharCustomization(
  chrModelId: number
): Promise<{ optionId: number; choiceId: number }[]> {
  const existing = customizationCache.get(chrModelId);
  if (existing) return existing;

  const promise = fetch(`/api/modelviewer/meta/charactercustomization/${chrModelId}.json`)
    .then(async (res) => {
      if (!res.ok) return [];
      const json = (await res.json()) as { Options?: RawCustOption[] };
      const options = json.Options ?? [];
      const pairs: { optionId: number; choiceId: number }[] = [];

      for (const opt of options) {
        if (!opt.Choices || opt.Choices.length === 0) continue;
        const optName = (opt.Name || '').toLowerCase();
        let picked = opt.Choices[0];

        // Avoid bald / "Extinguished" / "None" hair & beard when a styled choice exists
        if (
          optName.includes('hair style') ||
          optName.includes('facial hair') ||
          optName.includes('beard')
        ) {
          const nonEmpty = opt.Choices.find((c) => {
            const cn = (c.Name || '').toLowerCase();
            return cn && !cn.includes('none') && !cn.includes('bald') && !cn.includes('extinguished');
          });
          if (nonEmpty) picked = nonEmpty;
          else if (opt.Choices.length > 1) picked = opt.Choices[1];
        }

        pairs.push({ optionId: opt.Id, choiceId: picked.Id });
      }
      return pairs;
    })
    .catch(() => []);

  customizationCache.set(chrModelId, promise);
  return promise;
}

/**
 * Fetches official WoW item icon metadata via our cached backend tooltip proxy.
 */
export function fetchItemTooltipMeta(
  itemId: number,
  bonusId?: number
): Promise<TooltipIconMeta | null> {
  const key = bonusId ? `${itemId}:${bonusId}` : String(itemId);
  const existing = iconMetaCache.get(key);
  if (existing) return existing;

  const promise = getBackendCapabilities().then(async (caps) => {
    if (!caps.ok || !caps.tooltipProxy) return null;
    try {
      const url = `/api/wowhead/tooltip/${itemId}${bonusId ? `?bonus=${bonusId}` : ''}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      return (await res.json()) as TooltipIconMeta;
    } catch {
      return null;
    }
  });

  iconMetaCache.set(key, promise);
  return promise;
}
