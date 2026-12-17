import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { isAdminEmail } from '@/lib/feedback';
import { listSuspendedAccounts } from '@/lib/account-suspension';
import AdminNav from '@/components/app/AdminNav';
import EmptyState from '@/components/ui/EmptyState';
import { suspendAction, unsuspendAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { done?: string; error?: string; voided?: string };

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'settings' });
  return { title: `${t('admin.abuse.nav')} · ${t('title')}`, robots: { index: false } };
}

const ERRORS = ['not_found', 'self', 'already', 'not_suspended'] as const;

/**
 * Admin › Abuso: suspender y reactivar cuentas (lib/account-suspension.ts). Solo ADMIN_EMAILS; para el resto, 404.
 */
export default async function AbuseAdminPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const me = user.actingUser ?? user;
  if (!isAdminEmail(me.email)) notFound();
  const t = await getTranslations({ locale, namespace: 'settings.admin.abuse' });
  const suspended = await listSuspendedAccounts();
  const fmt = new Intl.DateTimeFormat(locale === 'es' ? 'es-AR' : locale === 'pt' ? 'pt-BR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const error = (ERRORS as readonly string[]).includes(sp.error ?? '') ? sp.error : null;

  return (
    <div className="st-stack">
      <AdminNav locale={locale} current="abuse" description={t('desc')} />
      {sp.done === 'suspended' && (
        <p className="st-abuse-note" role="status" data-testid="abuse-done">
          {t('doneSuspended', { voided: Number(sp.voided) || 0 })}
        </p>
      )}
      {sp.done === 'unsuspended' && (
        <p className="st-abuse-note" role="status" data-testid="abuse-done">
          {t('doneUnsuspended')}
        </p>
      )}
      {error && (
        <p className="ui-error" role="alert" data-testid="abuse-error">
          {t(`errors.${error}`)}
        </p>
      )}
      <section className="st-abuse-section" aria-labelledby="abuse-suspend-h">
        <h2 id="abuse-suspend-h" className="st-abuse-h">
          {t('suspendTitle')}
        </h2>
        <p className="ui-help">{t('suspendHelp')}</p>
        <form action={suspendAction} className="st-abuse-form" data-testid="abuse-suspend-form">
          <input type="hidden" name="locale" value={locale} />
          <div className="ui-field">
            <label className="label" htmlFor="abuse-target">
              {t('target')}
            </label>
            <input id="abuse-target" name="target" className="input" required autoComplete="off" spellCheck={false} maxLength={320} />
          </div>
          <div className="ui-field">
            <label className="label" htmlFor="abuse-reason">
              {t('reason')}
            </label>
            <textarea id="abuse-reason" name="reason" className="textarea" maxLength={500} rows={3} />
          </div>
          <div>
            <button type="submit" className="btn btn-danger" data-testid="abuse-suspend">
              {t('suspend')}
            </button>
          </div>
        </form>
      </section>
      <section className="st-abuse-section" aria-labelledby="abuse-list-h">
        <h2 id="abuse-list-h" className="st-abuse-h">
          {t('listTitle')}
        </h2>
        {suspended.length === 0 ? (
          <EmptyState quiet compact title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <ul className="st-abuse-list" data-testid="abuse-suspended-list">
            {suspended.map((a) => (
              <li key={a.id} className="st-abuse-item" data-testid="abuse-suspended-item">
                <div className="st-abuse-who">
                  <span className="st-abuse-email">{a.email}</span>
                  <span className="ui-help">
                    {t('since', { date: fmt.format(new Date(a.suspendedAt)) })}
                    {a.reason ? ` · ${a.reason}` : ''}
                  </span>
                </div>
                <form action={unsuspendAction}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="target" value={a.id} />
                  <button type="submit" className="btn btn-secondary" aria-label={t('unsuspendFor', { email: a.email })}>
                    {t('unsuspend')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
