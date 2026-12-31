import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM: reenviar un email del timeline y adjuntar un archivo que el registro ya tiene, como en HubSpot.
 * Un workspace propio por test; datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const email = `${label}-${tag}@crm-forward-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Forward ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Forward ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text, 'utf8') });

test('reenviar un email: otro hilo, con el original citado, su formato y su adjunto', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'fwd');
  const page = await ws.ctx.newPage();
  try {
    // Un email ya mandado, con formato y un adjunto del registro.
    const attached = await ok<{ id: string }>(ws.ctx.request.post(`/api/crm/contacts/${ws.contact.id}/files`, { multipart: { file: file(`plan-${ws.tag}.txt`, 'Plan 2027') } }));
    const subject = `Plan ${ws.tag}`;
    await ok(
      ws.ctx.request.post('/api/crm/emails', {
        data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject, body: 'The plan is **ready**.', bodyFormat: 'md', attachments: [attached.id] },
      }),
    );

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toBeVisible();
    await thread.getByTestId('email-forward').click();

    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    // Sin destinatario todavía: no se puede mandar, y no dice que se está respondiendo.
    await expect(form.getByTestId('timeline-email-to')).toHaveValue('');
    await expect(form.getByTestId('timeline-subject')).toHaveValue(`Fwd: ${subject}`);
    await expect(form.getByTestId('timeline-composer-submit')).toBeDisabled();
    await expect(form).not.toContainText('Replying to');
    const editor = form.getByTestId('timeline-email-editor');
    await expect(editor).toContainText('---------- Forwarded message ----------');
    await expect(editor).toContainText(`Subject: ${subject}`);
    await expect(editor).toContainText(`To: ${ws.contactEmail}`);
    await expect(editor.locator('strong')).toHaveText('ready');
    await expect(form.getByTestId('timeline-email-attachment')).toHaveCount(1);
    await expect(form.getByTestId('timeline-email-attachment')).toContainText(`plan-${ws.tag}.txt`);

    const other = `boss-${ws.tag}@client-e2e.test`;
    await form.getByTestId('timeline-email-to').fill(other);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const payload = res.request().postDataJSON() as { to: string; threadId?: string; attachments?: string[]; body: string };
    expect(payload.to).toBe(other);
    expect(payload.threadId).toBeUndefined();
    expect(payload.attachments).toEqual([attached.id]);
    expect(payload.body).toContain('**ready**');

    // Queda como un hilo aparte, con el adjunto.
    const forwarded = page.locator('.em-thread').filter({ hasText: `Fwd: ${subject}` });
    await expect(forwarded).toBeVisible();
    await expect(forwarded).toContainText(other);
    await expect(forwarded.getByTestId('email-attachment')).toHaveCount(1);
    await expect(page.locator('.em-thread')).toHaveCount(2);
    // No se subió nada de nuevo: el registro sigue con un solo archivo.
    const files = await ok<{ rows: Array<{ filename: string }> }>(ws.ctx.request.get(`/api/crm/contacts/${ws.contact.id}/files`));
    expect(files.rows).toHaveLength(1);
  } finally {
    await ws.ctx.close();
  }
});

test('adjuntar un archivo que el registro ya tiene, sin subirlo de nuevo; en el teléfono entra en la pantalla', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'existing', true);
  const page = await ws.ctx.newPage();
  try {
    const longName = `a-very-long-file-name-for-the-proposal-we-talked-about-last-week-${ws.tag}.txt`;
    const one = await ok<{ id: string }>(ws.ctx.request.post(`/api/crm/contacts/${ws.contact.id}/files`, { multipart: { file: file(longName, 'Proposal') } }));
    await ok(ws.ctx.request.post(`/api/crm/contacts/${ws.contact.id}/files`, { multipart: { file: file(`pricing-${ws.tag}.txt`, 'Pricing') } }));

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    const existing = form.getByTestId('timeline-email-attach-existing');
    await expect(existing).toBeVisible();
    await expect(existing.locator('option')).toHaveCount(3);
    // A 390px: el desplegable mide 40px, entra en la pantalla y nada scrollea de costado.
    const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(view.scroll).toBeLessThanOrEqual(view.client);
    const box = (await existing.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(39.5);
    expect(box.x + box.width).toBeLessThanOrEqual(view.client + 1);

    await existing.selectOption(one.id);
    await expect(form.getByTestId('timeline-email-attachment')).toHaveCount(1);
    await expect(form.getByTestId('timeline-email-attachment')).toContainText('a-very-long-file-name');
    // El que ya está adjunto sale de la lista; queda el otro.
    await expect(existing.locator('option')).toHaveCount(2);
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const subject = `Existing ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('Attached from the record.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    expect((res.request().postDataJSON() as { attachments?: string[] }).attachments).toEqual([one.id]);
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread.getByTestId('email-attachment')).toHaveCount(1);
    // Sigue habiendo dos archivos en el registro: no se duplicó ninguno.
    const files = await ok<{ rows: Array<{ filename: string }> }>(ws.ctx.request.get(`/api/crm/contacts/${ws.contact.id}/files`));
    expect(files.rows).toHaveLength(2);
    // En el teléfono, Reenviar también se alcanza y no desborda.
    await expect(thread.getByTestId('email-forward')).toBeVisible();
    const fwd = (await thread.getByTestId('email-forward').boundingBox())!;
    expect(fwd.height).toBeGreaterThanOrEqual(39.5);
    expect(fwd.x + fwd.width).toBeLessThanOrEqual(view.client + 1);
    const after = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(after.scroll).toBeLessThanOrEqual(after.client);
  } finally {
    await ws.ctx.close();
  }
});
