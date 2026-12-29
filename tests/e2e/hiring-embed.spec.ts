import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Hiring: la lista de puestos para embeber en el sitio de la empresa (lib/hiring/embed.ts). Con la página de empleos
 * publicada, Ajustes muestra el snippet con Copiar; pegado en otro sitio, dibuja los puestos publicados con links a
 * cada aviso, y no muestra los confidenciales. Ajustes se ve bien claro a 1280 y oscuro a 390, sin scroll de costado.
 */

test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

type Job = { job: { id: string; slug: string } };

async function publishedJob(request: APIRequestContext, data: Record<string, unknown>): Promise<Job['job']> {
  const res = await request.post('/api/hiring/jobs', { data: { description: 'What you will do.', ...data } });
  expect(res.ok(), await res.text()).toBe(true);
  const { job } = (await res.json()) as Job;
  const pub = await request.patch(`/api/hiring/jobs/${job.id}`, { data: { status: 'published' } });
  expect(pub.ok(), await pub.text()).toBe(true);
  return job;
}

async function publishCareers(request: APIRequestContext): Promise<string> {
  expect((await request.put('/api/hiring/settings', { data: { published: true } })).ok()).toBe(true);
  return ((await (await request.get('/api/hiring/settings')).json()) as { settings: { handle: string } }).settings.handle;
}

/** Un sitio cualquiera en 127.0.0.1 que sirve una sola página. */
async function customerSite(html: string): Promise<{ url: string; close: () => Promise<void> }> {
  const server: Server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

test('Hiring: el snippet de Ajustes, pegado en otro sitio, lista los puestos publicados', async ({ page, request, context, baseURL }) => {
  test.setTimeout(150_000);
  const handle = await publishCareers(request);
  const dept = `Embed dept ${uid()}`;
  const job = await publishedJob(request, { title: `Embed role ${uid()}`, department: dept, location: 'Lisbon', workplace: 'hybrid' });
  const secret = await publishedJob(request, { title: `Embed secret ${uid()}`, department: dept, confidential: true });

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/hiring/settings', { waitUntil: 'networkidle' });
  const code = page.getByTestId('hiring-embed-code');
  await expect(code).toBeVisible();
  const snippet = await code.inputValue();
  expect(snippet).toContain(`${baseURL}/careers/${handle}/embed.js`);
  await page.getByTestId('hiring-embed-copy').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(snippet);

  // El script responde como JavaScript, cacheable y cargable desde otro origen.
  const js = await request.get(`/careers/${handle}/embed.js`);
  expect(js.status()).toBe(200);
  expect(js.headers()['content-type']).toContain('javascript');
  expect(js.headers()['cross-origin-resource-policy']).toBe('cross-origin');
  expect((await request.get('/careers/no-such-handle-zz/embed.js')).status()).toBe(404);

  // Otro sitio con el snippet pegado tal cual: un servidor de verdad en 127.0.0.1, otro origen. (Una página de
  // page.route cuenta como sitio público y Chrome no la deja cargar scripts de loopback: Private Network Access.)
  const site = await customerSite(`<!doctype html><html><head><title>Acme</title></head><body><h1>Careers</h1>${snippet}</body></html>`);
  try {
    await page.goto(`${site.url}/careers`);
    const link = page.locator(`#zerosoft-jobs a[href="${baseURL}/careers/${handle}/${job.slug}"]`);
    await expect(link).toBeVisible();
    await expect(page.locator(`#zerosoft-jobs a[href="${baseURL}/careers/${handle}/${secret.slug}"]`)).toHaveCount(0);
    await expect(page.locator('#zerosoft-jobs .zs-jobs-group-title').filter({ hasText: dept })).toHaveCount(1);

    // El link lleva al aviso en la página de empleos.
    await link.click();
    await page.waitForURL(`${baseURL}/careers/${handle}/${job.slug}`);
  } finally {
    await site.close();
  }
});

test('Hiring: el snippet en Ajustes, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(120_000);
  await publishCareers(request);
  for (const [theme, width] of [
    ['light', 1280],
    ['dark', 390],
  ] as const) {
    const context = await browser.newContext({ baseURL });
    await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/hiring/settings', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const embed = page.getByTestId('hiring-embed');
    await expect(embed).toBeVisible();
    const copy = await page.getByTestId('hiring-embed-copy').boundingBox();
    expect(copy!.x + copy!.width).toBeLessThanOrEqual(width);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await info.attach(`hiring-embed-${theme}-${width}`, { body: await embed.screenshot(), contentType: 'image/png' });
    expect(errors).toEqual([]);
    await context.close();
  }
});
