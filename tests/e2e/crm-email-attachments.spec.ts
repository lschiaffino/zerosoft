import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import fs from 'fs';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM: adjuntar archivos al email que se manda desde una ficha, como en HubSpot. El archivo se sube a los
 * Archivos del registro, sale con el email y queda en el hilo. Un workspace propio por test; datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const email = `${label}-${tag}@crm-attach-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Attach ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Attach ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text, 'utf8') });

test('adjuntar archivos a un email: salen con el email, quedan en el hilo y en los archivos del registro', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'send');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    const box = form.getByTestId('timeline-email-attachments');
    await expect(box.getByTestId('timeline-email-attachment')).toHaveCount(0);

    // Dos archivos de una vez, y uno se quita antes de mandar.
    const uploads = page.waitForResponse((r) => r.url().endsWith(`/api/crm/contacts/${ws.contact.id}/files`) && r.request().method() === 'POST');
    await box.getByTestId('timeline-email-attach-input').setInputFiles([file(`proposal-${ws.tag}.txt`, 'Proposal for 20 seats'), file(`draft-${ws.tag}.txt`, 'Old draft')]);
    expect((await uploads).status()).toBe(201);
    await expect(box.getByTestId('timeline-email-attachment')).toHaveCount(2);
    await box.getByRole('button', { name: `Remove draft-${ws.tag}.txt` }).click();
    await expect(box.getByTestId('timeline-email-attachment')).toHaveCount(1);
    await expect(box.getByTestId('timeline-email-attachment')).toContainText(`proposal-${ws.tag}.txt`);

    const subject = `With attachment ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('The proposal is attached.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    expect((res.request().postDataJSON() as { attachments?: string[] }).attachments).toHaveLength(1);

    // En el hilo: el adjunto, con link al archivo.
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toBeVisible();
    const attached = thread.getByTestId('email-attachment');
    await expect(attached).toHaveCount(1);
    await expect(attached.getByRole('link')).toHaveText(`proposal-${ws.tag}.txt`);
    const href = await attached.getByRole('link').getAttribute('href');
    const download = await ws.ctx.request.get(href!);
    expect(download.status()).toBe(200);
    expect(await download.text()).toBe('Proposal for 20 seats');

    // Lo que salió lleva el archivo (y no el que se quitó).
    const mailFile = process.env.E2E_MAIL_FILE;
    if (mailFile && fs.existsSync(mailFile)) {
      const line = fs
        .readFileSync(mailFile, 'utf8')
        .split('\n')
        .filter((l) => l.includes(subject))
        .pop();
      expect(line, 'el email no quedó en el archivo de la corrida').toBeTruthy();
      expect((JSON.parse(line!) as { attachments: string[] }).attachments).toEqual([`proposal-${ws.tag}.txt`]);
    }

    // Los dos archivos subidos quedan en los Archivos del registro (el que se quitó del email, también).
    const files = await ok<{ rows: Array<{ filename: string }> }>(ws.ctx.request.get(`/api/crm/contacts/${ws.contact.id}/files`));
    expect(files.rows.map((f) => f.filename).sort()).toEqual([`draft-${ws.tag}.txt`, `proposal-${ws.tag}.txt`]);

    // El composer siguiente arranca sin adjuntos.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(page.locator('form.tl-composer').getByTestId('timeline-email-attachment')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('un archivo de otro registro no se puede adjuntar; en el teléfono el adjunto entra en la pantalla', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'guard', true);
  const page = await ws.ctx.newPage();
  try {
    // Un archivo en otro contacto del mismo workspace: la API no lo acepta como adjunto de este.
    const other = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/contacts', { data: { firstName: 'Bruno', lastName: `Attach ${ws.tag}`, email: `bruno-${ws.tag}@client-e2e.test` } }));
    const foreign = await ok<{ id: string }>(
      ws.ctx.request.post(`/api/crm/contacts/${other.id}/files`, { multipart: { file: file(`other-${ws.tag}.txt`, 'Not for Ana') } }),
    );
    const refused = await ws.ctx.request.post('/api/crm/emails', {
      data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: 's', body: 'b', attachments: [foreign.id] },
    });
    expect(refused.status()).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe('attachment_not_found');

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    const longName = `a-very-long-file-name-for-the-proposal-we-talked-about-last-week-${ws.tag}.txt`;
    await form.getByTestId('timeline-email-attach-input').setInputFiles(file(longName, 'x'));
    const item = form.getByTestId('timeline-email-attachment');
    await expect(item).toHaveCount(1);
    // A 390px: el nombre largo se corta, nada se sale, y quitar mide 40px.
    const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(view.scroll).toBeLessThanOrEqual(view.client);
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const remove = (await item.getByRole('button').boundingBox())!;
    expect(remove.height).toBeGreaterThanOrEqual(39.5);
    expect(remove.width).toBeGreaterThanOrEqual(39.5);
    expect(remove.x + remove.width).toBeLessThanOrEqual(view.client + 1);
    const attach = (await form.locator('.em-attach-btn').boundingBox())!;
    expect(attach.height).toBeGreaterThanOrEqual(39.5);
  } finally {
    await ws.ctx.close();
  }
});

test('un email programado guarda su adjunto y sale con él', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'later');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    await form.getByTestId('timeline-email-attach-input').setInputFiles(file(`pricing-${ws.tag}.txt`, 'Pricing 2027'));
    await expect(form.getByTestId('timeline-email-attachment')).toHaveCount(1);
    const subject = `Later with attachment ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('Pricing is attached.');
    await form.getByTestId('timeline-email-when').selectOption('tomorrowMorning');
    const scheduled = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await scheduled).status()).toBe(201);

    // En Emails programados dice que lleva un archivo; todavía no hay hilo.
    const item = page.getByTestId('crm-scheduled-emails').getByTestId('crm-scheduled-email');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('1 attached file');
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toHaveCount(0);

    // Enviar ahora: sale con el adjunto y queda en el hilo.
    await item.getByTestId('crm-scheduled-email-send-now').click();
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toBeVisible();
    await expect(thread.getByTestId('email-attachment').getByRole('link')).toHaveText(`pricing-${ws.tag}.txt`);
  } finally {
    await ws.ctx.close();
  }
});
