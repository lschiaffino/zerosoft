import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { syncGmail } from './helpers/inbox-gmail';

/**
 * Inbox: filtros de búsqueda de correo como en Superhuman (subject:, filename:, has:attachment, to:, is:unread) con la
 * cuenta de Gmail de prueba. La lista de chats aplica los filtros (solo los hilos con un mensaje que los cumple) y los
 * mensajes encontrados también. 1280 y 390, claro y oscuro, sin scroll de costado. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function person(browser: Browser, width: number, dark: boolean): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: dark ? 'dark' : 'light' });
  const email = `ops-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Ops', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const page = await ctx.newPage();
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await syncGmail(page, 120_000);
  return { ctx, page };
}

/** Los hilos de la lista (data-thread), sin repetir. */
async function rowIds(page: Page): Promise<string[]> {
  return [...new Set(await page.getByTestId('inbox-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-thread') ?? '')))];
}

for (const [width, dark] of [
  [1280, false],
  [390, true],
] as const) {
  test(`filtros de correo en la búsqueda (${width}, ${dark ? 'oscuro' : 'claro'})`, async ({ browser }) => {
    test.setTimeout(300_000);
    const { ctx, page } = await person(browser, width, dark);
    await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('inbox-row').first()).toBeVisible({ timeout: 30_000 });
    const all = await rowIds(page);
    expect(all.length).toBeGreaterThanOrEqual(5);

    const search = page.getByLabel('Search chats and messages').first();
    const hits = page.getByTestId('inbox-search-hit');

    // subject: un solo hilo (el del alquiler), en la lista y en los mensajes.
    await search.fill('subject:alquiler');
    await expect(hits).toHaveCount(1);
    await expect.poll(() => rowIds(page)).toHaveLength(1);
    const [rental] = await rowIds(page);

    // filename: el mismo hilo, por el nombre del adjunto.
    await search.fill('filename:planos');
    await expect(hits).toHaveCount(1);
    await expect.poll(() => rowIds(page)).toEqual([rental]);

    // has:attachment: varios, entre ellos el del alquiler; nunca el que no tiene adjuntos.
    await search.fill('has:attachment');
    await expect.poll(async () => (await rowIds(page)).includes(rental)).toBe(true);
    await expect.poll(async () => (await rowIds(page)).length).toBeLessThan(all.length);

    // to: la dirección de la cuenta (Para) trae los cinco; una que no está, ninguno (lista vacía, sin mensajes).
    await search.fill('to:nadie-aca');
    await expect(hits).toHaveCount(0);
    await expect.poll(() => rowIds(page)).toEqual([]);
    await expect(page.locator('.ui-empty').first()).toBeVisible();

    // is:unread junto con texto.
    await search.fill('contrato is:unread');
    await expect.poll(async () => (await rowIds(page)).includes(rental)).toBe(true);

    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'scroll lateral').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`search-ops-${width}-${dark ? 'dark' : 'light'}.png`) });
    await ctx.close();
  });
}
