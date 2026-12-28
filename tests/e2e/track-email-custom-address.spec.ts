import fs from 'fs';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: la dirección propia del equipo en la entrada por email (lib/track-email-intake.ts y
 * lib/track-email-domains.ts, como las "custom email addresses" de Linear Asks). En los ajustes del team › Triage se
 * carga soporte@…, la fila espera el primer email reenviado y lo marca cuando llega (webhook de Resend en modo
 * CHAT_INBOUND_FAKE), muestra el código de confirmación de Gmail, la guía de reenvío se abre y cierra, Esc cancela el
 * cambio, y el dominio de salida (proveedor y DNS simulados con TRACK_EMAIL_DOMAINS_FAKE) muestra sus registros,
 * queda pendiente sin DNS y verificado con DNS: desde ahí la respuesta al remitente sale desde la dirección propia. A
 * 1280 y 390 sin scroll lateral, objetivos de 40 px en el teléfono, en los cinco aspectos, claro y oscuro.
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** El webhook de Resend en modo de prueba: reenviado desde la dirección propia (to) a la de entrada (received_for). */
function inbound(request: APIRequestContext, opts: { to: string[]; receivedFor: string; from?: string; subject?: string; dmarc?: boolean }) {
  const id = uid();
  return request.post('/api/chat/inbound-email', {
    data: {
      type: 'email.received',
      data: {
        email_id: `e2e-${id}-${Date.now()}`,
        from: opts.from ?? 'Requester <requester@customer.test>',
        to: opts.to,
        received_for: [opts.receivedFor],
        message_id: `<${id}@customer.test>`,
        subject: opts.subject ?? `Export fails ${id}`,
        text: 'Export to CSV fails.',
        headers: {},
        ...(opts.dmarc ? { authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' } } : {}),
        attachments_content: [],
      },
    },
  });
}

function capturedFrom(subject: string): string[] {
  const file = process.env.E2E_MAIL_FILE;
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { from?: string; subject: string })
    .filter((m) => m.subject === subject)
    .map((m) => m.from ?? '');
}

async function issueByTitle(projectId: string, title: string): Promise<string> {
  const db = e2eDb();
  try {
    const rows = (await db.execute({ sql: 'SELECT id FROM track_issues WHERE project_id = ? AND title = ?', args: [projectId, title] })).rows;
    return String(rows[0]?.id ?? '');
  } finally {
    db.close();
  }
}

async function openIntake(page: Page, projectId: string) {
  await page.goto(`/en/app/track/team/${projectId}`, { waitUntil: 'networkidle' });
  const tab = page.getByTestId('track-settings-tab-triage');
  // Un clic antes de que la página termine de hidratarse se pierde: se repite hasta que la pestaña queda elegida.
  await expect(async () => {
    if (!(await tab.isVisible())) await page.getByTestId('track-project-settings').click();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 5_000 });
  }).toPass({ timeout: 120_000 });
  const section = page.getByTestId('track-email-intake');
  await expect(section).toBeVisible();
  return section;
}

