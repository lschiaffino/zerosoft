import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * CRM: formato en las plantillas y los snippets de email, como en HubSpot. El cuerpo se escribe con la misma barra
 * que el email (negrita, cursiva, listas, links), las variables se insertan donde está el cursor, y al usar la
 * plantilla en un email entra con su formato. Las plantillas de antes (texto plano) siguen leyéndose igual.
 * Un workspace propio por test; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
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

async function workspace(browser: Browser, baseURL: string, label: string) {
  const tag = uid();
  const email = `${label}-${tag}@crm-tplfmt-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Templates ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  // Un nombre con asteriscos: en una plantilla con formato tiene que leerse tal cual, no volverse cursiva.
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana *VIP*', lastName: `Tpl ${tag}`, email: contactEmail } }));
  return { ctx, tag, email, contact, contactEmail };
}

type Tpl = { id: string; name: string; body: string; body_format: string };

test('una plantilla con formato: negrita, lista y una variable donde está el cursor; entra al email con su formato', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const ws = await workspace(browser, baseURL!, 'rich');
  const page = await ws.ctx.newPage();
  try {
    await page.goto('/en/app/crm/templates', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Create a template' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    const name = `Intro ${ws.tag}`;
    await modal.getByPlaceholder('Name').fill(name);
    await modal.getByPlaceholder('Subject').fill('About the plan');
    const editor = modal.getByTestId('template-body-editor');
    await editor.click();
    await editor.pressSequentially('Hi ');
    // La variable entra donde está el cursor, no al final.
    await modal.getByRole('button', { name: 'contact.first_name', exact: true }).click();
    await editor.pressSequentially(', the price is ');
    await modal.getByTestId('rte-fixed-toolbar').locator('[data-format="bold"]').click();
    await editor.pressSequentially('final');
    await modal.getByTestId('rte-fixed-toolbar').locator('[data-format="bold"]').click();
    await editor.pressSequentially('.');
    await editor.press('Enter');
    await modal.getByTestId('rte-fixed-toolbar').locator('[data-format="slash.bullet"]').click();
    await editor.pressSequentially('first step');
    await editor.press('Enter');
    await editor.pressSequentially('second step');
    await expect(editor).toContainText('Hi {{contact.first_name}}, the price is final.');
    await expect(editor.locator('strong')).toHaveText('final');

    // La vista previa con un contacto: con formato, y el nombre tal cual (sus asteriscos no son cursiva).
    await modal.getByLabel('Preview').selectOption(ws.contact.id);
    const preview = modal.getByTestId('template-preview-body');
    await expect(preview).toContainText('Hi Ana *VIP*, the price is final.');
    await expect(preview.locator('strong')).toHaveText('final');
    await expect(preview.locator('li')).toHaveCount(2);
    await expect(preview.locator('em')).toHaveCount(0);

    const created = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-templates') && r.request().method() === 'POST');
    await modal.getByRole('button', { name: 'Create', exact: true }).click();
    const saved = (await (await created).json()) as Tpl;
    expect(saved.body_format).toBe('md');
    expect(saved.body).toContain('{{contact.first_name}}');
    expect(saved.body).toContain('**final**');
    await expect(modal).toBeHidden();
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();

    // En el composer del contacto: la plantilla entra con negrita y lista, y sale así.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form.getByTestId('timeline-email-signature-toggle')).toBeVisible();
    await form.getByLabel('Template', { exact: true }).selectOption(saved.id);
    const body = form.getByTestId('timeline-email-editor');
    await expect(body).toContainText('Hi Ana *VIP*, the price is final.');
    await expect(body.locator('strong')).toHaveText('final');
    await expect(body.locator('li')).toHaveCount(2);
    await expect(body.locator('em')).toHaveCount(0);
    await expect(form.getByTestId('timeline-subject')).toHaveValue('About the plan');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const payload = res.request().postDataJSON() as { body: string; bodyFormat: string };
    expect(payload.bodyFormat).toBe('md');
    expect(payload.body).toContain('**final**');
    expect(payload.body).toContain('Ana \\*VIP\\*');
    const thread = page.locator('.em-thread').filter({ hasText: 'About the plan' });
    await expect(thread.getByTestId('email-body-rich').locator('strong')).toHaveText('final');
    await expect(thread.getByTestId('email-body-rich')).toContainText('Ana *VIP*');
  } finally {
    await ws.ctx.close();
  }
});

test('una plantilla de antes (texto plano) se lee igual, y un snippet con formato se suma al cuerpo', async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const ws = await workspace(browser, baseURL!, 'plain');
  const page = await ws.ctx.newPage();
  try {
    // Creada por la API de siempre, sin bodyFormat: texto plano con signos que el markdown tomaría por formato.
    const old = await ok<Tpl>(ws.ctx.request.post('/api/crm/email-templates', { data: { name: `Old ${ws.tag}`, subject: 'Prices', body: 'Hi {{contact.first_name}},\n2 * 3 * 4 is _not_ a formula.\n- not a list' } }));
    expect(old.body_format).toBe('text');
    const snippet = await ok<Tpl>(
      ws.ctx.request.post('/api/crm/email-templates', { data: { kind: 'snippet', name: `Agenda ${ws.tag}`, body: 'Pick a time in [my calendar](https://example.com/agenda).', bodyFormat: 'md' } }),
    );
    expect(snippet.body_format).toBe('md');

    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form.getByTestId('timeline-email-signature-toggle')).toBeVisible();
    await form.getByLabel('Template', { exact: true }).selectOption(old.id);
    const body = form.getByTestId('timeline-email-editor');
    await expect(body).toContainText('2 * 3 * 4 is _not_ a formula.');
    await expect(body).toContainText('- not a list');
    await expect(body.locator('em, strong, li')).toHaveCount(0);
    await form.getByLabel('Snippet', { exact: true }).selectOption(snippet.id);
    await expect(body.getByRole('link', { name: 'my calendar' })).toBeVisible();
    await expect(body).toContainText('2 * 3 * 4 is _not_ a formula.');

    // Abrirla en Plantillas la muestra tal cual se lee, y guardarla la deja con formato sin cambiarle una letra.
    await page.goto('/en/app/crm/templates', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: `Old ${ws.tag}`, exact: true }).click();
    const modal = page.getByRole('dialog');
    const editor = modal.getByTestId('template-body-editor');
    await expect(editor).toContainText('2 * 3 * 4 is _not_ a formula.');
    await expect(editor.locator('em, strong, li')).toHaveCount(0);
    const patched = page.waitForResponse((r) => r.url().includes(`/api/crm/email-templates/${old.id}`) && r.request().method() === 'PATCH');
    await modal.getByRole('button', { name: 'Save', exact: true }).click();
    const after = (await (await patched).json()) as Tpl;
    expect(after.body_format).toBe('md');
    const rendered = await ok<{ body: string }>(ws.ctx.request.post('/api/crm/email-templates/preview', { data: { body: after.body, bodyFormat: 'md', contactId: ws.contact.id } }));
    expect(rendered.body).toContain('2 \\* 3 \\* 4');

    // La lista de snippets muestra el texto, sin las marcas del link.
    await page.getByRole('tab', { name: /Snippets/ }).click();
    const row = page.locator('tr').filter({ hasText: `Agenda ${ws.tag}` });
    await expect(row).toContainText('Pick a time in my calendar.');
    await expect(row).not.toContainText('](');
  } finally {
    await ws.ctx.close();
  }
});

test('el editor de plantillas en los cinco aspectos, a 390 y 1280: nada se sale y lo que se toca mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks');
  await ok(ws.ctx.request.post('/api/crm/email-templates', { data: { name: `Looks ${ws.tag}`, subject: 'A subject', body: 'Hi {{contact.first_name | there}}, this is **bold** and a [link](https://example.com/a-very-long-link-that-should-wrap-inside-the-editor-and-not-push-the-page).', bodyFormat: 'md' } }));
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
      await page.goto('/en/app/crm/templates', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await page.getByRole('button', { name: `Looks ${ws.tag}`, exact: true }).click();
      const modal = page.getByRole('dialog');
      await expect(modal).toBeVisible();
      const editor = modal.getByTestId('template-body-editor');
      await expect(editor.locator('strong')).toHaveText('bold');
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${where}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${where}: el modal scrollea de costado`).toBe(true);
      const controls = {
        bold: modal.getByTestId('rte-fixed-toolbar').locator('[data-format="bold"]'),
        link: modal.getByTestId('rte-fixed-toolbar').locator('[data-format="link"]'),
        variable: modal.getByRole('button', { name: 'contact.first_name', exact: true }),
      };
      for (const [name, control] of Object.entries(controls)) {
        await control.scrollIntoViewIfNeeded();
        const box = (await control.boundingBox())!;
        expect(box, `${where}: ${name} no está a la vista`).toBeTruthy();
        expect(box.x, `${where}: ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${where}: ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        if (phone) expect(box.height, `${where}: ${name} mide menos de 40px de alto`).toBeGreaterThanOrEqual(39.5);
      }
      const box = (await editor.boundingBox())!;
      expect(box.x + box.width, `${where}: el cuerpo se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      // Esc cierra el modal.
      await modal.getByPlaceholder('Name').press('Escape');
      await expect(modal).toBeHidden();
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
