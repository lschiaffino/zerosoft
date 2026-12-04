/**
 * El catálogo del MCP dentro del asistente: las mismas ~1.800 operaciones que
 * ven Claude Code y los demás clientes, con el mismo camino (invokeOperation:
 * handler real en proceso, identidad de la persona, scrub, paginación,
 * auditoría en mcp_audit_log). Así el panel llega a todo lo que no tiene una
 * herramienta propia (mensajes de Groups, issues de Track, páginas de Docs...).
 *
 * Lecturas: corren en el turno. Escrituras: como el resto del asistente, solo
 * preparan una tarjeta; se ejecutan al confirmar, con la sesión del clic.
 */
import { z } from 'zod';
import type { SessionUser } from '../session';
import { issuerUrl } from '../oauth/store';
import { APP_NAMES, getOperation, getWebOnly, OPERATIONS, searchOperations, summarize, webOnlyMessage, type Operation } from '../mcp/catalog';
import { personCanUseApp, type McpCaller } from '../mcp/caller';
import { invokeOperation, OperationError } from '../mcp/invoke';
import { readTool, writeTool, type AssistantTool, type ToolCtx } from './registry';
import { wrapUntrusted } from '../mcp/untrusted';
import { redact, UNTRUSTED_CAP } from './redact';
import { AttachmentRefError, AttachmentUseError, getAttachments, isSendOperation, publicRefIds, referencedAttachmentIds, resolveAttachmentRefs } from './files';

/** Cuántos resultados de find_operations vuelven con su esquema de entrada. */
const SCHEMA_TOP = 5;
/** Búsquedas de carpetas: la herramienta propia las crea todas en una tarjeta. */
const FOLDERS_QUERY = /folder|carpeta|pasta|label|etiqueta/i;

/** El asistente no se llama a sí mismo ni toca sus propias charlas por el catálogo. */
const SELF = /^\/api\/assistant(\/|$)/;

function usable(user: Pick<SessionUser, 'role' | 'apps'>, op: Operation): boolean {
  if (SELF.test(op.path)) return false;
  if ((user.role ?? 'owner') === 'guest') return false;
  return personCanUseApp({ role: user.role ?? 'owner', apps: user.apps ?? '*' }, op.app);
}

/** La sesión del panel como quien llama al catálogo: la persona en el workspace activo, sin tope de credencial. */
export function sessionCaller(user: SessionUser): McpCaller {
  const personId = user.actingUser?.id ?? user.id;
  return {
    kind: 'session',
    personId,
    teamId: user.actingUser ? (user.workspace?.id ?? null) : null,
    canWrite: true,
    clientId: null,
    clientName: 'Assistant',
    grantId: null,
    apiKeyId: null,
    rateKey: `assistant-op:${personId}`,
  };
}

const opInput = z.object({
  operation: z.string().trim().min(1).max(120).describe('Operation id from find_operations, such as v1.track.issues.get.'),
  args: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Input with the shape from get_operation: { path, query, body }. Path parameters such as id go in path.'),
  offset: z.number().int().min(0).optional().describe('Where to continue a paginated result (page.nextOffset).'),
  limit: z.number().int().min(1).max(100).optional().describe('Items per page of a list.'),
});

function resolveOp(ctx: ToolCtx, id: string): Operation | { error: string; hint?: unknown } {
  const web = getWebOnly(id);
  if (web) return { error: 'web_only', hint: webOnlyMessage(web) };
  const op = getOperation(id);
  if (!op || !usable(ctx.user, op)) return { error: 'unknown_operation', hint: 'Use find_operations to get a valid id.' };
  return op;
}

/** Corre una operación del catálogo como la persona, con las referencias a adjuntos resueltas. */
export async function runCatalog(ctx: ToolCtx, op: Operation, args: Record<string, unknown> | undefined, opts: { confirm?: boolean; offset?: number; limit?: number }) {
  try {
    // Un adjunto solo viaja en una escritura confirmada (puede crear una copia pública): nunca en una lectura.
    if (op.access === 'read' && referencedAttachmentIds(args ?? {}).size) {
      return { ok: false, status: 400, error: 'attachment_in_read', message: 'Attachments can only be used in changes (propose_operation).' };
    }
    const resolved = await resolveAttachmentRefs({ workspaceId: ctx.workspaceId, personId: ctx.personId }, args ?? {}, { allowPublic: isSendOperation(op.id) });
    const r = await invokeOperation(new Request(issuerUrl()), sessionCaller(ctx.user), op, resolved, opts);
    return {
      ok: r.ok,
      status: r.status,
      data: r.data,
      ...(r.page ? { page: r.page } : {}),
      ...(r.truncated ? { truncated: true } : {}),
      ...(r.message ? { message: r.message } : {}),
    };
  } catch (err) {
    if (err instanceof OperationError) return { ok: false, status: 400, error: err.code, message: err.message };
    if (err instanceof AttachmentRefError) return { ok: false, status: 400, error: 'unknown_attachment', message: err.message };
    if (err instanceof AttachmentUseError) return { ok: false, status: 400, error: 'attachment_not_sendable', message: err.message };
    throw err;
  }
}

