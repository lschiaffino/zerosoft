/**
 * Carpetas desde un JSON (Inbox y Lines) para el asistente.
 *
 * La persona pega o adjunta un JSON exportado de otra bandeja ("creá las
 * carpetas, subcarpetas y asigná los chats"). El flujo:
 * 1. propose_folders_from_json lee el JSON de la charla (el último mensaje o
 *    adjunto que tenga uno; el modelo no lo copia), lo normaliza
 *    (folders-json.ts), busca cada chat entre los de la persona y arma el
 *    plan: carpetas nuevas y reusadas, chats por carpeta, los que no
 *    encontró con los más parecidos. Nada se escribe: queda una tarjeta con
 *    Confirmar / Cancelar.
 * 2. Al confirmar, execute crea lo que falta y asigna en tandas. Es
 *    idempotente (carpeta por ruta, INSERT OR IGNORE, mover a la misma
 *    carpeta no cambia nada): repetirlo después de un error solo hace lo que
 *    faltó.
 *
 * Privacidad: Inbox es personal (las carpetas y chats de la persona real de
 * la sesión, nunca los de otro). Lines respeta el acceso por línea y por
 * etiqueta (chatAccessSql) y, con teléfonos ocultos, el plan solo muestra
 * nombres. Al modelo le llegan nombres de chats y carpetas, nunca mensajes.
 */
import { z } from 'zod';
import { createTranslator } from 'next-intl';
import { getDb } from '../db';
import { userCanUseApp } from '../workspace';
import { delegatedIdentity } from '../mcp/identity';
import { addThreadsToFolder, threadFor, upsertInboxFolders } from '../inbox/import';
import { ensureWhatsappAccount } from '../inbox/whatsapp';
import { flattenTree, MAX_FOLDER_DEPTH } from '../inbox/folder-tree';
import { LIMITS as INBOX_LIMITS, waPhoneOf } from '../inbox/types';
import { chatAccessSql, canSeeNumber, groupsViewer, type GroupsViewer } from '../groups-access';
import { adoptOwnerlessFolders, chatFoldersFor, createFolder as createLineFolder, listFolders as listLineFolders, moveChatsToFolder } from '../groups-lines';
import { GroupsError } from '../groups';
import enMessages from '../../messages/en/assistant.json';
import esMessages from '../../messages/es/assistant.json';
import ptMessages from '../../messages/pt/assistant.json';
import { getAttachments, readAttachmentBytes } from './files';
import { listMessages, type AttachmentPart } from './store';
import {
  buildFoldersPlan,
  existingPaths,
  FoldersJsonError,
  matchChat,
  buildChatIndex,
  csvToFolderRows,
  normalizeFoldersJson,
  parseLooseJson,
  pathKey,
  pathLabel,
  type ChatCandidate,
  type ExistingFolder,
  type FoldersPlan,
  type NormalizedFolders,
} from './folders-json';
import { readTool, writeTool, type AssistantTool, type PreparedAction, type ToolCtx } from './registry';

/** Carpetas de Lines: las mismas 300 del workspace que deja crear la app. */
const LINES_MAX_FOLDERS = 300;
/**
 * Cuántos renglones se guardan por sección de la tarjeta (el resto, "y N más"). La tarjeta muestra
 * los primeros 8 y suma el resto con "Mostrar las N" (components/assistant/Rows.tsx).
 */
const LIST_MAX = 500;

const MESSAGES = { en: enMessages, es: esMessages, pt: ptMessages } as const;

function translator(locale: string) {
  const loc = (locale in MESSAGES ? locale : 'en') as keyof typeof MESSAGES;
  return createTranslator({ locale: loc, messages: MESSAGES[loc] as never, namespace: 'folders' as never }) as unknown as (key: string, values?: Record<string, string | number>) => string;
}

// ---------------------------------------------------------------------------
// De dónde sale el JSON
// ---------------------------------------------------------------------------

interface JsonSource {
  data: NormalizedFolders;
  /** "message" o el nombre del adjunto. */
  source: string;
}

function tryNormalize(text: string): NormalizedFolders | FoldersJsonError | null {
  try {
    const raw = parseLooseJson(text);
    if (raw !== null && typeof raw === 'object') return normalizeFoldersJson(raw);
    // Sin JSON: una planilla (CSV o celdas copiadas) con carpeta y chat.
    const rows = csvToFolderRows(text);
    return rows ? normalizeFoldersJson(rows) : null;
  } catch (err) {
    if (err instanceof FoldersJsonError) return err;
    throw err;
  }
}

async function attachmentText(ctx: ToolCtx, id: string): Promise<{ name: string; text: string } | null> {
  const [row] = await getAttachments({ workspaceId: ctx.workspaceId, personId: ctx.personId }, [id]);
  if (!row) return null;
  if (!/json|text|csv|tab-separated/.test(row.mime) && !/\.(json|txt|md|csv|tsv)$/i.test(row.name)) return null;
  // El texto guardado se corta en 30.000 caracteres: el JSON completo sale del archivo.
  const bytes = await readAttachmentBytes(row).catch(() => null);
  const text = bytes ? bytes.toString('utf8') : (row.text ?? '');
  return text ? { name: row.name, text } : null;
}

/**
 * El JSON a usar: el que pasó el modelo (corto), el adjunto que nombró o, si
 * no, el más nuevo de la charla (adjuntos primero, después el texto de cada
 * mensaje de la persona, del último al primero).
 */
