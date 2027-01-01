import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Send: tarjeta de contacto de quien manda (el "Contact Card" de DocSend). Se
 * arma en Ajustes, aparece en el visor de los links de esa persona después de
 * los pasos, se abre y se cierra con el teclado, y apagada no sale.
 * SEND_CAPTURES=<carpeta> guarda capturas.
 */
const CAP = process.env.SEND_CAPTURES;
if (CAP && !existsSync(CAP)) mkdirSync(CAP, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (CAP) await page.screenshot({ path: path.join(CAP, `${name}.png`), fullPage: false });
};
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const p = doc.addPage([612, 792]);
  p.drawText('Deck page 1', { x: 60, y: 690, size: 34, font, color: rgb(0.1, 0.1, 0.1) });
  return Buffer.from(await doc.save());
}

async function makeDoc(request: APIRequestContext, title: string): Promise<string> {
  const bytes = await pdf();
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

const OFF = { enabled: false, tagline: '', phone: '', linkedinUrl: '', showEmail: true };

test.setTimeout(240_000);
const slow = expect.configure({ timeout: 45_000 });

test.describe.configure({ mode: 'serial' });

test.afterAll(async ({ request }) => {
  await request.put('/api/send/settings/contact', { data: OFF });
});

test('tarjeta de contacto: se arma en Ajustes y se ve en el visor', async ({ page, browser, request }) => {
  expect((await request.put('/api/send/settings/contact', { data: OFF })).ok()).toBe(true);
  const id = await makeDoc(request, 'Contact deck');
  const res = await request.post(`/api/send/documents/${id}/links`, { data: { name: 'Investors', requireEmail: true } });
  expect(res.status()).toBe(201);
  const url = `/en${(await res.json()).link.path}`;

  // Ajustes: apagada, los campos no se editan; un teléfono raro se frena con un mensaje.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/send/settings');
  const form = page.getByTestId('send-contact-form');
  await expect(form).toBeVisible();
  await expect(page.getByTestId('send-contact-phone')).toBeDisabled();
  await page.getByTestId('send-contact-enabled').check();
  await page.getByTestId('send-contact-tagline').fill('Head of sales');
  await page.getByTestId('send-contact-phone').fill('call me');
  await page.getByTestId('send-contact-linkedin').fill('linkedin.com/in/demo-user');
  await page.getByTestId('send-contact-save').click();
  await slow(page.getByTestId('send-contact-error')).toBeVisible();
  await page.getByTestId('send-contact-phone').fill('+1 415 555 0100');
  await page.getByTestId('send-contact-phone').press('Enter');
  await expect(page.getByTestId('send-contact-error')).toHaveCount(0);
  // Sin esquema, LinkedIn vuelve guardado con https.
  await expect(page.getByTestId('send-contact-linkedin')).toHaveValue('https://linkedin.com/in/demo-user');
  await shot(page, 'contact-settings-1280');
  await page.reload();
  await expect(page.getByTestId('send-contact-enabled')).toBeChecked();
  await expect(page.getByTestId('send-contact-tagline')).toHaveValue('Head of sales');

  // Quien abre: antes del email no hay tarjeta.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const v = await ctx.newPage();
  await v.goto(url);
  await slow(v.getByRole('textbox')).toBeVisible();
  await expect(v.getByTestId('sv-contact')).toHaveCount(0);
  await v.getByRole('textbox').fill('ana@acme.com');
  await v.getByRole('textbox').press('Enter');
  await slow(v.getByTestId('sv-reader')).toBeVisible();

  // El botón abre la tarjeta; Esc la cierra y el foco vuelve al botón.
  const btn = v.getByTestId('sv-contact');
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  await btn.click();
  const card = v.getByTestId('sv-contact-card');
  await expect(card).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(card.getByTestId('sv-contact-tagline')).toBeVisible();
  await expect(card.getByTestId('sv-contact-email')).toHaveAttribute('href', /^mailto:.+\?subject=Contact%20deck$/);
  await expect(card.getByTestId('sv-contact-phone')).toHaveAttribute('href', 'tel:+14155550100');
  const li = card.getByTestId('sv-contact-linkedin');
  await expect(li).toHaveAttribute('href', 'https://linkedin.com/in/demo-user');
  await expect(li).toHaveAttribute('target', '_blank');
  await expect(li).toHaveAttribute('rel', /noopener/);
  await shot(v, 'contact-viewer-1280');
  await v.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(btn).toBeFocused();
  // Con el teclado: Enter la abre; un clic afuera la cierra.
  await v.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await v.getByTestId('sv-pages').click({ position: { x: 5, y: 5 } });
  await expect(card).toHaveCount(0);

  // En el teléfono: el botón queda en la barra, la tarjeta entra en la pantalla y sin scroll horizontal.
  await v.setViewportSize({ width: 390, height: 780 });
  await btn.click();
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await noSideScroll(v)).toBe(true);
  await shot(v, 'contact-viewer-390');
  await ctx.close();

  // Oscuro, en el teléfono.
  const dark = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: 'dark' });
  const d = await dark.newPage();
  await d.goto(url);
  await slow(d.getByRole('textbox')).toBeVisible();
  await d.getByRole('textbox').fill('bo@acme.com');
  await d.getByRole('textbox').press('Enter');
  await slow(d.getByTestId('sv-contact')).toBeVisible();
  await d.getByTestId('sv-contact').click();
  await expect(d.getByTestId('sv-contact-card')).toBeVisible();
  expect(await noSideScroll(d)).toBe(true);
  await shot(d, 'contact-viewer-390-dark');
  await dark.close();

  // Ajustes en oscuro y a 390, sin scroll horizontal.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/en/app/send/settings');
  await page.getByTestId('send-contact-form').scrollIntoViewIfNeeded();
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'contact-settings-390-dark');

  // Sin el email: la tarjeta no lo trae.
  await page.getByTestId('send-contact-show-email').uncheck();
  await page.getByTestId('send-contact-save').click();
  await expect(page.getByTestId('send-contact-show-email')).not.toBeChecked();
  const again = await browser.newContext();
  const a = await again.newPage();
  await a.goto(url);
  await slow(a.getByRole('textbox')).toBeVisible();
  await a.getByRole('textbox').fill('cy@acme.com');
  await a.getByRole('textbox').press('Enter');
  await slow(a.getByTestId('sv-contact')).toBeVisible();
  await a.getByTestId('sv-contact').click();
  await expect(a.getByTestId('sv-contact-phone')).toBeVisible();
  await expect(a.getByTestId('sv-contact-email')).toHaveCount(0);
  await again.close();

  // Apagada: el visor no la muestra.
  expect((await request.put('/api/send/settings/contact', { data: OFF })).ok()).toBe(true);
  const off = await browser.newContext();
  const o = await off.newPage();
  await o.goto(url);
  await slow(o.getByRole('textbox')).toBeVisible();
  await o.getByRole('textbox').fill('di@acme.com');
  await o.getByRole('textbox').press('Enter');
  await slow(o.getByTestId('sv-reader')).toBeVisible();
  await expect(o.getByTestId('sv-contact')).toHaveCount(0);
  await off.close();
});

