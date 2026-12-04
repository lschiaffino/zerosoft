import fs from 'fs';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Track: responderle por email a quien creó un issue por la entrada de email
 * (lib/track-email-reply.ts). Un email (webhook de Resend en modo
 * CHAT_INBOUND_FAKE) crea el issue; el issue muestra quién lo pidió y
 * "Responder por email" manda solo lo escrito (capturado sin Resend), en el
 * hilo y con la dirección de respuesta del issue, y queda como comentario. Lo
 * que el remitente contesta a esa dirección vuelve como comentario; de otra
 * dirección, no. Esc cierra el formulario. A 1280 y a 390 sin scroll lateral,
 * áreas de 40 px en el teléfono y capturas en los cinco aspectos, claro y
 * oscuro.
 */

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function tallEnough(target: Locator) {
  const box = await target.boundingBox();
  expect(box, 'visible').not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(40);
}

/**
 * El webhook de Resend en modo de prueba. Si next dev se reinicia en el medio (conexión cortada), se manda de nuevo
 * con el mismo id de email: el servidor lo reclama por ese id y no lo procesa dos veces.
 */
async function inbound(request: APIRequestContext, to: string, opts: { from?: string; subject: string; text: string; messageId?: string; headers?: Record<string, string> }) {
  const emailId = `e2e-${uid()}-${Date.now()}`;
  for (let attempt = 0; ; attempt++) {
    try {
      return await postInbound(request, to, emailId, opts);
    } catch (err) {
      if (attempt >= 5 || !/ECONNRESET|ECONNREFUSED|socket hang up/.test(String(err))) throw err;
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}

function postInbound(request: APIRequestContext, to: string, emailId: string, opts: { from?: string; subject: string; text: string; messageId?: string; headers?: Record<string, string> }) {
  return request.post('/api/chat/inbound-email', {
    data: {
      type: 'email.received',
      data: {
        email_id: emailId,
        from: opts.from ?? 'Casey Sample <casey@customer.test>',
        to: [to],
        message_id: opts.messageId ?? `<${uid()}@customer.test>`,
        subject: opts.subject,
        text: opts.text,
        headers: opts.headers ?? {},
        attachments_content: [],
      },
    },
  });
}

function capturedMail(subject: string): Array<{ to: string; subject: string; text: string }> {
  const file = process.env.E2E_MAIL_FILE;
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; subject: string; text: string })
    .filter((m) => m.subject === subject);
}

