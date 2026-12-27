import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { e2eDb } from './helpers/db';

/**
 * Send: contactos (la pestaña Contactos de DocSend). Quien abre un link con su
 * email queda como contacto con sus visitas en todos los documentos; la lista
 * busca, la ficha suma y el nombre en la actividad del documento lleva ahí.
 * SEND_CAPTURES=<carpeta> guarda capturas.
 */
const CAP = process.env.SEND_CAPTURES;
if (CAP && !existsSync(CAP)) mkdirSync(CAP, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (CAP) await page.screenshot({ path: path.join(CAP, `${name}.png`), fullPage: false });
};

async function pdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= pages; i++) doc.addPage([612, 792]).drawText(`Deck page ${i}`, { x: 60, y: 690, size: 34, font, color: rgb(0.1, 0.1, 0.1) });
  return Buffer.from(await doc.save());
}

async function makeDoc(request: APIRequestContext, title: string): Promise<string> {
  const bytes = await pdf(2);
  const created = await request.post('/api/send/documents', { data: { title, file: { name: 'deck.pdf', mime: 'application/pdf', size: bytes.length } } });
  expect(created.status()).toBe(201);
  const { document, version } = await created.json();
  expect((await request.put(`/api/send/versions/${version.id}/parts/0`, { data: bytes, headers: { 'content-type': 'application/octet-stream' } })).ok()).toBe(true);
  expect((await request.post(`/api/send/versions/${version.id}/complete`, { data: {} })).ok()).toBe(true);
  for (let i = 0; i < 30; i++) {
    const v = (await (await request.post(`/api/send/versions/${version.id}/process`)).json()).version;
    if (v.status === 'ready') break;
    expect(v.status).toBe('processing');
  }
  return document.id;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una visita ya contada, como la deja el visor (lib/send/viewer), en el link del documento. */
async function visit(linkId: string, email: string, startedAt: string, seconds: number) {
  const [l] = await sql('SELECT workspace_id, document_id FROM send_links WHERE id = ?', [linkId]);
  const [d] = await sql('SELECT current_version_id FROM send_documents WHERE id = ?', [String(l.document_id)]);
  const vid = `vis_e2e_${Math.random().toString(36).slice(2, 10)}`;
  await sql(
    `INSERT INTO send_visits (id, workspace_id, link_id, session_id, document_id, version_id, email, email_verified, started_at, last_ping_at, seconds, pages_seen, page_total, device, country, city)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, 2, 'desktop', 'AR', 'Rosario')`,
    [vid, String(l.workspace_id), linkId, `ss_${vid}`, String(l.document_id), String(d.current_version_id), email, startedAt, startedAt, seconds],
  );
}

test.setTimeout(240_000);

test('contactos: lista, búsqueda, ficha con sus documentos y acceso desde la actividad', async ({ page, request }) => {
  const tag = Date.now().toString(36);
  const email = `ana.${tag}@acme.example`;
  const deck = await makeDoc(request, `Contacts deck ${tag}`);
  const memo = await makeDoc(request, `Contacts memo ${tag}`);
  const linkOf = async (doc: string) => (await (await request.post(`/api/send/documents/${doc}/links`, { data: { name: `Acme ${tag}`, requireEmail: true } })).json()).link.id as string;
  const deckLink = await linkOf(deck);
  const memoLink = await linkOf(memo);
  await visit(deckLink, email, '2026-12-20T10:00:00.000Z', 40);
  await visit(memoLink, email, '2026-12-21T10:00:00.000Z', 20);
  await visit(deckLink, `bo.${tag}@rival.example`, '2026-12-19T10:00:00.000Z', 5);

  // Desde el menú de Send.
  await page.goto('/en/app/send');
  await page.locator('a[href$="/app/send/contacts"]').first().click();
  await page.waitForURL(/\/en\/app\/send\/contacts$/);
  await expect(page.getByTestId('send-contacts')).toBeVisible();
  const row = page.locator(`[data-testid="send-contact-row"][data-email="${email}"]`);
  await expect(row.getByTestId('send-contact-docs')).toHaveText('2');
  await expect(row.getByTestId('send-contact-visits')).toHaveText('2');

  // Búsqueda por parte del email.
  await page.getByTestId('send-contacts-search').fill(`ana.${tag}`);
  await page.getByTestId('send-contacts-search').press('Enter');
  await page.waitForURL(/\?q=/);
  await expect(page.getByTestId('send-contact-row')).toHaveCount(1);
  await shot(page, 'contacts-1280');

  // La ficha.
  await row.getByTestId('send-contact-link').click();
  await page.waitForURL(/\/en\/app\/send\/contacts\/.+/);
  await expect(page.getByTestId('send-contact-kpi-visits')).toHaveText('2');
  await expect(page.getByTestId('send-contact-kpi-docs')).toHaveText('2');
  await expect(page.getByTestId('send-contact-doc')).toHaveCount(2);
  await expect(page.getByTestId('send-contact-visit')).toHaveCount(2);
  await shot(page, 'contact-1280');

  // Un email sin visitas no es una página.
  const missing = await page.goto(`/en/app/send/contacts/${encodeURIComponent(`nobody.${tag}@nowhere.example`)}`);
  expect(missing?.status()).toBe(404);

  // Desde la actividad del documento, el email lleva a la ficha.
  await page.goto(`/en/app/send/documents/${deck}?tab=activity`);
  await page.getByTestId('send-visitor-contact').filter({ hasText: email }).click();
  await page.waitForURL(/\/en\/app\/send\/contacts\/.+/);
  await expect(page.getByTestId('send-contact')).toBeVisible();
});

test('contactos en el teléfono y en oscuro: sin desplazamiento lateral', async ({ page: p, request }) => {
  const tag = Date.now().toString(36);
  const email = `phone.${tag}@acme.example`;
  const doc = await makeDoc(request, `Contacts phone ${tag}`);
  const link = (await (await request.post(`/api/send/documents/${doc}/links`, { data: { name: 'Phone' } })).json()).link.id as string;
  await visit(link, email, '2026-12-22T10:00:00.000Z', 90);
  await p.setViewportSize({ width: 390, height: 780 });
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.goto(`/en/app/send/contacts?q=${encodeURIComponent(email)}`);
  await expect(p.getByTestId('send-contact-row')).toHaveCount(1);
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(p, 'contacts-390-dark');
  await p.getByTestId('send-contact-link').click();
  await expect(p.getByTestId('send-contact-kpi-visits')).toHaveText('1');
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(p, 'contact-390-dark');
});