export async function readFoldersJson(ctx: ToolCtx, input: { json?: string; attachment?: string }): Promise<JsonSource | { error: string; hint?: string }> {
  let firstError: FoldersJsonError | null = null;
  const consider = (text: string, source: string): JsonSource | null => {
    const r = tryNormalize(text);
    if (r instanceof FoldersJsonError) {
      firstError ??= r;
      return null;
    }
    return r ? { data: r, source } : null;
  };
  if (input.attachment) {
    const a = await attachmentText(ctx, input.attachment);
    if (!a) return { error: 'attachment_not_found' };
    const hit = consider(a.text, a.name);
    if (hit) return hit;
  } else if (input.json?.trim()) {
    const hit = consider(input.json, 'message');
    if (hit) return hit;
  }
  if (!input.attachment && ctx.conversationId) {
    const rows = (await listMessages(ctx.conversationId, 40)).filter((m) => m.role === 'user').reverse();
    for (const m of rows) {
      const atts = m.parts.filter((p): p is AttachmentPart => p.type === 'attachment').reverse();
      for (const att of atts) {
        const a = await attachmentText(ctx, att.id);
        const hit = a ? consider(a.text, a.name) : null;
        if (hit) return hit;
      }
      if (/[[{]/.test(m.content) || /\n.*[,;\t]/.test(m.content)) {
        const hit = consider(m.content, 'message');
        if (hit) return hit;
      }
    }
  }
  const err = firstError as FoldersJsonError | null;
  if (err) return { error: err.code, hint: err.hint ?? HINTS[err.code] };
  return { error: 'no_json_found', hint: HINTS.no_json_found };
}

const HINTS: Record<string, string> = {
  no_json_found: 'No JSON or spreadsheet with folders in this chat. Ask the person to paste it or attach the .json or .csv file (a spreadsheet needs a Folder column and a chat column: name, phone or email).',
  no_folders:
    'The JSON has no folders this tool understands. Ask the person which key holds the folders and which the chats. Accepted: a tree [{ name, chats, subfolders }], a map { "Folder": { "Sub": ["chat"] } }, paths { "A/B": [...] }, rows [{ chat, folder: "A/B" }], folders with ids { folders: [{ id, name, parentId }], chats: [{ name, folderId }] } or an inbox-zero export.',
  invalid_json: 'The JSON does not parse. Ask the person to paste it again (whole, without cutting).',
  too_large: 'The JSON is too large. Ask the person to split it.',
};

// ---------------------------------------------------------------------------
// Lo que hay
// ---------------------------------------------------------------------------

interface Snapshot {
  existing: ExistingFolder[];
  chats: ChatCandidate[];
  room: number;
  /** Lines con teléfonos ocultos: el plan muestra solo nombres. */
  mask: boolean;
}

async function inboxSnapshot(owner: string): Promise<Snapshot> {
  const db = getDb();
  const folders = (await db.prepare('SELECT id, name, parent_id FROM inbox_folders WHERE owner_id = ? ORDER BY position, created_at').all(owner)) as Array<{
    id: string;
    name: string;
    parent_id: string | null;
  }>;
  const rows = (await db
    .prepare(
      `SELECT t.id, t.channel, t.kind, t.title, t.handle, t.external_id,
         (SELECT group_concat(folder_id) FROM inbox_thread_folders f WHERE f.thread_id = t.id) AS folder_ids
       FROM inbox_threads t WHERE t.owner_id = ? AND t.removed_at IS NULL ORDER BY t.last_message_at DESC LIMIT 20000`,
    )
    .all(owner)) as Array<{ id: string; channel: string; kind: string; title: string; handle: string; external_id: string; folder_ids: string | null }>;
  return {
    existing: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id })),
    chats: rows.map((r) => {
      const wa = r.channel === 'whatsapp';
      const phone = wa ? r.handle.replace(/\D+/g, '') || waPhoneOf(r.external_id) : '';
      return {
        id: r.id,
        name: r.title || r.handle,
        ...(phone ? { phone } : {}),
        ...(wa ? { jid: r.external_id } : {}),
        ...(!wa && r.handle.includes('@') ? { email: r.handle.toLowerCase() } : {}),
        folderIds: r.folder_ids ? String(r.folder_ids).split(',') : [],
      };
    }),
    room: Math.max(0, INBOX_LIMITS.folders - folders.length),
    mask: false,
  };
}

/** Las carpetas de Lines de la persona (nunca las de otra). */
async function lineFolderRows(ws: string, me: string): Promise<ExistingFolder[]> {
  await adoptOwnerlessFolders(ws);
  const rows = (await getDb().prepare("SELECT id, name, parent_id FROM groups_folders WHERE user_id = ? AND owner_id = ? AND scope = 'personal' ORDER BY position, id").all(ws, me)) as Array<{
    id: string;
    name: string;
    parent_id: string | null;
  }>;
  const own = new Set(rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id && own.has(r.parent_id) ? r.parent_id : null }));
}

