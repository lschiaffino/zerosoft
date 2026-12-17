import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { closeRepliedTasks, createGroupTask, fireTaskReminders, getGroupTask } from '@/lib/groups-tasks';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});

const tick = () => new Promise((r) => setTimeout(r, 5));

async function chat(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  const row = (await getNumberRowById(n.id))!;
  const jid = `54911${Math.floor(1e7 + Math.random() * 8e7)}@c.us`;
  const message = (id: string, fromMe = false) =>
    ingestEvents(row, [{ type: 'message' as const, chatId: jid, isGroup: false, fromMe, senderPhone: jid.split('@')[0], senderName: 'Ana', providerMessageId: id, body: 'hola' }]);
  await message(`${label}-1`);
  const c = (await listChats(user.id, user.id)).rows.find((x) => x.phone === jid.split('@')[0])!;
  return { user, chatId: c.id, message };
}

/** Si el cron tomó la tarea para avisar (reminded_for es su claim). */
const reminded = (id: string) =>
  getDb()
    .prepare('SELECT reminded_for FROM groups_tasks WHERE id = ?')
    .get(id)
    .then((r) => !!(r as { reminded_for: string | null }).reminded_for);

describe('Lines: recordame si no responde', () => {
  it('si el chat escribe después de crearla, la tarea se completa sola y no avisa', async () => {
    const { user, chatId, message } = await chat('unless-reply-1');
    const due = new Date(Date.now() + 3600_000).toISOString();
    const task = await createGroupTask(user.id, user.id, { chatId, title: 'Seguir con el presupuesto', dueAt: due, unlessReply: true });
    expect(task).toMatchObject({ unlessReply: true, repliedAt: null, done: false });
    // Lo que escribimos nosotros no cuenta.
    await tick();
    await message('unless-reply-1-out', true);
    expect(await closeRepliedTasks({ ws: user.id })).toBe(0);
    // Responde: se cierra una sola vez aunque corran dos barridos a la vez.
    await message('unless-reply-1-2');
    const [a, b] = await Promise.all([closeRepliedTasks({ ws: user.id }), closeRepliedTasks({ ws: user.id, chatId })]);
    expect(a + b).toBe(1);
    const after = await getGroupTask(user.id, task.id);
    expect(after?.done).toBe(true);
    expect(after?.repliedAt).toBeTruthy();
    // A la hora no avisa.
    await fireTaskReminders({ now: new Date(Date.now() + 2 * 3600_000) });
    expect(await reminded(task.id)).toBe(false);
  });

  it('sin la opción, o si no responde, avisa como siempre; el mensaje de antes de crearla no cuenta', async () => {
    const { user, chatId, message } = await chat('unless-reply-2');
    const due = new Date(Date.now() + 3600_000).toISOString();
    const plain = await createGroupTask(user.id, user.id, { chatId, title: 'Llamar', dueAt: due });
    const waiting = await createGroupTask(user.id, user.id, { chatId, title: 'Volver a escribir', dueAt: due, unlessReply: true });
    expect(plain.unlessReply).toBe(false);
    expect(await closeRepliedTasks({ ws: user.id })).toBe(0);
    await fireTaskReminders({ now: new Date(Date.now() + 2 * 3600_000) });
    expect(await reminded(plain.id)).toBe(true);
    expect(await reminded(waiting.id)).toBe(true);
    // Una respuesta después cierra solo la que lo pidió.
    await tick();
    await message('unless-reply-2-2');
    await closeRepliedTasks({ ws: user.id });
    expect((await getGroupTask(user.id, plain.id))?.done).toBe(false);
    expect((await getGroupTask(user.id, waiting.id))?.done).toBe(true);
  });

  it('otro workspace no cierra las tareas de este', async () => {
    const { user, chatId, message } = await chat('unless-reply-3');
    const other = await makeUser('unless-reply-3-other');
    const task = await createGroupTask(user.id, user.id, { chatId, title: 'Seguir', unlessReply: true });
    await tick();
    await message('unless-reply-3-2');
    expect(await closeRepliedTasks({ ws: other.id })).toBe(0);
    expect((await getGroupTask(user.id, task.id))?.done).toBe(false);
    expect(await closeRepliedTasks({ ws: user.id })).toBe(1);
  });
});
