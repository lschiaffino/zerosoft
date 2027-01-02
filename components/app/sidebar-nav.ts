import { importHubHref } from '@/lib/import-registry';
import type { IconName } from './icons';
import { isNewLinkPath } from '@/lib/link-detail-tabs';
import type { NotificationTextLabels } from '@/lib/notification-text';
import { APP_SWITCHER_ORDER, PRODUCT_CONFIG, appAllowed, comingSoonHref, isComingSoon, type ProductCategory, type ProductKey } from '@/lib/products';
import { featuredApps, type WorkspaceMode } from '@/lib/workspace-mode';

/** Resumen de Link (antes vivía en /app, que ahora es el inicio de la plataforma). */
export const LINK_OVERVIEW_HREF = '/app/links/overview';

/** Hueco del sidebar donde Track cuelga sus Favoritos (una sección aparte, antes de "Your teams"). */
export const TRACK_FAVORITES_SLOT = 'side-branch-favorites';

/**
 * Navegación del sidebar de la app, en datos puros (sin React) para poder
 * testearla: qué ítems muestra cada producto, cuál está activo y qué ofrece
 * el menú "+ Nuevo".
 */

export interface SidebarLabels {
  search: string;
  new: string;
  backToSite: string;
  docsSite: string;
  soon: string;
  /** Etiqueta de una app "Próximamente" que el staff abre (vista previa interna). */
  preview?: string;
  /** Grupo de las apps "Próximamente" (sidebar del inicio y switcher). */
  comingSoon?: string;
  /** Grupo de las apps apagadas para esta cuenta (Ajustes › Apps), plegado. */
  disabledApps?: string;
  /** Aviso de ese grupo: dónde se prenden. */
  disabledAppsHint?: string;
  signOut: string;
  records: string;
  activity: string;
  insights: string;
  /** Sidebar del inicio: las apps de la persona arriba y el resto plegado. */
  yourApps: string;
  linksSection: string;
  workspace: string;
  /** Ajustes globales de la cuenta (pie del sidebar, todos los productos). */
  settings: string;
  /** Atajo al hub de importación (pie del sidebar, con la app abierta ya elegida). */
  importData?: string;
  /** Ajustes propios de la app (ítem del sidebar que lleva a /app/<app>/settings). */
  appSettings: string;
  /** Shell neutro (Ajustes de la plataforma): inicio y lista de apps. */
  platformHome: string;
  /** Página del asistente (/app/assistant), debajo del inicio. */
  assistant: string;
  apps: string;
  /** Títulos de las categorías de apps (switcher y sidebar del inicio). */
  categories: Record<ProductCategory, string>;
  /** Encabezados del switcher: destacadas y el resto. */
  featured: string;
  moreApps: string;
  /** Switcher: las apps que el workspace no destacó, plegadas (solo si destacó alguna). */
  otherApps?: string;
  /** Nombre del shell neutro en el switcher. */
  platform: string;
  collapse: string;
  expand: string;
  menu: string;
  newContact: string;
  newCompany: string;
  newDeal: string;
  newTask: string;
  newLink: string;
  newDocPage: string;
  newEventType: string;
  newProject: string;
  newWidget: string;
  newFlow: string;
  newAgent: string;
  newRobot: string;
  newGroup: string;
  /** Lines: chat nuevo con un número (abre el diálogo de la bandeja). */
  newChat?: string;
  team: string;
  link: { overview: string; links: string; new: string; bio: string; analytics: string; bulk: string; domains: string };
  crm: {
    overview: string;
    workspace: string;
    contacts: string;
    companies: string;
    deals: string;
    tasks: string;
    meetings: string;
    /** Opcional: los menús que no la nombran siguen andando. */
    calls?: string;
    lists: string;
    leads: string;
    tickets: string;
    objects: string;
    reports: string;
    forecast: string;
    dashboards: string;
    analytics: string;
    workflows: string;
    settings: string;
    sequences: string;
    playbooks: string;
    templates: string;
    products: string;
    quotes: string;
    forms: string;
    documents: string;
    videos: string;
    trash: string;
    agents: string;
    /** Botón del asistente del CRM en la banda. */
    askAi: string;
  };
  docs: {
    pages: string;
    templates: string;
    trash: string;
    /** "Ask AI": preguntas sobre todas las páginas. */
    askAi: string;
    /** Analítica (opcional: los tests viejos arman labels sin esta clave). */
    analytics?: string;
  };
  calendar: {
    overview: string;
    eventTypes: string;
    bookings: string;
    routing: string;
    availability: string;
    analytics: string;
    settings: string;
    /** Encuestas de horario (opcional: los tests viejos arman labels sin esta clave). */
    polls?: string;
  };
  track: {
    /** Menú "+ Nuevo" de Track: issue (C), project del team actual y team. */
    newIssue?: string;
    newPlan?: string;
    newTeam?: string;
    overview: string;
    myTasks: string;
    /** Borradores de issues (lib/track-drafts); opcional para los tests que arman labels a mano. */
    drafts?: string;
    projects: string;
    issues: string;
    cycles: string;
    settings: string;
    inbox: string;
    /** Planificación (como Linear): plans, initiatives, roadmap, cycles, insights y dashboards. */
    planning?: string;
    plans?: string;
    initiatives?: string;
    /** Updates de projects e initiatives en un feed (Pulse de Linear). */
    updates?: string;
    roadmap?: string;
    analytics?: string;
    insights?: string;
    dashboards?: string;
    /** Pedidos de clientes (T3). */
    customers?: string;
    /** Releases (lib/track-releases). */
    releases?: string;
    /** Formularios de pedidos (form templates de Linear). */
    forms?: string;
    /** Secciones como en Linear: "Workspace" y "Your teams". */
    workspace?: string;
    yourTeams?: string;
    more?: string;
  };
  chat: {
    overview: string;
    inbox: string;
    people: string;
    reports: string;
    settings: string;
    teams?: string;
    views?: string;
    companies?: string;
    campaigns?: string;
  };
  flow: {
    flows: string;
    runs: string;
    tables: string;
    variables: string;
    credentials: string;
  };
  notes: { all: string; newNote: string; clip: string };
  board: { boards: string; newBoard: string; analytics?: string };
  agents: {
    agents: string;
  };
  robots: {
    robots: string;
    recorder: string;
  };
  groups: {
    inbox: string;
    groups: string;
    contacts: string;
    tickets: string;
    tasks: string;
    templates: string;
    broadcasts: string;
    analytics: string;
    settings: string;
    /** Borradores (los chats con algo escrito sin mandar en esta pestaña). Opcional: los tests viejos no lo traen. */
    drafts?: string;
    /** Enviados (los chats donde escribiste, por tu último mensaje). Opcional, como drafts. */
    sent?: string;
    /** Estados de WhatsApp. Opcional, como drafts. */
    status?: string;
  };
  /** analytics: opcional (los tests viejos arman labels sin esta clave). */
  voice: { meetings: string; dictation: string; newMeeting: string; analytics?: string };
  /** Rec: Mis videos (con las carpetas colgando), Workspace y grabar. */
  rec: { home: string; workspace: string; newVideo: string; later: string; archive: string };
  /** Design: inicio (con carpetas y diseños colgando), plantillas y kit de marca. */
  design: { home: string; templates: string; brand: string; newDesign: string };
  /** Apps en construcción (Talk ya no; queda el shell genérico): por ahora solo su inicio. */
  talk: { home: string; analytics?: string };
  /** Shop: inicio, pedidos, productos, colecciones, inventario, clientes, descuentos, analítica, tienda. */
  shop: {
    home: string;
    orders: string;
    products: string;
    collections: string;
    inventory: string;
    customers: string;
    discounts: string;
    /** Contenido de la tienda (páginas y blog). */
    pages?: string;
    analytics: string;
    store: string;
    newProduct: string;
  };
  /** Analytics (tipo Metabase): explorar, datos y crear preguntas o tableros. */
  bi?: { browse: string; data: string; newQuestion: string; newSql: string; newDashboard: string };
  /** Pulse (PostHog): web, eventos, insights, tableros, personas, cohortes, flags y SQL. */
  analytics: {
    web: string;
    events: string;
    insights: string;
    dashboards: string;
    persons: string;
    cohorts: string;
    flags: string;
    experiments: string;
    actions: string;
    alerts: string;
    subscriptions: string;
    annotations: string;
    data: string;
    groups: string;
    /** Session replay y heatmaps (opcionales: los tests viejos arman labels sin estas claves). */
    recordings?: string;
    heatmaps?: string;
    surveys: string;
    errors: string;
    llm: string;
    sql: string;
    projects: string;
    newInsight: string;
  };
  social: { calendar: string; posts: string; inbox: string; analytics: string; library: string; accounts: string; settings: string; newPost: string };
  /** Hiring (Workable): inicio, puestos, candidatos, reportes, plantillas. */
  hiring: {
    home: string;
    jobs: string;
    candidates: string;
    reports: string;
    templates: string;
    careers: string;
    newJob: string;
  };
  /** People (BambooHR): directorio, organigrama, licencias, onboarding, evaluaciones, reportes. */
  people: { directory: string; org: string; timeOff: string; onboarding: string; reviews: string; reports: string; welcome: string; newPerson: string };
  /** Forms (Typeform): formularios, plantillas y ajustes. */
  forms: { forms: string; templates: string; newForm: string; analytics: string };
  /** Books: ventas, compras, contactos, ítems, bancos, contabilidad e informes. */
  books: {
    overview: string;
    sales: string;
    invoices: string;
    creditNotes: string;
    recurring: string;
    quotes: string;
    batchPayments: string;
    purchases: string;
    bills: string;
    expenses: string;
    purchaseOrders: string;
    contacts: string;
    items: string;
    banking: string;
    accounting: string;
    accounts: string;
    journal: string;
    fixedAssets: string;
    budgets: string;
    reports: string;
    newInvoice: string;
  };
  /** Send (DocSend): documentos con links y espacios. */
  send: { documents: string; spaces: string; newDocument: string; analytics: string; contacts?: string };
  /** Inbox (personal): WhatsApp y Gmail. */
  inbox: { inbox: string; reply: string; waiting: string; internal?: string; shared?: string; snoozed: string; scheduled: string; drafts?: string; sent?: string; done: string; compose: string; analytics: string; contacts: string; status?: string };
  /** Calls (Gong): biblioteca, próximas, deals, preguntas. */
  calls: { library: string; upcoming: string; deals: string; ask: string; newCall: string; analytics: string };
  /** Time (Harvest): hoja de horas, proyectos y reportes. */
  time: { timesheet: string; projects: string; approvals: string; reports: string; track: string };
  /** Fleet: tablero de agentes, chats, PRs y deploys. */
  fleet: { now: string; chats: string; prs: string; deploys: string; connect: string };
  /** Relay (Twilio): API de mensajería sobre los números de Lines. */
  relay: { overview: string; keys: string; playground: string; webhooks: string; logs: string; newKey: string };
  /** Crew (Orca): tareas de agentes de código en paralelo, cada una en su VM y su rama. */
  crew: { tasks: string; newTask: string; workspaces?: string; newWorkspace?: string };
  /** Sign (DocuSign): sobres, plantillas. */
  sign: {
    home: string;
    templates: string;
    newEnvelope: string;
  };
  notifications: {
    title: string;
    markRead: string;
    markAllRead: string;
    empty: string;
    loading: string;
    loadError: string;
    text: NotificationTextLabels;
  };
}

