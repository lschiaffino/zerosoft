import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, mensajes automáticos del WhatsApp (bienvenida y ausencia, como WhatsApp Business; lo mismo que Lines): en
 * Ajustes, el número dice cómo está y se edita en un diálogo (Esc cierra sin guardar; guardar queda después de
 * recargar). Con la ausencia prendida siempre, un mensaje que llega recibe la respuesta en el siguiente cron, marcada
 * como automática en el chat, y el chat sigue sin leer. En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin
 * scroll de costado. WhatsApp de prueba, cuenta propia, textos inventados; todo por testid, rol o atributo.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('inbox-auto-replies');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

type Line = { id: string; active: boolean; settings: { greetingOn: boolean; awayOn: boolean; awayMode: string } };

test('Inbox, mensajes automáticos del WhatsApp: editar, Esc, guardar, el envío marcado y los cinco aspectos', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const accountId = String(acc.id);
  const list = async () => ((await (await request.get('/api/inbox/auto-replies')).json()) as { lines: Line[] }).lines;
  await expect.poll(async () => (await list()).some((l) => l.id === accountId)).toBe(true);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="inbox-auto-replies"]');
  const row = section.locator(`[data-testid="auto-reply-line"][data-line="${accountId}"]`);
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  await expect(row.getByTestId('auto-reply-state')).not.toHaveAttribute('data-on', /.*/);

  // Esc cierra el diálogo sin guardar.
  const dialog = page.getByRole('dialog');
  await row.getByTestId('auto-reply-edit').click();
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('auto-away-on').check();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row.getByTestId('auto-reply-state')).not.toHaveAttribute('data-on', /.*/);

  // Ausencia siempre: sin texto no deja guardar; con texto, sí.
  await row.getByTestId('auto-reply-edit').click();
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('auto-away-on').check();
  await dialog.getByTestId('auto-away-mode-always').check();
  await expect(dialog.getByTestId('auto-reply-save')).toBeDisabled();
  await dialog.getByTestId('auto-away-text').fill(`Volvemos pronto ${uid()}`);
  await expect(dialog.getByTestId('auto-reply-save')).toBeEnabled();
  const saved = page.waitForResponse((r) => r.url().includes('/api/inbox/auto-replies') && r.request().method() === 'PUT');
  await dialog.getByTestId('auto-reply-save').click();
  expect((await saved).ok()).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(row.getByTestId('auto-reply-state')).toHaveAttribute('data-on', 'true');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(row.getByTestId('auto-reply-state')).toHaveAttribute('data-on', 'true');
  expect((await list()).find((l) => l.id === accountId)!.settings).toMatchObject({ awayOn: true, awayMode: 'always' });

  // Llega un mensaje (después de guardar) y corre el cron: sale la ausencia, marcada en el chat.
  const who = phone();
  const hook = await request.post(`/api/inbox/webhook/${accountId}/${acc.webhook_secret}`, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `AR ${uid()}`, providerMessageId: `ar-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(hook.ok(), await hook.text()).toBe(true);
  let threadId = '';
  await expect.poll(async () => (threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [accountId, who]))[0]?.id ?? ''))).not.toBe('');
  // El paso de Inbox corre al principio del cron; el resto del cron puede tardar, así que no se espera la respuesta.
  void request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' }, timeout: 240_000 }).catch(() => null);
  await expect
    .poll(async () => (await sql('SELECT kind FROM inbox_wa_auto_sent WHERE thread_id = ?', [threadId])).map((r) => String(r.kind)), {
      timeout: 240_000,
      intervals: [1_000, 3_000, 5_000],
    })
    .toEqual(['away']);
  // El chat sigue sin leer y esperando respuesta.
  const [thread] = await sql('SELECT unread FROM inbox_threads WHERE id = ?', [threadId]);
  expect(Number(thread.unread)).toBeGreaterThan(0);
  // Ajustes y diálogo en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await row.scrollIntoViewIfNeeded();
          await expect(row).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-auto-list-${look}-${theme}-${width}.png`) });
          await row.getByTestId('auto-reply-edit').click();
          await expect(dialog).toBeVisible();
          await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
          expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`inbox-auto-dialog-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  // En el chat, el mensaje automático dice que lo es.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/inbox?t=${threadId}`);
  const tag = page.getByTestId('wa-auto-tag');
  await expect(tag).toBeVisible({ timeout: 60_000 });
  await expect(tag).toHaveAttribute('data-kind', 'away');
  await page.screenshot({ path: testInfo.outputPath('inbox-auto-thread.png') });
  expect(errors).toEqual([]);
});
