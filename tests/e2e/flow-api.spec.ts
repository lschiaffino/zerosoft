import { expect, test, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

// Lo que crea el test se borra al final: la base demo queda limpia.
const createdFlows: string[] = [];
const createdKeys: string[] = [];

test.afterEach(async ({ page }) => {
  for (const id of createdFlows.splice(0)) await page.request.delete(`/api/flow/flows/${id}`).catch(() => null);
  for (const id of createdKeys.splice(0)) await page.request.delete(`/api/keys/${id}`).catch(() => null);
});

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
}

const GRAPH = {
  nodes: [
    { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
    { id: 's', type: 'data.set', position: { x: 0, y: 140 }, config: { fields: [{ key: 'greeting', value: 'hi {{trigger.name}}' }] } },
  ],
  edges: [{ id: 'e', source: 't', target: 's' }],
};

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`Flow: correr un flow desde la API v1 con la URL del editor (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const created = await page.request.post('/api/flow/flows', { data: { name: `API ${uid()}`, graph: GRAPH } });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    createdFlows.push(id);

    await page.goto(`/en/app/flow/${id}`, { waitUntil: 'networkidle' });
    const field = page.getByTestId('flow-api-run');
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeVisible();
    const url = page.getByTestId('flow-api-run-url');
    await expect(url).toHaveValue(new RegExp(`^https?://[^/]+/api/v1/flows/${id}/runs$`));
    await expect(field.getByRole('link')).toHaveAttribute('href', /\/docs#section-flows$/);
    await noHorizontalScroll(page);
    const endpoint = new URL(await url.inputValue()).pathname;

    const keyRes = await page.request.post('/api/keys', { data: { name: `e2e flow ${uid()}`, scopes: ['flows:run'] } });
    expect(keyRes.ok(), await keyRes.text()).toBeTruthy();
    const key = (await keyRes.json()) as { id: string; key: string };
    createdKeys.push(key.id);
    const headers = { authorization: `Bearer ${key.key}` };

    // Apagado: no corre.
    const off = await page.request.post(endpoint, { headers, data: { input: { name: 'Ana' } } });
    expect(off.status()).toBe(400);
    expect((await off.json()).error.code).toBe('disabled');

    expect((await page.request.patch(`/api/flow/flows/${id}`, { data: { enabled: true } })).ok()).toBeTruthy();
    const ran = await page.request.post(endpoint, { headers, data: { input: { name: 'Ana' }, wait: true } });
    expect(ran.status(), await ran.text()).toBe(200);
    const { run } = (await ran.json()) as { run: { id: string; status: string; trigger: string; steps: Array<{ nodeId: string; output: unknown }> } };
    expect(run.status).toBe('success');
    expect(run.trigger).toBe('api');
    expect(run.steps.find((s) => s.nodeId === 's')?.output).toEqual({ greeting: 'hi Ana' });

    const got = await page.request.get(`/api/v1/flows/runs/${run.id}`, { headers });
    expect(got.ok()).toBeTruthy();
    expect(((await got.json()) as { run: { id: string } }).run.id).toBe(run.id);
  });
}
