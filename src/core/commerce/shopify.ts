import type { Configuration, PriceQuote, ProductDefinition } from '../types';

/**
 * Shopify integration layer.
 *
 * The configurator produces a `CartAddPayload` in the exact shape of the
 * Shopify AJAX Cart API (`POST /cart/add.js`). How it reaches Shopify depends
 * on where the configurator runs:
 *
 *  - ParentFrameCommerceAdapter: embedded via <iframe> in a Shopify theme. The
 *    theme snippet (see /embed/shopify-snippet.liquid) receives the payload via
 *    postMessage and calls /cart/add.js on the shop's own origin.
 *  - MockShopifyCommerceAdapter: standalone demo; simulates the cart response.
 *
 * Pricing: Shopify variant prices cover the base product. The dynamic
 * customisation cost is added as a hidden "customisation fee" variant priced at
 * 1.00, with quantity = fee in whole currency units. In a Shopify Plus store a
 * Cart Transform Function can instead read `_unit_price` and set the line price
 * directly — the payload already carries everything needed for both strategies.
 */

export interface CartLineItem {
  id: number;
  quantity: number;
  properties: Record<string, string>;
}

export interface CartAddPayload {
  items: CartLineItem[];
}

export interface CartResult {
  ok: boolean;
  cartUrl?: string;
  message: string;
  /** Echo of what was sent, for debugging / demo display. */
  payload: CartAddPayload;
}

export interface CommerceAdapter {
  readonly name: string;
  addToCart(payload: CartAddPayload): Promise<CartResult>;
}

export interface SavedConfiguration {
  id: string;
  createdAt: string;
  pdfUrl: string | null;
}

/** Builds the Shopify cart payload from the configuration + server quote. */
export function buildCartPayload(
  product: ProductDefinition,
  config: Configuration,
  quote: PriceQuote,
  saved: SavedConfiguration,
): CartAddPayload {
  if (!quote.variantId) throw new Error('No Shopify variant for the selected options');
  const optionLabels = product.options.map((o) => {
    const v = o.values.find((val) => val.id === config.options[o.id]);
    return [o.label, v?.label ?? config.options[o.id]] as const;
  });
  const printed = product.sections.filter((s) => config.layers.some((l) => l.sectionId === s.id));

  const properties: Record<string, string> = {
    ...Object.fromEntries(optionLabels),
    'Printed panels': printed.map((s) => s.label).join(', ') || 'None (solid colours)',
    'Artwork files': String(Object.keys(config.assets).length),
    ...(config.notes ? { 'Design notes': config.notes } : {}),
    // Underscore-prefixed properties are hidden from customers in Shopify themes.
    _configuration_id: saved.id,
    _configuration_pdf: saved.pdfUrl ?? 'pending-upload',
    _unit_price: quote.unitPrice.toFixed(2),
    _customization_price: quote.customizationPrice.toFixed(2),
    _price_quoted_at: quote.quotedAt,
  };

  const items: CartLineItem[] = [{ id: Number(quote.variantId), quantity: quote.quantity, properties }];
  const feeUnits = Math.round(quote.customizationPrice * quote.quantity * (1 - quote.discountPercent / 100));
  if (feeUnits > 0) {
    items.push({
      id: Number(product.shopify.feeVariantId),
      quantity: feeUnits,
      properties: { _configuration_id: saved.id, _fee_for: quote.sku ?? product.id },
    });
  }
  return { items };
}

/* ------------------------------------------------------------------ */

export class MockShopifyCommerceAdapter implements CommerceAdapter {
  readonly name = 'Mock Shopify (standalone demo)';

  async addToCart(payload: CartAddPayload): Promise<CartResult> {
    await new Promise((r) => setTimeout(r, 400));
    return {
      ok: true,
      cartUrl: '/cart',
      message: 'Simulated POST /cart/add.js succeeded. In a Shopify store this payload is sent to the real cart.',
      payload,
    };
  }
}

/** Sends the payload to the embedding Shopify theme and waits for its reply. */
export class ParentFrameCommerceAdapter implements CommerceAdapter {
  readonly name = 'Shopify theme (iframe bridge)';

  constructor(
    private readonly target: Window,
    private readonly targetOrigin: string,
    private readonly timeoutMs = 8000,
  ) {}

  addToCart(payload: CartAddPayload): Promise<CartResult> {
    const requestId = Math.random().toString(36).slice(2);
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        window.removeEventListener('message', onMessage);
        resolve({ ok: false, message: 'The store did not respond in time.', payload });
      }, this.timeoutMs);
      const onMessage = (e: MessageEvent) => {
        if (this.targetOrigin !== '*' && e.origin !== this.targetOrigin) return;
        const data = e.data as { type?: string; requestId?: string; ok?: boolean; message?: string; cartUrl?: string };
        if (data?.type !== 'configurator:cart-result' || data.requestId !== requestId) return;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve({ ok: !!data.ok, message: data.message ?? '', cartUrl: data.cartUrl, payload });
      };
      window.addEventListener('message', onMessage);
      this.target.postMessage({ type: 'configurator:add-to-cart', requestId, payload }, this.targetOrigin);
    });
  }
}

export async function saveConfiguration(config: Configuration, quote: PriceQuote): Promise<SavedConfiguration> {
  try {
    const res = await fetch('/api/configurations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configuration: { ...config, assets: Object.keys(config.assets) }, quote }),
    });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as SavedConfiguration;
  } catch {
    // Offline / local dev: generate a client-side id so the flow still works.
    return { id: `cfg_local_${Date.now().toString(36)}`, createdAt: new Date().toISOString(), pdfUrl: null };
  }
}
