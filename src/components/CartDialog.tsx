import { useEffect, useRef } from 'react';
import type { CartResult } from '../core/commerce/shopify';

interface Props {
  result: CartResult;
  adapterName: string;
  configurationId: string;
  onClose: () => void;
  onDownloadPdf: () => void;
}

export function CartDialog({ result, adapterName, configurationId, onClose, onDownloadPdf }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="cart-dialog" onClose={onClose} aria-labelledby="cart-title">
      <h2 id="cart-title">{result.ok ? '✓ Added to cart' : 'Could not add to cart'}</h2>
      <p>{result.message}</p>
      <dl className="cart-meta">
        <dt>Integration</dt>
        <dd>{adapterName}</dd>
        <dt>Configuration ID</dt>
        <dd>
          <code>{configurationId}</code>
        </dd>
        <dt>Line items</dt>
        <dd>{result.payload.items.map((i) => `#${i.id} × ${i.quantity}`).join(', ')}</dd>
      </dl>
      <details open>
        <summary>Shopify <code>POST /cart/add.js</code> payload</summary>
        <pre>{JSON.stringify(result.payload, null, 2)}</pre>
      </details>
      <div className="btn-row">
        <button className="btn secondary" onClick={onDownloadPdf}>
          ⇩ Production PDF
        </button>
        <button className="btn primary" onClick={() => ref.current?.close()}>
          Continue designing
        </button>
      </div>
    </dialog>
  );
}
