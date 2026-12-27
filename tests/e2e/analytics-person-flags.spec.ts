import { expect, test } from '@playwright/test';

/**
 * La página de una persona en Pulse muestra el valor de cada feature flag
 * del proyecto para ella (encendido, apagado, variante o flag desactivado) y
 * lleva al flag.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const HOUR = 3_600_000;

test('persona: valor de cada feature flag y enlace al flag; sin flags muestra el vacío', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Person flags ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  const ana = `ana-${uid()}`;
  const res = await request.post('/api/ingest/e', {
    headers: { origin: 'http://shop.test' },
    data: { api_key: project.publicKey, event: '$identify', distinct_id: ana, properties: { $set: { plan: 'pro' } }, timestamp: new Date(Date.now() - HOUR).toISOString() },
  });
  expect(res.status()).toBe(200);
  const personId = async () => {
    const r = (await (await request.get(`/api/analytics/persons?project=${project.id}&q=${encodeURIComponent(ana)}`)).json()) as { persons: Array<{ id: string }> };
    expect(r.persons).toHaveLength(1);
    return r.persons[0].id;
  };

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  const id = await personId();
  await page.goto(`/en/app/pulse/persons/${id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-person-flags-empty')).toBeVisible();

  const mk = async (data: Record<string, unknown>) => {
    const r = await request.post('/api/analytics/flags', { data: { projectId: project.id, ...data } });
    expect(r.status()).toBe(201);
    return ((await r.json()) as { flag: { id: string } }).flag.id;
  };
  const proId = await mk({ key: `pro-${uid()}`, conditions: [{ key: 'plan', op: 'eq', value: 'pro' }] });
  await mk({ key: `free-${uid()}`, conditions: [{ key: 'plan', op: 'eq', value: 'free' }] });
  await mk({ key: `ab-${uid()}`, variants: [{ key: 'only', rollout: 100 }] });
  await mk({ key: `off-${uid()}`, active: false });

  await page.reload({ waitUntil: 'networkidle' });
  const items = page.getByTestId('an-person-flag');
  await expect(items).toHaveCount(4);
  const values = await items.evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.active}:${(e as HTMLElement).dataset.value}`));
  expect(values.filter((v) => v === 'true:true')).toHaveLength(1);
  expect(values.filter((v) => v === 'true:only')).toHaveLength(1);
  expect(values.filter((v) => v === 'true:false')).toHaveLength(1);
  expect(values.filter((v) => v === 'false:false')).toHaveLength(1);
  // Los que le dan algo van primero.
  expect(values.slice(0, 2).every((v) => !v.endsWith(':false'))).toBe(true);

  const link = page.getByTestId('an-person-flags').getByRole('link').and(page.locator(`[href$="/app/pulse/flags/${proId}"]`));
  await expect(link).toHaveCount(1);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/app/pulse/flags/${proId}$`));
});