async function looks(page: Page, section: Locator, name: string, buttons: Locator[]) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      await noHorizontalScroll(page);
      for (const b of buttons) await tallEnough(b);
      await section.scrollIntoViewIfNeeded();
      await shot(page, `track-email-reply-${name}-${look}-${scheme}`);
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('responder por email al remitente y recibir su respuesta como comentario (1280 y 390)', async ({ page, request, browser, baseURL }) => {
  test.setTimeout(600_000);
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Reply ${uid()}` } }));
  await ok(request.patch(`/api/track/projects/${team.id}`, { data: { triageEnabled: true } }));
  const address = await ok<{ address: string }>(request.post(`/api/track/projects/${team.id}/email-intake`, { data: {} }));
  const subject = `Export fails ${uid()}`;
  const firstId = `<${uid()}@customer.test>`;
  expect(await (await inbound(request, address.address, { subject, text: 'Exporting to CSV times out.', messageId: firstId })).json()).toMatchObject({ ok: true, track: 'created' });
  const issueId = String((await sql("SELECT issue_id FROM track_email_intake_received WHERE message_id = ? AND status = 'created'", [firstId]))[0]?.issue_id);
  expect(issueId).toBeTruthy();

  // 1280: el issue muestra quién lo pidió; Esc cierra el formulario sin mandar nada.
  await page.setViewportSize({ width: 1280, height: 800 });
  const panel = page.getByTestId('track-issue-requester');
  // next dev se reinicia solo cuando se queda sin memoria: si la página no llegó, se vuelve a abrir.
  await expect(async () => {
    await page.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
    await expect(panel).toBeVisible({ timeout: 60_000 });
  }).toPass({ timeout: 240_000 });
  await expect(panel.getByTestId('track-issue-requester-who')).toContainText('casey@customer.test');
  // El webhook de prueba no trae veredicto DMARC: el remitente figura sin verificar.
  await expect(panel.getByTestId('track-issue-requester-unverified')).toBeVisible();
  await panel.getByTestId('track-issue-requester-reply').click();
  await expect(panel.getByTestId('track-issue-requester-body')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('track-issue-requester-form')).toHaveCount(0);

  await panel.getByTestId('track-issue-requester-reply').click();
  await panel.getByTestId('track-issue-requester-body').fill('Thanks, we found the cause and are fixing it.');
  await looks(page, panel, '1280-form', []);
  // next dev se reinicia solo cuando se queda sin memoria: un envío que no llegó al servidor (conexión rechazada)
  // deja el formulario abierto y se vuelve a mandar; uno que llegó lo cierra.
  await expect(async () => {
    if ((await panel.getByTestId('track-issue-requester-form').count()) === 0) return;
    const sent = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/track/email-replies' && r.request().method() === 'POST', { timeout: 60_000 });
    await panel.getByTestId('track-issue-requester-send').click();
    expect((await sent).status()).toBe(201);
  }).toPass({ timeout: 300_000 });
  await expect(panel.getByTestId('track-issue-requester-form')).toHaveCount(0);
  await expect(page.getByText('Thanks, we found the cause and are fixing it.')).toBeVisible();
  // Lo que salió: al remitente, en el hilo, solo lo escrito.
  const mails = capturedMail(`Re: ${subject}`);
  expect(mails).toHaveLength(1);
  expect(mails[0].to).toBe('casey@customer.test');
  expect(mails[0].text).toContain('we found the cause');
  expect(mails[0].text).not.toContain('times out');

  // Su respuesta, a la dirección de respuesta del issue: vuelve como comentario. De otra dirección, no.
  const token = String((await sql('SELECT reply_token FROM track_email_requesters WHERE issue_id = ?', [issueId]))[0]?.reply_token);
  const replyTo = `track+${token}@${address.address.split('@')[1]}`;
  expect(await (await inbound(request, replyTo, { subject: `Re: ${subject}`, text: 'Great, it also fails on Firefox.', headers: { 'in-reply-to': firstId } })).json()).toMatchObject({
    ok: true,
    track: 'commented',
  });
  expect(await (await inbound(request, replyTo, { from: 'Mallory <mallory@elsewhere.test>', subject: `Re: ${subject}`, text: 'Not the requester.' })).json()).toMatchObject({
    track: 'skipped',
    reason: 'not_requester',
  });
  await expect(async () => {
    await page.reload({ waitUntil: 'networkidle' });
  }).toPass({ timeout: 120_000 });
  await expect(page.getByText('Great, it also fails on Firefox.')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Not the requester.')).toHaveCount(0);
  await looks(page, panel, '1280', []);

  // 390 en un teléfono: sin scroll lateral, áreas de 40 px y los cinco aspectos.
  const phone = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const p = await phone.newPage();
    const phonePanel = p.getByTestId('track-issue-requester');
    await expect(async () => {
      await p.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
      await expect(phonePanel).toBeVisible({ timeout: 60_000 });
    }).toPass({ timeout: 240_000 });
    await phonePanel.getByTestId('track-issue-requester-reply').click();
    await phonePanel.getByTestId('track-issue-requester-body').fill('Short note');
    await looks(p, phonePanel, '390', [phonePanel.getByTestId('track-issue-requester-send'), phonePanel.getByTestId('track-issue-requester-body')]);
  } finally {
    await phone.close();
  }
});
