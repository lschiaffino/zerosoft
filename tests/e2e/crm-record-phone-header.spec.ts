import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, check } from './responsive-audit';

/**
 * La ficha en el teléfono abre con el nombre: volver y ‹ › arriba, después el
 * nombre con sus acciones rápidas y recién ahí los botones de la barra
 * (seguir, playbooks, más...). El menú Más sigue abriendo dentro de la
 * pantalla y Esc lo cierra. En la compu la barra sigue arriba del nombre.
 * Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean) {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

const top = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!.y;

test('ficha en el teléfono: el nombre antes que los botones de la barra', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `rec-phone-${uid()}@crm-rec-phone-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false);
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Record phone', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const company = await ok<{ id: string }>(setup.request.post('/api/crm/companies', { data: { name: `Header ${uid()}` } }));
  const contact = await ok<{ id: string }>(setup.request.post('/api/crm/contacts', { data: { firstName: 'Header', lastName: uid(), companyId: company.id } }));
  await ok(setup.request.post('/api/crm/contacts', { data: { firstName: 'Second', lastName: uid() } }));

  // En la compu, la barra queda arriba del nombre, como siempre.
  const desk = await setup.newPage();
  await desk.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
  await expect(desk.locator('.rec-name')).toBeVisible();
  expect(await top(desk, '.rec-topbar-actions')).toBeLessThan(await top(desk, '.rec-name'));
  await setup.close();

  const ctx = await contextFor(browser, baseURL!, email, true);
  const page = await ctx.newPage();
  for (const url of [`/en/app/crm/contacts/${contact.id}`, `/en/app/crm/companies/${company.id}`]) {
    await page.goto(url, { waitUntil: 'networkidle' });
    await expect(page.locator('.rec-name')).toBeVisible();
    const nav = await top(page, '[data-testid="record-back"]');
    const name = await top(page, '.rec-name');
    const bar = await top(page, '.rec-topbar-actions');
    expect(nav).toBeLessThan(name);
    expect(name).toBeLessThan(bar);
    // Los botones de la barra van antes que las pestañas.
    expect(bar).toBeLessThan(await top(page, '.rec3-tabs'));
    // Cada parte de la pila ocupa todo el ancho, como antes (las pestañas, con su línea de abajo entera).
    const id = (await page.locator('.rec3-identity').boundingBox())!;
    const tabs = (await page.locator('.rec3-tabs').boundingBox())!;
    expect(Math.abs(tabs.width - id.width)).toBeLessThan(2);
    await check(page, `crm record phone header ${url}`, { tap: true });
  }

  // Desde la lista: volver y ‹ › comparten la primera línea, arriba del nombre.
  await page.goto('/en/app/crm/contacts?sort=name', { waitUntil: 'networkidle' });
  await page.getByTestId('record-name').filter({ hasText: 'Header' }).first().click();
  const preview = page.getByTestId('preview-open-record');
  await expect(preview.or(page.locator('.rec-name'))).toBeVisible();
  if (await preview.isVisible()) await preview.click();
  await expect(page).toHaveURL(new RegExp(`/app/crm/contacts/${contact.id}`));
  await expect(page.getByTestId('record-nav')).toBeVisible();
  const back = (await page.getByTestId('record-back').boundingBox())!;
  const pos = (await page.getByTestId('record-nav').boundingBox())!;
  expect(Math.abs(back.y + back.height / 2 - (pos.y + pos.height / 2))).toBeLessThan(4);
  expect(pos.y + pos.height).toBeLessThan(await top(page, '.rec-name'));
  await check(page, 'crm record phone header from the list', { tap: true });

  // El menú Más abre dentro de la pantalla y Esc lo cierra.
  await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('record-more').click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 0.5);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // Los cinco aspectos, con el mismo orden y sin cortes.
  for (const look of LOOKS) {
    await ok(ctx.request.put('/api/profile/look', { data: { look } }));
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    expect(await top(page, '.rec-name')).toBeLessThan(await top(page, '.rec-topbar-actions'));
    await check(page, `crm record phone header ${look}`, { tap: true });
  }
  await ctx.close();
});
