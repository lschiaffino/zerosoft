/**
 * Qué rutas NO entran al catálogo del MCP, con la razón, y correcciones a la
 * clase (lectura/escritura/destructiva) que el generador deduce.
 * Es .mjs porque lo leen scripts/mcp-catalog.mjs y el test de cobertura.
 *
 * Una ruta nueva entra sola al regenerar el catálogo salvo que coincida acá;
 * tests/unit/mcp-catalog.test.ts falla si una ruta no está en ninguno de los dos.
 */
const FAMILY_APPS = {
  crm: 'crm', chat: 'chat', groups: 'groups', agents: 'agents', flow: 'flow', flows: 'flow', robots: 'robots', track: 'track',
  links: 'link', link: 'link', docs: 'docs', notes: 'notes', calendar: 'cal', boards: 'board',
  voice: 'voice', rec: 'rec', talk: 'talk', design: 'design', shop: 'shop', analytics: 'pulse', bi: 'analytics', social: 'social',
  hiring: 'hiring', people: 'people', books: 'books', sign: 'sign', forms: 'forms', send: 'send', inbox: 'inbox', calls: 'calls', fleet: 'fleet', time: 'time', crew: 'crew', relay: 'relay',
};

/** App de una ruta de API; 'workspace' para lo que no es de una app (equipo, avisos, búsqueda). */
export function appOfPath(url) {
  const seg = url.split('/').slice(2);
  const fam = seg[0] === 'v1' ? seg[1] : seg[0];
  return FAMILY_APPS[fam] ?? 'workspace';
}

const AUTH = 'login, session or OAuth endpoint: it mints credentials, so it stays out of reach of a token';
const CREDS = 'creates or reveals a credential (API key, client token, signing secret): a token must not be able to mint another one';
const CRON = 'cron: authenticated by CRON_SECRET, not by a person';
const INGEST = 'ingest: public SDK or write-key endpoint, no person behind it';
const INBOUND = 'inbound webhook from a third party, authenticated by a signature or secret in the URL';
const PUBLIC = 'public visitor flow, authenticated by a token in the URL or by nothing: it does not act as the logged-in person';
const STATIC = 'static asset or image generator, no data';
const BROWSER = 'browser redirect flow to connect a third party: it needs the person in a browser with cookies';
const REALTIME = 'realtime stream or collaboration channel that never ends: use the read operations instead';
const SELF = 'another MCP or the OAuth server itself: no recursion';
const UPLOAD = 'direct-to-Blob upload handshake for browsers; it returns a client upload token. Use the multipart operation of the app or a URL';
const ACCOUNT = 'workspace ownership or account-level change with no safe confirmation design over a token: do it in Settings';
const STAFF = 'zerosoft staff tool (ADMIN_EMAILS) or the signed roadmap ingest, not part of any customer workspace';
const ASSISTANT = 'nested assistant (a streaming model loop with its own tools and confirmations): Claude calls the operations directly';

/**
 * Lo que crea una credencial, una URL que funciona como credencial o guarda las
 * keys de un tercero: sobrevive a la conexión, así que se hace desde la web. El
 * cliente recibe un error que dice dónde. [regex, dónde, métodos opcionales,
 * por qué opcional (si no es la razón general)].
 */
