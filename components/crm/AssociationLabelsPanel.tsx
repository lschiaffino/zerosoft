'use client';

import { useState } from 'react';
import { useSyncedState } from './useSyncedState';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { RemoveIcon } from './RowTools';
import { CONTACT_COMPANY_LABELS } from '@/lib/crm-constants';

type BuiltinPair = 'contact_company' | 'deal_contact' | 'deal_company';

interface Label {
  id: string;
  /** Una de las de fábrica o `object:<id>` (las de un objeto propio). */
  pair: string;
  name: string;
  /** El nombre desde la otra punta ('' = el mismo): etiqueta pareada, como "Jefe de" / "Reporta a". */
  inverse_name?: string;
}

const PAIRS: BuiltinPair[] = ['contact_company', 'deal_contact', 'deal_company'];

/**
 * Labels de asociación del workspace (Ajustes › Datos), como en HubSpot:
 * contacto ↔ empresa ("Contacto de facturación"), deal ↔ contacto ("Decisor")
 * y deal ↔ empresa ("Revendedor").
 * Cada objeto propio tiene su juego, para todas las asociaciones de sus
 * registros ("Dueño" entre un vehículo y un contacto).
 * Solo owner y admins los crean, renombran y borran; la ficha los ofrece en
 * las tarjetas de asociaciones.
 * Cada label tiene un segundo nombre opcional, el de la otra punta (pareado,
 * como en HubSpot): cada columna dice a qué registro describe.
 */
