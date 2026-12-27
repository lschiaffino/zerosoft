import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { isAdminEmail } from '@/lib/feedback';
import { listSuspendedAccounts } from '@/lib/account-suspension';
import { listPausedWorkspaces, outboundLimits } from '@/lib/outbound-guard';
import { abuseReportPauseAt, listAbuseReports } from '@/lib/abuse-reports';
import AdminNav from '@/components/app/AdminNav';
import EmptyState from '@/components/ui/EmptyState';
import { resumeOutboundAction, signAccessAction, suspendAction, trustAction, unsuspendAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { done?: string; error?: string; voided?: string };

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'settings' });
  return { title: `${t('admin.abuse.nav')} · ${t('title')}`, robots: { index: false } };
}

const ERRORS = ['not_found', 'self', 'already', 'not_suspended', 'not_paused'] as const;
const DONE = ['suspended', 'unsuspended', 'resumed', 'trusted', 'untrusted', 'signOn', 'signOff'] as const;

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
  const [suspended, paused, reports] = await Promise.all([listSuspendedAccounts(), listPausedWorkspaces(), listAbuseReports()]);
  const limits = outboundLimits();
  const fmt = new Intl.DateTimeFormat(locale === 'es' ? 'es-AR' : locale === 'pt' ? 'pt-BR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const error = (ERRORS as readonly string[]).includes(sp.error ?? '') ? sp.error : null;

  return (
    <div className="st-stack">
      <AdminNav locale={locale} current="abuse" description={t('desc')} />
      {(DONE as readonly string[]).includes(sp.done ?? '') && (
        <p className="st-abuse-note" role="status" data-testid="abuse-done">
          {sp.done === 'suspended' ? t('doneSuspended', { voided: Number(sp.voided) || 0 }) : t(`done.${sp.done as Exclude<(typeof DONE)[number], 'suspended'>}`)}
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
      <section className="st-abuse-section" aria-labelledby="abuse-paused-h">
        <h2 id="abuse-paused-h" className="st-abuse-h">
          {t('pausedTitle')}
        </h2>
        <p className="ui-help">{t('pausedHelp', { newCap: limits.newDailyCap, newDays: limits.newDays, cap: limits.dailyCap })}</p>
        {paused.length === 0 ? (
          <EmptyState quiet compact title={t('pausedEmptyTitle')} body={t('pausedEmptyBody')} />
        ) : (
          <ul className="st-abuse-list" data-testid="abuse-paused-list">
            {paused.map((p) => (
              <li key={p.ownerId} className="st-abuse-item" data-testid="abuse-paused-item">
                <div className="st-abuse-who">
                  <span className="st-abuse-email">{p.email}</span>
                  <span className="ui-help">
                    {t('since', { date: fmt.format(new Date(p.pausedAt)) })} · {t.has(`pausedReason.${p.reason}`) ? t(`pausedReason.${p.reason}`) : p.reason}
                  </span>
                </div>
                <form action={resumeOutboundAction}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="target" value={p.ownerId} />
                  <button type="submit" className="btn btn-secondary" aria-label={t('resumeFor', { email: p.email })}>
                    {t('resume')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={trustAction} className="st-abuse-form" data-testid="abuse-trust-form">
          <input type="hidden" name="locale" value={locale} />
          <div className="ui-field">
            <label className="label" htmlFor="abuse-trust-target">
              {t('trustTarget')}
            </label>
            <input id="abuse-trust-target" name="target" className="input" required autoComplete="off" spellCheck={false} maxLength={320} />
            <p className="ui-help">{t('trustHelp')}</p>
          </div>
          <div className="st-abuse-actions">
            <button type="submit" name="trusted" value="1" className="btn btn-secondary">
              {t('trust')}
            </button>
            <button type="submit" name="trusted" value="0" className="btn btn-ghost">
              {t('untrust')}
            </button>
          </div>
        </form>
      </section>
      <section className="st-abuse-section" aria-labelledby="abuse-reports-h">
        <h2 id="abuse-reports-h" className="st-abuse-h">
          {t('reportsTitle')}
        </h2>
        <p className="ui-help">{t('reportsHelp', { n: abuseReportPauseAt() })}</p>
        {reports.length === 0 ? (
          <EmptyState quiet compact title={t('reportsEmptyTitle')} body={t('reportsEmptyBody')} />
        ) : (
          <ul className="st-abuse-list" data-testid="abuse-reports-list">
            {reports.map((r) => (
              <li key={r.ownerId} className="st-abuse-item" data-testid="abuse-report-item">
                <div className="st-abuse-who">
                  <span className="st-abuse-email">{r.email}</span>
                  <span className="ui-help">
                    {t('reportsLine', { n: r.reports, date: fmt.format(new Date(r.lastAt)), app: r.source })}
                    {r.lastReason ? ` · ${r.lastReason.slice(0, 140)}` : ''}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="st-abuse-section" aria-labelledby="abuse-sign-h">
        <h2 id="abuse-sign-h" className="st-abuse-h">
          {t('signTitle')}
        </h2>
        <form action={signAccessAction} className="st-abuse-form" data-testid="abuse-sign-form">
          <input type="hidden" name="locale" value={locale} />
          <div className="ui-field">
            <label className="label" htmlFor="abuse-sign-target">
              {t('signTarget')}
            </label>
            <input id="abuse-sign-target" name="target" className="input" required autoComplete="off" spellCheck={false} maxLength={320} />
            <p className="ui-help">{t('signHelp')}</p>
          </div>
          <div className="st-abuse-actions">
            <button type="submit" name="on" value="1" className="btn btn-secondary" data-testid="abuse-sign-on">
              {t('signOn')}
            </button>
            <button type="submit" name="on" value="0" className="btn btn-ghost">
              {t('signOff')}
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
