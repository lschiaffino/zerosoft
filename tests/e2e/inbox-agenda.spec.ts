import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, la agenda del día (components/inbox/InboxAgenda.tsx): el botón Agenda abre los eventos de los calendarios
 * que la persona conectó en Cal (acá el Google Calendar falso, lib/google-calendar-fake.ts) y cierra con Esc o
 * tocando afuera; sin calendario ofrece conectarlo; sin nada abierto, la agenda va en el panel de la derecha. Cada
 * persona ve solo la suya. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral. Con
 * INBOX_AGENDA_SHOTS=<carpeta> guarda capturas. Datos inventados; el navegador en UTC salvo donde la prueba
 * depende de la hora (middayZone) o de la zona.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** El evento de ejemplo del Google falso (FAKE_GOOGLE_VOICE_EVENT_ID): otros eventos del mismo calendario falso pueden venir de otras pruebas. */
const DEMO_EVENT = '[data-testid="inbox-agenda-event"][data-key="google:fake-gcal-voice-1"]';

async function person(
  browser: Browser,
  width: number,
  opts: { email?: string; theme?: 'light' | 'dark'; timezoneId?: string } = {},
): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = opts.email ?? `agenda-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: opts.timezoneId ?? 'UTC', viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    ...(opts.theme ? [{ name: 'zs_theme', value: opts.theme, url: baseURL }] : []),
  ]);
  if (!opts.email) {
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Agenda', locale: 'en' } });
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
  const dir = process.env.INBOX_AGENDA_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Conecta el Google Calendar falso de la persona y vuelve a la bandeja. */
async function connectGoogleCalendar(page: Page) {
  await page.goto('/api/integrations/google-calendar/start?return=/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/en\/app\/inbox\?.*result=connected/);
}

/**
 * El evento de ejemplo del Google falso va de 4 a 34 minutos después de cada pedido, con el reloj del servidor. La
 * agenda arma "hoy" con la zona del navegador: en UTC, desde las 23:26 el evento pisa el día siguiente y a las 23:56
 * ya cae mañana (la prueba de navegar días fallaba de noche). Con una zona fija en la que ahora es mediodía (Etc/GMT±N,
 * sin horario de verano), el evento y los minutos que dura la prueba quedan lejos de la medianoche a cualquier hora.
 */
function middayZone(at = Date.now()): string {
  const offset = 12 - new Date(at).getUTCHours(); // de -11 a +12 horas
  // Etc/GMT lleva el signo al revés: Etc/GMT-5 es UTC+5.
  return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}

/** Cuántos renglones ocupa un texto (una pieza que no se debe partir da 1). */
async function lines(target: Locator): Promise<number> {
  // Con un Range se ven los renglones del texto aunque el elemento sea un bloque (un hijo de flex o grid).
  return target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tops = new Set<number>();
    for (const r of Array.from(range.getClientRects())) if (r.width > 0) tops.add(Math.round(r.top));
    return tops.size;
  });
}

async function openAgenda(page: Page): Promise<Locator> {
  await page.getByTestId('inbox-agenda-button').click();
  await expect(page.getByTestId('inbox-agenda-button')).toHaveAttribute('aria-expanded', 'true');
  const agenda = page.getByTestId('inbox-agenda');
  await expect(agenda).toBeVisible();
  await expect(agenda.getByTestId('inbox-agenda-loading')).toHaveCount(0, { timeout: 30_000 });
  return agenda;
}

test('sin calendario: la agenda ofrece conectarlo y cierra con Esc y tocando afuera', async ({ browser }) => {
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const agenda = await openAgenda(page);
  await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '0');
  await expect(agenda.getByTestId('inbox-agenda-empty')).toBeVisible();
  await expect(agenda.getByTestId('inbox-agenda-connect')).toBeVisible();
  await expect(agenda.getByTestId('inbox-agenda-connect-google')).toHaveAttribute('href', /google-calendar\/start\?return=/);
  await expect(agenda.getByTestId('inbox-agenda-open-cal')).toHaveAttribute('href', /\/app\/calendar\/bookings\?from=\d{4}-\d\d-\d\d&to=/);

  // Esc cierra y el foco vuelve al botón.
  await page.keyboard.press('Escape');
  await expect(agenda).toHaveCount(0);
  await expect(page.getByTestId('inbox-agenda-button')).toBeFocused();
  await expect(page.getByTestId('inbox-agenda-button')).toHaveAttribute('aria-expanded', 'false');

  // Tocar afuera también.
  await openAgenda(page);
  await page.locator('.ib-list-head').click({ position: { x: 4, y: 4 } });
  await expect(page.getByTestId('inbox-agenda')).toHaveCount(0);

  // Sin nada abierto, la agenda también está en el panel de la derecha.
  await expect(page.getByTestId('inbox-agenda-pane')).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

for (const width of [1280, 390]) {
  test(`con Google Calendar: los eventos del día, navegar días y entrar a la reunión (${width})`, async ({ browser }) => {
    test.setTimeout(120_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width, { timezoneId: middayZone() });
    const errors = watchErrors(page);
    await connectGoogleCalendar(page);
    const agenda = await openAgenda(page);
    const google = agenda.locator(DEMO_EVENT);
    await expect(google).toBeVisible({ timeout: 30_000 });
    await expect(google).toHaveAttribute('data-provider', 'google');
    await expect(google.getByTestId('inbox-agenda-join')).toHaveAttribute('href', /^https:\/\/meet\.google\.com\//);
    await expect(agenda.getByTestId('inbox-agenda-connect')).toHaveCount(0);
    await noSideScroll(page);
    await shot(page, `agenda-today-${width}`);

    // Al día siguiente y de vuelta a hoy.
    await agenda.getByTestId('inbox-agenda-next').click();
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '1');
    await expect(agenda.getByTestId('inbox-agenda-loading')).toHaveCount(0, { timeout: 30_000 });
    await expect(google).toHaveCount(0);
    await agenda.getByTestId('inbox-agenda-prev').click();
    await agenda.getByTestId('inbox-agenda-prev').click();
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '-1');
    await agenda.getByTestId('inbox-agenda-today').click();
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '0');
    await expect(google).toHaveCount(1, { timeout: 30_000 });
    await expect(agenda.getByTestId('inbox-agenda-today')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('inbox-agenda')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

/**
 * Los de todo el día del Google falso están en fechas fijas (FAKE_GOOGLE_ALLDAY): "Offsite" el 14 y el 15 de enero
 * de 2030 y "Holiday" el 15. El reloj del navegador se fija en el 15, así la prueba no depende de la fecha de hoy.
 * Un ancho en UTC y el otro en Buenos Aires (UTC-3): la fecha es la misma en cualquier zona.
 */
const OFFSITE = '[data-testid="inbox-agenda-allday-event"][data-key="google:fake-gcal-allday-1"]';
const HOLIDAY = '[data-testid="inbox-agenda-allday-event"][data-key="google:fake-gcal-allday-2"]';
for (const [width, timezoneId] of [
  [1280, 'UTC'],
  [390, 'America/Argentina/Buenos_Aires'],
] as const) {
  test(`eventos de todo el día: arriba, en cada día que cubren y hasta cuándo (${width}, ${timezoneId})`, async ({ browser }) => {
    test.setTimeout(120_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width, { timezoneId });
    const errors = watchErrors(page);
    await page.clock.setFixedTime(new Date(timezoneId === 'UTC' ? '2030-01-15T10:00:00Z' : '2030-01-15T13:00:00Z'));
    await connectGoogleCalendar(page);
    const agenda = await openAgenda(page);
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '0');
    const allDay = agenda.getByTestId('inbox-agenda-allday');
    await expect(allDay.locator(OFFSITE)).toBeVisible({ timeout: 30_000 });
    await expect(allDay.locator(HOLIDAY)).toBeVisible();
    // El 15 es el último día del Offsite y el único del Holiday: ninguno dice "hasta".
    await expect(allDay.getByTestId('inbox-agenda-until')).toHaveCount(0);
    // Van antes que los de hora (sin eventos con hora ese día, la lista no aparece) y sin "Unirse".
    await expect(agenda.getByTestId('inbox-agenda-empty')).toHaveCount(0);
    await expect(allDay.getByTestId('inbox-agenda-join')).toHaveCount(0);
    expect(await lines(allDay.locator(OFFSITE).locator('.ib-agenda-when'))).toBe(1);
    await noSideScroll(page);
    await shot(page, `agenda-allday-${width}`);

    // El 16 ya no hay ninguno; el 14, solo el Offsite.
    await agenda.getByTestId('inbox-agenda-next').click();
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '1');
    await expect(agenda.getByTestId('inbox-agenda-loading')).toHaveCount(0, { timeout: 30_000 });
    await expect(agenda.getByTestId('inbox-agenda-allday')).toHaveCount(0);
    await expect(agenda.getByTestId('inbox-agenda-empty')).toBeVisible();
    await agenda.getByTestId('inbox-agenda-prev').click();
    await agenda.getByTestId('inbox-agenda-prev').click();
    await expect(agenda.getByTestId('inbox-agenda-day')).toHaveAttribute('data-offset', '-1');
    await expect(agenda.getByTestId('inbox-agenda-loading')).toHaveCount(0, { timeout: 30_000 });
    await expect(allDay.locator(OFFSITE)).toBeVisible();
    await expect(allDay.locator(HOLIDAY)).toHaveCount(0);
    // El 14 sigue al día siguiente: dice hasta cuándo.
    await expect(allDay.locator(OFFSITE).getByTestId('inbox-agenda-until')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('inbox-agenda')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('la agenda es de cada persona: otra no la ve y sin sesión no hay nada', async ({ browser }) => {
  test.slow(process.env.E2E_DEV === '1');
  // El rango va de una hora antes a seis después de ahora: el evento de ejemplo cae adentro a cualquier hora.
  const a = await person(browser, 1280);
  await connectGoogleCalendar(a.page);
  const b = await person(browser, 1280);
  const day = { from: new Date(Date.now() - 3_600_000).toISOString(), to: new Date(Date.now() + 6 * 3_600_000).toISOString() };
  const qs = new URLSearchParams(day).toString();

  const mine = await a.ctx.request.get(`/api/inbox/agenda?${qs}`);
  expect(mine.ok()).toBe(true);
  const mineBody = (await mine.json()) as { connected: { google: boolean }; events: Array<{ key: string }> };
  expect(mineBody.connected.google).toBe(true);
  expect(mineBody.events.some((e) => e.key === 'google:fake-gcal-voice-1')).toBe(true);

  const theirs = await b.ctx.request.get(`/api/inbox/agenda?${qs}`);
  expect(theirs.ok()).toBe(true);
  const theirsBody = (await theirs.json()) as { connected: { google: boolean }; events: unknown[] };
  expect(theirsBody.connected.google).toBe(false);
  expect(theirsBody.events).toEqual([]);

  // Más de un día y medio no: no sirve para leer el calendario entero.
  const wide = new URLSearchParams({ from: day.from, to: new Date(Date.now() + 3 * 86_400_000).toISOString() }).toString();
  expect((await a.ctx.request.get(`/api/inbox/agenda?${wide}`)).status()).toBe(400);

  const baseURL = test.info().project.use.baseURL as string;
  const anon = await browser.newContext({ baseURL });
  // DEMO_MODE: sin cookies todo pedido es el usuario demo; zs_e2e_as=session es "sin sesión de verdad".
  await anon.addCookies([{ name: 'zs_e2e_as', value: 'session', url: baseURL }]);
  expect((await anon.request.get(`/api/inbox/agenda?${qs}`)).status()).toBe(401);
  await anon.close();
  await a.ctx.close();
  await b.ctx.close();
});

test('la agenda en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser }) => {
  test.setTimeout(420_000);
  test.slow(process.env.E2E_DEV === '1');
  const timezoneId = middayZone();
  const owner = await person(browser, 1280, { timezoneId });
  await connectGoogleCalendar(owner.page);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const { ctx, page } = await person(browser, width, { email: owner.email, theme, timezoneId });
          const errors = watchErrors(page);
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const agenda = await openAgenda(page);
          await expect(agenda.locator(DEMO_EVENT)).toBeVisible({ timeout: 30_000 });
          // El panel entra entero en la pantalla.
          const box = await agenda.boundingBox();
          const vw = page.viewportSize()?.width ?? width;
          expect(box && box.x >= 0 && box.x + box.width <= vw + 0.5, 'la agenda entra en el ancho').toBe(true);
          // En la computadora el panel flotante no se mete sobre la barra lateral: queda dentro de la lista.
          if (width >= 1024) {
            const list = await page.locator('.ib-list-pane').boundingBox();
            expect(box && list && box.x >= list.x - 0.5, 'la agenda no pisa la barra lateral').toBe(true);
          }
          // El horario y "1 invitado" no se parten en dos renglones, en el panel flotante y en el de la derecha.
          const ev = agenda.locator(DEMO_EVENT);
          expect(await lines(ev.locator('.ib-agenda-when'))).toBe(1);
          expect(await lines(ev.getByTestId('inbox-agenda-guests'))).toBe(1);
          if (width >= 1024) {
            const paneEv = page.getByTestId('inbox-agenda-pane').locator(DEMO_EVENT);
            await expect(paneEv).toBeVisible({ timeout: 30_000 });
            expect(await lines(paneEv.getByTestId('inbox-agenda-guests'))).toBe(1);
          }
          await noSideScroll(page);
          await shot(page, `agenda-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        }
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
