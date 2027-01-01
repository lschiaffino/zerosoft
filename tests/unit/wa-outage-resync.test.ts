/**
 * Lines e Inbox: después de una caída, volver a traer de WhatsApp lo que llegó mientras tanto (lib/wa-outage-resync.ts y
 * el sync acotado de lib/inbox/import-jobs.ts), con el WhatsApp falso y su historial (lib/groups-provider-fake.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { listImports, startWhatsappImport, startWhatsappResync, stepOwnImport } from '@/lib/inbox/import-jobs';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { checkOutageResync, OUTAGE_MIN_MS } from '@/lib/wa-outage-resync';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('INBOX_FAKE_HISTORY', '1');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** El historial falso empieza el 1/1/2026 y tiene un mensaje por hora. */
const BASE = Math.floor(Date.UTC(2026, 0, 1) / 1000);

async function linked() {
  const u = await makeUser('wor');
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', sync_cursor = ? WHERE id = ?").run(JSON.stringify({ phase: 'done', page: 0 }), account.id);
  await new Promise((r) => setTimeout(r, 1600));
  return { owner: u.id, account };
}

async function jobsOf(accountId: string) {
  return (await getDb().prepare("SELECT id, status, cursor FROM inbox_imports WHERE account_id = ? AND kind = 'whatsapp' ORDER BY created_at").all(accountId)) as Array<{ id: string; status: string; cursor: string }>;
}

describe('sync de Inbox después de una caída', () => {
  it('trae solo los chats con movimiento desde la caída, y de cada uno hasta esa hora', async () => {
    const { owner, account } = await linked();
    // La caída fue en la hora 100 del historial: Ana (230 mensajes) siguió hablando; Beto (15) y el grupo (40) no.
    expect(await startWhatsappResync(account, BASE + 100 * 3600)).toBe(true);
    // Uno por cuenta a la vez.
    expect(await startWhatsappResync(account, BASE)).toBe(false);
    const [job] = await jobsOf(account.id);
    // No se ve en la pantalla.
    expect((await listImports(owner)).some((j) => j.id === job.id)).toBe(false);
    let last = await stepOwnImport(owner, job.id);
    for (let i = 0; i < 20 && last.status !== 'done'; i++) last = await stepOwnImport(owner, job.id);
    expect(last.status).toBe('done');
    // Ana: la página de los 100 más nuevos (hora 130 a 229) y la siguiente, que ya llega a antes de la caída.
    expect(last.progress).toMatchObject({ chats: 1, chatsDone: 1, pages: 2, messages: 200 });
    const titles = ((await getDb().prepare('SELECT title FROM inbox_threads WHERE account_id = ?').all(account.id)) as Array<{ title: string }>).map((r) => r.title);
    expect(titles).toContain('Historial Ana');
    expect(titles).not.toContain('Historial Beto');
  });

  it('si la persona pide la importación completa, reemplaza al sync', async () => {
    const { owner, account } = await linked();
    await startWhatsappResync(account, BASE + 100 * 3600);
    const full = await startWhatsappImport(owner);
    const jobs = await jobsOf(account.id);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].status).toBe('cancelled');
    expect(jobs[1].id).toBe(full.id);
    expect(JSON.parse(jobs[1].cursor)).not.toHaveProperty('since');
  });
});

describe('el pulso del cron', () => {
  it('sin caída no hace nada; después de una caída encola el sync de cada cuenta conectada, una sola vez', async () => {
    const { account } = await linked();
    const db = getDb();
    await db.prepare('DELETE FROM wa_outage_watch').run();
    const t0 = Date.now();
    // La primera vez solo deja el pulso.
    expect(await checkOutageResync(t0)).toBeNull();
    expect(await checkOutageResync(t0 + 60_000)).toBeNull();
    expect(await checkOutageResync(t0 + 120_000)).toBeNull();
    expect(await jobsOf(account.id)).toHaveLength(0);

    // 20 minutos sin cron.
    const back = t0 + 120_000 + 20 * 60_000;
    const res = await checkOutageResync(back);
    expect(res).not.toBeNull();
    expect(res!.inbox).toBeGreaterThanOrEqual(1);
    // Desde un poco antes de la última corrida buena.
    expect(res!.from).toBeLessThan(t0 + 120_000);
    const jobs = await jobsOf(account.id);
    expect(jobs).toHaveLength(1);
    expect(JSON.parse(jobs[0].cursor).since).toBe(Math.floor(res!.from / 1000));
    // La corrida del mismo minuto no encola otra vez, y la siguiente tampoco (no hubo otra caída).
    expect(await checkOutageResync(back + 1000)).toBeNull();
    expect(await checkOutageResync(back + 60_000)).toBeNull();
    expect(await jobsOf(account.id)).toHaveLength(1);
    expect(OUTAGE_MIN_MS).toBeGreaterThan(60_000);
  });
});
