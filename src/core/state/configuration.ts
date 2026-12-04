import type { AssetRef, Configuration, Layer, ProductDefinition, TextLayer } from '../types';

export function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rnd}`;
}

export function createTextLayer(sectionId: string, partial: Partial<TextLayer> = {}): TextLayer {
  return {
    id: uid('txt'),
    type: 'text',
    sectionId,
    text: 'YOUR TEXT',
    fontId: 'outfit',
    color: '#181818',
    bold: true,
    italic: false,
    x: 0.5,
    y: 0.62,
    size: 0.12,
    rotation: 0,
    opacity: 1,
    ...partial,
  };
}

export function createDefaultConfiguration(product: ProductDefinition): Configuration {
  return {
    schemaVersion: 1,
    productId: product.id,
    options: Object.fromEntries(product.options.map((o) => [o.id, o.defaultValue])),
    quantity: 1,
    sections: Object.fromEntries(product.sections.map((s) => [s.id, { color: product.defaultSectionColor }])),
    layers: [
      createTextLayer('roof_front', { text: 'YOUR BRAND', size: 0.085, y: 0.74 }),
      createTextLayer('valance_front', { text: 'www.yourbrand.com', size: 0.055, y: 0.5, bold: false }),
    ],
    assets: {},
    notes: '',
  };
}

/** Light runtime validation for configurations coming from storage / parent frames. */
export function isConfiguration(value: unknown, product: ProductDefinition): value is Configuration {
  const c = value as Configuration;
  return (
    !!c &&
    c.schemaVersion === 1 &&
    c.productId === product.id &&
    typeof c.options === 'object' &&
    Array.isArray(c.layers) &&
    typeof c.sections === 'object' &&
    typeof c.assets === 'object'
  );
}

/* ------------------------------------------------------------------ */
/* Reducer with undo / redo                                            */
/* ------------------------------------------------------------------ */

export type ConfigAction =
  | { type: 'setOption'; optionId: string; value: string }
  | { type: 'setQuantity'; quantity: number }
  | { type: 'setSectionColor'; sectionIds: string[]; color: string }
  | { type: 'addLayer'; layer: Layer; asset?: AssetRef }
  | { type: 'updateLayer'; id: string; patch: Partial<Layer>; record?: boolean }
  | { type: 'removeLayer'; id: string }
  | { type: 'reorderLayer'; id: string; direction: 'up' | 'down' }
  | { type: 'copyLayerToSections'; id: string; sectionIds: string[] }
  | { type: 'setNotes'; notes: string }
  | { type: 'load'; configuration: Configuration }
  /** Snapshot the current state before a continuous gesture (drag, slider). */
  | { type: 'checkpoint' }
  | { type: 'undo' }
  | { type: 'redo' };

export interface HistoryState {
  past: Configuration[];
  present: Configuration;
  future: Configuration[];
}

const HISTORY_LIMIT = 60;

function pruneAssets(c: Configuration): Configuration {
  const used = new Set(c.layers.flatMap((l) => (l.type === 'image' ? [l.assetId] : [])));
  const assets = Object.fromEntries(Object.entries(c.assets).filter(([id]) => used.has(id)));
  return Object.keys(assets).length === Object.keys(c.assets).length ? c : { ...c, assets };
}

function apply(c: Configuration, action: ConfigAction): Configuration {
  switch (action.type) {
    case 'setOption':
      return { ...c, options: { ...c.options, [action.optionId]: action.value } };
    case 'setQuantity':
      return { ...c, quantity: Math.max(1, Math.min(999, Math.floor(action.quantity) || 1)) };
    case 'setSectionColor': {
      const sections = { ...c.sections };
      for (const id of action.sectionIds) sections[id] = { ...sections[id], color: action.color };
      return { ...c, sections };
    }
    case 'addLayer':
      return {
        ...c,
        layers: [...c.layers, action.layer],
        assets: action.asset ? { ...c.assets, [action.asset.id]: action.asset } : c.assets,
      };
    case 'updateLayer':
      return {
        ...c,
        layers: c.layers.map((l) => (l.id === action.id ? ({ ...l, ...action.patch } as Layer) : l)),
      };
    case 'removeLayer':
      return pruneAssets({ ...c, layers: c.layers.filter((l) => l.id !== action.id) });
    case 'reorderLayer': {
      const i = c.layers.findIndex((l) => l.id === action.id);
      const j = action.direction === 'up' ? i + 1 : i - 1;
      if (i < 0 || j < 0 || j >= c.layers.length) return c;
      const layers = c.layers.slice();
      [layers[i], layers[j]] = [layers[j], layers[i]];
      return { ...c, layers };
    }
    case 'copyLayerToSections': {
      const src = c.layers.find((l) => l.id === action.id);
      if (!src) return c;
      const copies = action.sectionIds
        .filter((s) => s !== src.sectionId)
        .map((sectionId) => ({ ...src, id: uid(src.type === 'text' ? 'txt' : 'img'), sectionId }));
      return { ...c, layers: [...c.layers, ...copies] };
    }
    case 'setNotes':
      return { ...c, notes: action.notes };
    case 'load':
      return action.configuration;
    default:
      return c;
  }
}

export function historyReducer(state: HistoryState, action: ConfigAction): HistoryState {
  switch (action.type) {
    case 'undo': {
      if (!state.past.length) return state;
      return {
        past: state.past.slice(0, -1),
        present: state.past[state.past.length - 1],
        future: [state.present, ...state.future],
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      return { past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1) };
    }
    case 'checkpoint':
      return { past: [...state.past, state.present].slice(-HISTORY_LIMIT), present: state.present, future: [] };
    default: {
      const next = apply(state.present, action);
      if (next === state.present) return state;
      const record = action.type === 'updateLayer' ? action.record !== false : true;
      return record
        ? { past: [...state.past, state.present].slice(-HISTORY_LIMIT), present: next, future: [] }
        : { ...state, present: next };
    }
  }
}
