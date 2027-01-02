import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * CRM › ⌘K sin tipear: "Recently viewed" arriba, con los contactos, empresas, deals, tickets y leads abiertos hace poco en este
 * navegador (el más nuevo primero), con el tipo y un dato a la derecha. Enter abre la ficha. Lo que no es una ficha
 * (Nuevo contacto) no entra. A 1280 claro y a 390 oscuro, en los cinco aspectos, sin scroll lateral.
 */
ownWorkspace('crm-recent-records');

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function openPalette(page: Page) {
  const input = page.getByRole('combobox', { name: 'Search' });
  await expect(async () => {
    if (!(await input.isVisible())) {
      await page.keyboard.press('ControlOrMeta+k');
      await expect(input).toBeVisible({ timeout: 1000 });
    }
  }).toPass(NAV);
  return input;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('⌘K in the CRM lists the records opened recently, newest first', async ({ page, context, request }) => {
  test.setTimeout(300_000);
  page.setDefaultTimeout(60_000);
  const tag = uid();
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Recent', lastName: `Person ${tag}`, email: `rp-${tag}@recent-e2e.io` } }));
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Recent Co ${tag}`, domain: `rc-${tag}.example` } }));
  const p = (await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Recent ${tag}` } }))).id;
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Open' } }));
  const deal = await ok<{ id: string }>(request.post('/api/crm/deals', { data: { name: `Recent deal ${tag}`, pipelineId: p, stageId: stage.id, amount: 1200 } }));
  const baseURL = test.info().project.use.baseURL as string;

  await page.setViewportSize(DESKTOP);
  await setTheme(context, baseURL, 'light');
  // Contacto, empresa, deal y otra vez el contacto: queda primero, sin repetirse. "Nuevo contacto" no es una ficha.
  for (const path of [`contacts/${contact.id}`, `companies/${company.id}`, `deals/${deal.id}`, `contacts/${contact.id}`, 'contacts/new']) {
    await page.goto(`/en/app/crm/${path}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main')).toBeVisible(NAV);
  }
  await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });

  await openPalette(page);
  const list = page.locator('#cmdk-listbox');
  await expect(list.getByText('Recently viewed', { exact: true })).toBeVisible(NAV);
  const recent = list.getByRole('option').filter({ hasText: tag });
  await expect(recent).toHaveCount(3, NAV);
  await expect(recent.nth(0)).toContainText(`Recent Person ${tag}`);
  await expect(recent.nth(0)).toContainText(`Contact · rp-${tag}@recent-e2e.io`);
  await expect(recent.nth(1)).toContainText(`Recent deal ${tag}`);
  await expect(recent.nth(1)).toContainText('Deal ·');
  await expect(recent.nth(2)).toContainText(`Recent Co ${tag}`);
  await expect(recent.nth(2)).toContainText(`Company · rc-${tag}.example`);
  await test.info().attach('recent-1280-light', { body: await page.screenshot(), contentType: 'image/png' });

  // Las flechas y Enter: el segundo es el deal.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/en/app/crm/deals/${deal.id}`), NAV);

  // Fuera del CRM no aparece.
  await page.goto('/en/app/track', { waitUntil: 'domcontentloaded' });
  await openPalette(page);
  await expect(page.locator('#cmdk-listbox').getByText('Recently viewed', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // A 390, oscuro, en los cinco aspectos: se lee y no hay scroll lateral.
  await page.setViewportSize(PHONE);
  await setTheme(context, baseURL, 'dark');
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      await switchLook(page, look, request);
      await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await openPalette(page);
      const rows = page.locator('#cmdk-listbox').getByRole('option').filter({ hasText: tag });
      await expect(rows.first()).toBeVisible(NAV);
      await expect(rows.first()).toContainText(`Recent deal ${tag}`);
      await noHorizontalScroll(page);
      await test.info().attach(`recent-390-dark-${look}`, { body: await page.screenshot(), contentType: 'image/png' });
      await page.keyboard.press('Escape');
    }
  } finally {
    await switchLook(page, 'current', request);
  }
});

test('⌘K Recently viewed also lists tickets and leads, with their stage', async ({ page, context, request }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(60_000);
  const tag = uid();
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Recent ticket ${tag}` } }));
  const lead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Recent lead ${tag}` } }));
  const baseURL = test.info().project.use.baseURL as string;

  await page.setViewportSize(DESKTOP);
  await setTheme(context, baseURL, 'light');
  for (const path of [`tickets/${ticket.id}`, `leads/${lead.id}`]) {
    await page.goto(`/en/app/crm/${path}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main')).toBeVisible(NAV);
  }
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });

  await openPalette(page);
  const list = page.locator('#cmdk-listbox');
  await expect(list.getByText('Recently viewed', { exact: true })).toBeVisible(NAV);
  const recent = list.getByRole('option').filter({ hasText: tag });
  await expect(recent).toHaveCount(2, NAV);
  // El lead es el último abierto: va primero. A la derecha, el tipo y la etapa.
  await expect(recent.nth(0)).toContainText(`Recent lead ${tag}`);
  await expect(recent.nth(0)).toContainText('Lead ·');
  await expect(recent.nth(1)).toContainText(`Recent ticket ${tag}`);
  await expect(recent.nth(1)).toContainText('Ticket ·');
  await test.info().attach('recent-tickets-leads-1280-light', { body: await page.screenshot(), contentType: 'image/png' });

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/en/app/crm/tickets/${ticket.id}`), NAV);

  // A 390 oscuro: se lee y no hay scroll lateral.
  await page.setViewportSize(PHONE);
  await setTheme(context, baseURL, 'dark');
  await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
  await openPalette(page);
  await expect(page.locator('#cmdk-listbox').getByRole('option').filter({ hasText: tag }).first()).toContainText(`Recent ticket ${tag}`, NAV);
  await noHorizontalScroll(page);
  await test.info().attach('recent-tickets-leads-390-dark', { body: await page.screenshot(), contentType: 'image/png' });
  await page.keyboard.press('Escape');
});
