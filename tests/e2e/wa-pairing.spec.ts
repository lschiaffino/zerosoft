import { expect, test, type Page, type Route } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Vincular con el número de teléfono en vez del QR, en Lines (Ajustes › Líneas › Conectar) y en Inbox (Ajustes ›
 * WhatsApp › Vincular), a 1280 y a 390: "Vincular con el número de teléfono" abre el campo, un número corto se
 * marca sin pedir nada, el código sale en dos grupos de cuatro con los pasos, y cuando el teléfono lo acepta el
 * diálogo pasa a vinculado. El WhatsApp falso se vincula solo al segundo y medio: mientras se prueba el campo, las
 * consultas de estado devuelven el QR (page.route); el pedido del código va al servidor de verdad. Sin scroll de
 * costado. Por testid; teléfonos inventados.
 */

test.describe.configure({ timeout: 240_000 });

ownWorkspace('wa-pairing');
const uid = () => Math.random().toString(36).slice(2, 8);
const QR = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
const PHONE = '+54 9 11 5555 0123';

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Pide el código desde el diálogo abierto y revisa lo que se ve. */
async function pair(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('wa-pair-open').click();
  const phone = dialog.getByTestId('wa-pair-phone');
  await expect(phone).toBeFocused();
  // Sin un form adentro de otro: el diálogo de Lines es un form y "Pedir código" mandaba el de afuera.
  expect(await dialog.locator('form form').count()).toBe(0);
  // Un número sin código de país no se manda.
  await phone.fill('1234');
  await dialog.getByTestId('wa-pair-get').click();
  await expect(dialog.getByTestId('wa-pair-error')).toBeVisible();
  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await phone.fill(PHONE);
  await phone.press('Enter');
  const code = dialog.getByTestId('wa-pair-code');
  await expect(code).toHaveText(/^[A-Z]{4}-[A-Z]{4}$/);
  await expect(dialog.getByTestId('wa-pair-error')).toHaveCount(0);
  await expect(dialog.locator('.wa-pair-steps li')).toHaveCount(3);
  // El código entra entero en el diálogo, también en el teléfono.
  const fits = await code.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const d = (el.closest('dialog, [role="dialog"]') as HTMLElement).getBoundingClientRect();
    return box.left >= d.left - 1 && box.right <= d.right + 1 && el.scrollWidth <= el.clientWidth + 1;
  });
  expect(fits).toBe(true);
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`Lines: vincular una línea con el número de teléfono (${width})`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
    const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Código ${uid()}` } });
    expect(created.ok(), await created.text()).toBe(true);
    const { id } = (await created.json()) as { id: string };
    const url = `**/api/groups/numbers/${id}/connect`;
    // Conectar y consultar: el servidor de verdad, pero el estado que llega es el QR hasta que haya código.
    const holdQr = async (route: Route) => {
      const body = route.request().postDataJSON() as { action?: string } | null;
      if (body?.action === 'pair') return route.continue();
      const res = await route.fetch();
      if (!res.ok()) return route.fulfill({ response: res });
      return route.fulfill({ response: res, json: { status: 'qr', qr: QR } });
    };
    await page.route(url, holdQr);
    await page.goto(`/en/app/lines/settings?tab=numbers&reconnect=${id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('dialog').getByTestId('wa-pair-open')).toBeVisible({ timeout: 45_000 });
    await pair(page);
    // El teléfono acepta el código: el diálogo pasa a vinculado.
    await page.unroute(url, holdQr);
    await expect(page.getByRole('dialog').locator('.gr-banner.is-ok')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('dialog').getByTestId('wa-pair')).toHaveCount(0);
  });

  test(`Inbox: vincular WhatsApp con el número de teléfono (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 860 });
    const ip = waLinkIp().headers;
    const holdQr = async (route: Route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get('pair') === '1') return route.continue({ headers: { ...route.request().headers(), ...ip } });
      const res = await route.fetch({ headers: { ...route.request().headers(), ...ip } });
      if (!res.ok()) return route.fulfill({ response: res });
      const data = (await res.json()) as Record<string, unknown>;
      return route.fulfill({ response: res, json: { ...data, state: { status: 'qr', qr: QR } } });
    };
    await page.route('**/api/inbox/whatsapp**', holdQr);
    await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('inbox-wa-card').first()).toBeVisible({ timeout: 45_000 });
    // La primera vez, vincular; con un número ya vinculado (la otra prueba de este archivo), uno más.
    const link = page.getByTestId('inbox-wa-link');
    await ((await link.count()) ? link.first() : page.getByTestId('inbox-wa-add').first()).click();
    await expect(page.getByRole('dialog').getByTestId('wa-pair-open')).toBeVisible({ timeout: 45_000 });
    await pair(page);
    await page.unroute('**/api/inbox/whatsapp**', holdQr);
    // La primera vinculación: aparece la cuenta y el diálogo sigue abierto con "Vinculado" (antes la tarjeta se
    // desmontaba y el diálogo se cerraba solo).
    await expect(page.getByRole('dialog').locator('.ib-ok')).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('inbox-wa-card').first().getByTestId('inbox-wa-unlink')).toBeVisible();
  });
}
