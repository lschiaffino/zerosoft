import { e2eDb } from './helpers/db';
import { expect, test } from '@playwright/test';

/**
 * Docs: el bloque breadcrumb también se ve en solo lectura (antes quedaba vacío porque la vista
 * no recibía la ruta). Una invitada no ve los ancestros del workspace dueño: solo la página.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Docs solo lectura: el breadcrumb muestra la página y no los ancestros que la invitada no ve', async ({ browser, request }) => {
  const parent = (await (await request.post('/api/docs/pages', { data: { title: `Madre ${uid()}` } })).json()) as { id: string; title: string };
  const child = (await (await request.post('/api/docs/pages', { data: { title: `Hija ${uid()}`, parent_id: parent.id } })).json()) as { id: string; title: string };
  const saved = await request.patch(`/api/docs/pages/${child.id}`, {
    data: { content: [{ id: 'b', type: 'breadcrumb', content: '' }, { id: 'p', type: 'paragraph', content: 'texto' }] },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  // Quien edita ve la ruta completa en el bloque.
  const owner = await browser.newPage();
  await owner.goto(`/en/app/docs/${child.id}`, { waitUntil: 'domcontentloaded' });
  await expect(owner.getByTestId('docs-breadcrumb-block')).toContainText(parent.title);
  await owner.close();

  // Invitada con permiso de lectura: su propia sesión (cookie de e2e).
  const email = `crumb-${uid()}@darwin-e2e.io`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const visit = await ctx.newPage();
  await visit.goto('/en/app/docs', { waitUntil: 'domcontentloaded' });
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
  } finally {
    db.close();
  }
  const share = await request.post(`/api/docs/pages/${child.id}/share`, { data: { kind: 'user', email, role: 'view' } });
  expect(share.status(), await share.text()).toBe(201);

  await visit.goto(`/en/app/docs/${child.id}`, { waitUntil: 'domcontentloaded' });
  const crumb = visit.locator('.docs-readonly-body .dbv-breadcrumb');
  await expect(crumb).toBeVisible();
  await expect(crumb).toContainText(child.title);
  await expect(crumb).not.toContainText(parent.title);
  await expect(crumb.locator('a')).toHaveCount(0);
  await ctx.close();
});
