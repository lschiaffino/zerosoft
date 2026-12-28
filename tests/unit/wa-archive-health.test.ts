/**
 * Salud del archivado con WhatsApp (lib/wa-archive-health.ts): la lectura del gateway (/chat/appState), los
 * archivados de acá que fallan, el indicio blando sin avisos del teléfono, y que solo se escribe cuando cambia.
 * Con el WhatsApp falso; nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, getAccountById } from '@/lib/inbox/core';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { evolutionArchiveHealth } from '@/lib/groups-provider-bridge';
import { fakeSetAppState, resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, toNumberDto } from '@/lib/groups';
import { clearArchiveSyncError } from '@/lib/wa-archive-sync';
import { EVENT_BEAT_MS, decideHealth, noteArchiveEvents, probeVerdict, runArchiveHealth } from '@/lib/wa-archive-health';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const NOW = Date.parse('2026-12-28T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const DAY = 86_400_000;
const healthy = { connection: 'open', hasKeyId: true, hasKey: true, missingKeys: 0, regularLow: 12 };

describe('la lectura del gateway', () => {
  it('normaliza /chat/appState (con o sin `response`) y no inventa datos', () => {
    const raw = { connection: 'open', hasKeyId: true, hasKey: false, missingKeys: 2, versions: { regular_low: null, regular: 4 }, records: {}, lastServerAnswer: {} };
    expect(evolutionArchiveHealth(raw)).toEqual({ connection: 'open', hasKeyId: true, hasKey: false, missingKeys: 2, regularLow: null });
    expect(evolutionArchiveHealth({ response: { ...raw, hasKey: true, versions: { regular_low: 7 } } })?.regularLow).toBe(7);
    expect(evolutionArchiveHealth({ message: 'not found' })).toBeNull();
    expect(evolutionArchiveHealth(null)).toBeNull();
  });

  it('veredicto: sin clave o sin regular_low es roto; recién vinculada o desconectada no se juzga', () => {
    expect(probeVerdict(healthy, ago(10 * DAY), NOW)).toBe('');
    expect(probeVerdict({ ...healthy, hasKey: false }, ago(10 * DAY), NOW)).toBe('missing_key');
    expect(probeVerdict({ ...healthy, hasKeyId: false }, ago(10 * DAY), NOW)).toBe('missing_key');
    expect(probeVerdict({ ...healthy, regularLow: null }, ago(10 * DAY), NOW)).toBe('sync_failed');
    expect(probeVerdict({ ...healthy, regularLow: null }, ago(10 * 60_000), NOW)).toBeNull();
    expect(probeVerdict({ ...healthy, hasKey: false, connection: 'connecting' }, ago(10 * DAY), NOW)).toBeNull();
    expect(probeVerdict(null, ago(10 * DAY), NOW)).toBeNull();
  });
});

describe('decideHealth', () => {
  const base = { verdict: null, pushFailures: 0, lastEventAt: null, lastInboundAt: ago(60_000), linkedAt: ago(30 * DAY), now: NOW };
  it('con la lectura del gateway sana, quien nunca archiva en el teléfono no recibe aviso', () => {
    expect(decideHealth({ ...base, verdict: '' })).toBe('');
  });
  it('sin lectura: activa, vinculada hace más de 7 días y sin avisos del teléfono es el indicio blando', () => {
    expect(decideHealth(base)).toBe('no_events');
    expect(decideHealth({ ...base, lastEventAt: ago(2 * DAY) })).toBe('');
    expect(decideHealth({ ...base, linkedAt: ago(3 * DAY) })).toBe('');
    expect(decideHealth({ ...base, lastInboundAt: ago(3 * DAY) })).toBe('');
  });
  it('lo roto del gateway gana; después, los archivados de acá que fallan', () => {
    expect(decideHealth({ ...base, verdict: 'missing_key', pushFailures: 9 })).toBe('missing_key');
    expect(decideHealth({ ...base, verdict: '', pushFailures: 3 })).toBe('push_failing');
    expect(decideHealth({ ...base, verdict: '', pushFailures: 2 })).toBe('');
  });
});

describe('el chequeo de cada hora', () => {
  it('Inbox: una línea sin clave queda marcada y avisa; al curarse se borra; sin cambios no escribe', async () => {
    const u = await makeUser('wa-health-a');
    const { account } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    fakeSetAppState(`inbox-${account.id}`, { ...healthy, hasKey: false });
    let r = await runArchiveHealth();
    let row = (await getAccountById(account.id))!;
    expect(row.archive_health).toBe('missing_key');
    expect(accountDto(row).archiveSyncBroken).toBe(true);
    expect(r.flagged).toBeGreaterThanOrEqual(1);

    // Igual que antes: no escribe.
    const spy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await runArchiveHealth();
    expect(spy.mock.calls.filter((c) => String(c[0]).includes('wa-archive-health'))).toEqual([]);
    spy.mockRestore();

    fakeSetAppState(`inbox-${account.id}`, healthy);
    r = await runArchiveHealth();
    row = (await getAccountById(account.id))!;
    expect(row.archive_health).toBe('');
    expect(accountDto(row).archiveSyncBroken).toBe(false);
  });

  it('Lines: archivados de acá que siguen fallando marcan la línea; volver a vincular lo borra', async () => {
    const u = await makeUser('wa-health-b');
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    await connectNumber(u.id, n.id);
    await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
    const db = getDb();
    for (let i = 0; i < 3; i++) {
      const chatId = `chat-${n.id}-${i}`;
      await db
        .prepare("INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, created_at, updated_at) VALUES (?, ?, ?, ?, 'dm', 'Prueba', ?, ?)")
        .run(chatId, u.id, n.id, `54911000062${i}0@s.whatsapp.net`, new Date().toISOString(), new Date().toISOString());
      await db
        .prepare("INSERT INTO wa_archive_push (app, chat_id, scope_id, archived, version, requested_at, attempts, next_at, last_error) VALUES ('lines', ?, ?, 1, 1, ?, 3, ?, 'unreachable')")
        .run(chatId, u.id, new Date().toISOString(), new Date().toISOString());
    }
    await runArchiveHealth();
    let row = (await getNumberRowById(n.id))!;
    expect(row.archive_health).toBe('push_failing');
    expect(toNumberDto(row).archiveSyncBroken).toBe(true);
    await clearArchiveSyncError('lines', n.id);
    row = (await getNumberRowById(n.id))!;
    expect(row.archive_health).toBe('');
  });

  it('un gateway que no informa no marca nada si la línea recibe avisos de archivado', async () => {
    const u = await makeUser('wa-health-c');
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    await connectNumber(u.id, n.id);
    await getDb()
      .prepare("UPDATE groups_numbers SET status = 'connected', status_since = ?, wa_last_inbound_at = ?, last_archive_event_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 30 * DAY).toISOString(), new Date().toISOString(), new Date(Date.now() - DAY).toISOString(), n.id);
    fakeSetAppState(n.id, null);
    await runArchiveHealth();
    expect((await getNumberRowById(n.id))!.archive_health).toBe('');
    // Sin avisos en más de 7 días: el indicio blando; el próximo aviso del teléfono lo levanta.
    await getDb().prepare('UPDATE groups_numbers SET last_archive_event_at = ? WHERE id = ?').run(new Date(Date.now() - 9 * DAY).toISOString(), n.id);
    await runArchiveHealth();
    let row = (await getNumberRowById(n.id))!;
    expect(row.archive_health).toBe('no_events');
    await noteArchiveEvents('lines', row);
    row = (await getNumberRowById(n.id))!;
    expect(row.archive_health).toBe('');
    expect(Date.now() - Date.parse(row.last_archive_event_at!)).toBeLessThan(60_000);
  });

  it('mira todas las líneas, no solo la primera página (con muchas cuentas conectadas)', async () => {
    const u = await makeUser('wa-health-e');
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const n = await createNumber(u.id, u.id, { provider: 'fake' });
      await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
      ids.push(n.id);
    }
    const seen = new Set<string>();
    const r = await runArchiveHealth({
      limit: 1,
      provider: async (app, id) => {
        if (app === 'lines') seen.add(id);
        return { archiveHealth: async () => ({ ...healthy, hasKey: !ids.includes(id) }) };
      },
    });
    for (const id of ids) {
      expect(seen.has(id)).toBe(true);
      expect((await getNumberRowById(id))!.archive_health).toBe('missing_key');
    }
    expect(r.checked).toBeGreaterThanOrEqual(3);
  });
});

describe('noteArchiveEvents', () => {
  it('mueve la hora como mucho una vez por hora', async () => {
    const u = await makeUser('wa-health-d');
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    const t0 = Date.now();
    await noteArchiveEvents('lines', { id: n.id, last_archive_event_at: null, archive_health: '' }, t0);
    const first = (await getNumberRowById(n.id))!.last_archive_event_at;
    expect(first).toBe(new Date(t0).toISOString());
    await noteArchiveEvents('lines', { id: n.id, last_archive_event_at: first, archive_health: '' }, t0 + 60_000);
    expect((await getNumberRowById(n.id))!.last_archive_event_at).toBe(first);
    await noteArchiveEvents('lines', { id: n.id, last_archive_event_at: first, archive_health: '' }, t0 + EVENT_BEAT_MS + 1);
    expect((await getNumberRowById(n.id))!.last_archive_event_at).toBe(new Date(t0 + EVENT_BEAT_MS + 1).toISOString());
  });
});
