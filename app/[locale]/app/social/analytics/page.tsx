import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { socialActor, SocialError, visibleAccountRows } from '@/lib/social';
import { socialBestTimes } from '@/lib/social-analytics';
import { cachedSocialDashboard, isSocialDashboardEmpty } from '@/lib/social-dashboard';
import { periodChoice, periodParams } from '@/lib/analytics-kit/period';
import { viewerTz } from '@/lib/analytics-kit/server';
import { AnalyticsPage, analyticsFmt, hourLabel, queryString, weekdays } from '@/components/analytics-kit/kit';
import SocialAnalyticsView from '@/components/social/AnalyticsView';
import ReportsButton from '@/components/social/ReportsDialog';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import '@/styles/analytics-kit.css';

export const dynamic = 'force-dynamic';

type Search = { days?: string; from?: string; to?: string; account?: string };

export async function generateMetadata(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'social' });
  return { title: `${t('analytics.title')} · Social` };
}

/**
 * Social, analítica (/app/social/analytics): publicaciones, impresiones,
 * alcance, interacción y clics de las cuentas que la persona ve, con el kit
 * de analítica (el formato de Lines) y el CSV de siempre.
 */
export default async function SocialAnalyticsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<Search> }) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const [t, tk, tz] = await Promise.all([getTranslations({ locale, namespace: 'social' }), getTranslations({ locale, namespace: 'analyticsKit' }), viewerTz()]);
  const actor = socialActor(user);
  const accounts = await visibleAccountRows(actor);
  // Solo una cuenta que la persona ve: una ajena no se consulta.
  const accountId = accounts.some((a) => a.id === sp.account) ? sp.account : undefined;
  const period = periodChoice(sp);
  const [data, best] = await Promise.all([
    cachedSocialDashboard(actor, actor.personId, accountId, { days: period.days, from: period.from, to: period.to, tz }),
    socialBestTimes(actor, accountId ?? null, tz).catch((err) => {
      if (err instanceof SocialError) return null;
      throw err;
    }),
  ]);
  const f = analyticsFmt({
    locale,
    tz: data.range.tz,
    t: (key, values) => t(key as never, values as never),
    k: (key, values) => tk(key as never, values as never),
  });

  // Sin cuentas: el vacío que invita a conectar una (no hay período que elegir).
  if (accounts.length === 0) {
    return (
      <div className="ui-page la" data-product="social">
        <PageHeader title={t('analytics.title')} description={t('analytics.description')} />
        <EmptyState title={t('analytics.emptyTitle')} body={t('analytics.emptyBody')} product="social" action={{ label: t('calendar.emptyAction'), href: '/app/social/accounts' }} />
      </div>
    );
  }

  const base = '/app/social/analytics';
  const href = (extra: Record<string, string | undefined>) => `${base}${queryString({ ...periodParams(data.range), account: accountId, ...extra })}`;
  const csv = `/api/social/analytics${queryString({ days: String(period.days), format: 'csv', account: accountId })}`;
  // El origen de los mejores horarios en una línea y los horarios en otra (la frase no termina igual en cada caso).
  const bestNote =
    best && best.times.length ? (
      <>
        {best.source === 'data' ? t('compose.bestFromData', { n: best.samples }) : t('compose.bestDefault')}
        <br />
        <strong>{best.times.map((b) => `${weekdays(locale, 'short')[(b.weekday + 6) % 7]} ${hourLabel(b.hour)}`).join(' · ')}</strong>
      </>
    ) : undefined;
  return (
    <AnalyticsPage
      f={f}
      title={t('analytics.title')}
      description={t('analytics.description')}
      product="social"
      range={data.range}
      period={period}
      periodHref={(days) => href({ days: days === 30 ? undefined : String(days), from: undefined, to: undefined })}
      formAction={`/${locale}${base}`}
      exportHref={csv}
      headActions={<ReportsButton />}
      filters={
        accounts.length > 1 ? (
          <label className="ui-field">
            <span className="label">{t('analytics.account')}</span>
            <select className="select" name="account" defaultValue={accountId ?? ''}>
              <option value="">{t('analytics.allAccounts')}</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        ) : undefined
      }
      filtered={period.custom || Boolean(accountId)}
      clearHref={base}
      empty={isSocialDashboardEmpty(data)}
      emptyTitle={t('analytics.emptyPeriodTitle')}
      emptyBody={t('analytics.emptyPeriodBody')}
      contentKey={`${data.range.from}-${data.range.to}-${accountId ?? ''}`}
      foot={data.updatedAt ? t('analytics.updated', { when: f.dateTime(data.updatedAt) }) : t('analytics.notYet')}
    >
      <SocialAnalyticsView f={f} d={data} bestNote={bestNote} />
    </AnalyticsPage>
  );
}
