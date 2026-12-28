/**
 * Inbox: traer todo el correo de una cuenta de Outlook / Microsoft 365 (lib/inbox/import-jobs.ts con
 * lib/inbox/outlook.ts), como la de Gmail. Contra un Graph de mentira por `fetch` (paginación por @odata.nextLink,
 * conversaciones repetidas entre páginas, carpetas que no cuentan, errores y token vencido) y contra el Graph
 * simulado de la demo y los e2e (MS_GRAPH_FAKE=1 con INBOX_FAKE_HISTORY=1). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createAccount, listAccounts, listMessages, listThreads, upsertThread, writeAccountConfig, type AccountRow } from '@/lib/inbox/core';
import { ensureAutoImport, listImports, runInboxImports, setImportState, startOutlookImport, stepOwnImport } from '@/lib/inbox/import-jobs';
import { completeOutlookConnect, listOutlookConversationPage } from '@/lib/inbox/outlook';
import { resetFakeOutlook } from '@/lib/microsoft-fake';
import { makeUser } from './helpers';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const ME = 'me@outlook-import.test';
const FOLDERS: Record<string, string> = { inbox: 'f-inbox', archive: 'f-archive', sentitems: 'f-sent', deleteditems: 'f-deleted', junkemail: 'f-junk', drafts: 'f-drafts' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

interface Msg {
  id: string;
  conv: string;
  folder: string;
  at: string;
  from: string;
  isDraft?: boolean;
  isRead?: boolean;
}

/**
 * Un Graph de mentira. El listado de todo el buzón va de a `pageSize` mensajes (del más nuevo al más viejo) con un
 * nextLink opaco; cada conversación se pide aparte por $filter. `state` deja forzar errores.
 */
function stubGraph(messages: Msg[], pageSize = 3) {
  const calls: string[] = [];
  const state = {
    /** El token se renueva bien (false: Microsoft rechaza el refresh token). */
    refreshOk: true,
    /** Status con el que falla pedir esta conversación. */
    failConv: '',
    failStatus: 500,
    /** Status con el que falla el listado (0 = no falla). */
    listStatus: 0,
    /** El buzón no acepta $count. */
    noCount: false,
  };
  const sorted = [...messages].sort((a, b) => b.at.localeCompare(a.at));
  const wire = (m: Msg) => ({
    id: m.id,
    conversationId: m.conv,
    internetMessageId: `<${m.id}@outlook-import.test>`,
    subject: `Asunto ${m.conv}`,
    bodyPreview: `texto ${m.id}`,
    body: { contentType: 'text', content: `texto ${m.id}` },
    from: { emailAddress: { address: m.from } },
    toRecipients: [{ emailAddress: { address: m.from === ME ? 'otra@outlook-import.test' : ME } }],
    ccRecipients: [],
    receivedDateTime: m.at,
    sentDateTime: m.at,
    isDraft: !!m.isDraft,
    isRead: m.isRead ?? true,
    parentFolderId: m.folder,
    hasAttachments: false,
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const href = String(input);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (href.startsWith('https://login.microsoftonline.com/')) {
      calls.push('token');
      return json(state.refreshOk ? { access_token: 'fresh-token', refresh_token: 'r2', expires_in: 3600 } : { error: 'invalid_grant' });
    }
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer fresh-token');
    const url = new URL(href);
    const path = url.pathname.replace('/v1.0', '');
    const folder = /^\/me\/mailFolders\/([a-z]+)$/.exec(path);
    if (folder) return json({ id: FOLDERS[folder[1]] });
    if (path === '/me/messages') {
      const filter = url.searchParams.get('$filter');
      if (filter) {
        const conv = /conversationId eq '([^']+)'/.exec(filter)?.[1] ?? '';
        calls.push(`conv:${conv}`);
        if (conv === state.failConv) return json({ error: { code: 'x' } }, state.failStatus);
        return json({ value: messages.filter((m) => m.conv === conv).map(wire) });
      }
      const skip = Number(url.searchParams.get('$skiptoken') ?? 0);
      calls.push(`list:${skip}`);
      if (state.listStatus) return json({ error: { code: 'x' } }, state.listStatus);
      // La primera página la arma Inbox; las demás son el nextLink tal cual.
      if (!skip) expect(url.searchParams.get('$orderby')).toBe('receivedDateTime desc');
      if (url.searchParams.get('$count') === 'true' && state.noCount) return json({ error: { code: 'BadRequest' } }, 400);
      const page = sorted.slice(skip, skip + pageSize);
      return json({
        value: page.map((m) => ({ id: m.id, conversationId: m.conv, parentFolderId: m.folder, isDraft: !!m.isDraft, receivedDateTime: m.at })),
        ...(url.searchParams.get('$count') === 'true' ? { '@odata.count': sorted.length } : {}),
        ...(skip + pageSize < sorted.length ? { '@odata.nextLink': `${GRAPH}/me/messages?$select=id&$skiptoken=${skip + pageSize}` } : {}),
      });
    }
    return json({ error: { code: 'NotFound' } }, 404);
  });
  return { calls, state };
}

