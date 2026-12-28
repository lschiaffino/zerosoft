'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import CopyButton from '@/components/link/CopyButton';
import DataTable from '@/components/ui/DataTable';
import EmptyState from '@/components/ui/EmptyState';
import FormSection from '@/components/ui/FormSection';
import LocalText from '@/components/ui/LocalText';
import { parseDbUtc } from '@/lib/utils';

interface TokenDto {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  createdByLabel: string;
  lastUsedAt: string | null;
}

function formatTs(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(parseDbUtc(iso));
}

/**
 * Ajustes › Workspace › SCIM: la URL base y los tokens para el IdP (Okta,
 * Entra). Solo owner y admins. El token completo se ve una sola vez; revocarlo
 * corta la sincronización al instante. Sin licencia Enterprise con `scim`,
 * solo lo dice.
 */
export default function ScimPanel({ domains }: { domains: string[] }) {
  const t = useTranslations('settings.workspaceForm.scim');
  const locale = useLocale();
  const [state, setState] = useState<'loading' | 'error' | 'unlicensed' | 'ready'>('loading');
  const [tokens, setTokens] = useState<TokenDto[]>([]);
  const [name, setName] = useState('');
  const [newToken, setNewToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [base, setBase] = useState('');

  useEffect(() => {
    setBase(`${window.location.origin}/api/scim/v2`);
    let alive = true;
    fetch('/api/teams/scim')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { licensed: boolean; tokens: TokenDto[] };
        if (!alive) return;
        setTokens(data.tokens);
        setState(data.licensed ? 'ready' : 'unlicensed');
      })
      .catch(() => alive && setState('error'));
    return () => {
      alive = false;
    };
  }, []);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch('/api/teams/scim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: name.trim() }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => ({}))) as Partial<TokenDto> & { token?: string; error?: string }) : {};
    if (res?.status === 201 && data.token && data.id) {
      setNewToken(data.token);
      setTokens((prev) => [
        { id: data.id!, name: data.name ?? name.trim(), prefix: data.prefix ?? '', createdAt: data.createdAt ?? new Date().toISOString(), createdByLabel: '', lastUsedAt: null },
        ...prev,
      ]);
      setName('');
    } else {
      setError(data.error === 'too_many' ? t('tooMany') : t('error'));
    }
    setBusy(false);
  }

  async function onRevoke(token: TokenDto) {
    if (!window.confirm(t('revokeConfirm', { name: token.name }))) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/teams/scim?id=${encodeURIComponent(token.id)}`, { method: 'DELETE' }).catch(() => null);
    if (res?.status === 204) {
      setTokens((prev) => prev.filter((k) => k.id !== token.id));
      setNewToken(null);
    } else setError(t('revokeError'));
    setBusy(false);
  }

  return (
    <FormSection
      setting="workspace-scim"
      id="scim"
      title={t('title')}
      description={t('desc')}
      footer={<p className="ui-section-note">{t('note')}</p>}
    >
      <div data-testid="scim-panel" data-state={state}>
        {state === 'loading' && (
          <p className="st-muted" role="status">
            {t('loading')}
          </p>
        )}
        {state === 'error' && (
          <p className="ui-error" role="alert">
            {t('loadError')}
          </p>
        )}
        {state === 'unlicensed' && (
          <p className="st-muted" data-testid="scim-unlicensed">
            {t('notLicensed')}
          </p>
        )}
        {state === 'ready' && (
          <>
            <div className="ui-field">
              <label className="label" htmlFor="scim-base-url">
                {t('baseUrl')}
              </label>
              <div className="st-reveal-row">
                <input id="scim-base-url" className="input data" readOnly value={base} data-testid="scim-base-url" />
                <CopyButton text={base} className="btn btn-secondary btn-sm" />
              </div>
              <p className="ui-help">{domains.length ? t('domainsOk', { domains: domains.join(', ') }) : t('domainsNeeded')}</p>
            </div>

            <form className="st-create" onSubmit={onCreate}>
              <div className="ui-field st-create-field">
                <label className="label" htmlFor="scim-token-name">
                  {t('tokenName')}
                </label>
                <input
                  id="scim-token-name"
                  className="input"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('tokenNamePlaceholder')}
                  maxLength={80}
                  autoComplete="off"
                  data-testid="scim-token-name"
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!name.trim()} aria-busy={busy || undefined} data-testid="scim-create">
                {t('create')}
              </button>
            </form>

            {error && (
              <p className="ui-error" role="alert">
                {error}
              </p>
            )}

            {newToken && (
              <div className="st-reveal" role="status" data-testid="scim-new-token">
                <p className="label">{t('createdTitle')}</p>
                <div className="st-reveal-row">
                  <code className="data st-secret">{newToken}</code>
                  <CopyButton text={newToken} className="btn btn-secondary btn-sm" />
                </div>
                <p className="ui-help">{t('createdWarning')}</p>
              </div>
            )}

            <DataTable
              caption={t('title')}
              rows={tokens}
              rowKey={(k) => k.id}
              compact
              className="st-table-stack"
              empty={<EmptyState quiet title={t('emptyTitle')} body={t('emptyBody')} />}
              columns={[
                { key: 'name', header: t('colName'), cell: (k) => <span className="st-strong" data-testid="scim-token-row">{k.name}</span> },
                { key: 'prefix', header: t('colToken'), cell: (k) => `${k.prefix}…`, data: true },
                { key: 'created', header: t('colCreated'), cell: (k) => <LocalText>{formatTs(k.createdAt, locale)}</LocalText>, data: true },
                {
                  key: 'used',
                  header: t('colLastUsed'),
                  cell: (k) => (k.lastUsedAt ? <LocalText>{formatTs(k.lastUsedAt, locale)}</LocalText> : <span className="st-muted">{t('never')}</span>),
                  data: true,
                },
                {
                  key: 'actions',
                  header: <span className="sr-only">{t('colActions')}</span>,
                  cell: (k) => (
                    <div className="st-row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-danger btn-sm"
                        onClick={() => onRevoke(k)}
                        disabled={busy}
                        aria-label={t('revokeOf', { name: k.name })}
                        data-testid="scim-revoke"
                      >
                        {t('revoke')}
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          </>
        )}
      </div>
    </FormSection>
  );
}
