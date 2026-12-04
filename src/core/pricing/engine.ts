import type { PriceLine, PriceQuote, PriceRequest } from '../types';
import type { PricingRules } from './rules';

/** Variant lookup used by both the pricing engine and the cart integration. */
export interface VariantResolver {
  (productId: string, options: Record<string, string>): { variantId: string; sku: string } | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Pure pricing function: deterministic, no I/O, shared by the API and the
 * offline fallback so both always agree.
 */
export function computeQuote(
  req: PriceRequest,
  rules: PricingRules,
  resolveVariant?: VariantResolver,
  source: PriceQuote['source'] = 'api',
): PriceQuote {
  const key = `${req.options.size}|${req.options.package}`;
  const basePrice = rules.variantPrices[key];
  if (basePrice === undefined) {
    throw new Error(`No price for variant "${key}"`);
  }

  const lines: PriceLine[] = [{ code: 'base', label: 'Base product', amount: basePrice }];

  for (const s of rules.percentSurcharges) {
    if (req.options[s.optionId] === s.valueId) {
      lines.push({ code: `opt:${s.optionId}`, label: s.label, amount: round2((basePrice * s.percent) / 100) });
    }
  }

  // Customisation: price per printed section, grouped by kind.
  const byKind = new Map<string, number>();
  for (const sec of req.customization.printedSections) {
    byKind.set(sec.kind, (byKind.get(sec.kind) ?? 0) + 1);
  }
  for (const [kind, count] of byKind) {
    const rule = rules.customization.perPrintedSection[kind];
    if (rule && count > 0) {
      lines.push({ code: `print:${kind}`, label: `${rule.label} × ${count}`, amount: round2(rule.price * count) });
    }
  }

  const extraImages = Math.max(0, req.customization.imageLayers - rules.customization.freeImages);
  if (extraImages > 0 && rules.customization.perExtraImage > 0) {
    lines.push({
      code: 'images',
      label: `Additional artwork × ${extraImages}`,
      amount: round2(extraImages * rules.customization.perExtraImage),
    });
  }
  if (req.customization.customColorSections > 0 && rules.customization.perCustomColorSection > 0) {
    lines.push({
      code: 'colors',
      label: `Custom colour panels × ${req.customization.customColorSections}`,
      amount: round2(req.customization.customColorSections * rules.customization.perCustomColorSection),
    });
  }

  const unitPrice = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const customizationPrice = round2(unitPrice - basePrice);
  const quantity = Math.max(1, Math.floor(req.quantity || 1));
  const tier = rules.quantityBreaks.find((b) => quantity >= b.minQty);
  const discountPercent = tier?.percent ?? 0;
  const gross = unitPrice * quantity;
  const discountAmount = round2((gross * discountPercent) / 100);
  const variant = resolveVariant?.(req.productId, req.options) ?? null;

  return {
    currency: rules.currency,
    variantId: variant?.variantId ?? null,
    sku: variant?.sku ?? null,
    basePrice,
    customizationPrice,
    unitPrice,
    quantity,
    lines,
    discountPercent,
    discountAmount,
    total: round2(gross - discountAmount),
    source,
    quotedAt: new Date().toISOString(),
  };
}
