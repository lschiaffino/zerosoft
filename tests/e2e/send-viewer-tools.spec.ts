import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Send: herramientas del visor (DocSend: saltar a una página, zoom). Quien lee
 * escribe un número de página y salta, usa Inicio y Fin, y acerca o aleja las
 * páginas sin el zoom del navegador. En el teléfono el zoom es el de los dedos:
 * queda el salto. SEND_CAPTURES=<carpeta> guarda capturas.
 */
const CAP = process.env.SEND_CAPTURES;
if (CAP && !existsSync(CAP)) mkdirSync(CAP, { recursive: true });
const shot = async (page: Page, name: string) => {
  if (CAP) await page.screenshot({ path: path.join(CAP, `${name}.png`), fullPage: false });
};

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

async function makeLink(request: APIRequestContext, documentId: string): Promise<string> {
  const res = await request.post(`/api/send/documents/${documentId}/links`, { data: { name: 'Viewer tools' } });
  expect(res.status()).toBe(201);
  return `/en${(await res.json()).link.path}`;
}

const width = (v: Page, n: number) => v.locator(`figure[data-page="${n}"]`).evaluate((el) => el.getBoundingClientRect().width);

test.setTimeout(240_000);
const slow = expect.configure({ timeout: 45_000 });

test('visor: saltar a una página, Inicio y Fin, y zoom propio en escritorio', async ({ browser, request }) => {
  const url = await makeLink(request, await makeDoc(request, `Viewer tools ${Date.now()}`, await pdf(6)));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const v = await ctx.newPage();
  await v.goto(url);
  await slow(v.getByTestId('sv-reader')).toBeVisible();
  await expect(v.getByTestId('sv-page')).toHaveText('1 / 6');
  await expect(v.locator('figure[data-page="1"] img')).toBeVisible();

  // Saltar a la página 4 escribiendo el número; el foco vuelve al número.
  await v.getByTestId('sv-page').click();
  const input = v.getByTestId('sv-page-input');
  await expect(input).toBeFocused();
  await input.fill('4');
  await shot(v, 'viewer-jump-input-1280');
  await input.press('Enter');
  await expect(v.getByTestId('sv-page')).toHaveText('4 / 6');
  await expect(v.getByTestId('sv-page')).toBeFocused();
  await shot(v, 'viewer-jump-1280');

  // Un número fuera de rango va al borde; Esc cancela sin moverse.
  await v.getByTestId('sv-page').click();
  await v.getByTestId('sv-page-input').fill('99');
  await v.getByTestId('sv-page-input').press('Enter');
  await expect(v.getByTestId('sv-page')).toHaveText('6 / 6');
  await v.getByTestId('sv-page').click();
  await v.getByTestId('sv-page-input').fill('2');
  await v.getByTestId('sv-page-input').press('Escape');
  await expect(v.getByTestId('sv-page-input')).toHaveCount(0);
  await expect(v.getByTestId('sv-page')).toHaveText('6 / 6');

  // Inicio y Fin.
  await v.keyboard.press('Home');
  await expect(v.getByTestId('sv-page')).toHaveText('1 / 6');
  await v.keyboard.press('End');
  await expect(v.getByTestId('sv-page')).toHaveText('6 / 6');
  await v.keyboard.press('Home');
  await expect(v.getByTestId('sv-page')).toHaveText('1 / 6');

  // Zoom: más ancho, con desplazamiento de costado dentro del visor y sin que la página entera se corra.
  const fit = await width(v, 1);
  await v.getByTestId('sv-zoom-in').click();
  await expect(v.getByTestId('sv-pages')).toHaveAttribute('data-zoom', '1.25');
  await v.getByTestId('sv-zoom-in').click();
  await v.getByTestId('sv-zoom-in').click();
  await expect(v.getByTestId('sv-pages')).toHaveAttribute('data-zoom', '2');
  await expect(v.getByTestId('sv-zoom-in')).toBeDisabled();
  expect(await width(v, 1)).toBeGreaterThan(fit * 1.5);
  expect(await v.getByTestId('sv-pages').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await v.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(v.getByTestId('sv-page')).toHaveText('1 / 6');
  await shot(v, 'viewer-zoom-200');

  // Ajustar al ancho y alejar con el teclado.
  await v.getByTestId('sv-zoom').click();
  await expect(v.getByTestId('sv-pages')).toHaveAttribute('data-zoom', '1');
  await v.keyboard.press('-');
  await expect(v.getByTestId('sv-pages')).toHaveAttribute('data-zoom', '0.75');
  expect(await width(v, 1)).toBeLessThan(fit);
  await v.keyboard.press('0');
  await expect(v.getByTestId('sv-pages')).toHaveAttribute('data-zoom', '1');
  await ctx.close();
});

test('visor en el teléfono: salto de página, sin botones de zoom ni desplazamiento lateral', async ({ browser, request }) => {
  const url = await makeLink(request, await makeDoc(request, `Viewer tools phone ${Date.now()}`, await pdf(3)));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, colorScheme: 'dark' });
  const v = await ctx.newPage();
  await v.goto(url);
  await slow(v.getByTestId('sv-reader')).toBeVisible();
  await expect(v.getByTestId('sv-zoom-in')).toBeHidden();
  await v.getByTestId('sv-page').click();
  await v.getByTestId('sv-page-input').fill('3');
  await shot(v, 'viewer-jump-input-390-dark');
  await v.getByTestId('sv-page-input').press('Enter');
  await expect(v.getByTestId('sv-page')).toHaveText('3 / 3');
  expect(await v.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(v, 'viewer-jump-390');
  await ctx.close();
});
