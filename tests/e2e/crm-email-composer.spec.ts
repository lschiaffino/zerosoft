import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import fs from 'fs';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * CRM: el email 1:1 desde la ficha, como el de HubSpot. Varios destinatarios, CC y CCO, la firma de cada persona
 * (Ajustes › Integraciones) y "Crear una tarea de seguimiento" al mandar un email o registrar una actividad.
 * Sin Gmail ni Outlook conectados, el envío sale por el remitente del sistema (queda en el archivo de emails
 * de la corrida). Cada test usa un workspace propio; nombres y direcciones inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: opts.phone ? PHONE : { width: 1280, height: 860 },
    ...(opts.phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, opts.theme ?? 'light');
  return ctx;
}

/** Un workspace nuevo con un contacto con email (y, si se pide, una firma guardada). */
async function workspace(browser: Browser, baseURL: string, label: string, signature?: string) {
  const email = `${label}-${uid()}@crm-composer-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Composer ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const tag = uid();
  const contact = await ok<{ id: string }>(
    ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Composer ${tag}`, email: `ana-${tag}@client-e2e.test` } }),
  );
  // Una firma ya guardada, o ninguna: el workspace es nuevo y la lectura confirma que arranca vacía.
  if (signature !== undefined) await ok(ctx.request.patch('/api/crm/email-settings/personal', { data: { signature } }));
  else expect((await ok<{ signature: string }>(ctx.request.get('/api/crm/email-settings/personal'))).signature).toBe('');
  return { ctx, email, tag, contact, contactEmail: `ana-${tag}@client-e2e.test` };
}

function composer(page: Page) {
  return page.locator('form.tl-composer');
}

