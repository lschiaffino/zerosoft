/**
 * Track — Microsoft Teams (como "Linear for Microsoft Teams", primer alcance):
 *
 * - Avisos a canales: cada team de Track elige canales de Teams, cada uno con
 *   la URL de un webhook entrante (el flujo "Post to a channel when a webhook
 *   request is received" de Workflows, o un conector viejo de Office 365), y
 *   los eventos que quiere (creado, cambio de estado, completado, comentario).
 *   El mensaje es una tarjeta adaptativa con el issue y un botón para abrirlo.
 *   La URL es un secreto (quien la tiene publica en el canal): se guarda
 *   cifrada y nunca vuelve al navegador. Solo se aceptan hosts de Microsoft.
 * - Crear issues desde un canal: un "outgoing webhook" de Teams (lo arma el
 *   dueño del team de Teams con la URL de callback que muestra Track). Al
 *   mencionarlo (`@Track Falla el login`) Teams manda el mensaje firmado con
 *   HMAC-SHA256 (el token de seguridad que da Teams, en base64) y Track crea
 *   el issue en el team por defecto y contesta en el hilo con el link. Teams
 *   no manda el email de quien escribe: el issue queda a nombre de quien
 *   conectó la integración, con el autor de Teams en la descripción.
 *
 * Con TRACK_MSTEAMS_FAKE=1 nada sale a Teams: los envíos quedan en el log de la
 * integración y en `fakeMsteamsPosts` (memoria del proceso). Una URL con
 * "gone" en el camino falla con 404 y una con "flaky", con 500.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { getDb, type TrackProjectRow } from './db';
import { open, seal } from './secret-box';
import { currentVisibleSql, runAsTrackViewer } from './track-access';
import { issueUrl, textToDescription } from './track-api';
import type { TrackIssueWithStatus } from './track-data';
import type { TrackEventContext, TrackEventInput } from './track-events';
import {
  enqueueOutbox,
  getIntegrationRow,
  IntegrationSkip,
  integrationConfig,
  integrationSecret,
  logIntegrationEvent,
  saveIntegration,
  touchIntegration,
  workspaceOwnerId,
  workspaceTeamId,
  type IntegrationRow,
} from './track-integrations';

export const MSTEAMS_EVENTS = ['issue_created', 'status_changed', 'issue_done', 'comment_created'] as const;
export type MsteamsEvent = (typeof MSTEAMS_EVENTS)[number];

export function msteamsFake(): boolean {
  return process.env.TRACK_MSTEAMS_FAKE === '1';
}

// ---------- URLs de webhooks entrantes ----------

/** Hosts de Microsoft que reciben webhooks de Teams (Workflows / Power Automate y los conectores viejos). */
const WEBHOOK_HOSTS = [/\.webhook\.office\.com$/i, /\.logic\.azure\.com$/i, /\.environment\.api\.powerplatform\.com$/i];

/** La URL de un webhook entrante de Teams, normalizada, o null si no es una (https, host de Microsoft, sin usuario). */
export function parseMsteamsWebhookUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.port && url.port !== '443') return null;
  if (!WEBHOOK_HOSTS.some((re) => re.test(url.hostname))) return null;
  if (url.pathname.length < 2) return null;
  return url.toString();
}

/** Lo que se muestra de una URL guardada: solo el host (el resto es el secreto). */
function webhookHint(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// ---------- Canales ----------

export interface MsteamsChannel {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  host: string;
  events: MsteamsEvent[];
  createdAt: string;
}

interface ChannelRow {
  id: string;
  workspace_id: string;
  project_id: string;
  name: string;
  webhook_url: string;
  events: string;
  locale: string | null;
  created_by: string | null;
  created_at: string;
}

function parseEvents(raw: string): MsteamsEvent[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v.filter((e) => (MSTEAMS_EVENTS as readonly string[]).includes(e)) as MsteamsEvent[]) : [];
  } catch {
    return [];
  }
}

function channelView(r: ChannelRow & { project_name: string }): MsteamsChannel {
  let host = '';
  try {
    host = webhookHint(open(r.webhook_url) ?? '');
  } catch {
    host = '';
  }
  return { id: r.id, projectId: r.project_id, projectName: r.project_name, name: r.name, host, events: parseEvents(r.events), createdAt: r.created_at };
}

