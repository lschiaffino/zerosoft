import { expect, test, type APIRequestContext, type Locator, type Page, type Response } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * CRM › Llamadas, como el índice de llamadas de HubSpot: las llamadas
 * registradas del equipo con pestañas de vistas, filtros por fecha, dirección,
 * resultado y canal, búsqueda, el resultado editable en la fila y el título
 * que abre el registro. A 1280 y a 390 sin scroll lateral, y la lista se lee en
 * los cinco aspectos, claro y oscuro. Datos propios en un workspace propio;
 * todo por rol y testid.
 */
ownWorkspace('crm-calls');

const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

/** Un día desde hoy a las 12:00 UTC. */
function dayAt(offsetDays: number): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${d.toISOString().slice(0, 10)} 12:00`;
}

async function seed(request: APIRequestContext, tag: string) {
  const contact = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Cora', lastName: `Caller ${tag}`, email: `cc-${tag}@calls-e2e.io` } }),
  );
  const call = (data: Record<string, unknown>) => ok<{ id: string }>(request.post('/api/crm/activities', { data: { type: 'call', contactId: contact.id, ...data } }));
  const outbound = await call({ subject: `Discovery ${tag}`, dueAt: dayAt(-1), durationMin: 20, direction: 'outbound', outcome: 'connected' });
  const inbound = await call({ subject: `Callback ${tag}`, dueAt: dayAt(-40), durationMin: 4, direction: 'inbound' });
  const whatsapp = await call({ subject: `Ping ${tag}`, dueAt: dayAt(-2), channel: 'whatsapp', outcome: 'replied' });
  return { contact, outbound, inbound, whatsapp };
}

const row = (page: Page, id: string) => page.locator(`[data-testid="call-row"][data-call-id="${id}"]`);

const isPatch = (r: Response) => /\/api\/crm\/activities\/[^/?]+$/.test(new URL(r.url()).pathname) && r.request().method() === 'PATCH';

/** Elige un valor y espera el PATCH (si React no había hidratado, se vuelve a elegir). */
async function chooseAndSave(page: Page, select: Locator, value: string) {
  await expect(async () => {
    const saved = page.waitForResponse(isPatch, { timeout: 30_000 });
    await select.selectOption(value);
    expect((await saved).ok()).toBe(true);
  }).toPass(NAV);
}

/** Elige un filtro y espera que la URL lo tenga (si React no había hidratado, se vuelve a elegir). */
async function chooseFilter(page: Page, testId: string, value: string, url: RegExp) {
  await expect(async () => {
    await page.getByTestId(testId).selectOption(value);
    await expect(page).toHaveURL(url, { timeout: 5_000 });
  }).toPass(NAV);
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test.describe(`llamadas a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('vistas, filtros, búsqueda, resultado en la fila y el registro', async ({ page, request }) => {
      test.setTimeout(300_000);
      const tag = uid();
      const { outbound, inbound, whatsapp } = await seed(request, tag);

      // La página está en la navegación del CRM.
      await page.goto('/en/app/crm');
      await expect(page.locator('a[href$="/app/crm/calls"]').first()).toBeAttached(NAV);

      // Todas las llamadas (por defecto): las de teléfono, no el WhatsApp.
      await page.goto('/en/app/crm/calls');
      await expect(row(page, outbound.id)).toBeVisible(NAV);
      await expect(row(page, inbound.id)).toBeVisible();
      await expect(row(page, whatsapp.id)).toHaveCount(0);
      await expect(page.getByTestId('view-tab-all')).toHaveClass(/active/);
      await expect(row(page, outbound.id).getByTestId('call-outcome')).toHaveValue('connected');
      await noHorizontalScroll(page);

      // Mis llamadas: la pestaña (a 390 queda en "Más"; ahí, el filtro de responsable).
      if (name === '1280') {
        await page.getByTestId('view-tab-mine').click();
        await expect(page).toHaveURL(/sv=mine/, NAV);
        await expect(page.getByTestId('view-tab-mine')).toHaveClass(/active/);
      } else {
        await chooseFilter(page, 'call-filter-owner', 'me', /owner=me/);
      }
      await expect(page.getByTestId('call-filter-owner')).toHaveValue('me', NAV);
      await expect(row(page, outbound.id)).toBeVisible(NAV);

      // El resultado se cambia en la fila y queda guardado.
      await page.goto('/en/app/crm/calls');
      const outcome = row(page, inbound.id).getByTestId('call-outcome');
      await expect(outcome).toHaveValue('', NAV);
      await chooseAndSave(page, outcome, 'left_voicemail');
      await page.reload();
      await expect(row(page, inbound.id).getByTestId('call-outcome')).toHaveValue('left_voicemail', NAV);

      // Dirección (queda en la URL) y limpiar.
      await chooseFilter(page, 'call-filter-direction', 'inbound', /direction=inbound/);
      await expect(row(page, inbound.id)).toBeVisible(NAV);
      await expect(row(page, outbound.id)).toHaveCount(0);
      await page.getByTestId('call-filters-clear').click();
      await expect(page).not.toHaveURL(/direction=/, NAV);
      await expect(row(page, outbound.id)).toBeVisible(NAV);

      // Este mes: la de hace 40 días no.
      await chooseFilter(page, 'call-filter-range', 'month', /range=month/);
      await expect(row(page, inbound.id)).toHaveCount(0, NAV);
      await page.getByTestId('call-filters-clear').click();
      await expect(page).not.toHaveURL(/range=/, NAV);

      // Canal WhatsApp: solo el toque por WhatsApp.
      await chooseFilter(page, 'call-filter-channel', 'whatsapp', /channel=whatsapp/);
      await expect(row(page, whatsapp.id)).toBeVisible(NAV);
      await expect(row(page, outbound.id)).toHaveCount(0);
      await page.getByTestId('call-filters-clear').click();
      await expect(page).not.toHaveURL(/channel=/, NAV);

      // Búsqueda por el contacto; sin resultados, el vacío ofrece limpiar.
      await page.getByTestId('call-search').fill(`Caller ${tag}`);
      await page.getByTestId('call-search').press('Enter');
      await expect(page).toHaveURL(/q=Caller/, NAV);
      await expect(row(page, outbound.id)).toBeVisible(NAV);
      await expect(row(page, inbound.id)).toBeVisible();
      await page.getByTestId('call-search').fill(`nothing-${tag}`);
      await page.getByTestId('call-search').press('Enter');
      await expect(page.getByTestId('calls-empty-clear')).toBeVisible(NAV);
      await noHorizontalScroll(page);
      await page.getByTestId('calls-empty-clear').click();
      await expect(page).not.toHaveURL(/q=/, NAV);

      // El título lleva al registro asociado.
      await row(page, outbound.id).getByTestId('call-open').click();
      await expect(page).toHaveURL(/\/app\/crm\/contacts\//, NAV);
    });
  });
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test(`edición en masa, exportar y borrar a ${name}px`, async ({ page, request }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const { outbound, inbound } = await seed(request, tag);
    await page.goto(`/en/app/crm/calls?sv=all&q=${encodeURIComponent(`Caller ${tag}`)}`);
    await expect(row(page, outbound.id)).toBeVisible(NAV);

    // Elegir las dos y fijarles el resultado en masa.
    await expect(async () => {
      await row(page, outbound.id).getByTestId('call-select').check();
      await expect(page.getByTestId('call-bulk-bar')).toBeVisible({ timeout: 3_000 });
    }).toPass(NAV);
    await row(page, inbound.id).getByTestId('call-select').check();
    const bar = page.getByTestId('call-bulk-bar');
    await bar.getByTestId('bulk-edit-field').selectOption('outcome');
    await bar.getByTestId('bulk-edit-value').selectOption('busy');
    const saved = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/crm/calls/bulk' && r.request().method() === 'POST');
    await bar.getByTestId('bulk-edit-apply').click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByTestId('call-bulk-notice')).toBeVisible(NAV);
    await expect(row(page, outbound.id).getByTestId('call-outcome')).toHaveValue('busy', NAV);
    await expect(row(page, inbound.id).getByTestId('call-outcome')).toHaveValue('busy');
    await noHorizontalScroll(page);

    // Exportar la vista (admin): un CSV con las dos; y las elegidas.
    const href = await page.getByTestId('export-view').getAttribute('href');
    expect(href).toContain('/api/crm/calls/export?list=');
    const csv = await (await request.get(href!)).text();
    expect(csv.split('\r\n')[0]).toContain('direction');
    expect(csv).toContain(outbound.id);
    expect(csv).toContain(inbound.id);
    await row(page, inbound.id).getByTestId('call-select').check();
    const selectionHref = await page.getByTestId('call-bulk-export').getAttribute('href');
    const selection = await (await request.get(selectionHref!)).text();
    expect(selection).toContain(inbound.id);
    expect(selection).not.toContain(outbound.id);

    // Borrar en masa, con confirmación.
    await row(page, outbound.id).getByTestId('call-select').check();
    await page.getByTestId('call-bulk-delete').click();
    await page.getByTestId('call-bulk-delete-confirm').click();
    await expect(row(page, outbound.id)).toHaveCount(0, NAV);
    await expect(row(page, inbound.id)).toHaveCount(0);
    await expect(page.getByTestId('call-bulk-bar')).toHaveCount(0);
  });
}