test('firma en Ajustes, y email con varios destinatarios, CC, CCO, firma y tarea de seguimiento', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'send');
  const page = await ws.ctx.newPage();
  try {
    // La firma se guarda en Ajustes › Integraciones y queda al recargar.
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    // El editor de la firma tiene formato; cada línea escrita con Enter queda pegada a la anterior.
    const sigInput = setting.getByTestId('crm-email-signature-input');
    await sigInput.click();
    await sigInput.pressSequentially('Ana Vendedora');
    await sigInput.press('Enter');
    await sigInput.pressSequentially('Sales, Composer Inc.');
    await setting.getByTestId('crm-email-signature-save').click();
    await expect(setting.locator('.saved-note')).toBeVisible();
    expect((await ok<{ signature: string }>(ws.ctx.request.get('/api/crm/email-settings/personal'))).signature).toBe('Ana Vendedora\nSales, Composer Inc.');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-email-signature-input')).toContainText('Ana Vendedora');
    await expect(page.getByTestId('crm-email-signature-input')).toContainText('Sales, Composer Inc.');

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = composer(page);
    await expect(form).toBeVisible();
    await expect(form.getByTestId('timeline-email-to')).toHaveValue(ws.contactEmail);
    // CC y CCO aparecen al pedirlos; la firma se ve antes de mandar y viene tildada.
    await expect(form.getByTestId('timeline-email-cc')).toHaveCount(0);
    await form.getByTestId('timeline-email-add-cc').click();
    await expect(form.getByTestId('timeline-email-cc')).toBeFocused();
    await form.getByTestId('timeline-email-cc').fill(`boss-${ws.tag}@client-e2e.test, Legal <legal-${ws.tag}@client-e2e.test>`);
    await form.getByTestId('timeline-email-add-bcc').click();
    await form.getByTestId('timeline-email-bcc').fill(`archive-${ws.tag}@mine-e2e.test`);
    await form.getByTestId('timeline-email-to').fill(`${ws.contactEmail}, second-${ws.tag}@client-e2e.test`);
    await expect(form.getByTestId('timeline-email-signature')).toContainText('Ana Vendedora');
    await expect(form.getByTestId('timeline-email-signature-toggle')).toBeChecked();

    const subject = `Proposal ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('Here is the proposal we talked about.');

    // Seguimiento: destildado por defecto; al tildarlo propone 3 días hábiles.
    const toggle = form.getByTestId('timeline-follow-up-toggle');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(form.getByTestId('timeline-follow-up-when')).toHaveValue('bd3');
    await form.getByTestId('timeline-follow-up-when').selectOption('tomorrow');

    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    const task = page.waitForResponse((r) => r.url().endsWith('/api/crm/activities') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await sent).status()).toBe(201);
    const created = (await (await task).json()) as { subject: string; due_at: string | null; type: string };
    expect(created.type).toBe('task');
    expect(created.subject).toBe(`Follow up: ${subject}`);
    expect(created.due_at).toBeTruthy();
    await expect(form).toHaveCount(0);

    // El email queda en el timeline con sus copias y la firma; la tarea, también.
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toBeVisible();
    await expect(thread.getByTestId('email-copies')).toContainText(`boss-${ws.tag}@client-e2e.test, legal-${ws.tag}@client-e2e.test`);
    await expect(thread.getByTestId('email-copies')).toContainText(`archive-${ws.tag}@mine-e2e.test`);
    await expect(thread).toContainText('Ana Vendedora');
    await expect(page.getByText(`Follow up: ${subject}`).first()).toBeVisible();

    // Lo que salió: Para, CC y CCO, con la firma al final.
    const file = process.env.E2E_MAIL_FILE;
    if (file && fs.existsSync(file)) {
      const line = fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l.includes(subject))
        .pop();
      expect(line, 'el email no quedó en el archivo de la corrida').toBeTruthy();
      const mail = JSON.parse(line!) as { to: string; cc?: string[]; bcc?: string[]; text: string };
      expect(mail.to).toBe(`${ws.contactEmail}, second-${ws.tag}@client-e2e.test`);
      expect(mail.cc).toEqual([`boss-${ws.tag}@client-e2e.test`, `legal-${ws.tag}@client-e2e.test`]);
      expect(mail.bcc).toEqual([`archive-${ws.tag}@mine-e2e.test`]);
      expect(mail.text).toBe('Here is the proposal we talked about.\n\nAna Vendedora\nSales, Composer Inc.');
    }

    // Sin el tilde de la firma, el email sale sin ella.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await composer(page).getByTestId('timeline-email-signature-toggle').uncheck();
    await composer(page).getByTestId('timeline-follow-up-toggle').uncheck();
    const plain = `No signature ${ws.tag}`;
    await composer(page).getByTestId('timeline-subject').fill(plain);
    await composer(page).getByRole('textbox', { name: 'Body' }).fill('Short one.');
    const second = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await composer(page).getByTestId('timeline-composer-submit').click();
    expect((await second).status()).toBe(201);
    const plainThread = page.locator('.em-thread').filter({ hasText: plain });
    await expect(plainThread).toBeVisible();
    await expect(plainThread).not.toContainText('Ana Vendedora');
    await expect(plainThread.getByTestId('email-copies')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('una dirección mal escrita se avisa sin mandar; Esc cierra; sin firma, el composer ofrece crearla', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'invalid');
  const page = await ws.ctx.newPage();
  try {
    let posted = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/crm/emails') && r.method() === 'POST') posted += 1;
    });
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = composer(page);
    // Sin firma guardada: un link a Ajustes en lugar del tilde.
    await expect(form.getByTestId('timeline-email-signature').getByRole('link')).toHaveAttribute('href', /\/app\/crm\/settings\?tab=integrations#crm-email-signature$/);
    await expect(form.getByTestId('timeline-email-signature-toggle')).toHaveCount(0);

    await form.getByTestId('timeline-email-add-cc').click();
    await form.getByTestId('timeline-email-cc').fill('not-an-address');
    await form.getByTestId('timeline-subject').fill(`Bad ${ws.tag}`);
    await form.getByTestId('timeline-composer-submit').click();
    await expect(form.getByText('One of the addresses is not a valid email', { exact: false })).toBeVisible();
    expect(posted).toBe(0);
    // Lo escrito sigue ahí para corregirlo.
    await expect(form.getByTestId('timeline-email-cc')).toHaveValue('not-an-address');

    // El servidor tampoco lo acepta.
    const direct = await ws.ctx.request.post('/api/crm/emails', {
      data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, bcc: 'nope', subject: 's', body: 'b' },
    });
    expect(direct.status()).toBe(400);
    expect(((await direct.json()) as { error: string }).error).toBe('invalid_recipient');

    await form.getByTestId('timeline-email-cc').press('Escape');
    await expect(form).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('tarea de seguimiento al registrar una llamada, y lo elegido queda para la próxima', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'call');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=call`, { waitUntil: 'networkidle' });
    const form = composer(page);
    const title = `Intro call ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(title);
    await form.getByTestId('timeline-follow-up-toggle').check();
    await form.getByTestId('timeline-follow-up-when').selectOption('w1');

    const posts: Array<{ type: string; subject?: string; taskKind?: string; dueAt?: string; contactId?: string }> = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/crm/activities') && r.method() === 'POST') posts.push(r.postDataJSON());
    });
    await form.getByTestId('timeline-composer-submit').click();
    await expect(form).toHaveCount(0);
    await expect(page.getByText(`Follow up: ${title}`).first()).toBeVisible();
    expect(posts.map((p) => p.type)).toEqual(['call', 'task']);
    // La tarea: de tipo llamada, sobre el mismo contacto, con fecha a 7 días.
    expect(posts[1]).toMatchObject({ subject: `Follow up: ${title}`, taskKind: 'call', contactId: ws.contact.id });
    const expected = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    });
    expect(posts[1].dueAt).toBe(expected);

    // La próxima vez (otra actividad, incluso después de recargar) viene tildado con el mismo plazo.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=note`, { waitUntil: 'networkidle' });
    await expect(composer(page).getByTestId('timeline-follow-up-toggle')).toBeChecked();
    await expect(composer(page).getByTestId('timeline-follow-up-when')).toHaveValue('w1');
    // Una tarea no ofrece seguimiento de sí misma.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=task`, { waitUntil: 'networkidle' });
    await expect(composer(page)).toBeVisible();
    await expect(composer(page).getByTestId('timeline-follow-up')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('el composer de email en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks', 'Ana Vendedora\nSales, Composer Inc.\nhttps://example.com/a-long-link-in-the-signature-that-should-wrap');
  await ws.ctx.close();
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, ws.email, { phone, theme });
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const form = composer(page);
      await expect(form).toBeVisible();
      await form.getByTestId('timeline-email-add-cc').click();
      await form.getByTestId('timeline-email-add-bcc').click();
      await form.getByTestId('timeline-email-cc').fill(`someone-with-a-long-address-${ws.tag}@client-e2e.test, another-${ws.tag}@client-e2e.test`);
      await form.getByTestId('timeline-follow-up-toggle').check();
      await expect(form.getByTestId('timeline-email-signature')).toContainText('Ana Vendedora');
      await expect(form.getByTestId('timeline-follow-up-when')).toBeVisible();
      // Nada del composer se sale de su caja.
      expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${look} ${theme} ${phone ? 390 : 1280}: el composer scrollea de costado`).toBe(true);
      const where = `${look} ${theme} ${phone ? 390 : 1280}`;
      // La página tampoco scrollea de costado, y cada control nuevo queda entero dentro de la pantalla.
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${where}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const controls = {
        to: form.getByTestId('timeline-email-to'),
        cc: form.getByTestId('timeline-email-cc'),
        bcc: form.getByTestId('timeline-email-bcc'),
        signature: form.getByTestId('timeline-email-signature-toggle').locator('xpath=ancestor::label'),
        followUp: form.getByTestId('timeline-follow-up-toggle').locator('xpath=ancestor::label'),
        when: form.getByTestId('timeline-follow-up-when'),
        // La barra de formato del cuerpo (negrita, listas, link).
        bold: form.getByTestId('rte-fixed-toolbar').locator('[data-format="bold"]'),
        list: form.getByTestId('rte-fixed-toolbar').locator('[data-format="slash.bullet"]'),
        link: form.getByTestId('rte-fixed-toolbar').locator('[data-format="link"]'),
        body: form.getByTestId('timeline-email-editor'),
        // Guardar borrador, al lado de Enviar.
        saveDraft: form.getByTestId('timeline-email-save-draft'),
      };
      for (const [name, control] of Object.entries(controls)) {
        const box = (await control.boundingBox())!;
        expect(box, `${where}: ${name} no está a la vista`).toBeTruthy();
        expect(box.x, `${where}: ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${where}: ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        // En el teléfono, lo que se toca mide 40px de alto.
        if (phone) expect(box.height, `${where}: ${name} mide menos de 40px de alto`).toBeGreaterThanOrEqual(39.5);
      }
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
