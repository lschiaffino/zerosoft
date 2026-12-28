import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM: borradores de email guardados, como los de HubSpot. Lo que se estaba escribiendo en una ficha queda al tocar
 * Guardar borrador o al cerrar el composer, y vuelve al abrirlo de nuevo (también desde otro dispositivo).
 * Un workspace propio por test; datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone = false) {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, 'light');
  return ctx;
}

async function workspace(browser: Browser, baseURL: string, label: string) {
  const tag = uid();
  const email = `${label}-${tag}@crm-drafts-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Drafts ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Drafts ${tag}`, email: contactEmail } }));
  return { ctx, tag, email, contact, contactEmail };
}

type Draft = { to: string; cc: string; subject: string; body: string; attachments: string[] } | null;
const draftUrl = (id: string) => `/api/crm/email-drafts?recordType=contact&recordId=${id}`;

test('Guardar borrador: vuelve con su formato, su copia y su adjunto, también en otro dispositivo, y se va al mandar', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const ws = await workspace(browser, baseURL!, 'save');
  const page = await ws.ctx.newPage();
  try {
    const attached = await ok<{ id: string }>(
      ws.ctx.request.post(`/api/crm/contacts/${ws.contact.id}/files`, { multipart: { file: { name: `plan-${ws.tag}.txt`, mimeType: 'text/plain', buffer: Buffer.from('Plan', 'utf8') } } }),
    );
    // El composer ya preguntó si había un borrador guardado (no hay): recién ahí se escribe.
    const asked = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'GET');
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    expect((await asked).ok()).toBe(true);
    // Sin nada escrito no hay qué guardar.
    const save = form.getByTestId('timeline-email-save-draft');
    await expect(save).toBeDisabled();
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveCount(0);

    const subject = `Proposal ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByTestId('timeline-email-add-cc').click();
    await form.getByTestId('timeline-email-cc').fill(`boss-${ws.tag}@client-e2e.test`);
    const editor = form.getByTestId('timeline-email-editor');
    await editor.click();
    await editor.pressSequentially('The price is ');
    await form.getByTestId('rte-fixed-toolbar').locator('[data-format="bold"]').click();
    await editor.pressSequentially('final');
    await form.getByTestId('timeline-email-attach-existing').selectOption(attached.id);
    await expect(form.getByTestId('timeline-email-attachment')).toHaveCount(1);

    // Escribir no guarda nada: recién al tocar Guardar borrador sale una sola escritura.
    const puts: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/crm/email-drafts') && r.method() === 'PUT') puts.push(r.url());
    });
    expect((await ok<{ draft: Draft }>(ws.ctx.request.get(draftUrl(ws.contact.id)))).draft).toBeNull();
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'PUT');
    await save.click();
    expect((await saved).status()).toBe(200);
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveAttribute('data-status', 'saved');
    // Guardar de nuevo sin cambios, y cerrar con Escape, no escriben otra vez.
    await save.click();
    await form.getByTestId('timeline-subject').press('Escape');
    await expect(form).toBeHidden();
    await page.waitForTimeout(500);
    expect(puts).toHaveLength(1);

    // Otro dispositivo (un teléfono) de la misma persona: el borrador está ahí, entero.
    const phone = await contextFor(browser, baseURL!, ws.email, true);
    try {
      const mobile = await phone.newPage();
      await mobile.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      const mform = mobile.locator('form.tl-composer');
      const status = mform.getByTestId('timeline-email-draft-status');
      await expect(status).toHaveAttribute('data-status', 'restored');
      await expect(mform.getByTestId('timeline-subject')).toHaveValue(subject);
      await expect(mform.getByTestId('timeline-email-cc')).toHaveValue(`boss-${ws.tag}@client-e2e.test`);
      await expect(mform.getByTestId('timeline-email-to')).toHaveValue(ws.contactEmail);
      await expect(mform.getByTestId('timeline-email-editor').locator('strong')).toHaveText('final');
      await expect(mform.getByTestId('timeline-email-attachment')).toContainText(`plan-${ws.tag}.txt`);
      // A 390px: nada scrollea de costado y lo que se toca mide 40px.
      const view = await mobile.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll).toBeLessThanOrEqual(view.client);
      for (const id of ['timeline-email-draft-discard', 'timeline-email-save-draft']) {
        const box = (await mform.getByTestId(id).boundingBox())!;
        expect(box.height, `${id} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        expect(box.x + box.width, `${id} se sale de la pantalla`).toBeLessThanOrEqual(view.client + 1);
      }

      // Mandarlo desde ahí se lleva el borrador.
      await expect(mform.getByTestId('timeline-composer-submit')).toBeEnabled();
      const sent = mobile.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
      const dropped = mobile.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'DELETE');
      await mform.getByTestId('timeline-composer-submit').click();
      const res = await sent;
      expect(res.status()).toBe(201);
      const payload = res.request().postDataJSON() as { subject: string; body: string; cc?: string; attachments?: string[] };
      expect(payload.subject).toBe(subject);
      expect(payload.body).toContain('**final**');
      expect(payload.attachments).toEqual([attached.id]);
      expect((await dropped).ok()).toBe(true);
    } finally {
      await phone.close();
    }
    expect((await ok<{ draft: Draft }>(ws.ctx.request.get(draftUrl(ws.contact.id)))).draft).toBeNull();
  } finally {
    await ws.ctx.close();
  }
});

