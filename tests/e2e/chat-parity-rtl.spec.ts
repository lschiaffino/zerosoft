import { expect, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

test.use({
  launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'] },
});

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

const widget = (request: APIRequestContext) => ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name: `RTL ${uid()}` } }));

async function host(page: Page, baseURL: string, widgetId: string, lang: string) {
  await page.route('http://localhost:3799/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="${lang}"><head><title>Site</title></head><body><h1>Site</h1><script src="${baseURL}/api/chat/widget.js?id=${widgetId}"></script></body></html>`,
    }),
  );
  await page.goto('http://localhost:3799/home');
}

const noScroll = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1);

for (const width of [1280, 390]) {
  test(`messenger en árabe: se da vuelta de derecha a izquierda (${width})`, async ({ page, request, baseURL }) => {
    await page.setViewportSize({ width, height: 800 });
    const w = await widget(request);
    await host(page, baseURL!, w.id, 'ar');
    const root = page.locator('#zs-chat-root');
    await expect(root).toHaveAttribute('dir', 'rtl');
    await expect(root).toHaveAttribute('lang', 'ar');
    await page.locator('#zs-chat-btn').click();
    const box = page.locator('#zs-chat-box');
    await expect(box).toBeVisible();
    const input = box.getByRole('textbox').last();
    await input.fill('Order 42');
    const sent = page.waitForResponse((r) => r.url().includes('/api/chat/messages') && r.request().method() === 'POST');
    await input.press('Enter');
    expect((await sent).ok()).toBe(true);
    // El mensaje del visitante queda del lado izquierdo de la ventana, como en un chat en árabe.
    const mine = box.locator('p[dir="auto"]').last();
    await expect(mine).toBeVisible();
    const b = (await box.boundingBox())!;
    const m = (await mine.boundingBox())!;
    expect(m.x - b.x).toBeLessThan(b.x + b.width - (m.x + m.width));
    expect(await noScroll(page)).toBe(true);
  });
}

test('messenger en una página en inglés sigue de izquierda a derecha', async ({ page, request, baseURL }) => {
  const w = await widget(request);
  await host(page, baseURL!, w.id, 'en');
  await expect(page.locator('#zs-chat-root')).toHaveAttribute('dir', 'ltr');
});

test('el widget se puede fijar en hebreo desde la configuración', async ({ page, request, baseURL }) => {
  const w = await widget(request);
  await page.goto(`/en/app/chat/widgets/${w.id}`);
  const select = page.getByTestId('chat-widget-locale');
  await expect(select.locator('option[value="he"]')).toHaveCount(1);
  const saved = page.waitForResponse((r) => r.url().includes(`/api/chat/widgets/${w.id}`) && r.request().method() === 'PATCH');
  await select.selectOption('he');
  await select.locator('xpath=ancestor::form[1]').locator('button[type="submit"]').click();
  expect((await saved).ok()).toBe(true);
  const ctx = await page.context().browser()!.newContext();
  const visitor = await ctx.newPage();
  await host(visitor, baseURL!, w.id, 'en');
  await expect(visitor.locator('#zs-chat-root')).toHaveAttribute('lang', 'he');
  await expect(visitor.locator('#zs-chat-root')).toHaveAttribute('dir', 'rtl');
  await ctx.close();
});
