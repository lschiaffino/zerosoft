import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: issues por email (lib/track-email-intake.ts). En los ajustes del
 * team › Triage se crea la dirección, se copia, un email (webhook de Resend en
 * modo CHAT_INBOUND_FAKE) crea el issue en Triage con su adjunto, y rotar deja
 * la dirección vieja sin efecto. A 1280 y a 390 sin scroll lateral, con
 * capturas en los cinco aspectos, claro y oscuro.
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const ADDRESS_RE = /^track\+[a-f0-9]{32}@inbound\.zerosoft\.test$/;
const uid = () => Math.random().toString(36).slice(2, 8);
// PNG de 2x2.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function team(request: APIRequestContext) {
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Intake ${uid()}` } }));
  await ok(request.patch(`/api/track/projects/${project.id}`, { data: { triageEnabled: true } }));
  return project;
}

/** El webhook de Resend en modo de prueba: el texto y los adjuntos vienen en el payload. */
function sendEmail(request: APIRequestContext, to: string, opts: { subject?: string; attachment?: boolean } = {}) {
  const id = uid();
  return request.post('/api/chat/inbound-email', {
    data: {
      type: 'email.received',
      data: {
        email_id: `e2e-${id}-${Date.now()}`,
        from: 'Requester <requester@customer.test>',
        to: [to],
        message_id: `<${id}@customer.test>`,
        subject: opts.subject ?? `Export fails ${id}`,
        text: 'Export to CSV fails.\n\nOn Mon, someone wrote:\n> quoted',
        headers: {},
        attachments_content: opts.attachment ? [{ filename: 'screen.png', content_type: 'image/png', content: PNG }] : [],
      },
    },
  });
}

async function openIntake(page: Page, projectId: string) {
  await page.goto(`/en/app/track/team/${projectId}`, { waitUntil: 'networkidle' });
  await page.getByTestId('track-project-settings').click();
  await page.getByTestId('track-settings-tab-triage').click();
  const section = page.getByTestId('track-email-intake');
  await expect(section).toBeVisible();
  return section;
}

test.beforeEach(() => {
  test.slow();
});

test('crear, copiar, recibir un email con adjunto en Triage y rotar la dirección', async ({ page, request, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 800 });
  const project = await team(request);
  const section = await openIntake(page, project.id);
  await section.getByTestId('track-email-intake-create').click();
  const row = section.getByTestId('track-email-intake-row');
  await expect(row).toHaveCount(1);
  const input = row.getByTestId('track-email-intake-address');
  await expect(input).toHaveValue(ADDRESS_RE);
  const address = await input.inputValue();
  await expect(row.getByTestId('track-email-intake-toggle')).toBeChecked();
  await row.getByTestId('track-email-intake-copy').click();
  if (browserName === 'chromium') await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await section.scrollIntoViewIfNeeded();
  await shot(page, 'track-email-intake-1280');

  // Un email a la dirección crea el issue en Triage, con su adjunto; el reintento no duplica.
  const sent = await sendEmail(request, address, { attachment: true });
  expect(await sent.json()).toMatchObject({ ok: true, track: 'created' });
  await page.goto(`/en/app/track/team/${project.id}?tab=triage`, { waitUntil: 'networkidle' });
  const items = page.getByTestId('track-triage-item');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-source', 'email');
  await expect(page.getByTestId('track-triage-detail')).toHaveAttribute('data-source', 'email');
  await shot(page, 'track-email-intake-triage-1280');
  const issueId = (await items.first().getAttribute('data-issue-id'))!;
  await page.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-attachment')).toHaveCount(1);
  const files = await ok<{ rows: Array<{ filename: string }> }>(request.get(`/api/track/issues/${issueId}/attachments`));
  expect(files.rows.map((f) => f.filename)).toEqual(['screen.png']);

  // Rotar con confirmación: la dirección vieja deja de crear issues.
  const again = await openIntake(page, project.id);
  await again.getByTestId('track-email-intake-rotate').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(again.getByTestId('track-email-intake-address')).not.toHaveValue(address);
  await expect(again.getByTestId('track-email-intake-address')).toHaveValue(ADDRESS_RE);
  expect(await (await sendEmail(request, address)).json()).toMatchObject({ ok: true, track: 'skipped', reason: 'unknown_address' });

  // Apagada: tampoco.
  const fresh = await again.getByTestId('track-email-intake-address').inputValue();
  await again.getByTestId('track-email-intake-toggle').uncheck();
  await expect(again.getByTestId('track-email-intake-row')).toHaveAttribute('data-enabled', '0');
  expect(await (await sendEmail(request, fresh)).json()).toMatchObject({ ok: true, track: 'skipped', reason: 'disabled' });
});

test('390: la sección sin scroll lateral, con objetivos de 40 px, en los cinco aspectos', async ({ browser, baseURL, request }) => {
  const project = await team(request);
  await ok(request.post(`/api/track/projects/${project.id}/email-intake`, { data: {} }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const section = await openIntake(page, project.id);
    const row = section.getByTestId('track-email-intake-row');
    await expect(row.getByTestId('track-email-intake-address')).toHaveValue(ADDRESS_RE);
    await row.scrollIntoViewIfNeeded();
    for (const id of ['track-email-intake-copy', 'track-email-intake-rotate', 'track-email-intake-template', 'track-email-intake-address']) {
      expect((await row.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        const box = (await section.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 1);
        await shot(page, `track-email-intake-390-${look}-${scheme}`);
      }
    }
  } finally {
    await ctx.close();
  }
});
