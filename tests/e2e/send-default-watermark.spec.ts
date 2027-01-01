import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * Send: watermark por defecto de la cuenta. Un admin lo prende en Ajustes, el
 * diálogo de un link nuevo lo trae marcado (y se puede apagar), un link por la
 * API sin decir nada sale con watermark y los links viejos no cambian.
 * SEND_CAPTURES=<carpeta> guarda capturas.
 */
const CAP = process.env.SEND_CAPTURES;
if (CAP && !existsSync(CAP)) mkdirSync(CAP, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (CAP) await page.screenshot({ path: path.join(CAP, `${name}.png`), fullPage: false });
};

async function makeDoc(request: APIRequestContext, title: string): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText('Page 1', { x: 60, y: 690, size: 30, font });
  const bytes = Buffer.from(await doc.save());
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

const setDefault = async (request: APIRequestContext, on: boolean) => {
  const { branding } = await (await request.get('/api/send/settings')).json();
  expect((await request.put('/api/send/settings', { data: { ...branding, defaultWatermark: on } })).ok()).toBe(true);
};

test.setTimeout(240_000);
const slow = expect.configure({ timeout: 45_000 });
test.describe.configure({ mode: 'serial' });
test.afterAll(async ({ request }) => setDefault(request, false));

test('watermark por defecto: se prende en Ajustes y lo traen los links nuevos', async ({ page, request }) => {
  await setDefault(request, false);
  const id = await makeDoc(request, 'Watermark default deck');
  const before = await request.post(`/api/send/documents/${id}/links`, { data: { name: 'Before' } });
  expect((await before.json()).link.watermark).toBe(false);

  // Ajustes: se prende, se guarda y sigue prendido al recargar.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/send/settings');
  const box = page.getByTestId('send-default-watermark');
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByTestId('send-brand-save').click();
  await slow.poll(async () => (await (await request.get('/api/send/settings')).json()).defaults.watermark).toBe(true);
  await shot(page, 'default-watermark-settings-1280');
  await page.reload();
  await expect(page.getByTestId('send-default-watermark')).toBeChecked();

  // Un link nuevo desde el diálogo: viene marcado y con la nota.
  await page.goto(`/en/app/send/documents/${id}`);
  await page.getByTestId('send-link-new').click();
  await expect(page.getByTestId('link-watermark')).toBeChecked();
  await expect(page.getByTestId('link-watermark-default')).toBeVisible();
  await page.getByTestId('link-watermark').scrollIntoViewIfNeeded();
  await shot(page, 'default-watermark-dialog-1280');
  await page.getByTestId('link-name').fill('Defaulted');
  await page.getByTestId('link-save').click();
  await slow(page.getByTestId('send-link-row')).toHaveCount(2);

  // El link viejo no cambió; editarlo no muestra la nota.
  const links = (await (await request.get(`/api/send/documents/${id}/links`)).json()).links as Array<{ name: string; watermark: boolean }>;
  expect(links.find((l) => l.name === 'Defaulted')?.watermark).toBe(true);
  expect(links.find((l) => l.name === 'Before')?.watermark).toBe(false);

  // Apagarlo en el diálogo manda.
  await page.getByTestId('send-link-new').click();
  await page.getByTestId('link-name').fill('Turned off');
  await page.getByTestId('link-watermark').uncheck();
  await page.getByTestId('link-save').click();
  await slow(page.getByTestId('send-link-row')).toHaveCount(3);
  const after = (await (await request.get(`/api/send/documents/${id}/links`)).json()).links as Array<{ name: string; watermark: boolean }>;
  expect(after.find((l) => l.name === 'Turned off')?.watermark).toBe(false);

  // Por la API, sin decir nada: con watermark.
  expect((await (await request.post(`/api/send/documents/${id}/links`, { data: { name: 'Api' } })).json()).link.watermark).toBe(true);

  // En el teléfono y en oscuro: Ajustes y el diálogo sin scroll horizontal.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/en/app/send/settings');
  await page.getByTestId('send-default-watermark').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'default-watermark-settings-390-dark');
  await page.goto(`/en/app/send/documents/${id}`);
  await page.getByTestId('send-link-new').click();
  await page.getByTestId('link-watermark').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('link-watermark')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'default-watermark-dialog-390-dark');
  await page.keyboard.press('Escape');
});

test('watermark por defecto: apagado, un link nuevo sale sin watermark', async ({ request }) => {
  await setDefault(request, false);
  const id = await makeDoc(request, 'No default deck');
  expect((await (await request.post(`/api/send/documents/${id}/links`, { data: { name: 'Plain' } })).json()).link.watermark).toBe(false);
});
