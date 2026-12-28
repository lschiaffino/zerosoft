import { expect, test } from '@playwright/test';

/**
 * La página de una persona en Pulse muestra las cohortes en las que está hoy
 * (dinámicas por su definición, estáticas por la lista) y lleva a cada una.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DAY = 86_400_000;

test('persona: muestra sus cohortes y abre una; sin cohortes muestra el vacío', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Person cohorts ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  const ana = `ana-${uid()}`;
  const bob = `bob-${uid()}`;
  for (const [who, event] of [
    [ana, 'purchase'],
    [ana, 'purchase'],
    [bob, 'signed_up'],
  ]) {
    const res = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event, distinct_id: who, timestamp: new Date(Date.now() - DAY).toISOString() },
    });
    expect(res.status()).toBe(200);
  }
  const buyers = (await (
    await request.post('/api/analytics/cohorts', { data: { projectId: project.id, name: `Buyers ${uid()}`, definition: { behavior: { event: 'purchase', days: 30, minCount: 2 } } } })
  ).json()) as { cohort: { id: string } };
  await request.post('/api/analytics/cohorts', { data: { projectId: project.id, name: `Repeat signups ${uid()}`, definition: { behavior: { event: 'signed_up', days: 30, minCount: 2 } } } });

  const personId = async (q: string) => {
    const r = (await (await request.get(`/api/analytics/persons?project=${project.id}&q=${encodeURIComponent(q)}`)).json()) as { persons: Array<{ id: string }> };
    expect(r.persons).toHaveLength(1);
    return r.persons[0].id;
  };

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/persons/${await personId(ana)}`, { waitUntil: 'networkidle' });
  const links = page.getByTestId('an-person-cohort');
  await expect(links).toHaveCount(1);
  await expect(links.first()).toHaveAttribute('data-cohort-id', buyers.cohort.id);
  await links.first().click();
  await expect(page).toHaveURL(new RegExp(`/app/pulse/cohorts\\?open=${buyers.cohort.id}`));

  await page.goto(`/en/app/pulse/persons/${await personId(bob)}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('an-person-cohorts-empty')).toBeVisible();
  await expect(page.getByTestId('an-person-cohort')).toHaveCount(0);
});
