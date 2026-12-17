import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { readAbuseReportToken } from '@/lib/abuse-reports';
import { reportAbuseAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { t?: string; done?: string; error?: string };

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'common.reportAbuse' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * Reportar abuso (lib/abuse-reports.ts): el link del pie de los emails de Sign y de Send. Sin cuenta: guarda el
 * reporte y, con varios de personas distintas, el workspace deja de mandar emails.
 */
export default async function ReportAbusePage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  const sp = await props.searchParams;
  const t = await getTranslations({ locale, namespace: 'common.reportAbuse' });
  const valid = Boolean(readAbuseReportToken(sp.t));

  return (
    <main className="auth-page">
      <div className="auth-card report-abuse" data-testid="report-abuse">
        <h1>{t('title')}</h1>
        {!valid ? (
          <p className="auth-sub" role="alert" data-testid="report-abuse-invalid">
            {t('invalid')}
          </p>
        ) : sp.done ? (
          <p className="auth-sub" role="status" data-testid="report-abuse-done">
            {t('done')}
          </p>
        ) : (
          <>
            <p className="auth-sub">{t('lead')}</p>
            <form action={reportAbuseAction} className="report-abuse-form">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="t" value={sp.t} />
              <div className="ui-field">
                <label className="label" htmlFor="report-abuse-reason">
                  {t('reason')}
                </label>
                <textarea id="report-abuse-reason" name="reason" className="textarea" maxLength={1000} rows={4} />
              </div>
              {sp.error === 'rate_limited' && (
                <p className="ui-error" role="alert">
                  {t('rateLimited')}
                </p>
              )}
              <button type="submit" className="btn btn-primary btn-block" data-testid="report-abuse-submit">
                {t('submit')}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