export interface NavItem {
  href: string;
  label: string;
  active: boolean;
  icon: IconName;
  badge?: number;
  /**
   * El ítem tiene un hueco debajo: el producto monta ahí su propio árbol (Docs
   * cuelga sus páginas de "Páginas", Board sus pizarras, Track sus proyectos).
   * El shell deja el hueco #side-branch (uno por producto).
   */
  branch?: boolean;
  /** Solo el hueco del árbol, sin el ítem (Track lista los teams directo bajo "Your teams"). */
  branchOnly?: boolean;
  /** Id de un hueco extra (por defecto `side-branch`): Track cuelga sus Favoritos en su propia sección. */
  branchSlot?: string;
  /** Anclaje de un tour guiado (data-tour, ver lib/tours). */
  tour?: string;
  /** App en construcción: el sidebar le suma la marca "pronto". */
  /** Etiqueta: 'preview' = vista previa interna (staff); true = Próximamente. */
  soon?: boolean | 'preview';
}

export interface NavGroup {
  section?: string;
  items: NavItem[];
  /** El encabezado pliega el grupo (como el "More" de Linear): cerrado salvo que haya un ítem activo. */
  collapsible?: boolean;
  /** Anclaje de un tour guiado sobre el grupo entero (data-tour, ver lib/tours). */
  tour?: string;
}

export type AppProduct =
  /** Plataforma (Ajustes globales): sin app activa, el shell va neutro. */
  | 'home'
  | 'link'
  | 'crm'
  | 'docs'
  | 'calendar'
  | 'track'
  | 'chat'
  | 'flow'
  | 'notes'
  | 'board'
  | 'agents'
  | 'robots'
  | 'groups'
  | 'voice'
  | 'rec'
  | 'talk'
  | 'design'
  | 'shop'
  | 'pulse'
  | 'analytics'
  | 'social'
  | 'hiring'
  | 'people'
  | 'books'
  | 'sign'
  | 'forms'
  | 'send'
  | 'inbox'
  | 'calls'
  | 'time'
  | 'fleet'
  | 'crew'
  | 'relay'
  | 'browser';

const PRODUCT_PREFIXES: Array<[string, AppProduct]> = [
  ['/app/crm', 'crm'],
  ['/app/docs', 'docs'],
  ['/app/calendar', 'calendar'],
  ['/app/track', 'track'],
  ['/app/chat', 'chat'],
  ['/app/flow', 'flow'],
  ['/app/notes', 'notes'],
  ['/app/board', 'board'],
  ['/app/agents', 'agents'],
  ['/app/robots', 'robots'],
  ['/app/lines', 'groups'],
  ['/app/voice', 'voice'],
  ['/app/rec', 'rec'],
  ['/app/talk', 'talk'],
  ['/app/design', 'design'],
  ['/app/shop', 'shop'],
  ['/app/pulse', 'pulse'],
  ['/app/analytics', 'analytics'],
  ['/app/social', 'social'],
  ['/app/hiring', 'hiring'],
  ['/app/people', 'people'],
  ['/app/books', 'books'],
  ['/app/sign', 'sign'],
  ['/app/forms', 'forms'],
  ['/app/send', 'send'],
  ['/app/inbox', 'inbox'],
  ['/app/calls', 'calls'],
  ['/app/time', 'time'],
  ['/app/fleet', 'fleet'],
  ['/app/crew', 'crew'],
  ['/app/relay', 'relay'],
  ['/app/browser', 'browser'],
];

/** La app del shell para una clave de producto (Cal vive en /app/calendar). */
export function appProductOf(key: ProductKey): Exclude<AppProduct, 'home'> {
  return key === 'cal' ? 'calendar' : key;
}

/** La clave de producto (color, glifo) de una app del shell; 'home' no tiene. */
export function productKeyOf(product: AppProduct): ProductKey | null {
  if (product === 'home') return null;
  return product === 'calendar' ? 'cal' : product;
}

/** Ruta de entrada de cada app en el switcher (/app es el inicio de la plataforma). */
export function switcherHref(key: ProductKey): string {
  return PRODUCT_CONFIG[key].launch;
}

/** Las apps del switcher, en orden, con nombre y ruta desde PRODUCT_CONFIG. */
export const SWITCHER_PRODUCTS: ReadonlyArray<{ key: Exclude<AppProduct, 'home'>; line: ProductKey; name: string; href: string }> =
  APP_SWITCHER_ORDER.map((line) => ({ key: appProductOf(line), line, name: PRODUCT_CONFIG[line].name, href: switcherHref(line) }));

const APP_ICONS: Record<ProductKey, IconName> = {
  link: 'links',
  crm: 'contacts',
  docs: 'docs',
  cal: 'tasks',
  track: 'lists',
  chat: 'chat',
  groups: 'groups',
  flow: 'flow',
  notes: 'notes',
  board: 'board',
  agents: 'agents',
  robots: 'robots',
  voice: 'voice',
  rec: 'rec',
  talk: 'talk',
  design: 'design',
  shop: 'shop',
  pulse: 'analytics',
  analytics: 'dashboards',
  social: 'social',
  hiring: 'hiring',
  people: 'people',
  books: 'books',
  sign: 'sign',
  forms: 'forms',
  send: 'send',
  inbox: 'inbox',
  calls: 'calls',
  time: 'clock',
  fleet: 'fleet',
  crew: 'crew',
  relay: 'relay',
  browser: 'browser',
};

/** Producto de la app según la ruta. /app (inicio) y /app/settings son la plataforma (neutro); /app/links es Link. */
export function appProductFromPath(pathname: string): AppProduct {
  if (pathname === '/app' || pathname === '/app/') return 'home';
  if (pathname === '/app/settings' || pathname.startsWith('/app/settings/')) return 'home';
  // El asistente es de la plataforma (no de una app): shell neutro.
  if (pathname === '/app/assistant' || pathname.startsWith('/app/assistant/')) return 'home';
  // La app de escritorio (menú de la cuenta) también: shell neutro, no el de Link.
  if (pathname === '/app/download') return 'home';
  // La página de una app "Próximamente" (/app/soon/<app>) no es de ninguna app abierta: shell neutro, no el de Link.
  if (pathname === '/app/soon' || pathname.startsWith('/app/soon/')) return 'home';
  for (const [prefix, product] of PRODUCT_PREFIXES) {
    if (pathname.includes(prefix)) return product;
  }
  return 'link';
}

/** Ítem global de Ajustes de la cuenta (perfil, API keys, webhooks, dominios, IA). */
export function settingsNavItem(pathname: string, labels: SidebarLabels): NavItem {
  return {
    href: '/app/settings',
    label: labels.settings,
    active: pathname.startsWith('/app/settings'),
    icon: 'settings',
  };
}

