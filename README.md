# Custom Canopy Tent Configurator

An interactive product configurator, modelled on the MVP Visuals 10×10 canopy tent designer, built with
**React + TypeScript + Three.js**. Customers decorate each tent panel in a 2D print-layout editor and see
the result live on a 3D model. A pricing service quotes the price, the design goes into a
Shopify cart payload, and the app generates a production PDF.

- **Live demo:** https://tent-configurator-ten.vercel.app
- **Embed demo** (store page with the configurator in an iframe): https://tent-configurator-ten.vercel.app/embed-demo.html

## Features

| Requirement | Implementation |
| --- | --- |
| 2D editing + 3D preview, synchronised | A single renderer draws the design into the model's UV atlas. That canvas *is* the 3D texture, and the 2D editor shows the same atlas. Clicking the 3D tent selects the panel/layer in 2D. |
| Independent product sections | 8 printable sections (4 roof panels and 4 valances), each with its own base colour and its own artwork layers, clipped to the panel |
| Text, image uploads, colours, positioning | Text (6 fonts, colour, bold/italic), PNG/JPG/SVG/WebP uploads, swatches + hex/Pantone input, drag / scale / rotate handles, opacity, z-order, "copy to all sides", undo/redo, keyboard nudging |
| Structured configuration | `Configuration` JSON (see `src/core/types.ts`), versioned (`schemaVersion`), auto-saved to localStorage |
| Variants & dynamic pricing via API | `POST /api/price` (Vercel serverless function). Variant price × options + per-panel print cost + extra artwork + rush surcharge + quantity breaks |
| Shopify integration | Builds the exact `POST /cart/add.js` payload (variant id, quantity, line-item properties, configuration id, fee line). When embedded in a Shopify theme it hands the payload to the parent page over `postMessage`. |
| Production PDF | 3D renders from 4 angles, order details, price breakdown, panel specification, upright per-panel print artwork and the full UV layout |
| Iframe embeddable | `?embed=1`, postMessage events (`ready`, `change`, `add-to-cart`, `load-configuration`), `frame-ancestors *` header |
| Reusable architecture | Products are data (`src/products/*.ts`). The engine (state, renderer, pricing, PDF, cart, 3D) is product-agnostic. |
| Performance | Models re-encoded from 10 MB to about 2.5 MB each, render-on-demand 3D loop, rAF-coalesced texture updates, lazy-loaded jsPDF, three.js in its own cacheable chunk, 1024 px texture on small screens |

## Architecture

```
src/
├─ core/                       product-agnostic engine
│  ├─ types.ts                 domain model: ProductDefinition, Configuration, PriceRequest/Quote
│  ├─ geometry/
│  │  ├─ surfaceMap.ts         discovers printable sections from the mesh UV islands
│  │  └─ affine.ts             2D affine maths (section-local ↔ atlas UV)
│  ├─ render/
│  │  ├─ designRenderer.ts     ONE renderer for 2D editor, 3D texture and PDF artwork
│  │  └─ layerGeometry.ts      text measurement, hit testing, layer bounds
│  ├─ state/                   reducer with undo/redo, price-request summarisation
│  ├─ pricing/                 PricingProvider (HTTP → fallback mock), pure pricing engine, rules
│  ├─ commerce/shopify.ts      cart payload builder + Mock / iframe-bridge adapters
│  ├─ embed/bridge.ts          iframe postMessage protocol
│  ├─ pdf/productionPdf.ts     jsPDF production summary
│  └─ three/                   model loader + framework-free SceneController
├─ products/canopyTent.ts      the tent as data: options, models, sections, palette, Shopify variants
├─ hooks/useConfigurator.ts    React glue (state, model, texture, pricing)
└─ components/                 Editor2D, Viewer3D, tool panels, options sidebar, cart dialog
api/
├─ price.ts                    mock pricing API (uses the same engine as the offline fallback)
└─ configurations.ts           mock configuration store → id attached to the Shopify order
```

### How 2D and 3D stay in sync

