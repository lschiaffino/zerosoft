import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * CRM: insertar un link de agenda o un documento en un email, como Meetings y Documents del composer de HubSpot.
 * El menú "Insert link" lista los tipos de reunión activos de quien escribe y los documentos de la biblioteca; el
 * link entra en el cuerpo con su texto, y el del documento es el link con seguimiento del contacto.
 * Un workspace propio por test; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}) {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 860 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, opts.theme ?? 'light');
  return ctx;
}

async function workspace(browser: Browser, baseURL: string, label: string, withLinks = true) {
  const tag = uid();
  const email = `${label}-${tag}@crm-insert-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Insert ${label}`, locale: 'en', apps: ['crm', 'cal'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Insert ${tag}`, email: contactEmail } }));
  let slug = '';
  let doc: { id: string; name: string } | null = null;
  if (withLinks) {
    slug = `demo-${tag}`;
    await ok(ctx.request.post('/api/calendar/event-types', { data: { slug, title: `Demo [30] ${tag}`, durationMin: 30, active: true } }));
    doc = await ok<{ id: string; name: string }>(
      ctx.request.post('/api/crm/documents', { multipart: { file: { name: 'deck.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF) }, name: `Proposal ${tag}` } }),
    );
  }
  return { ctx, tag, email, contact, contactEmail, slug, doc };
}

test('insertar un link de agenda y un documento: entran al cuerpo con su texto y salen en el email', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const ws = await workspace(browser, baseURL!, 'both');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form.getByTestId('timeline-email-signature-toggle')).toBeVisible();
    await form.getByTestId('timeline-subject').fill(`Links ${ws.tag}`);
    const editor = form.getByTestId('timeline-email-editor');
    await editor.click();
    await editor.pressSequentially('Pick a time:');

    // Las listas se piden recién al abrir el menú.
    const trigger = form.getByTestId('timeline-email-insert');
    const menu = form.getByTestId('timeline-email-insert-menu');
    const meetings = page.waitForResponse((r) => r.url().endsWith('/api/crm/meeting-links'));
    await trigger.click();
    await meetings;
    await expect(menu.getByTestId('timeline-email-insert-meeting')).toHaveCount(1);
    await expect(menu.getByTestId('timeline-email-insert-meeting')).toContainText(`Demo [30] ${ws.tag}`);
    await expect(menu.getByTestId('timeline-email-insert-meeting')).toContainText('30 min');
    await expect(menu.getByTestId('timeline-email-insert-document')).toContainText(`Proposal ${ws.tag}`);

    // Esc cierra el menú y deja el composer abierto; un clic afuera también.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(form).toBeVisible();
    await trigger.click();
    await expect(menu).toBeVisible();
    await form.getByTestId('timeline-subject').click();
    await expect(menu).toBeHidden();

    // El link de agenda: el título como texto (con sus corchetes) y la página pública de reserva como destino.
    await trigger.click();
    await menu.getByTestId('timeline-email-insert-meeting').click();
    await expect(menu).toBeHidden();
    const meetingLink = editor.getByRole('link', { name: `Demo [30] ${ws.tag}` });
    await expect(meetingLink).toBeVisible();
    const bookingHref = (await meetingLink.getAttribute('href')) ?? '';
    expect(bookingHref).toMatch(new RegExp(`/en/book/[^/]+/${ws.slug}$`));
    await expect(editor).toContainText('Pick a time:');

    // El documento: su link con seguimiento para este contacto.
    const linked = page.waitForResponse((r) => r.url().includes(`/api/crm/documents/${ws.doc!.id}/links`) && r.request().method() === 'POST');
    await trigger.click();
    await menu.getByTestId('timeline-email-insert-document').click();
    const link = (await (await linked).json()) as { token: string };
    expect((await linked).request().postDataJSON()).toEqual({ contactId: ws.contact.id });
    const docLink = editor.getByRole('link', { name: `Proposal ${ws.tag}` });
    await expect(docLink).toBeVisible();
    expect(await docLink.getAttribute('href')).toMatch(new RegExp(`/en/view/${link.token}$`));

    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const payload = res.request().postDataJSON() as { body: string };
    expect(payload.body).toContain(`/en/book/`);
    expect(payload.body).toContain(`/en/view/${link.token})`);
    const thread = page.locator('.em-thread').filter({ hasText: `Links ${ws.tag}` });
    await expect(thread.getByTestId('email-body-rich').getByRole('link', { name: `Proposal ${ws.tag}` })).toBeVisible();
    await expect(thread.getByTestId('email-body-rich').getByRole('link', { name: `Demo [30] ${ws.tag}` })).toBeVisible();

    // La página pública de reserva y la del documento abren sin sesión.
    const anon = await browser.newContext({ baseURL: baseURL! });
    try {
      expect((await anon.request.get(bookingHref)).status()).toBe(200);
      expect((await anon.request.get(`/en/view/${link.token}`)).status()).toBe(200);
    } finally {
      await anon.close();
    }
    // El documento quedó con un link para este contacto (uno solo, aunque se inserte de nuevo).
    const detail = await ok<{ links?: Array<{ contact_id: string | null }> }>(ws.ctx.request.get(`/api/crm/documents/${ws.doc!.id}`));
    expect((detail.links ?? []).filter((l) => l.contact_id === ws.contact.id)).toHaveLength(1);
  } finally {
    await ws.ctx.close();
  }
});

test('sin tipos de reunión ni documentos, el menú lo dice; en una empresa también está', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'empty', false);
  const page = await ws.ctx.newPage();
  try {
    const company = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/companies', { data: { name: `Insert Co ${ws.tag}` } }));
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await form.getByTestId('timeline-email-insert').click();
    const menu = form.getByTestId('timeline-email-insert-menu');
    await expect(menu).toContainText('You have no active meeting types.');
    await expect(menu).toContainText('No documents yet.');
    await expect(menu.getByRole('menuitem')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    await page.goto(`/en/app/crm/companies/${company.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(page.locator('form.tl-composer').getByTestId('timeline-email-insert')).toBeVisible();
  } finally {
    await ws.ctx.close();
  }
});

