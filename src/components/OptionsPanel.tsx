import type { Dispatch } from 'react';
import type { Configuration, PriceQuote, ProductDefinition } from '../core/types';
import type { ConfigAction } from '../core/state/configuration';
import { formatMoney } from '../core/pricing/pricingService';

interface Props {
  product: ProductDefinition;
  config: Configuration;
  dispatch: Dispatch<ConfigAction>;
  quote: PriceQuote | null;
  priceLoading: boolean;
  priceError: string | null;
  busy: 'cart' | 'pdf' | null;
  onAddToCart: () => void;
  onDownloadPdf: () => void;
  onReset: () => void;
}

export function OptionsPanel(props: Props) {
  const { product, config, dispatch, quote } = props;
  const money = (n: number) => formatMoney(n, quote?.currency ?? 'USD');
  return (
    <div className="options-panel">
      <div className="product-head">
        <h1>{product.title}</h1>
        <p>{product.subtitle}</p>
      </div>

      {product.options.map((opt) => (
        <fieldset key={opt.id} className="option-group">
          <legend>{opt.label}</legend>
          <div className="option-values">
            {opt.values.map((v) => (
              <label key={v.id} className={`option-card${config.options[opt.id] === v.id ? ' on' : ''}`}>
                <input
                  type="radio"
                  name={opt.id}
                  value={v.id}
                  checked={config.options[opt.id] === v.id}
                  onChange={() => dispatch({ type: 'setOption', optionId: opt.id, value: v.id })}
                />
                <span className="option-label">{v.label}</span>
                {v.description && <span className="option-desc">{v.description}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      <fieldset className="option-group">
        <legend>Quantity</legend>
        <div className="qty">
          <button onClick={() => dispatch({ type: 'setQuantity', quantity: config.quantity - 1 })} aria-label="Decrease">
            −
          </button>
          <input
            type="number"
            min={1}
            max={999}
            value={config.quantity}
            onChange={(e) => dispatch({ type: 'setQuantity', quantity: Number(e.target.value) })}
          />
          <button onClick={() => dispatch({ type: 'setQuantity', quantity: config.quantity + 1 })} aria-label="Increase">
            +
          </button>
          <span className="hint">5% off 2+, 10% off 5+, 15% off 10+</span>
        </div>
      </fieldset>

      <fieldset className="option-group">
        <legend>Design notes (optional)</legend>
        <textarea
          rows={2}
          placeholder="Anything our designers should know…"
          value={config.notes}
          onChange={(e) => dispatch({ type: 'setNotes', notes: e.target.value })}
        />
      </fieldset>

      <div className={`price-box${props.priceLoading ? ' updating' : ''}`} aria-live="polite">
        {quote ? (
          <>
            <ul>
              {quote.lines.map((l) => (
                <li key={l.code}>
                  <span>{l.label}</span>
                  <span>{money(l.amount)}</span>
                </li>
              ))}
              <li className="sub">
                <span>Unit price</span>
                <span>{money(quote.unitPrice)}</span>
              </li>
              {quote.quantity > 1 && (
                <li>
                  <span>× {quote.quantity}</span>
                  <span>{money(quote.unitPrice * quote.quantity)}</span>
                </li>
              )}
              {quote.discountAmount > 0 && (
                <li className="discount">
                  <span>Volume discount {quote.discountPercent}%</span>
                  <span>−{money(quote.discountAmount)}</span>
                </li>
              )}
            </ul>
            <div className="total">
              <span>Total</span>
              <strong>{money(quote.total)}</strong>
            </div>
            <div className={`price-source ${quote.source}`}>
              {quote.source === 'api' ? '● Live quote · /api/price' : '● Offline quote · local mock'}
            </div>
          </>
        ) : (
          <div className="price-skeleton">Calculating price…</div>
        )}
        {props.priceError && <p className="error">{props.priceError}</p>}
      </div>

      <button className="btn primary block lg" disabled={!quote || props.busy !== null} onClick={props.onAddToCart}>
        {props.busy === 'cart' ? 'Adding…' : 'Add to cart'}
      </button>
      <div className="btn-row">
        <button className="btn secondary" disabled={!quote || props.busy !== null} onClick={props.onDownloadPdf}>
          {props.busy === 'pdf' ? 'Generating…' : '⇩ Production PDF'}
        </button>
        <button className="btn ghost" onClick={props.onReset}>
          Start over
        </button>
      </div>
    </div>
  );
}
