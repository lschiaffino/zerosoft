/**
 * Track — app del Inbox de Intercom (Canvas Kit, "For teammates").
 *
 * El workspace crea su app en el Developer Hub de Intercom y pega la URL de
 * Ajustes (POST /api/track/intercom/canvas?i=<integración>) como initialize y
 * submit URL. Intercom firma cada request con `X-Body-Signature` =
 * HMAC-SHA256(client secret de la app, cuerpo) en hex; el client secret queda
 * guardado como secreto de la integración de Intercom.
 *
 * Quién actúa: la persona del workspace con el mismo email que el teammate de
 * Intercom (el email viene firmado). Si no hay ninguna, el canvas lo dice y no
 * muestra nada: así se respetan los equipos privados y los invitados.
 *
 * El canvas muestra los issues de Track de la conversación (con su estado y
 * un link), y deja crear uno, vincular uno existente o desvincular uno. Lo
 * hace con las mismas operaciones que la API v1 (lib/track-api-ops.ts).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import type { ApiIssue } from './track-api';
import {
  apiLinkTicket,
  apiListProjects,
  apiListTicketIssues,
  apiUnlinkTicket,
  TrackApiError,
  trackCtxForPerson,
  type TrackApiCtx,
} from './track-api-ops';
import { getIntegrationById, integrationSecret, logIntegrationEvent, touchIntegration, workspaceOwnerId, workspacePersonByEmail } from './track-integrations';

type Copy = typeof en.supportApp;
const COPY: Record<'en' | 'es' | 'pt', Copy> = {
  en: en.supportApp,
  es: { ...en.supportApp, ...es.supportApp },
  pt: { ...en.supportApp, ...pt.supportApp },
};
const PRIORITIES: Record<'en' | 'es' | 'pt', Record<string, string>> = { en: en.priorities, es: es.priorities, pt: pt.priorities };

export function canvasLocale(raw: unknown): 'en' | 'es' | 'pt' {
  const l = String(raw ?? '').toLowerCase().slice(0, 2);
  return l === 'es' || l === 'pt' ? l : 'en';
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

export function verifyIntercomSignature(secret: string | null, rawBody: string, header: string | null): boolean {
  if (!secret || !header || !/^[0-9a-f]{64}$/i.test(header)) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return timingSafeEqual(Buffer.from(header.toLowerCase()), Buffer.from(expected));
}

export interface CanvasRequest {
  workspace_id?: string;
  admin?: { id?: string | number; email?: string; name?: string; locale?: string };
  conversation?: { id?: string | number; title?: string | null; source?: { subject?: string | null; body?: string | null } };
  component_id?: string;
  input_values?: Record<string, unknown>;
  context?: { conversation_id?: string | number; locale?: string };
}

type Component = Record<string, unknown>;
export interface CanvasResponse {
  canvas: { content: { components: Component[] } };
}

const text = (t: string, style: 'header' | 'paragraph' | 'muted' | 'error' = 'paragraph'): Component => ({ type: 'text', text: t, style });
const button = (id: string, label: string, style: 'primary' | 'secondary' | 'link' = 'secondary'): Component => ({ type: 'button', id, label, style, action: { type: 'submit' } });
const canvas = (components: Component[]): CanvasResponse => ({ canvas: { content: { components } } });

/** Texto plano de un HTML corto de Intercom (asunto o primer mensaje). */
function plain(html: string | null | undefined): string {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function conversationTitle(body: CanvasRequest): string {
  const c = body.conversation;
  const t = plain(c?.title) || plain(c?.source?.subject) || plain(c?.source?.body);
  return t.length > 120 ? `${t.slice(0, 119)}…` : t;
}

function issueList(issues: ApiIssue[], copy: Copy): Component[] {
  if (!issues.length) return [text(copy.none, 'muted')];
  return [
    {
      type: 'list',
      items: issues.map((i) => ({
        type: 'item',
        id: `issue-${i.id}`,
        title: `${i.identifier} ${i.title}`.slice(0, 200),
        subtitle: i.status?.name ?? '',
        action: { type: 'url', url: i.url },
      })),
    },
  ];
}

export function homeCanvas(issues: ApiIssue[], copy: Copy, notice?: { text: string; error?: boolean }): CanvasResponse {
  return canvas([
    text(copy.linked, 'header'),
    ...(notice ? [text(notice.text, notice.error ? 'error' : 'muted')] : []),
    ...issueList(issues, copy),
    { type: 'divider' },
    button('create', copy.create, 'primary'),
    button('link', copy.link),
    ...(issues.length ? [button('unlink', copy.unlink, 'link')] : []),
  ]);
}

export function createCanvas(
  projects: Array<{ id: string; name: string }>,
  copy: Copy,
  priorities: Record<string, string>,
  values: { team?: string; title?: string; description?: string; priority?: string },
  error?: string,
): CanvasResponse {
  if (!projects.length) return canvas([text(copy.create, 'header'), text(copy.noTeams, 'muted'), button('home', copy.cancel)]);
  return canvas([
    text(copy.create, 'header'),
    ...(error ? [text(error, 'error')] : []),
    {
      type: 'dropdown',
      id: 'team',
      label: copy.team,
      value: values.team && projects.some((p) => p.id === values.team) ? values.team : projects[0].id,
      options: projects.slice(0, 100).map((p) => ({ type: 'option', id: p.id, text: p.name.slice(0, 80) })),
    },
    { type: 'input', id: 'title', label: copy.title, value: values.title ?? '' },
    { type: 'textarea', id: 'description', label: copy.description, value: values.description ?? '' },
    {
      type: 'dropdown',
      id: 'priority',
      label: copy.priority,
      value: values.priority && values.priority in priorities ? values.priority : 'none',
      options: ['none', 'urgent', 'high', 'medium', 'low'].map((p) => ({ type: 'option', id: p, text: priorities[p] ?? p })),
    },
    button('create_submit', copy.submitCreate, 'primary'),
    button('home', copy.cancel),
  ]);
}

export function linkCanvas(copy: Copy, value = '', error?: string): CanvasResponse {
  return canvas([
    text(copy.link, 'header'),
    ...(error ? [text(error, 'error')] : []),
    { type: 'input', id: 'issue', label: copy.issue, placeholder: copy.issuePlaceholder, value },
    button('link_submit', copy.submitLink, 'primary'),
    button('home', copy.cancel),
  ]);
}

export function unlinkCanvas(issues: ApiIssue[], copy: Copy): CanvasResponse {
  return canvas([
    text(copy.unlink, 'header'),
    {
      type: 'dropdown',
      id: 'issue',
      label: copy.issue,
      value: issues[0]?.id,
      options: issues.map((i) => ({ type: 'option', id: i.id, text: `${i.identifier} ${i.title}`.slice(0, 80) })),
    },
    button('unlink_submit', copy.unlinkOne, 'primary'),
    button('home', copy.cancel),
  ]);
}

export interface CanvasResult {
  status: number;
  body: CanvasResponse | { error: string };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Procesa un request de initialize o submit del canvas (rawBody: el cuerpo exacto). */
export async function handleIntercomCanvas(integrationId: string, rawBody: string, signature: string | null): Promise<CanvasResult> {
  const row = integrationId ? await getIntegrationById(integrationId) : undefined;
  if (!row || row.provider !== 'intercom') return { status: 404, body: { error: 'not_found' } };
  if (!verifyIntercomSignature(integrationSecret(row), rawBody, signature)) return { status: 401, body: { error: 'invalid_signature' } };
  let body: CanvasRequest;
  try {
    body = JSON.parse(rawBody) as CanvasRequest;
  } catch {
    return { status: 400, body: { error: 'invalid_json' } };
  }
  await touchIntegration(row.id);
  const locale = canvasLocale(body.context?.locale ?? body.admin?.locale);
  const copy = COPY[locale];
  const ws = row.workspace_id;
  const email = str(body.admin?.email).trim();
  const person = await workspacePersonByEmail(ws, email);
  const ctx: TrackApiCtx | null = person ? await trackCtxForPerson(await workspaceOwnerId(ws), person.id, 'intercom') : null;
  if (!ctx) return { status: 200, body: canvas([text(fill(copy.notMember, { email: email || '?' }), 'error')]) };

  const conversationId = String(body.conversation?.id ?? body.context?.conversation_id ?? '').trim();
  if (!/^\d{1,20}$/.test(conversationId)) return { status: 200, body: canvas([text(copy.noTicket, 'muted')]) };
  const account = /^[A-Za-z0-9]+$/.test(str(body.workspace_id)) ? str(body.workspace_id) : undefined;
  const q = { provider: 'intercom' as const, ticket: conversationId, account };
  const values = body.input_values ?? {};
  const home = async (notice?: { text: string; error?: boolean }) => homeCanvas((await apiListTicketIssues(ctx, q)).data, copy, notice);
  const projects = async () => (await apiListProjects(ctx)).data.map((p) => ({ id: p.id, name: p.name }));

  try {
    switch (body.component_id) {
      case 'create':
        return {
          status: 200,
          body: createCanvas(await projects(), copy, PRIORITIES[locale], { title: conversationTitle(body) }),
        };
      case 'create_submit': {
        const title = str(values.title).trim();
        const form = { team: str(values.team), title, description: str(values.description), priority: str(values.priority) };
        if (!title) return { status: 200, body: createCanvas(await projects(), copy, PRIORITIES[locale], form, copy.titleRequired) };
        const priority = (['none', 'urgent', 'high', 'medium', 'low'] as const).find((p) => p === form.priority);
        try {
          const res = await apiLinkTicket(ctx, {
            ...q,
            ticketTitle: conversationTitle(body),
            create: { projectId: form.team, title: title.slice(0, 500), description: form.description.slice(0, 20_000) || undefined, priority },
          });
          await logIntegrationEvent(ws, 'intercom', 'in', 'issue', `${res.issue.identifier} ${res.issue.title}`);
          return { status: 200, body: homeCanvas(res.data, copy, { text: fill(copy.created, { id: res.issue.identifier }) }) };
        } catch (err) {
          if (!(err instanceof TrackApiError) || err.status >= 500) throw err;
          return { status: 200, body: createCanvas(await projects(), copy, PRIORITIES[locale], form, copy.error) };
        }
      }
      case 'link':
        return { status: 200, body: linkCanvas(copy) };
      case 'link_submit': {
        const ref = str(values.issue).trim();
        if (!ref) return { status: 200, body: linkCanvas(copy, '', copy.notFound) };
        try {
          const res = await apiLinkTicket(ctx, { ...q, issue: ref.slice(0, 2000), ticketTitle: conversationTitle(body) });
          return { status: 200, body: homeCanvas(res.data, copy, { text: fill(copy.linkedOk, { id: res.issue.identifier }) }) };
        } catch (err) {
          if (!(err instanceof TrackApiError) || err.status >= 500) throw err;
          return { status: 200, body: linkCanvas(copy, ref.slice(0, 200), err.status === 404 ? copy.notFound : copy.error) };
        }
      }
      case 'unlink': {
        const issues = (await apiListTicketIssues(ctx, q)).data;
        return { status: 200, body: issues.length ? unlinkCanvas(issues, copy) : homeCanvas(issues, copy) };
      }
      case 'unlink_submit': {
        const id = str(values.issue);
        const issues = (await apiListTicketIssues(ctx, q)).data;
        const target = issues.find((i) => i.id === id);
        if (!target) return { status: 200, body: homeCanvas(issues, copy, { text: copy.notFound, error: true }) };
        const res = await apiUnlinkTicket(ctx, { ...q, issue: target.id });
        return { status: 200, body: homeCanvas(res.data, copy, { text: fill(copy.unlinkedOk, { id: target.identifier }) }) };
      }
      default:
        return { status: 200, body: await home() };
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-intercom-app]', err instanceof Error ? err.message : err);
    return { status: 200, body: canvas([text(copy.error, 'error'), button('home', copy.cancel)]) };
  }
}
