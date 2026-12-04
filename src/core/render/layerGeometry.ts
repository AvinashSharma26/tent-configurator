import type { Configuration, Layer, ProductDefinition, TextLayer, Vec2 } from '../types';
import type { SurfaceMap, SurfaceSection } from '../geometry/surfaceMap';
import { applyAffine, pointInPolygon } from '../geometry/affine';

/** Fonts are measured at this size and scaled, avoiding sub-pixel font sizes. */
export const TEXT_REF_PX = 100;
export const LINE_HEIGHT = 1.2;

let measureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D {
  if (!measureCtx) {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    measureCtx = c.getContext('2d')!;
  }
  return measureCtx;
}

export function fontFamily(product: ProductDefinition, fontId: string): string {
  return product.fonts.find((f) => f.id === fontId)?.family ?? product.fonts[0].family;
}

export function textFont(product: ProductDefinition, layer: TextLayer, px = TEXT_REF_PX): string {
  return `${layer.italic ? 'italic ' : ''}${layer.bold ? 800 : 400} ${px}px "${fontFamily(product, layer.fontId)}", sans-serif`;
}

export function textLines(layer: TextLayer): string[] {
  const lines = layer.text.split('\n');
  return lines.length ? lines : [''];
}

/** Box of a layer in its section's local frame (UV units). */
export interface LocalBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number; // degrees
}

export function layerLocalBox(
  layer: Layer,
  section: SurfaceSection,
  config: Configuration,
  product: ProductDefinition,
): LocalBox {
  const cx = layer.x * section.width;
  const cy = layer.y * section.height;
  const unit = layer.size * section.width;
  if (layer.type === 'text') {
    const ctx = getMeasureCtx();
    ctx.font = textFont(product, layer);
    const lines = textLines(layer);
    const maxW = Math.max(...lines.map((l) => ctx.measureText(l || ' ').width));
    const scale = unit / TEXT_REF_PX;
    return { cx, cy, w: maxW * scale, h: lines.length * TEXT_REF_PX * LINE_HEIGHT * scale, rotation: layer.rotation };
  }
  const aspect = config.assets[layer.assetId]?.aspect || 1;
  return { cx, cy, w: unit, h: unit / aspect, rotation: layer.rotation };
}

/** Corners (tl, tr, br, bl) of a layer in local units. */
export function localCorners(box: LocalBox): Vec2[] {
  const r = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return [
    [-box.w / 2, -box.h / 2],
    [box.w / 2, -box.h / 2],
    [box.w / 2, box.h / 2],
    [-box.w / 2, box.h / 2],
  ].map(([x, y]) => [box.cx + x * cos - y * sin, box.cy + x * sin + y * cos] as Vec2);
}

export function layerAtlasCorners(
  layer: Layer,
  surface: SurfaceMap,
  config: Configuration,
  product: ProductDefinition,
): Vec2[] | null {
  const section = surface.sections[layer.sectionId];
  if (!section) return null;
  return localCorners(layerLocalBox(layer, section, config, product)).map((p) => applyAffine(section.toAtlas, p));
}

/** Topmost layer under an atlas-UV point. */
export function hitTestLayers(
  uv: Vec2,
  surface: SurfaceMap,
  config: Configuration,
  product: ProductDefinition,
): Layer | null {
  for (let i = config.layers.length - 1; i >= 0; i--) {
    const layer = config.layers[i];
    const corners = layerAtlasCorners(layer, surface, config, product);
    if (corners && pointInPolygon(uv, corners)) return layer;
  }
  return null;
}

export function sectionAt(uv: Vec2, surface: SurfaceMap): SurfaceSection | null {
  for (const id of surface.order) {
    const s = surface.sections[id];
    if (pointInPolygon(uv, s.hull)) return s;
  }
  return null;
}

/** Rotation of a section's local frame inside the atlas (degrees). */
export function sectionAtlasRotation(section: SurfaceSection): number {
  return (Math.atan2(section.toAtlas.b, section.toAtlas.a) * 180) / Math.PI;
}
