import { useRef, useState, type Dispatch, type ReactNode } from 'react';
import type { AssetRef, Configuration, ImageLayer, Layer, ProductDefinition, TextLayer } from '../core/types';
import type { SurfaceMap } from '../core/geometry/surfaceMap';
import { createTextLayer, uid, type ConfigAction } from '../core/state/configuration';

export type ToolId = 'uploads' | 'text' | 'background' | 'layers';

interface PanelProps {
  product: ProductDefinition;
  config: Configuration;
  surface: SurfaceMap | null;
  dispatch: Dispatch<ConfigAction>;
  selectedLayer: Layer | null;
  activeSectionId: string;
  onSelectLayer: (id: string | null) => void;
  onSelectSection: (id: string) => void;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_RASTER_PX = 2048;

/** Section-aware default size so new content fits narrow panels (valances). */
function fitSize(surface: SurfaceMap | null, sectionId: string, wanted: number, heightPerSize: number) {
  const s = surface?.sections[sectionId];
  if (!s) return wanted;
  return Math.min(wanted, (0.7 * s.height) / (s.width * heightPerSize));
}

function defaultY(product: ProductDefinition, sectionId: string) {
  return product.sections.find((s) => s.id === sectionId)?.shape === 'triangle' ? 0.64 : 0.5;
}

/* ------------------------------------------------------------------ */

export function ToolRail({ active, onChange }: { active: ToolId | null; onChange: (t: ToolId | null) => void }) {
  const tools: { id: ToolId; label: string; icon: string }[] = [
    { id: 'uploads', label: 'Uploads', icon: '⇪' },
    { id: 'text', label: 'Text', icon: 'T' },
    { id: 'background', label: 'Background', icon: '◐' },
    { id: 'layers', label: 'Layers', icon: '☰' },
  ];
  return (
    <nav className="tool-rail" aria-label="Design tools">
      {tools.map((t) => (
        <button
          key={t.id}
          className={`tool-rail-btn${active === t.id ? ' active' : ''}`}
          onClick={() => onChange(active === t.id ? null : t.id)}
          aria-pressed={active === t.id}
        >
          <span className="tool-icon" aria-hidden>
            {t.icon}
          </span>
          {t.label}
        </button>
      ))}
    </nav>
  );
}

function PanelShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="tool-panel">
      <header>
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close panel">
          ×
        </button>
      </header>
      {children}
    </section>
  );
}

