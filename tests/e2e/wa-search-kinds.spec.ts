import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Buscar por tipo (components/groups/wa/SearchKinds.tsx), como los filtros del buscador de WhatsApp: al buscar en la
 * lista de chats aparecen Fotos, Videos, Links, Audio y Documentos; uno muestra eso de todos los chats en lugar de la
 * lista y un clic abre el chat en ese mensaje. En Lines y en Inbox, con el WhatsApp falso. Nombres, números y textos
 * inventados; los elementos se buscan por rol y data-testid.
 */

test.describe.configure({ timeout: 300_000 });

// Una cuenta propia (la prueba de los aspectos cambia el aspecto de la cuenta, y el Inbox es de la persona).
const email = ownWorkspace('wa-search-kinds');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** Los mensajes de cada tipo, con `tag` en el texto o en el nombre del archivo. */
function events(tag: string) {
  const p = phone();
  const chatId = `${p}@s.whatsapp.net`;
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: p, senderName: `Kinds ${tag}` };
  const now = Date.now();
  const media = (id: string, type: string, name: string, kind: string) => ({ url: '', type, name, fetchRef: { providerMessageId: id, chatId, fromMe: false }, info: { kind } });
  return [
    { ...base, providerMessageId: `k-${tag}-1`, body: `foto ${tag}`, media: media(`k-${tag}-1`, 'image/png', '', 'image'), timestamp: new Date(now - 40_000).toISOString() },
    { ...base, providerMessageId: `k-${tag}-2`, body: '', media: media(`k-${tag}-2`, 'application/pdf', `informe-${tag}.pdf`, 'document'), timestamp: new Date(now - 30_000).toISOString() },
    { ...base, providerMessageId: `k-${tag}-3`, body: `mirá https://example.test/${tag}`, timestamp: new Date(now - 20_000).toISOString() },
    { ...base, providerMessageId: `k-${tag}-4`, body: `solo texto ${tag}`, timestamp: new Date(now - 10_000).toISOString() },
  ];
}

async function linesSeed(request: APIRequestContext, tag: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tipos ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events(tag) } });
  expect(res.ok(), await res.text()).toBe(true);
}

const linesSearch = (page: Page) => page.locator('[data-tour="lines-search"] input');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('Lines: los filtros aparecen al buscar, muestran cada tipo y abren el chat en el mensaje', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  await linesSeed(request, tag);
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });

  // Sin buscar no están; con el foco en el buscador, sí.
  const chips = page.getByTestId('search-kinds');
  await expect(chips).toHaveCount(0);
  await linesSearch(page).focus();
  await expect(chips).toBeVisible();
  // Pasar con Tab del campo a un filtro no los esconde.
  await linesSearch(page).press('Tab');
  await expect(chips).toBeVisible();
  await expect(page.getByTestId('search-kind-photos')).toBeFocused();
  // Un clic afuera con el campo vacío los esconde.
  await page.locator('body').click({ position: { x: 1200, y: 800 } });
  await expect(chips).toHaveCount(0);

  await linesSearch(page).fill(tag);
  await expect(chips).toBeVisible();
  // Documentos: solo el del chat, con su nombre.
  await page.getByTestId('search-kind-docs').click();
  await expect(page.getByTestId('search-kind-docs')).toHaveAttribute('aria-pressed', 'true');
  const results = page.getByTestId('search-kind-results');
  await expect(results).toHaveAttribute('data-kind', 'docs');
  await expect(results.getByTestId('search-kind-item')).toHaveCount(1, { timeout: OPEN_MS });
  await expect(results.getByTestId('search-kind-item')).toContainText(`informe-${tag}.pdf`);
  // La lista de chats no está mientras se ven los resultados.
  await expect(page.locator('[data-tour="lines-chat-list"]')).toHaveCount(0);

  // Esc vuelve a los chats y deja lo escrito.
  await results.getByTestId('search-kind-item').focus();
  await page.keyboard.press('Escape');
  await expect(results).toHaveCount(0);
  await expect(linesSearch(page)).toHaveValue(tag);
  await expect(page.getByTestId('search-kind-docs')).toHaveAttribute('aria-pressed', 'false');

  // Fotos y links; elegir el mismo filtro otra vez lo saca.
  await page.getByTestId('search-kind-photos').click();
  await expect(results.getByTestId('search-kind-item')).toHaveCount(1, { timeout: OPEN_MS });
  await page.getByTestId('search-kind-photos').click();
  await expect(results).toHaveCount(0);
  await page.getByTestId('search-kind-links').click();
  const link = results.getByTestId('search-kind-item');
  await expect(link).toHaveCount(1, { timeout: OPEN_MS });
  await expect(link).toContainText(`example.test/${tag}`);
  // Un tipo sin nada: el aviso vacío.
  await page.getByTestId('search-kind-videos').click();
  await expect(page.getByTestId('search-kind-empty')).toBeVisible({ timeout: OPEN_MS });

  // El link abre su chat en ese mensaje.
  await page.getByTestId('search-kind-links').click();
  await link.click();
  await expect(page.locator('.gr-msg.is-target')).toContainText(`example.test/${tag}`, { timeout: OPEN_MS });
  await expect(page).toHaveURL(/#m-/);
  // La flecha vuelve a los chats.
  await page.getByTestId('search-kind-back').click();
  await expect(results).toHaveCount(0);
  await expect(page.locator('[data-tour="lines-chat-list"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Lines en el teléfono y en los cinco aspectos: los filtros entran sin scroll lateral y los resultados se leen', async ({ page, request, context, baseURL }) => {
  const tag = uid();
  await linesSeed(request, tag);
  const url = baseURL ?? 'http://localhost:3210';
  for (const [i, look] of (['current', 'lines', 'classic', 'liquid', 'retro'] as const).entries()) {
    const theme = i % 2 === 0 ? 'dark' : 'light';
    const width = i % 2 === 0 ? 390 : 1280;
    await test.step(`${look}/${theme}/${width}`, async () => {
      await switchLook(page, look);
      await context.addCookies([{ name: 'zs_theme', value: theme, url }]);
      await page.setViewportSize({ width, height: 820 });
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await linesSearch(page).fill(tag);
      await page.getByTestId('search-kind-docs').click();
      const item = page.getByTestId('search-kind-item');
      await expect(item).toHaveCount(1, { timeout: OPEN_MS });
      expect(await noSideScroll(page)).toBe(true);
      // El nombre no queda del color del fondo, y el toque entra cómodo en el teléfono.
      const c = await item.evaluate((el) => {
        const name = getComputedStyle(el.querySelector('.wa-kind-name')!).color;
        let bg = 'rgba(0, 0, 0, 0)';
        for (let n: Element | null = el; n && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
        return { name, bg };
      });
      expect(c.name).not.toBe(c.bg);
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await page.getByTestId('search-kind-back').click();
      await expect(page.getByTestId('search-kind-results')).toHaveCount(0);
    });
  }
  await switchLook(page, 'current');
});

async function linkInbox(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (
      await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })
    ).rows as unknown as Array<Record<string, unknown>>;
    return { id: String(row.id), secret: String(row.webhook_secret) };
  } finally {
    db.close();
  }
}

