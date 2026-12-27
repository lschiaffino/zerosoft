import { PDFDocument } from 'pdf-lib';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Límites de email a personas de afuera (lib/outbound-guard.ts) en Sign: un workspace nuevo que ya usó el tope del día
 * ve el aviso al enviar y el sobre sigue en borrador; tampoco puede hacer envíos masivos. En el e2e los límites solo
 * corren para las cuentas @outbound-e2e.io (E2E_OUTBOUND_GUARD_DOMAIN en playwright.config.ts).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('Page 1', { x: 50, y: 700 });
  return Buffer.from(await doc.save());
}

async function context(browser: Browser, as: string): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: as, url: baseURL }]);
  return ctx;
}

/** Borrador listo para enviar, armado por la API. */
async function draft(request: APIRequestContext, signer: { name: string; email: string }): Promise<string> {
  const created = (await (await request.post('/api/sign/envelopes', { data: { title: `Limit ${uid()}` } })).json()) as { envelope: { id: string } };
  const id = created.envelope.id;
  expect((await request.post(`/api/sign/envelopes/${id}/document`, { multipart: { file: { name: 'doc.pdf', mimeType: 'application/pdf', buffer: await pdf() } } })).ok()).toBe(true);
  const rec = (await (await request.put(`/api/sign/envelopes/${id}/recipients`, { data: { recipients: [{ role: 'signer', ...signer, routingOrder: 1 }] } })).json()) as {
    envelope: { recipients: Array<{ id: string }> };
  };
  const fields = rec.envelope.recipients.map((r) => ({ recipientId: r.id, kind: 'signature', page: 1, x: 0.1, y: 0.7, w: 0.3, h: 0.06 }));
  expect((await request.put(`/api/sign/envelopes/${id}/fields`, { data: { fields } })).ok()).toBe(true);
  return id;
}

test('Sign: un workspace nuevo con el tope del día usado ve el aviso y no manda en masa', async ({ browser }) => {
  const email = `cap-${uid()}@outbound-e2e.io`;
  const ctx = await context(browser, email);
  const page = await ctx.newPage();
  try {
    await page.goto('/en/app/welcome', { waitUntil: 'domcontentloaded' });
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
    const owner = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);

    // El tope del día (20 en un workspace nuevo) ya se usó.
    const now = new Date().toISOString();
    for (let i = 0; i < 20; i++) {
      await sql('INSERT INTO outbound_mail_log (id, owner_id, source, domain, doc_key, sent_at) VALUES (?, ?, ?, ?, NULL, ?)', [`obm_e2e_${uid()}_${i}`, owner, 'sign', `d${i}.example`, now]);
    }

    const id = await draft(page.request, { name: 'Ana Far', email: `ana-${uid()}@far-company.example` });
    await page.goto(`/en/app/sign/envelopes/${id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('.ui-error[role=alert]')).toContainText("today's limit of emails to people outside it");
    const env = (await (await page.request.get(`/api/sign/envelopes/${id}`)).json()) as { envelope: { status: string } };
    expect(env.envelope.status).toBe('draft');

    // 390 px: el aviso entra sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Envío masivo: cerrado para un workspace nuevo.
    const bulk = await page.request.post('/api/sign/templates/tpl_any/use', { data: { mode: 'bulk', csv: 'name,email\nAna,ana@far-company.example' } });
    expect(bulk.status()).toBe(403);
    expect(((await bulk.json()) as { error: string }).error).toBe('bulk_new_workspace');
  } finally {
    await ctx.close();
  }
});