test('la lista se lee en los cinco aspectos, claro y oscuro, a 1280 y a 390', async ({ page, request, context }) => {
  test.setTimeout(300_000);
  page.setDefaultNavigationTimeout(60_000);
  page.setDefaultTimeout(60_000);
  const tag = uid();
  const { outbound } = await seed(request, tag);
  const rec = await recordedCall(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(context, baseURL, theme);
        for (const [vw, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
          await page.setViewportSize(viewport);
          await page.goto('/en/app/crm/calls', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const select = row(page, outbound.id).getByTestId('call-outcome');
          await expect(select).toBeVisible(NAV);
          const colors = await select.evaluate((el) => {
            let node: Element | null = el;
            let bg = 'rgba(0, 0, 0, 0)';
            while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
              bg = getComputedStyle(node).backgroundColor;
              node = node.parentElement;
            }
            return { ink: getComputedStyle(el).color, bg };
          });
          expect(colors.ink, `${look} ${theme} ${vw}`).not.toBe(colors.bg);
          // El reproductor de la grabación abierto, también en cada aspecto.
          const play = row(page, rec.activityId).getByTestId('call-play');
          await expect(async () => {
            await play.click();
            await expect(page.getByTestId('call-player')).toBeVisible({ timeout: 2_000 });
          }).toPass(NAV);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`calls-list-${look}-${theme}-${vw}.png`), fullPage: true });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});

