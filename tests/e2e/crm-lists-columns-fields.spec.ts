import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM, listas (sobrantes de P5):
 * - "Editar columnas" sin vista guardada: lo elegido en este navegador viene
 *   ya en el HTML del server (cookie), así la tabla no sale primero con las
 *   columnas de siempre y cambia cuando monta el navegador. Se mira con
 *   JavaScript apagado, que es lo que se ve antes de hidratar.
 * - 390 táctil: ningún campo de texto ni select de las listas, del board de
 *   leads o del diálogo de columnas mide menos de 16 px (si no, iOS hace zoom
 *   al tocarlo).
 *
 * Se busca por testid, rol o atributo, nunca por el texto visible.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 150_000 });

async function freshCrm(browser: Browser, baseURL: string, viewport: { width: number; height: number }) {
  const email = `cols-${uid()}@crm-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Cols', locale: 'en', apps: ['crm'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const res = await ctx.request.post('/api/crm/contacts', { data: { firstName: 'Col', lastName: uid(), email: `c-${uid()}@cols.example` } });
  expect(res.ok(), await res.text()).toBe(true);
  return { ctx, email };
}

const head = (page: Page, id: string) => page.locator(`.crm-table thead th[data-col="${id}"]`);

test('Edit columns: the columns picked in this browser come in the server HTML', async ({ browser, baseURL }) => {
  const { ctx, email } = await freshCrm(browser, baseURL!, { width: 1280, height: 860 });
  // Lo que se ve antes de hidratar: el mismo usuario con JavaScript apagado.
  const ssr = async (withBrowserChoice: boolean) => {
    const c = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 }, javaScriptEnabled: false });
    const jar = (await ctx.cookies()).filter((k) => withBrowserChoice || k.name !== 'zs-contacts-columns');
    await c.addCookies([...jar.filter((k) => k.name !== 'zs_e2e_as'), { name: 'zs_e2e_as', value: email, url: baseURL! }]);
    const p = await c.newPage();
    await p.goto('/en/app/crm/contacts', { waitUntil: 'load' });
    await expect(head(p, 'name')).toHaveCount(1);
    const out = { email: await head(p, 'email').count(), frozen: (await p.locator('table.crm-table.is-frozen').count()) > 0 };
    await c.close();
    return out;
  };
  try {
    // Sin elegir nada: las de siempre (con email y la primera fija).
    expect(await ssr(false)).toEqual({ email: 1, frozen: true });

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
    await expect(head(page, 'email')).toHaveCount(1);
    await page.getByTestId('edit-columns-btn').click();
    const dialog = page.getByTestId('edit-columns-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('edit-columns-remove-email').click();
    await dialog.getByTestId('edit-columns-freeze').uncheck();
    await dialog.getByTestId('edit-columns-apply').click();
    await expect(head(page, 'email')).toHaveCount(0);
    await expect(page.locator('table.crm-table.is-frozen')).toHaveCount(0);
    await expect.poll(async () => (await ctx.cookies()).some((k) => k.name === 'zs-contacts-columns')).toBe(true);

    // El HTML del server ya viene sin el email y sin la primera fija.
    expect(await ssr(true)).toEqual({ email: 0, frozen: false });

    // Restablecer vuelve a las de siempre también en el HTML.
    await page.getByTestId('edit-columns-btn').click();
    await page.getByTestId('edit-columns-reset').click();
    await expect(head(page, 'email')).toHaveCount(1);
    await expect.poll(async () => (await ssr(true)).email).toBe(1);
  } finally {
    await ctx.close();
  }
});

test.describe('fields at 390 (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** Campos de texto y selects visibles con letra de menos de 16 px. */
  async function smallFields(page: Page) {
    return page.evaluate(() => {
      const skip = new Set(['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'submit', 'button', 'image', 'reset']);
      return Array.from(document.querySelectorAll<HTMLElement>('input, select, textarea'))
        .filter((el) => !(el instanceof HTMLInputElement && skip.has(el.type)))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && el.checkVisibility();
        })
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} [${el.getAttribute('aria-label') ?? el.getAttribute('name') ?? ''}] ${getComputedStyle(el).fontSize}`);
    });
  }

  test('CRM lists, leads board and Edit columns: no field under 16px', async ({ browser, baseURL }) => {
    const { ctx } = await freshCrm(browser, baseURL!, { width: 390, height: 844 });
    try {
      expect((await ctx.request.post('/api/crm/companies', { data: { name: `Co ${uid()}` } })).ok()).toBe(true);
      expect((await ctx.request.post('/api/crm/leads', { data: { name: `Ld ${uid()}` } })).status()).toBe(201);
      const page = await ctx.newPage();
      const found: Record<string, string[]> = {};
      for (const path of ['/en/app/crm/contacts', '/en/app/crm/companies', '/en/app/crm/deals?view=table', '/en/app/crm/leads', '/en/app/crm/leads?view=board']) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await expect(page.locator('main')).toBeVisible();
        const small = await smallFields(page);
        if (small.length) found[path] = small;
      }
      // El select "Mover a" de la card del board está y entra en la cuenta.
      await expect(page.getByTestId('lead-card').first().getByRole('combobox')).toBeVisible();

      await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
      await page.getByTestId('edit-columns-btn').click();
      await expect(page.getByTestId('edit-columns-dialog')).toBeVisible();
      const dialogSmall = await smallFields(page);
      if (dialogSmall.length) found['edit-columns'] = dialogSmall;
      expect(found).toEqual({});
    } finally {
      await ctx.close();
    }
  });
});
