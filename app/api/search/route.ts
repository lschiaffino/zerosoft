import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { searchMeetings } from '@/lib/crm-meetings-index';
import { searchCrmCalls } from '@/lib/crm-calls-index';
import { appFromPath, userCanUseApp } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { searchAll, searchTasks } from '@/lib/crm';
import { searchDocPagesContent, searchSharedDocPages } from '@/lib/docs';
import { docsHidden } from '@/lib/docs-guard';
import { listTeamspaces } from '@/lib/docs-access';
import { listLinks, toLinkDto } from '@/lib/links';
import { viewerOf } from '@/lib/link-folders';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { noteOwner, searchNotesForPalette } from '@/lib/notes';
import { searchNoteTemplates, searchSavedSearches } from '@/lib/notes-library';
import notesEn from '@/messages/en/notes.json';
import notesEs from '@/messages/es/notes.json';
import notesPt from '@/messages/pt/notes.json';

const NOTES_TEMPLATE_META = {
  en: notesEn.templates.cmdkMeta,
  es: notesEs.templates.cmdkMeta,
  pt: notesPt.templates.cmdkMeta,
};
import { searchApps } from '@/lib/app-search';
import { searchRuns, sessionRunViewer } from '@/lib/crm-ai-agents';
import { searchLeads } from '@/lib/crm-leads';
import { searchTickets } from '@/lib/crm-tickets';
import { listObjects, searchRecords } from '@/lib/crm-objects';
import { searchCustomReports } from '@/lib/crm-custom-reports';
import { searchDashboards } from '@/lib/crm-dashboards';
import { sessionViewer } from '@/lib/crm-dashboards-session';
import { searchMedia } from '@/lib/crm-media';
import { searchRec } from '@/lib/rec';
import { searchDesigns } from '@/lib/design';
import { designActorOf } from '@/lib/design-http';
import { searchShop } from '@/lib/shop';
import { searchHiring } from '@/lib/hiring/candidates';
import { actorOf as hiringActorOf } from '@/lib/hiring/http';
import { searchPeopleForPalette } from '@/lib/people';
import { searchBooks } from '@/lib/books-search';
import { searchSign } from '@/lib/sign/core';
import { signActorOf } from '@/lib/sign/http';
import { searchForms } from '@/lib/forms/search';
import { searchSend } from '@/lib/send/search';
import { sendActorOf } from '@/lib/send/actor';
import { searchInbox } from '@/lib/inbox/search';
import { searchCalls } from '@/lib/calls/search';
import { callsActorOf } from '@/lib/calls/actor';
import { searchSessions as searchFleet } from '@/lib/fleet/sessions';
import { fleetActorOf } from '@/lib/fleet/api';
import { searchTime } from '@/lib/time/core';
import { searchTasks as searchCrewTasks } from '@/lib/crew/core';
import { searchWorkspaces as searchCrewWorkspaces } from '@/lib/crew/workspaces';
import { crewActorOf } from '@/lib/crew/http';
import { relayActorOf, searchRelay } from '@/lib/relay/core';
import { timeActorOf } from '@/lib/time/http';
import { actorOf as formsActorOf } from '@/lib/forms/http';
import { actorOf } from '@/lib/rec-http';
import { searchPlanning } from '@/lib/track-planning-search';
import { listConversations } from '@/lib/assistant/store';
import { noStore } from '@/lib/no-store';
import { searchSettingsFor } from '@/lib/settings-search-server';
import { crumbText, settingHref } from '@/lib/settings-search';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface SearchResultItem {
  id: string;
  group: string;
  label: string;
  meta: string;
  href: string;
}

export interface SearchResponse {
  q: string;
  items: SearchResultItem[];
}

