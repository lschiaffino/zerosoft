'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { formatMoney, lineMargin, type Margin } from '@/lib/crm-money';
import CrmIcon from './CrmIcon';
import { groupProductsByFolder } from './productFolderGroups';

export interface LineItemView {
  id: string;
  product_id: string | null;
  name: string;
  sku: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  /** Descuento fijo por unidad; 0 = la línea usa el porcentaje. */
  discount_amount: number;
  /** Plazo en meses (solo líneas recurrentes); null = un período. */
  term_months: number | null;
  tax_pct: number;
  /** Costo de una unidad en la moneda del deal; null = sin cargar. */
  unit_cost: number | null;
  recurring: string;
  net: number;
  total: number;
  updated_at: string;
}

interface LineItemsPanelProps {
  dealId: string;
  currency: string;
  locale: string;
  items: LineItemView[];
  totals: { subtotal: number; discount: number; net: number; tax: number; total: number };
  /** Margen de las líneas con costo (null si ninguna tiene). Interno: no va al quote. */
  margin: (Margin & { covered: number }) | null;
  amountOverride: boolean;
  dealAmount: number;
  /** Productos activos; `folder` es el nombre de su carpeta del catálogo (null = sin carpeta). */
  products: Array<{ id: string; name: string; price: number; currency: string; recurring: string; folder?: string | null }>;
}

type NumField = 'quantity' | 'unit_price' | 'discount_pct' | 'tax_pct' | 'unit_cost' | 'term_months';

const API_FIELD: Record<NumField | 'name', string> = {
  name: 'name',
  quantity: 'quantity',
  unit_price: 'unitPrice',
  discount_pct: 'discountPct',
  tax_pct: 'taxPct',
  unit_cost: 'unitCost',
  term_months: 'termMonths',
};

const NUM_FIELDS = ['quantity', 'unit_price', 'unit_cost'] as const;

const FIELD_LABEL: Record<NumField, string> = {
  quantity: 'qty',
  unit_price: 'unitPrice',
  unit_cost: 'unitCost',
  discount_pct: 'discountPct',
  tax_pct: 'taxPct',
  term_months: 'termMonths',
};

type DiscountMode = 'pct' | 'amount';

/**
 * Line items del deal: tabla editable en línea (se guarda al salir del campo),
 * agregar desde el catálogo o una línea custom, totales y origen del amount.
 */
