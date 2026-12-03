import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, la persona de un hilo de correo (cuenta de Gmail de prueba), como el panel de Superhuman: el botón de la
 * cabecera abre el panel con su dirección, la web de su empresa, los perfiles y el teléfono de su firma, cuántos
 * correos se mandaron y los otros hilos con ella (abrir uno deja el panel a la vista). Notas y CRM en pestañas.
 * Esc y la X lo cierran. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral y con el hover quieto.
 * Con EMAIL_PERSON_SHOTS=<carpeta> guarda capturas. Datos inventados (lib/inbox/gmail.ts, FAKE_THREADS).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Los hilos de la cuenta de prueba con la misma persona: el de la firma y la invitación. */
const WITH_SIGNATURE = 'Presupuesto de la mudanza';
const INVITE = 'Invitación: Revisión del contrato';

async function person(browser: Browser, width: number, theme?: 'light' | 'dark', email?: string): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const who = email ?? `person-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: who, url: baseURL }, ...(theme ? [{ name: 'zs_theme', value: theme, url: baseURL }] : [])]);
  if (!email) {
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Person', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  }
  return { ctx, page: await ctx.newPage(), email: who };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.EMAIL_PERSON_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

async function connectGmail(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first().click();
  await expect(page.getByTestId('inbox-gmail-card').getByText(/Synced/).first()).toBeVisible({ timeout: 30_000 });
}

const row = (page: Page, text: string) => page.locator('.ib-item', { hasText: text }).first();

async function openPanel(page: Page) {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await row(page, WITH_SIGNATURE).locator('.ib-row-btn').click();
  const toggle = page.getByTestId('email-person-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false', { timeout: 30_000 });
  await toggle.click();
  const panel = page.getByTestId('email-person-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('person-profile')).toHaveCount(2, { timeout: 30_000 });
  return panel;
}

for (const width of [1280, 390]) {
  test(`la persona de un hilo de correo: firma, otros hilos, notas y cerrar (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);
    const panel = await openPanel(page);

    // Lo de la firma: la web de la empresa, los perfiles (LinkedIn y Calendly) y el teléfono; sin WhatsApp conectado no
    // ofrece escribirle por ahí.
    await expect(panel.getByTestId('person-email')).toHaveText('lucia@example.test');
    await expect(panel.getByTestId('person-website')).toHaveAttribute('href', 'https://example.test');
    expect(await panel.getByTestId('person-profile').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))).toEqual(['linkedin', 'calendly']);
    await expect(panel.getByTestId('person-profile').first()).toHaveAttribute('href', 'https://linkedin.com/in/lucia-gomez-demo');
    await expect(panel.getByTestId('person-profile').first()).toHaveAttribute('target', '_blank');
    await expect(panel.getByTestId('person-whatsapp')).toHaveCount(0);
    // Su empresa, del sitio de su dominio (CRM_ENRICH_FAKE: sin red), con las redes de la empresa.
    await expect(panel.getByTestId('person-company')).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByTestId('company-profile')).toHaveCount(3);
    await expect(page.getByTestId('email-person-toggle')).toHaveAttribute('aria-expanded', 'true');
    await noSideScroll(page);
    await shot(page, `person-open-${width}`);

    // El hover sobre un perfil no mueve nada.
    const link = panel.getByTestId('person-profile').first();
    const before = await link.boundingBox();
    await link.hover();
    expect(await link.boundingBox()).toEqual(before);

    // El otro hilo con ella: abrirlo deja el panel a la vista, ahora con el primero en la lista.
    const others = panel.getByTestId('person-thread');
    await expect(others).toHaveCount(1);
    await expect(others.first()).toContainText(INVITE);
    await others.first().click();
    await expect(page.locator('.ib-mail-subject', { hasText: INVITE }).first()).toBeVisible({ timeout: 30_000 });
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('person-thread')).toHaveCount(1);
    await expect(panel.getByTestId('person-thread').first()).toContainText(WITH_SIGNATURE);

    // Notas: la pestaña del panel, como en un chat de WhatsApp.
    await panel.locator('[data-details-tab="notes"]').click();
    await expect(panel.getByTestId('details-thread-notes')).toBeVisible();
    await panel.locator('[data-details-tab="info"]').click();
    await noSideScroll(page);

    // Esc cierra el panel (y no la conversación); la X también.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('email-person-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('email-person-toggle').click();
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('email-person-toggle')).toBeVisible();
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('el panel de la persona en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser }) => {
  test.setTimeout(480_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const { ctx, page } = await person(browser, width, theme, owner.email);
          const errors = watchErrors(page);
          const panel = await openPanel(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await noSideScroll(page);
          // El panel entra entero en el ancho: nada cortado a la derecha.
          const box = await panel.boundingBox();
          expect(box && box.x + box.width).toBeLessThanOrEqual(width + 1);
          await shot(page, `person-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        }
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
