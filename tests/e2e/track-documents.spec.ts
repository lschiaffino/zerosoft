import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, settle } from './responsive-audit';

/**
 * Documentos de projects e iniciativas (como Linear): páginas de Docs
 * enlazadas. Sumar una existente (buscador con teclado, Esc cierra), quitarla
 * sin borrar la página, "Nuevo documento" crea una página y la abre en Docs,
 * y `[[` en la descripción busca una página o crea una nueva que queda en la
 * lista del project. Los teams también tienen documentos, en su pestaña
 * Documentos (como los team documents de Linear). 1280 y 390, cinco
 * aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

const docs = (page: Page) => page.getByTestId('tp-docs');
const rows = (page: Page) => docs(page).getByTestId('tp-doc-row');

test.beforeEach(async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('1280: documentos de un project: sumar, quitar y crear uno nuevo', async ({ page, request }) => {
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Docs ${tag}` } }));
  const existing = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Spec ${tag}` } }));
  await page.goto(`/en/app/track/projects/${plan.id}`, { waitUntil: 'networkidle' });
  await expect(docs(page)).toBeVisible({ timeout: 120_000 });
  await expect(docs(page).locator('.ui-help')).toBeVisible({ timeout: 60_000 });

  // Esc cierra el buscador sin sumar nada.
  await docs(page).getByTestId('tp-doc-add').click();
  await expect(docs(page).getByTestId('tp-doc-search')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(docs(page).getByTestId('tp-doc-search')).toHaveCount(0);

  // Buscar por título y elegir con Enter.
  await docs(page).getByTestId('tp-doc-add').click();
  await page.keyboard.type(`Spec ${tag}`);
  const option = docs(page).locator(`[data-testid="tp-doc-option"][data-doc-id="${existing.id}"]`);
  await expect(option).toBeVisible({ timeout: 60_000 });
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toHaveAttribute('data-doc-id', existing.id);
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('href', new RegExp(`/app/docs/${existing.id}$`));
  await shot(page, 'track-plan-documents-1280');

  // Se guarda.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(1, { timeout: 60_000 });

  // Quitar lo saca de la lista; la página sigue en Docs.
  await rows(page).first().getByTestId('tp-doc-remove').click();
  await expect(rows(page)).toHaveCount(0);
  expect((await request.get(`/api/docs/pages/${existing.id}`)).ok()).toBeTruthy();

  // Nuevo documento: crea la página y la abre en Docs.
  await docs(page).getByTestId('tp-doc-new').click();
  await page.waitForURL(/\/app\/docs\/[\w-]+$/, { timeout: 120_000 });
  const created = page.url().split('/').pop()!;
  const list = await ok<{ rows: Array<{ id: string }> }>(request.get(`/api/track/plans/${plan.id}/documents`));
  expect(list.rows.map((r) => r.id)).toEqual([created]);
});

test('1280: [[ en la descripción del project busca una página o crea una que queda en sus documentos', async ({ page, request }) => {
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Links ${tag}` } }));
  const existing = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Research ${tag}` } }));
  await page.goto(`/en/app/track/projects/${plan.id}`, { waitUntil: 'networkidle' });
  const editor = page.getByTestId('tp-description');
  await expect(editor).toBeVisible({ timeout: 120_000 });
  await expect(docs(page).locator('.ui-help')).toBeVisible({ timeout: 60_000 });

  // Una página que ya existe.
  await editor.click();
  await page.keyboard.type(`See [[Research ${tag}`);
  const menu = page.getByTestId('track-md-menu');
  const pick = menu.locator(`[data-option="d:${existing.id}"]`);
  await expect(pick).toBeVisible({ timeout: 60_000 });
  await pick.click();
  await expect(editor.locator(`a[href="/app/docs/${existing.id}"]`)).toHaveCount(1);
  await expect(menu).toHaveCount(0);

  // Una nueva: se crea, queda enlazada y entra en los documentos del project.
  await page.keyboard.type(`and [[Plan ${tag}`);
  const create = menu.locator('[data-option="d:new"]');
  await expect(create).toBeVisible({ timeout: 60_000 });
  await create.click();
  await expect(editor.locator('a[href^="/app/docs/"]')).toHaveCount(2, { timeout: 30_000 });
  await expect(rows(page)).toHaveCount(1, { timeout: 30_000 });
  const newId = await rows(page).first().getAttribute('data-doc-id');
  await expect(editor.locator(`a[href="/app/docs/${newId}"]`)).toHaveCount(1);

  // Esc cierra el menú de [[ sin insertar nada.
  await page.keyboard.type(' [[x');
  await expect(menu).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await shot(page, 'track-plan-doc-links-1280');

  // La descripción se guarda con los links.
  await editor.blur();
  await expect
    .poll(async () => ((await (await request.get(`/api/track/plans/${plan.id}`)).json()) as { plan: { description: string } }).plan.description, { timeout: 30_000 })
    .toContain(`(/app/docs/${existing.id})`);
});

test('1280: documentos de una iniciativa', async ({ page, request }) => {
  const tag = uid();
  const ini = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `Initiative ${tag}` } }));
  const existing = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Brief ${tag}` } }));
  await page.goto(`/en/app/track/initiatives/${ini.id}`, { waitUntil: 'networkidle' });
  await expect(docs(page)).toBeVisible({ timeout: 120_000 });
  await docs(page).getByTestId('tp-doc-add').click();
  await page.keyboard.type(`Brief ${tag}`);
  const option = docs(page).locator(`[data-testid="tp-doc-option"][data-doc-id="${existing.id}"]`);
  await expect(option).toBeVisible({ timeout: 60_000 });
  await option.click();
  await expect(rows(page)).toHaveCount(1);
  // Ya sumada: no se ofrece de nuevo.
  await docs(page).getByTestId('tp-doc-add').click();
  await page.keyboard.type(`Brief ${tag}`);
  await expect(docs(page).locator('.ui-help')).toBeVisible({ timeout: 60_000 });
  await expect(option).toHaveCount(0);
  await page.keyboard.press('Escape');
});

test('390: documentos de un project sin scroll lateral; cinco aspectos, claro y oscuro', async ({ browser, request, baseURL }) => {
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Phone ${tag}` } }));
  const page1 = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `A long document title that should not push the page sideways ${tag}` } }));
  await ok(request.post(`/api/track/plans/${plan.id}/documents`, { data: { pageId: page1.id } }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(`/en/app/track/projects/${plan.id}`, { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(1, { timeout: 120_000 });
  await docs(page).scrollIntoViewIfNeeded();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await shot(page, `track-plan-documents-390-${look}-${scheme}`);
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
  await docs(page).getByTestId('tp-doc-add').tap();
  await expect(docs(page).getByTestId('tp-doc-search')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await check(page, 'track plan documents 390', { tap: true, ignore: /tp-title-input/ });
  await ctx.close();
});

test('1280: documentos de un project en los cinco aspectos, claro y oscuro', async ({ page, request }) => {
  test.skip(!SHOTS, 'solo capturas');
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Looks ${tag}` } }));
  for (const title of [`Spec ${tag}`, `Launch brief ${tag}`]) {
    const p = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title } }));
    await ok(request.post(`/api/track/plans/${plan.id}/documents`, { data: { pageId: p.id } }));
  }
  await page.goto(`/en/app/track/projects/${plan.id}`, { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(2, { timeout: 120_000 });
  await docs(page).scrollIntoViewIfNeeded();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      await shot(page, `track-plan-documents-1280-${look}-${scheme}`);
    }
  }
});

test('1280: documentos de un team en su pestaña: sumar con el teclado, quitar, volver a la lista y la URL recuerda la pestaña', async ({ page, request }) => {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Docs team ${tag}` } }));
  const existing = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Runbook ${tag}` } }));
  // La búsqueda de Docs lista para usar (con next dev compila en el primer pedido).
  expect((await request.get('/api/docs/search?recent=1')).ok()).toBeTruthy();
  await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
  const tab = page.getByTestId('track-team-docs-tab');
  await expect(tab).toBeVisible({ timeout: 120_000 });
  await expect(tab).toHaveAttribute('aria-selected', 'false');
  // Un clic antes de hidratar se pierde: se repite hasta que la pestaña queda elegida.
  await expect(async () => {
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await expect(docs(page).locator('.ui-help')).toBeVisible({ timeout: 60_000 });
  // La lista de issues se va mientras se miran los documentos.
  await expect(page.getByTestId('track-scope-all')).toHaveAttribute('aria-selected', 'false');
  await expect(page).toHaveURL(/[?&]tab=documents/);

  // Buscar y elegir con Enter.
  await docs(page).getByTestId('tp-doc-add').click();
  await page.keyboard.type(`Runbook ${tag}`);
  const option = docs(page).locator(`[data-testid="tp-doc-option"][data-doc-id="${existing.id}"]`);
  await expect(option).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('href', new RegExp(`/app/docs/${existing.id}$`));
  await shot(page, 'track-team-documents-1280');

  // Recargar vuelve a la pestaña con su documento.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByTestId('track-team-docs-tab')).toHaveAttribute('aria-selected', 'true');

  // Quitar: sale de la lista, la página sigue en Docs.
  await rows(page).first().getByTestId('tp-doc-remove').click();
  await expect(rows(page)).toHaveCount(0);
  expect((await request.get(`/api/docs/pages/${existing.id}`)).ok()).toBeTruthy();

  // Volver a la lista de issues.
  await page.getByTestId('track-scope-all').click();
  await expect(docs(page)).toHaveCount(0);
  await expect(page.getByTestId('track-team-docs-tab')).toHaveAttribute('aria-selected', 'false');
});

test('390: documentos de un team sin scroll lateral; cinco aspectos, claro y oscuro', async ({ browser, request, baseURL }) => {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Phone team ${tag}` } }));
  const p = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `A long onboarding page title for new people on the team ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/documents`, { data: { pageId: p.id } }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(`/en/app/track/team/${team.id}?tab=documents`, { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(1, { timeout: 120_000 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await shot(page, `track-team-documents-390-${look}-${scheme}`);
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
  await check(page, 'track team documents 390', { tap: true });
  await ctx.close();
});

test('1280: documentos de un team en los cinco aspectos, claro y oscuro', async ({ page, request }) => {
  test.skip(!SHOTS, 'solo capturas');
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Looks team ${tag}` } }));
  for (const title of [`Runbook ${tag}`, `Onboarding ${tag}`]) {
    const p = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title } }));
    await ok(request.post(`/api/track/projects/${team.id}/documents`, { data: { pageId: p.id } }));
  }
  await page.goto(`/en/app/track/team/${team.id}?tab=documents`, { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(2, { timeout: 120_000 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      await shot(page, `track-team-documents-1280-${look}-${scheme}`);
    }
  }
});
