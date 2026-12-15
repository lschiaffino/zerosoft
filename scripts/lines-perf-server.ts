/**
 * Lines: lo que hace el servidor en cada interacción de la bandeja, medido sin Next en el medio (las mismas
 * funciones de lib/ que usan las rutas y las páginas), contra la base local con la carga de
 * scripts/seed-lines-load.ts.
 *
 *   DB_QUERY_LOG=$PWD/data/q.log DB_FAKE_LATENCY_MS=20 npx tsx scripts/lines-perf-server.ts [--runs 7]
 *
 * Con DB_FAKE_LATENCY_MS cada ida a la base espera eso antes (como la ida y vuelta a Turso desde la función):
 * el tiempo de cada interacción dividido por esa latencia dice cuántas idas van en serie. Por interacción
 * escribe la mediana, el p95, cuántas consultas hizo y cuántas "idas en serie" equivalen.
 */
import fs from 'fs';
import { getDb } from '../lib/db';

const RUNS = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 7;
const LOG = process.env.DB_QUERY_LOG || '';
const LAT = Number(process.env.DB_FAKE_LATENCY_MS) || 0;
const WS = 'demo';

const lines = () => (LOG && fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length : 0);
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)];

async function main() {
  const { listChats, countUnreadChats, countArchivedChats, countHiddenChats, droppedNumbers, listMessages, getChatRow, updateChat, sendMessage, getNumberRow } = await import('../lib/groups');
  const { groupsViewer, canSeeChat } = await import('../lib/groups-access');
  const { loadChatPage } = await import('../lib/groups-page');
  const { activeImports } = await import('../lib/groups-import');
  const { hubspotConnected } = await import('../lib/groups-hubspot');
  const { sameChatIds } = await import('../lib/groups-same-chat');
  const { getUserById } = await import('../lib/db');

  const userRow = await getUserById(WS);
  if (!userRow) throw new Error('npm run seed y scripts/seed-lines-load.ts antes');
  const user = { ...userRow, role: 'owner' as const, apps: '*' as const };
  const viewer = await groupsViewer(WS, WS, 'owner');
  const chats = (await getDb()
    .prepare("SELECT id, kind FROM groups_chats WHERE user_id = ? AND provider_chat_id LIKE 'loadseed-%' ORDER BY last_message_at DESC")
    .all(WS)) as Array<{ id: string; kind: string }>;
  const longChat = chats[0].id;
  const pickChat = (i: number) => chats[10 + i].id;

  const list = (q: Partial<Parameters<typeof listChats>[2]> = {}, meta = true) =>
    Promise.all([
      listChats(WS, WS, { filter: 'all', limit: 60, viewer, cursor: '', count: false, locale: 'es', ...q }),
      meta ? activeImports(WS, viewer) : null,
      meta ? countUnreadChats(WS, viewer) : null,
      meta ? countArchivedChats(WS, viewer) : null,
      meta ? droppedNumbers(WS, viewer) : null,
      meta ? hubspotConnected(WS) : null,
      meta ? countHiddenChats(WS, viewer) : null,
    ]);
  const folder = (await getDb().prepare("SELECT id FROM groups_folders WHERE user_id = ? AND name LIKE 'Carga personal%' LIMIT 1").get(WS)) as { id: string };

  const scenarios: Array<[string, (i: number) => Promise<unknown>]> = [
    ['list: first page + meta (GET /api/groups/chats)', () => list()],
    ['list: poll (meta=0)', () => list({}, false)],
    ['list: unread tab', () => list({ filters: { unread: true } as never })],
    ['list: groups tab', () => list({ kind: 'group' })],
    ['list: folder', () => list({ folderId: folder.id })],
    ['list: search "Ruiz"', () => list({ q: 'Ruiz' })],
    [
      'open chat: [id] layout + page (RSC)',
      async (i) => {
        const id = pickChat(i);
        // El layout de [id] y la página corren a la vez (React los arma en paralelo).
        await Promise.all([
          (async () => {
            const row = await getChatRow(WS, id);
            if (row) await canSeeChat(await groupsViewer(WS, WS, 'owner'), row.id);
          })(),
          loadChatPage(user as never, id),
        ]);
      },
    ],
    ['open long chat (3000 msgs): page', () => loadChatPage(user as never, longChat)],
    [
      'messages poll (GET messages?limit=60)',
      async (i) => {
        const id = pickChat(i);
        await canSeeChat(viewer, id);
        const chat = await getChatRow(WS, id);
        const chatIds = await sameChatIds(WS, viewer, chat!);
        await listMessages(WS, id, { limit: 60, chatIds, hiddenFor: WS });
      },
    ],
    ['mark read (PATCH read)', (i) => updateChat(WS, pickChat(i), { read: true }, WS)],
    ['mark attended (PATCH flagged=false)', (i) => updateChat(WS, pickChat(i), { flagged: false }, WS)],
    [
      'send message (sendMessage)',
      async (i) => {
        const chat = (await getChatRow(WS, pickChat(i)))!;
        const number = (await getNumberRow(WS, chat.number_id))!;
        await sendMessage(WS, WS, chat.id, { body: `perf ${Date.now()} ${i}` } as never, { chat, number });
      },
    ],
  ];

  const out: Array<Record<string, unknown>> = [];
  for (const [name, run] of scenarios) {
    try {
      await run(99); // calienta
    } catch (err) {
      console.warn(name, String(err).slice(0, 200));
      continue;
    }
    const ms: number[] = [];
    const qs: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const before = lines();
      const t0 = performance.now();
      await run(i);
      ms.push(performance.now() - t0);
      qs.push(lines() - before);
    }
    const p50 = pct(ms, 50);
    out.push({
      interaction: name,
      p50: Math.round(p50),
      p95: Math.round(pct(ms, 95)),
      queries: LOG ? pct(qs, 50) : '',
      ...(LAT ? { serialTrips: Math.round(p50 / LAT) } : {}),
    });
  }
  console.table(out);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
