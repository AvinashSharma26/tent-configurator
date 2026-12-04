import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Vec2 } from './core/types';
import { getProduct } from './products';
import {
  useAssetImages,
  useConfigurationState,
  useDesignTexture,
  useFontsVersion,
  usePriceQuote,
  useProductModel,
} from './hooks/useConfigurator';
import { createDefaultConfiguration, isConfiguration } from './core/state/configuration';
import { hitTestLayers, sectionAt } from './core/render/layerGeometry';
import { renderSectionFlat } from './core/render/designRenderer';
import type { SceneController } from './core/three/sceneController';
import { buildCartPayload, saveConfiguration, type CartResult } from './core/commerce/shopify';
import { createCommerceAdapter, embedded, getQueryParam, onParentMessage, postToParent } from './core/embed/bridge';
import { formatMoney } from './core/pricing/pricingService';
import { Editor2D } from './components/Editor2D';
import { Viewer3D } from './components/Viewer3D';
import { OptionsPanel } from './components/OptionsPanel';
import { CartDialog } from './components/CartDialog';
import { BackgroundPanel, LayersPanel, TextPanel, ToolRail, UploadsPanel, type ToolId } from './components/ToolPanels';

type Mode = '2d' | '3d';

const PDF_VIEWS = [
  { name: 'Front 3/4', azimuth: 32, elevation: 16 },
  { name: 'Front', azimuth: 0, elevation: 6 },
  { name: 'Side', azimuth: 90, elevation: 6 },
  { name: 'Top', azimuth: 25, elevation: 62 },
];

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export default function App() {
  const product = useMemo(() => getProduct(getQueryParam('product')), []);
  const { state, config, dispatch } = useConfigurationState(product);
  const [mode, setMode] = useState<Mode>('2d');
  const [tool, setTool] = useState<ToolId | null>('text');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState(product.sections[0].id);
  const [busy, setBusy] = useState<'cart' | 'pdf' | null>(null);
  const [cart, setCart] = useState<{ result: CartResult; configurationId: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const { model, progress, error: modelError, loading: modelLoading } = useProductModel(
    product,
    config.options[product.modelOptionId],
  );
  const { images, version: imagesVersion } = useAssetImages(config.assets);
  const fontsVersion = useFontsVersion();
  const sceneRef = useRef<SceneController | null>(null);
  const onController = useCallback((c: SceneController | null) => {
    sceneRef.current = c;
  }, []);
  const designCanvas = useDesignTexture(model, config, product, images, [imagesVersion, fontsVersion], () =>
    sceneRef.current?.textureUpdated(),
  );
  const { quote, loading: priceLoading, error: priceError } = usePriceQuote(config, product);
  const commerce = useMemo(createCommerceAdapter, []);

  const surface = model?.surface ?? null;
  const selectedLayer = config.layers.find((l) => l.id === selectedId) ?? null;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3500);
  }, []);

  /* ---------------- 3D picking → selection sync ---------------- */
  const onPick = useCallback(
    (uv: Vec2 | null) => {
      if (!uv || !surface) return setSelectedId(null);
      const layer = hitTestLayers(uv, surface, config, product);
      if (layer) {
        setSelectedId(layer.id);
        setActiveSectionId(layer.sectionId);
        setTool(layer.type === 'text' ? 'text' : 'uploads');
        return;
      }
      setSelectedId(null);
      const section = sectionAt(uv, surface);
      if (section) {
        setActiveSectionId(section.id);
        setTool((t) => t ?? 'background');
      }
    },
    [surface, config, product],
  );

  /* ---------------- keyboard shortcuts ---------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if (selectedLayer && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        dispatch({ type: 'removeLayer', id: selectedLayer.id });
        setSelectedId(null);
      } else if (selectedLayer && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.005;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        dispatch({ type: 'updateLayer', id: selectedLayer.id, patch: { x: selectedLayer.x + dx, y: selectedLayer.y + dy } });
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, selectedLayer]);

  /* ---------------- iframe embedding ---------------- */
  useEffect(() => {
    postToParent('configurator:ready', { productId: product.id });
    return onParentMessage('configurator:load-configuration', (data) => {
      if (isConfiguration(data.configuration, product)) dispatch({ type: 'load', configuration: data.configuration });
    });
  }, [product, dispatch]);
  useEffect(() => {
    if (quote) {
      postToParent('configurator:change', {
        currency: quote.currency,
        unitPrice: quote.unitPrice,
        total: quote.total,
        variantId: quote.variantId,
      });
    }
  }, [quote]);

  /* ---------------- PDF ---------------- */
  const downloadPdf = useCallback(
    async (configurationId?: string) => {
      if (!quote || !surface) return;
      setBusy('pdf');
      try {
        const id = configurationId ?? (await saveConfiguration(config, quote)).id;
        const shots = sceneRef.current?.capture(PDF_VIEWS) ?? [];
        const panels = surface.order.map((sid) => {
          const s = surface.sections[sid];
          const c = document.createElement('canvas');
          c.width = 900;
          c.height = Math.round((900 * s.height) / s.width);
          renderSectionFlat(c.getContext('2d')!, s, config, product, images, c.width);
          return {
            id: sid,
            label: s.def.label,
            color: config.sections[sid]?.color ?? product.defaultSectionColor,
            dataUrl: c.toDataURL('image/png'),
            ratio: s.height / s.width,
          };
        });
        const { generateProductionPdf } = await import('./core/pdf/productionPdf');
        const blob = await generateProductionPdf({
          product,
          config,
          quote,
          configurationId: id,
          views: shots.map((dataUrl, i) => ({ name: PDF_VIEWS[i].name, dataUrl })),
          atlasDataUrl: designCanvas.toDataURL('image/jpeg', 0.85),
          panels,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${product.handle}-${id}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        notify('Production PDF downloaded');
      } catch (e) {
        notify(`PDF failed: ${(e as Error).message}`);
      } finally {
        setBusy(null);
      }
    },
    [quote, surface, config, product, images, designCanvas, notify],
  );

  /* ---------------- Shopify cart ---------------- */
  const addToCart = useCallback(async () => {
    if (!quote) return;
    setBusy('cart');
    try {
      const saved = await saveConfiguration(config, quote);
      const payload = buildCartPayload(product, config, quote, saved);
      const result = await commerce.addToCart(payload);
      setCart({ result, configurationId: saved.id });
    } catch (e) {
      notify(`Add to cart failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }, [quote, config, product, commerce, notify]);

  const panelProps = {
    product,
    config,
    surface,
    dispatch,
    selectedLayer,
    activeSectionId,
    onSelectLayer: setSelectedId,
    onSelectSection: setActiveSectionId,
    onClose: () => setTool(null),
  };

  const innerColor = config.sections[product.sections[0].id]?.color ?? product.defaultSectionColor;

  return (
    <div className={`app${embedded ? ' embedded' : ''}`}>
      <header className="topbar">
        <div className="mode-toggle" role="tablist" aria-label="View mode">
          <button role="tab" aria-selected={mode === '3d'} className={mode === '3d' ? 'on' : ''} onClick={() => setMode('3d')}>
            3D
          </button>
          <button role="tab" aria-selected={mode === '2d'} className={mode === '2d' ? 'on' : ''} onClick={() => setMode('2d')}>
            2D
          </button>
        </div>
        <div className="topbar-title">Customize in 2D | Preview in 3D</div>
        <div className="topbar-actions">
          {quote && <span className="topbar-price">{formatMoney(quote.total, quote.currency)}</span>}
          <button className="btn dark" disabled={!quote || busy !== null} onClick={addToCart}>
            {busy === 'cart' ? 'Adding…' : 'Add to cart'}
          </button>
        </div>
      </header>

      <main className={`workspace mode-${mode}`}>
        <div className="tools">
          <ToolRail active={tool} onChange={setTool} />
          {tool === 'uploads' && <UploadsPanel {...panelProps} />}
          {tool === 'text' && <TextPanel {...panelProps} />}
          {tool === 'background' && <BackgroundPanel {...panelProps} />}
          {tool === 'layers' && <LayersPanel {...panelProps} />}
        </div>

        <div className="stage">
          {mode === '2d' && (
            <Editor2D
              product={product}
              config={config}
              surface={surface}
              images={images}
              renderVersion={imagesVersion + fontsVersion * 1000}
              selectedLayerId={selectedId}
              activeSectionId={activeSectionId}
              onSelectLayer={setSelectedId}
              onSelectSection={setActiveSectionId}
              dispatch={dispatch}
              canUndo={state.past.length > 0}
              canRedo={state.future.length > 0}
            />
          )}
          <Viewer3D
            product={product}
            model={model}
            designCanvas={designCanvas}
            options={config.options}
            innerColor={innerColor}
            loading={modelLoading}
            progress={progress}
            error={modelError}
            mini={mode === '2d'}
            onPick={onPick}
            onExpand={() => setMode('3d')}
            onController={onController}
          />
        </div>

        <aside className="sidebar">
          <OptionsPanel
            product={product}
            config={config}
            dispatch={dispatch}
            quote={quote}
            priceLoading={priceLoading}
            priceError={priceError}
            busy={busy}
            onAddToCart={addToCart}
            onDownloadPdf={() => downloadPdf(cart?.configurationId)}
            onReset={() => {
              dispatch({ type: 'load', configuration: createDefaultConfiguration(product) });
              setSelectedId(null);
              notify('Design reset – press Ctrl+Z to undo');
            }}
          />
        </aside>
      </main>

      {cart && (
        <CartDialog
          result={cart.result}
          adapterName={commerce.name}
          configurationId={cart.configurationId}
          onClose={() => setCart(null)}
          onDownloadPdf={() => downloadPdf(cart.configurationId)}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
