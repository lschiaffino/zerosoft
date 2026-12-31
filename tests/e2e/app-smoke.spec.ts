import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { waLinkIp } from './helpers/wa-link';

/**
 * Smoke parejo para todas las apps con ítems creados por la persona. Cada
 * spec de app prueba lo que su builder pidió; este recorre la misma lista de
 * chequeos en todas (lista, sidebar, ⌘K, detalle, renombrar, borrar, temas y
 * 390px) para que no se escape otro "la pizarra no aparece en el sidebar".
 * Una tabla por app: agregar una app nueva es sumar una fila.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
/** PDF de una página, suficiente para la biblioteca de documentos del CRM. */
const SMOKE_PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';

interface Created {
  id: string;
  /** Lo que la UI muestra como nombre del ítem. */
  name: string;
}

interface AppCase {
  app: string;
  /** Página principal con la lista. */
  list: string;
  create: (request: APIRequestContext, name: string) => Promise<Created>;
  detail: (item: Created) => string;
  rename?: (request: APIRequestContext, item: Created, name: string) => Promise<void>;
  remove?: (request: APIRequestContext, item: Created) => Promise<void>;
  /** Lista los ítems en el sidebar del shell (#side-branch), como Docs. */
  sidebar?: boolean;
  /** Cómo se ve un nombre en la lista (los códigos de descuento de Shop van en mayúsculas y sin espacios). */
  display?: (name: string) => string;
  /** URL del detalle cuando no lleva el id (los teams de Track usan su clave: /track/team/WEB). */
  detailUrl?: (item: Created) => RegExp;
  /**
   * Hasta dónde esperar al navegar. Crew workspaces abre la terminal del workspace (xterm, pedidos mientras imprime):
   * espera la carga y las aserciones esperan lo suyo. Que la red quede quieta lo prueba crew-ide.spec.ts.
   */
  waitUntil?: 'load';
}

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Proyecto de Track compartido por los issues del smoke. */
let trackProjectId: string | null = null;
async function trackProject(request: APIRequestContext): Promise<string> {
  if (!trackProjectId) trackProjectId = (await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Smoke issues ${uid()}` } }))).id;
  return trackProjectId;
}

/** Objeto propio "Smoke things" (slug smoke-things) compartido por los registros del smoke. */
let smokeObjectId: string | null = null;
async function smokeObject(request: APIRequestContext): Promise<string> {
  if (smokeObjectId) return smokeObjectId;
  const { rows } = await ok<{ rows: Array<{ id: string; slug: string }> }>(request.get('/api/crm/objects'));
  smokeObjectId =
    rows.find((o) => o.slug === 'smoke-things')?.id ??
    (await ok<{ id: string }>(request.post('/api/crm/objects', { data: { singular: 'Smoke thing', plural: 'Smoke things' } }))).id;
  return smokeObjectId;
}

/** Cuenta de GitHub falsa de Fleet (FLEET_FAKE=1) con acme/web elegido: la que usan las tareas de Crew del smoke. */
let crewReady = false;
async function crewRepo(request: APIRequestContext): Promise<string> {
  if (crewReady) return 'acme/web';
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (!connections.some((c) => c.kind === 'github' && c.selected.includes('acme/web'))) {
    await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: ['acme/web'] } }));
  }
  crewReady = true;
  return 'acme/web';
}

/** Número de WhatsApp falso (GROUPS_FAKE=1) compartido por los grupos del smoke. */
let groupsNumberId: string | null = null;
async function groupsNumber(request: APIRequestContext): Promise<string> {
  if (groupsNumberId) return groupsNumberId;
  const { id } = await ok<{ id: string }>(request.post('/api/groups/numbers', { data: { provider: 'fake', name: 'Smoke line' } }));
  await ok(request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } }));
  // El número falso queda conectado a los ~1,5 s (como si se escaneara el QR).
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  groupsNumberId = id;
  return id;
}

/**
 * Proyecto de Analytics del smoke: el primero del workspace (es el que las
 * listas muestran sin cookie de proyecto); si no hay, se crea.
 */
/** Puesto de Hiring compartido por los candidatos del smoke (la persona demo queda de recruiter). */
let hiringJobId: string | null = null;
async function hiringJob(request: APIRequestContext): Promise<string> {
  if (!hiringJobId) hiringJobId = (await ok<{ job: { id: string } }>(request.post('/api/hiring/jobs', { data: { title: `Smoke role ${uid()}` } }))).job.id;
  return hiringJobId;
}

let analyticsProjectId: string | null = null;
async function analyticsProject(request: APIRequestContext): Promise<string> {
  if (analyticsProjectId) return analyticsProjectId;
  const { projects } = await ok<{ projects: Array<{ id: string }> }>(request.get('/api/analytics/projects'));
  analyticsProjectId = projects[0]?.id ?? (await ok<{ project: { id: string } }>(request.post('/api/analytics/projects', { data: { name: 'Smoke site' } }))).project.id;
  return analyticsProjectId;
}

/**
 * Video de Rec listo, subido por la API como lo hace el grabador sin Blob:
 * crear, una parte, cerrar la subida y terminar. El título queda fijado por la
 * persona (si no, el resumen falso de la IA lo reemplaza).
 */
async function recVideo(request: APIRequestContext, name: string): Promise<Created> {
  const { video } = await ok<{ video: { id: string } }>(request.post('/api/rec/videos', { data: { title: name, mode: 'camera', contentType: 'video/webm' } }));
  const put = await request.put(`/api/rec/videos/${video.id}/parts?kind=video&n=1`, {
    data: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80]),
    headers: { 'content-type': 'application/octet-stream' },
  });
  expect(put.status()).toBe(204);
  await ok(request.post(`/api/rec/videos/${video.id}/complete`, { data: { kind: 'video', contentType: 'video/webm', parts: 1 } }));
  await ok(request.post(`/api/rec/videos/${video.id}/finalize`, { data: { durationSec: 12 } }));
  await ok(request.patch(`/api/rec/videos/${video.id}`, { data: { title: name } }));
  return { id: video.id, name };
}

const APPS: AppCase[] = [
  {
    // Charlas del asistente (página /app/assistant, historial a la izquierda).
    app: 'Assistant chats',
    list: '/en/app/assistant',
    create: async (request, name) => {
      const c = await ok<{ id: string; title: string }>(request.post('/api/assistant/conversations', { data: { title: name } }));
      return { id: c.id, name: c.title };
    },
    detail: (i) => `/en/app/assistant?c=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/assistant/conversations/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/assistant/conversations/${i.id}`))),
  },
  {
    app: 'Talk',
    list: '/en/app/talk',
    // El nombre se guarda como Slack (minúsculas, guiones): la UI muestra ese. Renombrar se prueba en talk.spec.
    create: async (request, name) => {
      const c = await ok<{ id: string; name: string }>(request.post('/api/talk/channels', { data: { name, kind: 'public' } }));
      return { id: c.id, name: c.name };
    },
    detail: (i) => `/en/app/talk/${i.id}`,
    remove: async (request, i) => void (await ok(request.delete(`/api/talk/channels/${i.id}`))),
  },
  {
    app: 'Docs',
    list: '/en/app/docs',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: name } }))).id, name }),
    detail: (i) => `/en/app/docs/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/docs/pages/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/docs/pages/${i.id}`))),
  },
  {
    app: 'Notes',
    list: '/en/app/notes',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/notes', { data: { title: name, content: [] } }))).id, name }),
    detail: (i) => `/en/app/notes?note=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/notes/${i.id}`, { data: { title: name } }))),
    // Borrar una nota la manda a la papelera.
    remove: async (request, i) => void (await ok(request.patch(`/api/notes/${i.id}`, { data: { trashed: true } }))),
  },
  {
    app: 'Board',
    list: '/en/app/board',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/boards', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/board/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/boards/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/boards/${i.id}`))),
  },
  {
    // Teams de Track (lo que antes se llamaba proyecto): clave, estados y cycles.
    app: 'Track teams',
    list: '/en/app/track/teams',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/track/projects', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/track/team/${i.id}`,
    // Identificador de tres letras como Linear (SMO, o la que esté libre).
    detailUrl: () => /\/app\/track\/team\/S[A-Z0-9]{1,4}(\?|$)/,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/track/projects/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/track/projects/${i.id}`))),
  },
  {
    app: 'Track issues',
    list: '/en/app/track/issues',
    create: async (request, name) => {
      const project = await trackProject(request);
      return { id: (await ok<{ id: string }>(request.post(`/api/track/projects/${project}/issues`, { data: { title: name } }))).id, name };
    },
    detail: (i) => `/en/app/track/issues/${i.id}`,
    // Como Linear, la URL queda con el identificador y el título (/issue/WEB-12/titulo).
    detailUrl: (i) => new RegExp(`/app/track/(issues/${i.id}|issue/[A-Z0-9]+-\\d+/${i.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')})`),
    rename: async (request, i, name) => void (await ok(request.patch(`/api/track/issues/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/track/issues/${i.id}`))),
  },
  {
    // Projects de Track (como los de Linear).
    app: 'Track projects',
    list: '/en/app/track/projects',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/track/plans', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/track/projects/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/track/plans/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/track/plans/${i.id}`))),
  },
  {
    app: 'Track initiatives',
    list: '/en/app/track/initiatives',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/track/initiatives/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/track/initiatives/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/track/initiatives/${i.id}`))),
  },
  {
    app: 'Track dashboards',
    list: '/en/app/track/dashboards',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/track/dashboards', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/track/dashboards/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/track/dashboards/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/track/dashboards/${i.id}`))),
  },
  {
    app: 'CRM contacts',
    list: '/en/app/crm/contacts',
    create: async (request, name) => {
      const [firstName, lastName] = name.split(' ');
      const body = { firstName, lastName, email: `${lastName}@smoke.example.com` };
      return { id: (await ok<{ id: string }>(request.post('/api/crm/contacts', { data: body }))).id, name };
    },
    detail: (i) => `/en/app/crm/contacts/${i.id}`,
    rename: async (request, i, name) => {
      const [firstName, lastName] = name.split(' ');
      await ok(request.patch(`/api/crm/contacts/${i.id}`, { data: { firstName, lastName } }));
    },
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/contacts/${i.id}`))),
  },
  {
    app: 'CRM companies',
    list: '/en/app/crm/companies',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/crm/companies/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/companies/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/companies/${i.id}`))),
  },
  {
    app: 'CRM deals',
    list: '/en/app/crm/deals',
    create: async (request, name) => {
      const pipelines = await ok<{ rows: Array<{ id: string; stages: Array<{ id: string }> }> }>(request.get('/api/crm/pipelines'));
      const pipeline = pipelines.rows[0];
      const body = { name, pipelineId: pipeline.id, stageId: pipeline.stages[0].id, amount: 100 };
      return { id: (await ok<{ id: string }>(request.post('/api/crm/deals', { data: body }))).id, name };
    },
    detail: (i) => `/en/app/crm/deals/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/deals/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/deals/${i.id}`))),
  },
  {
    app: 'CRM AI agent runs',
    list: '/en/app/crm/agents',
    create: async (request, name) => {
      // El agente de contactos no usa IA: necesita un contacto con datos faltantes.
      await ok(request.post('/api/crm/contacts', { data: { email: `smoke.agent${uid().replace(/\d/g, 'x')}@smoke-agent.example.com` } }));
      return { id: (await ok<{ id: string }>(request.post('/api/crm/ai/runs', { data: { agent: 'enrich_contacts', name } }))).id, name };
    },
    detail: (i) => `/en/app/crm/agents/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/ai/runs/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/ai/runs/${i.id}`))),
  },
  {
    app: 'CRM leads',
    list: '/en/app/crm/leads',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/crm/leads/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/leads/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/leads/${i.id}`))),
  },
  {
    app: 'CRM tickets',
    list: '/en/app/crm/tickets',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/crm/tickets/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/tickets/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/tickets/${i.id}`))),
  },
  {
    // El objeto mismo: su lista es /app/crm/objects y cuelga en el sidebar del CRM. id = slug (la URL).
    app: 'CRM custom objects',
    list: '/en/app/crm/objects',
    sidebar: true,
    create: async (request, name) => {
      const o = await ok<{ slug: string }>(request.post('/api/crm/objects', { data: { singular: name, plural: name } }));
      return { id: o.slug, name };
    },
    detail: (i) => `/en/app/crm/objects/${i.id}`,
    rename: async (request, i, name) => {
      const { rows } = await ok<{ rows: Array<{ id: string; slug: string }> }>(request.get('/api/crm/objects'));
      await ok(request.patch(`/api/crm/objects/${rows.find((o) => o.slug === i.id)!.id}`, { data: { plural: name } }));
    },
    remove: async (request, i) => {
      const { rows } = await ok<{ rows: Array<{ id: string; slug: string }> }>(request.get('/api/crm/objects'));
      const r = await request.delete(`/api/crm/objects/${rows.find((o) => o.slug === i.id)!.id}`);
      expect(r.status()).toBe(204);
    },
  },
  {
    app: 'CRM object records',
    list: '/en/app/crm/objects/smoke-things',
    create: async (request, name) => {
      const id = await smokeObject(request);
      return { id: (await ok<{ id: string }>(request.post(`/api/crm/objects/${id}/records`, { data: { name } }))).id, name };
    },
    detail: (i) => `/en/app/crm/objects/smoke-things/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/records/${i.id}`, { data: { name } }))),
    remove: async (request, i) => {
      const r = await request.delete(`/api/crm/records/${i.id}`);
      expect(r.status()).toBe(204);
    },
  },
  {
    app: 'CRM playbooks',
    list: '/en/app/crm/playbooks',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/crm/playbooks', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/crm/playbooks/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/playbooks/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/playbooks/${i.id}`))),
  },
  {
    app: 'CRM custom reports',
    list: '/en/app/crm/reports/custom',
    create: async (request, name) =>
      ({ id: (await ok<{ id: string }>(request.post('/api/crm/custom-reports', { data: { name, config: { source: 'deals' } } }))).id, name }),
    detail: (i) => `/en/app/crm/reports/custom/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/custom-reports/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/custom-reports/${i.id}`))),
  },
  {
    app: 'Cal event types',
    list: '/en/app/calendar/event-types',
    create: async (request, name) => {
      const body = { title: name, slug: `smoke-${uid()}`, durationMin: 30, active: true };
      return { id: (await ok<{ id: string }>(request.post('/api/calendar/event-types', { data: body }))).id, name };
    },
    detail: (i) => `/en/app/calendar/event-types/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/calendar/event-types/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/calendar/event-types/${i.id}`))),
  },
  {
    app: 'Cal meeting polls',
    list: '/en/app/calendar/polls',
    create: async (request, name) => {
      const times = [2, 3].map((d) => new Date(Date.now() + d * 86_400_000).toISOString());
      return { id: (await ok<{ id: string }>(request.post('/api/calendar/polls', { data: { title: name, durationMin: 30, times } }))).id, name };
    },
    detail: (i) => `/en/app/calendar/polls/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/calendar/polls/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/calendar/polls/${i.id}`))),
  },
  {
    app: 'Link',
    list: '/en/app/links',
    create: async (request, name) => {
      const body = { url: `https://example.com/${uid()}`, slug: `smoke-${uid()}`, title: name };
      return { id: (await ok<{ id: string }>(request.post('/api/links', { data: body }))).id, name };
    },
    detail: (i) => `/en/app/links/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/links/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/links/${i.id}`))),
  },
  {
    app: 'Chat widgets',
    list: '/en/app/chat/widgets',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/chat/widgets/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/widgets/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/widgets/${i.id}`))),
  },
  {
    // Equipos de Chat: cada uno es una bandeja colgada de Bandeja en el sidebar.
    app: 'Chat teams',
    list: '/en/app/chat/teams',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/chat/teams', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/chat/inbox?team=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/teams/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/teams/${i.id}`))),
    sidebar: true,
  },
  {
    app: 'Chat views',
    list: '/en/app/chat/views',
    create: async (request, name) =>
      ({ id: (await ok<{ id: string }>(request.post('/api/chat/views', { data: { name, filters: { status: 'all' } } }))).id, name }),
    detail: (i) => `/en/app/chat/inbox?view=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/views/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/views/${i.id}`))),
    sidebar: true,
  },
  {
    app: 'Chat companies',
    list: '/en/app/chat/companies',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/chat/companies', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/chat/companies?open=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/companies/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/companies/${i.id}`))),
  },
  {
    app: 'Chat custom reports',
    list: '/en/app/chat/reports/custom',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/chat/custom-reports', { data: { name, metric: 'conversations', group_by: 'day' } }))).id, name }),
    detail: (i) => `/en/app/chat/reports/custom?report=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/custom-reports/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/custom-reports/${i.id}`))),
  },
  {
    app: 'Chat campaigns',
    list: '/en/app/chat/campaigns',
    create: async (request, name) => {
      const w = await ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name: `Campaign widget ${uid()}` } }));
      return { id: (await ok<{ id: string }>(request.post('/api/chat/campaigns', { data: { name, widget_id: w.id } }))).id, name };
    },
    detail: (i) => `/en/app/chat/campaigns?open=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/chat/campaigns/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/chat/campaigns/${i.id}`))),
  },
  {
    app: 'Flow',
    list: '/en/app/flow',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/flow/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/flow/flows/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/flow/flows/${i.id}`))),
  },
  {
    app: 'Agents',
    list: '/en/app/agents',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/agents', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/agents/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/agents/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/agents/${i.id}`))),
  },
  {
    app: 'Lines',
    list: '/en/app/lines/list',
    create: async (request, name) => {
      const numberId = await groupsNumber(request);
      const res = await ok<{ results: Array<{ ok: boolean; chatId?: string; error?: string }> }>(
        request.post('/api/groups/create', { data: { numberId, name, phones: ['+15550009001'] } }),
      );
      expect(res.results[0].ok, res.results[0].error).toBe(true);
      return { id: res.results[0].chatId!, name };
    },
    detail: (i) => `/en/app/lines/list/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/groups/chats/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/groups/chats/${i.id}`))),
  },
  {
    app: 'CRM Documents',
    list: '/en/app/crm/documents',
    create: async (request, name) => {
      const file = { name: 'smoke.pdf', mimeType: 'application/pdf', buffer: Buffer.from(SMOKE_PDF) };
      const res = await ok<{ id: string; name: string }>(request.post('/api/crm/documents', { multipart: { file, name } }));
      return { id: res.id, name: res.name };
    },
    detail: (i) => `/en/app/crm/documents/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/documents/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/documents/${i.id}`))),
  },
  {
    app: 'CRM Videos',
    list: '/en/app/crm/videos',
    create: async (request, name) => {
      const file = { name: 'smoke.webm', mimeType: 'video/webm', buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]) };
      const res = await ok<{ id: string; title: string }>(request.post('/api/crm/videos', { multipart: { file, title: name } }));
      return { id: res.id, name: res.title };
    },
    detail: (i) => `/en/app/crm/videos/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crm/videos/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crm/videos/${i.id}`))),
  },
  {
    app: 'Rec videos',
    list: '/en/app/rec',
    create: recVideo,
    detail: (i) => `/en/app/rec/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/rec/videos/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await request.delete(`/api/rec/videos/${i.id}`)),
  },
  {
    app: 'Shop products',
    list: '/en/app/shop/products',
    create: async (request, name) =>
      ({ id: (await ok<{ product: { id: string } }>(request.post('/api/shop/products', { data: { title: name, status: 'active', variants: [{ options: [], priceCents: 1500, initialStock: 3 }] } }))).product.id, name }),
    detail: (i) => `/en/app/shop/products/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/shop/products/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/shop/products/${i.id}`))),
  },
  {
    // Un código de descuento se muestra en mayúsculas y sin espacios: el nombre del smoke se adapta.
    app: 'Shop discounts',
    list: '/en/app/shop/discounts',
    create: async (request, name) => {
      const code = name.replace(/\s+/g, '-').toUpperCase();
      return { id: (await ok<{ discount: { id: string } }>(request.post('/api/shop/discounts', { data: { code, kind: 'percent', value: 1000 } }))).discount.id, name: code };
    },
    display: (name) => name.replace(/\s+/g, '-').toUpperCase(),
    detail: (i) => `/en/app/shop/discounts/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/shop/discounts/${i.id}`, { data: { code: name.replace(/\s+/g, '-').toUpperCase() } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/shop/discounts/${i.id}`))),
  },
  {
    app: 'Crew workspaces',
    list: '/en/app/crew',
    create: async (request, name) => {
      const repo = await crewRepo(request);
      const { workspace } = await ok<{ workspace: { id: string } }>(request.post('/api/crew/workspaces', { data: { repo, name, agent: 'shell' } }));
      return { id: workspace.id, name };
    },
    detail: (i) => `/en/app/crew?w=${i.id}`,
    waitUntil: 'load',
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crew/workspaces/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crew/workspaces/${i.id}`))),
  },
  {
    app: 'Crew tasks',
    list: '/en/app/crew/tasks',
    create: async (request, name) => {
      const repo = await crewRepo(request);
      const { task } = await ok<{ task: { id: string } }>(request.post('/api/crew/tasks', { data: { repo, title: name, prompt: `Smoke task ${name}` } }));
      return { id: task.id, name };
    },
    detail: (i) => `/en/app/crew/t/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/crew/tasks/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/crew/tasks/${i.id}`))),
  },
  {
    // Las API keys viven en una sola página (no hay detalle por key): el "detalle" es la lista.
    app: 'Relay keys',
    list: '/en/app/relay/keys',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/keys', { data: { name, scopes: ['groups:write'] } }))).id, name }),
    detail: () => '/en/app/relay/keys',
    detailUrl: () => /\/app\/relay\/keys/,
    remove: async (request, i) => void (await ok(request.delete(`/api/keys/${i.id}`))),
  },
  {
    app: 'Time projects',
    list: '/en/app/time/projects',
    create: async (request, name) => ({ id: (await ok<{ project: { id: string } }>(request.post('/api/time/projects', { data: { name } }))).project.id, name }),
    detail: (i) => `/en/app/time/projects/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/time/projects/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/time/projects/${i.id}`))),
  },
  {
    app: 'Shop pages',
    list: '/en/app/shop/pages',
    create: async (request, name) => ({ id: (await ok<{ page: { id: string } }>(request.post('/api/shop/pages', { data: { title: name, body: 'Hello' } }))).page.id, name }),
    detail: (i) => `/en/app/shop/pages/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/shop/pages/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/shop/pages/${i.id}`))),
  },
  {
    app: 'Sign envelopes',
    list: '/en/app/sign',
    create: async (request, name) => ({ id: (await ok<{ envelope: { id: string } }>(request.post('/api/sign/envelopes', { data: { title: name } }))).envelope.id, name }),
    detail: (i) => `/en/app/sign/envelopes/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/sign/envelopes/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/sign/envelopes/${i.id}`))),
  },
  {
    app: 'Sign templates',
    list: '/en/app/sign/templates',
    create: async (request, name) => ({ id: (await ok<{ template: { id: string } }>(request.post('/api/sign/templates', { data: { name } }))).template.id, name }),
    detail: (i) => `/en/app/sign/templates/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/sign/templates/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/sign/templates/${i.id}`))),
  },
  {
    app: 'People surveys',
    list: '/en/app/people/reviews',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/people/surveys', { data: { question: name } }))).id, name }),
    detail: () => '/en/app/people/reviews',
    detailUrl: () => /\/app\/people\/reviews/,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/people/surveys/${i.id}`, { data: { question: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/people/surveys/${i.id}`))),
  },
  {
    app: 'People saved reports',
    list: '/en/app/people/reports',
    create: async (request, name) => ({ id: (await ok<{ report: { id: string } }>(request.post('/api/people/custom-reports', { data: { name, config: { columns: ['name'] } } }))).report.id, name }),
    detail: (i) => `/en/app/people/reports?report=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/people/custom-reports/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/people/custom-reports/${i.id}`))),
  },
  {
    app: 'Hiring jobs',
    list: '/en/app/hiring/jobs',
    create: async (request, name) => ({ id: (await ok<{ job: { id: string } }>(request.post('/api/hiring/jobs', { data: { title: name } }))).job.id, name }),
    detail: (i) => `/en/app/hiring/jobs/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/hiring/jobs/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/hiring/jobs/${i.id}`))),
  },
  {
    app: 'Hiring candidates',
    list: '/en/app/hiring/candidates',
    create: async (request, name) => {
      const jobId = await hiringJob(request);
      const res = await ok<{ candidateId: string }>(request.post('/api/hiring/applications', { data: { jobId, name, email: `smoke-${uid()}@example.com` } }));
      return { id: res.candidateId, name };
    },
    detail: (i) => `/en/app/hiring/candidates/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/hiring/candidates/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/hiring/candidates/${i.id}`))),
  },
  {
    app: 'Shop collections',
    list: '/en/app/shop/collections',
    create: async (request, name) => ({ id: (await ok<{ collection: { id: string } }>(request.post('/api/shop/collections', { data: { title: name } }))).collection.id, name }),
    detail: (i) => `/en/app/shop/collections/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/shop/collections/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/shop/collections/${i.id}`))),
  },
  {
    app: 'Rec spaces',
    list: '/en/app/rec',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ space: { id: string } }>(request.post('/api/rec/spaces', { data: { name } }))).space.id, name }),
    detail: (i) => `/en/app/rec/s/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/rec/spaces/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await request.delete(`/api/rec/spaces/${i.id}`)),
  },
  {
    app: 'Rec folders',
    list: '/en/app/rec',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ folder: { id: string } }>(request.post('/api/rec/folders', { data: { name, space: 'personal' } }))).folder.id, name }),
    detail: (i) => `/en/app/rec/f/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/rec/folders/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await request.delete(`/api/rec/folders/${i.id}`)),
  },
  {
    app: 'Design designs',
    list: '/en/app/design',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ design: { id: string } }>(request.post('/api/design/designs', { data: { name, width: 1080, height: 1080 } }))).design.id, name }),
    detail: (i) => `/en/app/design/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/design/designs/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await request.delete(`/api/design/designs/${i.id}`)),
  },
  {
    app: 'Design folders',
    list: '/en/app/design',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ folder: { id: string } }>(request.post('/api/design/folders', { data: { name } }))).folder.id, name }),
    detail: (i) => `/en/app/design?folder=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/design/folders/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await request.delete(`/api/design/folders/${i.id}`)),
  },
  {
    app: 'Lines templates',
    list: '/en/app/lines/templates',
    create: async (request, name) =>
      ({ id: (await ok<{ id: string }>(request.post('/api/groups/templates', { data: { name, members: ['+15550009002'] } }))).id, name }),
    // Abrir una plantilla es usarla (el modal con su nombre).
    detail: (i) => `/en/app/lines/templates?use=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/groups/templates/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/groups/templates/${i.id}`))),
  },
  {
    app: 'Lines saved lists',
    list: '/en/app/lines/inbox',
    // Cuelgan de "Bandeja" en el sidebar (GroupsListsBranch).
    sidebar: true,
    create: async (request, name) => {
      // La bandeja necesita un número para mostrarse.
      await groupsNumber(request);
      return { id: (await ok<{ id: string }>(request.post('/api/groups/lists', { data: { name, shared: true, filters: { kind: 'group' } } }))).id, name };
    },
    detail: (i) => `/en/app/lines/inbox?list=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/groups/lists/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/groups/lists/${i.id}`))),
  },
  {
    app: 'Lines tasks',
    list: '/en/app/lines/tasks',
    create: async (request, name) => {
      const numberId = await groupsNumber(request);
      const res = await ok<{ results: Array<{ chatId?: string }> }>(request.post('/api/groups/create', { data: { numberId, name: `Task chat ${uid()}`, phones: [] } }));
      const task = await ok<{ id: string }>(request.post('/api/groups/tasks', { data: { chatId: res.results[0].chatId, title: name } }));
      return { id: task.id, name };
    },
    detail: (i) => `/en/app/lines/tasks?open=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/groups/tasks/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/groups/tasks/${i.id}`))),
  },
  {
    // Groups: mensajes recurrentes (lista en Envíos, detalle con su editor).
    app: 'Lines recurring',
    list: '/en/app/lines/broadcasts',
    create: async (request, name) => {
      const numberId = await groupsNumber(request);
      const g = await ok<{ results: Array<{ ok: boolean; chatId?: string }> }>(
        request.post('/api/groups/create', { data: { numberId, name: `Rec ${uid()}`, phones: ['+15550009002'] } }),
      );
      const rec = await ok<{ id: string }>(
        request.post('/api/groups/recurring', { data: { name, chatIds: [g.results[0].chatId], body: 'Weekly check-in', rule: { freq: 'weekly', time: '09:00', days: [1] }, timezone: 'UTC' } }),
      );
      return { id: rec.id, name };
    },
    detail: (i) => `/en/app/lines/broadcasts/recurring/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/groups/recurring/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/groups/recurring/${i.id}`))),
  },
  {
    app: 'Robots',
    list: '/en/app/robots',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/robots', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/robots/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/robots/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/robots/${i.id}`))),
  },
  {
    app: 'Voice meetings',
    list: '/en/app/voice',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/voice/sessions', { data: { title: name } }))).id, name }),
    detail: (i) => `/en/app/voice/meetings/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/voice/sessions/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/voice/sessions/${i.id}`))),
  },
  {
    app: 'Social posts',
    list: '/en/app/social/posts',
    // Un borrador sin cuentas: el texto es lo que la lista y ⌘K muestran.
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/social/posts', { data: { text: name, action: 'draft' } }))).id, name }),
    detail: (i) => `/en/app/social/posts/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/social/posts/${i.id}`, { data: { text: name, action: 'draft' } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/social/posts/${i.id}`))),
  },
  {
    app: 'Social library',
    list: '/en/app/social/library',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/social/library', { data: { kind: 'snippet', name, body: 'Saved text' } }))).id, name }),
    detail: (i) => `/en/app/social/library?item=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/social/library/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/social/library/${i.id}`))),
  },
  {
    app: 'Voice folders',
    list: '/en/app/voice',
    create: async (request, name) => ({ id: (await ok<{ id: string }>(request.post('/api/voice/folders', { data: { name } }))).id, name }),
    detail: (i) => `/en/app/voice?folder=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/voice/folders/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/voice/folders/${i.id}`))),
  },
  {
    app: 'Voice recipes',
    list: '/en/app/voice/settings?tab=prompts',
    create: async (request, name) => ({
      id: (await ok<{ id: string }>(request.post('/api/voice/prompts', { data: { kind: 'recipe', name, prompt: 'List the risks.' } }))).id,
      name,
    }),
    detail: (i) => `/en/app/voice/settings?tab=prompts&prompt=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/voice/prompts/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/voice/prompts/${i.id}`))),
  },
  {
    // People: fichas del directorio (HR las crea antes de que la persona se sume).
    app: 'People',
    list: '/en/app/people',
    create: async (request, name) => ({ id: (await ok<{ employee: { id: string } }>(request.post('/api/people/employees', { data: { name } }))).employee.id, name }),
    detail: (i) => `/en/app/people/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/people/employees/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/people/employees/${i.id}`))),
  },
  {
    app: 'People onboarding templates',
    list: '/en/app/people/onboarding',
    create: async (request, name) => ({ id: (await ok<{ template: { id: string } }>(request.post('/api/people/templates', { data: { name, kind: 'onboarding' } }))).template.id, name }),
    detail: (i) => `/en/app/people/onboarding/templates/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/people/templates/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/people/templates/${i.id}`))),
  },
  {
    app: 'People review cycles',
    list: '/en/app/people/reviews',
    create: async (request, name) => ({ id: (await ok<{ cycle: { id: string } }>(request.post('/api/people/cycles', { data: { name } }))).cycle.id, name }),
    detail: (i) => `/en/app/people/reviews/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/people/cycles/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/people/cycles/${i.id}`))),
  },
  {
    app: 'Analytics questions',
    list: '/en/app/analytics',
    // Cuelgan de "Explorar" en el sidebar (BiBranch).
    sidebar: true,
    create: async (request, name) => {
      const { question } = await ok<{ question: { id: string } }>(
        request.post('/api/bi/questions', { data: { name, query: { kind: 'sql', sql: 'SELECT COUNT(*) AS n FROM contacts', params: [] } } }),
      );
      return { id: question.id, name };
    },
    detail: (i) => `/en/app/analytics/questions/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/bi/questions/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/bi/questions/${i.id}`))),
  },
  {
    app: 'Analytics dashboards',
    list: '/en/app/analytics',
    sidebar: true,
    create: async (request, name) => ({ id: (await ok<{ dashboard: { id: string } }>(request.post('/api/bi/dashboards', { data: { name } }))).dashboard.id, name }),
    detail: (i) => `/en/app/analytics/dashboards/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/bi/dashboards/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/bi/dashboards/${i.id}`))),
  },
  {
    app: 'Pulse insights',
    list: '/en/app/pulse/insights',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      const { insight } = await ok<{ insight: { id: string } }>(
        request.post('/api/analytics/insights', { data: { projectId, name, query: { kind: 'trends', series: [{ event: '$pageview' }] } } }),
      );
      return { id: insight.id, name };
    },
    detail: (i) => `/en/app/pulse/insights/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/insights/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/insights/${i.id}`))),
  },
  {
    app: 'Pulse dashboards',
    list: '/en/app/pulse/dashboards',
    // Cuelgan de "Dashboards" en el sidebar (AnalyticsBranch).
    sidebar: true,
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      return { id: (await ok<{ dashboard: { id: string } }>(request.post('/api/analytics/dashboards', { data: { projectId, name } }))).dashboard.id, name };
    },
    detail: (i) => `/en/app/pulse/dashboards/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/dashboards/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/dashboards/${i.id}`))),
  },
  {
    app: 'Pulse flags',
    list: '/en/app/pulse/flags',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      return { id: (await ok<{ flag: { id: string } }>(request.post('/api/analytics/flags', { data: { projectId, key, name } }))).flag.id, name };
    },
    detail: (i) => `/en/app/pulse/flags/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/flags/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/flags/${i.id}`))),
  },
  {
    app: 'Pulse surveys',
    list: '/en/app/pulse/surveys',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      return { id: (await ok<{ survey: { id: string } }>(request.post('/api/analytics/surveys', { data: { projectId, name } }))).survey.id, name };
    },
    detail: (i) => `/en/app/pulse/surveys/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/surveys/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/surveys/${i.id}`))),
  },
  {
    app: 'Pulse cohorts',
    list: '/en/app/pulse/cohorts',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      const definition = { properties: [], behavior: { event: '$pageview', days: 30, minCount: 1 } };
      return { id: (await ok<{ cohort: { id: string } }>(request.post('/api/analytics/cohorts', { data: { projectId, name, definition } }))).cohort.id, name };
    },
    detail: (i) => `/en/app/pulse/cohorts?open=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/cohorts/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/cohorts/${i.id}`))),
  },
  {
    app: 'Pulse actions',
    list: '/en/app/pulse/actions',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      return { id: (await ok<{ action: { id: string } }>(request.post('/api/analytics/actions', { data: { projectId, name, steps: [{ event: '$pageview' }] } }))).action.id, name };
    },
    detail: (i) => `/en/app/pulse/actions/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/actions/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/actions/${i.id}`))),
  },
  {
    app: 'Pulse experiments',
    list: '/en/app/pulse/experiments',
    create: async (request, name) => {
      const projectId = await analyticsProject(request);
      const key = `exp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 90);
      const { flag } = await ok<{ flag: { id: string } }>(
        request.post('/api/analytics/flags', { data: { projectId, key, active: false, variants: [{ key: 'control', rollout: 50 }, { key: 'test', rollout: 50 }] } }),
      );
      const { experiment } = await ok<{ experiment: { id: string } }>(
        request.post('/api/analytics/experiments', { data: { projectId, name, flagId: flag.id, metrics: [{ event: '$pageview' }] } }),
      );
      return { id: experiment.id, name };
    },
    detail: (i) => `/en/app/pulse/experiments/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/experiments/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/experiments/${i.id}`))),
  },
  {
    app: 'Pulse projects',
    list: '/en/app/pulse/projects',
    create: async (request, name) => {
      await analyticsProject(request);
      return { id: (await ok<{ project: { id: string } }>(request.post('/api/analytics/projects', { data: { name } }))).project.id, name };
    },
    detail: (i) => `/en/app/pulse/settings?project=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/analytics/projects/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/analytics/projects/${i.id}`))),
  },
  {
    app: 'Books contacts',
    list: '/en/app/books/contacts',
    create: async (request, name) => ({ id: (await ok<{ contact: { id: string } }>(request.post('/api/books/contacts', { data: { name, syncCrm: false } }))).contact.id, name }),
    detail: (i) => `/en/app/books/contacts/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/contacts/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/contacts/${i.id}`))),
  },
  {
    app: 'Books items',
    list: '/en/app/books/items',
    create: async (request, name) => ({ id: (await ok<{ item: { id: string } }>(request.post('/api/books/items', { data: { name, price: 1500 } }))).item.id, name }),
    detail: (i) => `/en/app/books/items/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/items/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/items/${i.id}`))),
  },
  {
    // Factura borrador: lo que la lista y ⌘K muestran es su referencia (se renombra y se borra mientras es borrador).
    app: 'Books invoices',
    list: '/en/app/books/invoices',
    create: async (request, name) => ({
      id: (await ok<{ doc: { id: string } }>(request.post('/api/books/documents', { data: { docType: 'invoice', reference: name, lines: [{ description: 'Smoke line', unitPrice: 1000 }] } }))).doc.id,
      name,
    }),
    detail: (i) => `/en/app/books/invoices/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/documents/${i.id}`, { data: { reference: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/documents/${i.id}`))),
  },
  {
    app: 'Books bank accounts',
    list: '/en/app/books/banking',
    create: async (request, name) => ({ id: (await ok<{ account: { id: string } }>(request.post('/api/books/bank-accounts', { data: { name } }))).account.id, name }),
    detail: (i) => `/en/app/books/banking/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/bank-accounts/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/bank-accounts/${i.id}`))),
  },
  {
    app: 'Books recurring',
    list: '/en/app/books/recurring',
    create: async (request, name) => {
      const { contact } = await ok<{ contact: { id: string } }>(request.post('/api/books/contacts', { data: { name: `Smoke customer ${uid()}` } }));
      const { recurring } = await ok<{ recurring: { id: string } }>(
        request.post('/api/books/recurring', { data: { name, contactId: contact.id, frequency: 'monthly', nextDate: '2099-01-01', template: { lines: [{ description: 'Plan', unitPrice: 1000 }] } } }),
      );
      return { id: recurring.id, name };
    },
    detail: (i) => `/en/app/books/recurring/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/recurring/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/recurring/${i.id}`))),
  },
  {
    app: 'Books quotes',
    list: '/en/app/books/quotes',
    create: async (request, name) => ({ id: (await ok<{ quote: { id: string } }>(request.post('/api/books/quotes', { data: { title: name, lines: [{ description: 'Smoke line', unitPrice: 1000 }] } }))).quote.id, name }),
    detail: (i) => `/en/app/books/quotes/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/quotes/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/quotes/${i.id}`))),
  },
  {
    app: 'Books fixed assets',
    list: '/en/app/books/fixed-assets',
    create: async (request, name) => ({ id: (await ok<{ asset: { id: string } }>(request.post('/api/books/assets', { data: { name, cost: 100000, method: 'straight_line', lifeMonths: 36 } }))).asset.id, name }),
    detail: (i) => `/en/app/books/fixed-assets/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/assets/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/assets/${i.id}`))),
  },
  {
    app: 'Books budgets',
    list: '/en/app/books/budgets',
    create: async (request, name) => ({ id: (await ok<{ budget: { id: string } }>(request.post('/api/books/budgets', { data: { name, startMonth: '2026-01', months: 12 } }))).budget.id, name }),
    detail: (i) => `/en/app/books/budgets/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/books/budgets/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/books/budgets/${i.id}`))),
  },  {
    // Forms: un formulario desde una plantilla; el detalle es el builder (el nombre va en un input).
    app: 'Forms',
    list: '/en/app/forms',
    create: async (request, name) => ({ id: (await ok<{ form: { id: string } }>(request.post('/api/forms', { data: { name, template: 'contact' } }))).form.id, name }),
    detail: (i) => `/en/app/forms/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/forms/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/forms/${i.id}`))),
  },
  {
    // Send: un documento con un PDF de una página, subido como lo hace el navegador.
    app: 'Send documents',
    list: '/en/app/send',
    create: async (request, name) => {
      const doc = await PDFDocument.create();
      doc.addPage([612, 792]);
      const bytes = Buffer.from(await doc.save());
      const { document, version } = await ok<{ document: { id: string }; version: { id: string } }>(request.post('/api/send/documents', { data: { title: name, file: { name: 'smoke.pdf', mime: 'application/pdf', size: bytes.length } } }));
      await ok(request.put(`/api/send/versions/${version.id}/parts/0`, { data: bytes, headers: { 'content-type': 'application/octet-stream' } }));
      await ok(request.post(`/api/send/versions/${version.id}/complete`, { data: {} }));
      await ok(request.post(`/api/send/versions/${version.id}/process`));
      return { id: document.id, name };
    },
    detail: (i) => `/en/app/send/documents/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/send/documents/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/send/documents/${i.id}`))),
  },
  {
    app: 'Send spaces',
    list: '/en/app/send/spaces',
    create: async (request, name) => ({ id: (await ok<{ space: { id: string } }>(request.post('/api/send/spaces', { data: { title: name } }))).space.id, name }),
    detail: (i) => `/en/app/send/spaces/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/send/spaces/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/send/spaces/${i.id}`))),
  },
  {
    // Inbox: carpetas propias (también en el sidebar, debajo de Bandeja).
    app: 'Inbox folders',
    list: '/en/app/inbox/settings',
    create: async (request, name) => ({ id: (await ok<{ folder: { id: string } }>(request.post('/api/inbox/folders', { data: { name } }))).folder.id, name }),
    detail: (i) => `/en/app/inbox/f/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/inbox/folders/${i.id}`, { data: { name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/inbox/folders/${i.id}`))),
    sidebar: true,
  },
  {
    // Inbox: un chat de WhatsApp nuevo (proveedor falso, GROUPS_FAKE=1) con el nombre del smoke.
    app: 'Inbox chats',
    list: '/en/app/inbox',
    create: async (request, name) => {
      await ok(request.post('/api/inbox/whatsapp', waLinkIp()));
      // El proveedor falso queda vinculado a los 1,5 s; el GET guarda el estado.
      await expect.poll(async () => ((await ok<{ state: { status: string } }>(request.get('/api/inbox/whatsapp'))).state.status), { timeout: 10_000 }).toBe('connected');
      const phone = `5491${Math.floor(1e9 + Math.random() * 8e9)}`;
      const { thread } = await ok<{ thread: { id: string } }>(request.post('/api/inbox/compose', { data: { channel: 'whatsapp', to: phone } }));
      await ok(request.patch(`/api/inbox/threads/${thread.id}`, { data: { title: name } }));
      return { id: thread.id, name };
    },
    detail: (i) => `/en/app/inbox?t=${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/inbox/threads/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/inbox/threads/${i.id}`))),
  },
  {
    // Calls: una llamada grabada por el bot simulado (CALLS_BOT_FAKE), con transcripción y análisis.
    app: 'Calls',
    list: '/en/app/calls',
    create: async (request, name) => ({ id: (await ok<{ call: { id: string } }>(request.post('/api/calls/calls', { data: { meetingUrl: 'https://meet.google.com/abc-defg-hij', title: name } }))).call.id, name }),
    detail: (i) => `/en/app/calls/call/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/calls/calls/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/calls/calls/${i.id}`))),
  },
  {
    // Fleet: una sesión de agente que entra por el hook (token de ingesta): el primer prompt es su nombre.
    app: 'Fleet',
    list: '/en/app/fleet',
    create: async (request, name) => {
      const token = await fleetToken(request);
      const headers = { authorization: `Bearer ${token}` };
      const session = `smoke-${uid()}`;
      const { session: id } = await ok<{ session: string }>(request.post('/api/fleet/ingest', { headers, data: { event: 'UserPromptSubmit', session, project: 'smoke', text: name } }));
      await ok(request.post('/api/fleet/ingest', { headers, data: { event: 'Stop', session, text: 'ok' } }));
      return { id, name };
    },
    detail: (i) => `/en/app/fleet/chats/${i.id}`,
    rename: async (request, i, name) => void (await ok(request.patch(`/api/fleet/sessions/${i.id}`, { data: { title: name } }))),
    remove: async (request, i) => void (await ok(request.delete(`/api/fleet/sessions/${i.id}`))),
  },
];

