/**
 * Inbox, borradores automáticos (como Auto Drafts de Superhuman; lib/inbox/auto-drafts.ts): con la opción de la
 * cuenta de correo prendida, un correo que llega y pide respuesta queda con un borrador de la IA en el hilo. Nunca
 * pisa lo que escribió la persona, cada correo se mira una vez y nada se manda. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, addMessage, createAccount, getAccount, getThreadRow, saveDraft, upsertThread } from '@/lib/inbox/core';
import { AUTO_DRAFT_LIMITS, runAutoDrafts, setAccountAutoDrafts } from '@/lib/inbox/auto-drafts';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('INBOX_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

const uid = () => Math.random().toString(36).slice(2, 8);
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

async function world(on = true) {
  const owner = (await makeUser(`ad-${uid()}`)).id;
  const mail = await createAccount(owner, { kind: 'gmail', provider: 'fake', address: 'me@example.test' });
  if (on) await setAccountAutoDrafts(owner, mail.id, true);
  const thread = async (body: string, opts: { meta?: string; at?: string; fromMe?: boolean } = {}) => {
    const t = await upsertThread(mail, { externalId: `t-${uid()}`, kind: 'email', title: `Hilo ${uid()}`, handle: 'ana@example.test' });
    await addMessage(t, { externalId: `m-${uid()}`, fromMe: !!opts.fromMe, senderName: 'Ana', senderHandle: 'ana@example.test', subject: 'Reunión', body, sentAt: opts.at ?? ago(10), ...(opts.meta ? { meta: opts.meta } : {}) });
    return t;
  };
  return { owner, mail, thread };
}

/** Un escritor que anota a qué hilos se le pidió y devuelve un texto fijo. */
function writer(text = 'Hola Ana, el jueves me queda bien.') {
  const calls: string[] = [];
  return { calls, write: async (_owner: string, id: string) => (calls.push(id), text) };
}

const draftOf = async (owner: string, id: string) => (await getThreadRow(owner, id)).draft;