function SectionPicker({
  product,
  value,
  onChange,
  label = 'Place on',
}: {
  product: ProductDefinition;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {product.sections.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ColorField({
  product,
  value,
  onChange,
  onCommitStart,
}: {
  product: ProductDefinition;
  value: string;
  onChange: (hex: string) => void;
  onCommitStart?: () => void;
}) {
  return (
    <div className="color-field">
      <input
        type="color"
        value={value}
        onFocus={onCommitStart}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Pick colour"
      />
      <div className="mini-swatches">
        {product.palette.map((c) => (
          <button
            key={c.hex}
            title={c.name}
            className={c.hex.toLowerCase() === value.toLowerCase() ? 'on' : ''}
            style={{ background: c.hex }}
            onClick={() => onChange(c.hex)}
          />
        ))}
      </div>
    </div>
  );
}

/** Shared transform/arrangement controls for any selected layer. */
function LayerControls({ layer, props }: { layer: Layer; props: PanelProps }) {
  const { dispatch, product, onSelectLayer } = props;
  const kind = product.sections.find((s) => s.id === layer.sectionId)?.kind;
  const siblings = product.sections.filter((s) => s.kind === kind).map((s) => s.id);
  const update = (patch: Partial<Layer>, record = false) =>
    dispatch({ type: 'updateLayer', id: layer.id, patch, record });
  return (
    <>
      <label className="field">
        <span>
          Size <em>{Math.round(layer.size * 100)}%</em>
        </span>
        <input
          type="range"
          min={0.02}
          max={1.2}
          step={0.005}
          value={layer.size}
          onPointerDown={() => dispatch({ type: 'checkpoint' })}
          onChange={(e) => update({ size: Number(e.target.value) })}
        />
      </label>
      <label className="field">
        <span>
          Rotation <em>{Math.round(layer.rotation)}°</em>
        </span>
        <input
          type="range"
          min={0}
          max={360}
          step={1}
          value={layer.rotation}
          onPointerDown={() => dispatch({ type: 'checkpoint' })}
          onChange={(e) => update({ rotation: Number(e.target.value) })}
        />
      </label>
      <label className="field">
        <span>
          Opacity <em>{Math.round(layer.opacity * 100)}%</em>
        </span>
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.01}
          value={layer.opacity}
          onPointerDown={() => dispatch({ type: 'checkpoint' })}
          onChange={(e) => update({ opacity: Number(e.target.value) })}
        />
      </label>
      <div className="btn-row">
        <button className="btn ghost" onClick={() => update({ x: 0.5, y: defaultY(product, layer.sectionId) }, true)}>
          Center
        </button>
        <button className="btn ghost" onClick={() => dispatch({ type: 'reorderLayer', id: layer.id, direction: 'up' })}>
          Forward
        </button>
        <button className="btn ghost" onClick={() => dispatch({ type: 'reorderLayer', id: layer.id, direction: 'down' })}>
          Backward
        </button>
      </div>
      <button
        className="btn secondary block"
        onClick={() => dispatch({ type: 'copyLayerToSections', id: layer.id, sectionIds: siblings })}
        title="Duplicate this element to the same position on every side"
      >
        Copy to all {siblings.length} {kind === 'roof' ? 'roof panels' : 'sides'}
      </button>
      <button
        className="btn danger block"
        onClick={() => {
          dispatch({ type: 'removeLayer', id: layer.id });
          onSelectLayer(null);
        }}
      >
        Delete layer
      </button>
    </>
  );
}

/* ------------------------------------------------------------------ */

async function readArtwork(file: File): Promise<AssetRef> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('File is larger than 10 MB');
  if (!/^image\/(png|jpe?g|svg\+xml|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG, WebP or SVG file');
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('Could not read file'));
    r.readAsDataURL(file);
  });
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = img.naturalWidth || 1000;
  const h = img.naturalHeight || 1000;
  let finalSrc = src;
  // Downscale very large rasters: keeps the texture fast and the saved config small.
  if (file.type !== 'image/svg+xml' && Math.max(w, h) > MAX_RASTER_PX) {
    const k = MAX_RASTER_PX / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    finalSrc = c.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9);
  }
  return { id: uid('asset'), name: file.name, mimeType: file.type, aspect: w / h, src: finalSrc };
}

