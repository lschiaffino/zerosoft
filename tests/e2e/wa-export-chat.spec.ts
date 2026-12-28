import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Exportar chat" como el de WhatsApp (lib/chat-export-text.ts), en Inbox (menú de la cabecera del chat) y en Lines
 * (menú de la fila de la lista): baja un .txt con "[dd/mm/aa, hh:mm:ss] Nombre: texto". Con el WhatsApp falso, a
 * 1280 y a 390, sin scroll de costado; el menú cierra con Esc y tocando afuera. Nombres y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string, minutesAgo: number, fromMe = false) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe,
  senderPhone: fromMe ? '' : p,
  senderName: fromMe ? '' : name,
  providerMessageId: `x-${uid()}`,
  body,
  timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
});

/** Abre el menú, prueba Esc y clic afuera, y elige Exportar: devuelve el texto bajado. */
async function exportFrom(page: Page, openMenu: () => Promise<void>): Promise<{ name: string; text: string }> {
  // Los dos menús (components/groups/wa/Menu.tsx y components/ui/ContextMenu.tsx) marcan cada ítem con data-key.
  const item = page.locator('[role="menuitem"][data-key="export"]');
  await openMenu();
  await expect(item).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(item).toBeHidden();
  // Clic afuera, en la computadora (en el teléfono, abajo a la izquierda hay otro chat: lo abriría).
  if ((page.viewportSize()?.width ?? 0) >= 1000) {
    await openMenu();
    await expect(item).toBeVisible();
    await page.mouse.click(5, (page.viewportSize()?.height ?? 800) - 5);
    await expect(item).toBeHidden();
  }
  await openMenu();
  const [download] = await Promise.all([page.waitForEvent('download'), item.click()]);
  return { name: download.suggestedFilename(), text: await readFile((await download.path()) as string, 'utf8') };
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const LINE = /^\[\d\d\/\d\d\/\d\d, \d\d:\d\d:\d\d\] /;

test('Inbox: exportar chat baja el .txt de WhatsApp', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);

  for (const width of [1280, 390]) {
    const tag = uid();
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const name = `Export Prueba ${tag}`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
      data: { events: [msg(jid, p, name, `hola ${tag}\nsegunda línea`, 3), msg(jid, p, name, `respuesta ${tag}`, 2, true)] },
    });
    expect(res.ok(), await res.text()).toBe(true);
    const [thread] = await sql("SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?", [String(acc.id), `%${p}%`]);
    const threadId = String(thread.id);

    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
    const trigger = page.locator('.ib-wa-thread .wa-head').getByRole('button', { name: 'More actions', exact: true });
    await expect(trigger).toBeVisible({ timeout: 60_000 });
    const { name: file, text } = await exportFrom(page, () => trigger.click());
    expect(file).toMatch(/^WhatsApp Chat - .*\.txt$/);
    const lines = text.split('\n');
    expect(lines[0]).toBe(`Chat with ${name}`);
    const mine = lines.findIndex((l) => l.endsWith(`: hola ${tag}`));
    expect(lines[mine]).toMatch(LINE);
    expect(lines[mine]).toContain(`] ${name}: hola ${tag}`);
    expect(lines[mine + 1]).toBe('segunda línea');
    expect(lines.find((l) => l.endsWith(`respuesta ${tag}`))).toMatch(/\] You: respuesta /);
    await noSideScroll(page);
  }

  // Un correo no se exporta así, y sin sesión no se exporta nada.
  const anon = await page.context().browser()!.newContext();
  // DEMO_MODE: sin cookies todo pedido es el usuario demo; zs_e2e_as=session es "sin sesión de verdad".
  await anon.addCookies([{ name: 'zs_e2e_as', value: 'session', url: new URL(page.url()).origin }]);
  try {
    const r = await anon.request.get(`${new URL(page.url()).origin}/api/inbox/threads/nope/messages?export=txt`);
    expect(r.status()).toBe(401);
  } finally {
    await anon.close();
  }
});

test('Lines: exportar chat desde la lista baja el .txt de WhatsApp y el CSV sigue', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Export ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
      .toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };

    for (const width of [1280, 390]) {
      const tag = uid();
      const p = phone();
      const jid = `${p}@s.whatsapp.net`;
      const name = `Linea Prueba ${tag}`;
      const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, name, `consulta ${tag}`, 2)] } });
      expect(res.ok(), await res.text()).toBe(true);
      const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

      await page.setViewportSize({ width, height: 860 });
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toBeVisible({ timeout: 60_000 });
      const { text } = await exportFrom(page, () => row.click({ button: 'right' }));
      const line = text.split('\n').find((l) => l.endsWith(`consulta ${tag}`));
      expect(line).toMatch(LINE);
      expect(line).toContain(`: consulta ${tag}`);
      await noSideScroll(page);

      // También desde el ⋯ de la cabecera del chat abierto.
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      const head = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
      await expect(head).toBeVisible({ timeout: 60_000 });
      const fromHead = await exportFrom(page, () => head.click());
      expect(fromHead.text.split('\n').find((l) => l.endsWith(`consulta ${tag}`))).toMatch(LINE);
      await noSideScroll(page);

      const csv = await request.get(`/api/groups/export?type=messages&chat=${chatId}`);
      expect(csv.headers()['content-type']).toContain('text/csv');
      expect(await csv.text()).toContain(`consulta ${tag}`);
    }
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});
