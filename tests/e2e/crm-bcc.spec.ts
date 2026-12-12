import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM › Ajustes › Integraciones › Dirección BCC y de reenvío (como la de
 * HubSpot): cada persona ve y copia su dirección; un email mandado con esa
 * dirección en CCO (webhook de Resend en modo CHAT_INBOUND_FAKE) queda en el
 * timeline del contacto; rotar deja la dirección vieja sin efecto; el admin
 * elige qué pasa con los destinatarios que no son contactos. A 1280 y 390,
 * sin scroll lateral. Los contactos son únicos de cada corrida y el ajuste del
 * workspace demo vuelve a como estaba.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const ADDRESS_RE = /^crm\+[a-f0-9]{32}@inbound\.zerosoft\.test$/;
const DEMO = 'demo@zerosoft.ai';

test.describe.configure({ mode: 'serial', timeout: 150_000 });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** El webhook de Resend en modo de prueba: nuestra dirección llega en received_for (CCO). */
async function sendBcc(request: APIRequestContext, address: string, to: string, attachments: Array<{ filename: string; content_type: string; content: string }> = []) {
  const id = uid();
  const res = await request.post('/api/chat/inbound-email', {
    data: {
      type: 'email.received',
      data: {
        email_id: `e2e-bcc-${id}-${Date.now()}`,
        from: `Demo <${DEMO}>`,
        to: [to],
        received_for: [address],
        message_id: `<${id}@bcc-e2e.io>`,
        subject: `Proposal ${id}`,
        text: 'Here is the proposal.',
        headers: {},
        ...(attachments.length ? { attachments_content: attachments } : {}),
      },
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()) as { ok: boolean; crm?: string; reason?: string };
}

async function openSection(page: Page) {
  await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="crm-bcc"]');
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByTestId('crm-bcc')).toBeVisible();
  return section;
}

let original: 'create' | 'ignore' = 'create';
let originalDeal: 'recent_open' | 'none' = 'recent_open';
test.beforeAll(async ({ playwright }) => {
  const req = await playwright.request.newContext({ baseURL: `http://localhost:${Number(process.env.E2E_PORT) || 3210}` });
  const res = await req.get('/api/crm/email-settings');
  if (res.ok()) {
    const body = (await res.json()) as { bccUnknown?: 'create' | 'ignore'; bccDeal?: 'recent_open' | 'none' };
    original = body.bccUnknown ?? 'create';
    originalDeal = body.bccDeal ?? 'recent_open';
  }
  await req.dispose();
});
test.afterAll(async ({ playwright }) => {
  const req = await playwright.request.newContext({ baseURL: `http://localhost:${Number(process.env.E2E_PORT) || 3210}` });
  await req.patch('/api/crm/email-settings', { data: { bccUnknown: original, bccDeal: originalDeal } });
  await req.dispose();
});

test('ver y copiar la dirección, registrar un email en CCO en el timeline y rotar', async ({ page, request, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 900 });
  const section = await openSection(page);
  const input = section.getByTestId('crm-bcc-address');
  await expect(input).toHaveValue(ADDRESS_RE);
  const address = await input.inputValue();
  await section.getByTestId('crm-bcc-copy').click();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);

  const contactEmail = `buyer-${uid()}@bcc-e2e.io`;
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Buyer', email: contactEmail } }));
  const pdf = { filename: 'proposal.pdf', content_type: 'application/pdf', content: Buffer.from('%PDF-1.4 e2e').toString('base64') };
  expect(await sendBcc(request, address, `Buyer <${contactEmail}>`, [pdf])).toEqual({ ok: true, crm: 'logged' });

  // El timeline está en la pestaña Actividades (la ficha abre en el Resumen).
  await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`, { waitUntil: 'networkidle' });
  await expect(page.locator('[data-testid="timeline-email-source"][data-source="bcc"]').first()).toBeVisible();
  // El adjunto queda en el email, servido por /api/files (storage privado) y descargable con la sesión.
  const attachment = page.getByTestId('email-attachment').getByRole('link');
  await expect(attachment).toHaveCount(1);
  const href = await attachment.getAttribute('href');
  expect(href).toMatch(/^\/api\/files\//);
  const file = await page.request.get(href!);
  expect(file.ok()).toBe(true);

  // Rotar: la dirección cambia y la vieja ya no registra.
  const section2 = await openSection(page);
  const rotated = page.waitForResponse((r) => r.url().endsWith('/api/crm/bcc-address') && r.request().method() === 'POST');
  await section2.getByTestId('crm-bcc-rotate').click();
  expect((await rotated).ok()).toBe(true);
  await expect(section2.getByTestId('crm-bcc-address')).not.toHaveValue(address);
  await expect(section2.getByTestId('crm-bcc-address')).toHaveValue(ADDRESS_RE);
  expect(await sendBcc(request, address, contactEmail)).toEqual({ ok: true, crm: 'skipped', reason: 'unknown_address' });
});

for (const width of [1280, 390] as const) {
  test(`admin: elige qué pasa con los destinatarios que no son contactos (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const section = await openSection(page);
    const target = original === 'ignore' ? 'create' : 'ignore';
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings') && r.request().method() === 'PATCH');
    await section.getByTestId(`crm-bcc-unknown-${target}`).check();
    expect((await saved).ok()).toBe(true);
    await expect(section.getByTestId('crm-bcc-error')).toHaveCount(0);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    const again = await openSection(page);
    await expect(again.getByTestId(`crm-bcc-unknown-${target}`)).toBeChecked();
    const back = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings') && r.request().method() === 'PATCH');
    await again.getByTestId(`crm-bcc-unknown-${original}`).check();
    expect((await back).ok()).toBe(true);
  });
}

for (const width of [1280, 390] as const) {
  test(`admin: elige a qué negocio se asocia el email (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const section = await openSection(page);
    const group = section.getByTestId('crm-bcc-deal');
    await expect(group.getByRole('radio')).toHaveCount(2);
    await expect(group.getByTestId(`crm-bcc-deal-${originalDeal}`)).toBeChecked();
    const target = originalDeal === 'none' ? 'recent_open' : 'none';
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings') && r.request().method() === 'PATCH');
    await group.getByTestId(`crm-bcc-deal-${target}`).check();
    const res = await saved;
    expect(res.ok()).toBe(true);
    expect(((await res.json()) as { bccDeal: string }).bccDeal).toBe(target);
    await expect(section.getByTestId('crm-bcc-error')).toHaveCount(0);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    // Queda guardado al volver; y se puede volver al de antes con el teclado.
    const again = await openSection(page);
    const radio = again.getByTestId(`crm-bcc-deal-${target}`);
    await expect(radio).toBeChecked();
    const back = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings') && r.request().method() === 'PATCH');
    await again.getByTestId(`crm-bcc-deal-${originalDeal}`).focus();
    await page.keyboard.press('Space');
    expect((await back).ok()).toBe(true);
    await expect(again.getByTestId(`crm-bcc-deal-${originalDeal}`)).toBeChecked();
  });
}
