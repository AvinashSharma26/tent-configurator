import type { PriceQuote, PriceRequest } from '../types';
import { computeQuote } from './engine';
import { PRICING_RULES } from './rules';
import { resolveVariant } from '../../products';

/**
 * Pricing is always obtained through a PricingProvider. The UI never computes
 * prices itself, so swapping the mock for a real pricing/CRM API is a matter of
 * changing the provider (or the endpoint URL).
 */
export interface PricingProvider {
  quote(request: PriceRequest, signal?: AbortSignal): Promise<PriceQuote>;
}

/** Calls the pricing HTTP API (`/api/price`, deployed as a serverless function). */
export class HttpPricingProvider implements PricingProvider {
  constructor(private readonly endpoint: string) {}

  async quote(request: PriceRequest, signal?: AbortSignal): Promise<PriceQuote> {
    const res = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
    if (!res.ok) throw new Error(`Pricing API responded ${res.status}`);
    return (await res.json()) as PriceQuote;
  }
}

/** In-browser mock with simulated latency (used offline / in `vite dev`). */
export class MockPricingProvider implements PricingProvider {
  async quote(request: PriceRequest, signal?: AbortSignal): Promise<PriceQuote> {
    await new Promise((r) => setTimeout(r, 120));
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const rules = PRICING_RULES[request.productId];
    if (!rules) throw new Error(`Unknown product ${request.productId}`);
    return computeQuote(request, rules, resolveVariant, 'local-mock');
  }
}

/** Tries the primary provider and falls back to the secondary one on network/API errors. */
export class FallbackPricingProvider implements PricingProvider {
  constructor(
    private readonly primary: PricingProvider,
    private readonly fallback: PricingProvider,
  ) {}

  async quote(request: PriceRequest, signal?: AbortSignal): Promise<PriceQuote> {
    try {
      return await this.primary.quote(request, signal);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      return this.fallback.quote(request, signal);
    }
  }
}

export const pricingProvider: PricingProvider = new FallbackPricingProvider(
  new HttpPricingProvider(import.meta.env.VITE_PRICING_API_URL || '/api/price'),
  new MockPricingProvider(),
);

export function formatMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
}
