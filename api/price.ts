/**
 * POST /api/price — mock pricing service (Vercel serverless function).
 *
 * Accepts a compact PriceRequest (no artwork) and returns a PriceQuote.
 * Swap `PRICING_RULES` for a call to the real pricing/CRM service and the
 * client does not change.
 */
import { computeQuote } from '../src/core/pricing/engine';
import { PRICING_RULES } from '../src/core/pricing/rules';
import { resolveVariant } from '../src/products/index';
import type { PriceRequest } from '../src/core/types';

interface Req { method?: string; body?: unknown }
interface Res {
  status(code: number): Res;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

function isPriceRequest(b: unknown): b is PriceRequest {
  const r = b as PriceRequest;
  return !!r && typeof r.productId === 'string' && typeof r.options === 'object' && !!r.customization;
}

export default function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!isPriceRequest(body)) {
    res.status(400).json({ error: 'Invalid price request' });
    return;
  }
  const rules = PRICING_RULES[body.productId];
  if (!rules) {
    res.status(404).json({ error: `Unknown product ${body.productId}` });
    return;
  }
  try {
    res.status(200).json(computeQuote(body, rules, resolveVariant, 'api'));
  } catch (e) {
    res.status(422).json({ error: (e as Error).message });
  }
}