async function getPrivate(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const q = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  if (!q) return NextResponse.json<SearchResponse>({ q, items: [] });

  const scope = await sessionScope(user);
  // Reuniones del CRM (también las que no tienen registro asociado), con las reglas de la página de Reuniones.
  const meetingsP = sessionChatReader(user, req.nextUrl.searchParams.get('locale'))
    .then((chatReader) => searchMeetings(q, { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone: 'UTC' }))
    .catch(() => []);
  // Llamadas del CRM (de cualquier canal), con las reglas de la página de Llamadas.
  const crmCallsP = sessionChatReader(user, req.nextUrl.searchParams.get('locale'))
    .then((chatReader) => searchCrmCalls(q, { workspaceId: user.id, personId: realUserId(user), ownerScope: scope, chatReader, timeZone: 'UTC' }))
    .catch(() => []);
  const [crm, links, docs, tasks, notes, apps, aiRuns, leads, tickets, records, objects, reports, media, planning, rec, designs, shop, hiring, people, books, sign, forms, send, inbox, calls, fleet, time, crew, relay] = await Promise.all([
    searchAll(user.id, q, scope),
    // Links: con el acceso por carpeta de la persona, como la lista.
    listLinks(user.id, { q, pageSize: 8, archived: 'all', viewer: viewerOf(user) }),
    // Docs: título y texto de los bloques (el fragmento va como meta).
    // Propias y, para un invitado, las compartidas desde otros workspaces.
    Promise.all([searchDocPagesContent(user.id, q, 10, await docsHidden(user)), searchSharedDocPages(user, q, 5)]).then(([own, shared]) => {
      const seen = new Set(own.map((h) => h.id));
      return [...own, ...shared.filter((h) => !seen.has(h.id))];
    }),
    // Tareas de chats de Lines que la persona no ve: no se encuentran por su texto y salen sin él.
    sessionChatReader(user, req.nextUrl.searchParams.get('locale')).then((reader) => searchTasks(user.id, q, scope, reader)),
    // Notas: solo las de la persona logueada (son privadas aunque el workspace sea compartido).
    searchNotesForPalette(user, q),
    // Pizarras, Track, Cal, widgets, Flow, Agents y Robots: por nombre.
    searchApps(user, q, undefined, req.nextUrl.searchParams.get('locale') ?? 'en'),
    // Corridas de los agentes de IA del CRM, por nombre.
    sessionRunViewer(user).then((v) => searchRuns(user.id, q, 5, v)),
    // CRM: leads (nombre, contacto, empresa) y registros de objetos propios (propiedad primaria).
    searchLeads(user.id, q, scope, 8),
    // CRM: tickets (nombre, contacto, empresa), con la visibilidad por owner y equipos.
    searchTickets(user.id, q, scope, 8),
    searchRecords(user.id, q, scope, 8),
    listObjects(user.id),
    // Reportes propios del CRM, por nombre.
    searchCustomReports(user.id, q),
    // CRM: documentos con seguimiento y videos 1:1, por nombre.
    searchMedia(user.id, q).catch(() => []),
    // Track: plans, initiatives y dashboards por nombre.
    searchPlanning({ teamId: user.team?.id ?? null, ownerId: user.id }, user.actingUser?.id ?? user.id, q).catch(() => []),
    // Rec: videos y carpetas, con el alcance de la biblioteca (míos y del workspace).
    searchRec(actorOf(user), q).catch(() => []),
    // Design: diseños (nombre y texto) y carpetas propias, con el alcance de la lista.
    searchDesigns(designActorOf(user), q).catch(() => []),
    // Shop: productos, pedidos, colecciones, descuentos y clientes (solo con la app).
    userCanUseApp(user, 'shop') ? searchShop(user.id, q).catch(() => []) : Promise.resolve([]),
    // Hiring: puestos y solo los candidatos que la persona ve (equipo del puesto o admin).
    userCanUseApp(user, 'hiring') && user.role !== 'guest' ? searchHiring(hiringActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // People: nombre, puesto y área (nada sensible), plantillas (HR) y ciclos visibles (solo con la app).
    userCanUseApp(user, 'people') ? searchPeopleForPalette(user.id, (user.actingUser ?? user).id, user.role, q).catch(() => []) : Promise.resolve([]),
    // Books: comprobantes, contactos, ítems, bancos y recurrentes (con la app y según el rol de Books).
    userCanUseApp(user, 'books') ? searchBooks(user, q).catch(() => []) : Promise.resolve([]),
    // Sign: sobres que la persona ve (los suyos, los que la esperan; un admin, todos) y plantillas.
    userCanUseApp(user, 'sign') && user.role !== 'guest' ? searchSign(signActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Forms: formularios por nombre, solo los que la persona ve (con la app, nunca guest).
    userCanUseApp(user, 'forms') && user.role !== 'guest' ? searchForms(formsActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Send: documentos y espacios por título, solo los que la persona ve.
    userCanUseApp(user, 'send') && user.role !== 'guest' ? searchSend(sendActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Inbox: chats y correos de la persona (los suyos, nunca de otra persona del workspace).
    // Con un token (MCP, API, asistente) no se lee la bandeja personal, como en /api/inbox; apagada en el workspace, tampoco.
    delegatedIdentity() || !userCanUseApp(user, 'inbox') ? Promise.resolve([]) : searchInbox(user.actingUser?.id ?? user.id, q).catch(() => []),
    // Calls: llamadas por título o por lo que se dijo, solo las que la persona ve.
    userCanUseApp(user, 'calls') && user.role !== 'guest' ? searchCalls(callsActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Fleet: sesiones de agentes de la persona por título, proyecto o rama.
    userCanUseApp(user, 'fleet') && user.role !== 'guest' ? searchFleet(fleetActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Time: proyectos por nombre, código o cliente (todos los miembros los ven).
    userCanUseApp(user, 'time') && user.role !== 'guest' ? searchTime(timeActorOf(user), q).catch(() => []) : Promise.resolve([]),
    // Crew: tus workspaces y tus tareas (y las compartidas que podés ver), por nombre, título, repo, rama, pedido o #PR.
    userCanUseApp(user, 'crew') && user.role !== 'guest'
      ? Promise.all([searchCrewWorkspaces(crewActorOf(user), q).catch(() => []), searchCrewTasks(crewActorOf(user), q).catch(() => [])]).then(([w, t]) => [...w, ...t].slice(0, 10))
      : Promise.resolve([]),
    // Relay: API keys por nombre y webhooks de WhatsApp por URL, solo para dueños y admins (quienes los manejan).
    (() => {
      const relayActor = userCanUseApp(user, 'relay') ? relayActorOf(user) : null;
      return relayActor ? searchRelay(relayActor, q).catch(() => []) : Promise.resolve([]);
    })(),
  ]);

  const items: SearchResultItem[] = [];

  for (const c of crm.contacts) {
    items.push({
      id: c.id,
      group: 'contacts',
      label: `${c.first_name} ${c.last_name}`.trim() || c.email,
      meta: c.email,
      href: `/app/crm/contacts/${c.id}`,
    });
  }

  for (const c of crm.companies) {
    items.push({
      id: c.id,
      group: 'companies',
      label: c.name,
      meta: c.domain ?? '',
      href: `/app/crm/companies/${c.id}`,
    });
  }

  for (const d of crm.deals) {
    items.push({
      id: d.id,
      group: 'deals',
      label: d.name,
      meta: `${d.currency} ${d.amount}`,
      href: `/app/crm/deals/${d.id}`,
    });
  }

  for (const l of leads) {
    items.push({
      id: l.id,
      group: 'leads',
      label: l.name,
      meta: [l.stage_name, l.contact_name ?? l.company_name].filter(Boolean).join(' · '),
      href: `/app/crm/leads/${l.id}`,
    });
  }

  for (const tk of tickets) {
    items.push({
      id: tk.id,
      group: 'tickets',
      label: tk.name,
      meta: [tk.stage_name, tk.contact_name ?? tk.company_name].filter(Boolean).join(' · '),
      href: `/app/crm/tickets/${tk.id}`,
    });
  }

  // Los objetos propios mismos (por nombre), para ir directo a su lista.
  const ql = q.toLowerCase();
  for (const o of objects.filter((x) => x.plural.toLowerCase().includes(ql) || x.singular.toLowerCase().includes(ql)).slice(0, 5)) {
    items.push({ id: o.id, group: 'records', label: o.plural, meta: '', href: `/app/crm/objects/${o.slug}` });
  }

  for (const r of records) {
    items.push({
      id: r.id,
      group: 'records',
      label: r.name,
      meta: r.singular,
      href: `/app/crm/objects/${r.slug}/${r.id}`,
    });
  }

  for (const m of media) {
    items.push({
      id: m.id,
      group: m.kind === 'document' ? 'crmDocuments' : 'crmVideos',
      label: m.label,
      meta: '',
      href: m.kind === 'document' ? `/app/crm/documents/${m.id}` : `/app/crm/videos/${m.id}`,
    });
  }

  for (const r of rec) {
    items.push({
      id: r.id,
      group: r.kind === 'video' ? 'recVideos' : 'recFolders',
      label: r.label,
      meta: r.meta,
      href: r.kind === 'video' ? `/app/rec/${r.id}` : r.kind === 'space' ? `/app/rec/s/${r.id}` : `/app/rec/f/${r.id}`,
    });
  }

  for (const d of designs) {
    items.push({
      id: d.id,
      group: d.kind === 'design' ? 'designs' : 'designFolders',
      label: d.label,
      meta: d.meta,
      href: d.kind === 'design' ? `/app/design/${d.id}` : `/app/design?folder=${encodeURIComponent(d.id)}`,
    });
  }

  const SHOP_GROUP = { product: 'shopProducts', order: 'shopOrders', collection: 'shopCollections', discount: 'shopDiscounts', customer: 'shopCustomers', page: 'shopPages', 'purchase-order': 'shopPurchaseOrders' } as const;
  const SHOP_PATH = { product: 'products', order: 'orders', collection: 'collections', discount: 'discounts', customer: 'customers', page: 'pages', 'purchase-order': 'purchase-orders' } as const;
  for (const s of shop) {
    items.push({ id: `${s.kind}:${s.id}`, group: SHOP_GROUP[s.kind], label: s.label, meta: s.meta, href: s.kind === 'purchase-order' ? '/app/shop/purchase-orders' : `/app/shop/${SHOP_PATH[s.kind]}/${s.id}` });
  }

  for (const h of hiring) {
    items.push({ id: `hiring-${h.kind}:${h.id}`, group: h.kind === 'job' ? 'hiringJobs' : 'hiringCandidates', label: h.label, meta: h.meta, href: h.href });
  }
  for (const b of books) items.push({ id: b.id, group: b.group, label: b.label, meta: b.meta, href: b.href });
  for (const f of forms) items.push({ id: `forms:${f.id}`, group: 'forms', label: f.label, meta: f.meta, href: f.href });
  for (const f of send) items.push({ id: `send:${f.id}`, group: 'send', label: f.label, meta: f.meta, href: f.href });
  for (const f of inbox) items.push({ id: `inbox:${f.id}`, group: 'inbox', label: f.label, meta: f.meta, href: f.href });
  for (const c of calls) items.push({ id: `calls:${c.id}`, group: 'calls', label: c.label, meta: c.meta, href: c.href });
  for (const f of fleet) items.push({ id: `fleet:${f.id}`, group: 'fleet', label: f.label, meta: f.meta, href: f.href });
  for (const f of time) items.push({ id: `time:${f.id}`, group: 'timeProjects', label: f.label, meta: f.meta, href: f.href });
  for (const f of crew) items.push({ id: `crew:${f.id}`, group: 'crew', label: f.label, meta: f.meta, href: f.href });
  for (const f of relay) items.push({ id: `relay:${f.id}`, group: 'relay', label: f.label, meta: f.meta, href: f.href });

  const PEOPLE_GROUP = { person: 'people', template: 'peopleTemplates', cycle: 'peopleCycles', survey: 'peopleSurveys', report: 'peopleReports' } as const;
  const PEOPLE_HREF = { person: (id: string) => `/app/people/${id}`, template: (id: string) => `/app/people/onboarding/templates/${id}`, cycle: (id: string) => `/app/people/reviews/${id}`, survey: () => '/app/people/reviews#surveys', report: (id: string) => `/app/people/reports?report=${id}` } as const;
  for (const p of people) {
    items.push({ id: `${p.kind}:${p.id}`, group: PEOPLE_GROUP[p.kind], label: p.label, meta: p.meta, href: PEOPLE_HREF[p.kind](p.id) });
  }

  for (const x of sign) {
    items.push({ id: `sign-${x.kind}:${x.id}`, group: x.kind === 'envelope' ? 'signEnvelopes' : 'signTemplates', label: x.label, meta: x.meta, href: x.href });
  }

  for (const l of links.links) {
    const dto = toLinkDto(l);
    items.push({
      id: dto.id,
      group: 'links',
      label: dto.title || dto.slug,
      meta: `${dto.short_url} → ${dto.url}`,
      href: `/app/links/${dto.id}`,
    });
  }

  for (const p of docs) {
    items.push({
      id: p.row_id ? `${p.id}:${p.row_id}` : p.id,
      group: 'docs',
      label: p.title || 'Untitled',
      meta: p.snippet ?? (p.verified === 'verified' ? '✓' : ''),
      // Fila de una base: abre la fila como página.
      href: p.row_id ? `/app/docs/${p.id}?row=${encodeURIComponent(p.row_id)}` : `/app/docs/${p.id}`,
    });
  }

  // Teamspaces de Docs que la persona ve, por nombre: van a sus ajustes.
  for (const ts of (await listTeamspaces(user.id, user.actingUser?.id ?? user.id).catch(() => [])).filter((x) => x.name.toLowerCase().includes(q.toLowerCase())).slice(0, 5)) {
    items.push({ id: `ts:${ts.id}`, group: 'docs', label: ts.name, meta: 'Teamspace', href: '/app/docs/settings?tab=teamspaces' });
  }

  for (const n of notes) {
    items.push({
      id: n.id,
      group: 'notes',
      label: n.title || n.snippet || 'Untitled note',
      meta: n.title ? n.snippet : '',
      href: `/app/notes?note=${encodeURIComponent(n.id)}`,
    });
  }

  // Notes: búsquedas guardadas y plantillas propias, por nombre.
  const [noteSearches, noteTemplates] = await Promise.all([
    searchSavedSearches(noteOwner(user), q).catch(() => []),
    searchNoteTemplates(noteOwner(user), q).catch(() => []),
  ]);
  // Etiqueta de las plantillas en el idioma de ⌘K (messages/*/notes.json › templates.cmdkMeta).
  const paletteLocale = req.nextUrl.searchParams.get('locale') ?? 'en';
  const tplMeta = (NOTES_TEMPLATE_META as Record<string, string>)[paletteLocale] ?? NOTES_TEMPLATE_META.en;
  for (const s of noteSearches) {
    items.push({ id: `ns:${s.id}`, group: 'notes', label: s.name, meta: s.query, href: `/app/notes?search=${encodeURIComponent(s.id)}` });
  }
  for (const tpl of noteTemplates) {
    items.push({ id: `nt:${tpl.id}`, group: 'notes', label: tpl.name, meta: tplMeta, href: `/app/notes?template=${encodeURIComponent(tpl.id)}` });
  }

  for (const t of tasks) {
    const related = t.contact_name || t.company_name || t.deal_name || '';
    items.push({
      id: t.id,
      group: 'tasks',
      label: t.subject || 'Untitled task',
      meta: related,
      href: `/app/crm/tasks/${t.id}`,
    });
  }

  for (const m of await meetingsP) {
    items.push({
      id: m.id,
      group: 'crmMeetings',
      label: m.subject || 'Untitled meeting',
      meta: m.contact_name || m.contact_email || m.company_name || m.deal_name || '',
      href: `/app/crm/meetings?sv=all&meeting=${encodeURIComponent(m.id)}`,
    });
  }

  for (const c of await crmCallsP) {
    items.push({
      id: c.id,
      group: 'crmCalls',
      label: c.subject || 'Untitled call',
      meta: c.contact_name || c.contact_email || c.company_name || c.deal_name || '',
      href: `/app/crm/calls?sv=all&call=${encodeURIComponent(c.id)}`,
    });
  }

  for (const r of aiRuns) {
    items.push({ id: r.id, group: 'crmAgentRuns', label: r.name, meta: '', href: `/app/crm/agents/${r.id}` });
  }

  items.push(...apps);
  items.push(...planning);

  // Charlas del asistente: solo las de la persona logueada (son privadas).
  if (user.role !== 'guest') {
    const chats = await listConversations({ workspaceId: user.id, personId: user.actingUser?.id ?? user.id }, { q, limit: 5 }).catch(() => []);
    for (const c of chats) items.push({ id: c.id, group: 'assistantChats', label: c.title, meta: '', href: `/app/assistant?c=${c.id}` });
  }

  for (const r of reports) {
    items.push({ id: r.id, group: 'reports', label: r.name, meta: '', href: `/app/crm/reports/custom/${r.id}` });
  }
  // Dashboards del CRM que la persona ve, por nombre.
  for (const d of await searchDashboards(sessionViewer(user), q)) {
    items.push({ id: d.id, group: 'reports', label: d.name, meta: '', href: `/app/crm/dashboards?d=${d.id}` });
  }

  // Ajustes puntuales (la misma búsqueda que la caja de Ajustes): solo los que la persona puede abrir.
  const settings = await searchSettingsFor(user, req.nextUrl.searchParams.get('locale') ?? user.locale ?? 'en', q).catch(() => []);
  for (const s of settings) {
    items.push({ id: `setting:${s.id}`, group: 'settings', label: s.title, meta: crumbText(s), href: settingHref(s.href, s.anchor) });
  }

  // Acceso por app: nada de las apps que la persona no tiene en este workspace.
  const allowed = items.filter((item) => {
    const app = appFromPath(item.href);
    return !app || userCanUseApp(user, app);
  });
  return NextResponse.json<SearchResponse>({ q, items: allowed });
}

/** Datos de la persona: sin caché (lib/no-store.ts). */
export async function GET(...args: Parameters<typeof getPrivate>) {
  return noStore(await getPrivate(...args));
}
