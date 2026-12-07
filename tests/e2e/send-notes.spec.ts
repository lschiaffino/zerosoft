import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Send: nota interna de un documento (las "internal document notes" de DocSend).
 * Se escribe arriba del documento y se guarda al salir del campo, aparece en la
 * lista y en la búsqueda, y nunca llega a quien abre un link. SEND_CAPTURES=<carpeta> guarda capturas.
 */
const CAP = process.env.SEND_CAPTURES;
if (CAP && !existsSync(CAP)) mkdirSync(CAP, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (CAP) await page.screenshot({ path: path.join(CAP, `${name}.png`), fullPage: false });
};
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function pdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Deck page ${i}`, { x: 60, y: 690, size: 34, font, color: rgb(0.1, 0.1, 0.1) });
  }
  return Buffer.from(await doc.save());
}

async function makeDoc(request: APIRequestContext, title: string, bytes: Buffer): Promise<string> {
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

test.setTimeout(240_000);
const slow = expect.configure({ timeout: 45_000 });

test('nota interna: se escribe, se guarda, se busca y no llega al visor', async ({ page, browser, request }) => {
  const id = await makeDoc(request, 'Notes deck', await pdf(1));
  const word = `kwz${Date.now().toString(36)}`;
  const note = `Sent to the ${word} board on Monday.\nFollow up after their meeting.`;

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/send/documents/${id}`);
  const field = page.getByTestId('send-doc-notes');
  await slow(field).toBeVisible();
  await expect(field).toHaveValue('');
  // Esc descarta lo escrito sin guardar.
  await field.fill('draft I do not want');
  await field.press('Escape');
  await expect(field).toHaveValue('');
  // Salir del campo guarda.
  await field.fill(note);
  await page.getByTestId('send-tab-links').focus();
  await slow(page.getByTestId('send-doc-notes-saved')).toBeVisible();
  await shot(page, 'notes-detail-1280');
  const got = (await (await request.get(`/api/send/documents/${id}`)).json()).document;
  expect(got.notes).toBe(note);

  // Volver a cargar trae la nota.
  await page.reload();
  await slow(page.getByTestId('send-doc-notes')).toHaveValue(note);

  // La lista muestra la primera línea, y la búsqueda la encuentra por la nota.
  await page.goto(`/en/app/send?q=${word}`);
  const row = page.getByTestId('send-doc-row');
  await slow(row).toHaveCount(1);
  await expect(row.getByTestId('send-doc-notes-preview')).toBeVisible();
  await shot(page, 'notes-list-1280');

  // Quien abre un link no ve la nota.
  const res = await request.post(`/api/send/documents/${id}/links`, { data: { name: 'Board' } });
  expect(res.status()).toBe(201);
  const { link } = await res.json();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const v = await ctx.newPage();
  await v.goto(`/en${link.path}`);
  await slow(v.getByTestId('sv-reader')).toBeVisible();
  expect(await v.content()).not.toContain(word);
  const state = await (await ctx.request.get(`/api/send/public/${link.path.split('/').pop()}`)).json();
  expect(JSON.stringify(state)).not.toContain(word);
  await ctx.close();

  // En el teléfono y en oscuro: el campo entra sin scroll horizontal.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`/en/app/send/documents/${id}`);
  await slow(page.getByTestId('send-doc-notes')).toHaveValue(note);
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'notes-detail-390-dark');

  // Borrarla: vacía y la lista deja de mostrarla.
  await page.getByTestId('send-doc-notes').fill('');
  await page.getByTestId('send-tab-links').focus();
  await slow(page.getByTestId('send-doc-notes-saved')).toBeVisible();
  await page.goto(`/en/app/send?q=${word}`);
  await slow(page.getByTestId('send-doc-row')).toHaveCount(0);
});

test('nota interna: la API rechaza una nota demasiado larga', async ({ request }) => {
  const id = await makeDoc(request, 'Notes rules', await pdf(1));
  const res = await request.patch(`/api/send/documents/${id}`, { data: { notes: 'x'.repeat(2001) } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe('notes_too_long');
});
