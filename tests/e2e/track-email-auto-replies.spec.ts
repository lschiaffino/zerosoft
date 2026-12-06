import fs from 'fs';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: respuestas automáticas de la entrada por email (lib/track-email-reply.ts, como Linear Asks). En los ajustes
 * del team › Triage, una dirección nueva las trae prendidas (recibido, completado, cancelado); se apagan y prenden,
 * el editor de mensajes guarda un texto propio y Esc lo cierra sin cerrar los ajustes. Un email con DMARC aprobado
 * (webhook de Resend en modo CHAT_INBOUND_FAKE) recibe "recibido" con ese texto (capturado sin Resend), y el issue
 * lo muestra en el panel de quien lo pidió. A 1280 y 390 sin scroll lateral, objetivos de 40 px en el teléfono, en
 * los cinco aspectos, claro y oscuro.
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

function inbound(request: APIRequestContext, to: string, subject: string) {
  const id = uid();
  return request.post('/api/chat/inbound-email', {
    data: {
      type: 'email.received',
      data: {
        email_id: `e2e-${id}-${Date.now()}`,
        from: 'Requester <requester@customer.test>',
        to: [to],
        message_id: `<${id}@customer.test>`,
        subject,
        text: 'Export to CSV fails.',
        headers: {},
        authentication: { spf: 'pass', dkim: 'pass', dmarc: 'pass' },
        attachments_content: [],
      },
    },
  });
}

function captured(subject: string): Array<{ text: string; from?: string }> {
  const file = process.env.E2E_MAIL_FILE;
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { subject: string; text: string; from?: string })
    .filter((m) => m.subject === subject);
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
      await shot(page, `track-email-auto-${name}-${look}-${scheme}`);
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test.beforeEach(() => {
  test.slow();
});

test('respuestas automáticas: prender, apagar, texto propio y "recibido" al remitente (1280)', async ({ page, request }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Auto ${uid()}` } }));
  await ok(request.patch(`/api/track/projects/${project.id}`, { data: { triageEnabled: true } }));
  const address = await ok<{ address: string }>(request.post(`/api/track/projects/${project.id}/email-intake`, { data: {} }));

  const section = await openIntake(page, project.id);
  const auto = section.getByTestId('track-email-intake-auto');
  for (const kind of ['created', 'done', 'canceled']) await expect(auto.getByTestId(`track-email-intake-auto-${kind}`)).toBeChecked();
  await auto.getByTestId('track-email-intake-auto-canceled').uncheck();
  await expect(auto.getByTestId('track-email-intake-auto-canceled')).not.toBeChecked();
  await expect(auto.getByTestId('track-email-intake-auto-canceled')).toBeEnabled();
  await auto.getByTestId('track-email-intake-auto-canceled').check();
  await expect(auto.getByTestId('track-email-intake-auto-canceled')).toBeChecked();

  // El editor de mensajes: Esc lo cierra sin cerrar los ajustes; guardar deja el texto propio.
  const editor = auto.getByTestId('track-email-intake-auto-edit');
  await editor.locator('summary').click();
  await expect(editor).toHaveAttribute('open', '');
  const created = auto.getByTestId('track-email-intake-auto-text-created');
  // El texto que sale hoy (el de siempre) está para editar.
  const original = await created.inputValue();
  expect(original).toContain('{id}');
  await created.fill('Draft that is thrown away');
  await created.press('Escape');
  await expect(editor).not.toHaveAttribute('open', '');
  await expect(page.getByTestId('track-project-drawer')).toBeVisible();
  await editor.locator('summary').click();
  await expect(created).toHaveValue(original);
  await created.fill('Thanks, we got it. Reference {id}.');
  await shot(page, 'track-email-auto-1280-editor');
  await auto.getByTestId('track-email-intake-auto-save').click();
  await expect(editor).not.toHaveAttribute('open', '');
  await looks(page, auto, '1280');

  // Un email con DMARC aprobado: sale "recibido" con el texto propio y el issue lo muestra.
  const subject = `Export fails ${uid()}`;
  expect(await (await inbound(request, address.address, subject)).json()).toMatchObject({ ok: true, track: 'created' });
  const issueId = await issueByTitle(project.id, subject);
  expect(issueId).toBeTruthy();
  const mails = captured(`Re: ${subject}`);
  expect(mails).toHaveLength(1);
  expect(mails[0].text).toMatch(/^Thanks, we got it\. Reference [A-Z0-9]+-\d+\./);
  const panel = page.getByTestId('track-issue-requester');
  await expect(async () => {
    await page.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
    await expect(panel).toBeVisible({ timeout: 30_000 });
  }).toPass({ timeout: 180_000 });
  await expect(panel.getByTestId('track-issue-requester-auto')).toHaveAttribute('data-kinds', 'created');
  await panel.scrollIntoViewIfNeeded();
  await shot(page, 'track-email-auto-1280-requester');
});

test('390: respuestas automáticas con el editor abierto, sin scroll lateral y con objetivos de 40 px, en los cinco aspectos', async ({ browser, baseURL, request }) => {
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Auto ${uid()}` } }));
  await ok(request.post(`/api/track/projects/${project.id}/email-intake`, { data: {} }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    const section = await openIntake(page, project.id);
    const auto = section.getByTestId('track-email-intake-auto');
    await auto.getByTestId('track-email-intake-auto-edit').locator('summary').click();
    await looks(page, auto, '390', [auto.getByTestId('track-email-intake-auto-save'), auto.getByTestId('track-email-intake-auto-text-done')]);
  } finally {
    await ctx.close();
  }
});
