import { expect as baseExpect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM: subrayado en las notas (como en HubSpot), con el editor compartido con Track y los emails. El botón de la
 * barra y ⌘U guardan `++texto++`, la nota se lee subrayada, se edita sin perderlo y la API la devuelve igual.
 * Capturas de la nota en los cinco aspectos, claro a 1280 y oscuro a 390 (y Actual también al revés).
 * Workspace propio, datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results-* del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const items = (page: Page) => panel(page).getByTestId('crm-timeline-item');

test('nota con subrayado: botón y ⌘U, se lee, se edita y la API la devuelve', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const tag = uid();
  const email = `underline-${tag}@crm-underline-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Underline', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contact = await ok<{ id: string }>(setup.request.post('/api/crm/contacts', { data: { firstName: 'Nia', lastName: `Under ${tag}` } }));
  const path = `/en/app/crm/contacts/${contact.id}?tab=activity`;

  const page = await setup.newPage();
  await page.goto(path, { waitUntil: 'networkidle' });
  await panel(page).getByTestId('timeline-tab-note').click();
  await panel(page).getByTestId('timeline-create-note').click();
  const composer = panel(page).getByTestId('timeline-composer');
  const editor = composer.getByTestId('timeline-note-editor');
  await expect(editor).toBeFocused();
  const bar = composer.getByTestId('rte-fixed-toolbar');
  const underline = bar.locator('[data-format="underline"]');
  await expect(underline).toHaveAttribute('aria-keyshortcuts', 'Meta+U');

  // Con el botón de la barra.
  await editor.pressSequentially(`Call ${tag} `);
  await underline.click();
  await editor.pressSequentially('before Friday');
  await underline.click();
  await editor.pressSequentially(' please. ');
  // Con el atajo.
  await editor.press('ControlOrMeta+u');
  await editor.pressSequentially('signed');
  await editor.press('ControlOrMeta+u');
  await editor.pressSequentially(' in C++');
  const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/activities') && r.request().method() === 'POST');
  await composer.getByTestId('timeline-composer-submit').click();
  const res = await posted;
  expect(res.status()).toBe(201);
  const saved = (await res.json()) as { id: string; body: string; body_format: string };
  expect(saved.body_format).toBe('md');
  expect(saved.body).toContain('++before Friday++');
  expect(saved.body).toContain('++signed++');
  // "C++" es texto: no se vuelve marca.
  expect(saved.body).toMatch(/in C\+\+$/);

  await expect(composer).toHaveCount(0);
  const body = items(page).filter({ hasText: `Call ${tag}` }).getByTestId('timeline-item-body');
  await expect(body.locator('u')).toHaveCount(2);
  await expect(body.locator('u').nth(0)).toHaveText('before Friday');
  await expect(body.locator('u').nth(1)).toHaveText('signed');
  await expect(body).toContainText('in C++');
  // Se ve subrayado (no solo la etiqueta).
  expect(await body.locator('u').first().evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline');

  // Al recargar sigue igual, y la API devuelve el markdown.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(items(page).filter({ hasText: `Call ${tag}` }).getByTestId('timeline-item-body').locator('u')).toHaveCount(2);
  const listed = await ok<{ rows: Array<{ id: string; body: string }> }>(setup.request.get(`/api/crm/activities?contactId=${contact.id}`));
  expect(listed.rows.find((a) => a.id === saved.id)?.body).toBe(saved.body);

  // Editar la nota: el editor la abre subrayada y guardar sin tocar el subrayado lo conserva.
  const again = items(page).filter({ hasText: `Call ${tag}` });
  await again.getByTestId('timeline-item-menu').click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  const edit = again.getByTestId('timeline-note-edit');
  await expect(edit).toBeFocused();
  await expect(edit.locator('u')).toHaveCount(2);
  await edit.press('ControlOrMeta+End');
  await edit.pressSequentially(' ok');
  const patched = page.waitForResponse((r) => r.url().includes(`/api/crm/activities/${saved.id}`) && r.request().method() === 'PATCH');
  await edit.press('ControlOrMeta+Enter');
  const patchRes = await patched;
  expect(patchRes.ok()).toBe(true);
  const after = (await patchRes.json().catch(() => ({}))) as { body?: string };
  if (after.body) expect(after.body).toContain('++before Friday++');
  await expect(items(page).filter({ hasText: `Call ${tag}` }).getByTestId('timeline-item-body').locator('u')).toHaveCount(2);

  // Una nota escrita por la API con la marca también se lee subrayada.
  await ok(setup.request.post('/api/crm/activities', { data: { type: 'note', bodyFormat: 'md', body: `Api ${tag} ++from the API++`, contactId: contact.id } }));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(items(page).filter({ hasText: `Api ${tag}` }).getByTestId('timeline-item-body').locator('u')).toHaveText('from the API');
  await setup.close();

  // Capturas en los cinco aspectos: claro a 1280 y oscuro a 390; Actual además oscuro a 1280 y claro a 390.
  const combos = LOOKS.flatMap((look) => [
    { look, theme: 'light' as const, phone: false },
    { look, theme: 'dark' as const, phone: true },
    ...(look === 'current' ? [{ look, theme: 'dark' as const, phone: false }, { look, theme: 'light' as const, phone: true }] : []),
  ]);
  for (const { look, theme, phone } of combos) {
    const c = await contextFor(browser, baseURL!, email, phone, theme);
    await ok(c.request.put('/api/profile/look', { data: { look } }));
    const p = await c.newPage();
    const label = `crm-note-underline-${look}-${theme}-${phone ? 390 : 1280}`;
    await p.goto(path, { waitUntil: 'networkidle' });
    await expect(p.locator('html')).toHaveAttribute('data-look', look);
    const note = items(p).filter({ hasText: `Call ${tag}` });
    await expect(note.getByTestId('timeline-item-body').locator('u')).toHaveCount(2);
    const view = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(view.scroll, `${label}: scroll lateral`).toBeLessThanOrEqual(view.client);
    await note.scrollIntoViewIfNeeded();
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label}.png` });
    // El editor con la barra (y el botón nuevo) a la vista.
    await panel(p).getByTestId('timeline-tab-note').click();
    await panel(p).getByTestId('timeline-create-note').click();
    const bar = panel(p).getByTestId('timeline-composer').getByTestId('rte-fixed-toolbar');
    await expect(bar.locator('[data-format="underline"]')).toBeVisible();
    if (phone) {
      const box = (await bar.locator('[data-format="underline"]').boundingBox())!;
      expect(box.height, `${label}: el botón de subrayado mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
    }
    const after2 = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(after2.scroll, `${label}: scroll lateral con el editor abierto`).toBeLessThanOrEqual(after2.client);
    if (SHOTS) await bar.screenshot({ path: `${SHOTS}/${label}-toolbar.png` });
    await c.close();
  }
});
