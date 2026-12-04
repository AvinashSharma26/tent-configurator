import type { Configuration, PriceRequest, ProductDefinition } from '../types';

/**
 * Reduces a full configuration (which may contain megabytes of artwork) to the
 * small, price-relevant summary sent to the pricing API.
 */
export function buildPriceRequest(config: Configuration, product: ProductDefinition): PriceRequest {
  const printed = new Set(config.layers.map((l) => l.sectionId));
  return {
    productId: product.id,
    options: config.options,
    quantity: config.quantity,
    customization: {
      printedSections: product.sections
        .filter((s) => printed.has(s.id))
        .map((s) => ({ id: s.id, kind: s.kind })),
      imageLayers: config.layers.filter((l) => l.type === 'image').length,
      textLayers: config.layers.filter((l) => l.type === 'text').length,
      customColorSections: product.sections.filter(
        (s) => (config.sections[s.id]?.color ?? product.defaultSectionColor).toLowerCase() !==
          product.defaultSectionColor.toLowerCase(),
      ).length,
    },
  };
}
