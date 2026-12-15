/**
 * Lines: datos de carga para medir velocidad (scripts/lines-perf.ts). Sobre el
 * workspace demo (npm run seed antes) carga el número de ejemplo y le suma una
 * bandeja de equipo grande: cientos de chats (muchos grupos), miles de
 * mensajes, chats con historial largo y media, no leídos, favoritos, VIP,
 * etiquetas y carpetas por persona y de equipo.
 *
 * Uso: npx tsx scripts/seed-lines-load.ts [--chats 600] [--long 3] [--long-size 3000]
 * Se puede correr más de una vez: borra lo que cargó la vez anterior.
 * Solo para una base local (se niega con TURSO_DATABASE_URL puesto).
 */
import { randomUUID } from 'crypto';
import { dbBatch, getDb, type BatchStatement } from '../lib/db';
import { loadSampleData, sampleNumberRow } from '../lib/groups-sample';

const WS = 'demo';
const ACTOR = 'demo';
const TAG = 'loadseed';

function arg(name: string, def: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
}

const CHATS = arg('chats', 600);
const LONG = arg('long', 3);
const LONG_SIZE = arg('long-size', 3000);

const FIRST = ['Lucía', 'Martín', 'Carla', 'Diego', 'Sofía', 'Pablo', 'Valentina', 'Joaquín', 'Ana', 'Bruno', 'Elena', 'Tomás', 'Julia', 'Nicolás', 'Camila', 'Federico'];
const LAST = ['Fernández', 'Acosta', 'Gómez', 'Ramírez', 'Méndez', 'Ortiz', 'Ruiz', 'Torres', 'Castro', 'Silva', 'Duarte', 'López', 'Pereyra', 'Sosa'];
const WORDS = 'hola buen día te paso el presupuesto mañana confirmamos la entrega del pedido gracias por la info ya lo reviso y te aviso cualquier cosa quedo atento al pago de la factura'.split(' ');

let seed = 42;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const sentence = () => Array.from({ length: 4 + Math.floor(rnd() * 14) }, () => pick(WORDS)).join(' ');