async function linesSnapshot(ws: string, viewer: GroupsViewer, lineId: string | null): Promise<Snapshot> {
  const access = chatAccessSql(viewer, 'c');
  const rows = (await getDb()
    .prepare(
      `SELECT c.id, c.name, c.phone, c.provider_chat_id,
         (SELECT cf.folder_id FROM groups_chat_folders cf WHERE cf.chat_id = c.id AND cf.person_id = ?) AS folder_id
       FROM groups_chats c
       WHERE c.user_id = ? AND c.hidden_at IS NULL${lineId ? ' AND c.number_id = ?' : ''}${access ? ` AND ${access.sql}` : ''}
       ORDER BY c.last_message_at DESC LIMIT 20000`,
    )
    .all(viewer.me, ws, ...(lineId ? [lineId] : []), ...(access?.args ?? []))) as Array<{ id: string; name: string; phone: string; provider_chat_id: string; folder_id: string | null }>;
  const existing = await lineFolderRows(ws, viewer.me);
  return {
    existing,
    chats: rows.map((r) => ({
      id: r.id,
      name: r.name || (viewer.mask ? '' : r.phone),
      ...(r.phone ? { phone: r.phone.replace(/\D+/g, '') } : {}),
      ...(/@/.test(r.provider_chat_id) ? { jid: r.provider_chat_id } : {}),
      folderIds: r.folder_id ? [r.folder_id] : [],
    })),
    room: Math.max(0, LINES_MAX_FOLDERS - existing.length),
    mask: viewer.mask,
  };
}

/** La línea por id, nombre o teléfono, si la persona la ve. */
async function resolveLine(viewer: GroupsViewer, ref: string | undefined): Promise<{ id: string | null } | { error: string; hint?: unknown }> {
  if (!ref?.trim()) return { id: null };
  const rows = (await getDb().prepare('SELECT id, name, phone FROM groups_numbers WHERE user_id = ?').all(viewer.ws)) as Array<{ id: string; name: string; phone: string }>;
  const q = ref.trim().toLowerCase();
  const digits = q.replace(/\D+/g, '');
  const hit = rows.filter((r) => r.id === ref || r.name.toLowerCase() === q || (digits.length >= 7 && r.phone.replace(/\D+/g, '').endsWith(digits)));
  const visible: typeof rows = [];
  for (const r of hit) if (await canSeeNumber(viewer, r.id)) visible.push(r);
  if (visible.length === 1) return { id: visible[0].id };
  return { error: visible.length ? 'ambiguous_line' : 'line_not_found' };
}

// ---------------------------------------------------------------------------
// Tarjeta
// ---------------------------------------------------------------------------

function listOf(t: ReturnType<typeof translator>, rows: string[]): string {
  const shown = rows.slice(0, LIST_MAX);
  const rest = rows.length - shown.length;
  return [...shown, ...(rest > 0 ? [t('more', { count: rest })] : [])].join('\n');
}

export interface PlanExtras {
  newChats: Array<{ jid: string; name: string; path: string[] }>;
  source: string;
}

/** Orden de lectura: cada carpeta seguida de sus subcarpetas. */
function byPath(a: { path: string[] }, b: { path: string[] }): number {
  for (let i = 0; i < Math.min(a.path.length, b.path.length); i++) {
    const c = a.path[i].localeCompare(b.path[i], undefined, { sensitivity: 'base', numeric: true });
    if (c) return c;
  }
  return a.path.length - b.path.length;
}

