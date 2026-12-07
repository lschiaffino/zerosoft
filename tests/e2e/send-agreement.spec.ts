import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Send: acuerdo de un clic antes de ver (el "one-click agreement" de DocSend).
 * Se escribe en el diálogo del link; quien abre deja su email, lee el texto y
 * toca "Acepto"; la visita muestra que aceptó. SEND_CAPTURES=<carpeta> guarda capturas.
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

type Analytics = { visits: Array<{ email: string | null; agreedAt: string | null }>; visitors: Array<{ email: string | null; agreedAt: string | null }> };
const analytics = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/send/documents/${id}/analytics`)).json()) as Analytics;

test.setTimeout(240_000);
const slow = expect.configure({ timeout: 45_000 });

const TERMS = 'Confidential. By clicking I agree you will not share this deck outside your company.';

test('acuerdo de un clic: se escribe en el diálogo, se acepta en el visor y queda en la visita', async ({ page, browser, request }) => {
  const id = await makeDoc(request, 'Agreement deck', await pdf(2));

  // Quien manda: escribe el acuerdo; el email pasa a ser obligatorio.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/send/documents/${id}`);
  await page.getByTestId('send-link-new').click();
  await page.getByTestId('link-name').fill('Investors');
  await expect(page.getByTestId('link-require-email')).toBeEnabled();
  await page.getByTestId('link-agreement').fill(TERMS);
  await expect(page.getByTestId('link-require-email')).toBeChecked();
  await expect(page.getByTestId('link-require-email')).toBeDisabled();
  await shot(page, 'agreement-dialog');
  await page.getByTestId('link-save').click();
  await slow(page.getByTestId('send-link-row')).toHaveCount(1);
  const links = (await (await request.get(`/api/send/documents/${id}/links`)).json()).links as Array<{ id: string; path: string; agreement: string; requireEmail: boolean }>;
  expect(links[0]).toMatchObject({ agreement: TERMS, requireEmail: true });
  const url = `/en${links[0].path}`;
  const token = links[0].path.split('/').pop()!;

  // Editar: el diálogo trae el texto guardado.
  await page.getByTestId('send-link-edit').click();
  await expect(page.getByTestId('link-agreement')).toHaveValue(TERMS);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('link-agreement')).toHaveCount(0);

  // Sin pasar el email, la API no deja aceptar ni muestra el texto.
  const sneaky = await browser.newContext();
  const first = await (await sneaky.request.post(`/api/send/public/${token}`, { data: {} })).json();
  expect(first).toMatchObject({ state: 'gate', step: 'email', agreement: '' });
  expect((await sneaky.request.post(`/api/send/public/${token}`, { data: { agree: true } })).status()).toBe(409);
  await sneaky.close();

  // Quien abre, en escritorio: email, el texto y "Acepto".
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const v = await ctx.newPage();
  await v.goto(url);
  await slow(v.getByTestId('sv-gate-email')).toBeVisible();
  await v.getByTestId('sv-input').fill('ana@example.com');
  await v.getByTestId('sv-submit').click();
  await slow(v.getByTestId('sv-gate-agree')).toBeVisible();
  await expect(v.getByTestId('sv-agreement-text')).toHaveText(TERMS);
  await expect(v.getByTestId('sv-agree')).toBeFocused();
  await shot(v, 'agreement-viewer-1280');
  // "Usar otro email" vuelve al paso del email.
  await v.getByTestId('sv-other-email').click();
  await slow(v.getByTestId('sv-gate-email')).toBeVisible();
  await v.getByTestId('sv-input').fill('ana@example.com');
  await v.getByTestId('sv-submit').click();
  await slow(v.getByTestId('sv-agree')).toBeFocused();
  // Enter confirma.
  await v.keyboard.press('Enter');
  await slow(v.getByTestId('sv-reader')).toBeVisible();
  // La visita cuenta tras unos segundos y copia la hora del acuerdo.
  await slow.poll(async () => (await analytics(request, id)).visits.find((x) => x.email === 'ana@example.com')?.agreedAt ?? null).not.toBeNull();
  // Volver a cargar no vuelve a pedirlo.
  await v.reload();
  await slow(v.getByTestId('sv-reader')).toBeVisible();
  await ctx.close();

  // En el teléfono y en oscuro: el texto se lee y no hay scroll horizontal.
  const dark = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: 'dark' });
  const d = await dark.newPage();
  await d.goto(url);
  await slow(d.getByTestId('sv-gate-email')).toBeVisible();
  await d.getByTestId('sv-input').fill('leo@example.com');
  await d.getByTestId('sv-submit').click();
  await slow(d.getByTestId('sv-gate-agree')).toBeVisible();
  await expect(d.getByTestId('sv-agree')).toBeInViewport();
  expect(await noSideScroll(d)).toBe(true);
  await shot(d, 'agreement-viewer-390-dark');
  await dark.close();

  // Números: quien aceptó lleva la marca; quien no, no.
  const a = await analytics(request, id);
  expect(a.visitors.find((x) => x.email === 'ana@example.com')?.agreedAt).toBeTruthy();
  await page.goto(`/en/app/send/documents/${id}?tab=activity`);
  await slow(page.getByTestId('send-visitor-agreed')).toHaveCount(1);
  await shot(page, 'agreement-activity');
  // El link muestra la regla en la lista.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`/en/app/send/documents/${id}`);
  await slow(page.getByTestId('send-link-row')).toHaveCount(1);
  expect(await noSideScroll(page)).toBe(true);

  // Sacar el acuerdo: el link abre con el email y nada más.
  expect((await request.patch(`/api/send/links/${links[0].id}`, { data: { agreement: '', requireEmail: false } })).ok()).toBe(true);
  const after = await browser.newContext();
  const w = await after.newPage();
  await w.goto(url);
  await slow(w.getByTestId('sv-reader')).toBeVisible();
  await after.close();
});

test('acuerdo de un clic: la API rechaza un texto demasiado largo', async ({ request }) => {
  const id = await makeDoc(request, 'Agreement rules', await pdf(1));
  const res = await request.post(`/api/send/documents/${id}/links`, { data: { agreement: 'x'.repeat(5001) } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe('agreement_too_long');
});
