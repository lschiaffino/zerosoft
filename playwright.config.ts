import { defineConfig } from '@playwright/test';
import { generateKeyPairSync, sign } from 'crypto';
import os from 'os';
import path from 'path';
import { e2eDevHeapMb } from './tests/e2e/dev-heap';
import { quarantineFilter } from './tests/e2e/quarantine';

// E2E_PORT deja correr varias suites a la vez (agentes en paralelo) sin pisarse el puerto.
const PORT = Number(process.env.E2E_PORT) || 3210;
// Una sola base por corrida: el config se evalúa también en cada worker, así que
// el path se fija en el proceso principal y los workers lo heredan por env.
// Los tests que tocan la base directo (p. ej. simular DNS verificado) la leen de acá.
process.env.E2E_DB_FILE ??= path.join(os.tmpdir(), `zerosoft-e2e-${Date.now()}.db`);
const dbFile = process.env.E2E_DB_FILE;
// Licencia Enterprise de prueba (ee/lib/license.ts) para los e2e de SCIM y SSO SAML: un par Ed25519 nuevo por
// corrida, que solo conoce este servidor. Ninguna clave real pasa por acá.
const eeKeys = generateKeyPairSync('ed25519');
const eeBody = Buffer.from(JSON.stringify({ customer: 'e2e', expiresAt: '2099-12-31', features: ['scim', 'sso'] })).toString('base64url');
const eeLicense = `${eeBody}.${sign(null, Buffer.from(eeBody), eeKeys.privateKey).toString('base64url')}`;
// Emails "enviados" sin Resend (lib/email.ts): una línea JSON por email, para leer códigos y links.
process.env.E2E_MAIL_FILE ??= path.join(os.tmpdir(), `zerosoft-e2e-mail-${Date.now()}.jsonl`);
const mailFile = process.env.E2E_MAIL_FILE;
// E2E_DEV=1: local con `next dev` (sin build) pero con lo que en CI da CI=1: la identidad de prueba
// (cookie zs_e2e_as) y las Próximamente abiertas (lib/e2e-env.ts). CI sigue con next start.
const E2E_DEV = process.env.E2E_DEV === '1' && !process.env.CI;

