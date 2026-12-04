import type { ProductDefinition } from '../core/types';

/**
 * Canopy tent product definition.
 *
 * Everything product-specific (options, models, sections, palette, Shopify
 * mapping) lives here as data. A new product = a new definition file plus,
 * if its geometry is unusual, a new surface mapper strategy.
 */
const SIDES = ['front', 'right', 'back', 'left'] as const;
const SIDE_LABEL: Record<(typeof SIDES)[number], string> = {
  front: 'Front',
  right: 'Right',
  back: 'Back',
  left: 'Left',
};

const sizes = [
  { id: '5x5', label: "5' × 5'", file: 'tent-5x5.glb', meters: 5 * 0.3048 },
  { id: '6_5x6_5', label: "6.5' × 6.5'", file: 'tent-6_5x6_5.glb', meters: 6.5 * 0.3048 },
  { id: '8x8', label: "8' × 8'", file: 'tent-8x8.glb', meters: 8 * 0.3048 },
];
const packages = [
  { id: 'frame', label: 'Canopy with Frame', description: 'Printed canopy, aluminium frame, roller bag & stakes' },
  { id: 'canopy-only', label: 'Canopy Only (No Frame)', description: 'Replacement printed top for an existing frame' },
  { id: 'light-frame', label: 'Canopy with Light-Up Frame', description: 'Frame with integrated LED lighting' },
];

let variantSeq = 46100000001;

export const canopyTent: ProductDefinition = {
  id: 'canopy-tent',
  handle: 'custom-canopy-tent',
  title: 'Custom Logo Canopy Tent',
  subtitle: 'Dye-sublimation printed · 600D polyester · lifetime frame warranty',
  options: [
    { id: 'size', label: 'Size', defaultValue: '8x8', values: sizes.map(({ id, label }) => ({ id, label })) },
    {
      id: 'package',
      label: 'Package',
      defaultValue: 'frame',
      values: packages.map(({ id, label, description }) => ({ id, label, description })),
    },
    {
      id: 'production',
      label: 'Production time',
      defaultValue: 'standard',
      values: [
        { id: 'standard', label: 'Standard (5 business days)' },
        { id: 'rush', label: 'Rush (2 business days)' },
      ],
    },
  ],
  modelOptionId: 'size',
  models: Object.fromEntries(
    sizes.map((s) => [
      s.id,
      { url: `/models/${s.file}`, printableMaterial: 'fabric_Mat', footprintMeters: s.meters, label: s.label },
    ]),
  ),
  surfaceMapper: 'pyramid-canopy',
  sections: [
    ...SIDES.map((side) => ({
      id: `roof_${side}`,
      label: `Roof – ${SIDE_LABEL[side]}`,
      kind: 'roof',
      shape: 'triangle' as const,
    })),
    ...SIDES.map((side) => ({
      id: `valance_${side}`,
      label: `Valance – ${SIDE_LABEL[side]}`,
      kind: 'valance',
      shape: 'rect' as const,
    })),
  ],
  visualRules: [
    { optionId: 'package', valueId: 'canopy-only', objects: ['leg', 'mechanism'], effect: { type: 'hide' } },
    {
      optionId: 'package',
      valueId: 'light-frame',
      objects: ['leg', 'mechanism'],
      effect: { type: 'emissive', color: '#bfe3ff', intensity: 0.9 },
    },
  ],
  palette: [
    { name: 'MVP Gold', hex: '#F0B041' },
    { name: 'White', hex: '#FFFFFF' },
    { name: 'Royal Blue', hex: '#1F4FD8' },
    { name: 'Forest Green', hex: '#1B7A3E' },
    { name: 'Red Shift', hex: '#D7262E' },
    { name: 'Pitch Black', hex: '#161616' },
    { name: 'Vibrant Orange', hex: '#EE5A12' },
    { name: 'Bright Yellow', hex: '#F2C200' },
    { name: 'Hot Pink', hex: '#E0307A' },
    { name: 'Navy', hex: '#14213D' },
  ],
  fonts: [
    { id: 'outfit', label: 'Outfit (Geometric)', family: 'Outfit' },
    { id: 'montserrat', label: 'Montserrat (Modern)', family: 'Montserrat' },
    { id: 'bebas', label: 'Bebas Neue (Condensed)', family: 'Bebas Neue' },
    { id: 'playfair', label: 'Playfair Display (Serif)', family: 'Playfair Display' },
    { id: 'roboto-slab', label: 'Roboto Slab (Slab)', family: 'Roboto Slab' },
    { id: 'pacifico', label: 'Pacifico (Script)', family: 'Pacifico' },
  ],
  defaultSectionColor: '#F0B041',
  textureSize: 2048,
  shopify: {
    productId: '9100000000001',
    feeVariantId: '46199999999999',
    variants: sizes.flatMap((s) =>
      packages.map((p) => ({
        selection: { size: s.id, package: p.id },
        variantId: String(variantSeq++),
        sku: `TENT-${s.id.toUpperCase()}-${p.id.toUpperCase()}`,
      })),
    ),
  },
};