/** Token de ingesta de Fleet compartido por las sesiones del smoke. */
let fleetIngestToken: string | null = null;
async function fleetToken(request: APIRequestContext): Promise<string> {
  if (!fleetIngestToken) fleetIngestToken = (await ok<{ token: string }>(request.post('/api/fleet/tokens', { data: { label: `smoke ${uid()}` } }))).token;
  return fleetIngestToken;
}

/**
 * Errores de JS, de consola y respuestas 5xx mientras corre el test. Fuera: el aviso de Chromium (desde el de
 * Playwright 1.66) cuando una librería registra `unload`, que ya no corre (Excalidraw en Board lo hace): no es un error
 * nuestro ni cambia nada en la página.
 */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/favicon|Failed to load resource|Permissions policy violation: unload is not allowed/i.test(msg.text())) errors.push(`console: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** El contenido de la página (sin el sidebar del shell). */
const content = (page: Page) => page.locator('main.app-content');
const sideBranch = (page: Page) => page.locator('#side-branch');
/** Nombres únicos de dos palabras (los contactos los parten en nombre y apellido). */
const freshName = () => `Smoke ${uid()}${uid()}`;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

for (const c of APPS) {
  test.describe(`smoke ${c.app}`, () => {
    test('crear: aparece en la lista', async ({ page, request }) => {
      const errors = watchErrors(page);
      const item = await c.create(request, freshName());
      await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
      await expect(content(page).getByText(item.name).first()).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    });

    if (c.sidebar) {
      test('sidebar: lo lista y marca el abierto', async ({ page, request }) => {
        const item = await c.create(request, freshName());
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        const link = sideBranch(page).getByRole('link', { name: item.name });
        await expect(link).toBeVisible();
        await page.goto(c.detail(item), { waitUntil: c.waitUntil ?? 'networkidle' });
        await expect(sideBranch(page).getByRole('link', { name: item.name })).toHaveAttribute('aria-current', 'page');
      });
    }

    test('⌘K: lo encuentra y lo abre', async ({ page, request }) => {
      const item = await c.create(request, freshName());
      await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
      await page.keyboard.press('ControlOrMeta+k');
      const dialog = page.getByRole('dialog', { name: 'Search' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('combobox').fill(item.name);
      const option = dialog.getByRole('option', { name: new RegExp(item.name) });
      await expect(option.first()).toBeVisible();
      await option.first().click();
      await expect(page).toHaveURL(c.detailUrl ? c.detailUrl(item) : new RegExp(item.id));
    });

    test('detalle: abre sin errores', async ({ page, request }) => {
      const errors = watchErrors(page);
      const item = await c.create(request, freshName());
      const res = await page.goto(c.detail(item), { waitUntil: c.waitUntil ?? 'networkidle' });
      expect(res?.status()).toBeLessThan(400);
      // Sin error boundary: el nombre del ítem está en la página.
      await expect
        .poll(async () => page.evaluate((name) => {
          const main = document.querySelector('main.app-content');
          if (!main) return false;
          const inputs = Array.from(main.querySelectorAll('input, textarea')) as Array<HTMLInputElement>;
          return (main.textContent ?? '').includes(name) || inputs.some((el) => el.value.includes(name));
        }, item.name))
        .toBe(true);
      await expect(content(page).getByRole('alert').filter({ hasText: /something went wrong|error/i })).toHaveCount(0);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    if (c.rename) {
      test('renombrar: la lista (y el sidebar) muestran el nombre nuevo', async ({ page, request }) => {
        const item = await c.create(request, freshName());
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        await expect(content(page).getByText(item.name).first()).toBeVisible();
        const typed = freshName();
        await c.rename!(request, item, typed);
        const renamed = c.display ? c.display(typed) : typed;
        // Navegar dentro de la app (detalle y vuelta) no deja la lista vieja en caché.
        // Abrir y salir sin tocar nada no pregunta por cambios sin guardar.
        const prompts: string[] = [];
        page.on('dialog', (d) => {
          prompts.push(d.type());
          void d.accept();
        });
        await page.goto(c.detail(item), { waitUntil: c.waitUntil ?? 'networkidle' });
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        expect(prompts, 'diálogo al salir del detalle sin cambios').toEqual([]);
        await expect(content(page).getByText(renamed).first()).toBeVisible();
        await expect(content(page).getByText(item.name)).toHaveCount(0);
        if (c.sidebar) {
          await expect(sideBranch(page).getByRole('link', { name: renamed })).toBeVisible();
          await expect(sideBranch(page).getByRole('link', { name: item.name })).toHaveCount(0);
        }
      });
    }

    if (c.remove) {
      test('borrar: sale de la lista (y del sidebar)', async ({ page, request }) => {
        const item = await c.create(request, freshName());
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        await expect(content(page).getByText(item.name).first()).toBeVisible();
        await c.remove!(request, item);
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        await expect(content(page).getByText(item.name)).toHaveCount(0);
        if (c.sidebar) await expect(sideBranch(page).getByRole('link', { name: item.name })).toHaveCount(0);
      });
    }

    for (const theme of ['light', 'dark'] as const) {
      test(`lista en tema ${theme} sin errores`, async ({ page, context, baseURL }) => {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const errors = watchErrors(page);
        await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(content(page)).not.toBeEmpty();
        expect(errors, errors.join('\n')).toEqual([]);
      });
    }

    test('390px: la lista no scrollea en horizontal', async ({ page, request }) => {
      await c.create(request, freshName());
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(c.list, { waitUntil: c.waitUntil ?? 'networkidle' });
      const { scroll, inner } = await page.evaluate(() => ({
        scroll: document.scrollingElement!.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
    });
  });
}

// Ajustes › Workspace › Apps: cada app disponible (Inbox también) tiene su interruptor, su acceso y su estrella.
test.describe('smoke apps del workspace', () => {
  test('lista todas las apps con interruptor, en claro y oscuro y a 390px sin scroll horizontal', async ({ page, context, baseURL }) => {
    const errors = watchErrors(page);
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await page.goto('/en/app/settings/apps', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('workspace-apps')).toBeVisible();
      for (const app of ['crm', 'track', 'docs', 'notes', 'rec', 'inbox']) {
        await expect(page.getByTestId(`ws-app-switch-${app}`)).toBeVisible();
        await expect(page.getByTestId(`ws-app-mode-${app}`)).toBeVisible();
        await expect(page.getByTestId(`ws-app-star-${app}`)).toBeVisible();
      }
      // Inbox se configura como las demás: interruptor, acceso y excepciones.
      await expect(page.getByTestId('ws-app-edit-inbox')).toBeVisible();
      await expect(page.getByTestId('ws-app-chat')).toHaveCount(0);
    }
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/en/app/settings/apps', { waitUntil: 'networkidle' });
    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// El inicio de la plataforma (/app): las apps, en los dos temas y en el teléfono.
test.describe('smoke inicio', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`inicio en tema ${theme} sin errores`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      const errors = watchErrors(page);
      await page.goto('/en/app', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('home-featured')).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }

  test('390px: el inicio no scrollea en horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app', { waitUntil: 'networkidle' });
    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
    expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
  });
});

// Apps en construcción (ahora ninguna): todavía no crean nada, pero el shell
// cumple lo común: estado vacío claro, ítem activo en el sidebar, ⌘K las abre,
// claro y oscuro sin errores y 390px sin scroll horizontal.
for (const app of [] as Array<{ key: string; name: string }>) {
  test.describe(`smoke ${app.name} (en construcción)`, () => {
    const list = `/en/app/${app.key}`;

    test('estado vacío claro y el ítem marcado en el sidebar', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(list, { waitUntil: 'networkidle' });
      await expect(content(page).getByRole('heading', { name: `Coming soon: we are building ${app.name}` })).toBeVisible();
      await expect(content(page).getByRole('link', { name: 'Propose an idea' })).toHaveAttribute('href', `/en/feedback-board/new?product=${app.key}`);
      await expect(page.locator('.side-line [aria-current="page"]')).toHaveAttribute('href', new RegExp(`${list}$`));
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('⌘K la encuentra y la abre', async ({ page }) => {
      await page.goto('/en/app', { waitUntil: 'networkidle' });
      await page.keyboard.press('ControlOrMeta+k');
      const dialog = page.getByRole('dialog', { name: 'Search' });
      await dialog.getByRole('combobox').fill(app.name);
      const option = dialog.getByRole('option', { name: new RegExp(`Open ${app.name}`) });
      await expect(option.first()).toBeVisible();
      await option.first().click();
      await expect(page).toHaveURL(new RegExp(`${list}$`));
    });

    test('el switcher la lista', async ({ page }) => {
      await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
      await page.locator('.band-product').click();
      const item = page.getByRole('menuitem', { name: new RegExp(`^${app.name}`) });
      // Marca discreta de app en construcción, también en el sidebar del inicio.
      await expect(item.locator('.app-soon-tag')).toHaveText('soon');
      await item.click();
      await expect(page).toHaveURL(new RegExp(`${list}$`));
    });

    test('el sidebar del inicio la marca como pronto', async ({ page }) => {
      await page.goto('/en/app', { waitUntil: 'networkidle' });
      await expect(page.locator('.side-line').getByRole('link', { name: new RegExp(`^${app.name}`) }).locator('.app-soon-tag')).toHaveText('soon');
    });

    test('ajustes abren sin errores', async ({ page }) => {
      const errors = watchErrors(page);
      const res = await page.goto(`${list}/settings`, { waitUntil: 'networkidle' });
      expect(res?.status()).toBeLessThan(400);
      await expect(content(page).getByRole('heading', { level: 1 })).toContainText(app.name);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    for (const theme of ['light', 'dark'] as const) {
      test(`tema ${theme} sin errores`, async ({ page, context, baseURL }) => {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const errors = watchErrors(page);
        await page.goto(list, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByTestId('app-soon')).toBeVisible();
        expect(errors, errors.join('\n')).toEqual([]);
      });
    }

    test('390px: sin scroll horizontal', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(list, { waitUntil: 'networkidle' });
      const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
      expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
    });
  });
}

// En DEMO_MODE toda request es el mismo usuario demo (con datos de seed) y no
// hay forma barata de entrar como una persona nueva sin ítems.
test.fixme('estado vacío con un usuario nuevo', () => {});
