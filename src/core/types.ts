/**
 * Core domain types shared by the whole configurator.
 *
 * Nothing in this file knows about tents: a product is described entirely by a
 * `ProductDefinition`, and a customer's design is a serialisable `Configuration`.
 * This file must stay framework/DOM free because it is also imported by the
 * serverless pricing API.
 */

export type Vec2 = [number, number];

/* ------------------------------------------------------------------ */
/* Product definition (static, authored per product)                   */
/* ------------------------------------------------------------------ */

export interface OptionValue {
  id: string;
  label: string;
  description?: string;
}

export interface ProductOption {
  id: string;
  label: string;
  values: OptionValue[];
  defaultValue: string;
}

/** A printable region of the product (e.g. "Roof – Front"). */
export interface SectionDefinition {
  id: string;
  label: string;
  /** Pricing / grouping category, e.g. "roof" or "valance". */
  kind: string;
  /** Shape of the panel in its own upright frame. */
  shape: 'triangle' | 'rect';
}

export interface ModelBinding {
  url: string;
  /** Name of the material whose UV atlas is the print surface. */
  printableMaterial: string;
  /** Real-world footprint width; models are normalised to it. */
  footprintMeters: number;
  label: string;
}

/** Declarative visual rules that react to option selections in 3D. */
export interface VisualRule {
  optionId: string;
  valueId: string;
  /** Object-name prefixes the rule applies to. */
  objects: string[];
  effect: { type: 'hide' } | { type: 'emissive'; color: string; intensity: number };
}

export interface SwatchColor {
  name: string;
  hex: string;
}

export interface FontChoice {
  id: string;
  label: string;
  family: string;
}

export interface ShopifyVariantMapping {
  /** Option selection that identifies the variant, e.g. { size: '8x8', package: 'frame' }. */
  selection: Record<string, string>;
  variantId: string;
  sku: string;
}

export interface ProductDefinition {
  id: string;
  handle: string;
  title: string;
  subtitle: string;
  options: ProductOption[];
  /** Option whose value selects the 3D model. */
  modelOptionId: string;
  models: Record<string, ModelBinding>;
  /** Strategy used to discover printable sections from the model geometry. */
  surfaceMapper: string;
  sections: SectionDefinition[];
  visualRules: VisualRule[];
  palette: SwatchColor[];
  fonts: FontChoice[];
  defaultSectionColor: string;
  /** Resolution of the generated print texture (px, square). */
  textureSize: number;
  shopify: {
    productId: string;
    /** Variant of a hidden "customisation fee" product, priced at 1.00 per unit. */
    feeVariantId: string;
    variants: ShopifyVariantMapping[];
  };
}

/* ------------------------------------------------------------------ */
/* Configuration (the customer's design, fully serialisable)           */
/* ------------------------------------------------------------------ */

/**
 * Layers are positioned in their section's own upright frame:
 *  - x, y  : 0..1 fractions of the section's width / height (0,0 = top-left)
 *  - size  : fraction of section width (text: font size, image: width)
 *  - rotation: degrees, 0 = upright when looking at that side of the product
 * Section-local coordinates make designs independent of the UV layout, so a
 * design survives a model/size change and can be copied between sides.
 */
interface LayerBase {
  id: string;
  sectionId: string;
  x: number;
  y: number;
  size: number;
  rotation: number;
  opacity: number;
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  fontId: string;
  color: string;
  bold: boolean;
  italic: boolean;
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  assetId: string;
}

export type Layer = TextLayer | ImageLayer;

export interface AssetRef {
  id: string;
  name: string;
  mimeType: string;
  /** Natural width / height of the artwork. */
  aspect: number;
  /** data: URL in the demo; a CDN URL once uploaded to real storage. */
  src: string;
}

export interface SectionStyle {
  color: string;
}

export interface Configuration {
  schemaVersion: 1;
  productId: string;
  options: Record<string, string>;
  quantity: number;
  sections: Record<string, SectionStyle>;
  layers: Layer[];
  assets: Record<string, AssetRef>;
  notes: string;
}

/* ------------------------------------------------------------------ */
/* Pricing contracts (client <-> pricing API)                          */
/* ------------------------------------------------------------------ */

/** Compact, image-free summary sent to the pricing API. */
export interface PriceRequest {
  productId: string;
  options: Record<string, string>;
  quantity: number;
  customization: {
    printedSections: { id: string; kind: string }[];
    imageLayers: number;
    textLayers: number;
    customColorSections: number;
  };
}

export interface PriceLine {
  code: string;
  label: string;
  /** Per-unit amount (negative for discounts). */
  amount: number;
}

export interface PriceQuote {
  currency: string;
  variantId: string | null;
  sku: string | null;
  /** Variant (base) price per unit. */
  basePrice: number;
  /** Additional customisation cost per unit. */
  customizationPrice: number;
  unitPrice: number;
  quantity: number;
  lines: PriceLine[];
  discountPercent: number;
  discountAmount: number;
  total: number;
  source: 'api' | 'local-mock';
  quotedAt: string;
}
