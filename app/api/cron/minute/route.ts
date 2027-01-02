import { runVoiceCron } from '@/lib/voice-jobs';
import { NextRequest, NextResponse } from 'next/server';
import { fireDueTasks } from '@/lib/crm';
import { processFlowQueue } from '@/lib/flow-worker';
import { sendOfflineReplyEmails } from '@/lib/chat-offline-email';
import { processChatCampaigns } from '@/lib/chat-campaigns';
import { pruneChatEvents } from '@/lib/chat-realtime';
import { fireNoteReminders } from '@/lib/notes-reminders';
import { fireNoteTasksDue } from '@/lib/notes-tasks';
import { processNoteFileQueue } from '@/lib/notes-file-text';
import { warmNoteEmbeddings } from '@/lib/notes-semantic';
import { fireDocReminders } from '@/lib/docs-reminders';
import { fireIssueReminders, sendImmediateTrackEmails } from '@/lib/track-notify';
import { sendSlackNotifications } from '@/lib/track-slack-dm';
import { sendTrackPushNotifications } from '@/lib/track-push';
import { processImportJobs as processCrmImportJobs } from '@/lib/crm-import-jobs';
import { processHubspotPreviews } from '@/lib/crm-hubspot-sync/preview';
import { processHubspotInbound } from '@/lib/crm-hubspot-sync/inbound';
import { processHubspotOutbound } from '@/lib/crm-hubspot-sync/outbound';
import { processImportJobs } from '@/lib/import-runner';
import { runGroupsCron } from '@/lib/groups-cron';
import { processAiRuns } from '@/lib/crm-ai-agents';
import { retryDueWebhooks } from '@/lib/webhooks';
import { runSlaChecks } from '@/lib/track-sla';
import { processPendingAgentSessions } from '@/lib/track-agents';
import { processTrackIntegrationQueue } from '@/lib/track-events';
import { flushPageUpdatedEvents } from '@/lib/docs-events';
import { syncDueSources } from '@/lib/docs-sync';
import { processPendingRec } from '@/lib/rec-ai';
import { expirePendingOrders } from '@/lib/shop-orders';
import { runTalkCron } from '@/lib/talk-notify';
import { runSocialCron } from '@/lib/social-cron';
import { fetchPendingKnowledgeUrls } from '@/lib/agents';
import { processPendingSitemaps } from '@/lib/agents-knowledge';
import { processPendingSources } from '@/lib/agents-sources';
import { warmAgentEmbeddings } from '@/lib/agents-semantic';
import { GET as remindersCron } from '../../calendar/reminders/due/route';
import { cronAuthError } from '@/lib/status/agent-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
/** Hasta cuándo (desde el inicio) la cola de Flow empieza corridas nuevas. */
const FLOW_BUDGET_MS = 45_000;
/** Hasta cuándo (desde el inicio) se avanzan los imports en curso (Track, Cal, Docs). */
const IMPORT_BUDGET_MS = 100_000;
/** Hasta cuándo (desde el inicio) avanzan los imports del CRM. */
const CRM_IMPORT_BUDGET_MS = 200_000;

/**
 * Cron de cada minuto (Vercel Cron): recordatorios y pasos de workflows de Cal
 * (así "15 minutos antes" llega a tiempo), las tareas vencidas del CRM (trigger
 * task_due, con claim por fila en due_fired_at), los emails de Chat con respuestas
 * que el visitante no vio, los recordatorios de Notes (claim por fila en
 * note_reminders.sent_at), los recordatorios de las menciones de fecha de Docs
 * (claim por fila en docs_reminders.sent_at), los recordatorios de issues y los emails
 * inmediatos de Track (claims por fila y por persona), la cola de Flow con presupuesto de
 * tiempo (schedules vencidos, corridas en cola, delays y reintentos), los imports
 * en curso de Track, Cal y Docs y los del CRM desde HubSpot/Pipedrive (claim por
 * job en locked_until, cada corrida avanza unas páginas y guarda el cursor). El tick
 * horario sigue llamando a lo mismo para self-host con un solo cron. Las secuencias del CRM quedan en el tick: van después del
 * sync de Gmail, que es el que detecta respuestas y saca al contacto. Las dobles
 * corridas se evitan con los claims por fila (compare-and-set de next_run_at,
 * locks de corridas y jobs, sent_at de recordatorios y pasos). Misma
 * autorización que /api/cron/tick (CRON_SECRET como Bearer, la valida el
 * cron de recordatorios antes de hacer nada). También manda el mail de resumen del
 * deploy de producción que está corriendo, una vez por deploy (lib/deploy-notify.ts), y los trabajos de
 * mantenimiento de una vez que nombra MAINTENANCE_JOBS (lib/maintenance-jobs.ts).
 */