test('cerrar el composer guarda el email a medias; Descartar borrador lo borra', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'close');
  const page = await ws.ctx.newPage();
  try {
    // El composer ya preguntó si había un borrador guardado (no hay): recién ahí se escribe.
    const asked = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'GET');
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    expect((await asked).ok()).toBe(true);
    const subject = `Half written ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'PUT');
    await form.getByRole('button', { name: 'Close' }).click();
    expect((await saved).ok()).toBe(true);
    await expect(form).toBeHidden();
    expect((await ok<{ draft: Draft }>(ws.ctx.request.get(draftUrl(ws.contact.id)))).draft?.subject).toBe(subject);

    // Al volver a la ficha, está de nuevo.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveAttribute('data-status', 'restored');
    await expect(form.getByTestId('timeline-subject')).toHaveValue(subject);

    // Descartarlo deja el composer en blanco y borra lo guardado.
    const dropped = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'DELETE');
    await form.getByTestId('timeline-email-draft-discard').click();
    expect((await dropped).ok()).toBe(true);
    await expect(form.getByTestId('timeline-subject')).toHaveValue('');
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.contactEmail);
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveCount(0);
    expect((await ok<{ draft: Draft }>(ws.ctx.request.get(draftUrl(ws.contact.id)))).draft).toBeNull();
  } finally {
    await ws.ctx.close();
  }
});

test('al responder un email no pisa lo escrito: ofrece el borrador; y es solo de quien lo escribió', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'offer');
  const page = await ws.ctx.newPage();
  try {
    const sentSubject = `Kickoff ${ws.tag}`;
    await ok(ws.ctx.request.post('/api/crm/emails', { data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: sentSubject, body: 'Hello.' } }));
    const draftSubject = `Pending ${ws.tag}`;
    await ok(ws.ctx.request.put('/api/crm/email-drafts', { data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: draftSubject, body: 'Still **thinking**.' } }));

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const thread = page.locator('.em-thread').filter({ hasText: sentSubject });
    await thread.getByRole('button', { name: 'Reply', exact: true }).click();
    const form = page.locator('form.tl-composer');
    await expect(form).toContainText('Replying to');
    // La respuesta queda como estaba y el borrador se ofrece aparte.
    const offer = form.getByTestId('timeline-email-draft-offer');
    await expect(offer).toBeVisible();
    await expect(form.getByTestId('timeline-subject')).not.toHaveValue(draftSubject);
    await form.getByTestId('timeline-email-draft-restore').click();
    await expect(form.getByTestId('timeline-subject')).toHaveValue(draftSubject);
    await expect(form.getByTestId('timeline-email-editor').locator('strong')).toHaveText('thinking');
    await expect(form).not.toContainText('Replying to');
    await expect(offer).toHaveCount(0);

    // Otro workspace no llega al borrador ni puede escribir en esa ficha: el registro no existe para él.
    const stranger = await workspace(browser, baseURL!, 'stranger');
    try {
      const seen = await stranger.ctx.request.get(draftUrl(ws.contact.id));
      expect(seen.ok() ? ((await seen.json()) as { draft: Draft }).draft : null).toBeNull();
      expect((await stranger.ctx.request.put('/api/crm/email-drafts', { data: { recordType: 'contact', recordId: ws.contact.id, subject: 'x' } })).status()).toBe(404);
      await stranger.ctx.request.delete(draftUrl(ws.contact.id));
    } finally {
      await stranger.ctx.close();
    }
    expect((await ok<{ draft: Draft }>(ws.ctx.request.get(draftUrl(ws.contact.id)))).draft?.subject).toBe(draftSubject);
  } finally {
    await ws.ctx.close();
  }
});
