import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import fs from 'fs';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM: el cuerpo del email con formato, como en HubSpot. Negrita, listas y links con texto desde la barra del
 * editor; el email sale con ese formato, se lee igual en el hilo y lleva su versión en texto plano.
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
  const email = `${label}-${tag}@crm-rich-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Rich ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Rich ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

test('email con negrita, lista y link: sale con formato y se lee igual en el hilo', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'send');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.patch('/api/crm/email-settings/personal', { data: { signature: 'Ana Seller\nSales * Rich Inc.' } }));
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    const editor = form.getByTestId('timeline-email-editor');
    const bar = form.getByTestId('rte-fixed-toolbar');
    await expect(bar).toBeVisible();
    // La firma guardada ya está a la vista (se agrega al mandar).
    await expect(form.getByTestId('timeline-email-signature')).toContainText('Ana Seller');
    // En un email no se menciona a nadie del workspace.
    await expect(bar.locator('[data-format="mention"]')).toHaveCount(0);

    const subject = `Rich ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await editor.click();
    await editor.pressSequentially('The price is ');
    await bar.locator('[data-format="bold"]').click();
    await editor.pressSequentially('final');
    await bar.locator('[data-format="bold"]').click();
    await editor.pressSequentially(' and 2 * 3 stays as typed.');
    await editor.press('Enter');
    await bar.locator('[data-format="slash.bullet"]').click();
    await editor.pressSequentially('first item');
    await editor.press('Enter');
    await editor.pressSequentially('second item');
    await editor.press('Enter');
    await editor.press('Enter');
    // Un link con texto: se elige el texto y se le pone el destino desde la barra.
    await editor.pressSequentially('See the plan');
    for (let i = 0; i < 'the plan'.length; i++) await editor.press('Shift+ArrowLeft');
    await bar.locator('[data-format="link"]').click();
    const linkInput = form.locator('input.track-rte-link');
    await expect(linkInput).toBeFocused();
    await linkInput.fill('https://example.com/plan');
    await linkInput.press('Enter');
    await expect(editor.getByRole('link', { name: 'the plan' })).toBeVisible();

    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const payload = res.request().postDataJSON() as { body: string; bodyFormat: string };
    expect(payload.bodyFormat).toBe('md');
    expect(payload.body).toContain('**final**');
    expect(payload.body).toMatch(/^- first item$/m);
    expect(payload.body).toContain('[the plan](https://example.com/plan)');
    await expect(form).toHaveCount(0);

    // En el hilo, el email se lee con su formato y la firma al final (su asterisco no arma una lista).
    const thread = page.locator('.em-thread').filter({ hasText: subject });
    await expect(thread).toBeVisible();
    const body = thread.getByTestId('email-body-rich');
    await expect(body.locator('strong')).toHaveText('final');
    await expect(body.locator('ul > li')).toHaveCount(2);
    await expect(body.getByRole('link', { name: 'the plan' })).toHaveAttribute('href', 'https://example.com/plan');
    await expect(body).toContainText('2 * 3 stays as typed.');
    await expect(body).toContainText('Sales * Rich Inc.');

    // Lo que salió lleva una versión en texto plano sin marcas, con el destino del link.
    const mailFile = process.env.E2E_MAIL_FILE;
    if (mailFile && fs.existsSync(mailFile)) {
      const line = fs
        .readFileSync(mailFile, 'utf8')
        .split('\n')
        .filter((l) => l.includes(subject))
        .pop();
      expect(line, 'el email no quedó en el archivo de la corrida').toBeTruthy();
      const text = (JSON.parse(line!) as { text: string }).text;
      expect(text).toContain('The price is final and 2 * 3 stays as typed.');
      expect(text).toContain('- first item\n- second item');
      expect(text).toContain('See the plan (https://example.com/plan)');
      expect(text.endsWith('Ana Seller\nSales * Rich Inc.')).toBe(true);
      expect(text).not.toContain('**');
    }

    // Un email en texto plano por la API (sin bodyFormat) no se toca: los asteriscos quedan como se escribieron.
    const plainSubject = `Plain ${ws.tag}`;
    await ok(ws.ctx.request.post('/api/crm/emails', { data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: plainSubject, body: 'Price: **10** each' } }));
    await page.reload({ waitUntil: 'networkidle' });
    const plain = page.locator('.em-thread').filter({ hasText: plainSubject });
    await expect(plain).toContainText('Price: **10** each');
    await expect(plain.getByTestId('email-body-rich')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('el HTML crudo en un email con formato no corre, ni en el hilo ni al mandarlo', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'safe');
  const page = await ws.ctx.newPage();
  try {
    const subject = `Safe ${ws.tag}`;
    await ok(
      ws.ctx.request.post('/api/crm/emails', {
        data: {
          recordType: 'contact',
          recordId: ws.contact.id,
          to: ws.contactEmail,
          subject,
          bodyFormat: 'md',
          body: 'Hello <img src=x onerror="window.__rich=1"> [bad](javascript:alert(1)) [ok](https://example.test)',
        },
      }),
    );
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body).toBeVisible();
    await expect(body.locator('img')).toHaveCount(0);
    await expect(body.locator('a[href^="javascript"]')).toHaveCount(0);
    await expect(body.getByRole('link', { name: 'ok' })).toHaveAttribute('href', 'https://example.test');
    expect(await page.evaluate(() => (window as unknown as { __rich?: number }).__rich)).toBeUndefined();
    // Un formato que la API no conoce se rechaza.
    const refused = await ws.ctx.request.post('/api/crm/emails', {
      data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: 's', body: '<b>x</b>', bodyFormat: 'html' },
    });
    expect(refused.status()).toBe(400);
  } finally {
    await ws.ctx.close();
  }
});

test('en el teléfono: la barra de formato se toca bien y un email programado guarda su formato', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const ws = await workspace(browser, baseURL!, 'phone', true);
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    await expect(form).toBeVisible();
    const editor = form.getByTestId('timeline-email-editor');
    const bar = form.getByTestId('rte-fixed-toolbar');
    const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(view.scroll).toBeLessThanOrEqual(view.client);
    for (const b of await bar.getByRole('button').all()) {
      const box = (await b.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(39.5);
      expect(box.x + box.width).toBeLessThanOrEqual(view.client + 1);
    }

    const subject = `Later rich ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await editor.click();
    await bar.locator('[data-format="bold"]').click();
    await editor.pressSequentially('Important');
    await bar.locator('[data-format="bold"]').click();
    await editor.pressSequentially(' news with-a-very-long-unbroken-word-that-should-wrap-inside-the-editor-and-not-push-the-page-sideways');
    expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await form.getByTestId('timeline-email-when').selectOption('tomorrowMorning');
    const scheduled = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await scheduled).status()).toBe(201);

    const item = page.getByTestId('crm-scheduled-emails').getByTestId('crm-scheduled-email');
    await expect(item).toHaveCount(1);
    await item.getByTestId('crm-scheduled-email-send-now').click();
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body.locator('strong')).toHaveText('Important');
    const after = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(after.scroll).toBeLessThanOrEqual(after.client);
  } finally {
    await ws.ctx.close();
  }
});
