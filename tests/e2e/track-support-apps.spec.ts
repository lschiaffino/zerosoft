import { createHmac } from 'crypto';
import { expect, test, type APIRequestContext, type APIResponse, type Locator, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: apps del sidebar de Intercom (Canvas Kit) y de Zendesk (app privada).
 *
 * En Ajustes › Integraciones se conecta Intercom con el client secret de la app
 * y aparece la URL del canvas; un request firmado como lo hace Intercom muestra
 * los issues de la conversación, crea uno y vincula otro. En Zendesk se crea la
 * key de la app (se muestra una vez), se descarga el zip y la API que usa la app
 * (/api/v1/track/tickets) lista, vincula y desvincula con esa key. El issue
 * muestra el vínculo. A 1280 y 390 sin scroll lateral, en los cinco aspectos,
 * claro y oscuro.
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const SECRET = 'intercom-e2e-client-secret';
const ME = 'demo@zerosoft.ai';

type Comp = { type: string; id?: string; style?: string; items?: Array<{ title: string; action: { url: string } }> };

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function canvas(request: APIRequestContext, url: string, body: Record<string, unknown>): Promise<Comp[]> {
  const raw = JSON.stringify(body);
  const res = await request.post(new URL(url).pathname + new URL(url).search, {
    headers: { 'content-type': 'application/json', 'x-body-signature': createHmac('sha256', SECRET).update(raw).digest('hex') },
    data: raw,
  });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { canvas: { content: { components: Comp[] } } }).canvas.content.components;
}

