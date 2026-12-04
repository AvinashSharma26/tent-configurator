import type { Configuration, Layer, ProductDefinition } from '../types';
import type { SurfaceMap, SurfaceSection } from '../geometry/surfaceMap';
import { multiplyAffine, scaleAffine, type Affine } from '../geometry/affine';
import { LINE_HEIGHT, TEXT_REF_PX, textFont, textLines } from './layerGeometry';

/**
 * The single rendering function behind every view.
 *
 * The 2D editor, the 3D texture and the production PDF all call into this
 * module with the same Configuration, so what the customer edits, what they
 * see on the 3D model and what goes to production cannot drift apart.
 */

export type ImageCache = Map<string, CanvasImageSource>;

export interface AtlasRenderOptions {
  /** Atlas UV (0..1) → canvas pixels. */
  view: Affine;
  /** Fill outside the panels; `null` keeps it transparent. */
  background: string | null;
  /** Edge bleed in device pixels to hide texture seams. */
  bleedPx: number;
  /** Layer currently being edited, drawn even if partially outside its panel. */
  highlightLayerId?: string | null;
}

const pathCache = new WeakMap<SurfaceSection, Path2D>();

/** Union of all UV triangles of a section, in atlas UV units. */
export function sectionPath(section: SurfaceSection): Path2D {
  let path = pathCache.get(section);
  if (!path) {
    path = new Path2D();
    const t = section.triangles;
    for (let i = 0; i < t.length; i += 6) {
      path.moveTo(t[i], t[i + 1]);
      path.lineTo(t[i + 2], t[i + 3]);
      path.lineTo(t[i + 4], t[i + 5]);
      path.closePath();
    }
    pathCache.set(section, path);
  }
  return path;
}

function setTransform(ctx: CanvasRenderingContext2D, m: Affine) {
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
}

/** Draws one layer; the context must already be in the section's local frame. */
export function drawLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  section: { width: number; height: number },
  config: Configuration,
  product: ProductDefinition,
  images: ImageCache,
) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.translate(layer.x * section.width, layer.y * section.height);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  const unit = layer.size * section.width;
  if (layer.type === 'text') {
    const k = unit / TEXT_REF_PX;
    ctx.scale(k, k);
    ctx.font = textFont(product, layer);
    ctx.fillStyle = layer.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = textLines(layer);
    const lh = TEXT_REF_PX * LINE_HEIGHT;
    lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * lh));
  } else {
    const img = images.get(layer.assetId);
    const aspect = config.assets[layer.assetId]?.aspect || 1;
    if (img) ctx.drawImage(img, -unit / 2, -unit / aspect / 2, unit, unit / aspect);
  }
  ctx.restore();
}

/** Renders the full UV atlas (texture space) for the 3D material or the 2D editor. */
export function renderAtlas(
  ctx: CanvasRenderingContext2D,
  surface: SurfaceMap,
  config: Configuration,
  product: ProductDefinition,
  images: ImageCache,
  opts: AtlasRenderOptions,
) {
  const { view } = opts;
  const pxPerUnit = Math.hypot(view.a, view.b);
  ctx.save();
  setTransform(ctx, view);
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, 1, 1);
  }

  // 1. Section background colours (with a small stroke as bleed).
  ctx.lineJoin = 'round';
  for (const id of surface.order) {
    const section = surface.sections[id];
    const color = config.sections[id]?.color ?? product.defaultSectionColor;
    const path = sectionPath(section);
    ctx.fillStyle = color;
    ctx.fill(path);
    if (opts.bleedPx > 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = opts.bleedPx / pxPerUnit;
      ctx.stroke(path);
    }
  }

  // 2. Layers in z-order, each clipped to its own section.
  for (const layer of config.layers) {
    const section = surface.sections[layer.sectionId];
    if (!section) continue;
    ctx.save();
    setTransform(ctx, view);
    if (layer.id !== opts.highlightLayerId) ctx.clip(sectionPath(section));
    setTransform(ctx, multiplyAffine(view, section.toAtlas));
    drawLayer(ctx, layer, section, config, product, images);
    ctx.restore();
  }
  ctx.restore();
}

/** Renders one section flat and upright (production artwork / thumbnails). */
export function renderSectionFlat(
  ctx: CanvasRenderingContext2D,
  section: SurfaceSection,
  config: Configuration,
  product: ProductDefinition,
  images: ImageCache,
  widthPx: number,
) {
  const s = widthPx / section.width;
  ctx.save();
  setTransform(ctx, scaleAffine(s));
  const outline = new Path2D();
  section.localOutline.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y)));
  outline.closePath();
  ctx.fillStyle = config.sections[section.id]?.color ?? product.defaultSectionColor;
  ctx.fill(outline);
  ctx.clip(outline);
  for (const layer of config.layers) {
    if (layer.sectionId === section.id) drawLayer(ctx, layer, section, config, product, images);
  }
  ctx.restore();
}
