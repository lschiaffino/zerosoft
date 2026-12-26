import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines, mensajes automáticos por línea (bienvenida y ausencia, como WhatsApp Business): en Ajustes › Respuestas
 * rápidas, cada línea dice cómo están y quien la administra los edita en un diálogo (Esc cierra sin guardar; guardar
 * queda después de recargar). En el chat, la línea del historial que marca el mensaje automático. En los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Con los datos de ejemplo; todo por testid, rol o
 * atributo; textos inventados. El envío en sí lo prueba tests/unit/lines-auto-replies.test.ts.
 */

test.describe.configure({ timeout: 360_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function newPerson(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `lines-auto-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", args: [email] });
  } finally {
    db.close();
  }
  return ctx;
}

type Line = { id: string; canManage: boolean; active: boolean; settings: { greetingOn: boolean; awayOn: boolean; awayMode: string; greetingText: string } };

test('Lines, mensajes automáticos: editar, guardar, Esc, la línea del historial y los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const ctx = await newPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
    const lines = ((await (await ctx.request.get('/api/groups/auto-replies')).json()) as { lines: Line[] }).lines;
    expect(lines.length).toBeGreaterThan(0);
    const target = lines.find((l) => l.canManage)!;
    expect(target).toBeTruthy();
    expect(target.active).toBe(false);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('auto-replies');
    const row = panel.locator(`[data-testid="auto-reply-line"][data-line="${target.id}"]`);
    await expect(row).toBeVisible();
    await expect(row.getByTestId('auto-reply-state')).not.toHaveAttribute('data-on', /.*/);

    // Esc cierra el diálogo sin guardar.
    await row.getByTestId('auto-reply-edit').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('auto-greeting-on').check();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(row.getByTestId('auto-reply-state')).not.toHaveAttribute('data-on', /.*/);

    // Prender la bienvenida sin texto no deja guardar; con texto, sí. Ausencia fuera del horario.
    await row.getByTestId('auto-reply-edit').click();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('auto-greeting-on').check();
    await expect(dialog.getByTestId('auto-reply-save')).toBeDisabled();
    await dialog.getByTestId('auto-greeting-text').fill(`Hola ${uid()}, gracias por escribir`);
    await dialog.getByTestId('auto-away-on').check();
    await dialog.getByTestId('auto-away-text').fill('Volvemos el lunes');
    await dialog.getByTestId('auto-away-mode-outside').check();
    await expect(dialog.getByRole('list').getByRole('listitem')).toHaveCount(7);
    await expect(dialog.getByTestId('auto-reply-save')).toBeEnabled();
    const saved = page.waitForResponse((r) => r.url().includes('/api/groups/auto-replies') && r.request().method() === 'PUT');
    await dialog.getByTestId('auto-reply-save').click();
    expect((await saved).ok()).toBe(true);
    await expect(dialog).toBeHidden();
    await expect(row.getByTestId('auto-reply-state')).toHaveAttribute('data-on', 'true');

    // Queda guardado después de recargar.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row.getByTestId('auto-reply-state')).toHaveAttribute('data-on', 'true');
    const after = ((await (await ctx.request.get('/api/groups/auto-replies')).json()) as { lines: Line[] }).lines.find((l) => l.id === target.id)!;
    expect(after.settings).toMatchObject({ greetingOn: true, awayOn: true, awayMode: 'outside' });

    // Entre fechas: el último día antes del primero no deja guardar.
    await row.getByTestId('auto-reply-edit').click();
    await dialog.getByTestId('auto-away-mode-dates').check();
    await dialog.getByTestId('auto-away-from').fill('2027-01-10');
    await dialog.getByTestId('auto-away-until').fill('2027-01-05');
    await expect(dialog.getByTestId('auto-reply-save')).toBeDisabled();
    await dialog.getByTestId('auto-away-until').fill('2027-01-20');
    await expect(dialog.getByTestId('auto-reply-save')).toBeEnabled();

    // El diálogo y la lista en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
    for (const [i, look] of LOOKS.entries()) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(row).toBeVisible();
          await row.scrollIntoViewIfNeeded();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-auto-list-${look}-${theme}-${width}.png`) });
          await row.getByTestId('auto-reply-edit').click();
          await expect(dialog).toBeVisible();
          // La captura, con la entrada del diálogo ya terminada.
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          // Sin scroll de costado dentro del diálogo (el horario de la semana entra a 390).
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`lines-auto-dialog-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
    expect((await ctx.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
    await ctx.addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);

    // En el chat: la línea del historial justo antes del mensaje automático.
    const chat = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Array<{ id: string; kind: string; numberId: string }> }).rows.find((c) => c.kind === 'dm')!;
    expect(chat).toBeTruthy();
    const db = e2eDb();
    const sysId = `e2e-auto-${uid()}`;
    try {
      const owner = (await db.execute({ sql: 'SELECT user_id, number_id FROM groups_chats WHERE id = ?', args: [chat.id] })).rows[0] as unknown as { user_id: string; number_id: string };
      const at = new Date().toISOString();
      await db.execute({
        sql: `INSERT INTO groups_messages (id, user_id, chat_id, number_id, provider_message_id, direction, sender_phone, sender_name, author_id, author_kind, body, media_url, media_type, media_name, reply_to_id, status, error, created_at, forwarded, meta)
              VALUES (?, ?, ?, ?, NULL, 'system', '', '', NULL, 'event', '', '', '', '', NULL, 'sent', '', ?, 0, ?)`,
        args: [sysId, owner.user_id, chat.id, owner.number_id, at, JSON.stringify({ event: 'auto_reply', kind: 'away' })],
      });
    } finally {
      db.close();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/en/app/lines/inbox/${chat.id}`, { waitUntil: 'networkidle' });
    const line = page.locator(`#m-${sysId}`);
    await expect(line).toBeVisible();
    await expect(line).toHaveClass(/gr-system/);
    await expect(line.locator('span').first()).not.toBeEmpty();
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