async function main() {
  if (process.env.TURSO_DATABASE_URL?.trim()) throw new Error('Solo para la base local');
  const db = getDb();
  const number = (await sampleNumberRow(WS)) ?? (await loadSampleData(WS, ACTOR, 'es').then(() => sampleNumberRow(WS)));
  if (!number) throw new Error('Sin número de ejemplo');
  const numberId = number.id;

  // Lo de la corrida anterior.
  await db.prepare(`DELETE FROM groups_chats WHERE user_id = ? AND provider_chat_id LIKE '${TAG}-%'`).run(WS);
  await db.prepare(`DELETE FROM groups_folders WHERE user_id = ? AND name LIKE 'Carga %'`).run(WS);

  const labels = (await db.prepare('SELECT id FROM groups_labels WHERE user_id = ?').all(WS)) as Array<{ id: string }>;
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();

  // Carpetas: tres personales de demo y dos de equipo.
  const personal: string[] = [];
  const team: string[] = [];
  const folderStmts: BatchStatement[] = [];
  for (let i = 0; i < 5; i++) {
    const id = randomUUID();
    const mine = i < 3;
    (mine ? personal : team).push(id);
    folderStmts.push({
      sql: 'INSERT INTO groups_folders (id, user_id, parent_id, name, position, created_by, created_at, owner_id) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)',
      args: [id, WS, `Carga ${mine ? 'personal' : 'equipo'} ${i + 1}`, 100 + i, ACTOR, iso(0), mine ? ACTOR : null],
    });
  }
  await dbBatch(folderStmts);

  let messages = 0;
  for (let c = 0; c < CHATS; c++) {
    const stmts: BatchStatement[] = [];
    const id = randomUUID();
    const group = c % 4 === 0;
    const long = c < LONG;
    const count = long ? LONG_SIZE : 5 + Math.floor(rnd() * 30);
    const phone = `54911${String(20000000 + c).padStart(8, '0')}`;
    const name = group ? `Grupo ${pick(LAST)} ${c}` : `${pick(FIRST)} ${pick(LAST)} ${c}`;
    const lastAgo = Math.floor(c * 7 * 60_000 + rnd() * 60_000);
    const unread = c % 5 === 0 ? 1 + Math.floor(rnd() * 12) : 0;
    stmts.push({
      sql: `INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, phone, description, member_count, assigned_to, status,
              unread_count, last_message_at, last_message_preview, awaiting_since, pinned_at, announce, created_at, updated_at, favorite_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)`,
      args: [
        id,
        WS,
        numberId,
        `${TAG}-${c}${group ? '@g.us' : '@c.us'}`,
        group ? 'group' : 'dm',
        name,
        group ? '' : phone,
        group ? 12 : 0,
        c % 3 === 0 ? ACTOR : null,
        c % 17 === 0 ? 'closed' : 'open',
        unread,
        iso(lastAgo),
        sentence().slice(0, 140),
        c % 6 === 0 ? iso(lastAgo) : null,
        iso(lastAgo + count * 600_000),
        iso(lastAgo),
        c % 11 === 0 ? iso(0) : null,
      ],
    });
    if (group) {
      for (let m = 0; m < 12; m++) {
        stmts.push({
          sql: 'INSERT INTO groups_members (chat_id, phone, name, role, created_at) VALUES (?, ?, ?, ?, ?)',
          args: [id, `54911${String(30000000 + c * 20 + m).padStart(8, '0')}`, `${pick(FIRST)} ${pick(LAST)}`, m === 0 ? 'admin' : 'member', iso(0)],
        });
      }
    }
    if (!group && c % 9 === 0) stmts.push({ sql: 'INSERT OR IGNORE INTO groups_vips (user_id, phone, created_by, created_at) VALUES (?, ?, ?, ?)', args: [WS, phone, ACTOR, iso(0)] });
    if (labels.length && c % 4 === 1) stmts.push({ sql: 'INSERT OR IGNORE INTO groups_chat_labels (chat_id, label_id) VALUES (?, ?)', args: [id, pick(labels).id] });
    if (c % 7 === 0) stmts.push({ sql: 'INSERT INTO groups_chat_folders (user_id, person_id, chat_id, folder_id, created_at) VALUES (?, ?, ?, ?, ?)', args: [WS, ACTOR, id, pick(personal), iso(0)] });
    else if (c % 7 === 3) stmts.push({ sql: 'INSERT INTO groups_chat_team_folders (user_id, chat_id, folder_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)', args: [WS, id, pick(team), ACTOR, iso(0)] });
    await dbBatch(stmts);

    // Mensajes en tandas de 500 (del más viejo al más nuevo, cada 10 min).
    for (let from = 0; from < count; from += 500) {
      const batch: BatchStatement[] = [];
      for (let m = from; m < Math.min(count, from + 500); m++) {
        const dir = rnd() < 0.55 ? 'in' : rnd() < 0.95 ? 'out' : 'note';
        const media = rnd() < 0.08;
        const sender = dir === 'in' ? (group ? `54911${String(30000000 + c * 20 + Math.floor(rnd() * 12)).padStart(8, '0')}` : phone) : '';
        batch.push({
          sql: `INSERT INTO groups_messages (id, user_id, chat_id, number_id, provider_message_id, direction, sender_phone, sender_name, author_id,
                  body, media_url, media_type, media_name, status, created_at, poll)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
          args: [
            randomUUID(),
            WS,
            id,
            numberId,
            dir === 'note' ? null : `${TAG}-${randomUUID()}`,
            dir,
            sender,
            dir === 'in' ? `${pick(FIRST)} ${pick(LAST)}` : '',
            dir === 'in' ? null : ACTOR,
            media ? '' : sentence(),
            media ? '/groups-sample/cotizacion.pdf' : '',
            media ? 'application/pdf' : '',
            media ? 'cotizacion.pdf' : '',
            dir === 'in' ? 'received' : dir === 'out' ? 'read' : 'sent',
            iso(lastAgo + (count - 1 - m) * 600_000),
          ],
        });
      }
      await dbBatch(batch);
      messages += batch.length;
    }
  }
  console.log(`Lines: ${CHATS} chats (${Math.ceil(CHATS / 4)} grupos, ${LONG} con ${LONG_SIZE} mensajes) y ${messages} mensajes en el workspace ${WS}.`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
