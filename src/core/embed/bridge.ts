import { MockShopifyCommerceAdapter, ParentFrameCommerceAdapter, type CommerceAdapter } from '../commerce/shopify';

/**
 * iframe embedding support.
 *
 * Usage on any website:
 *   <iframe src="https://<deployment>/?embed=1&product=canopy-tent&shop=1" allow="fullscreen"></iframe>
 *
 * Messages sent to the parent:   configurator:ready, configurator:change, configurator:add-to-cart
 * Messages accepted from parent: configurator:load-configuration, configurator:cart-result
 */
const params = new URLSearchParams(window.location.search);

export const embedded = window.parent !== window || params.get('embed') === '1';

/** Origin allowed to talk to us; pass ?origin=https://shop.example.com to lock it down. */
export const parentOrigin: string = (() => {
  const explicit = params.get('origin');
  if (explicit) return explicit;
  try {
    return document.referrer ? new URL(document.referrer).origin : '*';
  } catch {
    return '*';
  }
})();

export function postToParent(type: string, data: Record<string, unknown> = {}) {
  if (window.parent === window) return;
  window.parent.postMessage({ type, ...data }, parentOrigin);
}

export function onParentMessage(type: string, handler: (data: Record<string, unknown>) => void): () => void {
  const listener = (e: MessageEvent) => {
    if (parentOrigin !== '*' && e.origin !== parentOrigin) return;
    if (e.data && typeof e.data === 'object' && e.data.type === type) handler(e.data);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

export function getQueryParam(name: string): string | null {
  return params.get(name);
}

/** Inside a Shopify theme iframe (shop=1) we hand the cart to the parent, otherwise mock it. */
export function createCommerceAdapter(): CommerceAdapter {
  if (window.parent !== window && params.get('shop') === '1') {
    return new ParentFrameCommerceAdapter(window.parent, parentOrigin);
  }
  return new MockShopifyCommerceAdapter();
}