const day = (n: number) => new Date(Date.UTC(2024, 5, 30) - n * 86_400_000).toISOString();

/**
 * El buzón: c1 (en la Bandeja, sin leer) y c2 tienen mensajes en dos páginas distintas; c3 está en Archivo; c4 ya lo
 * trajo la sincronización; c8 es un borrador y c9 está en Eliminados (no se importan); c10 en Correo no deseado.
 */
const MAILBOX: Msg[] = [
  { id: 'm1b', conv: 'c1', folder: FOLDERS.inbox, at: day(1), from: 'ana@outlook-import.test', isRead: false },
  { id: 'm8', conv: 'c8', folder: FOLDERS.drafts, at: day(2), from: ME, isDraft: true },
  { id: 'm2b', conv: 'c2', folder: FOLDERS.archive, at: day(3), from: ME },
  { id: 'm9', conv: 'c9', folder: FOLDERS.deleteditems, at: day(4), from: 'borrado@outlook-import.test' },
  { id: 'm1a', conv: 'c1', folder: FOLDERS.sentitems, at: day(5), from: ME },
  { id: 'm2a', conv: 'c2', folder: FOLDERS.archive, at: day(6), from: 'bruno@outlook-import.test' },
  { id: 'm3', conv: 'c3', folder: FOLDERS.archive, at: day(7), from: 'carla@outlook-import.test' },
  { id: 'm10', conv: 'c10', folder: FOLDERS.junkemail, at: day(8), from: 'spam@outlook-import.test' },
  { id: 'm4', conv: 'c4', folder: FOLDERS.archive, at: day(9), from: 'dario@outlook-import.test' },
];

async function outlookAccount(label: string): Promise<{ owner: string; account: AccountRow }> {
  vi.stubEnv('MS_CLIENT_ID', 'cid');
  vi.stubEnv('MS_CLIENT_SECRET', 'secret');
  const u = await makeUser(label);
  const a = await createAccount(u.id, { kind: 'gmail', provider: 'microsoft', address: ME, label: ME });
  // Token vencido: el primer pedido lo renueva con el refresh token.
  await writeAccountConfig(a.id, { accessToken: 'old', refreshToken: 'r1', expiresAt: 0, scope: '' });
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(a.id);
  const account = (await listAccounts(u.id)).find((x) => x.id === a.id) as AccountRow;
  return { owner: u.id, account };
}

async function untilDone(owner: string, id: string) {
  let last = await stepOwnImport(owner, id);
  for (let i = 0; i < 20 && last.status !== 'done'; i++) last = await stepOwnImport(owner, id);
  return last;
}

