import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Inicio del CRM › "Recently viewed": los registros abiertos hace poco en este navegador, el más nuevo primero, con
 * el dato y el tipo. Sin nada visto el bloque no está. Un registro borrado deja de salir. Click abre la ficha, y
 * también Tab + Enter. A 1280 claro y a 390 oscuro, en los cinco aspectos, sin scroll lateral.
 */
ownWorkspace('crm-home-recent');

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string, fullPage = false) {
  const path = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage });
  await test.info().attach(name, { path, contentType: 'image/png' });
}

async function openHome(page: Page) {
  const recent = page.waitForResponse((r) => r.url().includes('/api/crm/recent'), NAV).catch(() => null);
  await page.goto('/en/app/crm', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(NAV);
  return recent;
}

test('the CRM home lists the records opened recently, newest first', async ({ page, context, request }) => {
  test.setTimeout(420_000);
  page.setDefaultTimeout(60_000);
  // Con next dev cada ficha se compila la primera vez que se abre.
  page.setDefaultNavigationTimeout(120_000);
  const tag = uid();
  const contact = await ok<{ id: string; user_id: string; owner_id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Home', lastName: `Person ${tag}`, email: `hp-${tag}@home-e2e.io` } }));
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Home Co ${tag}`, domain: `hc-${tag}.example` } }));
  const gone = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Gone Co ${tag}`, domain: `gc-${tag}.example` } }));
  const p = (await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Home ${tag}` } }))).id;
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Open' } }));
  const deal = await ok<{ id: string }>(request.post('/api/crm/deals', { data: { name: `Home deal ${tag}`, pipelineId: p, stageId: stage.id, amount: 1200 } }));
  const baseURL = test.info().project.use.baseURL as string;

  await page.setViewportSize(DESKTOP);
  await setTheme(context, baseURL, 'light');

  // Nada visto todavía: el inicio no tiene el bloque.
  await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(NAV);
  await expect(page.getByTestId('crm-home-recent')).toHaveCount(0);

  // Abrir una ficha la anota en el navegador (lo prueba crm-recent-records); acá se deja la lista como queda tras
  // abrir la empresa que después se borra, el contacto, la otra empresa y el deal, el más nuevo primero.
  expect(contact.owner_id).toBeTruthy();
  await page.evaluate(
    ([key, list]) => window.localStorage.setItem(key, JSON.stringify(list)),
    [`zs.crm.recent.${contact.owner_id}.${contact.user_id}`, [`deal:${deal.id}`, `company:${company.id}`, `contact:${contact.id}`, `company:${gone.id}`]] as const,
  );
  // Borrado después de verlo: ya no sale.
  const del = await request.delete(`/api/crm/companies/${gone.id}`);
  expect(del.ok(), `delete → ${del.status()}`).toBe(true);

  await openHome(page);
  const block = page.getByTestId('crm-home-recent');
  await expect(block.getByText('Recently viewed', { exact: true })).toBeVisible(NAV);
  const rows = block.getByRole('link');
  await expect(rows).toHaveCount(3, NAV);
  await expect(rows.nth(0)).toContainText(`Home deal ${tag}`);
  await expect(rows.nth(0)).toContainText('$1,200');
  await expect(rows.nth(0)).toContainText('Deal');
  await expect(rows.nth(1)).toContainText(`Home Co ${tag}`);
  await expect(rows.nth(1)).toContainText(`hc-${tag}.example`);
  await expect(rows.nth(1)).toContainText('Company');
  await expect(rows.nth(2)).toContainText(`Home Person ${tag}`);
  await expect(rows.nth(2)).toContainText(`hp-${tag}@home-e2e.io`);
  await expect(block).not.toContainText(`Gone Co ${tag}`);
  // Sobre el embudo: es lo primero después de los números.
  const blockBox = (await block.boundingBox())!;
  const funnelBox = (await page.getByText('Pipeline funnel', { exact: true }).boundingBox())!;
  expect(blockBox.y).toBeLessThan(funnelBox.y);
  await noHorizontalScroll(page);
  await shot(page, 'home-recent-1280-light', true);

  // A 390, oscuro, en los cinco aspectos: se lee, las filas miden al menos 40 px y no hay scroll lateral.
  await page.setViewportSize(PHONE);
  await setTheme(context, baseURL, 'dark');
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      await switchLook(page, look, request);
      await openHome(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(rows.first()).toContainText(`Home deal ${tag}`, NAV);
      const box = (await rows.first().boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
      await noHorizontalScroll(page);
      await block.scrollIntoViewIfNeeded();
      await shot(page, `home-recent-390-dark-${look}`);
    }
  } finally {
    await switchLook(page, 'current', request);
  }

  // Teclado: foco en la fila y Enter abre la ficha; al volver, esa empresa pasó al frente. Después, click.
  await page.setViewportSize(DESKTOP);
  await openHome(page);
  await expect(rows.nth(1)).toContainText(`Home Co ${tag}`, NAV);
  await rows.nth(1).focus();
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/en/app/crm/companies/${company.id}`), NAV);
  await expect(page.locator('main')).toBeVisible(NAV);
  await openHome(page);
  await expect(rows.nth(0)).toContainText(`Home Co ${tag}`, NAV);
  await rows.nth(2).click();
  await expect(page).toHaveURL(new RegExp(`/en/app/crm/contacts/${contact.id}`), NAV);
});

test('a failed load says so instead of showing an empty block', async ({ page, request }) => {
  test.setTimeout(300_000);
  page.setDefaultNavigationTimeout(120_000);
  const tag = uid();
  const contact = await ok<{ id: string; user_id: string; owner_id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Err', lastName: `Person ${tag}` } }));
  await page.setViewportSize(DESKTOP);
  await page.addInitScript(
    ([key, list]) => window.localStorage.setItem(key, JSON.stringify(list)),
    [`zs.crm.recent.${contact.owner_id}.${contact.user_id}`, [`contact:${contact.id}`]] as const,
  );
  await page.route('**/api/crm/recent**', (route) => route.fulfill({ status: 500, body: '{}' }));
  await openHome(page);
  await expect(page.getByTestId('crm-home-recent').getByRole('alert')).toContainText("We couldn't load this block", NAV);
});