async function openIntegrations(page: Page) {
  await page.goto('/en/app/track/settings?tab=integrations', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-integrations-settings')).toBeVisible({ timeout: 60_000 });
}

async function looks(page: Page, target: Locator, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.dataset.look])).toEqual([scheme === 'dark', look]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-support-apps-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

async function cleanup(request: APIRequestContext) {
  await request.delete('/api/track/integrations/intercom');
  await request.delete('/api/track/integrations/zendesk');
  const keys = ((await (await request.get('/api/keys')).json()) as { keys: Array<{ id: string; name: string }> }).keys ?? [];
  for (const k of keys.filter((k) => k.name === 'Zendesk sidebar app')) await request.delete(`/api/keys/${k.id}`);
}

test.beforeEach(() => {
  test.slow();
});

test.describe.configure({ mode: 'serial' });

test('Intercom: conectar con el client secret, canvas firmado que crea y vincula, y el issue lo muestra (1280)', async ({ page, request }) => {
  await cleanup(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Support ${uid()}` } }));
  await openIntegrations(page);

  await page.getByTestId('track-intercom-start').click();
  const form = page.getByTestId('track-intercom-form');
  await form.locator('#ic-admin').fill('12345');
  await form.locator('#intercom-token').fill('intercom-e2e-token');
  // Sin client secret, la app del Inbox explica qué falta.
  await page.locator('form', { has: form }).locator('button[type="submit"]').click();
  await expect(page.getByTestId('track-intercom-app-needs-secret')).toBeVisible();
  await form.locator('#intercom-secret').fill(SECRET);
  await page.locator('form', { has: form }).locator('button[type="submit"]').click();
  const urlField = page.getByTestId('track-intercom-canvas-url');
  await expect(urlField).toContainText('/api/track/intercom/canvas?i=');
  const url = (await urlField.textContent())!.trim();

  // Firma mal: 401, sin tocar nada.
  const bad = await request.post(new URL(url).pathname + new URL(url).search, { headers: { 'content-type': 'application/json', 'x-body-signature': '0'.repeat(64) }, data: '{}' });
  expect(bad.status()).toBe(401);

  const conversation = { id: Number(String(Date.now()).slice(-9)), source: { subject: 'Checkout fails on Safari' } };
  const base = { workspace_id: 'e2eapp', admin: { email: ME }, conversation };
  const home = await canvas(request, url, base);
  expect(home.filter((c) => c.type === 'button').map((c) => c.id)).toEqual(['create', 'link']);
  const created = await canvas(request, url, { ...base, component_id: 'create_submit', input_values: { team: project.id, title: 'Checkout fails on Safari', priority: 'high' } });
  const items = created.find((c) => c.type === 'list')?.items ?? [];
  expect(items).toHaveLength(1);
  const issueId = items[0].action.url.split('/').pop()!;

  // Un segundo issue en la misma conversación.
  const other = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${project.id}/issues`, { data: { title: 'Payment retry' } }));
  const linked = await canvas(request, url, { ...base, component_id: 'link_submit', input_values: { issue: other.identifier } });
  expect(linked.find((c) => c.type === 'list')?.items).toHaveLength(2);

  // El issue muestra la conversación vinculada.
  await page.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
  const links = page.getByTestId('track-issue-links');
  await expect(links.getByTestId('track-issue-link')).toHaveCount(1);
  await expect(links.getByTestId('track-issue-link').locator('a').first()).toHaveAttribute('href', /app\.intercom\.com\/a\/inbox\/e2eapp\/inbox\/conversation\//);

  await openIntegrations(page);
  await looks(page, page.getByTestId('track-intercom-app'), '1280-intercom');
});

test('Zendesk: key de la app, descarga del zip y la API de tickets con esa key (1280 y 390)', async ({ page, request, browser, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Zendesk ${uid()}` } }));
  const issue = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${project.id}/issues`, { data: { title: 'Refund button broken' } }));
  await openIntegrations(page);
  await page.getByTestId('track-zendesk-start').click();
  const form = page.getByTestId('track-zendesk-form');
  await form.locator('#zd-sub').fill('acme-e2e');
  await form.locator('#zd-email').fill('agent@acme-e2e.test');
  await form.locator('#zendesk-token').fill('zendesk-e2e-token');
  await page.locator('form', { has: form }).locator('button[type="submit"]').click();
  const app = page.getByTestId('track-zendesk-app');
  await expect(app).toBeVisible();

  // La descarga es el zip de la app privada.
  const href = await app.getByTestId('track-zendesk-app-download').getAttribute('href');
  const zip = await request.get(href!);
  expect(zip.status()).toBe(200);
  expect(zip.headers()['content-type']).toContain('application/zip');
  expect((await zip.body()).subarray(0, 2).toString('latin1')).toBe('PK');

  // La key se muestra una vez, con el botón de copiar.
  await app.getByTestId('track-zendesk-app-create-key').click();
  const keyField = app.getByTestId('track-zendesk-app-key');
  await expect(keyField).toContainText('zs_');
  await expect(app.getByTestId('track-zendesk-app-create-key')).toHaveCount(0);
  const key = (await keyField.textContent())!.trim();

  // Lo que hace la app desde el sidebar del ticket, con esa key.
  const ticket = String(Date.now()).slice(-8);
  const auth = { authorization: `Bearer ${key}`, 'x-zerosoft-app': 'zendesk' };
  const q = `?provider=zendesk&ticket=${ticket}&account=acme-e2e`;
  const empty = await ok<{ data: unknown[] }>(request.get(`/api/v1/track/tickets${q}`, { headers: auth }));
  expect(empty.data).toEqual([]);
  const linked = await ok<{ data: Array<{ id: string }> }>(
    request.post('/api/v1/track/tickets', { headers: auth, data: { provider: 'zendesk', ticket, account: 'acme-e2e', ticketTitle: 'Refund', issue: issue.identifier } }),
  );
  expect(linked.data.map((i) => i.id)).toEqual([issue.id]);
  const made = await ok<{ issue: { id: string }; data: unknown[] }>(
    request.post('/api/v1/track/tickets', { headers: auth, data: { provider: 'zendesk', ticket, account: 'acme-e2e', create: { projectId: project.id, title: 'Refund email missing' } } }),
  );
  expect(made.data).toHaveLength(2);
  const removed = await request.delete(`/api/v1/track/tickets${q}&issue=${made.issue.id}`, { headers: auth });
  expect(removed.status()).toBe(200);
  expect((await request.get(`/api/v1/track/tickets${q}`)).status()).toBe(401);

  await looks(page, app, '1280-zendesk');

  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const phone = await ctx.newPage();
    await openIntegrations(phone);
    await looks(phone, phone.getByTestId('track-zendesk-app'), '390-zendesk');
    await looks(phone, phone.getByTestId('track-intercom-app'), '390-intercom');
  } finally {
    await ctx.close();
  }
  await cleanup(request);
});
