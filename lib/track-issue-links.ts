/**
 * Track — links de un issue (el panel "Vínculos" del issue, como "Links" en
 * Linear). Un link de Sentry, Zendesk, Intercom o Figma se reconoce y queda
 * con su proveedor (lib/track-support); cualquier otro link http(s) queda como
 * link común. Agregar y quitar avisa a lib/track-events (hoy lo usa la
 * sincronización con Linear, que lo manda como attachment).
 */
import { createHash } from 'crypto';
import { getDb } from './db';
import { notifyTrackEvent } from './track-events';
import { upsertExternalRef, type ExternalRef } from './track-integrations';
import { linkSupportUrls, parseSupportUrl } from './track-support';

const MAX_URL = 2000;

/** El link como se guarda: http o https, sin usuario ni contraseña. Null si no sirve. */
export function normalizeIssueLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > MAX_URL) return null;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password || !u.hostname) return null;
  const out = u.toString();
  return out.length > MAX_URL ? null : out;
}

/**
 * Clave de un link común en track_external_refs (única por workspace): el
 * mismo link en dos issues son dos filas, y en el mismo issue una sola.
 */
export function genericLinkExternalId(issueId: string, url: string): string {
  return `url:${issueId}:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;
}

async function refOnIssue(issueId: string, workspaceId: string, url: string): Promise<string | null> {
  const row = (await getDb()
    .prepare('SELECT id FROM track_external_refs WHERE issue_id = ? AND workspace_id = ? AND url = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1')
    .get(issueId, workspaceId, url)) as { id: string } | undefined;
  return row?.id ?? null;
}

/**
 * Vincula un link a un issue (ya comprobado que la persona lo ve). Si el issue
 * ya lo tiene, no hace nada. Null si el link no es http(s).
 */
export async function addIssueLink(input: { issueId: string; workspaceId: string; url: string; actorId: string }): Promise<{ refId: string; created: boolean } | null> {
  const url = normalizeIssueLink(input.url);
  if (!url) return null;
  const existing = await refOnIssue(input.issueId, input.workspaceId, url);
  if (existing) return { refId: existing, created: false };
  const parsed = parseSupportUrl(url);
  if (parsed) {
    await linkSupportUrls(input.issueId, input.workspaceId, [parsed.url]);
  } else {
    await upsertExternalRef({
      issueId: input.issueId,
      workspaceId: input.workspaceId,
      provider: 'link',
      externalId: genericLinkExternalId(input.issueId, url),
      url,
      title: '',
      meta: {},
    });
  }
  const refId = await refOnIssue(input.issueId, input.workspaceId, parsed?.url ?? url);
  if (!refId) return null;
  notifyTrackEvent({ type: 'link.added', issueId: input.issueId, refId, actorId: input.actorId });
  return { refId, created: true };
}

/** Quita un link del issue. Devuelve la fila borrada (o null si no era de este issue). */
export async function removeIssueLink(input: { issueId: string; workspaceId: string; refId: string; actorId: string }): Promise<ExternalRef | null> {
  const db = getDb();
  const ref = (await db.prepare('SELECT * FROM track_external_refs WHERE id = ? AND issue_id = ? AND workspace_id = ?').get(input.refId, input.issueId, input.workspaceId)) as
    | ExternalRef
    | undefined;
  if (!ref) return null;
  const res = await db.prepare('DELETE FROM track_external_refs WHERE id = ? AND issue_id = ?').run(ref.id, input.issueId);
  if (!res.changes) return null;
  notifyTrackEvent({ type: 'link.removed', issueId: input.issueId, refId: ref.id, externalId: ref.external_id, actorId: input.actorId });
  return ref;
}