/**
 * E2E contra la app real en DEMO_MODE (todo request es el usuario demo) y una
 * base SQLite nueva. En CI corre el build de producción; local, `next dev`.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  // next dev compila cada ruta y cada componente diferido la primera vez que se pide: más margen con E2E_DEV.
  timeout: E2E_DEV ? 180_000 : 60_000,
  expect: { timeout: E2E_DEV ? 30_000 : 5_000 },
  retries: process.env.CI ? 1 : 0,
  // En CI, además del resumen, la duración de cada test (artifact e2e-results-*; scripts/e2e-timings.mjs la usa
  // para repartir las partes por tiempo con scripts/e2e-shard.mjs). En la consola, una línea por test con su
  // duración (list, no dot): si una parte se queda sin tiempo, el json no llega a escribirse y con dot no se sabía
  // qué test estaba corriendo.
  reporter: process.env.CI ? [['list'], ['json', { outputFile: `e2e-results/results-${process.env.E2E_SHARD ?? '0'}.json` }]] : 'list',
  workers: 1,
  // Antes de los tests, con el servidor ya arriba: apaga lo que tapa clics entre specs (tests/e2e/global-setup.ts).
  globalSetup: './tests/e2e/global-setup.ts',
  // Inestables en cuarentena (tests/e2e/quarantine.json): en CI corren en un job aparte que no bloquea.
  ...quarantineFilter(),
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    // Keep-alive largo: con el de 5 s (más 1 s de margen de Node) un pedido de un contexto de Playwright
    // que estuvo ~6 s quieto caía justo cuando el servidor cerraba el socket (ECONNRESET, sin caída del servidor).
    command: process.env.CI ?`npx next start -p ${PORT} --keepAliveTimeout 120000` : `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/en`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      // Solo vale con next dev (NODE_ENV=development): un build de producción la ignora (lib/e2e-env.ts).
      // Tope de memoria de next dev: 3072 MB, o E2E_DEV_HEAP_MB si es un número razonable (tests/e2e/dev-heap.ts).
      ...(E2E_DEV ? { E2E_DEV_SERVER: '1', NODE_OPTIONS: `--max-old-space-size=${e2eDevHeapMb(process.env.E2E_DEV_HEAP_MB)}` } : {}),
      DEMO_MODE: 'true',
      // Espacio personal (lib/personal-space.ts): los specs de siempre lo usan; los del espacio oculto lo apagan con la cookie zs_e2e_personal_space=off.
      PERSONAL_SPACE_ENABLED: '1',
      ZEROSOFT_LICENSE_PUBLIC_KEY: eeKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      ZEROSOFT_LICENSE_KEY: eeLicense,
      // SSO SAML: los dominios de ejemplo (.test, .example) cuentan como probados por DNS (ee/saml/config.ts).
      SAML_DOMAIN_FAKE: '1',
      DEMO_MODE_ALLOW_PRODUCTION: 'true',
      // Otra sesión para los e2e de invitaciones (lib/session.ts): la cookie zs_e2e_as=<email>. Solo acá.
      E2E_IDENTITY_COOKIE: '1',
      ANALYTICS_ALLOW_HEADLESS: '1',
      TURSO_DATABASE_URL: `file:${dbFile}`,
      NEXTAUTH_SECRET: 'e2e-secret',
      NEXTAUTH_URL: `http://localhost:${PORT}`,
      SHORT_DOMAIN: `localhost:${PORT}`,
      // El receptor de webhooks del test escucha en 127.0.0.1.
      ALLOW_PRIVATE_WEBHOOKS: 'true',
      // El usuario demo administra feedback, roadmap y changelog (pestaña Admin de Ajustes).
      ADMIN_EMAILS: 'demo@zerosoft.ai',
      // Las cuentas de prueba abren las apps "Próximamente" (chat, agents, robots, design, shop, social, hiring, books) para que sus
      // suites sigan probándolas; apps-coming-soon.spec usa cuentas @soon-e2e.io, que no (lib/workspace-apps.ts, solo CI y tests).
      E2E_COMING_SOON_OPEN: '1',
      // Límites de email a personas de afuera (lib/outbound-guard.ts): en el e2e solo para las cuentas de este dominio, así
      // las demás suites mandan sin tope desde workspaces recién creados (sign-outbound.spec.ts los prueba).
      E2E_OUTBOUND_GUARD_DOMAIN: '@outbound-e2e.io',
      // Sin AI real: .env.local puede traer un VERCEL_OIDC_TOKEN y el resultado
      // dependería de la máquina (y de los créditos del Gateway).
      // Import de CRM contra el proveedor falso (lib/crm-import-fake.ts, token "fake").
      // El sync del CRM con HubSpot usa el mismo flag: la cuenta falsa de lib/hubspot/fake-portal.ts (claves "pat-…").
      CRM_IMPORT_FAKE: '1',
      // Notion por API contra el workspace falso (token "fake-notion"): hub de importación.
      NOTION_IMPORT_FAKE: '1',
      // Linear por API contra el workspace falso (lib/track-linear-fake.ts, keys lin_api_fake…).
      TRACK_LINEAR_FAKE: '1',
      // Datos de empresa desde el dominio sin salir a internet (lib/crm-enrich.ts).
      CRM_ENRICH_FAKE: '1',
      // Groups contra el proveedor de WhatsApp falso (lib/groups-provider-fake.ts): nada sale a WhatsApp.
      GROUPS_FAKE: '1',
      // Inbox: Gmail de prueba (hilos de ejemplo, envíos en memoria) y la IA de borradores sin modelo real. WhatsApp usa GROUPS_FAKE.
      INBOX_FAKE: '1',
      // Inbox y Lines: el aviso en vivo va por consulta (sin WA_LIVE_WORKSPACES el stream está apagado, y un stream
      // abierto no deja llegar a "networkidle"). Las pruebas del stream lo piden con la cookie wa_live=sse (lib/wa-live.ts).
      // Inbox: el WhatsApp falso tiene historial guardado (3 chats, uno con 230 mensajes) para "Traer todo el historial".
      INBOX_FAKE_HISTORY: '1',
      // QR administrado contra un Evolution API simulado que levanta tests/e2e/groups-start.spec.ts en PORT + 31.
      GROUPS_BRIDGE_URL: `http://127.0.0.1:${PORT + 31}`,
      GROUPS_BRIDGE_KEY: 'e2e-bridge-global-key',
      // IA de Groups contra el modelo falso: marcado de preguntas sin responder
      // (lib/groups-flag.ts), traducción y borradores (lib/groups-ai.ts); con la
      // cookie groups_ai_fake=off se ve el error ai_disabled.
      GROUPS_AI_FAKE: '1',
      // Integraciones de Groups (Slack, Freshdesk, Zoho Desk, HubSpot) contra el servidor falso y push web en memoria.
      GROUPS_INTEGRATIONS_FAKE: '1',
      PULSE_ALERT_WEBHOOK_FAKE: '1',
      GROUPS_PUSH_FAKE: '1',
      // Lines › Ajustes › Migrar por API: una cuenta de Periskope simulada sobre los chats del workspace (lib/groups-periskope-fake.ts).
      GROUPS_PERISKOPE_FAKE: '1',
      // Pestaña GIFs de Lines e Inbox con GIFs de prueba (lib/wa-gifs.ts); la cookie wa_gifs_fake=off muestra el estado sin clave.
      GROUPS_GIFS_FAKE: '1',
      // Los e2e del cron (/api/cron/minute) mandan este Bearer: sin él, next start se niega a correrlo.
      CRON_SECRET: 'e2e-cron',
      // status.zerosoft.ai: los chequeos del cron sin salir a la red (salvo la base local), la API del watcher
      // con este token y la página sin la caché de 30 s (tests/e2e/status-page.spec.ts siembra y mira enseguida).
      STATUS_CHECKS_FAKE: '1',
      STATUS_AGENT_TOKEN: 'e2e-status-agent-token-0123456789',
      STATUS_PAGE_NO_CACHE: '1',
      // IA del CRM contra el modelo falso (lib/crm-ai-fake.ts): cuota y ai_usage
      // corren igual; con la cookie crm_ai_fake=off se ve el error ai_disabled.
      CRM_AI_FAKE: '1',
      // Apps del CRM (Slack, Zoom, Stripe) y CAPTCHA de formularios en modo de prueba: nada sale a internet.
      CRM_APPS_FAKE: '1',
      CAPTCHA_FAKE: '1',
      // Outlook / Microsoft 365 contra Graph falso (lib/microsoft-fake.ts) y llamadas
      // desde el navegador con el dispositivo simulado (lib/crm-voice-fake.ts).
      MS_GRAPH_FAKE: '1',
      // Cal: Google Calendar falso (lib/google-calendar-fake.ts) y SMS de workflows sin Twilio (lib/calendar-sms.ts).
      CAL_GOOGLE_FAKE: '1',
      CAL_SMS_FAKE: '1',
      CAL_ICLOUD_FAKE: '1',
      CRM_VOICE_FAKE: '1',
      // Agents: número de teléfono asignado al workspace demo (lib/agents-voice.ts).
      AGENTS_VOICE_NUMBERS: '+14155550142=demo',
      // Autocompletar de las bases de Docs contra el modelo falso (lib/docs-db-ai.ts);
      // con la cookie docs_ai_fake=off se ve el error ai_disabled.
      DOCS_AI_FAKE: '1',
      // Dominio propio del sitio de Docs: un .test se verifica sin DNS y el
      // middleware pregunta por el host a este servidor (lib/docs-site.ts).
      DOCS_DOMAIN_FAKE: '1',
      DOCS_SITE_LOOKUP_ORIGIN: `http://localhost:${PORT}`,
      // Transcripción, título y resumen de Rec contra el modelo falso (lib/rec-ai.ts);
      // con la cookie rec_ai_fake=off se ve el error ai_disabled.
      REC_AI_FAKE: '1',
      // IA de Track (triage, resúmenes, agentes) contra el mismo modelo falso
      // (lib/track-ai.ts); con la cookie track_ai_fake=off se ve ai_disabled.
      TRACK_AI_FAKE: '1',
      // Analytics: preguntar en lenguaje natural contra el modelo falso (lib/bi/ai.ts; la cookie bi_ai_fake=off
      // se comporta como sin IA) y bases externas en 127.0.0.1 (el Postgres en proceso de tests/e2e/bi.spec.ts).
      BI_AI_FAKE: '1',
      ANALYTICS_ALLOW_PRIVATE_DB: '1',
      // Importadores: Linear, GitHub, Jira, Asana, Shortcut y Calendly apuntan a un mock local
      // (tests/e2e/importers.spec.ts lo levanta en PORT + 1). Nada sale a internet.
      IMPORT_LINEAR_API_URL: `http://127.0.0.1:${PORT + 1}/linear`,
      IMPORT_GITHUB_API_URL: `http://127.0.0.1:${PORT + 1}/github`,
      IMPORT_CALENDLY_API_URL: `http://127.0.0.1:${PORT + 1}/calendly`,
      IMPORT_JIRA_API_URL: `http://127.0.0.1:${PORT + 1}/jira`,
      IMPORT_ASANA_API_URL: `http://127.0.0.1:${PORT + 1}/asana`,
      IMPORT_SHORTCUT_API_URL: `http://127.0.0.1:${PORT + 1}/shortcut`,
      // Track: Slack, Microsoft Teams, GitHub App y Sentry/Zendesk/Intercom sin salir a internet
      // (lib/track-slack.ts, lib/track-msteams.ts, lib/track-github-app.ts, lib/track-support.ts).
      SLACK_FAKE: '1',
      TRACK_MSTEAMS_FAKE: '1',
      GITHUB_APP_FAKE: '1',
      TRACK_SUPPORT_FAKE: '1',
      // Bookmarks de Docs sin salir a internet (lib/docs-unfurl.ts arma un HTML fijo por dominio).
      DOCS_UNFURL_FAKE: '1',
      // Voice: transcripción falsa (lib/voice-transcribe.ts, la cookie voice_fake_text elige qué "se dijo")
      // e IA falsa (lib/voice-ai.ts; con la cookie voice_ai_fake=off se ve ai_disabled).
      VOICE_TRANSCRIBE_PROVIDER: 'fake',
      VOICE_AI_FAKE: '1',
      // Calls: el bot simulado (lib/calls/fake-bot.ts) en vez de services/calls-bot y el análisis sin modelo.
      CALLS_BOT_FAKE: '1',
      // Fleet: GitHub y Vercel falsos (lib/fleet/fake.ts, tokens "fake…") y el tiempo real por consulta (un stream abierto no deja llegar a networkidle).
      FLEET_FAKE: '1',
      FLEET_REALTIME: 'poll',
      // Crew: corredor de agentes falso (lib/crew/runner.ts): sin VM ni modelo, deja un cambio en README.md.
      CREW_RUNNER_FAKE: '1',
      // Crew: la vista previa privada sale por otro host (lib/crew/preview-host.ts); *.localhost es loopback en Chromium.
      CREW_PREVIEW_HOST: `crew-preview.localhost:${PORT}`,
      CALLS_AI_FAKE: '1',
      // Voice → Notion sin salir a internet (lib/voice-send.ts).
      VOICE_NOTION_FAKE: '1',
      // Bases sincronizadas de Docs (GitHub, Jira, Salesforce) con datos fijos (lib/docs-sync.ts) y
      // page.updated sin espera (el cron de cada minuto lo emite en la próxima corrida).
      DOCS_SYNC_FAKE: '1',
      // Agents contra el modelo falso (lib/agents-ai.ts) solo en los requests con la
      // cookie agents_ai_fake=on: el resto de la suite sigue viendo el agente sin AI.
      AGENTS_AI_FAKE: '1',
      // Agents: Stripe, Shopify, Slack, Meta y Zendesk sin salir a internet (lib/agents-integrations.ts).
      AGENTS_INTEGRATIONS_FAKE: '1',
      // Flow con el modelo falso (lib/flow-ai.ts) solo con la cookie flow_ai_fake=on.
      FLOW_AI_FAKE: '1',
      DOCS_EVENT_WINDOW_SEC: '0',
      // Talk con polling corto en vez de SSE: con el stream abierto la página nunca llega a networkidle.
      TALK_REALTIME: 'poll',
      // IA de Talk (resúmenes, recap, preguntas, traducción) contra el modelo falso;
      // con la cookie talk_ai_fake=off se ve ai_disabled. Huddles sin STUN externo (candidatos locales).
      TALK_AI_FAKE: '1',
      TALK_STUN_URLS: 'none',
      // Chat: AI del agente contra el modelo falso (lib/chat-copilot.ts; con la cookie
      // chat_ai_fake=off se ve ai_disabled) y el canal email entrante sin firma de Resend
      // (lib/chat-email.ts, el texto viene en el payload del webhook).
      CHAT_AI_FAKE: '1',
      CHAT_INBOUND_FAKE: '1',
      CHAT_INBOUND_DOMAIN: 'inbound.zerosoft.test',
      // Track: dominio propio para responder desde la dirección del equipo, con proveedor y DNS simulados
      // (lib/track-email-domains.ts: un dominio que empieza con "dns-ok." tiene los registros cargados).
      TRACK_EMAIL_DOMAINS_FAKE: '1',
      // Link: Safe Browsing marca solo las URLs de prueba de Google (lib/link-safety.ts),
      // Rebrandly/Short.io devuelven links de prueba, Segment no sale a internet y la IA
      // de analytics usa el modelo falso (cookie link_ai_fake=off → ai_disabled).
      LINK_SAFETY_FAKE: '1',
      LINK_IMPORT_FAKE: '1',
      LINK_INTEGRATIONS_FAKE: '1',
      LINK_AI_FAKE: '1',
      // Robots: IA (constructor, pasos, columnas, arreglos) contra el modelo falso (lib/robots-ai.ts;
      // con la cookie robots_ai_fake=off se ve ai_disabled) y envíos a Sheets/Airtable sin salir a internet.
      ROBOTS_AI_FAKE: '1',
      ROBOTS_DESTINATIONS_FAKE: '1',
      // e2e de Robots con un https local autofirmado (redirección http → https).
      ROBOTS_TEST_IGNORE_HTTPS_ERRORS: '1',
      // Board: texto a diagrama, agrupar stickies y wireframe a código con el modelo
      // falso de lib/board-ai.ts (cookie board_ai_fake=off → ai_disabled).
      BOARD_AI_FAKE: '1',
      // /download y el feed de actualizaciones con un release fijo de la app de escritorio (lib/desktop-release.ts).
      DESKTOP_RELEASES_FAKE: '1',
      // /app/browser (staff) con un release fijo del navegador de Mac (lib/browser-release.ts), sin preguntarle a GitHub.
      BROWSER_RELEASES_FAKE: '1',
      // Asistente de la plataforma (⌘J) contra el modelo falso de lib/assistant/fake.ts: sin OpenRouter.
      ASSISTANT_FAKE: '1',
      // Shop: Stripe y Mercado Pago sin salir a internet; el pago lo marca un webhook firmado (lib/shop-payments.ts).
      SHOP_PAYMENTS_FAKE: '1',
      // Social contra redes simuladas (lib/social-fake.ts): conectar, publicar, comentarios y métricas sin salir a internet.
      SOCIAL_FAKE: '1',
      // Social: escribir con IA en el compositor contra el modelo falso (lib/social-ai.ts).
      SOCIAL_AI_FAKE: '1',
      // Hiring: lectura de resumes y resúmenes de candidatos sin modelo (lib/hiring/ai.ts).
      HIRING_AI_FAKE: '1',
      // Books: Stripe y Mercado Pago sin salir a internet; el cobro lo marca un webhook firmado (lib/books-payments.ts).
      BOOKS_PAYMENTS_FAKE: '1',
      // Sign (y cualquier email sin Resend): captura de emails para leer el código y el link de firma.
      EMAIL_CAPTURE_FILE: mailFile,
      // Sin Resend real aunque .env.local lo traiga: ningún e2e manda mails de verdad.
      RESEND_API_KEY: '',
      AI_GATEWAY_API_KEY: '',
      VERCEL_OIDC_TOKEN: '',
    },
  },
});
