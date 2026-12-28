import { createElement as h, Fragment, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { analyticsRange, periodChoice } from '@/lib/analytics-kit/period';
import { aggregateSocial, type SocialTargetRow } from '@/lib/social-dashboard';
import { htmlNestingProblems, hasLoneSurrogate } from './html-nesting';

/**
 * Social, analítica: el HTML del tablero (página del kit + contenido de
 * Social, con sus piezas de cliente) es válido para el parser del navegador y
 * sale igual en cada render. Un anidamiento que el navegador reordena o un
 * texto que cambia entre servidor y cliente es un error #418 al hidratar.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: ReactNode } & Record<string, unknown>) => h('a', { href: `/en${href}`, ...rest }, children),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const { AnalyticsPage, analyticsFmt } = await import('@/components/analytics-kit/kit');
const { default: SocialAnalyticsView, postExcerpt } = await import('@/components/social/AnalyticsView');

const say = (key: string, values?: Record<string, string | number>) => (values ? `${key} ${JSON.stringify(values)}` : key);

const row = (over: Partial<SocialTargetRow>): SocialTargetRow => ({
  id: crypto.randomUUID(),
  post_id: 'p1',
  account_id: 'a1',
  published_at: '2030-03-10T15:00:00.000Z',
  impressions: 100,
  reach: 80,
  engagement: 10,
  clicks: 2,
  metrics_at: '2030-03-10T16:00:00.000Z',
  text: 'Hola',
  ...over,
});

function page(text: string) {
  const now = new Date('2030-03-12T12:00:00Z');
  const q = analyticsRange({ days: 7, tz: 'UTC' }, now);
  const d = aggregateSocial(
    q,
    [
      row({ id: 't1', text }),
      row({ id: 't2', post_id: 'p2', account_id: 'a2', engagement: 30, impressions: 200, text: '' }),
      row({ id: 't3', published_at: '2030-03-02T15:00:00.000Z', engagement: 5 }),
    ],
    [
      { id: 'a1', name: 'Marca', network: 'linkedin', followers: 120 },
      { id: 'a2', name: 'Otra', network: 'facebook', followers: null },
    ],
    [
      { account_id: 'a1', day: '2030-03-01', followers: 100 },
      { account_id: 'a1', day: '2030-03-11', followers: 120 },
    ],
  );
  const f = analyticsFmt({ locale: 'en', tz: d.range.tz, t: say, k: say });
  // La nota de los mejores horarios va dentro de un <p>: texto, <br> y <strong>, nada de bloques.
  const bestNote = h(Fragment, null, 'compose.bestFromData', h('br'), h('strong', null, 'Mon 09:00 · Wed 18:00'));
  return h(
    AnalyticsPage,
    {
      f,
      title: 'analytics.title',
      description: 'analytics.description',
      product: 'social',
      range: d.range,
      period: periodChoice({}),
      periodHref: (days: number) => `/app/social/analytics?days=${days}`,
      formAction: '/en/app/social/analytics',
      exportHref: '/api/social/analytics?format=csv',
      filters: h('label', { className: 'ui-field' }, h('span', { className: 'label' }, 'analytics.account'), h('select', { className: 'select', name: 'account', defaultValue: '' }, h('option', { value: '' }, 'all'))),
      filtered: false,
      clearHref: '/app/social/analytics',
      empty: false,
      emptyTitle: 'empty',
      emptyBody: 'empty',
      contentKey: `${d.range.from}-${d.range.to}-`,
      foot: 'analytics.updated',
      children: h(SocialAnalyticsView, { f, d, bestNote }),
    },
  );
}

describe('Social: HTML de la analítica', () => {
  it('sin anidamientos que el navegador reordena (tablas con tbody, nada de bloques en <p>, links sin links adentro)', () => {
    const html = renderToString(page('Launch day #launch'));
    expect(html).toContain('la-kpi');
    expect(html).toContain('<tbody>');
    expect(htmlNestingProblems(html)).toEqual([]);
  });

  it('dos renders dan el mismo HTML (nada al azar ni de la hora en el árbol)', () => {
    expect(renderToString(page('Launch day #launch'))).toBe(renderToString(page('Launch day #launch')));
  });

  it('el extracto de una publicación no parte un emoji', () => {
    const text = `${'a'.repeat(119)}🚀 y sigue`;
    // Cortar por unidades de UTF-16 dejaba medio emoji en la posición 120.
    expect(hasLoneSurrogate(text.slice(0, 120))).toBe(true);
    expect(hasLoneSurrogate(postExcerpt(text))).toBe(false);
    expect(Array.from(postExcerpt(text))).toHaveLength(120);
    expect(postExcerpt('  uno\n\ndos  ')).toBe(' uno dos ');
    const html = renderToString(page(text));
    expect(hasLoneSurrogate(html)).toBe(false);
    expect(html).toContain(`${'a'.repeat(119)}🚀`);
  });

  it('el validador encuentra lo que el navegador reordenaría', () => {
    expect(htmlNestingProblems('<p class="x"><div>a</div></p>')).toHaveLength(1);
    expect(htmlNestingProblems('<table><tr><td>a</td></tr></table>')).toHaveLength(1);
    expect(htmlNestingProblems('<a href="/a"><span><a href="/b">b</a></span></a>')).toHaveLength(1);
    expect(htmlNestingProblems('<p>a<br/><strong>b</strong><!-- -->c</p><ul><li>x</li></ul>')).toEqual([]);
  });
});
