import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox: el resumen del día que viene con la página es el del día de quien mira (la zona del navegador, cookie `tz`),
 * no el de UTC. Antes, a la noche en América la tarjeta decía mañana hasta que el navegador la volvía a pedir.
 * Se elige una zona en la que ahora mismo es otro día que en UTC (más 14 h o menos 12 h según la hora UTC), así la
 * prueba no depende de la hora en que corre. Nombres y números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

function dayIn(tz: string, at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

test('Inbox: la tarjeta del resumen del día viene con el día de la zona del navegador', async ({ page }) => {
  test.setTimeout(240_000);
  const baseURL = test.info().project.use.baseURL as string;
  const request = page.request;
  // Una zona donde ahora es otro día que en UTC.
  const tz = new Date().getUTCHours() >= 12 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
  expect(dayIn(tz)).not.toBe(dayIn('UTC'));

  // La tarjeta arranca apagada (Ajustes › Avisos › Resumen del día › Avanzado): se prende.
  expect((await request.patch('/api/daily-brief', { data: { card: true } })).ok()).toBe(true);
  // Algo para responder, así la tarjeta se muestra.
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  let me = '';
  try {
    const [u] = (await db.execute("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'")).rows;
    me = String(u.id);
    await db.execute({ sql: "DELETE FROM daily_brief_dismissals WHERE user_id = ? AND app = 'inbox'", args: [me] });
    const [acc] = (await db.execute({ sql: "SELECT id, webhook_secret FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp'", args: [me] })).rows;
    const from = `54900${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
      data: { events: [{ type: 'message', chatId: `${from}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: from, senderName: `Cliente ${uid()}`, providerMessageId: `bld-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
    });
    expect(res.ok(), await res.text()).toBe(true);
  } finally {
    db.close();
  }

  await page.context().addCookies([{ name: 'tz', value: encodeURIComponent(tz), url: baseURL }]);
  const html = await (await request.get('/en/app/inbox')).text();
  expect(html).toContain('data-testid="daily-brief"');
  expect(html).toContain(`data-day="${dayIn(tz)}"`);
  expect(html).not.toContain(`data-day="${dayIn('UTC')}"`);
});