/** Plan → resumen y renglones de la tarjeta (en el idioma de la persona). */
export function planCard(plan: FoldersPlan, extras: PlanExtras, locale: string): Pick<PreparedAction, 'summary' | 'details'> & { working: string } {
  const t = translator(locale);
  const app = t(`app.${plan.target}`);
  const assign = plan.assign + extras.newChats.length;
  const summary = plan.toCreate && assign ? t('summaryBoth', { create: plan.toCreate, assign, app }) : plan.toCreate ? t('summaryCreate', { create: plan.toCreate, app }) : assign ? t('summaryAssign', { assign, app }) : t('summaryMove', { app });
  const details: PreparedAction['details'] = [];
  const created = plan.folders.filter((f) => !f.existingId && !f.tooDeep).sort(byPath);
  const reused = plan.folders.filter((f) => f.existingId).sort(byPath);
  const perFolder = (rows: typeof created) => rows.map((f) => t('perFolder', { path: pathLabel(f.path), count: f.add.length + extras.newChats.filter((n) => pathKey(n.path) === pathKey(f.path)).length }));
  if (created.length) details.push({ label: t('create', { count: created.length }), after: listOf(t, perFolder(created)) });
  if (reused.length) details.push({ label: t('reuse', { count: reused.length }), after: listOf(t, perFolder(reused)) });
  details.push({ label: t('chats'), after: t('chatsValue', { assign, already: plan.alreadyAssigned }) });
  if (extras.newChats.length) details.push({ label: t('newChats', { count: extras.newChats.length }), after: t('newChatsValue', { names: listOf(t, extras.newChats.map((n) => n.name)).replace(/\n/g, ', ') }) });
  const newKeys = new Set(extras.newChats.map((n) => `${pathKey(n.path)}|${n.jid}`));
  // Agrupados por carpeta (y por chat adentro): los de una misma carpeta quedan juntos en la lista.
  const unmatched = plan.unmatched
    .filter((u) => !(u.ref?.jid && u.path && newKeys.has(`${pathKey(u.path)}|${u.ref.jid}`)))
    .sort((a, b) => a.folder.localeCompare(b.folder, undefined, { sensitivity: 'base', numeric: true }) || a.chat.localeCompare(b.chat, undefined, { sensitivity: 'base', numeric: true }));
  if (unmatched.length) {
    details.push({
      label: t('unmatched', { count: unmatched.length }),
      after: listOf(
        t,
        unmatched.map((u) => (u.candidates.length ? t('closest', { chat: u.chat, folder: u.folder, names: u.candidates.join(', ') }) : t('noCandidates', { chat: u.chat, folder: u.folder }))),
      ),
    });
  }
  if (plan.ambiguous.length) {
    details.push({ label: t('ambiguous', { count: plan.ambiguous.length }), after: listOf(t, plan.ambiguous.map((a) => t('ambiguousRow', { chat: a.chat, folder: a.folder, names: a.candidates.join(', ') }))) });
  }
  if (plan.conflicts.length) {
    details.push({ label: t('conflicts', { count: plan.conflicts.length }), after: listOf(t, plan.conflicts.map((c) => t('conflictRow', { chat: c.chat, folders: c.folder }))) });
  }
  if (plan.moves.length) {
    details.push({
      label: t('moves', { count: plan.moves.length }),
      // La aclaración va primero: la tarjeta muestra los primeros renglones y el resto con "Ver todo".
      after: `${plan.removeFromOthers ? t('movesDone') : t('movesKept')}\n${listOf(t, plan.moves.map((m) => t('moveRow', { chat: m.chat, from: m.from, to: m.to })))}`,
    });
  }
  if (plan.removals.length) details.push({ label: t('removals'), after: t('removalsValue', { count: plan.removals.length }) });
  if (plan.tooDeep.length) details.push({ label: t('tooDeep', { count: plan.tooDeep.length }), after: t('tooDeepValue', { paths: plan.tooDeep.slice(0, LIST_MAX).join(', '), max: MAX_FOLDER_DEPTH }) });
  if (plan.overLimit.length) details.push({ label: t('overLimit', { count: plan.overLimit.length }), after: listOf(t, plan.overLimit) });
  if (plan.skipped.length) details.push({ label: t('skipped', { count: plan.skipped.length }), after: listOf(t, plan.skipped) });
  details.push({ label: t('source'), after: extras.source === 'message' ? t('sourceMessage') : extras.source });
  return { summary, details, working: t('working', { create: plan.toCreate }) };
}

/** Lo que vuelve al modelo: números y los problemas (para preguntar), sin ids. */
function modelView(plan: FoldersPlan, extras: PlanExtras) {
  return {
    target: plan.target,
    shapes: plan.shapes,
    foldersToCreate: plan.folders
      .filter((f) => !f.existingId && !f.tooDeep)
      .sort(byPath)
      .map((f) => ({ path: pathLabel(f.path), chats: f.add.length })),
    foldersReused: plan.folders
      .filter((f) => f.existingId)
      .sort(byPath)
      .map((f) => ({ path: pathLabel(f.path), chats: f.add.length, already: f.already })),
    chatsToAssign: plan.assign,
    alreadyAssigned: plan.alreadyAssigned,
    newChats: extras.newChats.length,
    notFound: plan.unmatched.slice(0, 30).map((u) => ({ chat: u.chat, folder: u.folder, closest: u.candidates })),
    notFoundTotal: plan.unmatched.length,
    ambiguous: plan.ambiguous.slice(0, 30),
    conflicts: plan.conflicts.slice(0, 30).map((c) => ({ chat: c.chat, folders: c.folder })),
    inAnotherFolder: plan.moves.length,
    willMove: plan.removeFromOthers,
    removals: plan.removals.length,
    notCreated: [...plan.tooDeep, ...plan.overLimit],
    notUnderstood: plan.skipped.length,
  };
}

// ---------------------------------------------------------------------------
// Ejecutar
// ---------------------------------------------------------------------------

const stored = z.object({
  target: z.enum(['inbox', 'lines']),
  lineId: z.string().nullable().optional(),
  removeFromOthers: z.boolean().default(false),
  folders: z.array(z.object({ path: z.array(z.string()).min(1), color: z.string().optional(), add: z.array(z.string()) })),
  removals: z.array(z.object({ chatId: z.string(), folderId: z.string() })).default([]),
  newChats: z.array(z.object({ jid: z.string(), name: z.string(), path: z.array(z.string()) })).default([]),
});
type Stored = z.infer<typeof stored>;

interface Outcome {
  created: number;
  reused: number;
  added: number;
  already: number;
  moved: number;
  removed: number;
  newChats: number;
  hidden: number;
  failed: string[];
}