/** Pie del sidebar: "Importar" lleva al hub con la app abierta primero. */
export function importNavItem(product: AppProduct, labels: SidebarLabels): NavItem | null {
  // En el inicio y en Ajustes (shell neutro) no va: la lista de apps necesita el alto y el inicio ya tiene su tarjeta de importar.
  if (!labels.importData || product === 'home') return null;
  // Inbox importa desde su propia pantalla (la exportación de la app local inbox-zero).
  if (product === 'inbox') return { href: '/app/inbox/settings#import', label: labels.importData, active: false, icon: 'bulk' };
  const app = product === 'calendar' ? 'cal' : product;
  return {
    href: importHubHref({ app }),
    label: labels.importData,
    // En el hub queda marcado Ajustes (Importar es una sección de Ajustes).
    active: false,
    icon: 'bulk',
  };
}

/** Apps que el inicio muestra arriba: las que la persona usó hace poco y las destacadas del modo. */
export const HOME_APPS_LIMIT = 8;

/**
 * Apps del sidebar del inicio: arriba "Tus apps" (las recientes de la persona,
 * completadas con las destacadas del modo, hasta HOME_APPS_LIMIT) y el resto
 * en "Más apps", plegable con teclado. Sale de PRODUCT_CONFIG: una app nueva
 * entra sola en uno de los dos grupos, sin tocar CSS.
 */
export function homeAppGroups(
  labels: SidebarLabels,
  opts: {
    allowed?: '*' | readonly string[];
    recentApps?: readonly string[];
    mode?: WorkspaceMode;
    staff?: boolean;
    chosen?: readonly ProductKey[] | null;
    /** Apps destacadas del workspace: sin elección propia, "Tus apps" son esas (y las recientes). */
    workspaceFeatured?: readonly ProductKey[] | null;
  } = {},
): NavGroup[] {
  const can = (k: ProductKey) => appAllowed(opts.allowed, k);
  // Las "Próximamente" van aparte, al final: nadie las usa salvo el staff (vista previa).
  const all = APP_SWITCHER_ORDER.filter((k) => !isComingSoon(k) && can(k));
  const recent = (opts.recentApps ?? []).filter((k): k is ProductKey => (all as readonly string[]).includes(k));
  // Con apps elegidas en el onboarding, "Tus apps" son esas (y las recientes); si no, se completa con todas.
  const ready = (k: ProductKey) => !isComingSoon(k) && can(k);
  const own = opts.chosen?.length ? opts.chosen.filter(ready) : [];
  const shared = opts.workspaceFeatured?.length ? opts.workspaceFeatured.filter(ready) : [];
  const chosen = own.length ? own : shared.length ? shared : null;
  const top = [...new Set([...recent, ...featuredApps({ mode: opts.mode ?? 'team', chosen }).filter((k) => all.includes(k)), ...(chosen ? [] : all)])].slice(0, HOME_APPS_LIMIT);
  const rest = all.filter((k) => !top.includes(k));
  const item = (line: ProductKey): NavItem => ({
    href: switcherHref(line),
    label: PRODUCT_CONFIG[line].name,
    active: false,
    icon: APP_ICONS[line],
  });
  const groups: NavGroup[] = top.length ? [{ section: labels.yourApps, items: top.map(item) }] : [];
  if (rest.length) groups.push({ section: labels.moreApps, items: rest.map(item), collapsible: true });
  const soon = APP_SWITCHER_ORDER.filter((k) => isComingSoon(k));
  if (soon.length) {
    groups.push({
      section: labels.comingSoon ?? labels.soon,
      collapsible: true,
      items: soon.map((line) =>
        opts.staff && can(line)
          ? { ...item(line), soon: 'preview' as const }
          : { ...item(line), href: comingSoonHref(line) },
      ),
    });
  }
  // Las apagadas para esta cuenta, aparte y plegadas: llevan a Ajustes › Apps, donde un admin las prende.
  const off = APP_SWITCHER_ORDER.filter((k) => !isComingSoon(k) && !can(k));
  if (off.length && labels.disabledApps) {
    groups.push({
      section: labels.disabledApps,
      collapsible: true,
      items: off.map((line) => ({ ...item(line), href: DISABLED_APPS_HREF })),
    });
  }
  return groups;
}

/** Adónde lleva una app apagada para la cuenta: Ajustes › Apps, donde se ve para quién está y un admin la prende. */
export const DISABLED_APPS_HREF = '/app/settings/apps';

export { comingSoonHref };

