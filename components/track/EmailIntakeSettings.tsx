'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import type { EmailDomainDto } from '@/lib/track-email-domains';
import type { IntakeAddressDto } from '@/lib/track-email-intake';
import EmailIntakeAuto from './EmailIntakeAuto';
import EmailIntakeCustom, { type PatchResult } from './EmailIntakeCustom';
import { pushNotice } from './trackUndo';

interface IntakeData {
  available: boolean;
  canManage: boolean;
  dailyLimit: number;
  maxAddresses: number;
  domainsAvailable: boolean;
  domains: EmailDomainDto[];
  rows: IntakeAddressDto[];
}

type Template = { id: string; name: string };

async function send<T>(url: string, method: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const data = (res ? await res.json().catch(() => ({})) : {}) as T;
  return { ok: Boolean(res?.ok), status: res?.status ?? 0, data };
}

/**
 * Entrada por email del team (como "Create issues via email" de Linear):
 * direcciones track+… que cualquiera puede usar sin cuenta. Los miembros las
 * ven y copian; los dueños del team y los admins las crean, prenden o apagan,
 * rotan y les eligen una plantilla. Los invitados no ven nada.
 */
export default function EmailIntakeSettings({ projectId, templates }: { projectId: string; templates: Template[] }) {
  const t = useTranslations('track.emailIntake');
  const tc = useTranslations('track.common');
  const id = useId();
  const [data, setData] = useState<IntakeData | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rotating, setRotating] = useState<IntakeAddressDto | null>(null);
  const [newTemplate, setNewTemplate] = useState('');
  const url = `/api/track/projects/${projectId}/email-intake`;

  const load = useCallback(async () => {
    const r = await send<IntakeData>(url, 'GET');
    if (r.ok) {
      setData(r.data);
      setLoadError(false);
    } else if (r.status === 403 || r.status === 404) setHidden(true);
    else setLoadError(true);
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  const replaceRow = (row: IntakeAddressDto) => setData((d) => (d ? { ...d, rows: d.rows.map((r) => (r.id === row.id ? row : r)) } : d));

  const fail = (status: number, code?: string) => {
    setError(status === 409 && code === 'limit_reached' ? t('limit', { count: data?.maxAddresses ?? 0 }) : status === 403 ? t('ownersOnly') : t('error'));
  };

  const create = async (templateId: string | null) => {
    setError(null);
    setBusy('new');
    const r = await send<IntakeAddressDto & { error?: string }>(url, 'POST', { templateId });
    setBusy(null);
    if (!r.ok) return fail(r.status, r.data.error);
    setNewTemplate('');
    setData((d) => (d ? { ...d, rows: [...d.rows, r.data] } : d));
  };

  const patch = async (row: IntakeAddressDto, body: Record<string, unknown>, optimistic?: Partial<IntakeAddressDto>) => {
    setError(null);
    setBusy(row.id);
    if (optimistic) replaceRow({ ...row, ...optimistic });
    const r = await send<IntakeAddressDto & { error?: string }>(url, 'PATCH', { addressId: row.id, ...body });
    setBusy(null);
    if (!r.ok) {
      replaceRow(row);
      fail(r.status, r.data.error);
      return false;
    }
    replaceRow(r.data);
    return true;
  };

  /** Dirección propia y dominio de salida: el error lo muestra la fila. */
  const patchCustom = async (row: IntakeAddressDto, body: Record<string, unknown>): Promise<PatchResult> => {
    setError(null);
    setBusy(row.id);
    const r = await send<IntakeAddressDto & { error?: string; domain?: EmailDomainDto }>(url, 'PATCH', { addressId: row.id, ...body });
    setBusy(null);
    if (!r.ok) return { ok: false, status: r.status, error: r.status === 403 ? 'forbidden' : r.data.error };
    const { domain, ...next } = r.data;
    replaceRow(next as IntakeAddressDto);
    if (domain) setData((d) => (d ? { ...d, domains: [...d.domains.filter((x) => x.domain !== domain.domain), domain] } : d));
    return { ok: true, status: r.status, domain };
  };

  const copy = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      pushNotice(t('copied'));
    } catch {
      setError(t('copyError'));
    }
  };

  if (hidden) return null;
  const titleId = `${id}-title`;
  return (
    <section className="track-intake" aria-labelledby={titleId} data-testid="track-email-intake">
      <h3 className="tp-card-title" id={titleId}>
        {t('title')}
      </h3>
      <p className="ui-help">{t('help')}</p>
      {loadError ? (
        <p className="ui-error" role="alert">
          {t('loadError')}
        </p>
      ) : !data ? (
        <p className="ui-help" role="status">
          {tc('loading')}
        </p>
      ) : !data.available ? (
        <p className="ui-help" data-testid="track-email-intake-unavailable">
          {t('unavailable')}
        </p>
      ) : (
        <>
          {error ? (
            <p className="ui-error" role="alert">
              {error}
            </p>
          ) : null}
          {data.rows.length === 0 ? (
            <EmptyState
              compact
              body={data.canManage ? t('emptyBody') : t('emptyMember')}
              action={
                data.canManage ? (
                  <button type="button" className="btn btn-primary btn-sm" aria-busy={busy === 'new'} onClick={() => void create(null)} data-testid="track-email-intake-create">
                    {t('create')}
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="track-intake-list" role="list">
              {data.rows.map((row) => {
                const name = row.templateName ? t('templateAddress', { name: row.templateName }) : t('teamAddress');
                return (
                  <li key={row.id} className="track-intake-row" data-testid="track-email-intake-row" data-address-id={row.id} data-enabled={row.enabled ? '1' : '0'}>
                    <span className="track-intake-name">{name}</span>
                    <div className="track-intake-addr">
                      <input
                        className="input data"
                        readOnly
                        value={row.address ?? ''}
                        aria-label={`${t('address')}: ${name}`}
                        onFocus={(e) => e.currentTarget.select()}
                        data-testid="track-email-intake-address"
                      />
                      <button type="button" className="btn btn-sm" onClick={() => row.address && void copy(row.address)} data-testid="track-email-intake-copy">
                        {t('copy')}
                      </button>
                    </div>
                    <div className="track-intake-controls">
                      <label className="ui-switch">
                        <input
                          type="checkbox"
                          role="switch"
                          checked={row.enabled}
                          disabled={!data.canManage || busy === row.id}
                          onChange={(e) => void patch(row, { enabled: e.target.checked }, { enabled: e.target.checked })}
                          data-testid="track-email-intake-toggle"
                        />
                        {t('enabled')}
                      </label>
                      <label className="track-intake-template">
                        <span className="track-intake-label">{t('template')}</span>
                        <select
                          className="select"
                          value={row.templateId ?? ''}
                          disabled={!data.canManage || busy === row.id}
                          onChange={(e) => void patch(row, { templateId: e.target.value || null })}
                          data-testid="track-email-intake-template"
                        >
                          <option value="">{t('noTemplate')}</option>
                          {templates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {data.canManage ? (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busy === row.id} onClick={() => setRotating(row)} data-testid="track-email-intake-rotate">
                          {t('rotate')}
                        </button>
                      ) : null}
                    </div>
                    {!row.enabled ? <p className="ui-help">{t('off')}</p> : null}
                    <EmailIntakeCustom
                      row={row}
                      canManage={data.canManage}
                      busy={busy === row.id}
                      domain={data.domains.find((d) => row.customEmail && d.domain === row.customEmail.split('@')[1]) ?? null}
                      domainsAvailable={data.domainsAvailable}
                      onPatch={(body) => patchCustom(row, body)}
                    />
                    <EmailIntakeAuto row={row} canManage={data.canManage} busy={busy === row.id} onPatch={(body) => patchCustom(row, body)} />
                  </li>
                );
              })}
            </ul>
          )}
          {data.canManage && data.rows.length > 0 && data.rows.length < data.maxAddresses ? (
            <div className="track-intake-add">
              <label className="track-intake-template">
                <span className="track-intake-label">{t('template')}</span>
                <select className="select" value={newTemplate} onChange={(e) => setNewTemplate(e.target.value)} data-testid="track-email-intake-new-template">
                  <option value="">{t('noTemplate')}</option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn-sm" aria-busy={busy === 'new'} onClick={() => void create(newTemplate || null)} data-testid="track-email-intake-add">
                {t('add')}
              </button>
            </div>
          ) : null}
          {templates.length > 0 ? <p className="ui-help">{t('templateHelp')}</p> : null}
          {!data.canManage ? <p className="ui-help">{t('ownersOnly')}</p> : null}
          <ul className="ui-help track-intake-notes">
            <li>{t('replies')}</li>
            <li>{t('limits', { count: data.dailyLimit })}</li>
          </ul>
        </>
      )}
      <ConfirmDialog
        open={Boolean(rotating)}
        title={t('rotateTitle')}
        body={t('rotateBody')}
        confirmLabel={t('rotateConfirm')}
        cancelLabel={tc('cancel')}
        danger
        busy={busy === rotating?.id}
        onConfirm={() => {
          const row = rotating;
          if (!row) return;
          void patch(row, { rotate: true }).then((ok) => {
            setRotating(null);
            if (ok) pushNotice(t('rotated'));
          });
        }}
        onCancel={() => setRotating(null)}
      />
    </section>
  );
}
