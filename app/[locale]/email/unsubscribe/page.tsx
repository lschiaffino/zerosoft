import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import ClientMessages from '@/components/i18n/ClientMessages';
import UnsubscribeConfirm from '@/components/settings/UnsubscribeConfirm';
import { parseUnsubscribeToken } from '@/lib/lifecycle/prefs';
import { parseBriefUnsubscribeToken } from '@/lib/daily-brief-unsub';
import { parseScheduleUnsubscribeToken } from '@/lib/crm-dashboard-unsub';
import { parseUpdatesUnsubscribeToken } from '@/lib/track-updates-email-unsub';
import { parseReportUnsubscribeToken } from '@/lib/social-report-unsub';
import '@/styles/email-unsubscribe.css';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ t?: string }> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'settings.emailPrefs.unsub' });
  return { title: t('metaTitle'), robots: { index: false } };
}

/**
 * Baja de los emails de ciclo de vida (link del pie de cada email), del email del resumen del día
 * (lib/daily-brief-unsub.ts), del resumen de updates de Track (lib/track-updates-email-unsub.ts) y de un envío
 * programado de un dashboard del CRM (lib/crm-dashboard-unsub.ts) y de un reporte de Social
 * (lib/social-report-unsub.ts). Abrirla no cambia nada.
 */
export default async function EmailUnsubscribePage(props: Props) {
  const { locale } = await props.params;
  const { t: token } = await props.searchParams;
  setRequestLocale(locale);
  const parsed = parseUnsubscribeToken(token);
  const brief = parsed ? null : parseBriefUnsubscribeToken(token);
  const dashboard = parsed || brief ? null : parseScheduleUnsubscribeToken(token);
  const updates = parsed || brief || dashboard ? null : parseUpdatesUnsubscribeToken(token);
  const socialReport = parsed || brief || dashboard || updates ? null : parseReportUnsubscribeToken(token);
  const t = await getTranslations({ locale, namespace: 'settings.emailPrefs.unsub' });
  return (
    <main className="eu-page">
      {parsed && token ? (
        <ClientMessages locale={locale} namespaces={['settings.emailPrefs']}>
          <UnsubscribeConfirm token={token} category={parsed.scope === 'all' ? null : parsed.scope} />
        </ClientMessages>
      ) : brief && token ? (
        <ClientMessages locale={locale} namespaces={['settings.emailPrefs']}>
          <UnsubscribeConfirm token={token} category="dailyBrief" endpoint="/api/daily-brief/unsubscribe" />
        </ClientMessages>
      ) : dashboard && token ? (
        <ClientMessages locale={locale} namespaces={['settings.emailPrefs']}>
          <UnsubscribeConfirm token={token} category="crmDashboard" endpoint="/api/crm/dashboards/schedules/unsubscribe" />
        </ClientMessages>
      ) : updates && token ? (
        <ClientMessages locale={locale} namespaces={['settings.emailPrefs']}>
          <UnsubscribeConfirm token={token} category="trackUpdates" endpoint="/api/track-updates-email/unsubscribe" />
        </ClientMessages>
      ) : socialReport && token ? (
        <ClientMessages locale={locale} namespaces={['settings.emailPrefs']}>
          <UnsubscribeConfirm token={token} category="socialReport" endpoint="/api/social/reports/unsubscribe" />
        </ClientMessages>
      ) : (
        <div className="eu-card" data-testid="email-unsubscribe-invalid">
          <p className="eu-brand">zerosoft</p>
          <h1 className="eu-title">{t('title')}</h1>
          <p className="eu-body">{t('invalid')}</p>
          <Link href="/app/settings/notifications" className="eu-link" prefetch={false}>
            {t('manage')}
          </Link>
        </div>
      )}
    </main>
  );
}