describe('Todo el correo de Outlook en segundo plano', () => {
  beforeEach(() => {
    vi.stubEnv('MS_GRAPH_FAKE', '');
  });

  it('una página del listado: conversaciones sin repetir y sin borradores, eliminados ni no deseado; el total solo en la primera', async () => {
    const { calls } = stubGraph(MAILBOX, 5);
    const { account } = await outlookAccount('olp');
    const first = await listOutlookConversationPage(account);
    expect(first).toMatchObject({ ids: ['c1', 'c2'], scanned: 5, total: 9 });
    expect(first.next).toContain('$skiptoken=5');
    const second = await listOutlookConversationPage(account, first.next);
    expect(second).toMatchObject({ ids: ['c2', 'c3', 'c4'], scanned: 4, next: '', total: 0 });
    // El token vencido se renovó una sola vez.
    expect(calls.filter((c) => c === 'token')).toHaveLength(1);
  });

  it('un buzón que no acepta $count se lista igual, sin total', async () => {
    const { state } = stubGraph(MAILBOX, 5);
    state.noCount = true;
    const { account } = await outlookAccount('olc');
    expect(await listOutlookConversationPage(account)).toMatchObject({ ids: ['c1', 'c2'], scanned: 5, total: 0 });
  });

  it('recorre todas las páginas, trae cada conversación una vez, saltea lo ya guardado y no duplica al repetir', async () => {
    const { calls } = stubGraph(MAILBOX, 3);
    const { owner, account } = await outlookAccount('oli');
    // c4 ya está (la trajo la sincronización de los últimos 60 días).
    await upsertThread(account, { externalId: 'c4', kind: 'dm', title: 'Dario', handle: 'dario@outlook-import.test' });
    const job = await startOutlookImport(owner);
    expect(job).toMatchObject({ kind: 'outlook', status: 'running', sourceName: ME });
    // Empezar otra vez devuelve la misma.
    expect((await startOutlookImport(owner)).id).toBe(job.id);
    const last = await untilDone(owner, job.id);
    expect(last.status).toBe('done');
    // 9 mensajes recorridos en 3 páginas; 3 conversaciones nuevas con 5 mensajes.
    expect(last.progress).toMatchObject({ scanned: 9, total: 9, chats: 3, chatsDone: 3, messages: 5, pages: 3 });
    expect(calls.filter((c) => c.startsWith('list:'))).toEqual(['list:0', 'list:3', 'list:6']);
    // c2 aparece en dos páginas pero se pide una sola vez; c4 (guardada), c8, c9 y c10 nunca.
    expect(calls.filter((c) => c.startsWith('conv:')).sort()).toEqual(['conv:c1', 'conv:c2', 'conv:c3']);
    // Lo que está en la Bandeja de Outlook queda en la bandeja (sin leer); lo archivado, en Hecho.
    const inbox = (await listThreads(owner, { view: 'email' })).filter((t) => t.title !== 'Dario');
    expect(inbox).toHaveLength(1);
    expect(inbox[0].unread).toBe(1);
    expect((await listMessages(owner, inbox[0].id)).messages.map((m) => m.body)).toEqual(['texto m1a', 'texto m1b']);
    expect(await listThreads(owner, { view: 'done' })).toHaveLength(2);
    // Otra vez: todo ya está guardado; no se pide ninguna conversación ni se repite un mensaje.
    calls.length = 0;
    const again = await startOutlookImport(owner);
    expect(again.id).not.toBe(job.id);
    const second = await untilDone(owner, again.id);
    expect(second.progress).toMatchObject({ chatsDone: 0, messages: 0, scanned: 9 });
    expect(calls.filter((c) => c.startsWith('conv:'))).toEqual([]);
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE owner_id = ?').get(owner)) as { n: number };
    expect(Number(n.n)).toBe(5);
  });

  it('un error o un límite de Graph no pierden el avance: sigue desde la misma conversación; es de quien la empezó', async () => {
    const { state, calls } = stubGraph(MAILBOX, 3);
    const { owner } = await outlookAccount('ole');
    state.failConv = 'c2';
    state.failStatus = 500;
    const job = await startOutlookImport(owner);
    const stuck = await stepOwnImport(owner, job.id);
    expect(stuck).toMatchObject({ status: 'running', error: 'outlook_unavailable' });
    expect(stuck.progress).toMatchObject({ chatsDone: 1, failures: 1 });
    // Graph pide ir más despacio (429) o está ocupado (503): no cuenta como falla.
    for (const status of [429, 503]) {
      state.failStatus = status;
      const slow = await stepOwnImport(owner, job.id);
      expect(slow).toMatchObject({ status: 'running', error: 'rate_limited' });
      expect(slow.progress).toMatchObject({ chatsDone: 1, failures: 1 });
    }
    state.failConv = '';
    // Pausar frena; seguir retoma en la conversación que faltaba.
    await setImportState(owner, job.id, 'pause');
    expect((await stepOwnImport(owner, job.id)).progress.chatsDone).toBe(1);
    await setImportState(owner, job.id, 'resume');
    const last = await untilDone(owner, job.id);
    expect(last).toMatchObject({ status: 'done', error: '' });
    expect(last.progress).toMatchObject({ chatsDone: 4, messages: 6, failures: 0 });
    expect(calls.filter((c) => c === 'conv:c1')).toHaveLength(1);
    const other = await makeUser('ole-other');
    await expect(stepOwnImport(other.id, job.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(startOutlookImport(other.id)).rejects.toMatchObject({ code: 'not_connected' });
    // Una cuenta de Gmail no sirve para la importación de Outlook.
    await createAccount(other.id, { kind: 'gmail', provider: 'google', address: 'g@outlook-import.test' });
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE owner_id = ?").run(other.id);
    await expect(startOutlookImport(other.id)).rejects.toMatchObject({ code: 'not_connected' });
  });

  it('con el token rechazado espera a que se vuelva a conectar, sin contarlo como falla', async () => {
    const { state } = stubGraph(MAILBOX, 3);
    const { owner, account } = await outlookAccount('olt');
    const job = await startOutlookImport(owner);
    // Graph rechaza el token en el medio (401): la importación espera.
    state.failConv = 'c1';
    state.failStatus = 401;
    const rejected = await stepOwnImport(owner, job.id);
    expect(rejected).toMatchObject({ status: 'waiting', error: 'outlook_reconnect' });
    expect(rejected.progress.failures ?? 0).toBe(0);
    // Microsoft ya no renueva el token: la cuenta pide volver a conectar y la importación sigue esperando.
    state.failConv = '';
    state.refreshOk = false;
    await writeAccountConfig(account.id, { accessToken: 'old', refreshToken: 'r1', expiresAt: 0, scope: '' });
    expect(await stepOwnImport(owner, job.id)).toMatchObject({ status: 'waiting', error: 'outlook_reconnect' });
    expect((await listAccounts(owner)).find((a) => a.id === account.id)).toMatchObject({ status: 'error', error: 'outlook_reconnect' });
    expect(await stepOwnImport(owner, job.id)).toMatchObject({ status: 'waiting', error: 'outlook_reconnect' });
    // Vuelve a estar conectada: sigue y termina.
    state.refreshOk = true;
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', error = '' WHERE id = ?").run(account.id);
    expect(await untilDone(owner, job.id)).toMatchObject({ status: 'done', progress: expect.objectContaining({ chatsDone: 4 }) });
  });

  it('un listado que falla cuenta como falla y se retoma desde la misma página', async () => {
    const { state, calls } = stubGraph(MAILBOX, 3);
    const { owner } = await outlookAccount('oll');
    const job = await startOutlookImport(owner);
    state.listStatus = 502;
    expect(await stepOwnImport(owner, job.id)).toMatchObject({ status: 'running', error: 'outlook_unavailable', progress: expect.objectContaining({ failures: 1 }) });
    state.listStatus = 0;
    expect(await untilDone(owner, job.id)).toMatchObject({ status: 'done', progress: expect.objectContaining({ scanned: 9, chatsDone: 4 }) });
    expect(calls.filter((c) => c === 'list:0')).toHaveLength(2);
  });

  it('la importación automática se crea una sola vez por cuenta', async () => {
    stubGraph(MAILBOX, 3);
    const { owner, account } = await outlookAccount('ola');
    expect(await ensureAutoImport(account, 'outlook')).toBe(true);
    expect(await ensureAutoImport(account, 'outlook')).toBe(false);
    const [job] = await listImports(owner);
    expect(job).toMatchObject({ kind: 'outlook', status: 'running' });
    for (let i = 0; i < 5; i++) await runInboxImports();
    expect((await listImports(owner))[0]).toMatchObject({ status: 'done', progress: expect.objectContaining({ chatsDone: 4 }) });
  });
});

describe('Con el Graph simulado (demo y e2e)', () => {
  beforeEach(() => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    vi.stubEnv('INBOX_FAKE_HISTORY', '1');
    resetFakeOutlook();
  });
  afterEach(() => {
    resetFakeOutlook();
  });

  it('conectar una cuenta nueva deja en marcha la importación; trae el correo viejo a Hecho y no lo de Eliminados', async () => {
    const u = await makeUser('ol-fake');
    await completeOutlookConnect(u.id, 'fake-code');
    // Volver a conectar no crea otra.
    await completeOutlookConnect(u.id, 'fake-code');
    const jobs = await listImports(u.id);
    expect(jobs).toHaveLength(1);
    let last = jobs[0];
    for (let i = 0; i < 20 && last.status !== 'done'; i++) last = await stepOwnImport(u.id, last.id);
    expect(last).toMatchObject({ kind: 'outlook', status: 'done' });
    const done = await listThreads(u.id, { view: 'done' });
    const titles = done.map((t) => t.title);
    expect(titles).toEqual(expect.arrayContaining(['Contacto Viejo 1', 'Contacto Viejo 12']));
    expect(titles.some((t) => /borrado/i.test(t))).toBe(false);
    // La conversación de ida y vuelta trae los dos mensajes.
    const pair = done.find((t) => t.title === 'Contacto Viejo 1');
    expect((await listMessages(u.id, pair!.id)).messages).toHaveLength(2);
    // Los hilos de la bandeja también entran (sin sincronizar antes), una sola vez cada uno.
    const ids = (await getDb().prepare('SELECT external_id FROM inbox_threads WHERE owner_id = ?').all(u.id)) as Array<{ external_id: string }>;
    expect(new Set(ids.map((r) => r.external_id)).size).toBe(ids.length);
  });
});
