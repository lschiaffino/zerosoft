import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Tablas de contactos y empresas: "Ordenar por" + "Después por", como en
 * deals (crm-deals-then-by). Contactos y empresas del mismo responsable se
 * ordenan por nombre. El orden queda en la URL
 * y un orden por fecha de creación esconde el segundo. Un workspace propio;
 * datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/** La letra de cada fila del listado que tiene `tag` (en el nombre). */
async function letters(page: Page, tag: string, re: RegExp): Promise<string[]> {
  const rows = await page.locator('tbody tr').filter({ hasText: tag }).allInnerTexts();
  return rows.map((t) => re.exec(t)?.[1] ?? '');
}

const overflows = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.deals-filter-bar .filter-toolbar *')]
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0)
      .some((b) => b.right > window.innerWidth + 1),
  );

const CASES = [
  {
    entity: 'contacts',
    path: '/en/app/crm/contacts',
    sort: 'owner',
    sort2: 'name',
    sort2Desc: 'name_desc',
    sameColumn: 'owner_desc',
    asc: ['a', 'b', 'c'],
    desc: ['c', 'b', 'a'],
    re: (tag: string) => new RegExp(`Ct ([abc]) ${tag}`),
  },
  {
    entity: 'companies',
    path: '/en/app/crm/companies',
    sort: 'owner',
    sort2: 'name',
    sort2Desc: 'name_desc',
    sameColumn: 'owner_desc',
    asc: ['a', 'b', 'c'],
    desc: ['c', 'b', 'a'],
    re: (tag: string) => new RegExp(`Co ([abc]) ${tag}`),
  },
] as const;

async function phoneOrDesktop(browser: import('@playwright/test').Browser, baseURL: string, email: string, phone: boolean): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

test('contactos y empresas: ordenar por una columna y después por otra', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const email = `thenby-${tag}@crm-then-by-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Then by', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  // Tres contactos del mismo responsable (quien los crea): el nombre decide.
  for (const l of ['b', 'c', 'a']) await ok(r.post('/api/crm/contacts', { data: { firstName: `Ct ${l}`, lastName: tag, email: `${l}-${tag}@client.test` } }));
  // Tres empresas del mismo responsable (quien las crea): el nombre decide.
  for (const l of ['b', 'c', 'a']) await ok(r.post('/api/crm/companies', { data: { name: `Co ${l} ${tag}` } }));
  await setup.close();

  for (const c of CASES) {
    const re = c.re(tag);
    for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
      const ctx = await phoneOrDesktop(browser, baseURL!, email, phone);
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      await page.goto(`${c.path}?q=${tag}`);
      await expect(page.locator('tbody tr').filter({ hasText: tag })).toHaveCount(c.asc.length, { timeout: 60_000 });
      // Con "Más nuevos" no hay segundo orden.
      await expect(page.getByTestId(`${c.entity}-sort2`)).toHaveCount(0);

      await page.getByRole('combobox', { name: 'Sort by' }).selectOption(c.sort);
      await expect(page).toHaveURL(new RegExp(`sort=${c.sort}`), { timeout: 60_000 });
      const thenBy = page.getByTestId(`${c.entity}-sort2`);
      await expect(thenBy).toBeVisible({ timeout: 60_000 });
      // No ofrece la misma columna ni la fecha de creación.
      const offered = await thenBy.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
      expect(offered).not.toContain(c.sameColumn);
      expect(offered).not.toContain('newest');
      expect(offered).not.toContain('oldest');
      expect(offered).toContain(c.sort2);

      await thenBy.selectOption(c.sort2);
      await expect(page).toHaveURL(new RegExp(`sort2=${c.sort2}`), { timeout: 60_000 });
      await expect.poll(() => letters(page, tag, re), { timeout: 60_000 }).toEqual([...c.asc]);
      // La búsqueda se conserva al cambiar el orden.
      await expect(page).toHaveURL(new RegExp(`q=${tag}`));
      expect(await overflows(page)).toBe(false);
      if (!phone) {
        await page.setViewportSize({ width: 1024, height: 860 });
        expect(await overflows(page)).toBe(false);
        await page.setViewportSize({ width: 1280, height: 860 });
      }
      await page.screenshot({ path: test.info().outputPath(`${c.entity}-then-by-${phone ? 390 : 1280}-${theme}.png`) });

      await thenBy.selectOption(c.sort2Desc);
      await expect.poll(() => letters(page, tag, re), { timeout: 60_000 }).toEqual([...c.desc]);
      // Se queda al recargar, sin correr la página de costado.
      await page.reload();
      await expect.poll(() => letters(page, tag, re), { timeout: 60_000 }).toEqual([...c.desc]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

      // Volver a "Más nuevos" saca el segundo orden de la URL.
      await page.getByRole('combobox', { name: 'Sort by' }).selectOption('newest');
      await expect(page).not.toHaveURL(/sort2=/, { timeout: 60_000 });
      await expect(page.getByTestId(`${c.entity}-sort2`)).toHaveCount(0);
      await ctx.close();
    }
  }

  // Los cinco aspectos a 390: el segundo select se ve, mide 40px o más y la página no corre de costado.
  const ctx = await phoneOrDesktop(browser, baseURL!, email, true);
  const page = await ctx.newPage();
  for (const look of LOOKS) {
    await switchLook(page, look, ctx.request);
    for (const c of CASES) {
      await page.goto(`${c.path}?q=${tag}&sort=${c.sort}&sort2=${c.sort2}`);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(page.getByTestId(`${c.entity}-sort2`)).toBeVisible({ timeout: 60_000 });
      await expect.poll(() => letters(page, tag, c.re(tag)), { timeout: 60_000 }).toEqual([...c.asc]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const box = await page.getByTestId(`${c.entity}-sort2`).boundingBox();
      expect(box && box.height).toBeGreaterThanOrEqual(40);
    }
  }
  await ctx.close();

  // Otro usuario no ve nada de este workspace, aunque copie el link.
  const other = await browser.newContext({ baseURL });
  await other.addCookies([{ name: 'zs_e2e_as', value: `thenby-other-${tag}@crm-then-by-e2e.test`, url: baseURL! }]);
  await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Other', locale: 'en', apps: ['crm'] } }));
  const op = await other.newPage();
  await op.goto(`/en/app/crm/contacts?q=${tag}&sort=owner&sort2=name`);
  await expect(op.getByTestId('contacts-sort2')).toBeVisible({ timeout: 60_000 });
  await expect(op.locator('tbody tr').filter({ hasText: tag })).toHaveCount(0);
  await other.close();
});
