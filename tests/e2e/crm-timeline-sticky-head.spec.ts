import { expect, test, type Page } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Ficha con un historial largo: al bajar por el timeline, las pestañas y la barra (buscar, filtrar, crear)
 * quedan a la vista bajo la banda en la ficha de tres columnas, y se pueden usar desde ahí. En el teléfono
 * siguen con la página (ocuparían media pantalla). Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.STICKY_SHOTS_DIR;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/**
 * Lo que se ve: al cargar, React deja un rato (hasta ~300 ms) la copia del streaming en un <div hidden id="S:n">
 * antes de pasarla a su lugar, y un locator estricto encontraba dos pestañas (CI 2026-12-30, #2036 y #2028).
 */
const seen = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

/** Dónde queda la cabeza del timeline respecto de la banda y de la ventana. */
const headBox = (page: Page) =>
  page.evaluate(() => {
    const heads = [...document.querySelectorAll('[data-testid="timeline-head"]')];
    const head = (heads.find((el) => el.getClientRects().length) ?? heads[0])!.getBoundingClientRect();
    const band = document.querySelector('.app-band')?.getBoundingClientRect();
    return { top: head.top, bottom: head.bottom, bandBottom: band?.bottom ?? 0, vh: window.innerHeight };
  });

test('las pestañas y la barra del timeline quedan a la vista al bajar', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `sticky-${tag}@crm-sticky-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Sticky', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const contact = await ok<{ id: string }>(r.post('/api/crm/contacts', { data: { firstName: 'Iris', lastName: `Vale ${tag}` } }));
  for (let i = 0; i < 24; i++) {
    await ok(r.post('/api/crm/activities', { data: { type: 'note', body: `Note ${i} ${tag}\nSecond line of the note.\nThird line.`, contactId: contact.id } }));
  }
  await ok(r.post('/api/crm/activities', { data: { type: 'task', subject: `Follow up ${tag}`, contactId: contact.id } }));
  await setup.close();
  const url = `/en/app/crm/contacts/${contact.id}?tab=activity`;

  for (const theme of ['light', 'dark'] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();
    await page.goto(url);
    await expect(seen(page, 'timeline-tab-task')).toBeVisible({ timeout: 60_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1280-${theme}-top.png` });

    // Hasta el fondo de la página: la cabeza queda pegada bajo la banda, entera a la vista.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
    const box = await headBox(page);
    expect(Math.abs(box.top - box.bandBottom)).toBeLessThanOrEqual(1);
    expect(box.bottom).toBeLessThan(box.vh);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1280-${theme}-scrolled.png` });

    // Se usa desde ahí: la pestaña de tareas filtra sin volver arriba, y el menú de crear abre por encima de las tarjetas.
    await seen(page, 'timeline-tab-task').click();
    await expect(seen(page, 'timeline-tab-task')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('crm-timeline-item').filter({ hasText: `Follow up ${tag}` })).toBeVisible();
    await expect(page.getByTestId('crm-timeline-item').filter({ hasText: `Note 0 ${tag}` })).toHaveCount(0);
    await seen(page, 'timeline-tab-all').click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.getByTestId('timeline-create').click();
    const note = page.getByTestId('timeline-create-note');
    await expect(note).toBeVisible();
    const hit = await note.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
    });
    expect(hit).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1280-${theme}-menu.png` });
    await page.keyboard.press('Escape');
    await expect(note).toBeHidden();

    // Crear una nota desde abajo: la página sube al composer y la cabeza fija no lo tapa.
    await page.getByTestId('timeline-create').click();
    await note.click();
    const composer = page.locator('.tl-composer');
    await expect(composer).toBeVisible();
    await expect
      .poll(() =>
        composer.evaluate((form) => {
          const heads = [...document.querySelectorAll('[data-testid="timeline-head"]')];
          const head = (heads.find((el) => el.getClientRects().length) ?? heads[0])!.getBoundingClientRect();
          return form.getBoundingClientRect().top - head.bottom;
        }),
      )
      .toBeGreaterThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1280-${theme}-composer.png` });
    await ctx.close();
  }

  // Los cinco aspectos, en oscuro: la cabeza sigue pegada y tapa las tarjetas que pasan por debajo.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  await setTheme(ctx, baseURL!, 'dark');
  const page = await ctx.newPage();
  for (const look of LOOKS) {
    await ok(ctx.request.put('/api/profile/look', { data: { look } }));
    await page.goto(url);
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    await expect(seen(page, 'timeline-tab-task')).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(600);
    const box = await headBox(page);
    expect(Math.abs(box.top - box.bandBottom), look).toBeLessThanOrEqual(1);
    const bg = await seen(page, 'timeline-head').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg, look).not.toBe('rgba(0, 0, 0, 0)');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/1280-dark-${look}.png` });
  }
  await ctx.close();

  // Teléfono: la cabeza sigue con la página y no hay scroll de costado.
  for (const theme of ['light', 'dark'] as const) {
    const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
    await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(phone, baseURL!, theme);
    const p = await phone.newPage();
    await p.goto(url);
    await expect(seen(p, 'timeline-head')).toBeVisible({ timeout: 60_000 });
    expect(await seen(p, 'timeline-head').evaluate((el) => getComputedStyle(el).position)).toBe('static');
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await seen(p, 'timeline-head').scrollIntoViewIfNeeded();
    if (SHOTS) await p.screenshot({ path: `${SHOTS}/390-${theme}.png` });
    await phone.close();
  }
});
