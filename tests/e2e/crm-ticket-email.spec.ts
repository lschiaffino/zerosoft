import { expect as baseExpect, test, type Browser, type BrowserContext } from '@playwright/test';

/**
 * CRM: mandar un email desde un ticket, como en HubSpot. El composer de la ficha del ticket lo manda a uno de sus
 * contactos; la actividad queda en el timeline del ticket y el email en la ficha del contacto. Sin contacto con
 * dirección no hay Email. Cada test usa un workspace propio; nombres y direcciones inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-ticket-email-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Ticket email ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const mk = (first: string) => ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Te ${tag}`, email: `${first.toLowerCase()}-${tag}@client-e2e.test` } }));
  const ana = await mk('Ana');
  const beto = await mk('Beto');
  const ticket = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Email from ticket ${tag}` } }));
  return { ctx, tag, ana: ana.id, beto: beto.id, ticket: ticket.id, anaEmail: `ana-${tag}@client-e2e.test`, betoEmail: `beto-${tag}@client-e2e.test` };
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
    // Para: el contacto principal. Lo que el ticket no tiene (adjuntos, enviar más tarde, borradores) no se ofrece.
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
    await expect(form.getByTestId('timeline-email-attachments')).toHaveCount(0);
    await expect(form.getByTestId('timeline-email-when')).toHaveCount(0);
    await expect(form.getByTestId('timeline-email-save-draft')).toHaveCount(0);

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

test('la API: ticket que no existe, sin contacto, programado o con adjuntos, y otro workspace', async ({ browser, baseURL }) => {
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
    const later = await ws.ctx.request.post('/api/crm/emails', { data: { ...mail, sendAt: new Date(Date.now() + 3_600_000).toISOString() } });
    expect(later.status()).toBe(400);
    expect(((await later.json()) as { error: string }).error).toBe('ticket_email_unsupported');
    expect((await ws.ctx.request.post('/api/crm/emails', { data: { ...mail, attachments: ['some-file'] } })).status()).toBe(400);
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
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      await ok(ws.ctx.request.put('/api/profile/look', { data: { look } }));
      await page.goto(`/en/app/crm/tickets/${ws.ticket}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const form = page.locator('form.tl-composer');
      await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.anaEmail);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      for (const [name, control] of Object.entries({ to: form.getByTestId('timeline-email-to'), subject: form.getByTestId('timeline-subject'), submit: form.getByTestId('timeline-composer-submit') })) {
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
