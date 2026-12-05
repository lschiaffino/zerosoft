import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import type { SocialDashboard } from '@/lib/social-dashboard';
import { TrendChart } from '@/components/analytics-kit/charts';
import { BarList, DataTable, Heatmap, KpiTile, Kpis, Panel, PanelGrid, chartAria, pctOf, type Fmt } from '@/components/analytics-kit/kit';

/**
 * El texto de una publicación en una línea y a lo sumo `max` caracteres, sin
 * partir un emoji: cortar en medio de un par sustituto deja medio carácter, y
 * el HTML (UTF-8) lo escribe como "�" mientras el payload del cliente guarda
 * el original: el texto del servidor y el del navegador dejan de coincidir.
 */
export function postExcerpt(text: string, max = 120): string {
  const chars = Array.from(text.replace(/\s+/g, ' '));
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('');
}

/**
 * Social, analítica: el contenido del tablero (tarjetas, interacción por día,
 * por red, mapa de calor, por publicación y por cuenta). Va aparte de la
 * página para poder renderizarlo en los tests (tests/unit/social-analytics-html.test.ts).
 */
export default function SocialAnalyticsView({ f, d, bestNote }: { f: Fmt; d: SocialDashboard; bestNote?: ReactNode }) {
  const k = d.kpis;
  const labels = d.perDay.map((p) => f.day(p.day));
  const maxNet = Math.max(1, ...d.networks.map((x) => x.engagement));
  const totalEng = k.engagement.value ?? 0;
  return (
    <>
      <Kpis>
        <KpiTile f={f} i={0} label={f.t('analytics.posts')} kpi={k.posts} spark={d.perDay.map((p) => p.posts)} better="up" />
        <KpiTile f={f} i={1} label={f.t('analytics.impressions')} kpi={k.impressions} spark={d.perDay.map((p) => p.impressions)} better="up" />
        <KpiTile f={f} i={2} label={f.t('analytics.reach')} kpi={k.reach} spark={d.perDay.map((p) => p.reach)} better="up" />
        <KpiTile f={f} i={3} label={f.t('analytics.engagement')} kpi={k.engagement} spark={d.perDay.map((p) => p.engagement)} better="up" />
        <KpiTile f={f} i={4} label={f.t('analytics.clicks')} kpi={k.clicks} spark={d.perDay.map((p) => p.clicks)} better="up" />
        <KpiTile f={f} i={5} label={f.t('analytics.engagementRate')} kpi={k.engagementRate} kind="percent" better="up" />
        <KpiTile f={f} i={6} label={f.t('analytics.followers')} kpi={k.followers} better="up" />
      </Kpis>
      <Panel title={f.t('analytics.engagementPerDay')}>
        <TrendChart
          labels={labels}
          series={[
            { name: f.t('analytics.engagement'), values: d.perDay.map((p) => p.engagement) },
            { name: f.t('analytics.clicks'), values: d.perDay.map((p) => p.clicks) },
          ]}
          summary={chartAria(f, f.t('analytics.engagementPerDay'), d.range)}
          locale={f.locale}
        />
      </Panel>
      <PanelGrid>
        <Panel title={f.t('analytics.byNetwork')}>
          <BarList
            empty={f.k('noneInPeriod')}
            rows={d.networks.map((x) => ({
              key: x.network,
              label: <span className="sc-net" data-net={x.network}>{x.name}</span>,
              value: f.num(x.engagement),
              extra: pctOf(f, x.engagement, totalEng),
              sub: [f.t('analytics.postsN', { n: x.posts }), f.t('analytics.impressionsN', { n: f.num(x.impressions) })].join(' · '),
              share: x.engagement / maxNet,
            }))}
          />
        </Panel>
        <Panel title={f.t('analytics.whenEngage')} note={bestNote}>
          <Heatmap f={f} data={d.heat} none={f.k('noneInPeriod')} peak={(p) => f.t('analytics.peak', p)} />
        </Panel>
      </PanelGrid>
      <Panel title={f.t('analytics.byPost')}>
        <DataTable
          rows={d.topPosts}
          rowKey={(p) => p.targetId}
          empty={f.t('analytics.noPosts')}
          columns={[
            {
              key: 'post',
              label: f.t('analytics.postCol'),
              wide: true,
              cell: (p) => <Link href={`/app/social/posts/${p.postId}`}>{postExcerpt(p.text) || f.t('calendar.mediaOnly')}</Link>,
            },
            { key: 'account', label: f.t('analytics.accountCol'), hideNarrow: true, cell: (p) => <span className="sc-net" data-net={p.network}>{p.account}</span> },
            { key: 'impressions', label: f.t('analytics.impressions'), num: true, cell: (p) => (p.impressions == null ? '—' : f.num(p.impressions)) },
            { key: 'engagement', label: f.t('analytics.engagement'), num: true, cell: (p) => (p.engagement == null ? '—' : f.num(p.engagement)) },
            { key: 'clicks', label: f.t('analytics.clicks'), num: true, hideNarrow: true, cell: (p) => (p.clicks == null ? '—' : f.num(p.clicks)) },
          ]}
        />
      </Panel>
      <Panel title={f.t('analytics.byAccount')}>
        <DataTable
          rows={d.accounts}
          rowKey={(a) => a.id}
          empty={f.k('noneInPeriod')}
          columns={[
            { key: 'account', label: f.t('analytics.accountCol'), cell: (a) => <span className="sc-net" data-net={a.network}>{a.name}</span> },
            {
              key: 'followers',
              label: f.t('analytics.followers'),
              num: true,
              cell: (a) =>
                a.followers == null
                  ? '—'
                  : `${f.num(a.followers)}${a.followersDelta ? ` (${new Intl.NumberFormat(f.locale, { signDisplay: 'exceptZero' }).format(a.followersDelta)})` : ''}`,
            },
            { key: 'posts', label: f.t('analytics.posts'), num: true, hideNarrow: true, cell: (a) => f.num(a.posts) },
            { key: 'impressions', label: f.t('analytics.impressions'), num: true, hideNarrow: true, cell: (a) => f.num(a.impressions) },
            { key: 'engagement', label: f.t('analytics.engagement'), num: true, cell: (a) => f.num(a.engagement) },
          ]}
        />
      </Panel>
    </>
  );
}