async function applyInbox(owner: string, s: Stored): Promise<Outcome> {
  const out: Outcome = { created: 0, reused: 0, added: 0, already: 0, moved: 0, removed: 0, newChats: 0, hidden: 0, failed: [] };
  const ups = await upsertInboxFolders(
    owner,
    s.folders.map((f) => ({ key: pathKey(f.path), name: f.path[f.path.length - 1], parentKey: f.path.length > 1 ? pathKey(f.path.slice(0, -1)) : null, color: f.color })),
    new Date(),
    { maxDepth: MAX_FOLDER_DEPTH },
  );
  out.created = ups.created;
  out.reused = ups.reused;
  for (const k of ups.skipped) out.failed.push(`${s.folders.find((f) => pathKey(f.path) === k)?.path.join(' / ') ?? k} (limit)`);
  // Chats nuevos (con su JID): como el importador, quedan en Inbox sin mensajes.
  const extra = new Map<string, string[]>();
  if (s.newChats.length) {
    try {
      const account = await ensureWhatsappAccount(owner);
      const cache = new Map();
      for (const n of s.newChats) {
        const t = await threadFor(account, cache, n.jid, n.name);
        if (!t) continue;
        out.newChats++;
        const k = pathKey(n.path);
        extra.set(k, [...(extra.get(k) ?? []), t.id]);
      }
    } catch (err) {
      out.failed.push(`new chats (${String(err instanceof Error ? err.message : err).slice(0, 60)})`);
    }
  }
  for (const f of s.folders) {
    const id = ups.ids.get(pathKey(f.path));
    const ids = [...f.add, ...(extra.get(pathKey(f.path)) ?? [])];
    if (!id || !ids.length) continue;
    try {
      const r = await addThreadsToFolder(owner, id, ids);
      out.added += r.added;
      out.already += r.already;
      out.hidden += r.missing;
    } catch (err) {
      out.failed.push(`${f.path.join(' / ')} (${String(err instanceof Error ? err.message : err).slice(0, 60)})`);
    }
  }
  if (s.removeFromOthers && s.removals.length) {
    const db = getDb();
    for (const r of s.removals) {
      try {
        const res = await db
          .prepare(
            'DELETE FROM inbox_thread_folders WHERE thread_id = ? AND folder_id = ? AND folder_id IN (SELECT id FROM inbox_folders WHERE owner_id = ?) AND thread_id IN (SELECT id FROM inbox_threads WHERE owner_id = ? AND removed_at IS NULL)',
          )
          .run(r.chatId, r.folderId, owner, owner);
        out.removed += res.changes;
      } catch {
        out.failed.push('remove from other folders');
        break;
      }
    }
  }
  return out;
}

async function applyLines(ws: string, me: string, viewer: GroupsViewer, s: Stored): Promise<Outcome> {
  const out: Outcome = { created: 0, reused: 0, added: 0, already: 0, moved: 0, removed: 0, newChats: 0, hidden: 0, failed: [] };
  const ids = new Map<string, string>();
  const failedKeys = new Set<string>();
  const sorted = [...s.folders].sort((a, b) => a.path.length - b.path.length);
  for (const f of sorted) {
    const key = pathKey(f.path);
    const parentKey = f.path.length > 1 ? pathKey(f.path.slice(0, -1)) : null;
    if (parentKey && failedKeys.has(parentKey)) {
      failedKeys.add(key);
      continue;
    }
    // Se mira de nuevo antes de cada una: la persona pudo crearla mientras tanto (en otra pestaña).
    const known = existingPaths(await lineFolderRows(ws, me)).get(key);
    if (known) {
      ids.set(key, known);
      out.reused++;
      continue;
    }
    try {
      const made = await createLineFolder(ws, me, { name: f.path[f.path.length - 1], parentId: parentKey ? (ids.get(parentKey) ?? null) : null });
      ids.set(key, made.id);
      out.created++;
    } catch (err) {
      const code = err instanceof GroupsError ? err.code : 'error';
      const again = existingPaths(await lineFolderRows(ws, me)).get(key);
      if (code === 'duplicate_folder' && again) {
        ids.set(key, again);
        out.reused++;
      } else {
        failedKeys.add(key);
        out.failed.push(`${f.path.join(' / ')} (${code})`);
      }
    }
  }
  const db = getDb();
  for (const f of s.folders) {
    const folderId = ids.get(pathKey(f.path));
    if (!folderId || !f.add.length) continue;
    for (let i = 0; i < f.add.length; i += 200) {
      const chunk = f.add.slice(i, i + 200);
      try {
        // Lo que cambió desde el plan: los que ya están acá no cuentan y, sin permiso para mover, los que entraron a otra carpeta se quedan.
        const mine = await chatFoldersFor(ws, me, chunk);
        const now = (
          (await db.prepare(`SELECT id FROM groups_chats WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(',')})`).all(ws, ...chunk)) as Array<{ id: string }>
        ).map((c) => ({ id: c.id, folder_id: mine.get(c.id) ?? null }));
        const here = now.filter((c) => c.folder_id === folderId).length;
        const elsewhere = now.filter((c) => c.folder_id && c.folder_id !== folderId);
        const move = now.filter((c) => c.folder_id !== folderId && (!c.folder_id || s.removeFromOthers)).map((c) => c.id);
        out.already += here;
        if (!s.removeFromOthers) out.failed.push(...(elsewhere.length ? [`${elsewhere.length} chats moved meanwhile (kept)`] : []));
        if (!move.length) continue;
        const r = await moveChatsToFolder(ws, viewer, move, folderId);
        out.added += r.updated;
        out.hidden += r.failed;
        if (s.removeFromOthers) out.moved += elsewhere.length;
      } catch (err) {
        out.failed.push(`${f.path.join(' / ')} (${err instanceof GroupsError ? err.code : 'error'})`);
      }
    }
  }
  return out;
}

