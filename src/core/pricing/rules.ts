/**
 * Pricing rules live on the "server" side (they are imported by /api/price).
 * In production these would come from Shopify variant prices + a pricing/CRM
 * service; the UI never contains a price.
 */

export interface PricingRules {
  productId: string;
  currency: string;
  /** Variant prices keyed by `${size}|${package}`. */
  variantPrices: Record<string, number>;
  /** Option-based surcharges expressed as a % of the variant price. */
  percentSurcharges: { optionId: string; valueId: string; label: string; percent: number }[];
  customization: {
    perPrintedSection: Record<string, { label: string; price: number }>;
    freeImages: number;
    perExtraImage: number;
    perCustomColorSection: number;
  };
  quantityBreaks: { minQty: number; percent: number }[];
}

export const PRICING_RULES: Record<string, PricingRules> = {
  'canopy-tent': {
    productId: 'canopy-tent',
    currency: 'USD',
    variantPrices: {
      '5x5|frame': 449,
      '5x5|canopy-only': 229,
      '5x5|light-frame': 649,
      '6_5x6_5|frame': 549,
      '6_5x6_5|canopy-only': 289,
      '6_5x6_5|light-frame': 769,
      '8x8|frame': 699,
      '8x8|canopy-only': 359,
      '8x8|light-frame': 949,
    },
    percentSurcharges: [{ optionId: 'production', valueId: 'rush', label: 'Rush production (2 days)', percent: 20 }],
    customization: {
      perPrintedSection: {
        roof: { label: 'Printed roof panel', price: 35 },
        valance: { label: 'Printed valance', price: 15 },
      },
      freeImages: 1,
      perExtraImage: 10,
      perCustomColorSection: 0,
    },
    quantityBreaks: [
      { minQty: 10, percent: 15 },
      { minQty: 5, percent: 10 },
      { minQty: 2, percent: 5 },
    ],
  },
};
