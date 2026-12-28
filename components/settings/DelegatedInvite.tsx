'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import CopyButton from '@/components/link/CopyButton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FormSection from '@/components/ui/FormSection';
import { joinNames } from '@/lib/app-access-label';
import { PRODUCT_CONFIG, type ProductKey } from '@/lib/products';
import type { InviteOutcome } from '@/lib/workspace-invites';
import type { InviteDto } from '@/lib/workspace-directory';

/**
 * Invitar por una capacidad (`<app>.invite` o `<app>.people`) sin ser admin:
 * la persona entra como member y solo con las apps marcadas, que son a lo sumo
 * las que quien invita puede dar. El servidor lo fuerza (/api/teams/invites);
 * esto solo lo refleja.
 */
export default function DelegatedInvite({
  apps,
  locale,
  invites = [],
  onChanged,
}: {
  apps: ProductKey[];
  locale: string;
  /** Las invitaciones delegadas pendientes que hizo quien mira (el servidor no manda otras). */
  invites?: InviteDto[];
  onChanged?: () => Promise<void> | void;
}) {
  const t = useTranslations('settings.members.perm.delegated');
  const [revoking, setRevoking] = useState<InviteDto | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowMsg, setRowMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const appNames = (a: InviteDto['apps']) => (a === '*' ? '' : joinNames(a.map((k) => PRODUCT_CONFIG[k].name), locale));

  async function act(inv: InviteDto, method: 'POST' | 'DELETE') {
    setRowBusy(inv.id);
    setRowMsg(null);
    const res = await fetch(`/api/teams/invites/${encodeURIComponent(inv.id)}`, { method, headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null);
    setRowBusy(null);
    if (!res?.ok) {
      setRowMsg({ ok: false, text: res?.status === 429 ? t('limited') : res?.status === 403 ? t('forbidden') : t('failed') });
      return;
    }
    setRowMsg({ ok: true, text: method === 'DELETE' ? t('revoked', { email: inv.email || t('linkLabel') }) : t('resent', { email: inv.email }) });
    await onChanged?.();
  }
  const [emails, setEmails] = useState('');
  const [picked, setPicked] = useState<ProductKey[]>(apps.length === 1 ? apps : []);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<InviteOutcome[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = joinNames(
    apps.map((a) => PRODUCT_CONFIG[a].name),
    locale,
  );

  async function post(body: Record<string, unknown>): Promise<{ results: InviteOutcome[]; invalid?: string[] } | null> {
    if (!picked.length) {
      setError(t('pickApp'));
      return null;
    }
    setBusy(true);
    setError(null);
    const res = await fetch('/api/teams/invites', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'member', apps: picked, locale, ...body }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(res?.status === 403 ? t('forbidden') : res?.status === 429 ? t('limited') : res?.status === 400 ? t('invalidEmails') : t('failed'));
      return null;
    }
    return (await res.json()) as { results: InviteOutcome[]; invalid?: string[] };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!emails.trim() || busy) return;
    const data = await post({ emails });
    if (!data) return;
    setResults(data.results);
    if (data.invalid?.length) setError(t('invalidList', { list: data.invalid.join(', ') }));
    setEmails('');
    await onChanged?.();
  }

  async function onLink() {
    if (busy) return;
    const data = await post({ link: true });
    if (data) setResults(data.results);
    await onChanged?.();
  }

  return (
    <FormSection setting="members-invite" title={t('title', { apps: names })} description={t('desc')}>
      <form className="ws-invite" onSubmit={onSubmit} data-testid="delegated-invite">
        {apps.length > 1 && (
          <fieldset className="ui-field ws-delegated-apps">
            <legend className="label">{t('apps')}</legend>
            {apps.map((a) => (
              <label key={a} className="ws-delegated-app">
                <input
                  type="checkbox"
                  checked={picked.includes(a)}
                  onChange={(e) => setPicked((cur) => (e.target.checked ? apps.filter((k) => k === a || cur.includes(k)) : cur.filter((k) => k !== a)))}
                  data-testid={`delegated-invite-app-${a}`}
                />
                <span>{PRODUCT_CONFIG[a].name}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="ui-field">
          <label className="label" htmlFor="delegated-invite-emails">
            {t('emails')}
          </label>
          <textarea
            id="delegated-invite-emails"
            className="input ws-invite-emails"
            rows={2}
            value={emails}
            onChange={(e) => setEmails(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={t('placeholder')}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="st-form-foot ws-invite-foot">
          <button type="submit" className="btn btn-primary" style={{ minHeight: 40 }} disabled={!emails.trim() || busy} aria-busy={busy || undefined} data-testid="delegated-invite-send">
            {t('send')}
          </button>
          <button type="button" className="btn btn-secondary" style={{ minHeight: 40 }} onClick={() => void onLink()} disabled={busy} data-testid="delegated-invite-link">
            {t('link')}
          </button>
        </div>
      </form>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {invites.length > 0 && (
        <section className="ws-delegated-requests" aria-labelledby="delegated-pending-title" data-testid="delegated-pending">
          <h3 id="delegated-pending-title" className="ws-access-title">
            {t('pendingTitle')}
          </h3>
          <ul className="ws-delegated-list">
            {invites.map((inv) => (
              <li key={inv.id} className="ws-delegated-row" data-testid={`delegated-pending-${inv.id}`}>
                <span className="ws-delegated-who">
                  <span className="st-strong">{inv.email || t('linkLabel')}</span>
                  <span className="ui-help">{inv.expired ? t('expired', { apps: appNames(inv.apps) }) : t('pendingApps', { apps: appNames(inv.apps) })}</span>
                </span>
                <span className="ws-delegated-actions">
                  {inv.url && !inv.email && <CopyButton text={inv.url} label={t('copy')} className="btn btn-secondary btn-sm" />}
                  {inv.canResend && (
                    <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 40 }} disabled={rowBusy === inv.id} onClick={() => void act(inv, 'POST')} data-testid={`delegated-resend-${inv.id}`}>
                      {t('resend')}
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 40 }} disabled={rowBusy === inv.id} onClick={() => setRevoking(inv)} data-testid={`delegated-revoke-${inv.id}`} aria-label={t('revokeOf', { email: inv.email || t('linkLabel') })}>
                    {t('revoke')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {rowMsg && (
            <p className={rowMsg.ok ? 'ui-help' : 'ui-error'} role={rowMsg.ok ? 'status' : 'alert'} data-testid="delegated-pending-status">
              {rowMsg.text}
            </p>
          )}
        </section>
      )}
      <ConfirmDialog
        open={revoking !== null}
        busy={rowBusy !== null}
        title={t('revokeTitle', { email: revoking?.email || t('linkLabel') })}
        body={t('revokeBody')}
        confirmLabel={t('revoke')}
        cancelLabel={t('cancel')}
        onConfirm={() => {
          const inv = revoking;
          setRevoking(null);
          if (inv) void act(inv, 'DELETE');
        }}
        onCancel={() => setRevoking(null)}
      />
      {results && (
        <div className="ws-results" role="status" aria-live="polite">
          {results.map((r, i) => (
            <div key={`${r.email}-${i}`} className={`ws-result ws-result-${r.status}`} data-testid="delegated-invite-result">
              <span className="data ws-result-email">{r.email || t('linkLabel')}</span>
              <span className="ws-result-status">{t(`result.${r.email ? r.status : 'link'}`)}</span>
              {r.url && r.status !== 'sent' && <CopyButton text={r.url} label={t('copy')} className="btn btn-secondary btn-sm" />}
            </div>
          ))}
        </div>
      )}
    </FormSection>
  );
}