export const WEB_ONLY_RULES = [
  // Lo que muestra una grabación no llega a un modelo: se mira en la web.
  [/^\/api\/analytics\/replay\/\[id\]\/chunks$/, 'Analytics, Recordings'],
  [/^\/api\/teams\/invites(\/|$)/, 'Settings, Members', ['POST', 'DELETE', 'PATCH']],
  [/^\/api\/groups\/numbers$/, 'Lines settings', ['POST']],
  [/^\/api\/groups\/numbers\/\[id\]$/, 'Lines settings', ['PATCH']],
  [/^\/api\/import\/jobs$/, 'Settings, Import', ['POST']],
  [/^\/api\/crm\/import\/jobs$/, 'CRM import', ['POST']],
  [/^\/api\/links\/import$/, 'Link settings', ['POST']],
  [/^\/api\/talk\/channels\/\[id\]\/hooks$/, 'Talk, channel settings'],
  [/^\/api\/talk\/commands$/, 'Talk settings'],
  [/^\/api\/talk\/guests$/, 'Talk settings', ['POST']],
  [/^\/api\/groups\/webhooks(\/|$)/, 'Lines settings'],
  // Importar de Periskope: archivo CSV que sube un admin con vista previa; se hace desde Ajustes.
  [/^\/api\/groups\/periskope$/, 'Lines settings, Move from Periskope'],
  [/^\/api\/groups\/integrations(\/|$)/, 'Lines settings', ['POST', 'DELETE']],
  // HubSpot: guarda el token de la private app; vincular chats y registrar la conversación sí entran.
  [/^\/api\/groups\/hubspot$/, 'Lines settings, Integrations', ['POST', 'DELETE']],
  // CRM › sync con HubSpot: guarda (o borra) la clave de HubSpot del workspace; se hace desde Ajustes.
  [/^\/api\/crm\/hubspot-sync$/, 'CRM settings, Integrations', ['POST', 'DELETE']],
  // CRM › sync con HubSpot › conflictos: lee valores de los dos lados y los resuelve (también en tanda); lo decide un admin en Ajustes.
  [/^\/api\/crm\/hubspot-sync\/conflicts$/, 'CRM settings, Integrations', ['POST']],
  // Fleet: guarda tokens de GitHub y Vercel, o crea el token del hook (se ve una sola vez): desde la web.
  [/^\/api\/fleet\/connections$/, 'Fleet settings', ['POST']],
  [/^\/api\/fleet\/vercel-teams$/, 'Fleet settings'],
  [/^\/api\/fleet\/tokens$/, 'Fleet settings', ['POST']],
  [/^\/api\/webhooks$/, 'Settings, API and webhooks', ['POST']],
  [/^\/api\/webhooks\/\[id\]$/, 'Settings, API and webhooks', ['PATCH']],
  [/^\/api\/webhooks\/\[id\]\/test$/, 'Settings, API and webhooks'],
  [/^\/api\/webhooks\/deliveries\/\[id\]\/resend$/, 'Settings, API and webhooks'],
  [/^\/api\/track\/agent-apps(\/|$)/, 'Track settings'],
  [/^\/api\/track\/github$/, 'Track settings'],
  [/^\/api\/track\/integrations\/\[provider\]$/, 'Track settings'],
  // Linear: guarda la key o el token de Linear y arranca imports; se maneja desde Ajustes.
  [/^\/api\/track\/integrations\/linear$/, 'Track settings, Integrations', ['POST', 'PATCH', 'DELETE']],
  // Pedidos desde Slack: decide qué canales le mandan pedidos a un team (y adónde vuelven sus avisos); desde la web.
  [/^\/api\/track\/integrations\/slack\/asks$/, 'Track, team settings, Integrations', ['POST', 'DELETE']],
  // Microsoft Teams: guarda la URL de un webhook entrante (una credencial) y el token de seguridad del outgoing webhook; desde la web.
  [/^\/api\/track\/integrations\/msteams$/, 'Track settings, Integrations, Microsoft Teams', ['POST']],
  // Responderle por email a quien pidió un issue: le escribe a alguien de afuera; se hace desde el issue en la web.
  [/^\/api\/track\/email-replies$/, 'Track, the issue (Requester, Reply by email)', ['POST'], 'sends an email to someone outside the workspace, on behalf of the person'],
  [/^\/api\/chat\/widgets\/\[id\]\/identity$/, 'Chat, widget settings'],
  [/^\/api\/crm\/apps\/\[app\](\/|$)/, 'CRM settings'],
  [/^\/api\/crm\/email-settings$/, 'CRM settings', ['PATCH']],
  // Igual que Notes: la dirección BCC es una credencial que dura más que la conexión; se rota en la web.
  [/^\/api\/crm\/bcc-address$/, 'CRM settings, Integrations', ['POST']],
  [/^\/api\/crm\/import\/invite$/, 'CRM import'],
  [/^\/api\/links\/integrations$/, 'Link settings', ['POST', 'DELETE']],
  [/^\/api\/links\/publishable-key$/, 'Link settings', ['POST']],
  [/^\/api\/links\/shares$/, 'Link, the link itself', ['POST']],
  [/^\/api\/analytics\/shares(\/\[id\])?$/, 'Analytics, the public link and its passwords', ['POST', 'PATCH']],
  [/^\/api\/bi\/shares$/, 'Analytics, the question or dashboard', ['POST']],
  [/^\/api\/bi\/databases(\/\[id\])?$/, 'Analytics, Data', ['POST', 'PATCH']],
  [/^\/api\/flow\/credentials(\/|$)/, 'Settings, Connections', ['POST', 'PATCH', 'DELETE']],
  [/^\/api\/agents\/\[id\]\/secrets(\/|$)/, 'Agents, the agent settings', ['POST', 'DELETE']],
  [/^\/api\/agents\/\[id\]\/mcp(\/|$)/, 'Agents, the agent settings', ['POST', 'PATCH']],
  [/^\/api\/agents\/\[id\]\/integrations$/, 'Agents, the agent settings', ['POST', 'DELETE']],
  [/^\/api\/social\/(connect|bluesky)$/, 'Social settings', ['POST']],
  [/^\/api\/notes\/email-address$/, 'Notes settings', ['POST']],
  // Igual que Notes: una dirección de entrada es una credencial que dura más que la conexión; se crea y se rota en la web.
  [/^\/api\/track\/projects\/\[id\]\/email-intake$/, 'Track, team settings', ['POST', 'PATCH']],
  [/^\/api\/rec\/videos\/\[id\]\/rotate-share$/, 'Rec, the video'],
  // Un link de Send abre un documento sin cuenta y sigue andando al desconectar: se crea y se afloja en la web.
  [/^\/api\/send\/documents\/\[id\]\/links$/, 'Send, the document', ['POST']],
  [/^\/api\/send\/spaces\/\[id\]\/links$/, 'Send, the space', ['POST']],
  [/^\/api\/send\/links\/\[id\]$/, 'Send, the link', ['PATCH']],
  // Lo que cambia qué muestra un link vivo, o a quién: documentos del espacio, acceso por persona, archivo y marca del visor.
  [/^\/api\/send\/spaces\/\[id\]$/, 'Send, the space', ['PATCH']],
  [/^\/api\/send\/spaces\/\[id\]\/access$/, 'Send, the space', ['PUT', 'DELETE']],
  [/^\/api\/send\/documents\/\[id\]\/versions$/, 'Send, the document', ['POST']],
  [/^\/api\/send\/settings$/, 'Send settings', ['PUT']],
  // La tarjeta de contacto publica el teléfono y el email de la persona en sus links vivos: se cambia en la web.
  [/^\/api\/send\/settings\/contact$/, 'Send settings, Your contact card', ['PUT']],
  // Un link público abre la grabación sin cuenta: se prende en la web.
  [/^\/api\/calls\/calls\/\[id\]\/share$/, 'Calls, the call', ['POST']],
  [/^\/api\/boards\/\[id\]\/share$/, 'Board, the board'],
  [/^\/api\/notes\/\[id\]\/share$/, 'Notes, the note'],
  [/^\/api\/design\/designs\/\[id\]\/share$/, 'Design, the design', ['PUT']],
  [/^\/api\/voice\/sessions\/\[id\]\/share$/, 'Voice, the session', ['PUT', 'DELETE']],
  [/^\/api\/docs\/pages\/\[id\]\/share(\/|$)/, 'Docs, the page', ['POST', 'PATCH', 'DELETE']],
  [/^\/api\/docs\/sync(\/|$)/, 'Docs settings', ['POST', 'PATCH']],
  [/^\/api\/books\/documents\/\[id\]\/link$/, 'Books, the document'],
  [/^\/api\/books\/settings\/(payments|einvoice)$/, 'Books settings', ['PATCH']],
  [/^\/api\/shop\/payments$/, 'Shop settings', ['PUT']],
  [/^\/api\/calendar\/payments$/, 'Cal settings', ['PUT']],
  [/^\/api\/calendar\/(icloud|zoom|sms)$/, 'Cal settings', ['POST']],
];

