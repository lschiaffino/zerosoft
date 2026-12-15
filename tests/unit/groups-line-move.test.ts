import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace, updateWorkspace } from '@/lib/workspace';
import { moveLineToWorkspace, personalLines } from '@/lib/groups-line-move';
import { makeUser } from './helpers';

const db = () => getDb();
const one = async <T,>(sql: string, ...args: unknown[]) => (await db().prepare(sql).get(...args)) as T;

/** Darwin AI con una persona que conectó una línea en su espacio personal, con un chat, un mensaje y vínculos personales. */
async function setup() {
  const owner = await makeUser('owner');
  const ws = await ensureWorkspace(owner.id);
  await updateWorkspace(ws.id, { name: 'Darwin AI', mode: 'team' });
  const mate = await makeUser('mate');
  await addMember(ws.id, mate.id, 'member');
  const n = `n-${mate.id}`;
  const chat = `c-${mate.id}`;
  await db().prepare("INSERT INTO groups_numbers (id, user_id, name, phone, provider, webhook_secret, status) VALUES (?, ?, 'Ventas', '+5491100001510', 'fake', 's', 'connected')").run(n, mate.id);
  await db()
    .prepare("INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, crm_contact_id, assigned_to) VALUES (?, ?, ?, 'p1', 'dm', 'Cliente', 'crm-personal', ?)")
    .run(chat, mate.id, n, mate.id);
  await db().prepare("INSERT INTO groups_messages (id, user_id, number_id, chat_id, direction, body) VALUES (?, ?, ?, ?, 'in', 'hola')").run(`m-${mate.id}`, mate.id, n, chat);
  await db().prepare("INSERT INTO groups_labels (id, user_id, name) VALUES (?, ?, 'VIP')").run(`l-${mate.id}`, mate.id);
  await db().prepare('INSERT INTO groups_chat_labels (chat_id, label_id) VALUES (?, ?)').run(chat, `l-${mate.id}`);
  await db()
    .prepare("INSERT INTO groups_recurring (id, user_id, number_id, name, body, chat_ids, status) VALUES (?, ?, ?, 'Lunes', 'hola', '[]', 'active')")
    .run(`r-${mate.id}`, mate.id, n);
  return { owner, ws, mate, n, chat };
}

describe('Pasar al workspace una línea del espacio personal oculto', () => {
  const before = process.env.PERSONAL_SPACE_ENABLED;
  beforeEach(() => {
    delete process.env.PERSONAL_SPACE_ENABLED;
  });
  afterEach(() => {
    if (before === undefined) delete process.env.PERSONAL_SPACE_ENABLED;
    else process.env.PERSONAL_SPACE_ENABLED = before;
  });

  it('mueve la línea, sus chats y mensajes; queda de la persona y restringida; suelta lo personal; deja registro', async () => {
    const { owner, mate, n, chat } = await setup();
    expect((await personalLines(mate.id)).map((l) => l.id)).toEqual([n]);
    const res = await moveLineToWorkspace({ personId: mate.id, numberId: n, workspaceOwnerId: owner.id });
    expect(res).toEqual({ numberId: n, chats: 1, messages: 1 });
    expect(await one('SELECT user_id, owner_id, visibility FROM groups_numbers WHERE id = ?', n)).toEqual({ user_id: owner.id, owner_id: mate.id, visibility: 'restricted' });
    expect(await one('SELECT user_id, crm_contact_id, assigned_to FROM groups_chats WHERE id = ?', chat)).toEqual({ user_id: owner.id, crm_contact_id: null, assigned_to: mate.id });
    expect(await one('SELECT user_id FROM groups_messages WHERE chat_id = ?', chat)).toEqual({ user_id: owner.id });
    // La label era del espacio personal: el vínculo se suelta, la label queda ahí.
    expect(await one('SELECT COUNT(*) AS n FROM groups_chat_labels WHERE chat_id = ?', chat)).toEqual({ n: 0 });
    expect(await one('SELECT user_id FROM groups_labels WHERE id = ?', `l-${mate.id}`)).toEqual({ user_id: mate.id });
    // Lo programado en el espacio personal no sale por la línea desde el workspace.
    expect(await one('SELECT status FROM groups_recurring WHERE id = ?', `r-${mate.id}`)).toEqual({ status: 'paused' });
    const audit = await one<{ actor_id: string; detail: string }>("SELECT actor_id, detail FROM groups_audit WHERE user_id = ? AND action = 'line_moved'", owner.id);
    expect(audit.actor_id).toBe(mate.id);
    expect(JSON.parse(audit.detail)).toMatchObject({ numberId: n, line: 'Ventas', chats: 1, messages: 1 });
    expect(await personalLines(mate.id)).toEqual([]);
    // Dos veces no: ya no está en el espacio personal.
    expect(await moveLineToWorkspace({ personId: mate.id, numberId: n, workspaceOwnerId: owner.id })).toBe('not_found');
  });

  it('solo hacia un workspace del que es parte, y solo sus propias líneas', async () => {
    const { mate, n } = await setup();
    const stranger = await makeUser('stranger');
    await ensureWorkspace(stranger.id);
    expect(await moveLineToWorkspace({ personId: mate.id, numberId: n, workspaceOwnerId: stranger.id })).toBe('not_member');
    const other = await setup();
    expect(await moveLineToWorkspace({ personId: mate.id, numberId: other.n, workspaceOwnerId: other.owner.id })).toBe('not_member');
    // Del workspace de la otra persona sí es parte, pero la línea no es suya.
    await addMember(other.ws.id, mate.id, 'member');
    expect(await moveLineToWorkspace({ personId: mate.id, numberId: other.n, workspaceOwnerId: other.owner.id })).toBe('not_found');
    expect(await one('SELECT user_id FROM groups_numbers WHERE id = ?', other.n)).toEqual({ user_id: other.mate.id });
  });

  it('con el espacio personal visible (switch prendido) no hay nada que pasar', async () => {
    const { owner, mate, n } = await setup();
    process.env.PERSONAL_SPACE_ENABLED = '1';
    expect(await personalLines(mate.id)).toEqual([]);
    expect(await moveLineToWorkspace({ personId: mate.id, numberId: n, workspaceOwnerId: owner.id })).toBe('not_hidden');
    expect(await one('SELECT user_id FROM groups_numbers WHERE id = ?', n)).toEqual({ user_id: mate.id });
  });
});
