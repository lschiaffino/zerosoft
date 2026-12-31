// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

// next-intl devuelve la clave: el test mira filas y atributos, no textos.
vi.mock('next-intl', () => {
  const t = Object.assign((key: string) => key, { has: () => false });
  return { useTranslations: () => t, useLocale: () => 'en' };
});

vi.mock('@/i18n/navigation', () => ({ Link: (p: { href: string; children?: unknown }) => createElement('a', { href: p.href }, p.children as never) }));

const { default: RelayLogs } = await import('@/components/relay/RelayLogs');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (id: string, direction: 'in' | 'out') => ({
  id,
  createdAt: '2026-12-30 12:00:00',
  direction,
  numberId: 'n1',
  numberName: 'N',
  contact: 'C',
  source: direction === 'out' ? 'api' : '',
  status: 'sent',
  error: '',
  preview: 'x',
  media: '',
});

/** fetch que deja cada pedido esperando hasta que el test lo suelta. */
function heldFetch() {
  const pending: Array<{ url: string; release: () => void }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string) =>
        new Promise((resolve) => {
          const dir = new URL(url, 'http://x').searchParams.get('direction') === 'out' ? 'out' : 'in';
          pending.push({
            url,
            release: () => resolve(new Response(JSON.stringify({ messages: [row(`r-${dir}`, dir)] }), { status: 200 })),
          });
        }),
    ),
  );
  return pending;
}

const directions = () => Array.from(document.querySelectorAll('[data-testid="relay-logs-list"] li')).map((li) => li.getAttribute('data-direction'));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('RelayLogs: la respuesta de un filtro viejo no pisa la del filtro elegido', () => {
  it('Enviados y enseguida Recibidos: si la de Enviados llega última, la lista sigue siendo la de Recibidos', async () => {
    const pending = heldFetch();
    render(createElement(RelayLogs, { numbers: [], initial: [], lines: true }));
    fireEvent.click(screen.getByTestId('relay-logs-dir-out'));
    fireEvent.click(screen.getByTestId('relay-logs-dir-in'));
    expect(pending.map((p) => p.url)).toEqual([expect.stringContaining('direction=out'), expect.stringContaining('direction=in')]);

    pending[1].release();
    await flush();
    expect(directions()).toEqual(['in']);
    // Todavía queda un pedido en vuelo, pero es viejo: el botón no queda ocupado por él.
    expect(screen.getByTestId('relay-logs-refresh').getAttribute('aria-busy')).toBeNull();

    pending[0].release();
    await flush();
    expect(directions()).toEqual(['in']);
    expect(screen.getByTestId('relay-logs-dir-in').getAttribute('aria-selected')).toBe('true');
  });

  it('el último pedido manda el ocupado: mientras el nuevo no vuelve, sigue ocupado aunque el viejo ya haya vuelto', async () => {
    const pending = heldFetch();
    render(createElement(RelayLogs, { numbers: [], initial: [row('r0', 'out')], lines: true }));
    fireEvent.click(screen.getByTestId('relay-logs-dir-out'));
    fireEvent.click(screen.getByTestId('relay-logs-dir-in'));
    pending[0].release();
    await flush();
    expect(directions()).toEqual(['out']);
    expect(screen.getByTestId('relay-logs-refresh').getAttribute('aria-busy')).toBe('true');
    pending[1].release();
    await flush();
    expect(directions()).toEqual(['in']);
    expect(screen.getByTestId('relay-logs-refresh').getAttribute('aria-busy')).toBeNull();
  });
});
