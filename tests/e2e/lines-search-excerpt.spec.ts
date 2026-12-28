import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines: en un mensaje largo, la fila de la búsqueda muestra el tramo con lo encontrado aunque se busque sin tildes
 * ("credito" encuentra "crédito"). Antes el fragmento quedaba en el principio del mensaje y lo encontrado afuera.
 * 1280 claro y 390 oscuro, sin scroll de costado. WhatsApp falso; nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

ownWorkspace('lines-search-excerpt');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;
const filler = (n: number) => 'palabras de relleno '.repeat(n);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function seed(request: APIRequestContext, tag: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tramo ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = phone();
  const name = `Nora${tag}`;
  const events = [1, 2].map((i) => ({
    type: 'message',
    chatId: `${from}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: from,
    senderName: name,
    providerMessageId: `ex${i}-${tag}`,
    body: `${filler(8)}el crédito${tag} ${i === 1 ? 'viejo' : 'nuevo'} ${filler(4)}`,
    timestamp: new Date(Date.now() - (5 - i) * 60_000).toISOString(),
  }));
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
  return { numberId, name };
}

for (const size of [
  { name: '1280 light', width: 1280, height: 860, theme: 'light' },
  { name: '390 dark', width: 390, height: 844, theme: 'dark' },
] as const) {
  test(`buscar sin tildes muestra lo encontrado en un mensaje largo (${size.name})`, async ({ page, request, baseURL }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.context().addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL ?? 'http://localhost:3210' }]);
    const errors = watchErrors(page);
    const tag = uid();
    const { numberId, name } = await seed(request, tag);
    try {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill(`credito${tag}`);
      const row = page.locator('.gr-row', { hasText: name });
      await expect(row).toHaveCount(1, { timeout: OPEN_MS });
      await expect(row.locator('.gr-row-preview')).toContainText(`crédito${tag} nuevo`);
      await expect(row.locator('.gr-row-preview b')).toHaveText(`crédito${tag}`);
      const hit = page.getByTestId('lines-search-hit');
      await expect(hit).toContainText(`crédito${tag} viejo`);
      await expect(hit.locator('b')).toHaveText(`crédito${tag}`);
      if (size.width < 720) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: test.info().outputPath(`lines-excerpt-${size.width}-${size.theme}.png`) });
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
    }
  });
}
