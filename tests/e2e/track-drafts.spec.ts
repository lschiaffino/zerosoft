import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track: borradores de issues en el servidor (como Linear). Cerrar el alta con
 * algo escrito guarda un borrador; en otro "dispositivo" (otro contexto del
 * navegador, misma cuenta) aparece en Borradores, se abre en el alta y al
 * crearlo sale de la lista. Una copia de un issue se guarda como borrador y se
 * puede borrar. A 390, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function draftTitles(request: APIRequestContext): Promise<string[]> {
  const res = await request.get('/api/track/drafts');
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { rows: Array<{ title: string }> }).rows.map((r) => r.title);
}

async function openComposer(page: Page) {
  const dialog = page.getByTestId('track-qc');
  await expect(async () => {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('c');
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  return dialog;
}

test('un borrador escrito en un dispositivo se termina en otro', async ({ page, browser, baseURL, request }) => {
  test.setTimeout(180_000);
  const tag = uid();
  await ok(request.post('/api/track/projects', { data: { name: `Drafts ${tag}` } }));
  const title = `Draft from laptop ${tag}`;

  // Dispositivo A: escribe y cierra con Esc.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/track/drafts', { waitUntil: 'networkidle' });
  const dialog = await openComposer(page);
  await dialog.locator('input.track-qc-title').fill(title);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('track-draft-row').filter({ hasText: title })).toBeVisible();
  await expect.poll(() => draftTitles(request)).toContain(title);

  // Dispositivo B: la misma cuenta en otro contexto (sin el sessionStorage de A).
  const other = await browser.newContext({ baseURL, storageState: await page.context().storageState() });
  try {
    const phone = await other.newPage();
    await phone.setViewportSize({ width: 1280, height: 800 });
    await phone.goto('/en/app/track/drafts', { waitUntil: 'networkidle' });
    const row = phone.getByTestId('track-draft-row').filter({ hasText: title });
    await expect(row).toBeVisible();
    await row.getByTestId('track-draft-open').click();
    const composer = phone.getByTestId('track-qc');
    await expect(composer).toBeVisible();
    await expect(composer.locator('input.track-qc-title')).toHaveValue(title);
    await composer.getByTestId('track-qc-create').click();
    // Al crear el issue lleva a su página y el borrador sale de la lista.
    await phone.waitForURL(/\/app\/track\/issues?\//);
    await expect.poll(() => draftTitles(request)).not.toContain(title);

    // Una copia de un issue como borrador (Cmd+K › Save copy as draft usa la misma ruta), y borrarla.
    const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Copy ${tag}` } }));
    const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Original ${tag}`, priority: 'high' } }));
    await ok(request.post('/api/track/drafts', { data: { fromIssueId: issue.id } }));
    await phone.goto('/en/app/track/drafts', { waitUntil: 'networkidle' });
    const copy = phone.getByTestId('track-draft-row').filter({ hasText: `Original ${tag}` });
    await expect(copy).toBeVisible();

    // A 390: la fila entra y no hay scroll lateral.
    await phone.setViewportSize({ width: 390, height: 844 });
    await expect(copy.getByTestId('track-draft-delete')).toBeInViewport();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await copy.getByTestId('track-draft-delete').click();
    await expect(copy).toHaveCount(0);
    await expect.poll(() => draftTitles(request)).not.toContain(`Original ${tag}`);
  } finally {
    await other.close();
  }
});