async function looks(page: Page, target: Locator, name: string, tall: Locator[] = []) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.dataset.look])).toEqual([scheme === 'dark', look]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      for (const el of tall) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await target.scrollIntoViewIfNeeded();
      await shot(page, `track-email-custom-${name}-${look}-${scheme}`);
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test.beforeEach(() => {
  test.slow();
});

test('dirección propia: reenvío, código de Gmail, DNS y respuestas desde ella (1280)', async ({ page, request }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Custom ${uid()}` } }));
  await ok(request.patch(`/api/track/projects/${project.id}`, { data: { triageEnabled: true } }));
  const address = await ok<{ id: string; address: string }>(request.post(`/api/track/projects/${project.id}/email-intake`, { data: {} }));
  const tag = uid();
  const pending = `support@${tag}.customer.test`;

  const section = await openIntake(page, project.id);
  const custom = section.getByTestId('track-email-intake-custom');
  await expect(custom).toBeVisible();
  // Una dirección nuestra no vale.
  await custom.getByTestId('track-email-intake-custom-input').fill('help@inbound.zerosoft.test');
  // Guardar se habilita con texto: la página ya está hidratada y Enter no hace un envío nativo del formulario.
  await expect(custom.getByTestId('track-email-intake-custom-save')).toBeEnabled();
  await custom.getByTestId('track-email-intake-custom-input').press('Enter');
  await expect(custom.getByRole('alert')).toBeVisible();
  await custom.getByTestId('track-email-intake-custom-input').fill(pending);
  await custom.getByTestId('track-email-intake-custom-input').press('Enter');
  await expect(custom.getByTestId('track-email-intake-custom-email')).toHaveText(pending);
  await expect(custom.getByTestId('track-email-intake-custom-status')).toHaveAttribute('data-state', 'waiting');
  await expect(custom.getByTestId('track-email-intake-replies')).toHaveAttribute('data-state', 'none');

  // Esc cancela un cambio sin guardar.
  await custom.getByTestId('track-email-intake-custom-edit').click();
  await custom.getByTestId('track-email-intake-custom-input').fill('other@customer.test');
  await custom.getByTestId('track-email-intake-custom-input').press('Escape');
  await expect(custom.getByTestId('track-email-intake-custom-input')).toHaveCount(0);
  await expect(custom.getByTestId('track-email-intake-custom-email')).toHaveText(pending);

  // La guía de reenvío se abre y se cierra.
  const guide = custom.getByTestId('track-email-intake-guide');
  await guide.locator('summary').click();
  await expect(guide).toHaveAttribute('open', '');
  await shot(page, 'track-email-custom-1280-guide');
  await guide.locator('summary').press('Enter');
  await expect(guide).not.toHaveAttribute('open', '');

  // El código de confirmación de Gmail llega a la dirección de entrada: se ve y no crea un issue.
  expect(
    await (await inbound(request, { to: [address.address], receivedFor: address.address, from: 'Gmail Team <forwarding-noreply@google.com>', subject: '(#246813579) Gmail Forwarding Confirmation', dmarc: true })).json(),
  ).toMatchObject({ ok: true, track: 'skipped', reason: 'forwarding_confirmation' });
  // Un email reenviado desde la dirección propia: el reenvío anda.
  expect(await (await inbound(request, { to: [`Support <${pending}>`], receivedFor: address.address })).json()).toMatchObject({ ok: true, track: 'created' });
  const again = await openIntake(page, project.id);
  const row = again.getByTestId('track-email-intake-custom');
  await expect(row.getByTestId('track-email-intake-custom-status')).toHaveAttribute('data-state', 'receiving');
  await expect(row.getByTestId('track-email-intake-gmail-code')).toContainText('246813579');

  // Responder desde la dirección propia: sin DNS queda pendiente, con los registros a cargar.
  await row.getByTestId('track-email-intake-dns-setup').click();
  const replies = row.getByTestId('track-email-intake-replies');
  await expect(replies).toHaveAttribute('data-state', 'pending');
  expect(await row.getByTestId('track-email-intake-dns-record').count()).toBeGreaterThanOrEqual(2);
  await row.getByTestId('track-email-intake-dns-check').click();
  await expect(row.getByTestId('track-email-intake-dns-reason')).toBeVisible();
  await expect(replies).toHaveAttribute('data-state', 'pending');
  await looks(page, row, '1280-pending');

  // Otra dirección propia, con el DNS cargado: queda verificada.
  const ready = `support@dns-ok.${tag}.customer.test`;
  await row.getByTestId('track-email-intake-custom-edit').click();
  await row.getByTestId('track-email-intake-custom-input').fill(ready);
  await row.getByTestId('track-email-intake-custom-save').click();
  await expect(row.getByTestId('track-email-intake-custom-email')).toHaveText(ready);
  await expect(row.getByTestId('track-email-intake-custom-status')).toHaveAttribute('data-state', 'waiting');
  await row.getByTestId('track-email-intake-dns-setup').click();
  await expect(replies).toHaveAttribute('data-state', 'pending');
  await row.getByTestId('track-email-intake-dns-check').click();
  await expect(replies).toHaveAttribute('data-state', 'verified');
  await looks(page, row, '1280-verified');

  // La respuesta al remitente sale desde la dirección propia.
  const subject = `Login loop ${uid()}`;
  const created = (await (await inbound(request, { to: [ready], receivedFor: address.address, subject })).json()) as { track: string };
  expect(created.track).toBe('created');
  const issueId = await issueByTitle(project.id, subject);
  expect(issueId, 'issue from the forwarded email').toBeTruthy();
  const sent = await request.post('/api/track/email-replies', { data: { issueId, body: 'We are on it.', nonce: `n${uid()}${uid()}` } });
  expect(sent.status(), await sent.text()).toBe(201);
  expect(capturedFrom(`Re: ${subject}`)).toEqual([expect.stringContaining(`<${ready}>`)]);
});

test('390: la dirección propia con DNS pendiente sin scroll lateral y con objetivos de 40 px, en los cinco aspectos', async ({ browser, baseURL, request }) => {
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Custom ${uid()}` } }));
  const address = await ok<{ id: string }>(request.post(`/api/track/projects/${project.id}/email-intake`, { data: {} }));
  const long = `customer-support-requests@${uid()}.a-rather-long-company-domain.customer.test`;
  await ok(request.patch(`/api/track/projects/${project.id}/email-intake`, { data: { addressId: address.id, customEmail: long } }));
  await ok(request.patch(`/api/track/projects/${project.id}/email-intake`, { data: { addressId: address.id, replyDomain: 'setup' } }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const section = await openIntake(page, project.id);
    const row = section.getByTestId('track-email-intake-custom');
    await expect(row.getByTestId('track-email-intake-replies')).toHaveAttribute('data-state', 'pending');
    await row.getByTestId('track-email-intake-guide').locator('summary').click();
    await looks(page, row, '390', [row.getByTestId('track-email-intake-custom-edit'), row.getByTestId('track-email-intake-dns-check')]);
    for (const rec of await row.getByTestId('track-email-intake-dns-record').all()) {
      const box = (await rec.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 1);
    }
  } finally {
    await ctx.close();
  }
});