export function UploadsPanel(props: PanelProps & { onClose: () => void }) {
  const { config, dispatch, selectedLayer, activeSectionId, product, surface } = props;
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const place = (asset: AssetRef, isNew: boolean) => {
    const layer: ImageLayer = {
      id: uid('img'),
      type: 'image',
      assetId: asset.id,
      sectionId: activeSectionId,
      x: 0.5,
      y: defaultY(product, activeSectionId),
      size: fitSize(surface, activeSectionId, 0.42, 1 / asset.aspect),
      rotation: 0,
      opacity: 1,
    };
    dispatch({ type: 'addLayer', layer, asset: isNew ? asset : undefined });
    props.onSelectLayer(layer.id);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    setBusy(true);
    try {
      for (const f of Array.from(files)) place(await readArtwork(f), true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const imageLayer = selectedLayer?.type === 'image' ? selectedLayer : null;
  return (
    <PanelShell title="Uploads" onClose={props.onClose}>
      <SectionPicker product={product} value={activeSectionId} onChange={props.onSelectSection} />
      <button className="btn primary block" onClick={() => fileRef.current?.click()} disabled={busy}>
        {busy ? 'Processing…' : '⇪ Add images'}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/webp"
        multiple
        hidden
        onChange={(e) => onFiles(e.target.files)}
      />
      <p className="hint">JPG, PNG, SVG or WebP · max 10 MB. Drop artwork onto the selected panel.</p>
      {error && <p className="error">{error}</p>}
      {Object.values(config.assets).length > 0 && (
        <>
          <h3>Your artwork</h3>
          <div className="asset-grid">
            {Object.values(config.assets).map((a) => (
              <button key={a.id} className="asset-thumb" title={`Place "${a.name}" again`} onClick={() => place(a, false)}>
                <img src={a.src} alt={a.name} />
              </button>
            ))}
          </div>
        </>
      )}
      {imageLayer ? (
        <>
          <h3>Selected image</h3>
          <LayerControls layer={imageLayer} props={props} />
        </>
      ) : (
        <p className="hint">Select an image on the canvas to resize, rotate, arrange or delete it.</p>
      )}
    </PanelShell>
  );
}

export function TextPanel(props: PanelProps & { onClose: () => void }) {
  const { dispatch, selectedLayer, activeSectionId, product, surface } = props;
  const text = selectedLayer?.type === 'text' ? selectedLayer : null;
  const update = (patch: Partial<TextLayer>, record = true) =>
    text && dispatch({ type: 'updateLayer', id: text.id, patch, record });

  const addText = () => {
    const layer = createTextLayer(activeSectionId, {
      text: 'Your text',
      y: defaultY(product, activeSectionId),
      size: fitSize(surface, activeSectionId, 0.11, 1.2),
    });
    dispatch({ type: 'addLayer', layer });
    props.onSelectLayer(layer.id);
  };

  return (
    <PanelShell title="Text" onClose={props.onClose}>
      <SectionPicker product={product} value={activeSectionId} onChange={props.onSelectSection} />
      <button className="btn primary block" onClick={addText}>
        T&nbsp; Add new text
      </button>
      {text ? (
        <>
          <h3>Text editing</h3>
          <label className="field">
            <span>Text</span>
            <textarea
              rows={2}
              value={text.text}
              onFocus={() => dispatch({ type: 'checkpoint' })}
              onChange={(e) => update({ text: e.target.value }, false)}
            />
          </label>
          <label className="field">
            <span>Font family</span>
            <select value={text.fontId} onChange={(e) => update({ fontId: e.target.value })}>
              {product.fonts.map((f) => (
                <option key={f.id} value={f.id} style={{ fontFamily: f.family }}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Text colour</span>
            <ColorField
              product={product}
              value={text.color}
              onCommitStart={() => dispatch({ type: 'checkpoint' })}
              onChange={(hex) => update({ color: hex }, false)}
            />
          </div>
          <div className="btn-row">
            <button className={`btn toggle${text.bold ? ' on' : ''}`} onClick={() => update({ bold: !text.bold })}>
              <b>Bold</b>
            </button>
            <button className={`btn toggle${text.italic ? ' on' : ''}`} onClick={() => update({ italic: !text.italic })}>
              <i>Italic</i>
            </button>
          </div>
          <LayerControls layer={text} props={props} />
        </>
      ) : (
        <p className="hint">Select a text layer on the canvas to change its font, colour and formatting.</p>
      )}
    </PanelShell>
  );
}

/** Small Pantone → hex lookup so customers can paste brand codes (demo subset). */
const PANTONE: Record<string, string> = {
  '143 C': '#F1B434',
  '185 C': '#E4002B',
  '286 C': '#0033A0',
  '348 C': '#00843D',
  '021 C': '#FE5000',
  'BLACK C': '#2D2926',
  '123 C': '#FFC72C',
  '2935 C': '#0057B8',
  '7547 C': '#131E29',
  '219 C': '#DA1884',
};

export function BackgroundPanel(props: PanelProps & { onClose: () => void }) {
  const { product, config, dispatch, activeSectionId } = props;
  const groups = [
    { id: 'all', label: 'All parts (entire canopy)', ids: product.sections.map((s) => s.id) },
    ...[...new Set(product.sections.map((s) => s.kind))].map((kind) => ({
      id: `kind:${kind}`,
      label: `All ${kind} panels`,
      ids: product.sections.filter((s) => s.kind === kind).map((s) => s.id),
    })),
    ...product.sections.map((s) => ({ id: s.id, label: s.label, ids: [s.id] })),
  ];
  const [target, setTarget] = useState<string>('all');
  const group = groups.find((g) => g.id === target) ?? groups[0];
  const current = config.sections[group.ids[0] ?? activeSectionId]?.color ?? product.defaultSectionColor;
  const [hex, setHex] = useState('');
  const [hexError, setHexError] = useState<string | null>(null);

  const apply = (color: string) => dispatch({ type: 'setSectionColor', sectionIds: group.ids, color });
  const submitHex = () => {
    const v = hex.trim().toUpperCase().replace(/^PANTONE\s*/, '');
    const pantone = PANTONE[v] ?? PANTONE[`${v} C`];
    const normalized = pantone ?? (/^#?[0-9A-F]{6}$/.test(v) ? `#${v.replace('#', '')}` : null);
    if (!normalized) {
      setHexError('Enter a hex value (#E4002B) or a Pantone code (185 C)');
      return;
    }
    setHexError(null);
    apply(normalized);
  };

  return (
    <PanelShell title="Background" onClose={props.onClose}>
      <label className="field">
        <span>Select tent part to colour</span>
        <select
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            if (!e.target.value.startsWith('kind:') && e.target.value !== 'all') props.onSelectSection(e.target.value);
          }}
        >
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
      <h3>Canopy base swatches</h3>
      <div className="swatches">
        {product.palette.map((c) => (
          <button
            key={c.hex}
            className={`swatch${c.hex.toLowerCase() === current.toLowerCase() ? ' on' : ''}`}
            onClick={() => apply(c.hex)}
          >
            <span style={{ background: c.hex }} />
            {c.name}
          </button>
        ))}
      </div>
      <div className="field">
        <span>Custom colour</span>
        <div className="hex-row">
          <input type="color" value={current} onChange={(e) => apply(e.target.value)} aria-label="Custom colour" />
          <input
            type="text"
            placeholder="Pantone / Hex, e.g. 185 C"
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitHex()}
          />
          <button className="btn secondary" onClick={submitHex}>
            Apply
          </button>
        </div>
        {hexError && <p className="error">{hexError}</p>}
      </div>
      <p className="hint">Tip: click a panel on the 2D layout or on the 3D tent to select it.</p>
    </PanelShell>
  );
}

export function LayersPanel(props: PanelProps & { onClose: () => void }) {
  const { config, product, dispatch, selectedLayer, onSelectLayer, onSelectSection } = props;
  const label = (l: Layer) =>
    l.type === 'text' ? `“${l.text.split('\n')[0] || ' '}”` : (config.assets[l.assetId]?.name ?? 'Image');
  return (
    <PanelShell title="Layers" onClose={props.onClose}>
      {config.layers.length === 0 && <p className="hint">No artwork yet. Add text or upload a logo.</p>}
      <ul className="layer-list">
        {[...config.layers].reverse().map((l) => (
          <li key={l.id} className={selectedLayer?.id === l.id ? 'on' : ''}>
            <button
              className="layer-main"
              onClick={() => {
                onSelectLayer(l.id);
                onSelectSection(l.sectionId);
              }}
            >
              <span className="layer-kind">{l.type === 'text' ? 'T' : '▣'}</span>
              <span className="layer-name">{label(l)}</span>
              <span className="layer-section">{product.sections.find((s) => s.id === l.sectionId)?.label}</span>
            </button>
            <button className="icon-btn" title="Bring forward" onClick={() => dispatch({ type: 'reorderLayer', id: l.id, direction: 'up' })}>
              ↑
            </button>
            <button className="icon-btn" title="Send backward" onClick={() => dispatch({ type: 'reorderLayer', id: l.id, direction: 'down' })}>
              ↓
            </button>
            <button
              className="icon-btn"
              title="Delete"
              onClick={() => {
                dispatch({ type: 'removeLayer', id: l.id });
                if (selectedLayer?.id === l.id) onSelectLayer(null);
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </PanelShell>
  );
}