/** Canales del workspace. Con `forViewer` (los ajustes), solo los de los teams que ve quien mira. */
export async function listMsteamsChannels(workspaceId: string, opts: { forViewer?: boolean; projectId?: string } = {}): Promise<MsteamsChannel[]> {
  const vis = opts.forViewer ? await currentVisibleSql('p') : { sql: '1 = 1', args: [] as Array<string | number> };
  const rows = (await getDb()
    .prepare(
      `SELECT c.*, p.name AS project_name FROM track_msteams_channels c JOIN track_projects p ON p.id = c.project_id
       WHERE c.workspace_id = ? ${opts.projectId ? 'AND c.project_id = ?' : ''} AND ${vis.sql}
       ORDER BY p.name COLLATE NOCASE, c.name COLLATE NOCASE`,
    )
    .all(workspaceId, ...(opts.projectId ? [opts.projectId] : []), ...vis.args)) as Array<ChannelRow & { project_name: string }>;
  return rows.map(channelView);
}

async function channelRow(workspaceId: string, id: string): Promise<ChannelRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_msteams_channels WHERE id = ? AND workspace_id = ?').get(id, workspaceId)) as ChannelRow | undefined;
}

export async function addMsteamsChannel(
  workspaceId: string,
  input: { projectId: string; name: string; webhookUrl: string; events: MsteamsEvent[]; locale: string; createdBy: string },
): Promise<string> {
  const id = crypto.randomUUID();
  await getDb()
    .prepare(
      `INSERT INTO track_msteams_channels (id, workspace_id, project_id, name, webhook_url, events, locale, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      input.projectId,
      input.name.trim().slice(0, 100),
      seal(input.webhookUrl),
      JSON.stringify([...new Set(input.events)]),
      input.locale,
      input.createdBy,
      new Date().toISOString(),
    );
  return id;
}

export async function updateMsteamsChannelEvents(workspaceId: string, id: string, events: MsteamsEvent[]): Promise<boolean> {
  const res = await getDb()
    .prepare('UPDATE track_msteams_channels SET events = ? WHERE id = ? AND workspace_id = ?')
    .run(JSON.stringify([...new Set(events)]), id, workspaceId);
  return res.changes > 0;
}

export async function deleteMsteamsChannel(workspaceId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_msteams_channels WHERE id = ? AND workspace_id = ?').run(id, workspaceId);
  return res.changes > 0;
}

// ---------- Mensajes ----------

type Lang = 'en' | 'es' | 'pt';

const COPY: Record<Lang, Record<string, string>> = {
  en: {
    created: 'New issue in {team}',
    status: 'Moved to {status}',
    done: 'Completed',
    comment: '{name} commented: {body}',
    open: 'Open in Track',
    test: 'Track is connected to this channel. Issues from {team} will show up here.',
    createdReply: 'Created [{id}]({url}): {title}',
    help: 'Mention me with the issue title to create it in Track, for example: @Track Login fails on Safari. Lines after the first one go to the description.',
    noProject: 'Pick a default team for Microsoft Teams in Track settings, Integrations.',
    notReady: 'This Teams connection is not finished: paste the security token in Track settings, Integrations.',
    fromTeams: 'From Microsoft Teams, by {name}.',
  },
  es: {
    created: 'Nuevo issue en {team}',
    status: 'Pasó a {status}',
    done: 'Completado',
    comment: '{name} comentó: {body}',
    open: 'Abrir en Track',
    test: 'Track está conectado a este canal. Los issues de {team} van a aparecer acá.',
    createdReply: 'Se creó [{id}]({url}): {title}',
    help: 'Mencioname con el título del issue para crearlo en Track, por ejemplo: @Track Falla el login en Safari. Las líneas después de la primera van a la descripción.',
    noProject: 'Elegí un team por defecto para Microsoft Teams en Track, Ajustes, Integraciones.',
    notReady: 'Falta terminar esta conexión con Teams: pegá el token de seguridad en Track, Ajustes, Integraciones.',
    fromTeams: 'Desde Microsoft Teams, por {name}.',
  },
  pt: {
    created: 'Novo issue em {team}',
    status: 'Foi para {status}',
    done: 'Concluído',
    comment: '{name} comentou: {body}',
    open: 'Abrir no Track',
    test: 'O Track está conectado a este canal. Os issues de {team} vão aparecer aqui.',
    createdReply: 'Criado [{id}]({url}): {title}',
    help: 'Me mencione com o título do issue para criá-lo no Track, por exemplo: @Track Login falha no Safari. As linhas depois da primeira vão para a descrição.',
    noProject: 'Escolha um team padrão para o Microsoft Teams no Track, Configurações, Integrações.',
    notReady: 'Falta terminar esta conexão com o Teams: cole o token de segurança no Track, Configurações, Integrações.',
    fromTeams: 'Do Microsoft Teams, por {name}.',
  },
};

function lang(raw: string | null | undefined): Lang {
  return raw === 'es' || raw === 'pt' ? raw : 'en';
}

export function msteamsCopy(key: string, vars: Record<string, string> = {}, locale?: string | null): string {
  const l = lang(locale);
  return (COPY[l][key] ?? COPY.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/** Tarjeta adaptativa (la acepta tanto Workflows como un conector viejo). */
export function msteamsCard(input: { title: string; text: string; url?: string; button?: string; facts?: Array<[string, string]> }): Record<string, unknown> {
  const body: Array<Record<string, unknown>> = [
    { type: 'TextBlock', text: input.title.slice(0, 300), weight: 'Bolder', wrap: true },
    { type: 'TextBlock', text: input.text.slice(0, 1500), wrap: true, spacing: 'Small' },
  ];
  if (input.facts?.length) body.push({ type: 'FactSet', facts: input.facts.map(([title, value]) => ({ title, value })) });
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          ...(input.url ? { actions: [{ type: 'Action.OpenUrl', title: input.button ?? 'Open', url: input.url }] } : {}),
        },
      },
    ],
  };
}

// ---------- Envío ----------

export interface FakeMsteamsPost {
  workspaceId: string;
  channelId: string;
  host: string;
  card: Record<string, unknown>;
}

/** Lo que mandó el falso (tests). */
export const fakeMsteamsPosts: FakeMsteamsPost[] = [];

/** Manda la tarjeta al webhook. Lanza IntegrationSkip si el webhook ya no existe (no se reintenta). */
async function postToWebhook(workspaceId: string, channelId: string, url: string, card: Record<string, unknown>): Promise<void> {
  if (!parseMsteamsWebhookUrl(url)) throw new IntegrationSkip('invalid_webhook');
  if (msteamsFake()) {
    if (url.includes('gone')) throw new IntegrationSkip('http_404');
    if (url.includes('flaky')) throw new Error('http_500');
    fakeMsteamsPosts.push({ workspaceId, channelId, host: webhookHint(url), card });
    if (fakeMsteamsPosts.length > 200) fakeMsteamsPosts.shift();
    return;
  }
  const { safeFetch } = await import('./safe-fetch');
  const res = await safeFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(card) }, 10_000);
  await res.body?.cancel().catch(() => undefined);
  if (res.ok) return;
  // Webhook borrado o deshabilitado: no tiene sentido reintentar.
  if ([400, 401, 403, 404, 410].includes(res.status)) throw new IntegrationSkip(`http_${res.status}`);
  throw new Error(`http_${res.status}`);
}

/** Prueba de un canal desde los ajustes: manda un aviso y devuelve el error, si hubo. */
export async function testMsteamsChannel(workspaceId: string, id: string): Promise<{ ok: true } | { ok: false; error: string } | null> {
  const row = await channelRow(workspaceId, id);
  if (!row) return null;
  const project = (await getDb().prepare('SELECT name FROM track_projects WHERE id = ?').get(row.project_id)) as { name: string } | undefined;
  const card = msteamsCard({ title: 'Track', text: msteamsCopy('test', { team: project?.name ?? '' }, row.locale) });
  try {
    await postToWebhook(workspaceId, row.id, open(row.webhook_url) ?? '', card);
    await logIntegrationEvent(workspaceId, 'msteams', 'out', 'test', `${row.name}: test`);
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 60) : 'error';
    await logIntegrationEvent(workspaceId, 'msteams', 'out', 'test', `${row.name}: ${error}`, false);
    return { ok: false, error };
  }
}

/**
 * Encola los avisos de un evento de Track a los canales de Teams del team del
 * issue. La tarjeta se arma al mandarla (runMsteamsOutbox), con el issue de
 * ese momento. Devuelve cuántos encoló.
 */
export async function msteamsOnTrackEvent(
  workspaceId: string,
  event: TrackEventInput,
  _ctx: TrackEventContext,
  issue: TrackIssueWithStatus,
  project: TrackProjectRow,
): Promise<number> {
  const rows = (await getDb()
    .prepare('SELECT id, events FROM track_msteams_channels WHERE workspace_id = ? AND project_id = ?')
    .all(workspaceId, project.id)) as Array<{ id: string; events: string }>;
  if (rows.length === 0) return 0;
  const posts: Array<Record<string, unknown>> = [];
  const to = (ev: MsteamsEvent, payload: Record<string, unknown>) => {
    for (const r of rows) if (parseEvents(r.events).includes(ev)) posts.push({ channelId: r.id, issueId: issue.id, ...payload });
  };
  if (event.type === 'issue.created') {
    to('issue_created', { kind: 'created' });
  } else if (event.type === 'issue.updated' && event.before.status_id !== event.after.status_id) {
    to('status_changed', { kind: 'status', status: event.after.status_name ?? '' });
    if (event.after.status_category === 'done') to('issue_done', { kind: 'done' });
  } else if (event.type === 'comment.created') {
    const { getUserById } = await import('./db');
    const author = await getUserById(event.actorId);
    to('comment_created', { kind: 'comment', name: author?.name || author?.email || '', body: event.body.slice(0, 1000) });
  }
  for (const p of posts) await enqueueOutbox(workspaceId, 'msteams', 'post', p);
  return posts.length;
}

/** Ejecuta una fila de la cola de Teams (lo llama lib/track-integrations). */
export async function runMsteamsOutbox(workspaceId: string, kind: string, payload: Record<string, unknown>): Promise<void> {
  if (kind !== 'post') throw new IntegrationSkip('unknown_kind');
  // El canal puede haberse borrado desde que se encoló; el issue, también.
  const row = await channelRow(workspaceId, String(payload.channelId ?? ''));
  if (!row) throw new IntegrationSkip('channel_gone');
  const { getIssue } = await import('./track-data');
  const issue = await getIssue(String(payload.issueId ?? ''));
  if (!issue || issue.project_id !== row.project_id) throw new IntegrationSkip('issue_gone');
  const project = (await getDb().prepare('SELECT name FROM track_projects WHERE id = ?').get(row.project_id)) as { name: string } | undefined;
  const l = row.locale;
  const what =
    payload.kind === 'created'
      ? msteamsCopy('created', { team: project?.name ?? '' }, l)
      : payload.kind === 'status'
        ? msteamsCopy('status', { status: String(payload.status ?? '') }, l)
        : payload.kind === 'done'
          ? msteamsCopy('done', {}, l)
          : msteamsCopy('comment', { name: String(payload.name ?? ''), body: String(payload.body ?? '') }, l);
  const card = msteamsCard({ title: `${issue.identifier} ${issue.title}`, text: what, url: issueUrl(issue.id), button: msteamsCopy('open', {}, l) });
  await postToWebhook(workspaceId, row.id, open(row.webhook_url) ?? '', card);
  await logIntegrationEvent(workspaceId, 'msteams', 'out', String(payload.kind ?? 'post'), `${row.name}: ${issue.identifier}`);
}

// ---------- Entrada: outgoing webhook de Teams ----------

export interface MsteamsOutgoingView {
  id: string;
  defaultProjectId: string | null;
  hasSecret: boolean;
  lastEventAt: string | null;
}

export async function getMsteamsOutgoing(workspaceId: string): Promise<MsteamsOutgoingView | null> {
  const row = await getIntegrationRow(workspaceId, 'msteams');
  if (!row) return null;
  const cfg = integrationConfig(row);
  return {
    id: row.id,
    defaultProjectId: typeof cfg.defaultProjectId === 'string' ? cfg.defaultProjectId : null,
    hasSecret: Boolean(row.secret),
    lastEventAt: row.last_event_at,
  };
}

/** Activa o edita la entrada desde Teams. `token` undefined no se toca; null lo borra. */
export async function saveMsteamsOutgoing(
  workspaceId: string,
  input: { defaultProjectId?: string | null; token?: string | null; locale?: string; createdBy: string },
): Promise<{ created: boolean }> {
  const existing = await getIntegrationRow(workspaceId, 'msteams');
  const cfg = existing ? integrationConfig(existing) : {};
  await saveIntegration(workspaceId, 'msteams', {
    config: {
      ...cfg,
      ...(input.defaultProjectId !== undefined ? { defaultProjectId: input.defaultProjectId } : {}),
      ...(input.locale ? { locale: input.locale } : {}),
    },
    secret: input.token,
    createdBy: existing?.created_by ?? input.createdBy,
  });
  return { created: !existing };
}

/** El token de seguridad de Teams: base64 de al menos 16 bytes. */
export function isMsteamsToken(raw: string): boolean {
  const v = raw.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return false;
  return Buffer.from(v, 'base64').length >= 16;
}

/** `Authorization: HMAC <base64>` con HMAC-SHA256(base64decode(token), cuerpo). */
export function verifyMsteamsSignature(token: string | null, rawBody: string, header: string | null): boolean {
  if (!token || !header) return false;
  const m = /^HMAC\s+([A-Za-z0-9+/=]+)$/.exec(header.trim());
  if (!m) return false;
  const expected = createHmac('sha256', Buffer.from(token, 'base64')).update(rawBody, 'utf8').digest();
  const got = Buffer.from(m[1], 'base64');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export function signMsteamsBody(token: string, rawBody: string): string {
  return `HMAC ${createHmac('sha256', Buffer.from(token, 'base64')).update(rawBody, 'utf8').digest('base64')}`;
}

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };

/** El texto del mensaje sin la mención (`<at>Track</at>`), sin HTML y con las líneas. */
export function msteamsMessageText(raw: string): string {
  return raw
    .replace(/<at>[\s\S]*?<\/at>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, (e) => ENTITIES[e] ?? e)
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .trim();
}

export interface MsteamsActivity {
  type?: string;
  text?: string;
  from?: { id?: string; name?: string; aadObjectId?: string };
  locale?: string;
}

function reply(text: string): Record<string, unknown> {
  return { type: 'message', text };
}

/**
 * Un mensaje que mencionó al outgoing webhook (ya verificado). Devuelve la
 * respuesta que Teams publica en el hilo (tiene 5 segundos).
 */
export async function handleMsteamsMessage(row: IntegrationRow, activity: MsteamsActivity): Promise<Record<string, unknown>> {
  const ws = row.workspace_id;
  const cfg = integrationConfig(row);
  const l = typeof activity.locale === 'string' ? activity.locale.slice(0, 2) : typeof cfg.locale === 'string' ? cfg.locale : 'en';
  await touchIntegration(row.id);
  const text = msteamsMessageText(String(activity.text ?? ''));
  const [first = '', ...rest] = text.split('\n');
  const title = first.trim();
  if (!title || /^(help|ayuda|ajuda)$/i.test(title)) return reply(msteamsCopy('help', {}, l));
  // A nombre de quien conectó Teams (si sigue en el workspace) o del dueño del workspace.
  const { listProjectMetas, createIssue } = await import('./track-data');
  const owner = await workspaceOwnerId(ws);
  const teamId = await workspaceTeamId(ws);
  let personId = owner;
  if (row.created_by && row.created_by !== owner) {
    const member = teamId
      ? await getDb().prepare("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ? AND role != 'guest'").get(teamId, row.created_by)
      : null;
    if (member) personId = row.created_by;
  }
  const projects = await runAsTrackViewer(personId, () => listProjectMetas(teamId, owner), 'msteams');
  const projectId = typeof cfg.defaultProjectId === 'string' && projects.some((p) => p.id === cfg.defaultProjectId) ? cfg.defaultProjectId : null;
  if (!projectId) return reply(msteamsCopy('noProject', {}, l));
  const author = String(activity.from?.name ?? '').slice(0, 100);
  const description = [rest.join('\n').trim(), author ? msteamsCopy('fromTeams', { name: author }, l) : ''].filter(Boolean).join('\n\n');
  const issue = await runAsTrackViewer(
    personId,
    () => createIssue(projectId, personId, { title: title.slice(0, 200), description: textToDescription(description) }, { source: 'msteams' }),
    'msteams',
  );
  await logIntegrationEvent(ws, 'msteams', 'in', 'create', issue.identifier);
  return reply(msteamsCopy('createdReply', { id: issue.identifier, url: issueUrl(issue.id), title: issue.title.replace(/[[\]]/g, '') }, l));
}

/** Para la ruta pública: la fila de la integración y su token (o null). */
export async function msteamsIntegrationFor(id: string): Promise<{ row: IntegrationRow; token: string | null } | null> {
  const row = (await getDb().prepare("SELECT * FROM track_integrations WHERE id = ? AND provider = 'msteams'").get(id)) as IntegrationRow | undefined;
  if (!row) return null;
  return { row, token: integrationSecret(row) };
}

export function msteamsNotReadyReply(row: IntegrationRow): Record<string, unknown> {
  const cfg = integrationConfig(row);
  return reply(msteamsCopy('notReady', {}, typeof cfg.locale === 'string' ? cfg.locale : 'en'));
}
