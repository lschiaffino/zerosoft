// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InsightQuery } from '@/lib/track-planning-schema';

// El diálogo solo usa traducciones y fetch: next-intl devuelve la clave y la navegación no hace falta.
const t = (key: string) => key;
vi.mock('next-intl', () => ({ useTranslations: () => t, useLocale: () => 'en' }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

const { AddToDashboard } = await import('@/components/track/planning/Insights');

const query = (measure: InsightQuery['measure']): InsightQuery => ({ measure, slice: 'status_type', segment: 'none', interval: 'week', filters: {} });

let widgetBodies: Array<{ title: string; query: InsightQuery }>;
let dashboardsRequests: number;

beforeEach(() => {
  widgetBodies = [];
  dashboardsRequests = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? 'GET';
      const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url === '/api/track/dashboards' && method === 'GET') {
        dashboardsRequests++;
        return json({ rows: [{ id: 'dash-1', name: 'Existing' }] });
      }
      if (url === '/api/track/dashboards' && method === 'POST') return json({ id: 'dash-new', name: JSON.parse(init!.body!).name });
      if (url.endsWith('/widgets') && method === 'POST') {
        widgetBodies.push(JSON.parse(init!.body!));
        return json({ id: 'w-1' });
      }
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(measure: InsightQuery['measure']) {
  const props = { open: true, onClose: vi.fn(), onAdded: vi.fn() };
  const view = render(createElement(AddToDashboard, { ...props, query: query(measure) }));
  return { ...view, props, rerenderWith: (m: InsightQuery['measure']) => view.rerender(createElement(AddToDashboard, { ...props, query: query(m) })) };
}

describe('Track Insights: "Agregar a dashboard"', () => {
  it('conserva el dashboard elegido, el nombre y el título si la consulta cambia con el diálogo abierto, y agrega la consulta vigente', async () => {
    const { rerenderWith, props } = setup('lead_time');
    const target = (await screen.findByTestId('tp-add-dashboard-target')) as HTMLSelectElement;
    await waitFor(() => expect(target.value).toBe('dash-1'));

    fireEvent.change(target, { target: { value: 'new' } });
    fireEvent.change(screen.getByTestId('tp-add-dashboard-name'), { target: { value: 'Weekly' } });
    fireEvent.change(screen.getByTestId('tp-add-dashboard-title'), { target: { value: 'My widget' } });

    // La consulta cambia mientras el diálogo sigue abierto (una vuelta atrás del router que termina tarde).
    await act(async () => rerenderWith('count'));

    expect((screen.getByTestId('tp-add-dashboard-target') as HTMLSelectElement).value).toBe('new');
    expect((screen.getByTestId('tp-add-dashboard-name') as HTMLInputElement).value).toBe('Weekly');
    expect((screen.getByTestId('tp-add-dashboard-title') as HTMLInputElement).value).toBe('My widget');
    expect(dashboardsRequests).toBe(1);

    fireEvent.click(screen.getByTestId('tp-add-dashboard-confirm'));
    await waitFor(() => expect(props.onAdded).toHaveBeenCalledWith('Weekly'));
    expect(widgetBodies).toHaveLength(1);
    expect(widgetBodies[0].query.measure).toBe('count');
    expect(widgetBodies[0].title).toBe('My widget');
  });

  it('el título sin editar sigue a la consulta vigente', async () => {
    const { rerenderWith } = setup('lead_time');
    const title = (await screen.findByTestId('tp-add-dashboard-title')) as HTMLInputElement;
    expect(title.value).toBe('insights.measures.lead_time · insights.slices.status_type');
    await act(async () => rerenderWith('count'));
    expect((screen.getByTestId('tp-add-dashboard-title') as HTMLInputElement).value).toBe('insights.measures.count · insights.slices.status_type');
  });
});
