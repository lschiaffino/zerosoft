import fs from 'fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test } from '@playwright/test';

/**
 * Reportar abuso: el email de Sign al destinatario trae el link al pie; la página lo guarda sin cuenta y agradece. A
 * 390 px entra sin scroll lateral y el botón mide al menos 40 px. Un link alterado dice que no es válido.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('Page 1', { x: 50, y: 700 });
  return Buffer.from(await doc.save());
}

function mailsTo(email: string): Array<{ subject: string; text: string }> {
  const file = process.env.E2E_MAIL_FILE!;
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { to: string; subject: string; text: string })
    .filter((m) => m.to === email);
}

test('Sign: el link "Report abuse" del email guarda el reporte sin cuenta', async ({ request, browser }) => {
  const signer = { name: 'Rita Far', email: `rita-${uid()}@far-e2e.io` };
  const created = (await (await request.post('/api/sign/envelopes', { data: { title: `Report ${uid()}` } })).json()) as { envelope: { id: string } };
  const id = created.envelope.id;
  expect((await request.post(`/api/sign/envelopes/${id}/document`, { multipart: { file: { name: 'doc.pdf', mimeType: 'application/pdf', buffer: await pdf() } } })).ok()).toBe(true);
  const rec = (await (await request.put(`/api/sign/envelopes/${id}/recipients`, { data: { recipients: [{ role: 'signer', ...signer, routingOrder: 1 }] } })).json()) as {
    envelope: { recipients: Array<{ id: string }> };
  };
  const fields = rec.envelope.recipients.map((r) => ({ recipientId: r.id, kind: 'signature', page: 1, x: 0.1, y: 0.7, w: 0.3, h: 0.06 }));
  expect((await request.put(`/api/sign/envelopes/${id}/fields`, { data: { fields } })).ok()).toBe(true);
  expect((await request.post(`/api/sign/envelopes/${id}/actions`, { data: { action: 'send' } })).ok()).toBe(true);

  await expect.poll(() => mailsTo(signer.email).length).toBeGreaterThan(0);
  const text = mailsTo(signer.email)[0].text;
  const url = /Report abuse: (http\S+)/.exec(text)?.[1];
  expect(url).toBeTruthy();
  const path = new URL(url!).pathname + new URL(url!).search;

  // Sin sesión, como quien recibió el email.
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 800 } });
  const anon = await ctx.newPage();
  try {
    await anon.goto(path, { waitUntil: 'networkidle' });
    await expect(anon.getByRole('heading', { name: 'Report abuse' })).toBeVisible();
    await expect.poll(() => anon.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = await anon.getByTestId('report-abuse-submit').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(40);
    await anon.getByLabel('What happened? (optional)').fill('I did not expect this');
    await anon.getByTestId('report-abuse-submit').click();
    await expect(anon.getByTestId('report-abuse-done')).toBeVisible();

    // Un link alterado.
    await anon.goto('/en/report-abuse?t=forged.token', { waitUntil: 'networkidle' });
    await expect(anon.getByTestId('report-abuse-invalid')).toBeVisible();
  } finally {
    await ctx.close();
  }
});
