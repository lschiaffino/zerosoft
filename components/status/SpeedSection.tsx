import { getTranslations } from 'next-intl/server';
import type { PublicSpeed, PublicSpeedRow, SpeedStats } from '@/lib/speed/store';
import { BOUNDS } from '@/lib/speed/hist';
import { SPEED_LOG } from '@/content/speed-log';

const APPS = ['lines', 'inbox', 'shell'] as const;
const TOP = BOUNDS[BOUNDS.length - 1];

/**
 * status.zerosoft.ai, sección "Velocidad": por app, cada interacción con su p50/p75/p95 de los últimos 7 días contra
 * su presupuesto y la tendencia del p75 en 30 días; lo del navegador, en celular y en computadora por separado.
 * Después, las mejoras con el antes y el después. Solo números agregados (lib/speed/store.ts). Sin JS en el cliente.
 */
export default async function SpeedSection({ data, locale }: { data: PublicSpeed | null; locale: string }) {
  const t = await getTranslations({ locale, namespace: 'pages.status.speed' });
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const ms = (v: number) => (v >= TOP ? t('overMax') : v >= 1000 ? t('s', { n: nf.format(v / 1000) }) : t('ms', { n: Math.round(v) }));
  const lang = (locale === 'es' || locale === 'pt' ? locale : 'en') as 'en' | 'es' | 'pt';

  const stats = (s: SpeedStats | null, budget: number) =>
    s ? (
      <p className="st-speed-nums" data-testid="speed-stats" data-ok={s.p75 <= budget ? 'yes' : 'no'}>
        <span className="st-speed-p75">
          <span className="st-speed-k">p75</span> {ms(s.p75)}
        </span>
        <span className="st-speed-sub">
          <span className="st-speed-k">p50</span> {ms(s.p50)}
        </span>
        <span className="st-speed-sub">
          <span className="st-speed-k">p95</span> {ms(s.p95)}
        </span>
      </p>
    ) : (
      <p className="st-speed-nums st-speed-none">{t('noData')}</p>
    );

  const row = (r: PublicSpeedRow) => {
    const max = Math.max(r.budget * 1.5, ...r.trend.map((v) => v ?? 0));
    const state = !r.week ? 'none' : r.week.p75 <= r.budget ? 'ok' : 'over';
    return (
      <li key={`${r.id}:${r.device ?? ''}`} className="st-speed-row" data-testid={`speed-row-${r.id}${r.device ? `-${r.device}` : ''}`} data-state={state}>
        <div className="st-speed-name">
          <h4>{t(`metrics.${r.id.replace(/\./g, '_')}` as never)}</h4>
          <p>
            {r.device ? t(`devices.${r.device}`) : t('kinds.server')}
            <span aria-hidden> · </span>
            {t('budget', { value: ms(r.budget) })}
          </p>
        </div>
        <div className="st-speed-data">
          {stats(r.week, r.budget)}
          <span className={`st-speed-state st-speed-state-${state}`}>{t(`state.${state}`)}</span>
        </div>
        <ol className="st-speed-trend" aria-label={t('trend')}>
          {r.trend.map((v, i) => {
            const label = v == null ? t('trendNone') : t('trendDay', { value: ms(v) });
            return (
              <li
                key={i}
                className={`st-speed-bar ${v == null ? 'is-none' : v <= r.budget ? 'is-ok' : 'is-over'}`}
                style={{ ['--h' as string]: v == null ? '8%' : `${Math.max(8, Math.round((Math.min(v, max) / max) * 100))}%` }}
                title={label}
                aria-label={label}
              />
            );
          })}
        </ol>
      </li>
    );
  };

  return (
    <section className="st-section st-speed" aria-labelledby="st-speed" data-testid="status-speed">
      <h2 id="st-speed" className="st-h2">
        {t('title')}
      </h2>
      <p className="st-speed-intro">{t('intro')}</p>
      {APPS.map((app) => {
        const rows = data?.rows.filter((r) => r.app === app) ?? [];
        if (!rows.length) return null;
        const server = rows.filter((r) => r.kind === 'server');
        const mobile = rows.filter((r) => r.device === 'mobile');
        const desktop = rows.filter((r) => r.device === 'desktop');
        return (
          <div key={app} className="st-speed-app" data-testid={`speed-app-${app}`}>
            <h3 className="st-speed-h3">{t(`apps.${app}`)}</h3>
            {[
              ['server', server],
              ['mobile', mobile],
              ['desktop', desktop],
            ].map(([k, list]) =>
              (list as PublicSpeedRow[]).length ? (
                <div key={k as string} className="st-speed-group">
                  <p className="st-speed-group-name">{t(`groups.${k as string}`)}</p>
                  <ul className="st-speed-list">{(list as PublicSpeedRow[]).map(row)}</ul>
                </div>
              ) : null,
            )}
          </div>
        );
      })}
      {!data && <p className="st-empty">{t('unavailable')}</p>}
      <h3 className="st-speed-h3">{t('logTitle')}</h3>
      <ul className="st-speed-log" data-testid="speed-log">
        {SPEED_LOG.map((e, i) => (
          <li key={i} className="st-speed-log-item">
            <p className="st-speed-log-title">{e.title[lang]}</p>
            <p className="st-speed-log-meta">
              <span className="st-speed-log-nums">{t('beforeAfter', { before: e.before, after: e.after })}</span>
              <span aria-hidden> · </span>
              <time dateTime={e.date}>{dayFmt.format(Date.parse(`${e.date}T12:00:00Z`))}</time>
              <span aria-hidden> · </span>
              <a href={`https://github.com/lschiaffino/zerosoft/pull/${e.pr}`}>{t('pr', { n: e.pr })}</a>
            </p>
          </li>
        ))}
      </ul>
      <p className="st-speed-how">{t('how')}</p>
    </section>
  );
}
