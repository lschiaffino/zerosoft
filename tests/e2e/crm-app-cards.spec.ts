import http from 'http';
import type { AddressInfo } from 'net';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: tarjetas de app en la ficha (las app cards / CRM cards de HubSpot). Un admin arma en
 * Ajustes › Ficha de registro una tarjeta de tipo app con la URL de su sistema (una URL
 * inválida no se acepta), ve el secreto de firma, y la ficha del deal muestra lo que la app
 * contesta para ese registro: ítems con link, propiedades (estado, moneda) y la acción
 * principal. Si la app falla, la tarjeta lo dice y deja reintentar. Después la ficha y el
 * editor en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral.
 * La "app" es un servidor local del test; workspace propio, datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas de la tarjeta y del editor: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/app-card-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('tarjeta de app: se arma en Ajustes, la ficha muestra lo que sirve la app; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const hits: URL[] = [];
  let failing = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    hits.push(url);
    if (failing) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        results: [
          {
            objectId: 1,
            title: `Subscription for ${url.searchParams.get('dealname') ?? '?'} with a long plan name that has to wrap inside the card`,
            link: 'https://billing.example.com/s/1',
            properties: [
              { label: 'Status', dataType: 'STATUS', value: 'Past due', optionType: 'DANGER' },
              { label: 'MRR', dataType: 'CURRENCY', value: 1250, currencyCode: 'USD' },
              { label: 'Renews', dataType: 'DATE', value: '2027-01-31' },
              { label: 'Account', dataType: 'STRING', value: 'ACCT-0000-1111-2222-3333-4444-5555-LONG-IDENTIFIER' },
            ],
          },
          { objectId: 2, title: 'Invoice 2026-118', properties: [{ label: 'Paid', dataType: 'BOOLEAN', value: true }] },
        ],
        totalCount: 5,
        primaryAction: { type: 'IFRAME', uri: 'https://billing.example.com/new', label: 'New invoice' },
        allItemsLinkUrl: 'https://billing.example.com/all',
      }),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/card`;

  const tag = uid();
  const email = `appcard-${tag}@crm-appcard-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  const errors: string[] = [];
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'AppCard', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Cards ${tag}` } }));
    const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
    const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));

    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
    page.on('response', (r) => {
      if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
    });
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await expect(async () => {
      // Antes de hidratar, el select cambia sin avisarle al panel: se vuelve a elegir pasando por otro objeto.
      await panel.locator('#record-layout-entity').selectOption('companies');
      await panel.locator('#record-layout-entity').selectOption('deals');
      await expect(panel.getByTestId('record-layout-card-splits')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 90_000 });
    const box = panel.getByTestId('record-layout-custom-cards');
    const saved = async () =>
      (await ok<{ config: { default: { right: string[]; customCards: Array<{ id: string; type: string; url?: string | null }> } } }>(
        ctx.request.get('/api/crm/record-layouts?entity=deals'),
      )).config.default;

    // Una URL que no es http(s) no se acepta.
    await box.getByTestId('record-layout-ccard-new-name').fill('Billing');
    await box.getByTestId('record-layout-ccard-new-type').selectOption('app');
    await box.getByTestId('record-layout-ccard-new-url').fill('ftp://billing.example.com');
    await box.getByTestId('record-layout-ccard-add').click();
    await expect(box.getByRole('alert')).toBeVisible();
    await box.getByTestId('record-layout-ccard-new-url').fill(appUrl);
    const put = page.waitForResponse((r) => r.url().includes('/api/crm/record-layouts') && r.request().method() === 'PUT');
    await box.getByTestId('record-layout-ccard-add').click();
    expect((await put).ok()).toBe(true);
    await expect.poll(async () => (await saved()).customCards.length).toBe(1);
    const card = (await saved()).customCards[0];
    expect(card.type).toBe('app');
    expect(card.url).toBe(appUrl);
    // Va a la columna derecha.
    expect((await saved()).right).toContain(card.id);
    await expect(panel.getByTestId('record-layout-right').getByTestId(`record-layout-card-${card.id}`)).toBeVisible();

    // El secreto de firma: se ve a pedido y se puede cambiar (pide confirmación; Esc la cierra).
    const appBox = box.getByTestId(`record-layout-ccard-app-${card.id}`);
    await expect(appBox.getByTestId(`record-layout-ccard-url-${card.id}`)).toHaveValue(appUrl);
    await appBox.getByTestId(`record-layout-ccard-secret-show-${card.id}`).click();
    const secretBox = appBox.getByTestId(`record-layout-ccard-secret-${card.id}`);
    // La primera llamada a la ruta puede tardar (next dev la compila).
    await expect(secretBox).toHaveValue(/^zsac_/, { timeout: 90_000 });
    const first = await secretBox.inputValue();
    await appBox.getByTestId(`record-layout-ccard-secret-rotate-${card.id}`).click();
    await expect(appBox.getByTestId(`record-layout-ccard-secret-rotate-confirm-${card.id}`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(appBox.getByTestId(`record-layout-ccard-secret-rotate-confirm-${card.id}`)).toHaveCount(0);
    await appBox.getByTestId(`record-layout-ccard-secret-rotate-${card.id}`).click();
    await appBox.getByTestId(`record-layout-ccard-secret-rotate-confirm-${card.id}`).click();
    await expect(secretBox).not.toHaveValue(first);
    await expect(secretBox).toHaveValue(/^zsac_/);

    // La ficha del deal: lo que sirve la app para este registro.
    hits.length = 0;
    await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
    // Solo la que se ve: a veces queda en el body un segmento del streaming de React sin
    // revelar (`<div hidden id="S:0">`) con otra copia de la ficha, que nadie ve.
    const shown = page.getByTestId(`record-custom-card-${card.id}`).filter({ visible: true });
    await expect(shown.getByTestId('record-app-card-body')).toBeVisible({ timeout: 90_000 });
    await expect(shown.getByTestId('record-app-card-item')).toHaveCount(2);
    await expect(shown.getByTestId('record-app-card-item-link').first()).toHaveAttribute('href', 'https://billing.example.com/s/1');
    await expect(shown.locator('[data-testid="record-app-card-value"][data-type="STATUS"] [data-tone="danger"]')).toBeVisible();
    await expect(shown.getByTestId('record-app-card-action')).toHaveAttribute('href', 'https://billing.example.com/new');
    await expect(shown.getByTestId('record-app-card-all')).toHaveAttribute('href', 'https://billing.example.com/all');
    const hit = hits.at(-1)!;
    expect(hit.searchParams.get('associatedObjectType')).toBe('DEAL');
    expect(hit.searchParams.get('associatedObjectId')).toBe(deal.id);
    expect(hit.searchParams.get('dealname')).toBe(`Deal ${tag}`);

    // La app falla: la tarjeta lo dice y deja reintentar.
    failing = true;
    await page.reload({ waitUntil: 'domcontentloaded' });
    const err = shown.getByTestId('record-app-card-error');
    await expect(err).toBeVisible({ timeout: 90_000 });
    await expect(err).toHaveAttribute('data-code', 'http_error');
    failing = false;
    await err.getByTestId('record-app-card-retry').click();
    await expect(shown.getByTestId('record-app-card-body')).toBeVisible();
    await ctx.close();

    // Cinco aspectos, claro y oscuro, 1280 y 390: la ficha con la tarjeta y el editor de Ajustes.
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        for (const phone of [false, true]) {
          const c = await contextFor(browser, baseURL!, email, phone, theme);
          await ok(c.request.put('/api/profile/look', { data: { look } }));
          const p = await c.newPage();
          p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
          const label = `app-card ${look} ${theme} ${phone ? 390 : 1280}`;
          // En una sola columna las tarjetas de la derecha están en la pestaña Relacionados.
          await p.goto(`/en/app/crm/deals/${deal.id}${phone ? '?tab=related' : ''}`, { waitUntil: 'domcontentloaded' });
          await expect(p.locator('html')).toHaveAttribute('data-look', look);
          // La visible: puede quedar una copia en un segmento oculto del streaming (ver arriba).
          const cardEl = p.getByTestId(`record-custom-card-${card.id}`).filter({ visible: true });
          await expect(cardEl.getByTestId('record-app-card-body')).toBeVisible({ timeout: 90_000 });
          // Al centro, no al borde: pegada arriba, la tarjeta anterior queda debajo de la banda fija
          // y el chequeo de toque la ve encimada con el botón de menú (no se puede tocar ahí).
          await cardEl.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await settle(p);
          await check(p, label, { tap: phone });
          const [sw, cw] = await cardEl.evaluate((el) => [el.scrollWidth, el.clientWidth]);
          expect(sw, label).toBeLessThanOrEqual(cw + 1);
          if (SHOTS) await cardEl.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });

          await p.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
          const pn = p.getByTestId('record-layout-panel').filter({ visible: true });
          await expect(async () => {
            await pn.locator('#record-layout-entity').selectOption('companies');
            await pn.locator('#record-layout-entity').selectOption('deals');
            await expect(pn.getByTestId(`record-layout-ccard-app-${card.id}`)).toBeVisible({ timeout: 2_000 });
          }).toPass({ timeout: 90_000 });
          const editor = pn.getByTestId(`record-layout-ccard-${card.id}`);
          await editor.scrollIntoViewIfNeeded();
          await settle(p);
          await check(p, `${label} settings`, { tap: phone });
          const [esw, ecw] = await editor.evaluate((el) => [el.scrollWidth, el.clientWidth]);
          expect(esw, `${label} settings`).toBeLessThanOrEqual(ecw + 1);
          if (SHOTS) await editor.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}-settings.png` });
          await c.close();
        }
      }
    }
  } finally {
    await new Promise((done) => server.close(done));
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
