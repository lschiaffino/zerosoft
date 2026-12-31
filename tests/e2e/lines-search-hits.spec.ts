import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines: la búsqueda de la bandeja muestra cada mensaje que coincide (antes, uno por chat) y elegir uno abre el chat
 * en ese mensaje, aunque sea más viejo que lo cargado, como en WhatsApp Web. Con el WhatsApp falso (GROUPS_FAKE=1);
 * nombres, números y textos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;

test.describe.configure({ timeout: 240_000 });

// Un workspace propio: la prueba de los aspectos cambia el aspecto de la cuenta, y la búsqueda cuenta filas.
ownWorkspace('lines-search-hits');

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function fakeNumber(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Busca ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(info.webhookUrl).pathname;
}

/** Un chat largo con la palabra en un mensaje viejo y en uno reciente, y otro chat con la palabra una vez. */
async function seed(request: APIRequestContext, word: string) {
  const hook = await fakeNumber(request);
  const tag = uid();
  const [long, other] = [`Tina${tag}`, `Ulises${tag}`];
  const [p1, p2] = [phone(), phone()];
  const TOTAL = 260;
  const start = Date.now() - TOTAL * 60_000;
  const events = Array.from({ length: TOTAL }, (_, i) => ({
    type: 'message',
    chatId: `${p1}@s.whatsapp.net`,
    isGroup: false,
    fromMe: i % 5 === 4,
    senderPhone: p1,
    senderName: long,
    providerMessageId: `sh-${tag}-${i}`,
    body: i === 3 ? `el viejo ${word} de enero` : i === TOTAL - 4 ? `el reciente ${word} de hoy` : `mensaje ${i}`,
    timestamp: new Date(start + i * 60_000).toISOString(),
  }));
  for (let i = 0; i < events.length; i += 60) {
    const res = await request.post(hook, { data: { events: events.slice(i, i + 60) } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  const res = await request.post(hook, {
    data: { events: [{ type: 'message', chatId: `${p2}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p2, senderName: other, providerMessageId: `sh-${tag}-o`, body: `mandame el ${word}`, timestamp: new Date(start - 3600_000).toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return { long, other };
}

async function search(page: Page, word: string) {
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill(word);
}

test('buscar muestra cada mensaje que coincide y abre el chat en el que se elige', async ({ page, request }) => {
  const errors = watchErrors(page);
  const word = `zafiro${uid()}`;
  const { long, other } = await seed(request, word);
  await search(page, word);

  // Los dos chats, cada uno con su mensaje más nuevo; debajo del largo, su otro mensaje (el viejo).
  const rows = page.locator('.gr-row');
  await expect(rows).toHaveCount(2, { timeout: OPEN_MS });
  await expect(page.locator('.gr-row', { hasText: long })).toContainText(`el reciente ${word} de hoy`);
  await expect(page.locator('.gr-row', { hasText: other })).toContainText(`mandame el ${word}`);
  const hit = page.getByTestId('lines-search-hit');
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText(`el viejo ${word} de enero`);
  // Lo encontrado va marcado.
  await expect(hit.locator('b')).toHaveText(word);

  // El mensaje viejo (más de 250 mensajes atrás, fuera de lo que carga el chat al abrir): el chat abre en él.
  await hit.click();
  await expect(page.getByRole('heading', { level: 2, name: long })).toBeVisible({ timeout: OPEN_MS });
  const target = page.locator('.gr-msg.is-target');
  await expect(target).toContainText(`el viejo ${word} de enero`, { timeout: OPEN_MS });
  await expect(target).toBeInViewport();
  await expect(page).toHaveURL(/#m-/);

  // Con ese chat ya abierto, la fila del chat (el más nuevo que coincide) lleva a ese otro mensaje sin recargar.
  await page.locator('.gr-row', { hasText: long }).click();
  await expect(page.locator('.gr-msg.is-target')).toContainText(`el reciente ${word} de hoy`, { timeout: OPEN_MS });
  await expect(page.locator('.gr-msg.is-target')).toBeInViewport();

  // Y de vuelta al viejo, que ya quedó cargado.
  await hit.click();
  await expect(page.locator('.gr-msg.is-target')).toContainText(`el viejo ${word} de enero`, { timeout: OPEN_MS });
  expect(errors).toEqual([]);
});

test('en el teléfono: los mensajes encontrados entran sin scroll lateral y abren el chat en el mensaje', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const word = `topacio${uid()}`;
  const { long } = await seed(request, word);
  await search(page, word);
  const hit = page.getByTestId('lines-search-hit');
  await expect(hit).toContainText(`el viejo ${word} de enero`, { timeout: OPEN_MS });
  // El toque entra cómodo y nada se sale de la pantalla.
  const box = (await hit.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await hit.click();
  await expect(page.getByRole('heading', { level: 2, name: long })).toBeVisible({ timeout: OPEN_MS });
  await expect(page.locator('.gr-msg.is-target')).toContainText(`el viejo ${word} de enero`, { timeout: OPEN_MS });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('en los cinco aspectos, claro y oscuro: las filas de mensajes encontrados se leen', async ({ page, request, context, baseURL }) => {
  const word = `onix${uid()}`;
  await seed(request, word);
  const url = baseURL ?? 'http://localhost:3210';
  for (const [i, look] of (['current', 'lines', 'classic', 'liquid', 'retro'] as const).entries()) {
    const theme = i % 2 === 0 ? 'dark' : 'light';
    await test.step(`${look}/${theme}`, async () => {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await context.addCookies([{ name: 'zs_theme', value: theme, url }]);
      await search(page, word);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const hit = page.getByTestId('lines-search-hit');
      await expect(hit).toContainText(`el viejo ${word} de enero`, { timeout: OPEN_MS });
      // El texto y lo marcado no quedan del color del fondo.
      const colors = await hit.evaluate((el) => {
        const text = getComputedStyle(el.querySelector('.gr-hit-text')!).color;
        const mark = getComputedStyle(el.querySelector('.gr-hit-text b')!).color;
        let bg = 'rgba(0, 0, 0, 0)';
        for (let n: Element | null = el; n && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
        return { text, mark, bg };
      });
      expect(colors.text).not.toBe(colors.bg);
      expect(colors.mark).not.toBe(colors.bg);
    });
  }
});