export function buildNav(
  product: AppProduct,
  pathname: string,
  labels: SidebarLabels,
  counts: {
    tasksDue?: number;
    unread?: number;
    allowed?: '*' | readonly string[];
    recentApps?: readonly string[];
    mode?: WorkspaceMode;
    staff?: boolean;
    chosen?: readonly ProductKey[] | null;
    workspaceFeatured?: readonly ProductKey[] | null;
    /** La query de la página (sin "?"): las listas del workspace no se marcan cuando están filtradas por un team. */
    search?: string;
  } = {},
): NavGroup[] {
  const at = (prefix: string) => pathname.startsWith(prefix);
  // /cycles?team=X y /projects?team=X son "Cycles" y "Projects" de ese team: los marca su rama (TrackBranch), no la lista general también.
  const trackTeamInQuery = Boolean(new URLSearchParams(counts.search ?? '').get('team'));
  const tasksDue = counts.tasksDue ?? 0;
  const unread = counts.unread ?? 0;

  // Último grupo de las apps sin "Ajustes" propio en otro lado: lleva a /app/<app>/settings.
  const appSettingsGroup = (href: string, extra: { tour?: string } = {}): NavGroup => ({
    items: [{ href, label: labels.appSettings, active: at(href), icon: 'settings', tour: extra.tour }],
  });

  switch (product) {
    case 'home':
      // Inicio y, debajo, las apps agrupadas por categoría (vender, atender…).
      return [
        {
          items: [
            { href: '/app', label: labels.platformHome, active: pathname === '/app', icon: 'overview' },
            { href: '/app/assistant', label: labels.assistant, active: pathname === '/app/assistant' || pathname.startsWith('/app/assistant/'), icon: 'assistant' },
          ],
        },
        ...homeAppGroups(labels, counts),
      ];

    case 'crm':
      return [
        {
          items: [
            { href: '/app/crm', label: labels.crm.overview, active: pathname === '/app/crm', icon: 'overview' },
            // El día del vendedor (Sales Workspace de HubSpot): reuniones, tareas, leads y aperturas.
            { href: '/app/crm/workspace', label: labels.crm.workspace, active: at('/app/crm/workspace'), icon: 'myTasks' },
          ],
        },
        {
          section: labels.records,
          tour: 'crm-records',
          items: [
            { href: '/app/crm/contacts', label: labels.crm.contacts, active: at('/app/crm/contacts'), icon: 'contacts' },
            { href: '/app/crm/companies', label: labels.crm.companies, active: at('/app/crm/companies'), icon: 'companies' },
            { href: '/app/crm/leads', label: labels.crm.leads, active: at('/app/crm/leads'), icon: 'leads' },
            { href: '/app/crm/deals', label: labels.crm.deals, active: at('/app/crm/deals'), icon: 'deals', tour: 'crm-deals' },
            { href: '/app/crm/tickets', label: labels.crm.tickets, active: at('/app/crm/tickets'), icon: 'tickets' },
            { href: '/app/crm/lists', label: labels.crm.lists, active: at('/app/crm/lists'), icon: 'lists' },
            { href: '/app/crm/products', label: labels.crm.products, active: at('/app/crm/products'), icon: 'products' },
            { href: '/app/crm/quotes', label: labels.crm.quotes, active: at('/app/crm/quotes'), icon: 'quotes' },
            // Objetos propios: cada uno cuelga debajo (CrmObjectsBranch en el hueco #side-branch).
            { href: '/app/crm/objects', label: labels.crm.objects, active: pathname === '/app/crm/objects', icon: 'objects', branch: true },
          ],
        },
        {
          section: labels.activity,
          items: [
            {
              href: '/app/crm/tasks',
              label: labels.crm.tasks,
              active: at('/app/crm/tasks'),
              icon: 'tasks',
              badge: tasksDue > 0 ? tasksDue : undefined,
            },
            { href: '/app/crm/meetings', label: labels.crm.meetings, active: at('/app/crm/meetings'), icon: 'calendar' },
            ...(labels.crm.calls ? [{ href: '/app/crm/calls', label: labels.crm.calls, active: at('/app/crm/calls'), icon: 'calls' as const }] : []),
            { href: '/app/crm/sequences', label: labels.crm.sequences, active: at('/app/crm/sequences'), icon: 'flow' },
            { href: '/app/crm/playbooks', label: labels.crm.playbooks, active: at('/app/crm/playbooks'), icon: 'notes' },
            { href: '/app/crm/templates', label: labels.crm.templates, active: at('/app/crm/templates'), icon: 'templates' },
            { href: '/app/crm/forms', label: labels.crm.forms, active: at('/app/crm/forms'), icon: 'inbox' },
            { href: '/app/crm/documents', label: labels.crm.documents, active: at('/app/crm/documents'), icon: 'docs' },
            { href: '/app/crm/videos', label: labels.crm.videos, active: at('/app/crm/videos'), icon: 'recorder' },
          ],
        },
        {
          section: labels.insights,
          items: [
            { href: '/app/crm/analytics', label: labels.crm.analytics, active: at('/app/crm/analytics'), icon: 'insights' },
            { href: '/app/crm/dashboards', label: labels.crm.dashboards, active: at('/app/crm/dashboards'), icon: 'dashboards', tour: 'crm-dashboards' },
            { href: '/app/crm/reports', label: labels.crm.reports, active: at('/app/crm/reports'), icon: 'reports' },
            { href: '/app/crm/forecast', label: labels.crm.forecast, active: at('/app/crm/forecast'), icon: 'forecast' },
          ],
        },
        {
          section: labels.workspace,
          items: [
            { href: '/app/crm/workflows', label: labels.crm.workflows, active: at('/app/crm/workflows'), icon: 'workflows' },
            { href: '/app/crm/agents', label: labels.crm.agents, active: at('/app/crm/agents'), icon: 'agents' },
            // El registro de auditoría y la calidad de datos viven bajo Ajustes (como en HubSpot): marcan Ajustes.
            { href: '/app/crm/settings', label: labels.crm.settings, active: at('/app/crm/settings') || at('/app/crm/audit') || at('/app/crm/data-quality'), icon: 'settings', tour: 'crm-settings' },
            { href: '/app/crm/trash', label: labels.crm.trash, active: at('/app/crm/trash'), icon: 'trash' },
          ],
        },
      ];

    case 'docs':
      return [
        {
          items: [
            { href: '/app/docs', label: labels.docs.pages, active: at('/app/docs') && !at('/app/docs/settings') && !at('/app/docs/analytics'), icon: 'docs', branch: true },
            // Plantillas y papelera son secciones de la portada de Docs.
            { href: '/app/docs#templates', label: labels.docs.templates, active: false, icon: 'templates' },
            { href: '/app/docs?trash=1#trash', label: labels.docs.trash, active: false, icon: 'trash' },
            { href: '/app/docs?ask=1', label: labels.docs.askAi, active: false, icon: 'agents' },
          ],
        },
        ...(labels.docs.analytics
          ? [{ section: labels.insights, items: [{ href: '/app/docs/analytics', label: labels.docs.analytics, active: at('/app/docs/analytics'), icon: 'reports' as const }] }]
          : []),
        appSettingsGroup('/app/docs/settings'),
      ];

    case 'calendar':
      return [
        { items: [{ href: '/app/calendar', label: labels.calendar.overview, active: pathname === '/app/calendar', icon: 'overview' }] },
        {
          section: labels.records,
          items: [
            { href: '/app/calendar/event-types', label: labels.calendar.eventTypes, active: at('/app/calendar/event-types'), icon: 'tasks' },
            { href: '/app/calendar/routing', label: labels.calendar.routing, active: at('/app/calendar/routing'), icon: 'lists', tour: 'cal-routing' },
            ...(labels.calendar.polls
              ? [{ href: '/app/calendar/polls', label: labels.calendar.polls, active: at('/app/calendar/polls'), icon: 'insights' as const }]
              : []),
            { href: '/app/calendar/bookings', label: labels.calendar.bookings, active: at('/app/calendar/bookings'), icon: 'contacts', tour: 'cal-bookings' },
            {
              href: '/app/calendar/availability',
              label: labels.calendar.availability,
              active: at('/app/calendar/availability'),
              icon: 'myTasks',
              tour: 'cal-availability',
            },
          ],
        },
        {
          section: labels.activity,
          items: [
            { href: '/app/calendar/analytics', label: labels.calendar.analytics, active: at('/app/calendar/analytics'), icon: 'reports' },
          ],
        },
        {
          items: [
            { href: '/app/calendar/settings', label: labels.calendar.settings, active: at('/app/calendar/settings'), icon: 'settings', tour: 'cal-settings' },
          ],
        },
      ];

    case 'track':
      // Como el sidebar de Linear: Inbox y My issues arriba, el workspace
      // (projects, initiatives, vistas de todos los issues) y los teams con
      // sus Issues / Cycles / Projects / Views (TrackBranch).
      return [
        {
          items: [
            {
              href: '/app/track/inbox',
              label: labels.track.inbox,
              active: at('/app/track/inbox'),
              icon: 'inbox',
              badge: unread > 0 ? unread : undefined,
              // Anclajes del tour de Track (lib/tours/track.ts).
              tour: 'track-inbox',
            },
            { href: '/app/track/my-tasks', label: labels.track.myTasks, active: at('/app/track/my-tasks'), icon: 'myTasks', tour: 'track-my-issues' },
            ...(labels.track.drafts ? [{ href: '/app/track/drafts', label: labels.track.drafts, active: at('/app/track/drafts'), icon: 'notes' as const }] : []),
          ],
        },
        {
          section: labels.track.workspace ?? labels.records,
          items: [
            ...(labels.track.plans
              ? [
                  { href: '/app/track/projects', label: labels.track.plans, active: (pathname === '/app/track/projects' && !trackTeamInQuery) || at('/app/track/projects/'), icon: 'plans' as const },
                  { href: '/app/track/initiatives', label: labels.track.initiatives ?? '', active: at('/app/track/initiatives'), icon: 'initiatives' as const },
                  ...(labels.track.updates ? [{ href: '/app/track/updates', label: labels.track.updates, active: at('/app/track/updates'), icon: 'live' as const }] : []),
                ]
              : []),
            // Todos los issues del workspace: no se marca dentro de un issue (ahí se marca su team).
            { href: '/app/track/issues', label: labels.track.issues, active: pathname === '/app/track/issues', icon: 'tasks', tour: 'track-issues' },
          ],
        },
        {
          // Favoritos en su propia sección, antes de los teams, como en Linear: TrackBranch pone el
          // título y el árbol en este hueco solo si hay favoritos (vacío, el hueco no se ve).
          items: [
            { href: '/app/track', label: labels.track.overview, active: false, icon: 'lists', branch: true, branchOnly: true, branchSlot: TRACK_FAVORITES_SLOT },
          ],
        },
        {
          // Los teams cuelgan directo (TrackBranch en el hueco): Issues, Triage, Cycles, Projects y Views.
          section: labels.track.yourTeams,
          items: [
            { href: '/app/track/teams', label: labels.track.projects, active: false, icon: 'lists', branch: true, branchOnly: true },
          ],
        },
        {
          // Lo menos usado va plegado, como el "More" del sidebar de Linear.
          section: labels.track.more,
          collapsible: true,
          items: [
            ...(labels.track.plans
              ? [
                  // La lista de cycles del workspace. Dentro de un cycle, o filtrada por un team (?team=), se marca "Cycles" de ese team (TrackBranch), no este también.
                  { href: '/app/track/cycles', label: labels.track.cycles, active: pathname === '/app/track/cycles' && !trackTeamInQuery, icon: 'cycles' as const },
                ]
              : []),
            ...(labels.track.releases
              ? [{ href: '/app/track/releases', label: labels.track.releases, active: at('/app/track/releases'), icon: 'deploy' as const }]
              : []),
            ...(labels.track.roadmap
              ? [{ href: '/app/track/roadmap', label: labels.track.roadmap, active: at('/app/track/roadmap'), icon: 'roadmap' as const }]
              : []),
            ...(labels.track.customers
              ? [{ href: '/app/track/customers', label: labels.track.customers, active: at('/app/track/customers'), icon: 'contacts' as const }]
              : []),
            ...(labels.track.forms ? [{ href: '/app/track/forms', label: labels.track.forms, active: at('/app/track/forms'), icon: 'forms' as const }] : []),
            ...(labels.track.analytics
              ? [{ href: '/app/track/analytics', label: labels.track.analytics, active: at('/app/track/analytics'), icon: 'reports' as const }]
              : []),
            ...(labels.track.insights
              ? [
                  { href: '/app/track/insights', label: labels.track.insights ?? '', active: at('/app/track/insights'), icon: 'insights' as const },
                  { href: '/app/track/dashboards', label: labels.track.dashboards ?? '', active: at('/app/track/dashboards'), icon: 'dashboards' as const },
                ]
              : []),
            { href: '/app/track/teams', label: labels.track.projects, active: at('/app/track/teams'), icon: 'lists' },
            // Con dirección propia: /app/track abre en la vista que la persona eligió (lib/track-home.ts).
            { href: '/app/track/overview', label: labels.track.overview, active: pathname === '/app/track' || pathname === '/app/track/overview', icon: 'overview' },
            // Un solo "Settings" a la vista (el de la cuenta, abajo): los de Track van en More, como en Linear.
            { href: '/app/track/settings', label: labels.appSettings, active: at('/app/track/settings'), icon: 'settings' },
          ],
        },
      ];

    case 'chat':
      return [
        { items: [{ href: '/app/chat', label: labels.chat.overview, active: pathname === '/app/chat', icon: 'overview' }] },
        {
          section: labels.records,
          items: [
            // Siguiendo, bandejas de equipo y vistas guardadas (ChatInboxBranch en el hueco #side-branch).
            { href: '/app/chat/inbox', label: labels.chat.inbox, active: at('/app/chat/inbox'), icon: 'inbox', branch: true },
            { href: '/app/chat/people', label: labels.chat.people, active: at('/app/chat/people'), icon: 'contacts' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/chat/reports', label: labels.chat.reports, active: at('/app/chat/reports'), icon: 'reports' }],
        },
        {
          section: labels.workspace,
          items: [
            {
              href: '/app/chat/widgets',
              label: labels.chat.settings,
              // La lista de widgets y las páginas de cada widget (/app/chat/settings redirige acá).
              active: at('/app/chat/widgets') || at('/app/chat/settings'),
              icon: 'settings',
            },
            ...(labels.chat.teams ? [{ href: '/app/chat/teams', label: labels.chat.teams, active: at('/app/chat/teams'), icon: 'groups' as const }] : []),
            ...(labels.chat.views ? [{ href: '/app/chat/views', label: labels.chat.views, active: at('/app/chat/views'), icon: 'lists' as const }] : []),
            ...(labels.chat.companies ? [{ href: '/app/chat/companies', label: labels.chat.companies, active: at('/app/chat/companies'), icon: 'companies' as const }] : []),
            ...(labels.chat.campaigns ? [{ href: '/app/chat/campaigns', label: labels.chat.campaigns, active: at('/app/chat/campaigns'), icon: 'social' as const }] : []),
          ],
        },
      ];

    case 'flow':
      return [
        {
          items: [
            {
              href: '/app/flow',
              label: labels.flow.flows,
              active:
                at('/app/flow') &&
                !at('/app/flow/credentials') &&
                !at('/app/flow/tables') &&
                !at('/app/flow/settings') &&
                !at('/app/flow/runs') &&
                !at('/app/flow/variables'),
              icon: 'flow',
            },
            // Anclajes del tour de Flow (lib/tours/flow.ts).
            { href: '/app/flow/runs', label: labels.flow.runs, active: at('/app/flow/runs'), icon: 'reports', tour: 'flow-runs' },
            { href: '/app/flow/tables', label: labels.flow.tables, active: at('/app/flow/tables'), icon: 'lists' },
            { href: '/app/flow/variables', label: labels.flow.variables, active: at('/app/flow/variables'), icon: 'objects' },
            { href: '/app/flow/credentials', label: labels.flow.credentials, active: at('/app/flow/credentials'), icon: 'workflows', tour: 'flow-credentials' },
          ],
        },
        appSettingsGroup('/app/flow/settings'),
      ];

    case 'notes':
      return [
        {
          items: [
            {
              href: '/app/notes',
              label: labels.notes.all,
              active: at('/app/notes') && !at('/app/notes/clip') && !at('/app/notes/settings'),
              icon: 'notes',
            },
            { href: '/app/notes/clip', label: labels.notes.clip, active: at('/app/notes/clip'), icon: 'clip' },
          ],
        },
        appSettingsGroup('/app/notes/settings'),
      ];

    case 'board':
      return [
        {
          items: [
            { href: '/app/board', label: labels.board.boards, active: at('/app/board') && !at('/app/board/settings') && !at('/app/board/analytics'), icon: 'board', branch: true },
          ],
        },
        ...(labels.board.analytics
          ? [{ section: labels.insights, items: [{ href: '/app/board/analytics', label: labels.board.analytics, active: at('/app/board/analytics'), icon: 'reports' as const }] }]
          : []),
        appSettingsGroup('/app/board/settings'),
      ];

    case 'agents':
      return [
        { items: [{ href: '/app/agents', label: labels.agents.agents, active: at('/app/agents') && !at('/app/agents/settings'), icon: 'agents' }] },
        appSettingsGroup('/app/agents/settings'),
      ];

    case 'robots':
      return [
        {
          items: [
            {
              href: '/app/robots',
              label: labels.robots.robots,
              active: at('/app/robots') && !at('/app/robots/recorder') && !at('/app/robots/settings'),
              icon: 'robots',
            },
            { href: '/app/robots/recorder', label: labels.robots.recorder, active: at('/app/robots/recorder'), icon: 'recorder' },
          ],
        },
        appSettingsGroup('/app/robots/settings'),
      ];

    case 'groups':
      return [
        {
          items: [
            {
              href: '/app/lines/inbox',
              label: labels.groups.inbox,
              active: at('/app/lines/inbox') || pathname === '/app/lines' || at('/app/lines/agents'),
              icon: 'inbox',
              // Listas guardadas de chats (GroupsListsBranch en el hueco #side-branch).
              branch: true,
            },
            // Los chats con un borrador sin mandar (la contraparte de Borradores de Inbox).
            ...(labels.groups.drafts ? [{ href: '/app/lines/drafts', label: labels.groups.drafts, active: at('/app/lines/drafts'), icon: 'notes' as const }] : []),
            // Los chats donde escribiste (la contraparte de Enviados de Inbox).
            ...(labels.groups.sent ? [{ href: '/app/lines/sent', label: labels.groups.sent, active: at('/app/lines/sent'), icon: 'check' as const }] : []),
            { href: '/app/lines/list', label: labels.groups.groups, active: at('/app/lines/list'), icon: 'groups' },
            { href: '/app/lines/contacts', label: labels.groups.contacts, active: at('/app/lines/contacts'), icon: 'contacts' },
            // Los estados de WhatsApp (historias de 24 h) de los contactos de las líneas.
            ...(labels.groups.status ? [{ href: '/app/lines/status', label: labels.groups.status, active: at('/app/lines/status'), icon: 'status' as const }] : []),
            { href: '/app/lines/tickets', label: labels.groups.tickets, active: at('/app/lines/tickets'), icon: 'tasks' },
            { href: '/app/lines/tasks', label: labels.groups.tasks, active: at('/app/lines/tasks'), icon: 'myTasks' },
            { href: '/app/lines/templates', label: labels.groups.templates, active: at('/app/lines/templates'), icon: 'templates' },
            { href: '/app/lines/broadcasts', label: labels.groups.broadcasts, active: at('/app/lines/broadcasts'), icon: 'bulk' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/lines/analytics', label: labels.groups.analytics, active: at('/app/lines/analytics'), icon: 'reports' }],
        },
        {
          items: [{ href: '/app/lines/settings', label: labels.groups.settings, active: at('/app/lines/settings'), icon: 'settings', tour: 'lines-settings' }],
        },
      ];

    case 'voice':
      return [
        {
          items: [
            {
              href: '/app/voice',
              label: labels.voice.meetings,
              active: at('/app/voice') && !at('/app/voice/dictation') && !at('/app/voice/settings') && !at('/app/voice/analytics'),
              icon: 'notes',
            },
            // Anclajes del tour de Voice (lib/tours/voice.ts): Dictado y Ajustes.
            { href: '/app/voice/dictation', label: labels.voice.dictation, active: at('/app/voice/dictation'), icon: 'voice', tour: 'voice-dictation' },
          ],
        },
        ...(labels.voice.analytics
          ? [{ section: labels.insights, items: [{ href: '/app/voice/analytics', label: labels.voice.analytics, active: at('/app/voice/analytics'), icon: 'reports' as const }] }]
          : []),
        appSettingsGroup('/app/voice/settings', { tour: 'voice-settings' }),
      ];

    case 'rec':
      return [
        {
          items: [
            {
              href: '/app/rec',
              label: labels.rec.home,
              active: pathname === '/app/rec' || (at('/app/rec') && !at('/app/rec/workspace') && !at('/app/rec/new') && !at('/app/rec/settings') && !at('/app/rec/f/') && !at('/app/rec/s/') && !at('/app/rec/later') && !at('/app/rec/archive')),
              icon: 'rec',
              // Carpetas (RecBranch en el hueco #side-branch).
              branch: true,
            },
            // Anclajes del tour de Rec (lib/tours/rec.ts).
            { href: '/app/rec/workspace', label: labels.rec.workspace, active: at('/app/rec/workspace'), icon: 'companies', tour: 'rec-workspace' },
            { href: '/app/rec/later', label: labels.rec.later, active: at('/app/rec/later'), icon: 'clip' },
            { href: '/app/rec/archive', label: labels.rec.archive, active: at('/app/rec/archive'), icon: 'folder' },
            { href: '/app/rec/new', label: labels.rec.newVideo, active: at('/app/rec/new'), icon: 'recorder' },
          ],
        },
        appSettingsGroup('/app/rec/settings', { tour: 'rec-settings' }),
      ];

    case 'design':
      return [
        {
          items: [
            {
              href: '/app/design',
              label: labels.design.home,
              active: at('/app/design') && !at('/app/design/templates') && !at('/app/design/brand') && !at('/app/design/settings'),
              icon: 'design',
              // Carpetas y diseños recientes (DesignBranch en el hueco #side-branch).
              branch: true,
            },
            { href: '/app/design/templates', label: labels.design.templates, active: at('/app/design/templates'), icon: 'templates' },
            { href: '/app/design/brand', label: labels.design.brand, active: at('/app/design/brand'), icon: 'palette' },
          ],
        },
        appSettingsGroup('/app/design/settings'),
      ];
    case 'analytics': {
      const b = labels.bi;
      if (!b) return [];
      return [
        {
          items: [
            // Preguntas y tableros cuelgan del ítem (BiBranch en el hueco #side-branch).
            { href: '/app/analytics', label: b.browse, active: pathname === '/app/analytics' || at('/app/analytics/questions') || at('/app/analytics/dashboards'), icon: 'dashboards', branch: true },
            { href: '/app/analytics/data', label: b.data, active: at('/app/analytics/data'), icon: 'sql' },
          ],
        },
      ];
    }
    case 'pulse': {
      const a = labels.analytics;
      return [
        {
          items: [
            { href: '/app/pulse', label: a.web, active: pathname === '/app/pulse', icon: 'analytics' },
            // Anclajes del tour de Pulse (lib/tours/pulse.ts).
            { href: '/app/pulse/events', label: a.events, active: at('/app/pulse/events'), icon: 'live', tour: 'pulse-events' },
          ],
        },
        {
          section: labels.insights,
          items: [
            { href: '/app/pulse/insights', label: a.insights, active: at('/app/pulse/insights'), icon: 'insights', tour: 'pulse-insights' },
            // Los tableros cuelgan del ítem (AnalyticsBranch en el hueco #side-branch), como en PostHog.
            { href: '/app/pulse/dashboards', label: a.dashboards, active: at('/app/pulse/dashboards'), icon: 'dashboards', branch: true, tour: 'pulse-dashboards' },
            { href: '/app/pulse/sql', label: a.sql, active: at('/app/pulse/sql'), icon: 'sql' },
            { href: '/app/pulse/alerts', label: a.alerts, active: at('/app/pulse/alerts'), icon: 'bell' },
            { href: '/app/pulse/subscriptions', label: a.subscriptions, active: at('/app/pulse/subscriptions'), icon: 'calendar' },
          ],
        },
        {
          section: labels.records,
          items: [
            { href: '/app/pulse/persons', label: a.persons, active: at('/app/pulse/persons'), icon: 'contacts' },
            { href: '/app/pulse/cohorts', label: a.cohorts, active: at('/app/pulse/cohorts'), icon: 'groups' },
            { href: '/app/pulse/groups', label: a.groups, active: at('/app/pulse/groups'), icon: 'companies' },
            { href: '/app/pulse/flags', label: a.flags, active: at('/app/pulse/flags'), icon: 'flag' },
            { href: '/app/pulse/surveys', label: a.surveys, active: at('/app/pulse/surveys'), icon: 'forms' },
            { href: '/app/pulse/errors', label: a.errors, active: at('/app/pulse/errors'), icon: 'bug' },
            { href: '/app/pulse/llm', label: a.llm, active: at('/app/pulse/llm'), icon: 'assistant' },
            ...(a.recordings ? [{ href: '/app/pulse/replay', label: a.recordings, active: at('/app/pulse/replay'), icon: 'rec' as const }] : []),
            ...(a.heatmaps ? [{ href: '/app/pulse/heatmaps', label: a.heatmaps, active: at('/app/pulse/heatmaps'), icon: 'reports' as const }] : []),
            { href: '/app/pulse/experiments', label: a.experiments, active: at('/app/pulse/experiments'), icon: 'forecast' },
          ],
        },
        {
          items: [
            { href: '/app/pulse/actions', label: a.actions, active: at('/app/pulse/actions'), icon: 'workflows' },
            { href: '/app/pulse/data', label: a.data, active: at('/app/pulse/data'), icon: 'objects' },
            { href: '/app/pulse/annotations', label: a.annotations, active: at('/app/pulse/annotations'), icon: 'notes' },
          ],
        },
        {
          items: [
            { href: '/app/pulse/projects', label: a.projects, active: at('/app/pulse/projects'), icon: 'folder' },
            { href: '/app/pulse/settings', label: labels.appSettings, active: at('/app/pulse/settings'), icon: 'settings' },
          ],
        },
      ];
    }

    case 'hiring': {
      const h = labels.hiring;
      return [
        {
          items: [
            { href: '/app/hiring', label: h.home, active: pathname === '/app/hiring', icon: 'overview' },
            { href: '/app/hiring/jobs', label: h.jobs, active: at('/app/hiring/jobs'), icon: 'hiring' },
            // Anclajes del tour de Hiring (lib/tours/hiring.ts).
            { href: '/app/hiring/candidates', label: h.candidates, active: at('/app/hiring/candidates'), icon: 'contacts', tour: 'hiring-candidates' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/hiring/reports', label: h.reports, active: at('/app/hiring/reports'), icon: 'reports', tour: 'hiring-reports' }],
        },
        {
          items: [
            { href: '/app/hiring/templates', label: h.templates, active: at('/app/hiring/templates'), icon: 'templates', tour: 'hiring-templates' },
            { href: '/app/hiring/settings', label: labels.appSettings, active: at('/app/hiring/settings'), icon: 'settings', tour: 'hiring-settings' },
          ],
        },
      ];
    }

    case 'time':
      return [
        {
          items: [
            { href: '/app/time', label: labels.time.timesheet, active: pathname === '/app/time', icon: 'clock' },
            { href: '/app/time/projects', label: labels.time.projects, active: at('/app/time/projects'), icon: 'folder' },
            { href: '/app/time/approvals', label: labels.time.approvals, active: at('/app/time/approvals'), icon: 'check' },
            { href: '/app/time/reports', label: labels.time.reports, active: at('/app/time/reports'), icon: 'reports' },
          ],
        },
        appSettingsGroup('/app/time/settings'),
      ];

    case 'send':
      return [
        {
          items: [
            { href: '/app/send', label: labels.send.documents, active: pathname === '/app/send' || at('/app/send/documents') || at('/app/send/new'), icon: 'send' },
            // Anclajes del tour de Send (lib/tours/send.ts).
            { href: '/app/send/spaces', label: labels.send.spaces, active: at('/app/send/spaces'), icon: 'folder', tour: 'send-spaces' },
            ...(labels.send.contacts ? [{ href: '/app/send/contacts', label: labels.send.contacts, active: at('/app/send/contacts'), icon: 'contacts' as const }] : []),
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/send/analytics', label: labels.send.analytics, active: at('/app/send/analytics'), icon: 'reports', tour: 'send-analytics' }],
        },
        appSettingsGroup('/app/send/settings'),
      ];

    case 'inbox': {
      const l = labels.inbox;
      const view = (v: string) => pathname === `/app/inbox/v/${v}`;
      return [
        {
          items: [
            // Carpetas propias debajo (InboxBranch en el hueco #side-branch).
            { href: '/app/inbox', label: l.inbox, active: pathname === '/app/inbox' || at('/app/inbox/agents') || ['whatsapp', 'email', 'groups', 'unread', 'pinned'].some(view), icon: 'inbox', branch: true },
            { href: '/app/inbox/v/reply', label: l.reply, active: view('reply'), icon: 'chat' },
            { href: '/app/inbox/v/waiting', label: l.waiting, active: view('waiting'), icon: 'timeoff' },
            // Los chats con contactos internos (lib/internal-contacts.ts): fuera de Por responder, en su vista.
            ...(l.internal ? [{ href: '/app/inbox/v/internal', label: l.internal, active: view('internal'), icon: 'people' as const }] : []),
            { href: '/app/inbox/v/snoozed', label: l.snoozed, active: view('snoozed'), icon: 'clock' },
            { href: '/app/inbox/v/scheduled', label: l.scheduled, active: view('scheduled'), icon: 'send' },
            // Los chats con un borrador sin mandar (también los de la IA).
            ...(l.drafts ? [{ href: '/app/inbox/v/drafts', label: l.drafts, active: view('drafts'), icon: 'notes' as const }] : []),
            // Los chats donde escribiste, por tu último mensaje (como Enviados de Gmail y Superhuman).
            ...(l.sent ? [{ href: '/app/inbox/v/sent', label: l.sent, active: view('sent'), icon: 'check' as const }] : []),
            // Sacados de Inbox vive adentro de Archivados (components/inbox/RemovedList.tsx).
            { href: '/app/inbox/v/archived', label: l.done, active: view('done') || view('archived') || view('removed'), icon: 'archive' },
            { href: '/app/inbox/contacts', label: l.contacts, active: at('/app/inbox/contacts'), icon: 'contacts' },
            // Los estados de WhatsApp (historias de 24 h) de los contactos de tus cuentas.
            ...(l.status ? [{ href: '/app/inbox/status', label: l.status, active: at('/app/inbox/status'), icon: 'status' as const }] : []),
            // Hilos que compañeros del workspace compartieron con la persona (lib/inbox/team.ts).
            ...(l.shared ? [{ href: '/app/inbox/shared', label: l.shared, active: at('/app/inbox/shared'), icon: 'groups' as const }] : []),
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/inbox/analytics', label: l.analytics, active: at('/app/inbox/analytics'), icon: 'reports' }],
        },
        // Con el anclaje del tour de Inbox (lib/tours/inbox.ts).
        { items: [{ href: '/app/inbox/settings', label: labels.appSettings, active: at('/app/inbox/settings'), icon: 'settings', tour: 'inbox-settings' }] },
      ];
    }
    case 'fleet':
      return [
        {
          items: [
            { href: '/app/fleet', label: labels.fleet.now, active: pathname === '/app/fleet', icon: 'fleet' },
            { href: '/app/fleet/chats', label: labels.fleet.chats, active: at('/app/fleet/chats'), icon: 'chat' },
            { href: '/app/fleet/prs', label: labels.fleet.prs, active: at('/app/fleet/prs'), icon: 'pullRequest' },
            { href: '/app/fleet/deploys', label: labels.fleet.deploys, active: at('/app/fleet/deploys'), icon: 'deploy' },
          ],
        },
        appSettingsGroup('/app/fleet/settings'),
      ];
    case 'relay':
      return [
        {
          items: [
            { href: '/app/relay', label: labels.relay.overview, active: pathname === '/app/relay', icon: 'overview' },
            { href: '/app/relay/keys', label: labels.relay.keys, active: at('/app/relay/keys'), icon: 'key' },
            { href: '/app/relay/playground', label: labels.relay.playground, active: at('/app/relay/playground'), icon: 'send' },
            { href: '/app/relay/webhooks', label: labels.relay.webhooks, active: at('/app/relay/webhooks'), icon: 'plug' },
            { href: '/app/relay/logs', label: labels.relay.logs, active: at('/app/relay/logs'), icon: 'lists' },
          ],
        },
        appSettingsGroup('/app/relay/settings'),
      ];
    // El navegador es una app de Mac: dentro de zerosoft solo tiene la lista de espera (/app/soon/browser).
    case 'browser':
      return [];
    case 'crew':
      return [
        {
          items: [
            { href: '/app/crew', label: labels.crew.workspaces ?? labels.crew.tasks, active: pathname === '/app/crew', icon: 'crew' },
            { href: '/app/crew/tasks', label: labels.crew.tasks, active: at('/app/crew/tasks') || at('/app/crew/t'), icon: 'tasks' },
          ],
        },
        appSettingsGroup('/app/crew/settings'),
      ];
    case 'calls':
      return [
        {
          items: [
            { href: '/app/calls', label: labels.calls.library, active: pathname === '/app/calls' || at('/app/calls/call'), icon: 'calls' },
            { href: '/app/calls/upcoming', label: labels.calls.upcoming, active: at('/app/calls/upcoming'), icon: 'calendar' },
            { href: '/app/calls/deals', label: labels.calls.deals, active: at('/app/calls/deals'), icon: 'deals' },
            { href: '/app/calls/ask', label: labels.calls.ask, active: at('/app/calls/ask'), icon: 'assistant' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/calls/analytics', label: labels.calls.analytics, active: at('/app/calls/analytics'), icon: 'reports' }],
        },
        appSettingsGroup('/app/calls/settings'),
      ];

    case 'sign': {
      const s = labels.sign;
      return [
        {
          items: [
            { href: '/app/sign', label: s.home, active: pathname === '/app/sign' || at('/app/sign/envelopes') || at('/app/sign/new'), icon: 'sign' },
            { href: '/app/sign/templates', label: s.templates, active: at('/app/sign/templates'), icon: 'templates' },
          ],
        },
      ];
    }

    case 'shop':
      return [
        {
          items: [
            { href: '/app/shop', label: labels.shop.home, active: pathname === '/app/shop', icon: 'overview' },
            // Devoluciones y carritos abandonados son pestañas de Pedidos; órdenes de compra, de Inventario; reportes, de Analytics.
            { href: '/app/shop/orders', label: labels.shop.orders, active: at('/app/shop/orders') || at('/app/shop/returns') || at('/app/shop/abandoned'), icon: 'inbox' },
            { href: '/app/shop/products', label: labels.shop.products, active: at('/app/shop/products'), icon: 'products' },
            { href: '/app/shop/collections', label: labels.shop.collections, active: at('/app/shop/collections'), icon: 'lists' },
            { href: '/app/shop/inventory', label: labels.shop.inventory, active: at('/app/shop/inventory') || at('/app/shop/purchase-orders'), icon: 'bulk' },
            { href: '/app/shop/customers', label: labels.shop.customers, active: at('/app/shop/customers'), icon: 'contacts' },
            { href: '/app/shop/discounts', label: labels.shop.discounts, active: at('/app/shop/discounts'), icon: 'discounts' },
            ...(labels.shop.pages ? [{ href: '/app/shop/pages', label: labels.shop.pages, active: at('/app/shop/pages'), icon: 'docs' as const }] : []),
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/shop/analytics', label: labels.shop.analytics, active: at('/app/shop/analytics') || at('/app/shop/reports'), icon: 'reports' }],
        },
        appSettingsGroup('/app/shop/settings'),
      ];

    case 'social':
      return [
        {
          items: [
            { href: '/app/social', label: labels.social.calendar, active: pathname === '/app/social' || at('/app/social/calendar'), icon: 'calendar' },
            // Anclajes del tour de Social (lib/tours/social.ts).
            { href: '/app/social/posts', label: labels.social.posts, active: at('/app/social/posts') || at('/app/social/posts/new'), icon: 'lists', tour: 'social-posts' },
            { href: '/app/social/inbox', label: labels.social.inbox, active: at('/app/social/inbox'), icon: 'inbox', tour: 'social-inbox' },
            { href: '/app/social/library', label: labels.social.library, active: at('/app/social/library'), icon: 'templates' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/social/analytics', label: labels.social.analytics, active: at('/app/social/analytics'), icon: 'reports', tour: 'social-analytics' }],
        },
        {
          items: [
            { href: '/app/social/accounts', label: labels.social.accounts, active: at('/app/social/accounts'), icon: 'social', tour: 'social-accounts' },
            { href: '/app/social/settings', label: labels.social.settings, active: at('/app/social/settings'), icon: 'settings', tour: 'social-settings' },
          ],
        },
      ];

    case 'people': {
      const pl = labels.people;
      const peopleDetail = /^\/app\/people\/emp_/.test(pathname);
      return [
        {
          items: [
            { href: '/app/people', label: pl.directory, active: pathname === '/app/people' || peopleDetail, icon: 'people' },
            // Anclajes del tour de People (lib/tours/people.ts).
            { href: '/app/people/org', label: pl.org, active: at('/app/people/org'), icon: 'orgchart', tour: 'people-org' },
            { href: '/app/people/time-off', label: pl.timeOff, active: at('/app/people/time-off'), icon: 'timeoff', tour: 'people-time-off' },
            { href: '/app/people/onboarding', label: pl.onboarding, active: at('/app/people/onboarding'), icon: 'tasks' },
            { href: '/app/people/reviews', label: pl.reviews, active: at('/app/people/reviews'), icon: 'insights', tour: 'people-reviews' },
          ],
        },
        {
          section: labels.insights,
          items: [
            { href: '/app/people/reports', label: pl.reports, active: at('/app/people/reports'), icon: 'reports' },
            { href: '/app/people/welcome', label: pl.welcome, active: at('/app/people/welcome'), icon: 'help' },
          ],
        },
        appSettingsGroup('/app/people/settings', { tour: 'people-settings' }),
      ];
    }

    case 'books':
      return [
        { items: [{ href: '/app/books', label: labels.books.overview, active: pathname === '/app/books', icon: 'overview' }] },
        {
          section: labels.books.sales,
          items: [
            { href: '/app/books/invoices', label: labels.books.invoices, active: at('/app/books/invoices'), icon: 'quotes' },
            { href: '/app/books/credit-notes', label: labels.books.creditNotes, active: at('/app/books/credit-notes'), icon: 'lists' },
            { href: '/app/books/recurring', label: labels.books.recurring, active: at('/app/books/recurring'), icon: 'cycles' },
            { href: '/app/books/quotes', label: labels.books.quotes, active: at('/app/books/quotes'), icon: 'deals' },
            { href: '/app/books/batch-payments', label: labels.books.batchPayments, active: at('/app/books/batch-payments'), icon: 'tasks' },
          ],
        },
        {
          section: labels.books.purchases,
          items: [
            { href: '/app/books/bills', label: labels.books.bills, active: at('/app/books/bills'), icon: 'inbox' },
            { href: '/app/books/expenses', label: labels.books.expenses, active: at('/app/books/expenses'), icon: 'receipt' },
            { href: '/app/books/purchase-orders', label: labels.books.purchaseOrders, active: at('/app/books/purchase-orders'), icon: 'bulk' },
          ],
        },
        {
          items: [
            { href: '/app/books/contacts', label: labels.books.contacts, active: at('/app/books/contacts'), icon: 'contacts' },
            { href: '/app/books/items', label: labels.books.items, active: at('/app/books/items'), icon: 'products' },
            { href: '/app/books/banking', label: labels.books.banking, active: at('/app/books/banking'), icon: 'bank' },
          ],
        },
        {
          section: labels.books.accounting,
          items: [
            { href: '/app/books/accounts', label: labels.books.accounts, active: at('/app/books/accounts'), icon: 'objects' },
            { href: '/app/books/journal', label: labels.books.journal, active: at('/app/books/journal'), icon: 'books' },
            { href: '/app/books/fixed-assets', label: labels.books.fixedAssets, active: at('/app/books/fixed-assets'), icon: 'archive' },
            { href: '/app/books/budgets', label: labels.books.budgets, active: at('/app/books/budgets'), icon: 'forecast' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/books/reports', label: labels.books.reports, active: at('/app/books/reports'), icon: 'reports' }],
        },
        appSettingsGroup('/app/books/settings'),
      ];
    case 'forms':
      return [
        {
          items: [
            { href: '/app/forms', label: labels.forms.forms, active: pathname === '/app/forms' || /^\/app\/forms\/fm_/.test(pathname), icon: 'forms' },
            { href: '/app/forms/new', label: labels.forms.templates, active: at('/app/forms/new'), icon: 'templates' },
          ],
        },
        {
          section: labels.insights,
          items: [{ href: '/app/forms/analytics', label: labels.forms.analytics, active: at('/app/forms/analytics'), icon: 'reports' }],
        },
        appSettingsGroup('/app/forms/settings'),
      ];

    // Shell genérico (inicio y ajustes).
    case 'talk': {
      const base = `/app/${product}`;
      return [
        { items: [{ href: base, label: labels[product].home, active: at(base) && !at(`${base}/settings`) && !at(`${base}/analytics`), icon: product }] },
        ...(labels.talk.analytics
          ? [{ section: labels.insights, items: [{ href: `${base}/analytics`, label: labels.talk.analytics, active: at(`${base}/analytics`), icon: 'reports' as const, tour: 'talk-analytics' }] }]
          : []),
        // Anclajes del tour de Talk (lib/tours/talk.ts).
        appSettingsGroup(`${base}/settings`, { tour: 'talk-settings' }),
      ];
    }

    case 'link':
    default:
      return [
        { items: [{ href: LINK_OVERVIEW_HREF, label: labels.link.overview, active: pathname === LINK_OVERVIEW_HREF, icon: 'overview' }] },
        {
          section: labels.linksSection,
          items: [
            {
              href: '/app/links',
              label: labels.link.links,
              active:
                at('/app/links') &&
                pathname !== LINK_OVERVIEW_HREF &&
                !isNewLinkPath(pathname) &&
                !at('/app/links/bio') &&
                !at('/app/links/analytics') &&
                !at('/app/links/domains') &&
                !at('/app/links/settings'),
              icon: 'links',
            },
            // Una sola entrada para crear: Un link / En lote / Importar son pestañas de /app/links/new.
            { href: '/app/links/new', label: labels.link.new, active: isNewLinkPath(pathname), icon: 'newLink' },
            { href: '/app/links/bio', label: labels.link.bio, active: at('/app/links/bio'), icon: 'contacts' },
            { href: '/app/links/analytics', label: labels.link.analytics, active: at('/app/links/analytics'), icon: 'reports' },
          ],
        },
        {
          section: labels.workspace,
          items: [
            {
              href: '/app/links/settings',
              label: labels.appSettings,
              // Dominios, importar y exportar son pestañas de los ajustes de Link (/app/links/domains redirige).
              active: at('/app/links/settings') || at('/app/links/domains'),
              icon: 'settings',
            },
          ],
        },
      ];
  }
}

/**
 * "+ Nuevo" sin menú: en Lines e Inbox el botón abre directo el panel de chat
 * nuevo (como el lápiz de WhatsApp Web), y el grupo o el correo nuevos son
 * filas de ese panel. Null en el resto de las apps, que muestran el menú.
 */
export function directNewItem(product: AppProduct, labels: SidebarLabels): NavItem | null {
  if (product === 'groups') return { href: '/app/lines/inbox?new=1', label: labels.newChat ?? labels.new, icon: 'chat', active: false };
  if (product === 'inbox') return { href: '/app/inbox?new=1', label: labels.newChat ?? labels.inbox.compose, icon: 'inbox', active: false };
  return null;
}

/** Acciones del menú "+ Nuevo": cada una crea algo (ruta /new o ?new=1). */
export function buildNewItems(product: AppProduct, labels: SidebarLabels, opts: { docsCanCreate?: boolean; pathname?: string } = {}): NavItem[] {
  // Un miembro de solo lectura en Docs no ve "Nueva página" (crearla le daría error).
  if (opts.docsCanCreate === false) return buildNewItems(product, labels).filter((i) => !i.href.startsWith('/app/docs'));
  const item = (href: string, label: string, icon: IconName): NavItem => ({ href, label, icon, active: false });
  switch (product) {
    case 'voice':
      return [item('/app/voice?new=1', labels.voice.newMeeting, 'voice')];
    case 'hiring':
      return [item('/app/hiring/jobs/new', labels.hiring.newJob, 'hiring')];
    case 'time':
      return [item('/app/time?new=1', labels.time.track, 'clock')];
    case 'send':
      return [item('/app/send/new', labels.send.newDocument, 'send')];
    case 'inbox':
      return [item('/app/inbox?new=1', labels.inbox.compose, 'inbox')];
    case 'calls':
      return [item('/app/calls?new=1', labels.calls.newCall, 'calls')];
    case 'fleet':
      return [item('/app/fleet/settings?new=1#agents', labels.fleet.connect, 'plug')];
    case 'relay':
      return [item('/app/relay/keys?new=1', labels.relay.newKey, 'key')];
    case 'browser':
      return [];
    case 'crew':
      return [item('/app/crew?new=1', labels.crew.newWorkspace ?? labels.crew.newTask, 'crew'), item('/app/crew/tasks?new=1', labels.crew.newTask, 'tasks')];
    case 'sign':
      return [item('/app/sign/new', labels.sign.newEnvelope, 'sign')];
    case 'analytics':
      return labels.bi
        ? [
            item('/app/analytics/questions/new', labels.bi.newQuestion, 'insights'),
            item('/app/analytics/questions/new?mode=sql&new=1', labels.bi.newSql, 'sql'),
            item('/app/analytics?new=1', labels.bi.newDashboard, 'dashboards'),
          ]
        : [];
    case 'pulse':
      return [
        item('/app/pulse/insights/new', labels.analytics.newInsight, 'insights'),
        item('/app/pulse/dashboards?new=1', labels.analytics.dashboards, 'dashboards'),
        item('/app/pulse/flags?new=1', labels.analytics.flags, 'flag'),
        item('/app/pulse/surveys?new=1', labels.analytics.surveys, 'forms'),
      ];
    case 'home':
    case 'talk':
      // Sin app activa: crear lo más común de cada una.
      return [
        item('/app/links/new', labels.newLink, 'newLink'),
        item('/app/crm/contacts/new', labels.newContact, 'contacts'),
        item('/app/docs?new=1', labels.newDocPage, 'docs'),
        item('/app/track/teams/new', labels.newProject, 'lists'),
        item('/app/calendar/event-types/new', labels.newEventType, 'tasks'),
        item('/app/notes?new=1', labels.notes.newNote, 'notes'),
      ];
    case 'crm':
      return [
        item('/app/crm/contacts/new', labels.newContact, 'contacts'),
        item('/app/crm/companies/new', labels.newCompany, 'companies'),
        item('/app/crm/deals/new', labels.newDeal, 'deals'),
        item('/app/crm/tasks?new=1', labels.newTask, 'tasks'),
      ];
    case 'docs':
      return [item('/app/docs?new=1', labels.newDocPage, 'docs')];
    case 'calendar':
      return [item('/app/calendar/event-types/new', labels.newEventType, 'tasks')];
    case 'track': {
      // Como Linear: primero el issue (C, en el contexto de la página), después un project
      // del team en el que se está y al final un team nuevo.
      const path = opts.pathname && opts.pathname.startsWith('/app/track') ? opts.pathname : '/app/track';
      const teamKey = /^\/app\/track\/team\/([^/?#]+)/.exec(path)?.[1];
      return [
        item(`${path}?newIssue=1`, labels.track.newIssue ?? labels.newTask, 'tasks'),
        item(teamKey ? `/app/track/projects/new?team=${encodeURIComponent(teamKey)}` : '/app/track/projects/new', labels.track.newPlan ?? labels.newProject, 'plans'),
        item('/app/track/teams/new', labels.track.newTeam ?? labels.newProject, 'lists'),
      ];
    }
    case 'chat':
      return [item('/app/chat/widgets/new', labels.newWidget, 'chat')];
    case 'flow':
      return [item('/app/flow?new=1', labels.newFlow, 'flow')];
    case 'notes':
      return [item('/app/notes?new=1', labels.notes.newNote, 'notes')];
    case 'board':
      return [item('/app/board?new=1', labels.board.newBoard, 'board')];
    case 'rec':
      return [item('/app/rec/new', labels.rec.newVideo, 'rec')];
    case 'design':
      return [item('/app/design?new=1', labels.design.newDesign, 'design')];
    case 'shop':
      return [item('/app/shop/products/new', labels.shop.newProduct, 'products')];
    case 'agents':
      return [item('/app/agents?new=1', labels.newAgent, 'agents')];
    case 'robots':
      return [item('/app/robots?new=1', labels.newRobot, 'robots')];
    case 'groups':
      return [
        ...(labels.newChat ? [item('/app/lines/inbox?new=1', labels.newChat, 'chat')] : []),
        item('/app/lines/list?new=1', labels.newGroup, 'groups'),
      ];
    case 'social':
      return [item('/app/social/posts/new', labels.social.newPost, 'social')];
    case 'people':
      return [item('/app/people?new=1', labels.people.newPerson, 'people'), item('/app/people/time-off?new=1', labels.people.timeOff, 'timeoff')];
    case 'books':
      return [item('/app/books/invoices/new', labels.books.newInvoice, 'books')];
    case 'forms':
      return [item('/app/forms/new', labels.forms.newForm, 'forms')];
    case 'link':
    default:
      return [item('/app/links/new', labels.newLink, 'newLink')];
  }
}
