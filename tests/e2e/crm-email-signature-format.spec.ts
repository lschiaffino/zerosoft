import { expect as baseExpect, test, type Browser } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: firma de email con formato, como la de HubSpot. En Ajustes › Integraciones la firma se escribe con negrita,
 * cursiva y links; el composer la muestra así y el email sale así. Una firma de antes, en texto plano, sigue igual.
 * Un workspace propio por test; nombres y direcciones inventados.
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

type Personal = { signature: string; signatureFormat: 'text' | 'md' };
const SETTINGS = '/api/crm/email-settings/personal';

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-signature-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Signature ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Sig ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

test('la firma se escribe con negrita, se guarda con formato, el composer la muestra así y el email sale así', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'rich');
  const page = await ws.ctx.newPage();
  try {
    expect(await ok<Personal>(ws.ctx.request.get(SETTINGS))).toMatchObject({ signature: '', signatureFormat: 'text' });
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    const input = setting.getByTestId('crm-email-signature-input');
    const bar = setting.getByTestId('rte-fixed-toolbar');
    await expect(bar).toBeVisible();
    await input.click();
    await bar.locator('[data-format="bold"]').click();
    await input.pressSequentially('Rita Seller');
    await bar.locator('[data-format="bold"]').click();
    await input.press('Enter');
    await input.pressSequentially(`Sales, Signature ${ws.tag}`);
    const patched = page.waitForResponse((r) => r.url().endsWith(SETTINGS) && r.request().method() === 'PATCH');
    await setting.getByTestId('crm-email-signature-save').click();
    expect((await patched).ok()).toBe(true);
    await expect(setting.locator('.saved-note')).toBeVisible();
    // Guardada con formato, y cada línea pegada a la anterior (sin la línea en blanco de un párrafo).
    const saved = await ok<Personal>(ws.ctx.request.get(SETTINGS));
    expect(saved.signatureFormat).toBe('md');
    expect(saved.signature).toContain('**Rita Seller**');
    expect(saved.signature).toContain(`\nSales, Signature ${ws.tag}`);
    expect(saved.signature).not.toContain('\n\n');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-email-signature-input').locator('strong, b')).toHaveText('Rita Seller');

    // El composer la muestra con su negrita, y el email sale con ella.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const preview = form.getByTestId('timeline-email-signature-text');
    await expect(preview.locator('strong')).toHaveText('Rita Seller');
    await expect(preview).toContainText(`Sales, Signature ${ws.tag}`);
    const subject = `With signature ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    await form.getByRole('textbox', { name: 'Body' }).fill('See you on Monday.');
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await sent).status()).toBe(201);
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body.locator('strong')).toHaveText('Rita Seller');
    await expect(body).toContainText('See you on Monday.');
    await expect(body).toContainText(`Sales, Signature ${ws.tag}`);

    // Vaciarla la borra: el composer vuelve a ofrecer agregar una.
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: '', signatureFormat: 'md' } }));
    expect(await ok<Personal>(ws.ctx.request.get(SETTINGS))).toMatchObject({ signature: '', signatureFormat: 'text' });
  } finally {
    await ws.ctx.close();
  }
});

test('una firma de antes, en texto plano, se lee igual en el composer y se abre tal cual en el editor', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'old');
  const page = await ws.ctx.newPage();
  try {
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: 'Rita Seller\nSales * Old Inc.' } }));
    expect(await ok<Personal>(ws.ctx.request.get(SETTINGS))).toMatchObject({ signature: 'Rita Seller\nSales * Old Inc.', signatureFormat: 'text' });
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const preview = page.locator('form.tl-composer').getByTestId('timeline-email-signature-text');
    await expect(preview).toContainText('Sales * Old Inc.');
    await expect(preview.locator('em, strong')).toHaveCount(0);

    // En Ajustes se abre como se leía (el asterisco no es formato) y al guardarla queda con formato, igual de legible.
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    const input = setting.getByTestId('crm-email-signature-input');
    await expect(input).toContainText('Sales * Old Inc.');
    await expect(input.locator('em, i')).toHaveCount(0);
    await input.click();
    await input.press('ControlOrMeta+End');
    await input.pressSequentially(' LLC');
    const patched = page.waitForResponse((r) => r.url().endsWith(SETTINGS) && r.request().method() === 'PATCH');
    await setting.getByTestId('crm-email-signature-save').click();
    expect((await patched).ok()).toBe(true);
    const saved = await ok<Personal>(ws.ctx.request.get(SETTINGS));
    expect(saved.signatureFormat).toBe('md');
    expect(saved.signature).toContain('Rita Seller');
    expect(saved.signature).toContain('Old Inc. LLC');
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(page.locator('form.tl-composer').getByTestId('timeline-email-signature-text')).toContainText('Sales * Old Inc. LLC');
  } finally {
    await ws.ctx.close();
  }
});

test('el editor de la firma en los cinco aspectos a 390: sin scroll lateral y lo que se toca mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    await ok(ws.ctx.request.patch(SETTINGS, { data: { signature: '**Rita Seller**\nSales\n[A long link that should wrap inside the card](https://example.com/a-long-link-in-the-signature-that-should-wrap)', signatureFormat: 'md' } }));
    const page = await ws.ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ws.ctx.request);
      await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const setting = page.getByTestId('crm-email-signature');
      await setting.scrollIntoViewIfNeeded();
      await expect(setting.getByTestId('crm-email-signature-input').locator('strong, b')).toHaveText('Rita Seller');
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: Ajustes scrollea de costado`).toBeLessThanOrEqual(view.client);
      const editor = (await setting.getByTestId('crm-email-signature-input').boundingBox())!;
      expect(editor.x + editor.width, `${look}: el editor se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      for (const b of await setting.getByTestId('rte-fixed-toolbar').getByRole('button').all()) {
        const box = (await b.boundingBox())!;
        expect(box.height, `${look}: un botón de la barra mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
      }
      const save = (await setting.getByTestId('crm-email-signature-save').boundingBox())!;
      expect(save.height, `${look}: Guardar mide menos de 40px`).toBeGreaterThanOrEqual(39.5);

      // Y la vista previa del composer: la firma con formato no desborda.
      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      const preview = page.locator('form.tl-composer').getByTestId('timeline-email-signature-text');
      await expect(preview.locator('strong')).toHaveText('Rita Seller');
      const v2 = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(v2.scroll, `${look}: el composer scrollea de costado`).toBeLessThanOrEqual(v2.client);
      const box = (await preview.boundingBox())!;
      expect(box.x + box.width, `${look}: la firma se sale por la derecha`).toBeLessThanOrEqual(v2.client + 1);
    }
  } finally {
    await ws.ctx.close();
  }
});
