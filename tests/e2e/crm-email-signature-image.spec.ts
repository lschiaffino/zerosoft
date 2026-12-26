import { expect as baseExpect, test, type Browser } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';

/**
 * CRM: imagen en la firma de email (un logo), como la de HubSpot. Se sube desde Ajustes › Integraciones, el editor
 * y el composer la muestran, y es de quien firma: nadie más la abre ni la puede poner en su firma.
 * Un workspace propio por test; nombres y direcciones inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** PNG de 1×1. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

type Personal = { signature: string; signatureFormat: 'text' | 'md' };
const SETTINGS = '/api/crm/email-settings/personal';
const IMAGE = '/api/crm/email-settings/personal/image';
const png = (name = 'logo.png') => ({ multipart: { file: { name, mimeType: 'image/png', buffer: PNG } } });

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-sigimg-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Sig image ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Img ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

/** ¿La imagen cargó de verdad (no el ícono de imagen rota)? */
const loaded = (el: Element) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0;

test('se agrega un logo a la firma, se guarda, el composer lo muestra y el email sale', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'add');
  const page = await ws.ctx.newPage();
  try {
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    const input = setting.getByTestId('crm-email-signature-input');
    await input.click();
    await input.pressSequentially('Rita Seller');
    const add = setting.getByTestId('crm-email-signature-image');
    await expect(add).toHaveText('Add image');
    const uploaded = page.waitForResponse((r) => r.url().endsWith(IMAGE) && r.request().method() === 'POST');
    await setting.getByTestId('crm-email-signature-image-input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
    expect((await uploaded).status()).toBe(201);
    const img = input.locator('img');
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate(loaded)).toBe(true);

    const patched = page.waitForResponse((r) => r.url().endsWith(SETTINGS) && r.request().method() === 'PATCH');
    await setting.getByTestId('crm-email-signature-save').click();
    expect((await patched).ok()).toBe(true);
    await expect(setting.locator('.saved-note')).toBeVisible();
    const saved = await ok<Personal>(ws.ctx.request.get(SETTINGS));
    expect(saved.signatureFormat).toBe('md');
    expect(saved.signature).toContain('Rita Seller');
    expect(saved.signature).toMatch(/!\[[^\]]*\]\(\/api\/files\/[\w-]+\/logo\.png\)/);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-email-signature-input').locator('img')).toHaveCount(1);

    // El composer muestra la firma con su logo, y el email sale. Lo registrado en la ficha queda sin la imagen.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const preview = form.getByTestId('timeline-email-signature-text');
    await expect(preview).toContainText('Rita Seller');
    await expect.poll(() => preview.locator('img').evaluate(loaded)).toBe(true);
    const subject = `With logo ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('See you on Monday.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await sent).status()).toBe(201);
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body).toContainText('Rita Seller');
    await expect(body.locator('img')).toHaveCount(0);
    await expect(body).not.toContainText('logo.png');

    // Con dos imágenes el botón se apaga (el tope de una firma).
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const again = page.waitForResponse((r) => r.url().endsWith(IMAGE) && r.request().method() === 'POST');
    await page.getByTestId('crm-email-signature-image-input').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
    expect((await again).status()).toBe(201);
    await expect(page.getByTestId('crm-email-signature-input').locator('img')).toHaveCount(2);
    await expect(page.getByTestId('crm-email-signature-image')).toBeDisabled();
  } finally {
    await ws.ctx.close();
  }
});

test('un archivo que no es imagen o que pesa de más se rechaza con su aviso', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'bad');
  const page = await ws.ctx.newPage();
  try {
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    const file = setting.getByTestId('crm-email-signature-image-input');
    await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') });
    await expect(setting.getByRole('alert')).toHaveText('Use a PNG, JPG, GIF or WebP image.');
    await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 10) });
    await expect(setting.getByRole('alert')).toHaveText('The image can weigh up to 1 MB.');
    await expect(setting.getByTestId('crm-email-signature-input').locator('img')).toHaveCount(0);

    // La API responde lo mismo aunque el navegador no lo frene.
    const txt = await ws.ctx.request.post(IMAGE, { multipart: { file: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') } } });
    expect(txt.status()).toBe(415);
    const svg = await ws.ctx.request.post(IMAGE, { multipart: { file: { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8') } } });
    expect(svg.status()).toBe(415);
    const big = await ws.ctx.request.post(IMAGE, { multipart: { file: { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 10) } } });
    expect(big.status()).toBe(413);
    expect((await ws.ctx.request.post(IMAGE, { multipart: { other: 'x' } })).status()).toBe(400);
  } finally {
    await ws.ctx.close();
  }
});

test('la imagen es de quien firma: ni una compañera, ni otro workspace, ni alguien sin sesión la abren o la usan', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'own');
  const other = await workspace(browser, baseURL!, 'out');
  const mate = await browser.newContext({ baseURL: baseURL! });
  const anon = await browser.newContext({ baseURL: baseURL! });
  const run = async (statement: string, args: string[]) => {
    const db = e2eDb();
    try {
      return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
  };
  try {
    const mine = await ok<{ url: string }>(ws.ctx.request.post(IMAGE, png()));
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: `Rita\n\n![logo](${mine.url})`, signatureFormat: 'md' } }));
    expect((await ws.ctx.request.get(mine.url)).status()).toBe(200);

    const mateEmail = `mate-${ws.tag}@crm-sigimg-e2e.test`;
    await ok(ws.ctx.request.post('/api/teams/invites', { data: { emails: [mateEmail], role: 'member' } }));
    const token = String((await run("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [mateEmail]))[0]?.token);
    await mate.addCookies([{ name: 'zs_e2e_as', value: mateEmail, url: baseURL! }]);
    await ok(mate.request.post('/api/teams/accept', { data: { token } }));

    // Nadie más la abre.
    expect((await mate.request.get(mine.url)).status()).toBe(404);
    expect((await other.ctx.request.get(mine.url)).status()).toBe(404);
    expect([401, 404]).toContain((await anon.request.get(mine.url)).status());

    // Y nadie más la puede poner en su firma: queda el texto, sin la imagen.
    for (const who of [mate.request, other.ctx.request]) {
      const saved = await ok<Personal>(who.patch(SETTINGS, { data: { signature: `Me\n\n![stolen](${mine.url})`, signatureFormat: 'md' } }));
      expect(saved.signature).not.toContain('/api/files/');
      expect(saved.signature).toContain('stolen');
    }
    // La firma de la compañera no tocó la mía ni mi imagen.
    expect((await ok<Personal>(ws.ctx.request.get(SETTINGS))).signature).toContain(mine.url);
    expect((await ws.ctx.request.get(mine.url)).status()).toBe(200);

    // Al sacarla de la firma, el archivo se borra.
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: 'Rita', signatureFormat: 'md' } }));
    expect((await ws.ctx.request.get(mine.url)).status()).toBe(404);
  } finally {
    await ws.ctx.close();
    await other.ctx.close();
    await mate.close();
    await anon.close();
  }
});

test('la firma con logo en los cinco aspectos a 390: sin scroll lateral, el botón mide 40px y la imagen no desborda', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    const mine = await ok<{ url: string }>(ws.ctx.request.post(IMAGE, png()));
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: `**Rita Seller**\nSales\n\n![logo](${mine.url})`, signatureFormat: 'md' } }));
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ws.ctx.request);
      await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const setting = page.getByTestId('crm-email-signature');
      await setting.scrollIntoViewIfNeeded();
      const img = setting.getByTestId('crm-email-signature-input').locator('img');
      await expect.poll(() => img.evaluate(loaded), `${look}: la imagen no carga`).toBe(true);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: Ajustes scrollea de costado`).toBeLessThanOrEqual(view.client);
      const ibox = (await img.boundingBox())!;
      expect(ibox.x + ibox.width, `${look}: la imagen se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      for (const id of ['crm-email-signature-image', 'crm-email-signature-save']) {
        const box = (await setting.getByTestId(id).boundingBox())!;
        expect(box.height, `${look}: ${id} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        expect(box.x + box.width, `${look}: ${id} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      }

      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      const preview = page.locator('form.tl-composer').getByTestId('timeline-email-signature-text');
      await expect.poll(() => preview.locator('img').evaluate(loaded), `${look}: el logo no carga en el composer`).toBe(true);
      const v2 = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(v2.scroll, `${look}: el composer scrollea de costado`).toBeLessThanOrEqual(v2.client);
      const pbox = (await preview.locator('img').boundingBox())!;
      expect(pbox.x + pbox.width, `${look}: el logo se sale por la derecha`).toBeLessThanOrEqual(v2.client + 1);
    }
  } finally {
    await ws.ctx.close();
  }
});