test('el menú Insert link en los cinco aspectos, a 390 y 1280: entra en la pantalla y cada opción mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks');
  await ok(ws.ctx.request.post('/api/crm/documents', { multipart: { file: { name: 'long.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF) }, name: `A document with a very long name that has to wrap inside the menu ${ws.tag}` } }));
  await ws.ctx.close();
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const where = `${look} ${theme} ${phone ? 390 : 1280}`;
    const ctx = await contextFor(browser, baseURL!, ws.email, { phone, theme });
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${where} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${where} ${r.status()} ${r.url()}`);
      });
      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const form = page.locator('form.tl-composer');
      const trigger = form.getByTestId('timeline-email-insert');
      await trigger.scrollIntoViewIfNeeded();
      const tb = (await trigger.boundingBox())!;
      if (phone) expect(tb.height, `${where}: el botón mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
      await trigger.click();
      const menu = form.getByTestId('timeline-email-insert-menu');
      await expect(menu.getByTestId('timeline-email-insert-document')).toHaveCount(2);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, height: window.innerHeight }));
      expect(view.scroll, `${where}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const mb = (await menu.boundingBox())!;
      expect(mb.x, `${where}: el menú se sale por la izquierda`).toBeGreaterThanOrEqual(0);
      expect(mb.x + mb.width, `${where}: el menú se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      // En el teléfono es una hoja al pie: entra entera. En escritorio cuelga del botón y la página scrollea.
      if (phone) expect(mb.y + mb.height, `${where}: el menú se sale por abajo`).toBeLessThanOrEqual(view.height + 1);
      for (const item of await menu.getByRole('menuitem').all()) {
        const box = (await item.boundingBox())!;
        expect(box.x + box.width, `${where}: una opción se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        if (phone) expect(box.height, `${where}: una opción mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
      }
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(form).toBeVisible();
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
