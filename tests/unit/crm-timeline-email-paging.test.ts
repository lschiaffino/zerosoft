import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { getDb } from '@/lib/db';
import { createActivity, createCompany, createContact } from '@/lib/crm';
import { EMAIL_THREAD_PAGE, emailTimelineIndex, listEmailThreadPage } from '@/lib/crm-email';
import { buildRecordTimeline, countRecordActivities } from '@/lib/crm-timeline';
import { tabCountsWithTotals } from '@/components/crm/timelineModel';
import { asOwner, workspaceWithMember } from './access-helpers';

/**
 * Timeline de la ficha: los emails cargan por páginas de threads enteros hasta todo el historial, y las pestañas
 * cuentan el historial completo (lib/crm-timeline.ts, lib/crm-email.ts). Textos inventados.
 */

async function addEmail(ws: string, contactId: string, opts: { thread: string; at: string; activityId?: string }) {
  const id = randomUUID();
  await getDb()
    .prepare(
      `INSERT INTO crm_emails (id, user_id, contact_id, gmail_id, thread_id, source, direction, from_email, to_emails, subject, snippet, sent_at, activity_id)
       VALUES (?, ?, ?, ?, ?, 'gmail', 'in', 'a@client.test', 'me@acme.test', ?, 'zq snippet', ?, ?)`,
    )
    .run(id, ws, contactId, `g-${id}`, opts.thread, `zq ${opts.thread}`, opts.at, opts.activityId ?? null);
  await getDb().prepare('INSERT INTO crm_email_contacts (email_id, contact_id, user_id) VALUES (?, ?, ?)').run(id, contactId, ws);
  return id;
}

/** Fecha que baja un minuto por índice: el thread 0 es el más nuevo. */
const at = (i: number) => new Date(Date.UTC(2026, 10, 1, 12, 0, 0) - i * 60_000).toISOString();

describe('crm timeline email paging', () => {
  it('threads come in pages of whole threads, newest first, until the whole history', async () => {
    const w = await workspaceWithMember('tl-mail-page');
    const ws = w.owner.id;
    const c = await createContact(ws, { firstName: 'Mails' });
    const total = EMAIL_THREAD_PAGE + 7;
    for (let i = 0; i < total; i++) {
      // Cada thread con dos mensajes: el segundo, más viejo, no puede quedar en otra página.
      await addEmail(ws, c.id, { thread: `t${i}`, at: at(i * 2) });
      await addEmail(ws, c.id, { thread: `t${i}`, at: at(i * 2 + 1) });
    }
    const p1 = await listEmailThreadPage(ws, [c.id]);
    expect(p1.threads).toHaveLength(EMAIL_THREAD_PAGE);
    expect(p1.hasMore).toBe(true);
    expect(p1.threads[0].threadId).toBe('t0');
    expect(p1.threads.every((t) => t.messages.length === 2)).toBe(true);
    const p2 = await listEmailThreadPage(ws, [c.id], { offset: p1.nextOffset });
    expect(p2.threads.map((t) => t.threadId)).toEqual(Array.from({ length: 7 }, (_, i) => `t${EMAIL_THREAD_PAGE + i}`));
    expect(p2.hasMore).toBe(false);
    expect(p2.threads.every((t) => t.messages.length === 2)).toBe(true);
    expect((await emailTimelineIndex(ws, [c.id])).threadCount).toBe(total);
  });

  it('the record timeline pages emails and activities on their own, with no repeats and full tab totals', async () => {
    const w = await workspaceWithMember('tl-mail-record');
    const ws = w.owner.id;
    const user = asOwner(w.owner);
    const c = await createContact(ws, { firstName: 'Record' });
    for (let i = 0; i < EMAIL_THREAD_PAGE + 3; i++) await addEmail(ws, c.id, { thread: `r${i}`, at: at(i) });
    // Un email viejo registrado como actividad: no sale suelto, sale dentro de su thread.
    const logged = await createActivity(ws, { type: 'email', subject: 'zq logged', contactId: c.id });
    await addEmail(ws, c.id, { thread: 'old', at: at(500), activityId: logged.id });
    for (let i = 0; i < 4; i++) await createActivity(ws, { type: 'note', body: `zq n${i}`, contactId: c.id });

    const first = await buildRecordTimeline(user, { kind: 'contact', id: c.id }, { ownerScope: null, chatReader: null });
    expect(first.hasMore).toBe(true);
    expect(first.nextOffset).toBeNull();
    expect(first.nextEmailOffset).toBe(EMAIL_THREAD_PAGE);
    expect(first.items.some((i) => i.id === logged.id)).toBe(false);
    expect(first.totals).toMatchObject({ threads: EMAIL_THREAD_PAGE + 4, own: { note: 4 } });
    expect(first.totals?.own.email ?? 0).toBe(0);

    const next = await buildRecordTimeline(user, { kind: 'contact', id: c.id }, { ownerScope: null, chatReader: null, offset: null, emailOffset: first.nextEmailOffset });
    expect(next.hasMore).toBe(false);
    expect(next.nextEmailOffset).toBeNull();
    const ids = [...first.items, ...next.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id.startsWith('thread-'))).toHaveLength(EMAIL_THREAD_PAGE + 4);
    expect(ids).toContain('thread-old');
    expect(ids).not.toContain(logged.id);

    // Las pestañas cuentan todo el historial aunque solo esté cargada la primera página.
    const counts = tabCountsWithTotals(first.items, true, first.totals);
    expect(counts.email).toBe(EMAIL_THREAD_PAGE + 4);
    expect(counts.note).toBe(4);
    expect(counts.all).toBe(EMAIL_THREAD_PAGE + 8);
  });

  it('totals split own and associated activity and respect the emails a member can see', async () => {
    const w = await workspaceWithMember('tl-mail-totals');
    const ws = w.owner.id;
    const co = await createCompany(ws, { name: 'Totals Co' });
    const c = await createContact(ws, { firstName: 'Tot', companyId: co.id });
    await createActivity(ws, { type: 'note', body: 'zq own', companyId: co.id });
    await createActivity(ws, { type: 'call', subject: 'zq assoc', contactId: c.id });
    const res = await countRecordActivities(ws, { kind: 'company', id: co.id });
    expect(res.own).toMatchObject({ note: 1 });
    expect(res.assoc).toMatchObject({ call: 1 });
    const loaded = [{ id: 'x', type: 'note', subject: '', body: '', due_at: null, created_at: at(0), done: 0 as const, pinned: 0 as const }];
    const totals = { ...res, threads: 0 };
    expect(tabCountsWithTotals(loaded, false, totals)).toMatchObject({ all: 1, note: 1, call: 0 });
    expect(tabCountsWithTotals(loaded, true, totals)).toMatchObject({ all: 2, note: 1, call: 1 });
    // Sin contactos visibles, ningún thread.
    expect(await listEmailThreadPage(ws, [])).toEqual({ threads: [], hasMore: false, nextOffset: 0 });
  });
});
