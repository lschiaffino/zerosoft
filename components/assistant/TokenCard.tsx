'use client';

/**
 * Tarjeta "Nuevo token de API" (propose_api_token). El asistente solo la
 * propone; acá la persona revisa el nombre, las apps, si permite cambios y el
 * vencimiento, y aprieta "Crear token".
 *
 * El valor del token llega en la respuesta de ese clic y vive solo en el
 * estado de este componente: se muestra una vez, con Copiar. No va a la lista
 * de mensajes, ni a un evento, ni al almacenamiento del navegador; al cerrar la
 * charla o apretar "Ya lo guardé" desaparece. El modelo nunca lo recibe.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { SCOPE_APP } from '@/lib/api-scopes';
import type { ActionView } from '@/lib/assistant/engine';
import { TOKEN_EXPIRY_DAYS, TOKEN_NAME_MAX, tokenScopes } from '@/lib/assistant/token-card';
import { PRODUCT_CONFIG } from '@/lib/products';

const ERRORS = new Set(['forbidden', 'scope_not_allowed', 'rate_limited', 'not_pending', 'not_found', 'invalid_body', 'failed']);
const SETTINGS_HREF = '/app/settings/api';

function resourceLabel(resource: string): string {
  const app = SCOPE_APP[resource] ?? resource;
  return (PRODUCT_CONFIG as Record<string, { name: string } | undefined>)[app]?.name ?? `${resource.charAt(0).toUpperCase()}${resource.slice(1)}`;
}

export default function TokenCard({ action, onDecided }: { action: ActionView; onDecided: (a: ActionView) => void }) {
  const t = useTranslations('assistant.tokenCard');
  const locale = useLocale();
  const uid = useId();
  const proposal = action.token ?? { name: '', resources: [], expiresDays: 90, warn: false };
  const [name, setName] = useState(proposal.name);
  const [resources, setResources] = useState<string[]>(proposal.resources);
  const [write, setWrite] = useState(false);
  const [expiresDays, setExpiresDays] = useState<number>(proposal.expiresDays);
  const [busy, setBusy] = useState<'create' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** El valor del token: solo acá, hasta que la persona lo guarda o cierra la charla. */
  const [secret, setSecret] = useState<string | null>(null);

  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const copyTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  /** Copiar el token. Sin portapapeles (http sin TLS, permisos) lo dice: el valor queda seleccionable a mano. */
  async function copy() {
    if (!secret) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret);
        ok = true;
      }
    } catch {
      ok = false;
    }
    setCopied(ok ? 'ok' : 'failed');
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1800);
  }

  const scopes = useMemo(() => tokenScopes(resources, write), [resources, write]);
  /** Apps elegidas que sin "Permitir cambios" no dan nada (agentes, robots y flujos solo se pueden correr). */
  const runOnly = useMemo(() => resources.filter((r) => tokenScopes([r], false).length === 0), [resources]);
  const pending = action.status === 'pending';
  const canCreate = Boolean(name.trim()) && scopes.length > 0 && !busy;

  async function send(body: Record<string, unknown>, kind: 'create' | 'cancel') {
    if (busy) return;
    setBusy(kind);
    setError(null);
    const res = await fetch(`/api/assistant/actions/${action.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ ...body, locale }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { action?: ActionView; token?: string; error?: string } | null;
    setBusy(null);
    if (res?.ok && typeof data?.token === 'string') setSecret(data.token);
    if (data?.action) onDecided(data.action);
    if (!res?.ok) setError(t(`errors.${data?.error && ERRORS.has(data.error) ? data.error : 'failed'}`));
  }

  const create = () => {
    if (!canCreate) return;
    void send({ decision: 'create_token', token: { name: name.trim(), resources, write, expiresDays } }, 'create');
  };

  return (
    <div className="asst-action asst-token" data-testid="assistant-action" data-kind="token" data-status={action.status}>
      <p className="asst-action-kicker">{t('kicker')}</p>
      {pending ? (
        <form
          className="asst-token-form"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <p className="asst-token-intro">{t('intro')}</p>
          {proposal.warn && (
            <p className="asst-token-warn" role="note" data-testid="assistant-token-warn">
              {t('warn')}
            </p>
          )}
          <div className="asst-token-field">
            <label className="label" htmlFor={`${uid}-name`}>
              {t('name')}
            </label>
            <input
              id={`${uid}-name`}
              className="input"
              value={name}
              maxLength={TOKEN_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              data-testid="assistant-token-name"
            />
          </div>
          <fieldset className="asst-token-set">
            <legend className="label">{t('apps')}</legend>
            {proposal.resources.map((r) => (
              <label key={r} className="ui-check asst-token-check">
                <input
                  type="checkbox"
                  checked={resources.includes(r)}
                  onChange={(e) => setResources((prev) => (e.target.checked ? proposal.resources.filter((x) => x === r || prev.includes(x)) : prev.filter((x) => x !== r)))}
                />
                <span>{resourceLabel(r)}</span>
              </label>
            ))}
            <label className="ui-check asst-token-check">
              <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} data-testid="assistant-token-write" />
              <span>
                {t('write')}
                <span className="asst-token-help">{write ? t('writeOn') : t('writeOff')}</span>
              </span>
            </label>
          </fieldset>
          <div className="asst-token-field">
            <label className="label" htmlFor={`${uid}-exp`}>
              {t('expiry')}
            </label>
            <select id={`${uid}-exp`} className="select" value={expiresDays} onChange={(e) => setExpiresDays(Number(e.target.value))} data-testid="assistant-token-expiry">
              {TOKEN_EXPIRY_DAYS.map((d) => (
                <option key={d} value={d}>
                  {t('days', { days: d })}
                </option>
              ))}
            </select>
          </div>
          <div className="asst-token-can">
            <p className="label">{t('can')}</p>
            {scopes.length > 0 ? (
              <p className="asst-token-scopes data" data-testid="assistant-token-scopes">
                {scopes.join(' ')}
              </p>
            ) : (
              <p className="ui-error" role="alert">
                {resources.length ? t('needsWrite') : t('pickApp')}
              </p>
            )}
            {scopes.length > 0 && runOnly.length > 0 && <p className="asst-token-help">{t('runOnly', { apps: runOnly.map(resourceLabel).join(', ') })}</p>}
            <p className="asst-token-help">{t('actsAsYou')}</p>
          </div>
          <div className="asst-action-buttons">
            <button type="submit" className="btn btn-sm btn-primary" disabled={!canCreate} data-testid="assistant-token-create">
              {busy === 'create' ? t('creating') : t('create')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void send({ decision: 'cancel' }, 'cancel')} disabled={Boolean(busy)} data-testid="assistant-token-cancel">
              {t('cancel')}
            </button>
          </div>
        </form>
      ) : (
        <div className="asst-token-form">
          {action.status === 'done' && secret && (
            <div className="asst-token-reveal" role="status" data-testid="assistant-token-reveal">
              <p className="label">{t('copyTitle')}</p>
              <div className="asst-token-row">
                {/* zs-no-capture: la grabación de sesiones (Pulse) no registra este bloque. */}
                <code className="data asst-token-secret zs-no-capture" data-testid="assistant-token-secret">
                  {secret}
                </code>
                <button type="button" className="btn btn-sm" onClick={() => void copy()} data-testid="assistant-token-copy" data-copied={copied === 'ok' || undefined}>
                  {copied === 'ok' ? t('copied') : copied === 'failed' ? t('copyFailed') : t('copy')}
                </button>
                <span className="sr-only" aria-live="polite">
                  {copied === 'ok' ? t('copied') : ''}
                </span>
              </div>
              <p className="asst-token-help">{t('copyNote')}</p>
              <button type="button" className="btn btn-ghost btn-sm asst-token-saved" onClick={() => setSecret(null)} data-testid="assistant-token-saved">
                {t('saved')}
              </button>
            </div>
          )}
          <p className={`asst-action-result is-${action.status}`} role="status" data-testid="assistant-token-result">
            {action.status === 'done'
              ? action.result?.message || t('done')
              : action.status === 'cancelled'
                ? t('cancelled')
                : action.status === 'running'
                  ? t('creating')
                  : t('failed')}
          </p>
          {action.status === 'done' && !secret && <p className="asst-token-help">{t('shownOnce')}</p>}
          {action.status === 'done' && (
            <p className="asst-token-manage">
              <Link href={SETTINGS_HREF} data-testid="assistant-token-manage">
                {t('manage')}
              </Link>
            </p>
          )}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
