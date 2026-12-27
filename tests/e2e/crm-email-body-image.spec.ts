import { expect as baseExpect, test, type Browser } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';

// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');

/**
 * CRM: imágenes dentro del cuerpo de un email, como en el composer de HubSpot. Se suben desde el composer de la ficha
 * (mismas reglas que la imagen de la firma), viajan dentro del email y quedan en el hilo. Cada imagen es del registro:
 * la abre solo quien lo ve. Un workspace propio por test; nombres y direcciones inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** PNG de 1×1. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const IMAGES = '/api/crm/emails/images';

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

const png = (recordType: string, recordId: string, name = 'capture.png') => ({
  multipart: { file: { name, mimeType: 'image/png', buffer: PNG }, recordType, recordId },
});

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  const email = `${label}-${tag}@crm-bodyimg-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Body image ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Img ${tag}`, email: contactEmail } }));
  return { ctx, tag, email, contact, contactEmail };
}

/** ¿La imagen cargó de verdad (no el ícono de imagen rota)? */
const loaded = (el: Element) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0;

test('se inserta una imagen en el cuerpo, el email sale con ella y queda en el hilo de la ficha', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'send');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const editor = form.getByRole('textbox', { name: 'Body' });
    await editor.click();
    await editor.pressSequentially('Here is the capture.');
    const uploaded = page.waitForResponse((r) => r.url().endsWith(IMAGES) && r.request().method() === 'POST');
    await form.getByTestId('timeline-email-image-input').setInputFiles({ name: 'capture.png', mimeType: 'image/png', buffer: PNG });
    expect((await uploaded).status()).toBe(201);
    const img = editor.locator('img');
    await expect(img).toHaveCount(1);
    await expect.poll(() => img.evaluate(loaded)).toBe(true);

    const subject = `With a capture ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const email = ((await res.json()) as { email: { body_md: string; body_text: string } }).email;
    expect(email.body_md).toMatch(/!\[[^\]]*\]\(\/api\/files\/[\w-]+\/capture\.png\)/);
    expect(email.body_text).not.toContain('/api/files/');

    // En el hilo de la ficha, con la imagen cargada. También después de recargar.
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body).toContainText('Here is the capture.');
    await expect.poll(() => body.locator('img').evaluate(loaded)).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => body.locator('img').evaluate(loaded)).toBe(true);
  } finally {
    await ws.ctx.close();
  }
});

test('un archivo que no es imagen, que pesa de más o la sexta imagen se rechazan con su aviso', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'bad');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const file = form.getByTestId('timeline-email-image-input');
    const editor = form.getByRole('textbox', { name: 'Body' });
    await file.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') });
    await expect(form.locator('.form-error')).toHaveText('Use a PNG, JPG, GIF or WebP image.');
    await file.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 10) });
    await expect(form.locator('.form-error')).toHaveText('The image can weigh up to 1 MB.');
    await expect(editor.locator('img')).toHaveCount(0);
    for (let i = 1; i <= 5; i++) {
      const up = page.waitForResponse((r) => r.url().endsWith(IMAGES) && r.request().method() === 'POST');
      await file.setInputFiles({ name: `n${i}.png`, mimeType: 'image/png', buffer: PNG });
      expect((await up).status()).toBe(201);
      await expect(editor.locator('img')).toHaveCount(i);
    }
    await file.setInputFiles({ name: 'n6.png', mimeType: 'image/png', buffer: PNG });
    await expect(form.locator('.form-error')).toHaveText('An email takes up to 5 images in the body.');
    await expect(editor.locator('img')).toHaveCount(5);

    // La API responde lo mismo aunque el navegador no lo frene.
    const rec = { recordType: 'contact', recordId: ws.contact.id };
    expect((await ws.ctx.request.post(IMAGES, { multipart: { file: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') }, ...rec } })).status()).toBe(415);
    expect((await ws.ctx.request.post(IMAGES, { multipart: { file: { name: 'draw.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8') }, ...rec } })).status()).toBe(415);
    expect((await ws.ctx.request.post(IMAGES, { multipart: { file: { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(1024 * 1024 + 10) }, ...rec } })).status()).toBe(413);
    expect((await ws.ctx.request.post(IMAGES, { multipart: { other: 'x', ...rec } })).status()).toBe(400);
    expect((await ws.ctx.request.post(IMAGES, { multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: PNG }, recordType: 'lead', recordId: ws.contact.id } })).status()).toBe(400);
    expect((await ws.ctx.request.post(IMAGES, png('contact', 'does-not-exist'))).status()).toBe(404);
  } finally {
    await ws.ctx.close();
  }
});

test('la imagen es del registro: la abre quien lo ve, y no viaja en un email de otro registro', async ({ browser, baseURL }) => {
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
    const mine = await ok<{ url: string }>(ws.ctx.request.post(IMAGES, png('contact', ws.contact.id)));
    expect((await ws.ctx.request.get(mine.url)).status()).toBe(200);

    const mateEmail = `mate-${ws.tag}@crm-bodyimg-e2e.test`;
    await ok(ws.ctx.request.post('/api/teams/invites', { data: { emails: [mateEmail], role: 'member' } }));
    const token = String((await run("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [mateEmail]))[0]?.token);
    await mate.addCookies([{ name: 'zs_e2e_as', value: mateEmail, url: baseURL! }]);
    await ok(mate.request.post('/api/teams/accept', { data: { token } }));

    // Con "cada quien ve lo suyo", la compañera no ve el contacto: ni abre la imagen ni sube una para él.
    await ok(ws.ctx.request.put('/api/crm/visibility', { data: { visibility: 'mine' } }));
    expect((await mate.request.get(mine.url)).status()).toBe(404);
    expect((await mate.request.post(IMAGES, png('contact', ws.contact.id))).status()).toBe(404);
    // Otro workspace y alguien sin sesión, tampoco.
    expect((await other.ctx.request.get(mine.url)).status()).toBe(404);
    expect((await other.ctx.request.post(IMAGES, png('contact', ws.contact.id))).status()).toBe(404);
    expect([401, 404]).toContain((await anon.request.get(mine.url)).status());
    expect([401, 404]).toContain((await anon.request.post(IMAGES, png('contact', ws.contact.id))).status());
    // Cuando todo el equipo ve todos los registros, la compañera la abre (ve el email en el hilo de la ficha).
    await ok(ws.ctx.request.put('/api/crm/visibility', { data: { visibility: 'all' } }));
    expect((await mate.request.get(mine.url)).status()).toBe(200);

    // Una imagen subida para otro registro no viaja ni queda en el email: queda su texto.
    const beto = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/contacts', { data: { firstName: 'Beto', lastName: `Img ${ws.tag}`, email: `beto-${ws.tag}@client-e2e.test` } }));
    const sent = await ok<{ email: { body_md: string } }>(
      ws.ctx.request.post('/api/crm/emails', {
        data: { recordType: 'contact', recordId: beto.id, to: `beto-${ws.tag}@client-e2e.test`, subject: 'Other record', body: `Look ![from another record](${mine.url})`, bodyFormat: 'md' },
      }),
    );
    expect(sent.email.body_md).not.toContain('/api/files/');
    expect(sent.email.body_md).toContain('from another record');
    // Desde su registro, sí.
    const own = await ok<{ email: { body_md: string } }>(
      ws.ctx.request.post('/api/crm/emails', {
        data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: 'Same record', body: `Look ![capture](${mine.url})`, bodyFormat: 'md' },
      }),
    );
    expect(own.email.body_md).toContain(mine.url);
  } finally {
    await ws.ctx.close();
    await other.ctx.close();
    await mate.close();
    await anon.close();
  }
});

test('el composer con una imagen en el cuerpo en los cinco aspectos a 390, claro y oscuro: sin scroll lateral y el botón mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, ws.ctx.request);
        await ws.ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const form = page.locator('form.tl-composer');
        const editor = form.getByRole('textbox', { name: 'Body' });
        const uploaded = page.waitForResponse((r) => r.url().endsWith(IMAGES) && r.request().method() === 'POST');
        await form.getByTestId('timeline-email-image-input').setInputFiles({ name: 'capture.png', mimeType: 'image/png', buffer: PNG });
        expect((await uploaded).status(), `${look} ${theme}`).toBe(201);
        const img = editor.locator('img');
        await expect.poll(() => img.evaluate(loaded), `${look} ${theme}: la imagen no carga`).toBe(true);
        const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(view.scroll, `${look} ${theme}: el composer scrollea de costado`).toBeLessThanOrEqual(view.client);
        const ibox = (await img.boundingBox())!;
        expect(ibox.x + ibox.width, `${look} ${theme}: la imagen se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        const button = form.locator('.em-image-btn');
        await button.scrollIntoViewIfNeeded();
        const box = (await button.boundingBox())!;
        expect(box.height, `${look} ${theme}: Insertar imagen mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        expect(box.x, `${look} ${theme}: Insertar imagen se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${look} ${theme}: Insertar imagen se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        if (SHOTS && (look === 'current' || look === 'retro')) await page.screenshot({ path: `${SHOTS}/crm-body-image-${look}-${theme}.png`, fullPage: false });
      }
    }
  } finally {
    await ws.ctx.close();
  }
});