export function webOnlyWhere(url, method) {
  for (const [re, where, methods] of WEB_ONLY_RULES) {
    if (re.test(url) && (!methods || methods.includes(method))) return where;
  }
  return null;
}

/** Regla: [regex del path, razón, métodos opcionales]. La primera que coincide gana. */
export const EXCLUDE_RULES = [
  // Exportaciones programadas de Lines (lib/chat-exports.ts): mandan por mail, cada día, semana o mes, datos de clientes
  // del workspace. Se arman en Ajustes de Lines; la ruta además rechaza los tokens delegados.
  [/^\/api\/groups\/exports$/, 'scheduled emails with CSV exports of customer data from the workspace: set them up in Lines Settings'],
  // Contactos internos (lib/internal-contacts.ts): la lista de teléfonos del equipo cambia lo que espera respuesta para
  // todas las personas del workspace (también en su Inbox): se administra solo en Ajustes, nunca con un token.
  [/^\/api\/groups\/internal$/, 'workspace list of internal phone numbers and email domains that changes what every member sees as waiting: manage it in Lines Settings'],
  // Login, sesión y OAuth
  [/^\/api\/auth(\/|$)/, AUTH],
  [/^\/api\/desktop\/(login|token)$/, AUTH],
  // Seguridad y datos de la cuenta (dos pasos, sesiones, registro, exportar, borrar): solo desde Ajustes.
  [/^\/api\/account(\/|$)/, ACCOUNT],
  [/^\/api\/gate$/, 'password gate of a public link: it issues a browser cookie'],
  [/^\/api\/oauth(\/|$)/, SELF],
  [/^\/api\/mcp(\/|$)/, SELF],
  [/^\/api\/v1\/[a-z-]+\/mcp$/, SELF],
  [/^\/api\/v1\/openapi\.json$/, STATIC],

  // Credenciales
  // /api/keys sí está: el MCP maneja las keys propias, con límites (app/api/keys/route.ts: sin Inbox, sin subir permisos, vencen).
  [/^\/api\/teams\/scim$/, CREDS],
  // SSO SAML: decide quién puede entrar al workspace (IdP, certificados, exigir SSO); se hace en la web, por un admin.
  [/^\/api\/teams\/saml$/, 'changes how people sign in to the workspace (SAML identity provider, certificates, required SSO): done in the web app by an owner or admin'],
  // El login SAML lo recorre el navegador de la persona con el IdP, sin sesión todavía.
  [/^\/api\/sso(\/|$)/, 'SAML sign-in endpoint driven by the browser and the identity provider, before there is a session'],
  // SCIM: lo llama el IdP (Okta, Entra) con un token SCIM del workspace, no una persona.
  [/^\/api\/scim(\/|$)/, 'SCIM provisioning endpoint for an identity provider, authenticated by a workspace SCIM token, not by a person'],
  [/^\/api\/analytics\/projects\/\[id\]\/secret$/, CREDS],
  [/^\/api\/books\/settings\/webhook-token$/, CREDS],
  [/^\/api\/crm\/voice\/token$/, CREDS],
  [/^\/api\/rec\/videos\/\[id\]\/upload-token$/, UPLOAD],
  [/^\/api\/send\/versions\/\[id\]\/(parts\/\[n\]|complete)$/, 'raw file parts sent by a browser upload: use the web app to upload a file'],
  [/^\/api\/boards\/\[id\]\/attachments$/, 'raw file bytes sent by a browser upload (a card on the board): use the web app to attach a file'],
  // lib/file-attachments.ts: subida directa a Blob privado (o bytes crudos en self-host) y el archivo binario.
  [/^\/api\/track\/issues\/\[id\]\/attachments\/(upload|finalize)$/, 'browser upload handshake for private attachments (Blob client token or raw file bytes): use the web app to attach a file'],
  [/^\/api\/track\/issues\/\[id\]\/attachments\/\[fileId\]$/, 'binary file for the web panel, not useful to a model and not to be read by one'],
  [/^\/api\/send\/versions\/\[id\]\/process$/, 'renders pages with a native canvas that is only deployed with the Send routes: the browser and the cron call it'],
  [/^\/api\/send\/versions\/\[id\]\/(pages\/\[page\]|file)$/, 'binary page image or file for the web panel, not useful to a model and not to be read by one'],
  [/^\/api\/calls\/calls\/\[id\]\/(parts\/\[n\]|complete)$/, 'raw file parts sent by a browser upload: use the web app to upload a recording'],
  [/^\/api\/calls\/calls\/\[id\]\/media$/, 'the recording bytes for the web player, not useful to a model and not to be read by one'],

  // Cron, ingest, webhooks entrantes
  [/^\/api\/cron(\/|$)/, CRON],
  [/^\/api\/rec\/mp4$/, 'machine endpoint for the microVM that builds the MP4 download: authenticated by a signed, short-lived URL, not by a person'],
  [/^\/api\/calendar\/reminders\/due$/, CRON],
  [/^\/api\/ingest(\/|$)/, INGEST],
  [/^\/api\/analytics\/flags\/evaluate$/, INGEST],
  [/^\/api\/(books|shop)\/webhooks(\/|$)/, INBOUND],
  [/^\/api\/calendar\/payments\/webhook(\/|$)/, INBOUND],
  [/^\/api\/crm\/stripe-webhook(\/|$)/, INBOUND],
  [/^\/api\/crm\/voice\/(consent|events|inbound|twiml)$/, INBOUND],
  [/^\/api\/links\/shopify-webhook$/, INBOUND],
  [/^\/api\/social\/webhooks(\/|$)/, INBOUND],
  [/^\/api\/track\/slack\/(commands|events|interactions)$/, INBOUND],
  [/^\/api\/track\/sentry\/webhook(\/|$)/, INBOUND],
  [/^\/api\/track\/intercom\/canvas$/, INBOUND],
  [/^\/api\/track\/msteams\/outgoing$/, INBOUND],
  [/^\/api\/track\/zendesk\/app$/, 'download of the Zendesk sidebar app (a zip an admin uploads to Zendesk), not useful to a model'],
  [/^\/api\/track\/github\/(webhook|app\/webhook)/, INBOUND],
  [/^\/api\/groups\/webhook(\/|$)/, INBOUND],
  [/^\/api\/groups\/hubspot\/webhook$/, INBOUND],
  [/^\/api\/groups\/hubspot\/fake$/, 'test-only fake of HubSpot (GROUPS_INTEGRATIONS_FAKE with NODE_ENV=test or an explicit demo): a 404 everywhere else'],
  [/^\/api\/talk\/(hooks\/\[token\]|commands\/respond)/, INBOUND],
  [/^\/api\/flow\/(hooks|resume|approvals)\/\[token\]$/, INBOUND],
  [/^\/api\/agents\/\[id\]\/(meta|slack)$/, INBOUND],
  [/^\/api\/agents\/voice$/, INBOUND],
  [/^\/api\/robots\/recordings\/\[id\]\/steps$/, 'recorder extension endpoint, authenticated by a recording token'],
  [/^\/api\/calls\/bot\//, 'called by the Calls recording bot (services/calls-bot) with the token of one job, not by a person'],
  [/^\/api\/status\/speed$/, 'speed beacon from the browser (status page speed section): timings only, nothing a person would ask for'],
  [/^\/api\/status\//, 'status watcher API (docs/status.md), authenticated by STATUS_AGENT_TOKEN, not by a person'],

  [/^\/api\/fleet\/ingest(\/|$)/, 'called by the Claude Code hook on the person\'s computer with a Fleet ingest token (zsf_), not by a person'],
  [/^\/api\/fleet\/(hook|install)$/, STATIC],
  [/^\/api\/fleet\/(stream|events)$/, REALTIME],
  // Crew (vista previa interna): lo que arranca, cambia o borra una tarea corre un agente con el token de GitHub de la
  // persona, y el diff y la salida muestran código privado. Por ahora solo desde la web; el MCP lista tareas y repos.
  [/^\/api\/crew\/stream$/, REALTIME],
  [/^\/api\/crew\/preview-proxy(\/|$)/, "the private preview host of a Crew workspace (the dev server running in its VM), reached by a browser with the preview's own signed cookie, never by a token"],
  [/^\/api\/crew\/(term|pty)$/, "an interactive terminal inside a person's Crew workspace VM (typing runs commands there): only from the web app, never from a token"],
  [/^\/api\/crew\/workspaces(\/\[id\](\/(pr|prompt|attention|preview|files))?)?$/, "creates, changes or deletes a Crew workspace (a VM with the person's own GitHub token and a terminal): done in the web app during the internal preview", ['POST', 'PATCH', 'PUT', 'DELETE']],
  [/^\/api\/crew\/workspaces(\/\[id\](\/(diff|pr-feedback|preview|chat|files))?)?$/, "shows a private Crew workspace and its code (the live diff, its files, the agent's conversation, the pull request's CI logs and comments): read in the web app during the internal preview", ['GET']],
  [/^\/api\/crew\/model-keys$/, "stores or removes the workspace's own model key for Crew agents (a secret, never returned): done in the web app during the internal preview"],
  [/^\/api\/crew\/tasks(\/\[id\](\/(cancel|pr|follow-up))?)?$/, "starts, changes or deletes a Crew task, which runs a coding agent with the person's own GitHub token: done in the web app during the internal preview", ['POST', 'PATCH', 'DELETE']],
  [/^\/api\/crew\/tasks\/\[id\](\/diff)?$/, "shows the private code of a Crew task (the diff and the agent output): read in the web app during the internal preview", ['GET']],
  [/^\/api\/crew\/tasks\/\[id\]\/pr-text$/, "writes a pull request title and description from the private diff of a Crew task with the model: done in the web app during the internal preview", ['POST']],
  [/^\/api\/crew\/tasks\/\[id\]\/pr-feedback$/, "reads the CI logs and review comments of a Crew task's private pull request with the person's own GitHub token: read in the web app during the internal preview", ['GET']],
  [/^\/api\/track\/issues\/\[id\]\/github\/\[linkId\]\/review$/, "reads the private diff of a linked pull request and posts a GitHub review with the person's own GitHub token from Fleet: done in the web app"],
  [/^\/api\/track\/reviews(\/\[owner\]\/\[repo\]\/\[number\])?$/, "reads pull requests that ask for your review and their private diffs, and posts GitHub reviews with the person's own GitHub token from Fleet: done in the web app"],

  // Relay (vista previa interna): el playground manda un WhatsApp de verdad con la sesión de la persona. Por una key o
  // por el MCP, el mismo envío es POST /api/v1/groups/messages.
  [/^\/api\/relay\/send$/, 'the Relay playground: sends a real WhatsApp message with the web session to show the request and the response. From a token, use POST /api/v1/groups/messages'],

  [/^\/api\/v1\/track\/agent-sessions(\/|$)/, 'authenticated by the token of a Track agent app (zsa_), not by a person'],

  // Público
  [/\/public(\/|$)/, PUBLIC],
  [/^\/api\/boards\/guest(\/|$)/, PUBLIC],
  [/^\/api\/board\/(unsubscribe|changelog)$/, PUBLIC],
  [/^\/api\/analytics\/(share-unlock|sub-unsubscribe)$/, PUBLIC],
  [/^\/api\/email\/unsubscribe$/, PUBLIC],
  [/^\/api\/track-updates-email\/unsubscribe$/, PUBLIC],
  [/^\/api\/daily-brief\/unsubscribe$/, PUBLIC],
  [/^\/api\/crm\/dashboards\/schedules\/unsubscribe$/, PUBLIC],
  [/^\/api\/social\/reports\/unsubscribe$/, PUBLIC],
  [/^\/api\/social\/reports\/preview$/, 'HTML preview of the report email for the browser; the same numbers come from GET /api/social/analytics'],
  [/^\/api\/calendar\/poll-votes\/\[token\]$/, PUBLIC],
  [/^\/api\/calendar\/bookings\/manage\/\[token\]$/, PUBLIC],
  [/^\/api\/calendar\/routing\/\[id\]\/route$/, PUBLIC],
  [/^\/api\/chat\/(csat|help|history|identify|messages|outbound|read|typing|unsubscribe|visitor)$/, PUBLIC],
  [/^\/api\/chat\/messages\/upload$/, PUBLIC],
  [/^\/api\/crm\/(d|v)\/\[token\]\//, PUBLIC],
  [/^\/api\/crm\/t(\/|$)/, PUBLIC],
  [/^\/api\/crm\/forms\/submit\//, PUBLIC],
  [/^\/api\/docs\/help\//, PUBLIC],
  [/^\/api\/docs\/site\/host$/, PUBLIC],
  [/^\/api\/rec\/v\//, PUBLIC],
  [/^\/api\/rec\/oembed$/, PUBLIC],
  [/^\/api\/tools(\/|$)/, 'public marketing tools with no account behind them'],
  [/^\/api\/v1\/links\/track\/open$/, PUBLIC],
  // Inbox: el pixel de la confirmación de lectura (lo carga el cliente de correo de quien recibe, no una persona).
  [/^\/api\/inbox\/o\/\[file\]$/, PUBLIC],

  // Estáticos
  [/^\/api\/og(\/|$)/, STATIC],
  [/^\/api\/pwa-icon(\/|$)/, STATIC],
  [/^\/api\/uploads(\/|$)/, STATIC],
  [/^\/api\/files(\/|$)/, 'binary file served behind the session and per-file permission, not useful to a model and not to be read by one'],
  [/^\/api\/(groups|inbox)\/contacts\/\[id\]\/picture$/, 'profile picture bytes for the web panel, not useful to a model and not to be read by one'],
  [/^\/api\/desktop\/update(\/|$)/, STATIC],
  // Chats bloqueados: un PIN de la persona y una cookie que abre la carpeta en ese navegador. Los chats bloqueados
  // quedan fuera del alcance de un token a propósito (lib/chat-lock.ts).
  [/^\/api\/(groups|inbox)\/chat-lock$/, 'chat lock: a personal PIN and a cookie that opens the locked chats in that browser; locked chats stay out of reach of a token on purpose'],
  [/^\/api\/version$/, STATIC],
  [/^\/api\/csp-report$/, 'Content-Security-Policy violation reports sent by the browser: no account data'],
  [/\/(embed|widget)\.js$/, STATIC],
  [/^\/api\/desktop\/badge$/, STATIC],
  [/^\/api\/desktop\/download$/, 'download button redirect that counts the click: a browser link, no data'],
  [/^\/api\/desktop\/hint$/, 'hides the desktop app card on Home: a UI preference with nothing to do over a token'],
  [/^\/api\/blog-cover(\/|$)/, STATIC],

  // Conectar terceros: redirect en el navegador
  [/^\/api\/integrations\/[a-z-]+\/(start|callback)$/, BROWSER],
  [/^\/api\/integrations\/linear\/connect$/, BROWSER],
  [/^\/api\/integrations\/linear\/webhook$/, INBOUND],
  [/^\/api\/track\/integrations\/linear\/fake$/, 'test-only fake of Linear (TRACK_LINEAR_FAKE with NODE_ENV=test or an explicit demo): a 404 everywhere else'],
  [/^\/api\/integrations\/notion\/webhook$/, INBOUND],
  [/^\/api\/docs\/notion\/fake$/, 'test-only fake of Notion (NOTION_IMPORT_FAKE with DEMO_MODE or NODE_ENV=test): a 404 everywhere else'],
  [/^\/api\/calendar\/outlook\/(start|callback)$/, BROWSER],
  [/^\/api\/social\/oauth\//, BROWSER],
  [/^\/api\/track\/slack\/(install|callback)$/, BROWSER],
  [/^\/api\/track\/github\/app\/(install|callback)$/, BROWSER],

  // Tiempo real
  [/^\/api\/(chat|talk)\/stream$/, REALTIME],
  [/^\/api\/docs\/collab$/, REALTIME],
  [/^\/api\/boards\/live$/, REALTIME],
  [/^\/api\/(inbox|groups|crm)\/live$/, REALTIME],
  [/^\/api\/voice\/events$/, REALTIME],

  // Subidas directas a Blob
  [/^\/api\/crm\/media\/upload$/, UPLOAD],
  [/^\/api\/voice\/upload$/, UPLOAD],
  [/^\/api\/import\/upload$/, UPLOAD],
  [/^\/api\/groups\/upload\/blob$/, UPLOAD],
  [/^\/api\/import\/jobs\/\[id\]\/chunk$/, UPLOAD],
  [/^\/api\/(docs\/pages|notes)\/\[id\]\/files\/blob$/, UPLOAD],

  // Cuenta y propiedad
  [/^\/api\/rec\/settings\/transfer$/, ACCOUNT],
  [/^\/api\/teams\/switch$/, 'changes the browser workspace of the person: use the switch_workspace tool, which only moves this connection'],
  [/^\/api\/teams\/apps$/, 'Settings, Workspace apps: who uses each app is decided by an admin in the browser'],
  [/^\/api\/teams\/(accept|join)$/, 'joining a workspace is the decision of the person, in the browser, with the invitation link'],
  [/^\/api\/teams$/, ACCOUNT, ['POST']],
  [/^\/api\/onboarding$/, 'first-run wizard of the browser session'],
  [/^\/api\/tours$/, 'guided tours of the browser interface (progress and opt-out)'],

  // Personal de zerosoft
  [/^\/api\/roadmap\/(ingest|merge)$/, STAFF],
  [/^\/api\/roadmap$/, STAFF, ['POST']],
  [/^\/api\/roadmap\/\[id\]$/, STAFF, ['PATCH']],
  [/^\/api\/changelog-entries(\/|$)/, STAFF],
  [/^\/api\/feedback\/\[id\](\/promote)?$/, STAFF],
  [/^\/api\/waitlist\/export$/, STAFF],
  [/^\/api\/waitlist$/, 'joining the waitlist of a coming-soon app is a step of the person, in the app or on the site'],
  [/^\/api\/apps\/blocked$/, 'answer of a blocked app (coming soon or turned off): it has nothing to do'],

  // Colas del navegador
  [/^\/api\/groups\/push\/pending$/, 'browser push queue: reading it consumes the notifications'],
  [/^\/api\/talk\/guests\/accept$/, 'accepting a guest invitation is a browser step of the invited person'],

  // Inbox (personal): mensajes privados de la persona, nunca al alcance de un agente. /api/v1/inbox solo acepta una
  // API key con un scope del Inbox tildado a propósito (OPT_IN_SCOPES en lib/api-scopes.ts), nunca el MCP.
  // Excepción: los webhooks personales (/api/v1/inbox/webhooks), que el MCP deja usar solo con una API key así.
  [/^\/api\/(v1\/)?inbox(\/(?!webhooks(\/|$))|$)/, 'personal inbox (WhatsApp and Gmail of one person): private messages stay out of reach of tokens and agents; the API also refuses delegated calls'],
  [/^\/api\/wa\/link-preview(\/image)?$/, 'link preview card (and its image) for a chat bubble in the browser; not a workspace operation'],
  [/^\/api\/track-updates-email$/, 'personal email preference (Track updates summary, set in Settings › Notifications); the API also refuses delegated calls'],
  [/^\/api\/track\/pulse-feeds(\/\[id\])?$/, "personal feeds of Track › Updates (one person's saved filters over teams, projects and initiatives in the browser); the updates themselves are readable through /api/track/updates"],
  [/^\/api\/track\/pulse-default$/,"workspace default cadence of the Track updates summary (Pulse), set by an admin in Track settings › Notifications; each person's own choice stays in Settings"],
  [/^\/api\/track\/notify-prefs\/push$/, "personal push notifications of Track (Track settings › Notifications): it subscribes one person's own browser and points their notifications at it; the API also refuses delegated calls"],
  [/^\/api\/track\/notify-prefs\/slack(\/confirm)?$/, "personal Slack direct messages of Track (Track settings › Notifications): it links one person's own Slack account and points their notifications at it; the API also refuses delegated calls"],
  [/^\/api\/chat-style$/, 'personal appearance setting of the chat screens (WhatsApp or zerosoft look); a browser preference'],

  // Asistente
  [/^\/api\/assistant\/chat$/, ASSISTANT],
  [/^\/api\/assistant\/files(\/\[id\])?$/, ASSISTANT],
  [/^\/api\/assistant\/actions\/\[id\]$/, ASSISTANT],
  [/^\/api\/teams\/access-request$/, 'asking for access to an app, or answering that request, is the decision of a person in the browser'],
  [/^\/api\/teams\/guest-of$/, 'leaving a workspace you are a guest of is the decision of the person, in the browser'],
  [/^\/api\/teams\/switch$/, 'checks the workspace of a browser tab: it means nothing outside that tab', ['GET']],
  [/^\/api\/voice\/dictate$/, 'warm-up of the desktop app while it records: answers 204 with no data', ['GET']],
];

export function excludeReason(url, method) {
  const where = webOnlyWhere(url, method);
  if (where) {
    // Una regla puede decir por qué (4.º elemento); si no, la razón general de lo que es solo de la web.
    const why = WEB_ONLY_RULES.find(([re, , methods]) => re.test(url) && (!methods || methods.includes(method)))?.[3];
    return why
      ? `${why}, so it is done in the web app (${where})`
      : `creates a credential or a capability URL, or stores third-party keys: it outlives the connection, so it is done in the web app (${where})`;
  }
  for (const [re, reason, methods] of EXCLUDE_RULES) {
    if (re.test(url) && (!methods || methods.includes(method))) return reason;
  }
  return null;
}

/** Correcciones de clase: lo sensible se marca destructivo aunque sea PATCH o POST. */
export const ACCESS_OVERRIDES = {
  'POST /api/teams/invites': 'destructive',
  'POST /api/teams/invites/[id]': 'destructive',
  'PATCH /api/teams/members/[userId]': 'destructive',
  'PATCH /api/teams/workspace': 'destructive',
  // Una lectura que gasta créditos de un proveedor.
  'GET /api/crm/companies/enrich': 'write',
};

/**
 * Efecto, no nombre: lo que manda algo afuera, mueve plata o toca muchos registros
 * pide confirmación aunque sea un POST o un PATCH. [regex, métodos opcionales].
 */
export const DESTRUCTIVE_EFFECT = [
  // Manda datos por email a cualquier dirección.
  [/^\/api\/analytics\/subscriptions(\/\[id\])?$/, ['POST', 'PATCH']],
  [/\/bulk$/],
  // Lotes de la API del CRM: hasta 100 altas, ediciones o borrados en una llamada.
  [/^\/api\/v1\/crm\/[a-z]+\/batch$/, ['POST']],
  [/^\/api\/sign\/envelopes\/\[id\]\/actions$/, ['POST']],
  [/^\/api\/shop\/orders\/\[id\]\/mark-paid$/, ['POST']],
  [/^\/api\/people\/cycles\/\[id\]\/launch$/, ['POST']],
  [/^\/api\/track\/access$/, ['POST']],
  // Miembros, dueños, visibilidad y permisos de un team de Track.
  [/^\/api\/track\/projects\/\[id\]\/access$/, ['POST']],
  // Automatizaciones: se pueden armar y prender, y siguen corriendo al desconectar. Por eso piden confirm.
  [/^\/api\/flow\/flows\/\[id\]$/, ['PATCH']],
  [/^\/api\/flow\/flows\/\[id\]\/versions\/\[versionId\]$/, ['POST']],
  [/^\/api\/flow\/flows\/\[id\]\/test-step$/, ['POST']],
  [/^\/api\/crm\/workflows$/, ['POST']],
  [/^\/api\/crm\/workflows\/\[id\]$/, ['PATCH']],
  [/^\/api\/crm\/workflows\/\[id\]\/toggle$/, ['POST']],
  [/^\/api\/robots\/\[id\]$/, ['PATCH']],
  [/\/refund$/],
  [/\/offboard$/],
  [/\/send$/],
  [/\/(apply-all)$/],
  [/^\/api\/(v1\/)?groups\/broadcasts(\/|$)/, ['POST', 'PATCH']],
  [/^\/api\/(v1\/)?(chat\/conversations|groups\/chats)\/\[id\]\/messages$/, ['POST']],
  [/^\/api\/crm\/emails$/, ['POST']],
  [/^\/api\/hiring\/applications\/\[id\]\/emails$/, ['POST']],
  [/^\/api\/chat\/campaigns(\/|$)/, ['POST', 'PATCH']],
  [/^\/api\/chat\/widgets\/\[id\]\/outbound$/, ['POST']],
  [/^\/api\/chat\/outbound\/\[id\]$/, ['PATCH']],
  [/^\/api\/(v1\/)?crm\/sequences\/\[id\]\/enroll$/, ['POST']],
  [/^\/api\/crm\/voice\/calls$/, ['POST']],
  [/^\/api\/(v1\/)?social\/posts(\/|$)/, ['POST', 'PATCH']],
  [/^\/api\/books\/documents\/\[id\]\/(payments|einvoice)$/, ['POST']],
  [/^\/api\/books\/expenses\/\[id\]\/post$/, ['POST']],
  [/^\/api\/shop\/orders\/\[id\]\/fulfill$/, ['POST']],
  [/^\/api\/flow\/flows\/\[id\]\/run$/, ['POST']],
  [/^\/api\/v1\/flows\/\[id\]\/runs$/, ['POST']],
  [/^\/api\/flow\/runs\/\[id\]\/(replay|rerun)$/, ['POST']],
  [/^\/api\/crm\/workflows\/\[id\]\/run$/, ['POST']],
  [/^\/api\/robots\/run\/\[id\]$/, ['POST']],
  [/^\/api\/v1\/robots\/\[id\]\/runs$/, ['POST']],
  [/^\/api\/robots\/runs\/\[id\]\/approve$/, ['POST']],
  [/^\/api\/(crm\/)?import\/jobs\/\[id\]\/run$/, ['POST']],
  [/^\/api\/crm\/import\/jobs\/\[id\]\/run$/, ['POST']],
];

export function destructiveByEffect(url, method) {
  return DESTRUCTIVE_EFFECT.some(([re, methods]) => re.test(url) && (!methods || methods.includes(method)));
}

/** Lecturas que quedan en la auditoría como una escritura: salen muchos datos o datos sensibles de una vez. */
export function auditedRead(url, method) {
  return method === 'GET' && /(\/export(\.csv)?$|\/export\/|\.csv$|\/compensation$|\/resume$|\/transcript$|^\/api\/people\/employees\/\[id\]$)/.test(url);
}

/** POST que solo leen (búsquedas y vistas previas sin efectos). Agregar acá solo después de leer el handler. */
export const READ_POST = new Set([
  'POST /api/analytics/query', // consulta con su propio tope por workspace
  'POST /api/crm/email-templates/preview', // arma la vista previa, no envía ni guarda
]);

/**
 * GET en los que el generador ve SQL de escritura alcanzable pero que siguen
 * siendo lectura: solo escriben auditoría, siembran valores por defecto o
 * refrescan un token o un cache. Revisados con TODO el SQL que alcanzan
 * (node scripts/mcp-catalog.mjs --report). Lo que no está acá queda como
 * escritura: un GET que despierta conversaciones pospuestas, vence cotizaciones,
 * sincroniza entrevistas o marca presencia cambia datos, aunque sea un GET.
 */
export const MUTATING_GET_OK = new Set([
  // Siembran la fila de ajustes por defecto de la app.
  'GET /api/books/accounts', 'GET /api/books/bank-accounts', 'GET /api/books/bank-accounts/[id]', 'GET /api/books/contacts',
  'GET /api/books/contacts/[id]', 'GET /api/books/documents', 'GET /api/books/documents/[id]/pdf', 'GET /api/books/expenses',
  'GET /api/books/items', 'GET /api/books/journals', 'GET /api/books/purchase-orders', 'GET /api/books/recurring',
  'GET /api/books/recurring/[id]', 'GET /api/books/reports', 'GET /api/books/series', 'GET /api/books/settings', 'GET /api/books/taxes',
  'GET /api/v1/books/invoices', 'GET /api/calendar/config', 'GET /api/calendar/payments', 'GET /api/crm/lead-stages',
  'GET /api/crm/scoring/rules', 'GET /api/crm/scoring/scores', 'GET /api/hiring/settings', 'GET /api/notes/email-address',
  'GET /api/shop/analytics',
  'GET /api/shop/inventory', 'GET /api/shop/locations', 'GET /api/shop/payments', 'GET /api/shop/store', 
  'GET /api/links/domains', 'GET /api/links/publishable-key', 'GET /api/agents/[id]/analytics',
  // Registran que la persona leyó o exportó (auditoría y "abierto hace poco").
  'GET /api/chat/export', 'GET /api/docs/export', 'GET /api/docs/pages/[id]/export', 'GET /api/groups/export',
  'GET /api/people/documents', 'GET /api/people/documents/[id]', 'GET /api/people/export', 'GET /api/people/me',
  'GET /api/people/reviews', 'GET /api/people/cycles/[id]', 'GET /api/people/employees/[id]',
  'GET /api/people/employees/[id]/compensation', 'GET /api/people/employees/[id]/goals', 'GET /api/design/designs/[id]',
  'GET /api/track/integrations/slack/channels', 'GET /api/track/integrations/slack/asks', 'GET /api/voice/send-targets',
  // Anotan el export en el registro de auditoría del CRM (lib/crm-audit.ts).
  'GET /api/crm/tickets/export', 'GET /api/crm/meetings/export',
  // Antes de leer recalculan las propiedades de cálculo y rollup del CRM (valores derivados, lib/crm-calc.ts).
  'GET /api/crm/companies', 'GET /api/crm/contacts', 'GET /api/crm/deals', 'GET /api/crm/export', 'GET /api/crm/view-nav',
  'GET /api/v1/crm/companies', 'GET /api/v1/crm/contacts', 'GET /api/v1/crm/deals',
  // No son datos de la persona: refrescan el token de una integración o un cache de logos.
  'GET /api/calendar/calendars', 
  'GET /api/crm/logo/[domain]',
  
]);

/**
 * Operaciones del catálogo en las que el generador no ve la sesión porque el
 * handler sale de una fábrica o son lectura pública. Revisadas a mano; una
 * nueva sin sesión hace fallar el test de cobertura hasta decidir qué es.
 */
export const NO_SESSION_OK = new Set([
  'GET /api/board/items/[id]/comments', // lectura del board público
  'GET /api/calendar/event-types/[id]/slots', // horarios públicos de un tipo de evento
  'POST /api/calendar/bookings', // reserva pública: el invitado reserva sin sesión (con tope por IP)
  'POST /api/crm/companies/[id]/files', 'DELETE /api/crm/companies/[id]/files', 'GET /api/crm/companies/[id]/files', // fábrica de crm-files-http
  'POST /api/crm/contacts/[id]/files', 'DELETE /api/crm/contacts/[id]/files', 'GET /api/crm/contacts/[id]/files',
  'POST /api/crm/deals/[id]/files', 'DELETE /api/crm/deals/[id]/files', 'GET /api/crm/deals/[id]/files',
  'POST /api/crm/tickets/[id]/files', 'DELETE /api/crm/tickets/[id]/files', 'GET /api/crm/tickets/[id]/files',
  'GET /api/notes/[id]/transcribe', // solo dice si hay proveedor de transcripción, sin datos
]);
