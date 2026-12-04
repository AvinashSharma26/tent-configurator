import type { ProductDefinition } from '../core/types';
import { canopyTent } from './canopyTent';

/** Product registry: add new configurable products here. */
export const PRODUCTS: Record<string, ProductDefinition> = {
  [canopyTent.id]: canopyTent,
};

export const DEFAULT_PRODUCT_ID = canopyTent.id;

export function getProduct(id: string | null | undefined): ProductDefinition {
  return (id && PRODUCTS[id]) || PRODUCTS[DEFAULT_PRODUCT_ID];
}

export function resolveVariant(productId: string, options: Record<string, string>) {
  const product = PRODUCTS[productId];
  if (!product) return null;
  const match = product.shopify.variants.find((v) =>
    Object.entries(v.selection).every(([k, val]) => options[k] === val),
  );
  return match ? { variantId: match.variantId, sku: match.sku } : null;
}
