import { expect as baseExpect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';

/**
 * CRM: mandar un email desde un ticket, como en HubSpot. El composer de la ficha del ticket lo manda a uno de sus
 * contactos; la actividad queda en el timeline del ticket y el email en la ficha del contacto. Sin contacto con
 * dirección no hay Email. El composer es el mismo de un contacto: adjuntos (archivos del ticket), enviar más tarde,
 * borradores e insertar link. Cada test usa un workspace propio; nombres y direcciones inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx: BrowserContext = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 860 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  const email = `${label}-${tag}@crm-ticket-email-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Ticket email ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const mk = (first: string) => ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Te ${tag}`, email: `${first.toLowerCase()}-${tag}@client-e2e.test` } }));
  const ana = await mk('Ana');
  const beto = await mk('Beto');
  const ticket = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Email from ticket ${tag}` } }));
  return { ctx, tag, email, ana: ana.id, beto: beto.id, ticket: ticket.id, anaEmail: `ana-${tag}@client-e2e.test`, betoEmail: `beto-${tag}@client-e2e.test` };
}

test('un ticket con contactos manda un email: queda en el timeline del ticket y en la ficha del contacto', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'send');
  const page = await ws.ctx.newPage();
  try {
    // Sin contacto no hay a quién escribirle: el ticket no ofrece Email.
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('timeline-email-to')).toHaveCount(0);
    await expect(page.getByTestId('timeline-tab-note')).toBeVisible();
    await expect(page.getByTestId('timeline-tab-email')).toHaveCount(0);

    for (const id of [ws.ana, ws.beto]) await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: id } }));
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    // Para: el contacto principal. Con lo mismo que el composer de un contacto.
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
    await expect(form.getByTestId('timeline-email-attachments')).toBeVisible();
    await expect(form.getByTestId('timeline-email-when')).toBeVisible();
    await expect(form.getByTestId('timeline-email-save-draft')).toBeVisible();
    await expect(form.getByTestId('timeline-email-insert')).toBeVisible();

    // Se lo mandamos al otro contacto del ticket.
    await form.getByTestId('timeline-email-to').fill(ws.betoEmail);
    const subject = `About your ticket ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('We are on it.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await sent).status()).toBe(201);
    await expect(form).toHaveCount(0);

    // En el timeline del ticket.
    await expect(page.locator('main')).toContainText(subject);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('main')).toContainText(subject);
    await expect(page.getByTestId('timeline-tab-email')).toBeVisible();
    const logged = await ok<{ rows: Array<{ subject: string; ticket_id: string | null }> }>(ws.ctx.request.get(`/api/crm/activities?contactId=${ws.beto}&type=email`));
    expect(logged.rows.map((a) => [a.subject, a.ticket_id])).toEqual([[subject, ws.ticket]]);

    // Y en la ficha del contacto al que fue, no en la del otro.
    await page.goto(`/en/app/crm/contacts/${ws.beto}?tab=activity`, { waitUntil: 'networkidle' });
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toBeVisible();
    await page.goto(`/en/app/crm/contacts/${ws.ana}?tab=activity`, { waitUntil: 'networkidle' });
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('la API: ticket que no existe, sin contacto, un adjunto que no es del ticket, y otro workspace', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'api');
  const other = await workspace(browser, baseURL!, 'other');
  try {
    const mail = { recordType: 'ticket', recordId: ws.ticket, to: ws.anaEmail, subject: 'Hello', body: 'Hi' };
    expect((await ws.ctx.request.post('/api/crm/emails', { data: { ...mail, recordId: 'does-not-exist' } })).status()).toBe(404);
    // Sin contactos en el ticket no se manda nada.
    const none = await ws.ctx.request.post('/api/crm/emails', { data: mail });
    expect(none.status()).toBe(400);
    expect(((await none.json()) as { error: string }).error).toBe('missing_contact');
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    // Un archivo que no es de este ticket (acá, uno del contacto) no se adjunta: ni ahora ni programado.
    const foreign = await ok<{ id: string }>(
      ws.ctx.request.post(`/api/crm/contacts/${ws.ana}/files`, { multipart: { file: { name: 'other.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') } } }),
    );
    for (const extra of [{}, { sendAt: new Date(Date.now() + 3_600_000).toISOString() }]) {
      const bad = await ws.ctx.request.post('/api/crm/emails', { data: { ...mail, ...extra, attachments: [foreign.id] } });
      expect(bad.status()).toBe(400);
      expect(((await bad.json()) as { error: string }).error).toBe('attachment_not_found');
    }
    expect((await ws.ctx.request.post('/api/crm/emails', { data: { ...mail, to: 'not an address' } })).status()).toBe(400);
    // Otro workspace no manda desde este ticket (ni se entera de que existe).
    expect((await other.ctx.request.post('/api/crm/emails', { data: mail })).status()).toBe(404);
    expect((await ws.ctx.request.post('/api/crm/emails', { data: mail })).status()).toBe(201);
    const logged = await ok<{ rows: Array<{ ticket_id: string | null }> }>(ws.ctx.request.get(`/api/crm/activities?contactId=${ws.ana}&type=email`));
    expect(logged.rows.map((a) => a.ticket_id)).toEqual([ws.ticket]);
  } finally {
    await ws.ctx.close();
    await other.ctx.close();
  }
});

test('el composer de email del ticket en los cinco aspectos a 390: nada se sale y lo que se toca mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    // Un email ya mandado: su hilo sale en el timeline con Responder y Reenviar.
    await ok(ws.ctx.request.post('/api/crm/emails', { data: { recordType: 'ticket', recordId: ws.ticket, to: ws.anaEmail, subject: `A long subject for the thread card of the ticket ${ws.tag}`, body: 'Hello' } }));
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ws.ctx.request);
      await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const form = page.locator('form.tl-composer');
      await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const controls = {
        to: form.getByTestId('timeline-email-to'),
        subject: form.getByTestId('timeline-subject'),
        attach: form.locator('.em-attach-btn'),
        insert: form.getByTestId('timeline-email-insert'),
        when: form.getByTestId('timeline-email-when'),
        draft: form.getByTestId('timeline-email-save-draft'),
        submit: form.getByTestId('timeline-composer-submit'),
        reply: page.locator('.em-thread').getByTestId('email-reply'),
        forward: page.locator('.em-thread').getByTestId('email-forward'),
      };
      for (const [name, control] of Object.entries(controls)) {
        await control.scrollIntoViewIfNeeded();
        const b = (await control.boundingBox())!;
        expect(b.x, `${look}: ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${look}: ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        expect(b.height, `${look}: ${name} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
      }
    }
  } finally {
    await ws.ctx.close();
  }
});

test('adjuntar en el composer del ticket: el archivo queda en los Archivos del ticket y sale con el email', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'files');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
    const filename = `steps-${ws.tag}.txt`;
    const uploaded = page.waitForResponse((r) => r.url().endsWith(`/api/crm/tickets/${ws.ticket}/files`) && r.request().method() === 'POST');
    await form.getByTestId('timeline-email-attach-input').setInputFiles({ name: filename, mimeType: 'text/plain', buffer: Buffer.from('Steps', 'utf8') });
    expect((await uploaded).status()).toBe(201);
    await expect(form.getByTestId('timeline-email-attachment')).toContainText(filename);
    const subject = `Steps to fix it ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const email = ((await res.json()) as { email: { attachments: string } }).email;
    expect((JSON.parse(email.attachments) as Array<{ filename: string }>).map((a) => a.filename)).toEqual([filename]);

    // La tarjeta Archivos de la ficha del ticket lo muestra, y se puede borrar desde ahí.
    const files = await ok<{ rows: Array<{ id: string; filename: string }> }>(ws.ctx.request.get(`/api/crm/tickets/${ws.ticket}/files`));
    expect(files.rows.map((f) => f.filename)).toEqual([filename]);
    await page.goto(`/en/app/crm/tickets/${ws.ticket}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.file-list').getByRole('link', { name: filename })).toBeVisible();
    expect((await ws.ctx.request.delete(`/api/crm/tickets/${ws.ticket}/files?fileId=${files.rows[0].id}`)).status()).toBe(204);
    expect((await ok<{ rows: unknown[] }>(ws.ctx.request.get(`/api/crm/tickets/${ws.ticket}/files`))).rows).toEqual([]);
  } finally {
    await ws.ctx.close();
  }
});

test('enviar más tarde desde el ticket: queda programado en la ficha y Enviar ahora lo deja en el timeline del ticket', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'later');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
    const subject = `Tomorrow ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const when = form.getByTestId('timeline-email-when');
    const later = await when.locator('option').evaluateAll((opts) => (opts as HTMLOptionElement[]).map((o) => o.value).find((v) => v !== 'now' && v !== 'custom'));
    await when.selectOption(later!);
    const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await posted;
    expect(res.status()).toBe(201);
    expect(((await res.json()) as { scheduled: { status: string } }).scheduled.status).toBe('scheduled');
    const item = page.getByTestId('crm-scheduled-emails').getByTestId('crm-scheduled-email');
    await expect(item).toContainText(subject);
    // Todavía no salió nada.
    expect((await ok<{ rows: unknown[] }>(ws.ctx.request.get(`/api/crm/activities?contactId=${ws.ana}&type=email`))).rows).toEqual([]);

    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails/scheduled') && r.request().method() === 'PATCH');
    await page.getByTestId('crm-scheduled-email-send-now').click();
    expect((await sent).ok()).toBe(true);
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
    const logged = await ok<{ rows: Array<{ subject: string; ticket_id: string | null }> }>(ws.ctx.request.get(`/api/crm/activities?contactId=${ws.ana}&type=email`));
    expect(logged.rows.map((a) => [a.subject, a.ticket_id])).toEqual([[subject, ws.ticket]]);
  } finally {
    await ws.ctx.close();
  }
});

test('el borrador del ticket vuelve al abrir el composer; Insertar link cierra con Escape y tocando afuera', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'draft');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    const asked = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'GET');
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    expect((await asked).ok()).toBe(true);

    // Insertar link: el menú abre, y cierra con Escape y con un toque afuera.
    const insert = form.getByTestId('timeline-email-insert');
    await insert.click();
    await expect(insert).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(insert).toHaveAttribute('aria-expanded', 'false');
    await expect(form).toBeVisible();
    await insert.click();
    await expect(insert).toHaveAttribute('aria-expanded', 'true');
    await form.locator('.atl-composer-head strong').click();
    await expect(insert).toHaveAttribute('aria-expanded', 'false');

    const subject = `Half written ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'PUT');
    await form.getByTestId('timeline-email-save-draft').click();
    expect((await saved).status()).toBe(200);
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveAttribute('data-status', 'saved');
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(form.getByTestId('timeline-email-draft-status')).toHaveAttribute('data-status', 'restored');
    await expect(form.getByTestId('timeline-subject')).toHaveValue(subject);

    // Mandarlo se lleva el borrador.
    const dropped = page.waitForResponse((r) => r.url().includes('/api/crm/email-drafts') && r.request().method() === 'DELETE');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await dropped).ok()).toBe(true);
    const left = await ok<{ draft: unknown }>(ws.ctx.request.get(`/api/crm/email-drafts?recordType=ticket&recordId=${ws.ticket}`));
    expect(left.draft).toBeNull();
  } finally {
    await ws.ctx.close();
  }
});

test('privacidad: el borrador y lo programado son de quien los escribió; quien no ve el ticket no llega a nada', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'own');
  const other = await workspace(browser, baseURL!, 'out');
  const mateEmail = `mate-${ws.tag}@crm-ticket-email-e2e.test`;
  const run = async (statement: string, args: string[]) => {
    const db = e2eDb();
    try {
      return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
    } finally {
      db.close();
    }
  };
  const mate = await browser.newContext({ baseURL: baseURL! });
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    await ok(ws.ctx.request.put('/api/crm/email-drafts', { data: { recordType: 'ticket', recordId: ws.ticket, subject: `Mine ${ws.tag}`, body: 'Only for me.' } }));
    const mail = { recordType: 'ticket', recordId: ws.ticket, to: ws.anaEmail, subject: `Later ${ws.tag}`, body: 'Hi' };
    const scheduled = await ok<{ scheduled: { id: string } }>(ws.ctx.request.post('/api/crm/emails', { data: { ...mail, sendAt: new Date(Date.now() + 3_600_000).toISOString() } }));
    const file = await ok<{ id: string }>(
      ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/files`, { multipart: { file: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') } } }),
    );
    const draftUrl = `/api/crm/email-drafts?recordType=ticket&recordId=${ws.ticket}`;
    const scheduledUrl = `/api/crm/emails/scheduled?recordType=ticket&recordId=${ws.ticket}`;

    // Una compañera del mismo workspace ve el ticket y sus archivos, pero no el borrador ni lo programado de otra persona.
    await ok(ws.ctx.request.post('/api/teams/invites', { data: { emails: [mateEmail], role: 'member' } }));
    const token = String((await run("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [mateEmail]))[0]?.token);
    await mate.addCookies([{ name: 'zs_e2e_as', value: mateEmail, url: baseURL! }]);
    await ok(mate.request.post('/api/teams/accept', { data: { token } }));
    expect((await ok<{ rows: Array<{ id: string }> }>(mate.request.get(`/api/crm/tickets/${ws.ticket}/files`))).rows.map((f) => f.id)).toEqual([file.id]);
    expect((await ok<{ draft: unknown }>(mate.request.get(draftUrl))).draft).toBeNull();
    expect((await ok<{ scheduled: unknown[] }>(mate.request.get(scheduledUrl))).scheduled).toEqual([]);
    expect((await mate.request.delete(`/api/crm/emails/scheduled?id=${scheduled.scheduled.id}`)).status()).toBe(404);
    expect((await mate.request.patch('/api/crm/emails/scheduled', { data: { id: scheduled.scheduled.id, sendNow: true } })).status()).toBe(404);

    // Otro workspace: el ticket no existe para él.
    expect((await other.ctx.request.get(draftUrl)).status()).toBe(404);
    expect((await other.ctx.request.put('/api/crm/email-drafts', { data: { recordType: 'ticket', recordId: ws.ticket, subject: 'x' } })).status()).toBe(404);
    expect((await other.ctx.request.get(scheduledUrl)).status()).toBe(404);
    expect((await other.ctx.request.get(`/api/crm/tickets/${ws.ticket}/files`)).status()).toBe(404);
    expect((await other.ctx.request.delete(`/api/crm/tickets/${ws.ticket}/files?fileId=${file.id}`)).status()).toBe(404);
    const upload = await other.ctx.request.post(`/api/crm/tickets/${ws.ticket}/files`, { multipart: { file: { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x', 'utf8') } } });
    expect(upload.status()).toBe(404);

    // Lo de quien lo escribió sigue ahí.
    expect((await ok<{ draft: { subject: string } }>(ws.ctx.request.get(draftUrl))).draft.subject).toBe(`Mine ${ws.tag}`);
    expect((await ok<{ scheduled: Array<{ id: string }> }>(ws.ctx.request.get(scheduledUrl))).scheduled.map((x) => x.id)).toEqual([scheduled.scheduled.id]);
  } finally {
    await mate.close();
    await ws.ctx.close();
    await other.ctx.close();
  }
});

test('plantillas y snippets en el composer del ticket: entran con los datos del contacto al que se le escribe', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'tpl');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    const tpl = await ok<{ id: string }>(
      ws.ctx.request.post('/api/crm/email-templates', { data: { name: `Follow up ${ws.tag}`, subject: 'About your ticket, {{contact.first_name}}', body: 'Hi **{{contact.first_name}}**, we are on it.', bodyFormat: 'md' } }),
    );
    const snippet = await ok<{ id: string }>(
      ws.ctx.request.post('/api/crm/email-templates', { data: { kind: 'snippet', name: `Hours ${ws.tag}`, body: 'We answer from 9 to 18.', bodyFormat: 'md' } }),
    );
    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const body = form.getByTestId('timeline-email-editor');
    await expect(body).toBeVisible();
    await form.getByLabel('Template', { exact: true }).selectOption(tpl.id);
    await expect(form.getByTestId('timeline-subject')).toHaveValue('About your ticket, Ana');
    await expect(body.locator('strong, b')).toHaveText('Ana');
    await form.getByLabel('Snippet', { exact: true }).selectOption(snippet.id);
    await expect(body).toContainText('We answer from 9 to 18.');
    await expect(body).toContainText('we are on it.');
    // Lo demás del composer sigue ahí: adjuntos, enviar más tarde, borrador e insertar link.
    await expect(form.getByTestId('timeline-email-attachments')).toBeVisible();
    await expect(form.getByTestId('timeline-email-when')).toBeVisible();
    await expect(form.getByTestId('timeline-email-save-draft')).toBeVisible();

    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await sent).status()).toBe(201);
    await expect(page.getByText('About your ticket, Ana').first()).toBeVisible();
  } finally {
    await ws.ctx.close();
  }
});

test('responder dentro del hilo desde el ticket: el email del ticket sale como hilo, con la respuesta del contacto, y la respuesta queda en el mismo hilo', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'reply');
  const page = await ws.ctx.newPage();
  const db = e2eDb();
  try {
    await ok(ws.ctx.request.post(`/api/crm/tickets/${ws.ticket}/contacts`, { data: { contactId: ws.ana } }));
    const other = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/tickets', { data: { name: `Another ticket ${ws.tag}` } }));
    await ok(ws.ctx.request.post(`/api/crm/tickets/${other.id}/contacts`, { data: { contactId: ws.ana } }));
    const subject = `Printer ${ws.tag}`;
    const first = await ok<{ email: { id: string; user_id: string; thread_id: string } }>(
      ws.ctx.request.post('/api/crm/emails', { data: { recordType: 'ticket', recordId: ws.ticket, to: ws.anaEmail, subject, body: 'Is it on?' } }),
    );
    // Lo que respondió el contacto, como lo deja la sincronización de Gmail u Outlook: en el mismo hilo.
    const replyId = `<answer-${ws.tag}@client-e2e.test>`;
    const at = new Date(Date.now() + 1000).toISOString().slice(0, 19).replace('T', ' ');
    const inId = `in-${ws.tag}`;
    await db.execute({
      sql: `INSERT INTO crm_emails (id, user_id, contact_id, gmail_id, thread_id, source, direction, from_email, to_emails, subject, snippet, body_text, sent_at, created_at, message_id)
            VALUES (?, ?, ?, ?, ?, 'gmail', 'in', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [inId, first.email.user_id, ws.ana, `g-${inId}`, first.email.thread_id, ws.anaEmail, ws.email, `Re: ${subject}`, 'Yes, still broken', 'Yes, still broken', at, at, replyId],
    });
    await db.execute({ sql: 'INSERT INTO crm_email_contacts (email_id, contact_id, user_id) VALUES (?, ?, ?)', args: [inId, ws.ana, first.email.user_id] });

    await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity`, { waitUntil: 'networkidle' });
    // Un solo hilo con los dos mensajes (no una tarjeta suelta por email).
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toHaveCount(1);
    await expect(thread.locator('.em-count')).toContainText('2');
    await expect(thread).toContainText('Yes, still broken');
    await expect(page.locator('.tl-item').filter({ hasText: subject })).toHaveCount(1);

    await thread.getByTestId('email-reply').click();
    const form = page.locator('form.tl-composer');
    await expect(form.locator('.em-replying')).toBeVisible();
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
    await expect(form.getByTestId('timeline-subject')).toHaveValue(`Re: ${subject}`);
    await form.getByRole('textbox', { name: 'Body' }).fill('Try turning it off and on.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const reply = ((await res.json()) as { email: { thread_id: string; in_reply_to: string } }).email;
    // Mismo hilo, y en respuesta al mensaje del contacto (In-Reply-To): así queda agrupado en su programa de correo.
    expect(reply.thread_id).toBe(first.email.thread_id);
    expect(reply.in_reply_to).toBe(replyId);
    await expect(form).toHaveCount(0);
    await expect(thread).toHaveCount(1);
    await expect(thread.locator('.em-count')).toContainText('3');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(thread).toHaveCount(1);
    await expect(thread.locator('.em-count')).toContainText('3');
    await expect(thread).toContainText('Try turning it off and on.');
    await expect(page.locator('.tl-item').filter({ hasText: subject })).toHaveCount(1);
    // Las dos actividades quedan en el ticket.
    const logged = await ok<{ rows: Array<{ ticket_id: string | null }> }>(ws.ctx.request.get(`/api/crm/activities?contactId=${ws.ana}&type=email`));
    expect(logged.rows.map((a) => a.ticket_id)).toEqual([ws.ticket, ws.ticket]);

    // Otro ticket del mismo contacto no muestra ese hilo.
    await page.goto(`/en/app/crm/tickets/${other.id}?tab=activity`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('timeline-tab-note')).toBeVisible();
    await expect(page.locator('.em-thread')).toHaveCount(0);
    // Un hilo que no existe no se responde.
    expect((await ws.ctx.request.post('/api/crm/emails', { data: { recordType: 'ticket', recordId: ws.ticket, to: ws.anaEmail, subject: 'x', body: 'y', threadId: 'no-such-thread' } })).status()).toBe(404);
  } finally {
    db.close();
    await ws.ctx.close();
  }
});
