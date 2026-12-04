import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AssetRef, Configuration, PriceQuote, ProductDefinition } from '../core/types';
import {
  createDefaultConfiguration,
  historyReducer,
  isConfiguration,
  type HistoryState,
} from '../core/state/configuration';
import { buildPriceRequest } from '../core/state/customizationSummary';
import { pricingProvider } from '../core/pricing/pricingService';
import { loadModel, type LoadedModel } from '../core/three/modelLoader';
import { renderAtlas, type ImageCache } from '../core/render/designRenderer';
import { scaleAffine } from '../core/geometry/affine';

const storageKey = (productId: string) => `configurator:v1:${productId}`;

function loadStored(product: ProductDefinition): Configuration | null {
  try {
    const raw = localStorage.getItem(storageKey(product.id));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return isConfiguration(parsed, product) ? parsed : null;
  } catch {
    return null;
  }
}

/** Configuration state with undo/redo and debounced autosave. */
export function useConfigurationState(product: ProductDefinition) {
  const [state, dispatch] = useReducer(
    historyReducer,
    product,
    (p): HistoryState => ({ past: [], present: loadStored(p) ?? createDefaultConfiguration(p), future: [] }),
  );
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(storageKey(product.id), JSON.stringify(state.present));
      } catch {
        /* quota exceeded (large artwork) – autosave is best effort */
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [state.present, product.id]);
  return { state, config: state.present, dispatch };
}

/** Loads the model for the current size option. Keeps showing the previous model while loading. */
export function useProductModel(product: ProductDefinition, modelKey: string) {
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const binding = product.models[modelKey];
    if (!binding) {
      setError(`No model for "${modelKey}"`);
      return;
    }
    let cancelled = false;
    setProgress(0);
    setError(null);
    loadModel(binding, product, (p) => !cancelled && setProgress(p))
      .then((m) => {
        if (!cancelled) {
          setModel(m);
          setProgress(1);
        }
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    // Warm the cache for the other sizes once the first one is ready.
    return () => {
      cancelled = true;
    };
  }, [product, modelKey]);
  return { model, progress, error, loading: !model || model.url !== product.models[modelKey]?.url };
}

/** Decodes artwork assets into drawable images; `version` bumps when one finishes loading. */
export function useAssetImages(assets: Record<string, AssetRef>) {
  const cache = useRef<ImageCache>(new Map());
  const [version, setVersion] = useState(0);
  useEffect(() => {
    for (const asset of Object.values(assets)) {
      if (cache.current.has(asset.id)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        cache.current.set(asset.id, img);
        setVersion((v) => v + 1);
      };
      img.src = asset.src;
    }
  }, [assets]);
  return { images: cache.current, version };
}

/** Bumps when web fonts finish loading so canvases re-render with the right glyphs. */
export function useFontsVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    document.fonts?.addEventListener?.('loadingdone', bump);
    document.fonts?.ready.then(bump);
    return () => document.fonts?.removeEventListener?.('loadingdone', bump);
  }, []);
  return version;
}

/**
 * Renders the print texture (UV atlas) whenever the design changes.
 * Re-renders are coalesced to one per animation frame.
 */
export function useDesignTexture(
  model: LoadedModel | null,
  config: Configuration,
  product: ProductDefinition,
  images: ImageCache,
  deps: unknown[],
  onRendered: () => void,
) {
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    const size = Math.min(product.textureSize, window.innerWidth < 700 ? 1024 : product.textureSize);
    c.width = c.height = size;
    return c;
  }, [product.textureSize]);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;

  useEffect(() => {
    if (!model) return;
    const raf = requestAnimationFrame(() => {
      const ctx = canvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      renderAtlas(ctx, model.surface, config, product, images, {
        view: scaleAffine(canvas.width),
        background: config.sections[product.sections[0].id]?.color ?? product.defaultSectionColor,
        bleedPx: canvas.width / 400,
      });
      onRenderedRef.current();
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, config, product, images, canvas, ...deps]);

  return canvas;
}

/** Debounced price quote from the pricing API. */
export function usePriceQuote(config: Configuration, product: ProductDefinition) {
  const request = useMemo(() => buildPriceRequest(config, product), [config, product]);
  const key = JSON.stringify(request);
  const [quote, setQuote] = useState<PriceQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    const t = window.setTimeout(() => {
      pricingProvider
        .quote(JSON.parse(key), ctrl.signal)
        .then((q) => {
          setQuote(q);
          setError(null);
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setError(e.message);
        })
        .finally(() => !ctrl.signal.aborted && setLoading(false));
    }, 200);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [key]);
  return { quote, loading, error };
}