export default function AssociationLabelsPanel({
  initial,
  canEdit,
  objects = [],
}: {
  initial: Label[];
  canEdit: boolean;
  /** Objetos propios del workspace: una sección por objeto. */
  objects?: Array<{ id: string; slug: string; plural: string; singular?: string }>;
}) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [labels, setLabels] = useSyncedState(initial);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [inverseDrafts, setInverseDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(method: string, url: string, body?: unknown): Promise<Response | null> {
    setBusy(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
      return null;
    }
    router.refresh();
    return res;
  }

  async function add(e: React.FormEvent, pair: string) {
    e.preventDefault();
    const name = (drafts[pair] ?? '').trim();
    if (!name) return;
    const inverseName = (inverseDrafts[pair] ?? '').trim();
    const res = await call('POST', '/api/crm/association-labels', { pair, name, ...(inverseName ? { inverseName } : {}) });
    if (res) {
      const created = (await res.json()) as Label;
      setLabels((prev) => [...prev, created]);
      setDrafts((d) => ({ ...d, [pair]: '' }));
      setInverseDrafts((d) => ({ ...d, [pair]: '' }));
    }
  }

  async function rename(id: string, change: { name?: string; inverseName?: string }) {
    const res = await call('PATCH', '/api/crm/association-labels', { id, ...change });
    if (res) {
      const saved = (await res.json()) as Label;
      setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, name: saved.name, inverse_name: saved.inverse_name ?? '' } : l)));
    }
  }

  /** Campo sin controlar: Enter guarda, Esc deshace; vacío vuelve al valor (el inverso vacío sí se guarda). */
  const keys = (current: string) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      e.currentTarget.value = current;
      e.currentTarget.blur();
    }
  };

  async function remove(id: string) {
    if (await call('DELETE', `/api/crm/association-labels?id=${encodeURIComponent(id)}`)) {
      setLabels((prev) => prev.filter((l) => l.id !== id));
    }
  }

  return (
    <div className="assoc-labels" data-testid="assoc-labels">
      <p className="ui-help assoc-labels-paired">{t('assocLabels.paired')}</p>
      {[
        ...PAIRS.map((pair) => ({
          pair: pair as string,
          key: pair as string,
          title: t(`assocLabels.pairs.${pair}`),
          placeholder: t(`assocLabels.placeholders.${pair}`),
          inversePlaceholder: t(`assocLabels.inversePlaceholders.${pair}`),
          nameSide: t(`assocLabels.sides.${pair}.name`),
          inverseSide: t(`assocLabels.sides.${pair}.inverse`),
        })),
        ...objects.map((o) => ({
          pair: `object:${o.id}`,
          key: `object-${o.slug}`,
          title: t('assocLabels.objectPair', { plural: o.plural }),
          placeholder: t('assocLabels.placeholders.object'),
          inversePlaceholder: t('assocLabels.inversePlaceholders.object'),
          nameSide: t('assocLabels.sides.object.name'),
          inverseSide: t('assocLabels.sides.object.inverse', { singular: o.singular ?? o.plural }),
        })),
      ].map(({ pair, key, title, placeholder, inversePlaceholder, nameSide, inverseSide }) => {
        const rows = labels.filter((l) => l.pair === pair);
        return (
          <section key={pair} className="assoc-labels-group" data-testid={`assoc-labels-${key}`}>
            <h3 className="assoc-labels-title">{title}</h3>
            {pair === 'contact_company' && (
              <p className="ui-help">
                {t('assocLabels.builtin', {
                  labels: CONTACT_COMPANY_LABELS.map((k) => t(`enums.contactCompanyLabel.${k}`)).join(', '),
                })}
              </p>
            )}
            {rows.length === 0 ? (
              <p className="muted assoc-labels-empty">{t('assocLabels.empty')}</p>
            ) : (
              <ul className="assoc-labels-list">
                <li className="assoc-labels-head" aria-hidden="true">
                  <span>{nameSide}</span>
                  <span>{inverseSide}</span>
                </li>
                {rows.map((l) => (
                  <li key={l.id} className="assoc-labels-row" data-testid="assoc-labels-row" data-id={l.id} data-paired={l.inverse_name ? 'true' : undefined}>
                    {/* En pantallas angostas los dos nombres van uno abajo del otro, cada uno con el título de su lado
                        (el encabezado de columnas se oculta): así un nombre largo se lee entero. */}
                    <label className="assoc-labels-field">
                      <span className="assoc-labels-side" aria-hidden="true">
                        {nameSide}
                      </span>
                      <input
                        // Sin controlar: un nombre nuevo (propio o de otro admin, en vivo) vuelve a armar el campo con ese nombre.
                        key={l.name}
                        className="input assoc-labels-name"
                        defaultValue={l.name}
                        aria-label={`${t('assocLabels.name')}: ${l.name}`}
                        title={nameSide}
                        maxLength={60}
                        disabled={!canEdit || busy}
                        data-testid="assoc-labels-name"
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v && v !== l.name) void rename(l.id, { name: v });
                          else if (!v) e.target.value = l.name;
                        }}
                        onKeyDown={keys(l.name)}
                      />
                    </label>
                    <label className="assoc-labels-field">
                      <span className="assoc-labels-side" aria-hidden="true">
                        {inverseSide}
                      </span>
                      <input
                        key={`inverse:${l.inverse_name ?? ''}`}
                        className="input assoc-labels-inverse"
                        defaultValue={l.inverse_name ?? ''}
                        placeholder={t('assocLabels.sameName')}
                        aria-label={`${inverseSide}: ${l.name}`}
                        title={inverseSide}
                        maxLength={60}
                        disabled={!canEdit || busy}
                        data-testid="assoc-labels-inverse"
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v !== (l.inverse_name ?? '')) void rename(l.id, { inverseName: v });
                        }}
                        onKeyDown={keys(l.inverse_name ?? '')}
                      />
                    </label>
                    {canEdit && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-danger btn-sm btn-icon"
                        onClick={() => void remove(l.id)}
                        disabled={busy}
                        aria-label={`${t('assocLabels.delete')}: ${l.name}`}
                        title={t('assocLabels.delete')}
                      >
                        <RemoveIcon />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEdit && (
              <form className="assoc-labels-add" onSubmit={(e) => void add(e, pair)}>
                <input
                  className="input"
                  value={drafts[pair] ?? ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [pair]: e.target.value }))}
                  placeholder={placeholder}
                  aria-label={`${t('assocLabels.name')} (${title})`}
                  title={nameSide}
                  maxLength={60}
                  data-testid={`assoc-labels-input-${key}`}
                />
                <input
                  className="input"
                  value={inverseDrafts[pair] ?? ''}
                  onChange={(e) => setInverseDrafts((d) => ({ ...d, [pair]: e.target.value }))}
                  placeholder={inversePlaceholder}
                  aria-label={`${inverseSide} (${title})`}
                  title={inverseSide}
                  maxLength={60}
                  data-testid={`assoc-labels-inverse-input-${key}`}
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !(drafts[pair] ?? '').trim()} data-testid={`assoc-labels-add-${key}`}>
                  {t('assocLabels.add')}
                </button>
              </form>
            )}
          </section>
        );
      })}
      {!canEdit && <p className="ui-help">{t('common.adminOnly')}</p>}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