/** Una llamada grabada desde el navegador (Twilio falso), con un título propio. */
async function recordedCall(request: APIRequestContext, tag: string) {
  // El número es de un solo workspace: uno propio por prueba (la base es compartida).
  const callerId = `+1 415 555 ${String(1000 + Math.floor(Math.random() * 9000))}`;
  await ok(
    request.put('/api/crm/voice/settings', {
      data: { callerId, recordCalls: true, consentEnabled: false, consentText: '', transcribe: true, language: 'en-US', inboundEnabled: false },
    }),
  );
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Rita', lastName: `Rec ${tag}`, phone: '+54 9 11 5555 0102' } }));
  const { call } = await ok<{ call: { id: string } }>(request.post('/api/crm/voice/calls', { data: { to: '+54 9 11 5555 0102', contactId: contact.id } }));
  await ok(request.post('/api/crm/voice/fake', { data: { callId: call.id, action: 'connect' } }));
  await ok(request.post('/api/crm/voice/fake', { data: { callId: call.id, action: 'answer' } }));
  const done = await ok<{ activityId: string }>(request.post('/api/crm/voice/fake', { data: { callId: call.id, action: 'hangup', durationSec: 75 } }));
  await ok(request.patch(`/api/crm/activities/${done.activityId}`, { data: { subject: `Recorded ${tag}` } }));
  return { activityId: done.activityId, callId: call.id };
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test.describe(`grabación y Cmd+K a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('la grabación se escucha desde la fila y Cmd+K abre la llamada', async ({ page, request }) => {
      test.setTimeout(300_000);
      const tag = uid();
      const rec = await recordedCall(request, tag);
      const { outbound } = await seed(request, tag);

      await page.goto('/en/app/crm/calls');
      const recRow = row(page, rec.activityId);
      await expect(recRow).toBeVisible(NAV);
      // Solo la llamada con grabación tiene el botón.
      await expect(row(page, outbound.id).getByTestId('call-play')).toHaveCount(0);
      const play = recRow.getByTestId('call-play');
      await expect(play).toHaveAttribute('aria-expanded', 'false');

      // Abrir: el reproductor aparece debajo con el audio de la grabación (por el server).
      await expect(async () => {
        await play.click();
        await expect(play).toHaveAttribute('aria-expanded', 'true', { timeout: 2_000 });
      }).toPass(NAV);
      const player = page.getByTestId('call-player');
      await expect(player).toBeVisible();
      await expect(page.getByTestId('call-player-audio')).toHaveAttribute('src', `/api/crm/voice/calls/${rec.callId}/recording`);
      const audio = await request.get(`/api/crm/voice/calls/${rec.callId}/recording`);
      expect(audio.ok()).toBe(true);
      expect(audio.headers()['content-type']).toContain('audio/');
      await noHorizontalScroll(page);
      await page.screenshot({ path: test.info().outputPath(`calls-recording-${name}.png`), fullPage: true });

      // Esc dentro del reproductor lo cierra y el foco vuelve al botón.
      await page.getByTestId('call-player-audio').focus();
      await page.keyboard.press('Escape');
      await expect(player).toHaveCount(0);
      await expect(play).toBeFocused();
      await expect(play).toHaveAttribute('aria-expanded', 'false');

      // Esc sobre el botón también lo cierra; y el mismo botón lo abre y lo cierra.
      await play.click();
      await expect(player).toBeVisible();
      await play.focus();
      await page.keyboard.press('Escape');
      await expect(player).toHaveCount(0);
      await play.click();
      await expect(player).toBeVisible();
      await play.click();
      await expect(player).toHaveCount(0);

      // Cmd+K encuentra la llamada por su título y la abre sola en Llamadas, con la grabación lista.
      await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
      const input = page.getByRole('combobox', { name: 'Search' });
      await expect(async () => {
        if (!(await input.isVisible())) {
          // El botón Buscar de la barra (⌘K) en las dos anchuras; el atajo, si no está.
          const button = page.getByRole('button', { name: 'Search' }).first();
          if (await button.isVisible()) await button.click();
          else await page.keyboard.press('ControlOrMeta+k');
          await expect(input).toBeVisible({ timeout: 5_000 });
        }
        // Vaciar primero: con el mismo texto no se vuelve a buscar.
        await input.fill('');
        await input.fill(`Recorded ${tag}`);
        await page.getByRole('option', { name: new RegExp(`Recorded ${tag}`) }).click({ timeout: 30_000 });
        await expect(page).toHaveURL(new RegExp(`/en/app/crm/calls\\?.*call=${rec.activityId}`), { timeout: 15_000 });
      }).toPass({ timeout: 120_000 });
      await expect(page.getByTestId('call-focus')).toBeVisible(NAV);
      await expect(page.getByTestId('call-row')).toHaveCount(1);
      await expect(recRow).toBeVisible();
      await expect(page.getByTestId('call-player')).toBeVisible();
      await noHorizontalScroll(page);

      // Ver todas vuelve a la lista.
      await page.getByTestId('call-focus-clear').click();
      await expect(page).not.toHaveURL(/call=/, NAV);
      await expect(row(page, outbound.id)).toBeVisible(NAV);
      await expect(page.getByTestId('call-focus')).toHaveCount(0);

      // Una llamada que no existe o no se ve: el aviso, sin filas.
      await page.goto('/en/app/crm/calls?call=missing-call');
      await expect(page.getByTestId('call-focus')).toBeVisible(NAV);
      await expect(page.getByTestId('call-row')).toHaveCount(0);
    });
  });
}
