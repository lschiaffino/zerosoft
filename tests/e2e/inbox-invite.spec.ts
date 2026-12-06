import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, la tarjeta de una invitación de calendario en un correo (components/inbox/InviteCard.tsx): con la cuenta de
 * Gmail de prueba, el correo con invite.ics muestra la tarjeta; sin calendario dice cómo conectarlo; con el Google
 * Calendar falso conectado (el de Cal) marca el choque con la agenda y Sí / Quizás / No responde y queda. 1280 y 390,
 * los cinco aspectos en claro y oscuro, sin scroll lateral. Con INBOX_INVITE_SHOTS=<carpeta> guarda capturas. Datos
 * inventados; el navegador en UTC, como el servidor de CI.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** El remitente de la invitación de la cuenta de prueba (lib/inbox/gmail.ts). */
const INVITE_FROM = 'Lucía Gómez';

async function person(browser: Browser, width: number, opts: { email?: string; theme?: 'light' | 'dark' } = {}): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = opts.email ?? `invite-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC', viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    ...(opts.theme ? [{ name: 'zs_theme', value: opts.theme, url: baseURL }] : []),
  ]);
  if (!opts.email) {
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Invite', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  }
  return { ctx, page: await ctx.newPage(), email };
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
  const dir = process.env.INBOX_INVITE_SHOTS;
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

async function connectGoogleCalendar(page: Page) {
  await page.goto('/api/integrations/google-calendar/start?return=/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/en\/app\/inbox\?.*result=connected/);
}

/** Abre el correo con la invitación desde la división Calendario y devuelve su tarjeta ya cargada. */
async function openInvite(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/calendar', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item').filter({ hasText: INVITE_FROM });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await row.locator('.ib-row-btn').click();
  const card = page.getByTestId('mail-invite');
  await expect(card).toBeVisible({ timeout: 30_000 });
  return card;
}

test('sin calendario: la tarjeta muestra la invitación y cómo conectarlo, sin botones', async ({ browser }) => {
  test.setTimeout(120_000);
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectGmail(page);
  const card = await openInvite(page);
  await expect(card).toHaveAttribute('data-status', 'needsAction');
  await expect(card.getByTestId('mail-invite-reason')).toHaveAttribute('data-reason', 'no_calendar');
  await expect(card.getByTestId('mail-invite-accepted')).toHaveCount(0);
  await expect(card.getByTestId('mail-invite-busy')).toHaveAttribute('data-conflicts', '0');
  // El .ics sigue para bajar.
  await expect(page.getByTestId('mail-attachments').getByRole('link', { name: /invite\.ics/ })).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'invite-no-calendar-1280');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

for (const width of [1280, 390]) {
  test(`con Google Calendar: choque con la agenda y Sí / Quizás / No (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);
    await connectGoogleCalendar(page);
    const card = await openInvite(page);
    await expect(card.getByTestId('mail-invite-reason')).toHaveCount(0);
    // El evento de ejemplo del Google falso se pisa con la invitación.
    await expect(card.getByTestId('mail-invite-busy')).not.toHaveAttribute('data-conflicts', '0');
    const yes = card.getByTestId('mail-invite-accepted');
    const maybe = card.getByTestId('mail-invite-tentative');
    const no = card.getByTestId('mail-invite-declined');
    await expect(yes).toHaveAttribute('aria-pressed', 'false');
    await noSideScroll(page);
    await shot(page, `invite-open-${width}`);

    await maybe.click();
    await expect(maybe).toHaveAttribute('aria-pressed', 'true');
    await expect(card).toHaveAttribute('data-status', 'tentative');
    await expect(card.getByTestId('mail-invite-status')).not.toBeEmpty();
    await yes.click();
    await expect(yes).toHaveAttribute('aria-pressed', 'true');
    await expect(maybe).toHaveAttribute('aria-pressed', 'false');

    // La respuesta quedó en el calendario: al volver a abrir el correo se ve.
    await page.reload({ waitUntil: 'networkidle' });
    const again = page.getByTestId('mail-invite');
    await expect(again).toHaveAttribute('data-status', 'accepted', { timeout: 30_000 });
    await again.getByTestId('mail-invite-declined').click();
    await expect(no).toHaveAttribute('aria-pressed', 'true');
    await noSideScroll(page);
    await shot(page, `invite-answered-${width}`);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('la tarjeta en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser }) => {
  test.setTimeout(480_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  await connectGoogleCalendar(owner.page);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const { ctx, page } = await person(browser, width, { email: owner.email, theme });
          const errors = watchErrors(page);
          const card = await openInvite(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(card.getByTestId('mail-invite-accepted')).toBeVisible();
          const box = await card.boundingBox();
          const vw = page.viewportSize()?.width ?? width;
          expect(box && box.x >= 0 && box.x + box.width <= vw + 0.5, 'la tarjeta entra en el ancho').toBe(true);
          // El horario va entero en un renglón (en el teléfono no queda "PM" solo abajo).
          const time = card.getByTestId('mail-invite-time');
          const rows = await time.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
          });
          expect(rows, 'el horario en un renglón').toBe(1);
          // Sí / Quizás / No se ven como botones aun sin respuesta, no como texto suelto: según el aspecto, con borde,
          // sombra o un fondo propio.
          const framed = await card.getByTestId('mail-invite-accepted').evaluate((el) => {
            const cs = getComputedStyle(el);
            const clear = (c: string) => c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
            const border = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && !clear(cs.borderTopColor);
            const shadow = cs.boxShadow !== 'none';
            const fill = !clear(cs.backgroundColor) || cs.backgroundImage !== 'none';
            return border || shadow || fill;
          });
          expect(framed, 'el botón Sí se ve como botón').toBe(true);
          await noSideScroll(page);
          await shot(page, `invite-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        }
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
