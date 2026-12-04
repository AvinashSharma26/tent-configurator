/**
 * POST /api/configurations — mock configuration store.
 *
 * Persists the final configuration and returns an id that is attached to the
 * Shopify line item (`_configuration_id`). In production this would write to a
 * database / object storage and upload the production PDF, returning its URL so
 * an order webhook can attach it to the Shopify order.
 */
import { randomUUID } from 'crypto';

interface Req { method?: string; body?: unknown }
interface Res {
  status(code: number): Res;
  json(body: unknown): void;
}

export default function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { configuration?: unknown };
  if (!body || !body.configuration) {
    res.status(400).json({ error: 'configuration is required' });
    return;
  }
  const id = `cfg_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  res.status(201).json({
    id,
    createdAt: new Date().toISOString(),
    // A real implementation would return a signed URL to the stored PDF.
    pdfUrl: null,
    storage: 'mock (not persisted)',
  });
}