export async function GET(req: NextRequest) {
  const start = Date.now();
  // status.zerosoft.ai primero y antes de cualquier lectura: si la base está bloqueada, el resto falla pero el aviso sale igual.
  const denied = cronAuthError(req);
  if (denied) return denied;
  const status = await import('@/lib/status/store')
    .then(async (m) => m.runStatusCron({ runChecks: (await import('@/lib/status/checks')).runChecks }))
    .catch(() => null);
  // Mail del deploy de producción que está corriendo, una sola vez por deploy (claim por sha). Corre en paralelo
  // con el resto y se espera al final.
  const deployNotifyRun = import('@/lib/deploy-notify').then((m) => m.runDeployNotify()).catch(() => null);
  // Voice: mantener despierta la función del dictado (GET sin sesión, 204) para que el primer dictado no espere el arranque en frío.
  const voiceWarm = fetch(new URL('/api/voice/dictate', req.nextUrl.origin), { cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => null);
  const reminders = await remindersCron(req);
  if (!reminders.ok) return reminders;
  const dueTasks = await fireDueTasks().catch(() => null);
  // Propiedades de cálculo y rollup de los workspaces que cambiaron y nadie abrió (lib/crm-calc.ts).
  const crmCalc = await import('@/lib/crm-calc').then((m) => m.refreshDirtyWorkspaces({ limit: 50, budgetMs: 15_000 })).catch(() => null);
  // CRM: recordatorios de tareas a quien las tiene (claim por tarea en reminder_sent_at).
  const taskReminders = await import('@/lib/crm-task-reminders').then((m) => m.fireTaskReminders({ limit: 200 })).catch(() => null);
  // Workflows del CRM: inscripciones cuya espera venció (claim por fila; las de workflows apagados siguen esperando).
  const crmWorkflowWaits = await import('@/lib/crm-workflows')
    .then((m) => m.resumeWaitingWorkflowRuns({ limit: 100, budgetMs: 30_000 }))
    .catch(() => null);
  // CRM: emails 1:1 programados ("Enviar más tarde") cuya hora llegó (claim por fila en status).
  const crmScheduledEmails = await import('@/lib/crm-email-scheduled')
    .then((m) => m.processScheduledEmails({ limit: 100, budgetMs: 30_000 }))
    .catch(() => null);
  await voiceWarm;
  // Send: descargas vencidas, resúmenes de avisos y sobras. El render va en /api/cron/send-render.
  // Y los emails de "alguien está leyendo" que no salieron y se pueden reintentar.
  await import('@/lib/send/viewer').then((m) => Promise.all([m.purgeDownloadCache(), m.flushAlertDigests(), m.retryReadingAlerts()])).catch(() => null);
  await import('@/lib/send/core').then((m) => m.purgeSendLeftovers()).catch(() => null);
  // Reintentos de webhooks con backoff (1m, 5m, 30m…): claim por entrega en claimed_until.
  const webhookRetries = await retryDueWebhooks(100).catch(() => null);
  const chatEmails = await sendOfflineReplyEmails({ limit: 200 }).catch(() => null);
  const chatCampaigns = await processChatCampaigns({ limit: 90 }).catch(() => null);
  await pruneChatEvents().catch(() => null);
  // Inbox y Lines: archivar en WhatsApp lo que no salió en el momento (reintentos con backoff, claim por fila) y el feed en vivo de las listas.
  const waArchive = await import('@/lib/wa-archive-sync').then((m) => m.runArchivePushes({ limit: 100, deadline: start + 30_000 })).catch(() => null);
  // Inbox y Lines: archivados del teléfono para chats que todavía no estaban (se aplican cuando aparecen; lib/wa-archive-pending.ts).
  const waArchivePending = await import('@/lib/wa-archive-pending').then((m) => m.runPendingArchives({ limit: 100, deadline: start + 33_000 })).catch(() => null);
  // Inbox y Lines: el historial de los chats con mensajes que WhatsApp no pudo entregar (lib/wa-history-gaps.ts).
  const waHistory = await import('@/lib/wa-history-gaps').then((m) => m.runHistoryFetches({ limit: 20, deadline: start + 35_000 })).catch(() => null);
  // Inbox y Lines: los archivos de WhatsApp que no se pudieron bajar al llegar (reintentos espaciados, claim por fila).
  const waMedia = await import('@/lib/wa-media-jobs').then((m) => m.runMediaJobs({ limit: 8, deadline: Date.now() + 20_000 })).catch(() => null);
  // Inbox y Lines: los mensajes temporales de WhatsApp que ya vencieron desaparecen (lib/wa-ephemeral.ts).
  const waExpired = await import('@/lib/wa-ephemeral').then((m) => m.purgeExpiredMessages({ limit: 500 })).catch(() => null);
  await import('@/lib/wa-live').then((m) => m.pruneLiveEvents()).catch(() => null);
  // Inbox y Lines: líneas que reciben en tandas atrasadas. Reinicio del socket con espera y tope, y recuperación de lo
  // que se pudo perder (claim por fila con compare-and-set; lib/wa-delivery-delay.ts).
  const waDelay = await import('@/lib/wa-delivery-delay').then((m) => m.runDelayHealing({ deadline: Date.now() + 20_000 })).catch(() => null);
  const noteReminders = await fireNoteReminders({ limit: 200 }).catch(() => null);
  const noteTasks = await fireNoteTasksDue({ limit: 200 }).catch(() => null);
  const noteEmbeddings = await warmNoteEmbeddings().catch(() => null);
  const docReminders = await fireDocReminders({ limit: 200 }).catch(() => null);
  const trackReminders = await fireIssueReminders({ limit: 200 }).catch(() => null);
  const trackEmails = await sendImmediateTrackEmails({ limit: 200 }).catch(() => null);
  // Track: avisos por DM de Slack, cada uno por el Slack del workspace dueño del aviso (claim por persona en slack_cursor_at).
  const trackSlackDms = await sendSlackNotifications({ limit: 200 }).catch(() => null);
  // Track: avisos push a los navegadores de cada persona (claim por persona en push_cursor_at).
  const trackPush = await sendTrackPushNotifications({ limit: 200 }).catch(() => null);
  // Track: avisos de SLA en riesgo / vencido (claim por fila) y trabajo pendiente de agentes (claim por sesión).
  const trackSla = await runSlaChecks({ limit: 200 }).catch(() => null);
  const trackAgents = await processPendingAgentSessions({ limit: 10, budgetMs: 20_000 }).catch(() => null);
  // Cola de Track hacia Slack, Sentry y Linear (claim por fila).
  const trackIntegrations = await processTrackIntegrationQueue({ limit: 100 }).catch(() => null);
  // Linear ↔ Track: fase del import y reconciliación cada 5 minutos (claim por conexión en locked_until).
  const linearSync = await import('@/lib/track-linear-sync').then((m) => m.runLinearSyncCron({ budgetMs: 25_000 })).catch(() => null);
  // Groups: envíos masivos y programados, chats sin responder y tickets vencidos (claims por fila).
  const groups = await runGroupsCron({ budgetMs: 30_000 }).catch(() => null);
  // Inbox (personal): pospuestos y "recordame si no contesta" que vencieron, envíos programados (claim pending → sending),
  // sync de Gmail (claim por cuenta en sync_claimed_until) e importación inicial de WhatsApp.
  const inbox = await import('@/lib/inbox/cron').then((m) => m.runInboxCron(new Date(), 30_000)).catch(() => null);
  // Lines e Inbox: exportaciones programadas por mail (claim por fila con compare-and-set en next_run_at).
  const chatExports = await import('@/lib/chat-exports').then((m) => m.runDueExports({ limit: 10, budgetMs: 20_000 })).catch(() => null);
  // Fleet: cuentas de GitHub y Vercel que no se sincronizan hace 5 minutos (claim por cuenta en sync_claimed_at), el
  // feed en vivo de más de un día y las sesiones "trabajando" sin eventos hace 2 horas.
  const fleet = await import('@/lib/fleet/core')
    .then(async (m) => {
      const r = await m.syncDueConnections({ limit: 20, budgetMs: 25_000 });
      await m.pruneFeed();
      await import('@/lib/fleet/sessions').then((s) => s.settleStaleSessions());
      return r;
    })
    .catch(() => null);
  // Crew: arranca las tareas en cola que el pedido no llegó a arrancar y cierra las que terminaron (compare-and-set por
  // tarea; solo lee mientras nada cambia).
  const crew = await import('@/lib/crew/core').then((m) => m.tickCrew({ limit: 20, deadline: Date.now() + 25_000 })).catch(() => null);
  // Crew: workspaces que se quedaron creando (el after() del pedido se cortó); compare-and-set por workspace.
  await import('@/lib/crew/workspaces').then((m) => m.tickWorkspaces({ limit: 3, deadline: Date.now() + 25_000 })).catch(() => null);
  // Voice: grabaciones colgadas y notas con IA en cola (claim por fila en notes_status).
  const voice = await runVoiceCron({ budgetMs: 20_000, cleanup: false }).catch(() => null);
  // Agentes de datos y prospección del CRM (claim por ítem en claimed_at).
  const crmAiRuns = await processAiRuns({ budgetMs: 20_000 }).catch(() => null);
  // Docs: page.updated agrupado (claim por marca) y bases sincronizadas vencidas (claim por origen).
  const docsEvents = await flushPageUpdatedEvents().catch(() => null);
  const docsSync = await syncDueSources({ budgetMs: 20_000 }).catch(() => null);
  // Docs ↔ Notion: descubrir, cola de envíos, pendientes y sondeo (claim por conexión en claimed_until).
  const notionSync = await import('@/lib/notion-sync').then((m) => m.runNotionSync({ budgetMs: 25_000 })).catch(() => null);
  // Rec: transcripción y resumen de los videos que quedaron en cola.
  const rec = await processPendingRec({ limit: 5, budgetMs: 20_000 }).catch(() => null);
  // Shop: pedidos online sin pagar vencidos (compare-and-set por pedido): se cancelan y liberan stock y código.
  const shopExpired = await expirePendingOrders().catch(() => null);
  // Talk: mensajes programados (claim pending → sending), recordatorios (sent_at) y emails de menciones (talk_email_queue.sent_at).
  const talk = await runTalkCron().catch(() => null);
  // Social: publicaciones vencidas (claim por destino en claimed_until, reintentos con backoff), tokens por vencer,
  // bandeja y métricas por cuenta (claims en refresh/inbox/metrics_claimed_until).
  const social = await runSocialCron({ budgetMs: 30_000 }).catch(() => null);
  // Agents: páginas nuevas de un sitemap (claim por fila en fetched_at).
  const agentSitemaps = await processPendingSitemaps({ limit: 3 }).catch(() => null);
  const agentPages = await fetchPendingKnowledgeUrls({ limit: 15 }).catch(() => null);
  // Agents: artículos de Zendesk y embeddings de la búsqueda semántica (claim por fila).
  const agentSources = await processPendingSources({ limit: 2 }).catch(() => null);
  const agentEmbeddings = await warmAgentEmbeddings({ limit: 2 }).catch(() => null);
  const flow = await processFlowQueue({ limit: 200, budgetMs: Math.max(0, FLOW_BUDGET_MS - (Date.now() - start)) });
  // Imports grandes (Track, Cal, Docs) que no entraron en el request de la pestaña.
  const imports = await processImportJobs({ budgetMs: Math.max(5_000, IMPORT_BUDGET_MS - (Date.now() - start)) }).catch(() => null);
  // Imports del CRM con lo que queda de los 300 s (dejando margen).
  // CRM: exports por mail de vistas grandes que quedaron en cola o trabados, y archivos vencidos (claim por fila).
  const crmExports = await Promise.all([
    import('@/lib/crm-export-jobs'),
    import('../../crm/export/route'),
    import('../../crm/tickets/export/route'),
    import('../../crm/meetings/export/route'),
    import('../../crm/calls/export/route'),
  ])
    .then(([m, view, tickets, meetings, calls]) =>
      m.processExportJobs({ view: view.GET, tickets: tickets.GET, meetings: meetings.GET, calls: calls.GET }, { limit: 3, budgetMs: 60_000 }),
    )
    .catch(() => null);
  const crmImports = await processCrmImportJobs({ budgetMs: Math.max(0, CRM_IMPORT_BUDGET_MS - (Date.now() - start)) }).catch(() => null);
  // CRM › sync con HubSpot: la vista previa que alguien arrancó y dejó corriendo (solo lee; claim por fila).
  const crmHubspotPreviews = await processHubspotPreviews({ budgetMs: Math.min(20_000, Math.max(0, CRM_IMPORT_BUDGET_MS - (Date.now() - start))) }).catch(() => null);
  // CRM › sync HubSpot → CRM: solo workspaces que un admin arrancó y no pausó (claim por fila, esperas por los límites de HubSpot).
  const crmHubspotInbound = await processHubspotInbound({ budgetMs: Math.min(25_000, Math.max(0, CRM_IMPORT_BUDGET_MS - (Date.now() - start))) }).catch(() => null);
  // CRM › sync CRM → HubSpot: solo workspaces con "Escribir en HubSpot" prendido (claim por fila, misma espera ante límites que la entrada).
  const crmHubspotOutbound = await processHubspotOutbound({ budgetMs: Math.min(20_000, Math.max(0, CRM_IMPORT_BUDGET_MS - (Date.now() - start))) }).catch(() => null);
  // Talk: recaps diarios pedidos (claim por recap_next_at), al final y con tope: cada uno llama a la IA.
  const talkRecaps = await import('@/lib/talk-ai').then((m) => m.sendDailyRecaps({ budgetMs: 15_000 })).catch(() => null);
  // Notes: archivos para la búsqueda, al final y con tope de tiempo (no le saca el minuto a lo demás).
  const noteFiles = await processNoteFileQueue({ limit: 10, budgetMs: 20_000 }).catch(() => null);
  // Trabajos de mantenimiento de una vez que pide MAINTENANCE_JOBS (sin la variable no hace nada): una tanda de ~20 s
  // con cursor en maintenance_jobs (lib/maintenance-jobs.ts). El informe es solo de estado y cuentas.
  const maintenance = await import('@/lib/maintenance-jobs')
    .then((m) => m.runMaintenanceJobs({ budgetMs: 20_000 }))
    .then((r) => r?.map(({ job, mode, status }) => ({ job, mode, status })) ?? null)
    .catch(() => null);
  const deployNotify = await deployNotifyRun;
  return NextResponse.json({ status, deployNotify, maintenance, reminders: await reminders.json(), dueTasks, crmCalc, crmWorkflowWaits, crmScheduledEmails, taskReminders, webhookRetries, chatEmails, chatCampaigns, waArchive, waArchivePending, waHistory, waMedia, waExpired, waDelay, noteReminders, noteTasks, noteFiles, noteEmbeddings, docReminders, trackReminders, trackEmails, trackSlackDms, trackPush, trackSla, trackAgents, trackIntegrations, linearSync, groups, inbox, chatExports, fleet, crew, voice, crmAiRuns, docsEvents, docsSync, notionSync, rec, shopExpired, talk, talkRecaps, social, agentSitemaps, agentPages, agentSources, agentEmbeddings, flow, imports, crmExports, crmImports, crmHubspotPreviews, crmHubspotInbound, crmHubspotOutbound });
}
