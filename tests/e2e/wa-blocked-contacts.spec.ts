import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { openLine } from './helpers/lines-numbers';

/**
 * Los contactos bloqueados, como Ajustes › Privacidad › Contactos bloqueados de WhatsApp Web
 * (components/groups/wa/WaBlockedDialog.tsx): la lista vacía, "Agregar" busca chats 1:1, Esc en la búsqueda vuelve
 * a la lista sin cerrar el diálogo, bloquear lo suma, desbloquear lo saca y Esc cierra. Y el diálogo en los cinco
 * aspectos, claro y oscuro, a 1280 y 390, con un nombre largo, sin scroll de costado. Proveedor falso (nada sale a
 * WhatsApp); por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots). Nombres y números inventados.
 */

test.describe.configure({ timeout: 480_000 });

ownWorkspace('wa-blocked');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

function message(chatId: string, name: string) {
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: name,
    chatName: name,
    providerMessageId: `e2e-${uid()}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
  };
}

/** Una línea falsa conectada con dos chats 1:1. Devuelve la línea y el id de cada chat. */
async function linesLine(request: APIRequestContext, names: [string, string]): Promise<{ line: string; chats: [string, string] }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Blocked ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const events = names.map((n) => message(`${phone()}@s.whatsapp.net`, n));
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events } })).ok()).toBe(true);
  const chats = await Promise.all(
    names.map(async (n) => {
      const r = (await (await request.get(`/api/groups/blocked?number=${id}&candidates=1&q=${encodeURIComponent(n)}`)).json()) as { candidates: Array<{ id: string }> };
      expect(r.candidates).toHaveLength(1);
      return r.candidates[0].id;
    }),
  );
  return { line: id, chats: chats as [string, string] };
}

async function openBlocked(page: Page, line: string): Promise<Locator> {
  await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
  const row = page.locator(`[data-number-id="${line}"]`);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await openLine(row);
  await row.getByTestId('line-blocked-btn').click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('wa-blocked') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-blocked-add')).toBeVisible({ timeout: 60_000 });
  return dialog;
}

test('Lines: blocked contacts list, add from a search, unblock', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const names: [string, string] = [`Ana ${tag}`, `Beto ${tag}`];
  const { line, chats } = await linesLine(request, names);
  await page.setViewportSize({ width: 1280, height: 900 });

  const dialog = await openBlocked(page, line);
  await expect(dialog.getByTestId('wa-blocked-empty')).toBeVisible();

  // Agregar: la búsqueda toma el foco; Esc vuelve a la lista con el diálogo abierto y el foco en Agregar.
  await dialog.getByTestId('wa-blocked-add').click();
  const search = dialog.getByTestId('wa-blocked-search');
  await expect(search).toBeFocused();
  await expect(dialog.getByTestId('wa-blocked-candidate')).toHaveCount(2, { timeout: 15_000 });
  await search.press('Escape');
  await expect(search).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-blocked-add')).toBeFocused();

  // Buscar por nombre deja uno; bloquearlo lo pasa a la lista.
  await dialog.getByTestId('wa-blocked-add').click();
  await search.fill(names[0]);
  const candidate = dialog.locator(`[data-testid="wa-blocked-candidate"][data-chat-id="${chats[0]}"]`);
  await expect(candidate).toBeVisible({ timeout: 15_000 });
  await expect(dialog.getByTestId('wa-blocked-candidate')).toHaveCount(1);
  const blocked = page.waitForResponse((r) => r.url().includes('/api/groups/blocked') && r.request().method() === 'POST');
  await candidate.getByTestId('wa-blocked-block').click();
  expect((await blocked).ok()).toBe(true);
  const item = dialog.locator(`[data-testid="wa-blocked-item"][data-chat-id="${chats[0]}"]`);
  await expect(item).toBeVisible();
  await expect(dialog.getByTestId('wa-blocked-empty')).toHaveCount(0);
  await expect(dialog.getByTestId('wa-blocked-add')).toBeFocused();

  // Al abrir de nuevo, viene del servidor; el chat de Ana dice bloqueado.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const again = await openBlocked(page, line);
  await expect(again.locator(`[data-testid="wa-blocked-item"][data-chat-id="${chats[0]}"]`)).toBeVisible({ timeout: 15_000 });
  expect(((await (await request.get(`/api/groups/chats/${chats[0]}`)).json()) as { blocked?: boolean }).blocked).toBe(true);

  // Desbloquear lo saca de la lista.
  await again.locator(`[data-testid="wa-blocked-item"][data-chat-id="${chats[0]}"]`).getByTestId('wa-blocked-unblock').click();
  await expect(again.getByTestId('wa-blocked-empty')).toBeVisible({ timeout: 15_000 });
  expect(((await (await request.get(`/api/groups/chats/${chats[0]}`)).json()) as { blocked?: boolean }).blocked).toBeFalsy();
  await again.getByTestId('wa-blocked-close').click();
  await expect(again).toBeHidden();
  expect(errors).toEqual([]);
});

test('the blocked contacts dialog: five looks, light and dark, 1280 and 390, long name', async ({ page, request, baseURL }) => {
  const long = `Supercalifragilistic${'W'.repeat(40)} ${uid()}`;
  const { line, chats } = await linesLine(request, [long, `Beto ${uid()}`]);
  expect((await request.post(`/api/groups/blocked?number=${line}`, { data: { chatId: chats[0], block: true } })).ok()).toBe(true);
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        const dialog = await openBlocked(page, line);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const item = dialog.locator(`[data-testid="wa-blocked-item"][data-chat-id="${chats[0]}"]`);
        await expect(item).toBeVisible({ timeout: 15_000 });
        // El diálogo entero a la vista y el botón de la fila dentro de él, aunque el nombre sea largo.
        const box = (await dialog.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        const btn = (await item.getByTestId('wa-blocked-unblock').boundingBox())!;
        expect(btn.x + btn.width).toBeLessThanOrEqual(box.x + box.width);
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/wa-blocked-lines-${look}-${theme}-${width}.png`, animations: 'disabled' });
        // La búsqueda de Agregar también entra en el ancho.
        await dialog.getByTestId('wa-blocked-add').click();
        await expect(dialog.getByTestId('wa-blocked-candidate')).toHaveCount(1, { timeout: 15_000 });
        const block = (await dialog.getByTestId('wa-blocked-block').boundingBox())!;
        expect(block.x + block.width).toBeLessThanOrEqual(box.x + box.width);
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/wa-blocked-lines-add-${look}-${theme}-${width}.png`, animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(dialog.getByTestId('wa-blocked-search')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
