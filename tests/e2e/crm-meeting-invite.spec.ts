import fs from 'node:fs';
import { expect, test, type APIRequestContext, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: agendar una reunión desde la ficha con invitación de calendario, como "Schedule meeting" de HubSpot. El
 * composer de reunión deja mandar la invitación (el email del contacto viene puesto); el invitado y quien organiza
 * reciben el .ics, y la tarjeta dice a quién se invitó. A 1280 y 390, y el composer en los cinco aspectos, claro y
 * oscuro. Datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/meeting-invite-shots' : '');
const DESKTOP = { width: 1280, height: 900 };
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext, tag: string, long = '') {
  return ok<{ id: string }>(
    request.post('/api/crm/contacts', {
      data: { firstName: 'Ines', lastName: `Invite ${tag}${long}`, email: `ines-${tag}@meeting-invite-e2e.io` },
    }),
  );
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const items = (page: Page) => panel(page).getByTestId('crm-timeline-item');

/** Fecha y hora local (datetime-local) de mañana a las 15. */
function tomorrowLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T15:00`;
}

type Mail = { to: string; attachments: string[] };
function mailsTo(to: string): Mail[] {
  const file = process.env.EMAIL_CAPTURE_FILE;
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Mail)
    .filter((m) => m.to === to);
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const [name, viewport] of [
  ['1280', DESKTOP],
  ['390', PHONE],
] as const) {
  test(`agendar una reunión con invitación desde el contacto (${name})`, async ({ page, request }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const contact = await seed(request, tag);
    const email = `ines-${tag}@meeting-invite-e2e.io`;
    await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    await panel(page).getByTestId('timeline-tab-meeting').click();
    await panel(page).getByTestId('timeline-create-meeting').click();
    const composer = panel(page).getByTestId('timeline-composer');
    await expect(composer).toHaveAttribute('data-kind', 'meeting');

    // Sin tildar, no hay campo de invitados; al tildar, viene el email del contacto.
    await expect(composer.getByTestId('timeline-meeting-invitees')).toHaveCount(0);
    await composer.getByTestId('timeline-meeting-invite').check();
    await expect(composer.getByTestId('timeline-meeting-invitees')).toHaveValue(email);

    // Sin fecha no se manda: avisa en el composer y no guarda.
    const title = `Demo ${tag}`;
    await composer.getByTestId('timeline-subject').fill(title);
    await composer.getByTestId('timeline-occurred-at').fill('');
    await composer.getByTestId('timeline-composer-submit').click();
    await expect(composer.locator('.form-error')).toBeVisible();
    await expect(items(page).filter({ hasText: title })).toHaveCount(0);

    await composer.getByTestId('timeline-occurred-at').fill(tomorrowLocal());
    await noSideScroll(page);
    await composer.getByTestId('timeline-composer-submit').click();
    const card = items(page).filter({ hasText: title });
    await expect(card).toBeVisible();
    await expect(card.getByTestId('timeline-meeting-invited')).toContainText(email);
    await noSideScroll(page);

    // El contacto recibió la invitación (.ics).
    if (process.env.EMAIL_CAPTURE_FILE) {
      await expect.poll(() => mailsTo(email).map((m) => m.attachments[0])).toContain('invite.ics');
    }
  });
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : DESKTOP, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('el composer de reunión con invitación en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `milooks-${tag}@meeting-invite-looks-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Looks', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contact = await seed(setup.request, tag, 'withaverylongsurnamethatkeepsgoingforthelayout');
  await setup.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        const label = `meeting-invite ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/contacts/${contact.id}?tab=activity&compose=meeting`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const composer = p.getByTestId('timeline-composer');
        await expect(composer.getByTestId('timeline-meeting-invite')).toBeVisible({ timeout: 90_000 });
        await composer.getByTestId('timeline-meeting-invite').check();
        await expect(composer.getByTestId('timeline-meeting-invitees')).toBeVisible();
        await composer.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await composer.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        if (SHOTS) await (phone ? p : composer).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
});
