import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * El campo de búsqueda de la lista de chats, en Lines y en Inbox: en la computadora lleva el atajo "/" (la tecla que
 * lo enfoca); en el teléfono (pantalla táctil, sin teclado) no, como el "Buscar" de WhatsApp. Por id y data-tour; el
 * placeholder se mira solo por el "/".
 */

test.describe.configure({ timeout: 240_000 });

const FIRST_MS = 90_000;

// Con un número de Lines y el WhatsApp de Inbox conectados (los falsos): la lista con su búsqueda, no la bienvenida.
async function connect(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Hint ${Math.random().toString(36).slice(2, 8)}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
}

const apps: Array<{ name: string; path: string; field: (page: Page) => Locator }> = [
  { name: 'Lines', path: '/en/app/lines/inbox', field: (page) => page.locator('[data-tour="lines-search"] input[type="search"]') },
  { name: 'Inbox', path: '/en/app/inbox', field: (page) => page.locator('#ib-search') },
];

async function openPage(browser: Browser, baseURL: string, touch: boolean) {
  const context = await browser.newContext({
    baseURL,
    viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    hasTouch: touch,
    isMobile: touch,
  });
  return { context, page: await context.newPage() };
}

for (const app of apps) {
  test(`${app.name}: el atajo "/" en la búsqueda solo con teclado`, async ({ browser, baseURL, request }) => {
    await connect(request);
    // Computadora: con el atajo.
    const desk = await openPage(browser, baseURL!, false);
    await desk.page.goto(app.path, { waitUntil: 'domcontentloaded' });
    const deskField = app.field(desk.page);
    await expect(deskField).toBeVisible({ timeout: FIRST_MS });
    await expect(deskField).toHaveAttribute('placeholder', /\(\/\)/);
    await desk.context.close();

    // Teléfono: un placeholder sin el atajo, y nada de scroll de costado.
    const phone = await openPage(browser, baseURL!, true);
    await phone.page.goto(app.path, { waitUntil: 'domcontentloaded' });
    const field = app.field(phone.page);
    await expect(field).toBeVisible({ timeout: FIRST_MS });
    await expect(field).toHaveAttribute('placeholder', /\S/);
    await expect(field).not.toHaveAttribute('placeholder', /\//);
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await phone.context.close();
  });
}