export default function LineItemsPanel({
  dealId,
  currency,
  locale,
  items,
  totals,
  margin,
  amountOverride,
  dealAmount,
  products,
}: LineItemsPanelProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState({ name: '', quantity: '1', price: '' });
  const [discModes, setDiscModes] = useState<Record<string, DiscountMode>>({});
  const [pendingAdd, setPendingAdd] = useState<(() => Promise<boolean>) | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  // Con carpetas en el catálogo, el selector las muestra como grupos (sin carpetas, la lista de siempre).
  const productGroups = groupProductsByFolder(products);
  const productOption = (p: LineItemsPanelProps['products'][number]) => (
    <option key={p.id} value={p.id}>
      {p.name} · {formatMoney(p.price, p.currency, locale, true)}
      {p.recurring !== 'none' ? ` / ${t(`enums.recurring.${p.recurring}`)}` : ''}
    </option>
  );

  useEffect(() => {
    const d = confirmRef.current;
    if (!d) return;
    if (pendingAdd && !d.open) d.showModal();
    if (!pendingAdd && d.open) d.close();
  }, [pendingAdd]);

  const money = (n: number) => formatMoney(n, currency, locale, true);
  const base = `/api/crm/deals/${dealId}/line-items`;

  async function call(url: string, method: string, body?: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      router.refresh();
      return true;
    }
    const data = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    const code = data?.error ?? 'generic';
    setError(t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
    return false;
  }

  /**
   * La primera línea pasa el amount a "desde los line items": si el deal tenía
   * un monto cargado a mano, se pregunta antes de pisarlo (o se lo deja manual).
   */
  function guarded(add: () => Promise<boolean>): Promise<boolean> {
    if (items.length === 0 && !amountOverride && dealAmount > 0) {
      setPendingAdd(() => add);
      return Promise.resolve(false);
    }
    return add();
  }

  async function resolvePending(choice: 'replace' | 'keep' | 'cancel') {
    const add = pendingAdd;
    setPendingAdd(null);
    if (!add || choice === 'cancel') return;
    if (choice === 'keep' && !(await call(`/api/crm/deals/${dealId}`, 'PATCH', { amountOverride: true }))) return;
    if ((await add()) && adding) {
      setCustom({ name: '', quantity: '1', price: '' });
      setAdding(false);
    }
  }

  async function addProduct(productId: string) {
    if (productId) await guarded(() => call(base, 'POST', { productId }));
  }

  async function addCustom() {
    if (!custom.name.trim()) return;
    const body = {
      name: custom.name.trim(),
      quantity: Number(custom.quantity) > 0 ? Number(custom.quantity) : 1,
      unitPrice: Number(custom.price) || 0,
    };
    const ok = await guarded(() => call(base, 'POST', body));
    if (ok) {
      setCustom({ name: '', quantity: '1', price: '' });
      setAdding(false);
    }
  }

  function save(item: LineItemView, field: NumField | 'name', raw: string) {
    if (field === 'name') {
      const v = raw.trim();
      if (!v || v === item.name) return;
      void call(`${base}/${item.id}`, 'PATCH', { name: v });
      return;
    }
    // El costo y el plazo se pueden vaciar: vuelven a "sin cargar" (sin margen, un período).
    if ((field === 'unit_cost' || field === 'term_months') && raw.trim() === '') {
      if (item[field] !== null) void call(`${base}/${item.id}`, 'PATCH', { [API_FIELD[field]]: null });
      return;
    }
    if (field === 'term_months' && !(Number.isInteger(Number(raw)) && Number(raw) >= 1 && Number(raw) <= 120)) return;
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n) || n < 0 || n === item[field]) return;
    if (field === 'quantity' && n <= 0) return;
    void call(`${base}/${item.id}`, 'PATCH', { [API_FIELD[field]]: n });
  }

  /** Modo del descuento de cada línea: el guardado (monto fijo si tiene) o el que se eligió recién. */
  const discMode = (item: LineItemView): DiscountMode =>
    discModes[item.id] ?? (item.discount_amount > 0 ? 'amount' : 'pct');

  /** Guarda el descuento en el modo dado; el otro queda en 0 (una línea usa uno de los dos). */
  function saveDiscount(item: LineItemView, mode: DiscountMode, raw: string) {
    const n = raw.trim() === '' ? 0 : Number(raw);
    if (!Number.isFinite(n) || n < 0) return;
    const pct = mode === 'pct' ? Math.min(n, 100) : 0;
    const amount = mode === 'amount' ? n : 0;
    if (pct === item.discount_pct && amount === item.discount_amount) return;
    void call(`${base}/${item.id}`, 'PATCH', { discountPct: pct, discountAmount: amount });
  }

  function changeDiscountMode(item: LineItemView, mode: DiscountMode) {
    const value = discMode(item) === 'amount' ? item.discount_amount : item.discount_pct;
    setDiscModes((m) => ({ ...m, [item.id]: mode }));
    // El número que estaba pasa al otro modo (10% pasa a 10 por unidad), como en HubSpot.
    if (value > 0) saveDiscount(item, mode, String(value));
  }

  const fromItems = items.length > 0 && !amountOverride;

  return (
    <div className="li-panel">
      {items.length === 0 ? (
        <p className="muted li-empty">{t('lineItems.empty')}</p>
      ) : (
        <div className="li-table-wrap">
          <table className="li-table">
            <thead>
              <tr>
                <th>{t('lineItems.item')}</th>
                <th className="num">{t('lineItems.qty')}</th>
                <th className="num">{t('lineItems.unitPrice')}</th>
                <th className="num">{t('lineItems.unitCost')}</th>
                <th className="num">{t('lineItems.discount')}</th>
                <th className="num">{t('lineItems.taxPct')}</th>
                <th className="num">{t('lineItems.termMonths')}</th>
                <th className="num">{t('lineItems.amount')}</th>
                <th aria-label={t('common.actions')} />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={`${item.id}-${item.updated_at}`} className={busy ? 'li-busy' : undefined} data-testid="li-row" data-id={item.id}>
                  <td>
                    <input
                      className="li-input li-name"
                      defaultValue={item.name}
                      title={item.name}
                      aria-label={t('lineItems.item')}
                      maxLength={500}
                      onBlur={(e) => save(item, 'name', e.target.value)}
                    />
                    <span className="li-sub mono">
                      {[
                        item.sku,
                        item.recurring !== 'none' ? t(`enums.recurring.${item.recurring}`) : '',
                        item.recurring !== 'none' && item.term_months ? t('lineItems.periodsNote', { months: item.term_months }) : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </td>
                  {NUM_FIELDS.map((f) => (
                    <td key={f} className="num" data-label={t(`lineItems.${FIELD_LABEL[f]}` as 'lineItems.qty')}>
                      <input
                        className="li-input li-num mono"
                        type="number"
                        min={f === 'quantity' ? 0.0001 : 0}
                        step="any"
                        inputMode="decimal"
                        defaultValue={item[f] ?? ''}
                        placeholder={f === 'unit_cost' ? '—' : undefined}
                        data-testid={`li-${f.replace('_', '-')}`}
                        aria-label={t(`lineItems.${FIELD_LABEL[f]}` as 'lineItems.qty')}
                        onBlur={(e) => save(item, f, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                      />
                    </td>
                  ))}
                  <td className="num" data-label={t('lineItems.discount')}>
                    <span className="li-disc">
                      <input
                        className="li-input li-num mono"
                        type="number"
                        min={0}
                        max={discMode(item) === 'pct' ? 100 : undefined}
                        step="any"
                        inputMode="decimal"
                        defaultValue={discMode(item) === 'amount' ? item.discount_amount : item.discount_pct}
                        data-testid="li-discount"
                        aria-label={t('lineItems.discount')}
                        onBlur={(e) => saveDiscount(item, discMode(item), e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                      />
                      <select
                        className="li-disc-mode"
                        value={discMode(item)}
                        disabled={busy}
                        aria-label={t('lineItems.discountType')}
                        data-testid="li-discount-mode"
                        onChange={(e) => changeDiscountMode(item, e.target.value as DiscountMode)}
                      >
                        <option value="pct">{t('lineItems.discountTypePct')}</option>
                        <option value="amount">{t('lineItems.discountTypeAmount', { currency })}</option>
                      </select>
                    </span>
                  </td>
                  <td className="num" data-label={t('lineItems.taxPct')}>
                    <input
                      className="li-input li-num mono"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      inputMode="decimal"
                      defaultValue={item.tax_pct}
                      data-testid="li-tax-pct"
                      aria-label={t('lineItems.taxPct')}
                      onBlur={(e) => save(item, 'tax_pct', e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                    />
                  </td>
                  <td className="num" data-label={t('lineItems.termMonths')}>
                    {item.recurring === 'none' ? (
                      <span className="li-term-none muted" data-testid="li-term-none">
                        {t('lineItems.termOneTime')}
                      </span>
                    ) : (
                      <input
                        className="li-input li-num mono"
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        inputMode="numeric"
                        defaultValue={item.term_months ?? ''}
                        placeholder="—"
                        data-testid="li-term-months"
                        aria-label={t('lineItems.termMonths')}
                        onBlur={(e) => save(item, 'term_months', e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                      />
                    )}
                  </td>
                  <td className="num mono li-amount" data-label={t('lineItems.amount')} data-testid="li-net" data-net={item.net} title={`${t('lineItems.total')}: ${money(item.total)}`}>
                    {money(item.net)}
                    {(() => {
                      const m = lineMargin(item, currency);
                      return m ? (
                        <span className={`li-sub li-margin${m.margin < 0 ? ' is-neg' : ''}`} data-testid="li-line-margin" data-margin={m.margin}>
                          {t('lineItems.marginShort', { amount: money(m.margin), pct: m.pct ?? 0 })}
                        </span>
                      ) : null;
                    })()}
                  </td>
                  <td className="li-actions">
                    <button
                      type="button"
                      className="chip-remove"
                      aria-label={`${t('lineItems.remove')} ${item.name}`}
                      disabled={busy}
                      onClick={() => call(`${base}/${item.id}`, 'DELETE')}
                    >
                      <CrmIcon name="x" size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {items.length > 0 && (
        <dl className="li-totals mono">
          <dt>{t('lineItems.subtotal')}</dt>
          <dd>{money(totals.subtotal)}</dd>
          {totals.discount > 0 && (
            <>
              <dt>{t('lineItems.discount')}</dt>
              <dd>−{money(totals.discount)}</dd>
            </>
          )}
          {totals.tax > 0 && (
            <>
              <dt>{t('lineItems.tax')}</dt>
              <dd>{money(totals.tax)}</dd>
            </>
          )}
          <dt className="li-grand">{t('lineItems.total')}</dt>
          <dd className="li-grand">{money(totals.total)}</dd>
          {margin && (
            <>
              <dt className="li-margin-row">
                {t('lineItems.margin')}
                {margin.covered < items.length && (
                  <span className="li-margin-note"> {t('lineItems.marginCovered', { covered: margin.covered, count: items.length })}</span>
                )}
              </dt>
              <dd className={`li-margin-row${margin.margin < 0 ? ' is-neg' : ''}`} data-testid="li-margin" data-margin={margin.margin}>
                {money(margin.margin)}
                {margin.pct !== null && <span className="li-margin-pct"> · {margin.pct}%</span>}
              </dd>
            </>
          )}
        </dl>
      )}

      <div className="li-add">
        <select
          className="filter-select"
          value=""
          disabled={busy}
          aria-label={t('lineItems.addProduct')}
          data-testid="li-add-product"
          onChange={(e) => {
            const v = e.target.value;
            e.target.value = '';
            void addProduct(v);
          }}
        >
          <option value="">{products.length ? t('lineItems.addProduct') : t('lineItems.noProducts')}</option>
          {productGroups.map((g) =>
            g.folder === null && productGroups.length === 1 ? (
              g.items.map(productOption)
            ) : (
              <optgroup key={g.folder ?? ''} label={g.folder ?? t('products.folders.noFolder')} data-testid="li-product-group">
                {g.items.map(productOption)}
              </optgroup>
            ),
          )}
        </select>
        {!adding ? (
          <button type="button" className="link-btn" onClick={() => setAdding(true)} data-testid="li-add-custom">
            {t('lineItems.addCustom')}
          </button>
        ) : (
          <form
            className="li-custom"
            onSubmit={(e) => {
              e.preventDefault();
              void addCustom();
            }}
          >
            <input
              className="input"
              autoFocus
              value={custom.name}
              placeholder={t('lineItems.customName')}
              aria-label={t('lineItems.customName')}
              data-testid="li-custom-name"
              maxLength={500}
              onChange={(e) => setCustom((c) => ({ ...c, name: e.target.value }))}
            />
            <input
              className="input li-num mono"
              type="number"
              min={0.0001}
              step="any"
              value={custom.quantity}
              aria-label={t('lineItems.qty')}
              onChange={(e) => setCustom((c) => ({ ...c, quantity: e.target.value }))}
            />
            <input
              className="input li-num mono"
              type="number"
              min={0}
              step="any"
              value={custom.price}
              placeholder={t('lineItems.unitPrice')}
              aria-label={t('lineItems.unitPrice')}
              onChange={(e) => setCustom((c) => ({ ...c, price: e.target.value }))}
            />
            <button type="submit" className="btn btn-solid btn-small" disabled={busy || !custom.name.trim()} data-testid="li-custom-add">
              {t('common.add')}
            </button>
            <button type="button" className="link-btn" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </button>
          </form>
        )}
        <Link href="/app/crm/products" className="link-btn li-catalog">
          {t('lineItems.catalog')}
        </Link>
      </div>

      {items.length > 0 && (
        <fieldset className="li-source" disabled={busy}>
          <legend className="mono">{t('lineItems.amountSource')}</legend>
          <label>
            <input
              type="radio"
              name={`li-source-${dealId}`}
              checked={fromItems}
              onChange={() => call(`/api/crm/deals/${dealId}`, 'PATCH', { amountOverride: false })}
            />
            {t('lineItems.fromItems', { amount: money(totals.net) })}
          </label>
          <label>
            <input
              type="radio"
              name={`li-source-${dealId}`}
              checked={!fromItems}
              onChange={() => call(`/api/crm/deals/${dealId}`, 'PATCH', { amountOverride: true })}
            />
            {t('lineItems.manual', { amount: money(dealAmount) })}
          </label>
        </fieldset>
      )}

      {error && (
        <p className="form-error" role="alert" data-testid="li-error">
          {error}
        </p>
      )}

      <dialog
        ref={confirmRef}
        className="ui-modal ui-confirm"
        role="alertdialog"
        aria-labelledby={`li-confirm-${dealId}`}
        data-testid="li-amount-confirm"
        onCancel={(e) => {
          e.preventDefault();
          void resolvePending('cancel');
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) void resolvePending('cancel');
        }}
      >
        {pendingAdd && (
          <>
            <div className="ui-modal-head">
              <h2 className="ui-modal-title" id={`li-confirm-${dealId}`}>
                {t('lineItems.replaceTitle')}
              </h2>
            </div>
            <div className="ui-modal-body">{t('lineItems.replaceBody', { amount: money(dealAmount) })}</div>
            <div className="ui-modal-foot">
              <button type="button" className="btn btn-sm" onClick={() => void resolvePending('cancel')}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void resolvePending('keep')} data-testid="li-keep-amount">
                {t('lineItems.keepAmount', { amount: money(dealAmount) })}
              </button>
              <button type="button" className="btn btn-sm btn-primary" autoFocus onClick={() => void resolvePending('replace')} data-testid="li-replace-amount">
                {t('lineItems.useItems')}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
