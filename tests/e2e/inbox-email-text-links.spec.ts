import fs from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Inbox, links de un correo en texto (cuenta de Gmail de prueba, components/inbox/text-links.ts): la misma regla que
 * los chats de WhatsApp. "<https://…>" (como mandan muchos correos en texto plano) no se lleva el ">", el ")" de
 * Wikipedia se queda, la comilla tipográfica y el emoji quedan afuera y "logo@2x.png" no es un mail. En los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado aunque el link sea largo. Con MAIL_LINK_SHOTS=<carpeta>
 * guarda capturas. Direcciones inventadas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-text-links');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const LONG = 'https://example.test/seguimiento/envios/2026/diciembre/pedido-0001234567890-con-un-camino-muy-largo?ref=correo';
const BODY = [
  'Hola, confirmá el turno acá: <https://example.test/confirmar?id=7>',
  'Más sobre el lugar: https://es.wikipedia.org/wiki/Mercurio_(planeta)',
  'Mirá “https://example.test/promo” 🔥 https://example.test/oferta🔥',
  'Te paso logo@2x.png y escribime a <ventas@example.test>',
  `Seguimiento: ${LONG}`,
  '',
  'El 29 dic 2026, Ana escribió:',
  '> El formulario está en <https://example.test/formulario>.',
].join('\n');

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y deja el correo de Martín (sin HTML) con el texto de arriba. */
async function textThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>("SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = 'fake-t3'", [String(account.id)]);
  expect(thread, 'el hilo de Martín').toBeTruthy();
  await query('UPDATE inbox_messages SET body = ? WHERE thread_id = ?', [BODY, String(thread.id)]);
  return String(thread.id);
}

async function shot(page: Page, name: string) {
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.MAIL_LINK_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

test('links in a plain-text email open the page they name, in every look', async ({ page, request, baseURL }) => {
  test.slow(process.env.E2E_DEV === '1');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const threadId = await textThread(request);
  const body = page.locator('.ib-mail-body', { hasText: 'confirmá el turno' });

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(body).toBeVisible({ timeout: 90_000 });
  // El texto se ve entero, con los signos de alrededor.
  await expect(body).toContainText('<https://example.test/confirmar?id=7>');
  const hrefs = await body.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual([
    'https://example.test/confirmar?id=7',
    'https://es.wikipedia.org/wiki/Mercurio_(planeta)',
    'https://example.test/promo',
    'https://example.test/oferta',
    'mailto:ventas@example.test',
    LONG,
  ]);
  await expect(body.locator('a', { hasText: 'logo@2x.png' })).toHaveCount(0);
  for (const a of await body.locator('a').all()) {
    await expect(a).toHaveAttribute('target', '_blank');
    await expect(a).toHaveAttribute('rel', /noopener/);
  }
  // La parte citada, al abrirla, también tiene sus links.
  await page.getByRole('button', { name: 'Show quoted text' }).click();
  const quoted = page.locator('.ib-quoted');
  await expect(quoted).toContainText('El formulario está en');
  await expect(quoted.locator('a')).toHaveAttribute('href', 'https://example.test/formulario');

  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    await switchLook(page, look, request);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(body).toBeVisible({ timeout: 60_000 });
        await expect(body.locator('a')).toHaveCount(6);
        const box = (await body.boundingBox())!;
        const link = (await body.locator('a', { hasText: 'seguimiento' }).boundingBox())!;
        expect(link.x + link.width, 'el link largo corta dentro del correo').toBeLessThanOrEqual(box.x + box.width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        if (look === 'current' || width === 390) await shot(page, `mail-links-${look}-${theme}-${width}`);
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