test.describe('Inbox', () => {
  test('Inbox: los mismos filtros, con lo escrito como filtro, en la computadora y en el teléfono', async ({ page, request }) => {
    const errors = watchErrors(page);
    const acc = await linkInbox(request);
    const tag = uid();
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, { data: { events: events(tag) } });
    expect(res.ok(), await res.text()).toBe(true);

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 820 });
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      const field = page.locator('#ib-search');
      await expect(page.getByTestId('search-kinds')).toHaveCount(0);
      await field.fill(tag);
      await expect(page.getByTestId('search-kinds')).toBeVisible();
      // Tab desde el campo llega al primer filtro sin esconder la fila.
      await field.press('Tab');
      await expect(page.getByTestId('search-kind-photos')).toBeFocused();
      await page.getByTestId('search-kind-docs').click();
      const results = page.getByTestId('search-kind-results');
      await expect(results.getByTestId('search-kind-item')).toHaveCount(1, { timeout: OPEN_MS });
      await expect(results.getByTestId('search-kind-item')).toContainText(`informe-${tag}.pdf`);
      expect(await noSideScroll(page)).toBe(true);
      // Esc vuelve a los chats sin borrar lo escrito.
      await field.focus();
      await page.keyboard.press('Escape');
      await expect(results).toHaveCount(0);
      await expect(field).toHaveValue(tag);
      // Links: un clic abre el chat. El campo pasa lo escrito a la búsqueda después de una pausa: si la
      // primera tanda salió sin el texto, al llegar este la lista se vacía y se vuelve a pedir, y un clic en
      // ese momento no cae en nada. Se espera la tanda con lo escrito, como la ve quien busca.
      const withText = page.waitForResponse((r) => {
        const u = new URL(r.url());
        const sq = u.searchParams.get('q') ?? '';
        return u.pathname === '/api/inbox/search' && sq.includes('has:link') && sq.includes(tag);
      });
      await page.getByTestId('search-kind-links').click();
      await withText;
      const link = results.getByTestId('search-kind-item');
      await expect(link).toHaveCount(1, { timeout: OPEN_MS });
      await link.click();
      await expect(page).toHaveURL(/[?&]t=/, { timeout: OPEN_MS });
    }
    expect(errors).toEqual([]);
  });
});