describe('borradores automáticos', () => {
  it('un correo que pide respuesta queda con borrador; uno que no, sin borrador; nada se manda', async () => {
    const w = await world();
    const ask = await w.thread('¿Te queda bien el jueves a las 10?');
    const thanks = await w.thread('Gracias, ya lo recibí.');
    const wr = writer();
    // Borrar los candidatos de otras pruebas no hace falta: el escritor solo cuenta los de este mundo.
    await runAutoDrafts(new Date(), Date.now() + 20_000, wr.write);
    expect(await draftOf(w.owner, ask.id)).toBe('Hola Ana, el jueves me queda bien.');
    expect(await draftOf(w.owner, thanks.id)).toBe('');
    expect(wr.calls).toContain(ask.id);
    expect(wr.calls).not.toContain(thanks.id);
    const sent = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(ask.id)) as { n: number };
    expect(Number(sent.n)).toBe(0);
  });

  it('cada correo se mira una vez; si llega otro, se mira el nuevo', async () => {
    const w = await world();
    const t = await w.thread('Can you send the deck?');
    const wr = writer();
    await runAutoDrafts(new Date(), Date.now() + 20_000, wr.write);
    await saveDraft(w.owner, t.id, '');
    await runAutoDrafts(new Date(), Date.now() + 20_000, wr.write);
    expect(wr.calls.filter((x) => x === t.id)).toHaveLength(1);
    await addMessage(t, { externalId: `m-${uid()}`, fromMe: false, senderName: 'Ana', body: 'Let me know when you have it.', sentAt: ago(1) });
    await runAutoDrafts(new Date(), Date.now() + 20_000, wr.write);
    expect(wr.calls.filter((x) => x === t.id)).toHaveLength(2);
  });

  it('nunca pisa un borrador de la persona, ni escribe si contestó o si la opción está apagada', async () => {
    const w = await world();
    const mine = await w.thread('¿Me mandás el presupuesto?');
    await saveDraft(w.owner, mine.id, 'Lo que estaba escribiendo');
    const answered = await w.thread('¿Nos vemos mañana?');
    await addMessage(answered, { externalId: `m-${uid()}`, fromMe: true, body: 'Sí, dale.', sentAt: ago(1) });
    const off = await world(false);
    const offThread = await off.thread('¿Confirmás la reserva?');
    const wr = writer();
    await runAutoDrafts(new Date(), Date.now() + 20_000, wr.write);
    expect(await draftOf(w.owner, mine.id)).toBe('Lo que estaba escribiendo');
    expect(await draftOf(w.owner, answered.id)).toBe('');
    expect(await draftOf(off.owner, offThread.id)).toBe('');
    expect(wr.calls).not.toContain(mine.id);
    expect(wr.calls).not.toContain(answered.id);
    expect(wr.calls).not.toContain(offThread.id);
  });

  it('si la persona escribe mientras la IA trabaja, queda lo suyo', async () => {
    const w = await world();
    const t = await w.thread('¿Podés revisar el contrato?');
    await runAutoDrafts(new Date(), Date.now() + 20_000, async (owner, id) => {
      if (id === t.id) await saveDraft(owner, id, 'Lo escribí yo');
      return 'Borrador de la IA';
    });
    expect(await draftOf(w.owner, t.id)).toBe('Lo escribí yo');
  });

  it('salta los avisos de una lista, lo viejo y los archivados; un error de la IA no rompe nada', async () => {
    const w = await world();
    const list = await w.thread('¿Ya viste nuestras promociones?', { meta: JSON.stringify({ unsub: { url: 'https://list.example.test/baja' } }) });
    const old = await w.thread('¿Seguimos con esto?', { at: new Date(Date.now() - AUTO_DRAFT_LIMITS.maxAgeMs - 3_600_000).toISOString() });
    const archived = await w.thread('¿Lo cerramos?');
    await getDb().prepare('UPDATE inbox_threads SET archived_at = ? WHERE id = ?').run(ago(1), archived.id);
    const boom = await w.thread('¿Me llamás?');
    const wr = writer();
    const r = await runAutoDrafts(new Date(), Date.now() + 20_000, async (owner, id) => {
      if (id === boom.id) throw new Error('modelo caído');
      return wr.write(owner, id);
    });
    expect(r.failed).toBeGreaterThanOrEqual(1);
    for (const t of [list, old, archived, boom]) expect(await draftOf(w.owner, t.id)).toBe('');
    expect(wr.calls).not.toContain(list.id);
    expect(wr.calls).not.toContain(old.id);
    expect(wr.calls).not.toContain(archived.id);
  });

  it('dos corridas a la vez no piden dos borradores del mismo correo', async () => {
    const w = await world();
    const t = await w.thread('¿Cuándo llega el pedido?');
    const wr = writer();
    await Promise.all([runAutoDrafts(new Date(), Date.now() + 20_000, wr.write), runAutoDrafts(new Date(), Date.now() + 20_000, wr.write)]);
    expect(wr.calls.filter((x) => x === t.id)).toHaveLength(1);
  });

  it('con la IA de prueba: el borrador por defecto sale de la IA de Inbox', async () => {
    const w = await world();
    const t = await w.thread('¿Te queda bien el martes?');
    await runAutoDrafts();
    expect((await draftOf(w.owner, t.id)).length).toBeGreaterThan(0);
  });

  it('la opción es de la cuenta de correo de la persona: aparece en la cuenta y no se prende en la de otro', async () => {
    const w = await world(false);
    expect(accountDto(await getAccount(w.owner, w.mail.id)).autoDrafts).toBe(false);
    expect(await setAccountAutoDrafts(w.owner, w.mail.id, true)).toBe(true);
    expect(accountDto(await getAccount(w.owner, w.mail.id)).autoDrafts).toBe(true);
    const other = await world(false);
    expect(await setAccountAutoDrafts(other.owner, w.mail.id, false)).toBe(false);
    expect(accountDto(await getAccount(w.owner, w.mail.id)).autoDrafts).toBe(true);
  });
});