function resultMessage(o: Outcome, locale: string): string {
  const t = translator(locale);
  return [
    t('result', { created: o.created, reused: o.reused, added: o.added, already: o.already }),
    o.moved ? t('resultMoved', { count: o.moved }) : '',
    o.removed ? t('resultRemoved', { count: o.removed }) : '',
    o.newChats ? t('resultNew', { count: o.newChats }) : '',
    o.hidden ? t('resultHidden', { count: o.hidden }) : '',
    o.failed.length ? t('resultFailed', { list: [...new Set(o.failed)].slice(0, 8).join('; ') }) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// ---------------------------------------------------------------------------
// Herramientas
// ---------------------------------------------------------------------------

/** Ruta legible de cada carpeta ("Clientes / VIP"). */
function folderPaths(rows: ExistingFolder[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  const label = (f: ExistingFolder, depth = 0): string => {
    const hit = out.get(f.id);
    if (hit) return hit;
    const p = f.parentId ? byId.get(f.parentId) : undefined;
    const s = p && depth < 8 ? `${label(p, depth + 1)} / ${f.name}` : f.name;
    out.set(f.id, s);
    return s;
  };
  for (const r of rows) label(r);
  return out;
}

const proposeInput = z.object({
  target: z
    .enum(['inbox', 'lines', 'both'])
    .describe('inbox = the person\'s own Inbox (default). lines = the person\'s own Lines folders (nobody else sees them). both = Inbox and Lines in one card (chat or WhatsApp folders in general).'),
  attachment: z.string().max(64).optional().describe('Id of an attached .json file (att_...). Omit to use the latest JSON in this chat.'),
  json: z.string().max(20_000).optional().describe('Only for a short JSON the person typed in a different way. Normally omit: the tool reads the JSON from the chat itself.'),
  line: z.string().max(100).optional().describe('Lines only: match chats of this line (id, name or phone).'),
  removeFromOtherFolders: z
    .boolean()
    .optional()
    .describe('Only if the person explicitly asked to move chats out of folders they are in now. Default false: chats already in another folder stay there.'),
  createMissingChats: z
    .boolean()
    .optional()
    .describe('Inbox only, and only if the person asked: chats of the JSON with a WhatsApp id or phone that are not in Inbox are added as new (empty) chats.'),
});

/**
 * JID de WhatsApp para un chat nuevo a partir de un teléfono. Solo con código
 * de país (11 a 15 dígitos): un número local crearía un chat que nunca recibe
 * nada. En Argentina WhatsApp usa el 9 de los celulares (54 9 11…).
 */
export function newChatJid(phone: string | undefined): string | null {
  let d = (phone ?? '').replace(/\D+/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length < 11 || d.length > 15) return null;
  if (/^54(?!9)\d{10}$/.test(d)) d = `549${d.slice(2)}`;
  return `${d}@s.whatsapp.net`;
}

interface PlannedTarget {
  target: 'inbox' | 'lines';
  changes: number;
  card: ReturnType<typeof planCard>;
  stored: Stored;
  destructive: boolean;
  forModel: Record<string, unknown>;
}

/** El plan de un destino (Inbox o Lines): lee el JSON, mira lo que hay y arma tarjeta y lo que se guarda. */
async function planTarget(ctx: ToolCtx, input: z.infer<typeof proposeInput>, target: 'inbox' | 'lines'): Promise<PlannedTarget | { error: string; hint?: unknown }> {
  if (!userCanUseApp(ctx.user, target === 'inbox' ? 'inbox' : 'groups')) return { error: 'app_not_available' };
  if (target === 'inbox' && delegatedIdentity()) return { error: 'not_available_here' };
  const src = await readFoldersJson(ctx, input);
  if ('error' in src) return src;
  let snap: Snapshot;
  let lineId: string | null = null;
  if (target === 'inbox') snap = await inboxSnapshot(ctx.personId);
  else {
    const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
    const line = await resolveLine(viewer, input.line);
    if ('error' in line) return line;
    lineId = line.id;
    snap = await linesSnapshot(ctx.workspaceId, viewer, lineId);
  }
  const plan = buildFoldersPlan({
    target,
    normalized: src.data,
    existing: snap.existing,
    chats: snap.chats,
    removeFromOthers: Boolean(input.removeFromOtherFolders),
    maxDepth: MAX_FOLDER_DEPTH,
    room: snap.room,
  });
  // Chats nuevos: solo Inbox, con id de WhatsApp o teléfono completo.
  const newChats: PlanExtras['newChats'] = [];
  let notYet: string | null = null;
  if (input.createMissingChats) {
    if (target === 'lines') {
      notYet =
        'Creating chats in Lines is not available yet: Lines chats come from the connected WhatsApp line and appear when someone writes or the line syncs. Needed: the chat has to exist on the line. Tell the person; the rest of the plan is ready.';
    } else {
      const seen = new Set<string>();
      for (const u of plan.unmatched) {
        const jid = u.ref?.jid ?? newChatJid(u.ref?.phone);
        if (!jid || !u.path || /@(lid|broadcast|newsletter)$/.test(jid)) continue;
        const k = `${pathKey(u.path)}|${jid}`;
        if (seen.has(k)) continue;
        seen.add(k);
        newChats.push({ jid, name: u.ref?.name ?? u.chat, path: u.path });
      }
    }
  }
  const changes = plan.toCreate + plan.assign + newChats.length + (plan.removeFromOthers ? plan.removals.length : 0);
  const extras: PlanExtras = { newChats, source: src.source };
  return {
    target,
    changes,
    card: planCard(plan, extras, ctx.locale),
    stored: {
      target,
      lineId,
      removeFromOthers: plan.removeFromOthers,
      folders: plan.folders.filter((f) => !f.tooDeep).map((f) => ({ path: f.path, ...(f.color ? { color: f.color } : {}), add: f.add })),
      removals: plan.removeFromOthers ? plan.removals : [],
      newChats: newChats.map((n) => ({ ...n, jid: n.jid })),
    },
    // Mover chats de otra carpeta (o sacarlos) es destructivo: la tarjeta va en rojo, con botones (sin tipear).
    destructive: plan.removeFromOthers && (plan.moves.length > 0 || plan.removals.length > 0),
    forModel: { ...modelView(plan, extras), ...(notYet ? { notYet } : {}) },
  };
}

/** Aplica un plan guardado con la sesión del clic (null: ya no tiene permiso). */
async function applyStored(ctx: ToolCtx, s: Stored): Promise<Outcome | null> {
  if (!userCanUseApp(ctx.user, s.target === 'inbox' ? 'inbox' : 'groups')) return null;
  if (s.target === 'inbox' && delegatedIdentity()) return null;
  if (s.target === 'inbox') return applyInbox(ctx.personId, s);
  const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
  if (s.lineId && !(await canSeeNumber(viewer, s.lineId))) return null;
  return applyLines(ctx.workspaceId, ctx.personId, viewer, s);
}

export const folderTools: AssistantTool[] = [
  readTool({
    name: 'inbox_folders',
    // Inbox está siempre (personal): no depende de las apps del workspace.
    app: 'inbox',
    description: "The person's own Inbox folders and subfolders (path and number of chats in each), plus how many chats they have. Personal: never another person's.",
    input: z.object({}),
    run: async (ctx) => {
      // Como las rutas de Inbox: nunca con un token delegado (API key, MCP).
      if (delegatedIdentity()) return { error: 'not_available_here' };
      const db = getDb();
      const rows = (await db.prepare('SELECT id, name, parent_id FROM inbox_folders WHERE owner_id = ? ORDER BY position, created_at').all(ctx.personId)) as Array<{
        id: string;
        name: string;
        parent_id: string | null;
      }>;
      const counts = (await db
        .prepare('SELECT tf.folder_id AS id, COUNT(*) AS n FROM inbox_thread_folders tf JOIN inbox_folders f ON f.id = tf.folder_id JOIN inbox_threads t ON t.id = tf.thread_id WHERE f.owner_id = ? AND t.removed_at IS NULL GROUP BY tf.folder_id')
        .all(ctx.personId)) as Array<{ id: string; n: number }>;
      const total = (await db.prepare('SELECT COUNT(*) AS n FROM inbox_threads WHERE owner_id = ? AND removed_at IS NULL').get(ctx.personId)) as { n: number } | undefined;
      const n = new Map(counts.map((c) => [c.id, Number(c.n)]));
      const paths = folderPaths(rows.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id })));
      const ordered = flattenTree(rows.map((r, i) => ({ id: r.id, parentId: r.parent_id, position: i }))).map((x) => x.folder.id);
      return { folders: ordered.map((id) => ({ path: paths.get(id), chats: n.get(id) ?? 0, href: `/app/inbox/f/${id}` })), totalChats: Number(total?.n ?? 0), href: '/app/inbox' };
    },
  }),
  readTool({
    name: 'inbox_find_chats',
    // Inbox está siempre (personal): no depende de las apps del workspace.
    app: 'inbox',
    description: "Find chats in the person's own Inbox by name, phone or email (no messages). Use to resolve a chat the folder plan could not match.",
    input: z.object({ query: z.string().trim().min(1).max(120) }),
    run: async (ctx, { query }) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      const snap = await inboxSnapshot(ctx.personId);
      const idx = buildChatIndex(snap.chats);
      const paths = folderPaths(snap.existing);
      const ref = /@/.test(query) ? { label: query, email: query.toLowerCase() } : /^[+\d\s().-]{7,}$/.test(query) ? { label: query, phone: query.replace(/\D+/g, '') } : { label: query, name: query };
      const m = matchChat(ref, idx);
      const list = m.status === 'matched' ? snap.chats.filter((c) => c.id === m.id) : m.status === 'ambiguous' ? m.candidates : m.closest;
      return { chats: list.slice(0, 10).map((c) => ({ name: c.name, phone: c.phone ?? null, email: c.email ?? null, folders: c.folderIds.map((f) => paths.get(f) ?? f) })), exact: m.status === 'matched' };
    },
  }),
  readTool({
    name: 'lines_folders',
    app: 'groups',
    description:
      "Folders and subfolders in Lines, with the number of chats in each that the person can see: `folders` are the person's own (nobody else sees them), `team` are the workspace's team folders (everyone sees them; only admins create, rename or delete them).",
    input: z.object({}),
    run: async (ctx) => {
      const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
      const res = await listLineFolders(ctx.workspaceId, viewer.me, viewer);
      const list = (rows: typeof res.folders) => {
        const paths = folderPaths(rows.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId })));
        return flattenTree(rows).map(({ folder: f }) => ({ path: paths.get(f.id), chats: f.chats }));
      };
      return { folders: list(res.folders), team: list(res.team), unfiled: res.unfiled.chats, href: '/app/lines/inbox' };
    },
  }),
  writeTool({
    name: 'propose_folders_from_json',
    app: null,
    description:
      'Plan creating ALL the folders and subfolders at once (one card) from a JSON the person pasted or attached (exported from another inbox: Inbox Zero, Superhuman, Gmail labels and filters...) and putting their chats in them, in Inbox (default), Lines or both. It reads the JSON from this chat by itself: do NOT copy the JSON into the call. Accepts trees, maps, "A/B" paths, rows, labels with rules and inbox-zero exports, and also a spreadsheet (a .csv or .tsv file, or cells pasted from Excel or Google Sheets) with a folder column (optionally a subfolder column) and a chat column, with chats by name, phone, WhatsApp id or email. For folders the person just names in the chat, pass a short JSON like {"Clients/VIP": [], "Suppliers": []} in json. Nothing changes until the person clicks Confirm on the plan card; repeating it after a partial failure only does what is missing. If it returns an error with a hint, ask the person what the hint says.',
    input: proposeInput,
    prepare: async (ctx, input) => {
      const asked = input.target ?? 'inbox';
      // "both": Inbox y Lines en una sola tarjeta. Cada destino exige su app; sin Lines queda solo Inbox (y al revés).
      const targets: Array<'inbox' | 'lines'> =
        asked === 'both' ? (['inbox', 'lines'] as const).filter((t) => userCanUseApp(ctx.user, t === 'inbox' ? 'inbox' : 'groups')) : [asked];
      if (!targets.length) return { error: 'app_not_available' };
      const plans: PlannedTarget[] = [];
      const problems: Array<{ target: string; error: string; hint?: unknown }> = [];
      for (const target of targets) {
        const r = await planTarget(ctx, input, target);
        if ('error' in r) problems.push({ target, ...r });
        else plans.push(r);
      }
      const ready = plans.filter((p) => p.changes > 0);
      if (!ready.length) {
        // Un error de lectura del JSON es el mismo para los dos destinos: se devuelve tal cual.
        const real = problems.find((p) => p.error !== 'nothing_to_do');
        if (real && targets.length === 1) return { error: real.error, hint: real.hint };
        if (real && !plans.length) return { error: real.error, hint: real.hint };
        return {
          error: 'nothing_to_do',
          hint: {
            ...(plans.length === 1 ? plans[0].forModel : { targets: plans.map((p) => p.forModel) }),
            ...(problems.length ? { problems } : {}),
            note: 'Everything in the JSON is already in place (or could not be matched). Tell the person; nothing to confirm.',
          },
        };
      }
      const skippedTargets = [...plans.filter((p) => p.changes === 0).map((p) => ({ target: p.target, error: 'nothing_to_do' })), ...problems];
      if (ready.length === 1) {
        const p = ready[0];
        return {
          summary: p.card.summary,
          details: p.card.details,
          working: p.card.working,
          destructive: p.destructive,
          confirmText: null,
          input: p.stored as unknown as Record<string, unknown>,
          forModel: { ...p.forModel, ...(skippedTargets.length ? { otherTargets: skippedTargets } : {}) },
        };
      }
      // Dos destinos: una tarjeta, los renglones de cada app con su nombre adelante.
      const t = translator(ctx.locale);
      return {
        summary: ready.map((p) => p.card.summary).join(' · '),
        details: ready.flatMap((p) => p.card.details.map((d) => ({ ...d, label: `${t(`app.${p.target}`)} · ${d.label}` }))),
        working: ready[0].card.working,
        destructive: ready.some((p) => p.destructive),
        confirmText: null,
        input: { multi: ready.map((p) => p.stored) } as unknown as Record<string, unknown>,
        forModel: { targets: ready.map((p) => p.forModel), ...(skippedTargets.length ? { otherTargets: skippedTargets } : {}) },
      };
    },
    execute: async (ctx, raw) => {
      const multi = z.object({ multi: z.array(stored).min(1).max(2) }).safeParse(raw);
      const list = multi.success ? multi.data.multi : [stored.safeParse(raw)].flatMap((r) => (r.success ? [r.data] : []));
      if (!list.length) return { ok: false, error: 'invalid_plan' };
      const t = translator(ctx.locale);
      const done: Array<{ s: Stored; o: Outcome | null }> = [];
      for (const s of list) done.push({ s, o: await applyStored(ctx, s) });
      const message = (s: Stored, o: Outcome) => (list.length > 1 ? `${t(`app.${s.target}`)}: ${resultMessage(o, ctx.locale)}` : resultMessage(o, ctx.locale));
      if (done.every((d) => !d.o)) return { ok: false, error: 'forbidden' };
      const outs = done.filter((d): d is { s: Stored; o: Outcome } => Boolean(d.o));
      const did = outs.some(({ o }) => o.created + o.added + o.moved + o.removed + o.newChats > 0 || o.reused + o.already > 0);
      const failed = outs.some(({ o }) => o.failed.length > 0) || outs.length < done.length;
      const text = outs.map(({ s, o }) => message(s, o)).join(' ');
      return {
        ok: !failed || did,
        partial: failed,
        message: text,
        ...(failed && !did ? { error: text } : {}),
        href: list[0].target === 'inbox' ? '/app/inbox' : '/app/lines/inbox',
      };
    },
  }),
];
