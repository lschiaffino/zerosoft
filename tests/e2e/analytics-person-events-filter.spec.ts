import { expect, test } from '@playwright/test';

/**
 * La línea de tiempo de una persona en Pulse se filtra por evento y por texto
 * (evento, ruta o URL) y por propiedades del evento; limpiar los filtros vuelve a mostrar todo.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DAY = 86_400_000;

test('persona: filtra su línea de tiempo por evento y por texto', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Person events ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  const who = `ana-${uid()}`;
  const sent: Array<[string, string]> = [
    ['$pageview', 'https://shop.test/pricing'],
    ['$pageview', 'https://shop.test/docs/start'],
    ['purchase', 'https://shop.test/checkout'],
  ];
  for (const [i, [event, url]] of sent.entries()) {
    const res = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event, distinct_id: who, timestamp: new Date(Date.now() - DAY + i * 1000).toISOString(), properties: { $current_url: url } },
    });
    expect(res.status()).toBe(200);
  }
  const r = (await (await request.get(`/api/analytics/persons?project=${project.id}&q=${encodeURIComponent(who)}`)).json()) as { persons: Array<{ id: string }> };
  expect(r.persons).toHaveLength(1);

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/persons/${r.persons[0].id}`, { waitUntil: 'networkidle' });
  const rows = page.getByTestId('an-person-event');
  await expect(rows).toHaveCount(3);
  // Los filtros responden una vez hidratada la página.
  await expect(page.getByTestId('an-person-event-filters')).toHaveAttribute('data-ready', '');

  // Por evento.
  await page.getByTestId('an-person-event-filter').selectOption('purchase');
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId('an-person-events')).toHaveAttribute('aria-busy', 'false');
  await expect(rows.first()).toHaveAttribute('data-event', 'purchase');

  // Evento y texto que no coinciden: estado vacío con su mensaje.
  await page.getByTestId('an-person-event-search').fill('pricing');
  await expect(page.getByTestId('an-person-events-nomatch')).toBeVisible();
  await expect(rows).toHaveCount(0);

  // Solo texto: busca en la ruta.
  await page.getByTestId('an-person-event-filter').selectOption('');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-event', '$pageview');

  // Filtro de propiedad del evento: la ruta empieza con /docs.
  await page.getByTestId('an-person-event-search').fill('');
  await expect(rows).toHaveCount(3);
  await page.getByTestId('an-person-event-props-toggle').click();
  const panel = page.getByTestId('an-person-event-props');
  await panel.getByRole('button', { name: '+ Filter' }).click();
  const filter = panel.getByRole('group', { name: 'Filter 1' });
  await filter.getByLabel('Property', { exact: true }).fill('$pathname');
  await filter.getByLabel('Operator').selectOption('starts_with');
  await filter.getByLabel('Value').fill('/docs');
  await expect(rows).toHaveCount(1);
  await expect(page.getByTestId('an-person-event-props-toggle')).toHaveAttribute('aria-expanded', 'true');

  // Limpiar vuelve a todo.
  await page.getByTestId('an-person-event-clear').click();
  await expect(rows).toHaveCount(3);
  await expect(page.getByTestId('an-person-event-search')).toHaveValue('');
});