const run = runCatalog;

function short(value: unknown, max = 160): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return (text ?? '').length > max ? `${text.slice(0, max - 1)}…` : (text ?? '');
}

/** Valor completo para la tarjeta: la UI abre lo largo con un expansor, nada se corta. */
function full(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2) ?? String(value);
}

const VERB: Record<Operation['method'], string> = { GET: 'Read', POST: 'Create', PUT: 'Update', PATCH: 'Update', DELETE: 'Delete' };

/** "contacts" → "contact", "issues" → "issue", "boxes" → "box". */
function singular(word: string): string {
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (/s$/.test(word) && !/ss$/.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * El título de la tarjeta, en palabras de persona: "Send WhatsApp message to
 * Card Customer", "Internal note on …", "Update issue ENG-12". Lo arma el
 * servidor con la operación y el registro; el modelo no lo elige.
 */
export function humanTitle(op: Operation, args: Record<string, unknown> | undefined, target: string | null): string {
  const body = ((args ?? {}) as { body?: Record<string, unknown> }).body ?? {};
  const on = (t: string | null, fallback: string) => t || fallback;
  const id = op.id.replace(/^v1\./, '');
  if (id === 'groups.chats.messages.create') {
    if (body.note === true) return `Internal note on ${on(target, 'the chat')}`;
    if (body.poll) return `Send WhatsApp poll to ${on(target, 'the chat')}`;
    return `Send WhatsApp message to ${on(target, 'the chat')}`;
  }
  if (id === 'groups.broadcasts.create') return 'Send WhatsApp broadcast';
  if (id === 'groups.recurring.create') return 'Schedule recurring WhatsApp message';
  if (id === 'track.issues.comments.create') return `Comment on ${on(target, 'the issue')}`;
  if (id === 'track.issues.create' && typeof body.title === 'string') return `Create issue "${body.title.slice(0, 120)}"`;
  if (id === 'docs.pages.create' && typeof body.title === 'string') return `Create page "${body.title.slice(0, 120)}"`;
  if (id === 'crm.contacts.create') return 'Create contact';
  // Genérico: verbo del método y el recurso (el último tramo del path que no es un parámetro).
  const segs = op.path.split('/').filter((x) => x && x !== 'api' && x !== 'v1');
  const resources = segs.filter((x) => !x.startsWith('['));
  const last = resources[resources.length - 1] ?? op.app;
  const endsInParam = segs[segs.length - 1]?.startsWith('[');
  const noun = singular(last.replace(/[-_]/g, ' '));
  const verb = op.method === 'POST' && !endsInParam ? 'Create' : VERB[op.method];
  return `${verb} ${noun}${target ? ` ${target}` : ''}`.replace(/^./, (c) => c.toUpperCase());
}

/** Lo que va a pasar, para la tarjeta: la operación y cada campo que se manda, completos. */
export function describeOperation(op: Operation, args: Record<string, unknown> | undefined) {
  const a = (args ?? {}) as { path?: Record<string, unknown>; query?: Record<string, unknown>; body?: unknown; files?: unknown };
  const details: Array<{ label: string; after: string }> = [{ label: 'Operation', after: `${op.id} (${APP_NAMES[op.app] ?? op.app})` }];
  for (const [k, v] of Object.entries(a.path ?? {})) details.push({ label: k, after: full(v) });
  for (const [k, v] of Object.entries(a.query ?? {})) details.push({ label: k, after: full(v) });
  if (a.body && typeof a.body === 'object' && !Array.isArray(a.body)) {
    for (const [k, v] of Object.entries(a.body as Record<string, unknown>)) details.push({ label: k, after: full(v) });
  } else if (a.body !== undefined) details.push({ label: 'body', after: full(a.body) });
  return details;
}

/**
 * El título del registro que se toca: la lectura del mismo recurso (el path
 * hasta el último parámetro) devuelve su title, name o identifier.
 */
export async function targetTitle(ctx: ToolCtx, op: Operation, args: Record<string, unknown> | undefined): Promise<string | null> {
  const path = ((args ?? {}) as { path?: Record<string, unknown> }).path ?? {};
  const segs = op.path.split('/');
  const last = segs.map((s, i) => (s.startsWith('[') ? i : -1)).filter((i) => i >= 0).pop();
  if (last === undefined) return null;
  const base = segs.slice(0, last + 1).join('/');
  const reader = OPERATIONS.find((o) => o.method === 'GET' && o.path === base && o.app === op.app && usable(ctx.user, o));
  if (!reader) return null;
  const params = Object.fromEntries(Object.entries(path).filter(([k]) => reader.params.includes(k)));
  const r = await runCatalog(ctx, reader, { path: params }, {}).catch(() => null);
  if (!r?.ok || !('data' in r) || !r.data || typeof r.data !== 'object') return null;
  const d = r.data as Record<string, unknown>;
  const rec = (d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : d) as Record<string, unknown>;
  const pick = ['identifier', 'title', 'name', 'subject', 'email'].map((k) => rec[k]).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  if (!pick.length) return null;
  return [...new Set(pick)].slice(0, 2).join(' ').slice(0, 200);
}

function propose(destructive: boolean) {
  return writeTool({
    name: destructive ? 'propose_destructive_operation' : 'propose_operation',
    app: null,
    destructive,
    description: destructive
      ? 'Prepare a destructive catalog operation (access "destructive": deletes, sends a message or email outside the workspace, moves money). The person reviews a card and types a word to confirm. Nothing runs until then.'
      : 'Prepare a catalog operation that writes (access "write"): create or update an issue, a doc page, a contact, assign a chat... The person reviews a card and clicks Confirm. Nothing runs until then.',
    input: opInput.pick({ operation: true, args: true }).extend({
      summary: z.string().trim().min(3).max(500).describe('One sentence, in the language of the chat, saying what will change. Shown on the card.'),
    }),
    prepare: async (ctx, input: { operation: string; args?: Record<string, unknown>; summary: string }) => {
      const op = resolveOp(ctx, input.operation);
      if ('error' in op) return op;
      if (op.access === 'read') return { error: 'read_operation', hint: 'This operation only reads: call run_operation instead.' };
      if (destructive !== (op.access === 'destructive')) {
        return { error: destructive ? 'not_destructive' : 'destructive_operation', hint: destructive ? 'Use propose_operation for this one.' : 'Use propose_destructive_operation for this one.' };
      }
      // Los adjuntos tienen que ser de la persona; la tarjeta muestra qué archivo va.
      const refs = [...referencedAttachmentIds(input.args ?? {})];
      const files = refs.length ? await getAttachments({ workspaceId: ctx.workspaceId, personId: ctx.personId }, refs) : [];
      if (files.length !== refs.length) return { error: 'unknown_attachment', hint: 'Use the attachment ids listed in the instructions.' };
      if (!isSendOperation(op.id) && publicRefIds(input.args ?? {}).length) return { error: 'attachment_not_sendable', hint: new AttachmentUseError().message };
      // El título de la tarjeta lo arma el servidor; lo que escribió el modelo va aparte y dice que es suyo.
      const target = await targetTitle(ctx, op, input.args);
      return {
        summary: humanTitle(op, input.args, target),
        details: [
          { label: "Assistant's summary", after: input.summary },
          ...(target ? [{ label: 'Target', after: target }] : []),
          ...describeOperation(op, input.args),
          ...files.map((f) => ({ label: 'File', after: `${f.name} (${f.mime})` })),
        ],
        input: { operation: op.id, args: input.args ?? {} },
        ...(destructive ? { confirmText: op.method === 'DELETE' ? 'delete' : 'confirm' } : {}),
      };
    },
    execute: async (ctx, input) => {
      const op = resolveOp(ctx, String(input.operation));
      if ('error' in op) return { ok: false, error: op.error };
      const r = await run(ctx, op, input.args as Record<string, unknown>, { confirm: destructive });
      if (!r.ok) {
        const data = 'data' in r ? (r.data as { error?: unknown; message?: unknown } | null) : null;
        return { ok: false, error: short(('error' in r && r.error) || data?.error || data?.message || `status ${r.status ?? 'error'}`, 200) };
      }
      return { ok: true, message: `${humanTitle(op, input.args as Record<string, unknown>, null)}: done.` };
    },
  });
}

export const catalogTools: AssistantTool[] = [
  readTool({
    name: 'find_operations',
    app: null,
    description:
      'Search every operation of every app the person can use (the same catalog as the zerosoft MCP server): group chat messages, issues and comments, doc pages, boards, contacts and about 1,800 more. Use it whenever no other tool fits. Returns ids for run_operation and propose_operation, with the full input schema of the best matches (so you rarely need get_operation). Search once with good words instead of many times.',
    input: z.object({
      query: z.string().trim().max(120).describe('Words, such as "groups messages", "issue comment" or "docs page update".'),
      app: z.string().max(30).optional().describe('Limit to one app key, such as groups, track, docs, board or crm.'),
      access: z.enum(['read', 'write', 'destructive']).optional(),
    }),
    run: async (ctx, input: { query: string; app?: string; access?: 'read' | 'write' | 'destructive' }) => {
      const found = searchOperations({ query: input.query, app: input.app, access: input.access, allowed: (op) => usable(ctx.user, op) });
      // Los primeros con su esquema: el modelo no gasta un paso por operación en get_operation.
      const operations = found.slice(0, 15).map((op, i) => (i < SCHEMA_TOP ? { ...summarize(op), inputSchema: op.inputSchema } : summarize(op)));
      return {
        total: found.length,
        operations,
        ...(FOLDERS_QUERY.test(input.query)
          ? { hint: 'To create Inbox or Lines folders (from a JSON, a file or a list of names), use propose_folders_from_json: one card for all of them. Do not create folders one by one with operations.' }
          : {}),
      };
    },
  }),
  readTool({
    name: 'get_operation',
    app: null,
    description: 'The exact input schema of one operation from find_operations, and whether it reads, writes or is destructive.',
    input: opInput.pick({ operation: true }),
    run: async (ctx, input: { operation: string }) => {
      const op = resolveOp(ctx, input.operation);
      if ('error' in op) return op;
      return { ...summarize(op), doc: op.doc, inputSchema: op.inputSchema };
    },
  }),
  readTool({
    name: 'run_operation',
    app: null,
    description: 'Run a catalog operation that only reads (access "read"), as the person. To change something, use propose_operation or propose_destructive_operation.',
    input: opInput,
    run: async (ctx, input: { operation: string; args?: Record<string, unknown>; offset?: number; limit?: number }) => {
      const op = resolveOp(ctx, input.operation);
      if ('error' in op) return op;
      if (op.access !== 'read') {
        return { error: 'needs_confirmation', hint: op.access === 'destructive' ? 'Use propose_destructive_operation.' : 'Use propose_operation.' };
      }
      const r = await run(ctx, op, input.args, { offset: input.offset, limit: input.limit ?? 25 });
      // Lo que vuelve lo escribió otra gente: marcado con nonce, como en el servidor MCP.
      // Sin secretos por clave antes de pasar a texto, y dentro del tope: un JSON cortado no se puede leer.
      const { ok, status, ...payload } = r;
      return { ok, status, ...(ok ? {} : { error: `status_${status}` }), result: fitUntrusted(op.id, redact(payload) as Record<string, unknown>) };
    },
  }),
  propose(false),
  propose(true),
];

/** Para los tests: cuántas operaciones del catálogo alcanza una sesión. */
export function catalogReach(user: Pick<SessionUser, 'role' | 'apps'>): number {
  return OPERATIONS.filter((op) => usable(user, op)).length;
}

/** La lista principal de un resultado ({data: […]} o {data: {data: […]}}): la que se acorta si no entra. */
function mainList(payload: Record<string, unknown>): { holder: Record<string, unknown>; key: string; list: unknown[] } | null {
  const data = payload.data;
  if (Array.isArray(data)) return { holder: payload, key: 'data', list: data };
  if (data && typeof data === 'object') {
    for (const key of ['data', 'rows', 'items', 'results']) {
      const v = (data as Record<string, unknown>)[key];
      if (Array.isArray(v)) return { holder: data as Record<string, unknown>, key, list: v };
    }
  }
  return null;
}

const TRUNCATED_HINT = 'Too long to show whole. Ask for fewer rows with limit, or the next ones with offset.';

/**
 * El resultado marcado (wrapUntrusted) sin pasarse de UNTRUSTED_CAP: si no
 * entra, menos filas y una nota; si ni así, un adelanto como texto. Siempre
 * un JSON válido con la etiqueta cerrada.
 */
export function fitUntrusted(source: string, payload: Record<string, unknown>, cap = UNTRUSTED_CAP): string {
  const full = wrapUntrusted(source, payload);
  if (full.length <= cap) return full;
  const found = mainList(payload);
  if (found) {
    const at = (n: number) => {
      const copy = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
      const f = mainList(copy)!;
      f.holder[f.key] = f.list.slice(0, n);
      return wrapUntrusted(source, { ...copy, truncated: { shown: n, of: found.list.length, hint: TRUNCATED_HINT } });
    };
    // La mayor cantidad de filas que entra.
    let lo = 0;
    let hi = found.list.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (at(mid).length <= cap) lo = mid;
      else hi = mid - 1;
    }
    if (lo > 0) return at(lo);
  }
  const text = JSON.stringify(payload);
  let len = cap;
  let out = '';
  do {
    len = Math.floor(len * 0.8);
    out = wrapUntrusted(source, { truncated: true, hint: TRUNCATED_HINT, preview: text.slice(0, len) });
  } while (out.length > cap && len > 0);
  return out;
}