test('tarjeta de contacto en un espacio: junto al título del índice', async ({ browser, request }) => {
  expect((await request.put('/api/send/settings/contact', { data: { ...OFF, enabled: true, tagline: 'Founder' } })).ok()).toBe(true);
  const docId = await makeDoc(request, 'Room deck');
  const { space } = await (await request.post('/api/send/spaces', { data: { title: 'Contact room' } })).json();
  expect((await request.patch(`/api/send/spaces/${space.id}`, { data: { items: [{ documentId: docId, folder: '' }] } })).ok()).toBe(true);
  const res = await request.post(`/api/send/spaces/${space.id}/links`, { data: { name: 'Room' } });
  expect(res.status()).toBe(201);
  const { link } = await res.json();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const v = await ctx.newPage();
  await v.goto(`/en${link.path}`);
  await slow(v.getByTestId('sv-space')).toBeVisible();
  await v.getByTestId('sv-space').getByTestId('sv-contact').click();
  const card = v.getByTestId('sv-contact-card');
  await expect(card.getByTestId('sv-contact-tagline')).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await noSideScroll(v)).toBe(true);
  await shot(v, 'contact-space-390');
  await ctx.close();
});

test('tarjeta de contacto: la API rechaza datos que no sirven', async ({ request }) => {
  for (const [data, error] of [
    [{ ...OFF, phone: 'not a phone' }, 'invalid_phone'],
    [{ ...OFF, linkedinUrl: 'https://evil.example.com/in/x' }, 'invalid_linkedin'],
    [{ ...OFF, linkedinUrl: 'javascript:alert(1)' }, 'invalid_linkedin'],
    [{ ...OFF, tagline: 'x'.repeat(81) }, 'invalid_tagline'],
  ] as const) {
    const res = await request.put('/api/send/settings/contact', { data });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe(error);
  }
});