1. On load, `pyramidCanopyMapper` groups the printable mesh's triangles into **UV islands**. It then
   classifies each island by its face normal and position (roof vs. valance, front/right/back/left),
   and works out each panel's **upright local frame**. For a triangle that is apex, bottom-left and
   bottom-right. For a valance it is the corners. All of this is derived from the 3D geometry.
2. Layers are stored in **section-local coordinates** (`x`, `y` as fractions of the panel, `size` as a
   fraction of panel width, `rotation` 0 = upright on the real tent). This means:
   - text is upright on every side of the tent, even though the panels are rotated in the UV layout;
   - a design survives switching between the 5′, 6.5′ and 8′ models, whose UV layouts differ;
   - "Copy to all sides" is a one-line reducer action.
3. `renderAtlas()` draws section colours and layers through each section's affine `toAtlas` transform
   into a canvas, which is used as a `THREE.CanvasTexture` (`flipY = false`, glTF convention). The 2D
   editor calls the same function at screen resolution. The PDF calls `renderSectionFlat()` to get
   upright production artwork.
4. Raycasting on the 3D model returns a UV coordinate, which goes through the same hit-testing code
   as the 2D editor.

### Pricing / API integration

`PricingProvider` is an interface. The default is `FallbackPricingProvider(HttpPricingProvider('/api/price'), MockPricingProvider)`.
The client sends only a compact `PriceRequest` (options, quantity, printed sections, number of images),
never the artwork. The server returns a `PriceQuote` with line items and the matching Shopify
variant id. Both the API and the offline mock call the same pure `computeQuote()`, so they always
agree. To connect a real pricing/CRM service, set `VITE_PRICING_API_URL` or replace the body of
`api/price.ts`.

### Shopify flow

1. **Add to cart** saves the configuration (`POST /api/configurations` returns `cfg_…`).
2. `buildCartPayload()` creates the `/cart/add.js` body:
   - main line: variant id from the quote, plus visible properties (size, package, printed panels) and
     hidden `_configuration_id`, `_unit_price`, `_customization_price`;
   - customisation fee line: a hidden "fee" variant priced at 1.00, quantity = fee amount.
     On Shopify Plus a **Cart Transform Function** can set the line price from `_unit_price` instead.
3. A `CommerceAdapter` sends it. `ParentFrameCommerceAdapter` posts it to the Shopify theme, which
   calls `/cart/add.js` on its own origin (see `embed/shopify-snippet.liquid`).
   `MockShopifyCommerceAdapter` simulates the cart in the standalone demo.
4. The production PDF carries the same configuration id, so an `orders/create` webhook can attach it to the
   order.

### Adding another product

1. Export the GLB with one material for the printable area and a clean UV layout.
2. Add `src/products/<product>.ts` with its options, sections, palette and Shopify variants, and register
   it in `src/products/index.ts`.
3. Reuse an existing surface mapper, or add one to `SURFACE_MAPPERS` (for example, read anchors from a
   JSON file exported from Blender).
4. Add its pricing rules. Open `/?product=<id>`.

## Running locally

```bash
npm install
npm run dev        # http://localhost:5173 (pricing falls back to the in-browser mock)
npm run build      # type-check + production build
npx vercel dev     # runs the /api functions locally too
```

Model optimisation: `node scripts/optimize-glb.cjs in.glb out.glb` re-encodes the embedded PNG textures as JPEG.

## Key decisions & trade-offs

- **Custom 2D editor instead of Fabric.js/Konva.** The editor works in panel-local coordinates mapped
  through UV affines, which a generic canvas library would fight against. The renderer is about 150
  lines and is shared by every output.
- **Plain three.js with a framework-free `SceneController`** instead of react-three-fiber. It
  renders on demand, is easy to capture for the PDF, and could be reused outside React.
- **Mock APIs as Vercel functions**, so the integration really goes over HTTP. The client falls back to
  the same engine offline, so `npm run dev` works without a backend.
- **Not covered in this time-box:** side/half walls (no models were supplied), persistent storage and
  PDF upload, real Shopify credentials, and automated tests (the pricing engine and surface mapper are
  pure functions, ready for unit tests).
