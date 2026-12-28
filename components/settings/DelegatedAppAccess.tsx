'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import { PRODUCT_CONFIG, type ProductKey } from '@/lib/products';
import type { MemberDto } from '@/lib/workspace-directory';

type Apps = '*' | ProductKey[];

const usesApp = (apps: Apps, app: ProductKey) => apps === '*' || apps.includes(app);

/**
 * "Gestiona quién usa <app>" (`<app>.people`) sin ser admin: una lista de los
 * members con un interruptor por persona para dar o quitar esa sola app. Los
 * admins, el owner, los guests y quien mira no aparecen: los gestiona un admin.
 * El servidor decide (PATCH /api/teams/members/<id> con `toggleApp`).
 */
export default function DelegatedAppAccess({
  app,
  members,
  me,
  workspaceId,
  onChanged,
}: {
  app: ProductKey;
  members: MemberDto[];
  me: string;
  workspaceId: string;
  /** Después de un cambio (la lista de Miembros de abajo se vuelve a armar). */
  onChanged?: () => void;
}) {
  const t = useTranslations('settings.members.perm.manage');
  const name = PRODUCT_CONFIG[app].name;
  const [apps, setApps] = useState<Record<string, Apps>>(() => Object.fromEntries(members.map((m) => [m.userId, m.apps])));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const people = useMemo(() => members.filter((m) => m.role === 'member' && m.userId !== me), [members, me]);
  // Pedidos de acceso a esta app (el servidor solo manda los de members y solo por apps que gestiona).
  const [answered, setAnswered] = useState<string[]>([]);
  const asking = people.filter((m) => (m.requestedApps ?? []).includes(app) && !answered.includes(m.userId) && !usesApp(apps[m.userId] ?? m.apps, app));

  async function deny(m: MemberDto) {
    const who = m.name || m.email;
    setBusyId(m.userId);
    setStatus(null);
    const res = await fetch('/api/teams/access-request', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ personId: m.userId, workspaceId }),
    }).catch(() => null);
    setBusyId(null);
    if (!res?.ok) {
      setStatus({ ok: false, text: res?.status === 403 ? t('forbidden', { app: name }) : t('error') });
      return;
    }
    setAnswered((cur) => [...cur, m.userId]);
    setStatus({ ok: true, text: t('denied', { name: who, app: name }) });
    onChanged?.();
  }
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? people.filter((m) => `${m.name ?? ''} ${m.email}`.toLowerCase().includes(q)) : people;
  }, [people, query]);

  async function toggle(m: MemberDto, on: boolean) {
    const who = m.name || m.email;
    setBusyId(m.userId);
    setStatus(null);
    const res = await fetch(`/api/teams/members/${encodeURIComponent(m.userId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ toggleApp: { app, on }, workspaceId }),
    }).catch(() => null);
    setBusyId(null);
    if (!res?.ok) {
      setStatus({ ok: false, text: res?.status === 403 ? t('forbidden', { app: name }) : t('error') });
      return;
    }
    const data = (await res.json().catch(() => null)) as { apps?: Apps } | null;
    const next = data?.apps;
    if (next) setApps((cur) => ({ ...cur, [m.userId]: next }));
    setStatus({ ok: true, text: t(on ? 'on' : 'off', { name: who, app: name }) });
    onChanged?.();
  }

  return (
    <FormSection setting={`members-manage-${app}`} title={t('title', { app: name })} description={t('desc', { app: name })}>
      <div className="ws-delegated" id={`delegated-access-${app}`} data-testid={`delegated-access-${app}`}>
        {asking.length > 0 && (
          <section className="ws-delegated-requests" aria-labelledby={`delegated-requests-${app}`} data-testid={`delegated-requests-${app}`}>
            <h3 id={`delegated-requests-${app}`} className="ws-access-title">
              {t('requestsTitle', { app: name })}
            </h3>
            <ul className="ws-delegated-list">
              {asking.map((m) => {
                const who = m.name || m.email;
                return (
                  <li key={m.userId} className="ws-delegated-row" data-testid={`delegated-request-${m.userId}`}>
                    <span className="ws-delegated-who">
                      <span className="st-strong">{who}</span>
                      <span className="ui-help">{t('requested', { app: name })}</span>
                    </span>
                    <span className="ws-delegated-actions">
                      <button type="button" className="btn btn-primary btn-sm" style={{ minHeight: 40 }} disabled={busyId === m.userId} onClick={() => void toggle(m, true)} data-testid={`delegated-grant-${m.userId}`}>
                        {t('grant')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 40 }} disabled={busyId === m.userId} onClick={() => void deny(m)} data-testid={`delegated-deny-${m.userId}`}>
                        {t('deny')}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {people.length > 8 && (
          <div className="ui-field">
            <label className="label" htmlFor={`delegated-search-${app}`}>
              {t('search')}
            </label>
            <input id={`delegated-search-${app}`} className="input ws-delegated-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
          </div>
        )}
        {people.length === 0 ? (
          <p className="ui-help">{t('empty')}</p>
        ) : shown.length === 0 ? (
          <p className="ui-help">{t('noMatches')}</p>
        ) : (
          <ul className="ws-delegated-list">
            {shown.map((m) => {
              const on = usesApp(apps[m.userId] ?? m.apps, app);
              const who = m.name || m.email;
              return (
                <li key={m.userId} className="ws-delegated-row">
                  <span className="ws-delegated-who">
                    <span className="st-strong">{who}</span>
                    {m.name && <span className="ui-help">{m.email}</span>}
                  </span>
                  <label className="ws-delegated-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={on}
                      disabled={busyId === m.userId}
                      aria-label={t('toggle', { name: who, app: name })}
                      onChange={(e) => void toggle(m, e.target.checked)}
                      data-testid={`delegated-toggle-${m.userId}`}
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {status && (
          <p className={status.ok ? 'ui-help' : 'ui-error'} role={status.ok ? 'status' : 'alert'} data-testid="delegated-status">
            {status.text}
          </p>
        )}
      </div>
    </FormSection>
  );
}
