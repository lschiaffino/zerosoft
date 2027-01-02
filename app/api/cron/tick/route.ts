import { sendAbandonedEmails } from '@/lib/shop-abandoned';
import { runVoiceCron } from '@/lib/voice-jobs';
import { retryManagedDeletes } from '@/lib/groups-provider-managed';
import { applyRetention } from '@/lib/talk-admin';
import { NextRequest, NextResponse } from 'next/server';
import { retryDueWebhooks } from '@/lib/webhooks';
import { fireDueTasks } from '@/lib/crm';
import { purgeExpiredTrash } from '@/lib/crm-trash';
import { purgeExpiredArchivedProperties } from '@/lib/crm-property-archive';
import { purgeExpiredSiteDomains } from '@/lib/docs-site';
import { processFlowQueue } from '@/lib/flow-worker';
import { pruneFlowRuns } from '@/lib/flow';
import { runDueRobots } from '@/lib/robots';
import { resyncStaleKnowledgeUrls } from '@/lib/agents';
import { checkAgentAlerts } from '@/lib/agents-alerts';
import { processIdleConversations } from '@/lib/agents-quality';
import { redactIdleConversations } from '@/lib/agents-privacy';
import { syncDueMailboxes } from '@/lib/crm-email-sync';
import { syncDueOutlookMailboxes } from '@/lib/crm-outlook-sync';
import { processSequences } from '@/lib/crm-sequences';
import { runNightlyScoring } from '@/lib/crm-scoring';
import { sendOfflineReplyEmails } from '@/lib/chat-offline-email';
import { fireNoteReminders } from '@/lib/notes-reminders';
import { fireDocReminders } from '@/lib/docs-reminders';
import { fireVerificationExpiry } from '@/lib/docs-verify';
import { pruneDocsAudit } from '@/lib/docs-audit';
import { pruneCrmAudit } from '@/lib/crm-audit';
import { pruneOutboundLog } from '@/lib/outbound-guard';
import { pruneEvents as pruneDocsLiveEvents } from '@/lib/docs-coedit';
import { runAutoCycles } from '@/lib/track-auto-cycles';
import { runRecurringIssues } from '@/lib/track-recurring';
import { runHousekeeping } from '@/lib/track-housekeeping';
import { runPlanUpdateReminders } from '@/lib/track-plan-updates';
import { runInitiativeUpdateReminders } from '@/lib/track-initiative-updates';
import { fireIssueReminders, sendImmediateTrackEmails, sendTrackDigests } from '@/lib/track-notify';
import { runDueDateNotices } from '@/lib/track-due-notices';
import { sendSlackNotifications } from '@/lib/track-slack-dm';
import { sendDailyBriefEmails } from '@/lib/daily-brief-email';
import { sendTrackUpdatesEmails } from '@/lib/track-updates-email';
import { runSlaChecks } from '@/lib/track-sla';
import { processPendingAgentSessions } from '@/lib/track-agents';
import { recheckLinkSafety } from '@/lib/link-safety';
import { pruneDeferredClicks } from '@/lib/link-deferred';
import { pruneOfflineRequests } from '@/lib/offline-idempotency';
import { pruneSendClaims } from '@/lib/send-once';
import { pruneLinkHistory } from '@/lib/link-activity';
import { backfillSearchText, purgeExpiredTrash as purgeBoardTrash } from '@/lib/boards';
import { pruneBoardEvents } from '@/lib/board-live';
import { sweepUnclaimedAttachments } from '@/lib/assistant/files';
import { runAnalyticsCron } from '@/lib/analytics/cron';
import { runSubscriptionsCron } from '@/lib/analytics/subscriptions';
import { runBiSubscriptions } from '@/lib/bi/subscriptions';
import { pruneCache as pruneBiCache } from '@/lib/bi/store';
import { runAlertsCron } from '@/lib/analytics/alerts';
import { purgeExpiredCandidates } from '@/lib/hiring/candidates';
import { sendFeedbackReminders } from '@/lib/hiring/evaluation';
import { syncAllInterviews } from '@/lib/hiring/interviews';
import { peopleTick } from '@/lib/people-timeoff';
import { applyDueChanges } from '@/lib/people-extras';
import { reviewRemindersTick } from '@/lib/people-perf';
import { taskRemindersTick } from '@/lib/people-onboarding';
import { runSignCron } from '@/lib/sign/signing';
import { importResearchIdeas, researchIdeaSchema } from '@/lib/roadmap';
import researchIdeas from '@/research/ideas.json';
import { syncPendingBacklogIssues } from '@/lib/feature-requests-github';
import { GET as remindersCron } from '../../calendar/reminders/due/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Robots programados corren dentro del tick (hasta ~5 min por corrida).
export const maxDuration = 300;
/** Hasta cuándo (desde el inicio del tick) la cola de Flow empieza corridas nuevas. */
const FLOW_BUDGET_MS = 150_000;

/**
 * Tarea periódica única (Vercel Cron): recordatorios de Cal, reintentos de
 * webhooks, vencimiento de tareas del CRM (trigger task_due), el sync de
 * Gmail del CRM y los pasos de secuencias vencidos (ambos acotados y con lock
 * por fila; corre cada hora, esa es la granularidad de las secuencias), la
 * cola de Flow con presupuesto de tiempo (schedules vencidos, corridas en
 * cola, delays y reintentos) y al final los robots programados
 * (lib/robots.ts → runDueRobots). En Vercel los recordatorios de Cal y la
 * cola de Flow corren además cada minuto en /api/cron/minute (claims por fila
 * evitan dobles envíos); acá quedan para self-host con un solo cron. También
 * carga al backlog las ideas nuevas de research/ideas.json (una vez por
 * título), re-descarga las URLs de conocimiento de Agents con más de 24 h y
 * vacía de la papelera del CRM lo borrado hace más de 90 días. Purga las
 * corridas de Flow más viejas que la retención de cada workspace, en lotes. Una vez por
 * hora revisa los picos de pulgares abajo, errores de herramientas y topes
 * de pasos de Agents y avisa por email al dueño (lib/agents-alerts.ts).
 * Track: cycles automáticos (una vez por día y proyecto), issues que se
 * repiten (claim por regla), recordatorios de issues, emails inmediatos y el
 * resumen diario a las 8 de cada persona (claim por persona y día). Planificación:
 * recordatorio de update al lead de cada plan en curso (claim sobre
 * next_reminder_at) y, una vez por día y proyecto, auto-cierre, auto-archivo y
 * cierre de cycles vencidos con rollover (claim en housekeeping_day).
 * Misma autorización que el cron de
 * recordatorios (CRON_SECRET).
 */
export async function GET(req: NextRequest) {
  const tickStart = Date.now();
  const reminders = await remindersCron(req);
  if (!reminders.ok) return reminders;
  const webhookRetries = await retryDueWebhooks();
  const dueTasks = await fireDueTasks();
  // CRM: email diario con las tareas del día (desde las 8 locales; claim por persona y día).
  const taskDigests = await import('@/lib/crm-task-digest').then((m) => m.runTaskDigests()).catch(() => null);
  // CRM: dashboards por email (diario, semanal o mensual; claim por fila; cada destinatario con su visibilidad).
  const crmDashboardEmails = await import('@/lib/crm-dashboard-schedules')
    .then((m) => m.runDashboardSchedules({ budgetMs: 20_000 }))
    .catch(() => null);
  const crmWorkflowWaits = await import('@/lib/crm-workflows')
    .then((m) => m.resumeWaitingWorkflowRuns({ limit: 200, budgetMs: 30_000 }))
    .catch(() => null);
  // CRM: criterios de actividad que se cumplen con el tiempo ("sin llamadas en 30 días"); claim por workflow.
  const crmActivityCriteria = await import('@/lib/crm-workflows')
    .then((m) => m.recheckActivityCriteria({ limit: 50, budgetMs: 20_000 }))
    .catch(() => null);
  // CRM: emails programados vencidos (también cada minuto en Vercel; claim por fila).
  const crmScheduledEmails = await import('@/lib/crm-email-scheduled')
    .then((m) => m.processScheduledEmails({ limit: 200, budgetMs: 30_000 }))
    .catch(() => null);
  // Respuestas de Chat sin leer → email al visitante (también cada minuto en Vercel).
  const chatEmails = await sendOfflineReplyEmails({ limit: 200 }).catch(() => null);
  // Recordatorios de Notes (también cada minuto en Vercel; claim por fila).
  const noteReminders = await fireNoteReminders({ limit: 500 }).catch(() => null);
  // Talk: retención de mensajes por workspace (borrado por tandas; idempotente).
  const talkRetention = await applyRetention().catch(() => null);
  // Recordatorios de las menciones de fecha de Docs (también cada minuto; claim por fila).
  const docReminders = await fireDocReminders({ limit: 500 }).catch(() => null);
  // Wiki de Docs: avisa a los dueños de las páginas cuya verificación venció
  // (claim por fila en verify_notified_at) y poda la auditoría de más de un año.
  const docVerify = await fireVerificationExpiry({ limit: 500 }).catch(() => null);
  const docAuditPruned = await pruneDocsAudit().catch(() => null);
  // CRM: el registro de auditoría guarda un año.
  await pruneCrmAudit().catch(() => null);
  // Límites de email de salida (lib/outbound-guard.ts): las filas de más de 30 días.
  await pruneOutboundLog().catch(() => null);
  // Feed en vivo de Docs: operaciones de más de una hora y el resto (cursores, avisos) de más de dos minutos.
  await pruneDocsLiveEvents().catch(() => null);
  // Inbox: copias de archivos de WhatsApp cuyo mensaje ya no existe o se borró para todos.
  await import('@/lib/inbox/media-store').then((m) => m.sweepOrphanMedia(500)).catch(() => null);
  // Inbox: lo subido para mandar que nunca salió (un correo que se cerró sin mandar, una pestaña cerrada).
  await import('@/lib/inbox/compose-uploads').then((m) => m.sweepComposeUploads()).catch(() => null);
  // Track: lo que corre solo. Los recordatorios van antes que los emails.
  const trackCycles = await runAutoCycles().catch(() => null);
  const trackRecurring = await runRecurringIssues({ limit: 200 }).catch(() => null);
  const trackReminders = await fireIssueReminders({ limit: 500 }).catch(() => null);
  // Vencimientos: "vence mañana", "vence hoy" y "vencido" a quien tiene el issue (lib/track-due-notices.ts).
  const trackDueNotices = await runDueDateNotices({ limit: 500 }).catch(() => null);
  const trackPlanReminders = await runPlanUpdateReminders({ limit: 500 }).catch(() => null);
  const trackInitiativeReminders = await runInitiativeUpdateReminders({ limit: 500 }).catch(() => null);
  const trackHousekeeping = await runHousekeeping({ limit: 200 }).catch(() => null);
  const trackSla = await runSlaChecks({ limit: 500 }).catch(() => null);
  const trackAgents = await processPendingAgentSessions({ limit: 20, budgetMs: 20_000 }).catch(() => null);
  const trackEmails = await sendImmediateTrackEmails({ limit: 200 }).catch(() => null);
  // Track: avisos por DM de Slack, cada uno por el Slack del workspace dueño del aviso (claim por persona en slack_cursor_at).
  const trackSlackDms = await sendSlackNotifications({ limit: 200 }).catch(() => null);
  const trackDigests = await sendTrackDigests({ limit: 500 }).catch(() => null);
  // Resumen del día de Lines e Inbox por email, a la mañana de cada persona (lib/daily-brief-email.ts).
  const dailyBriefs = await sendDailyBriefEmails({ limit: 500 }).catch(() => null);
  // Resumen de updates de Track (projects e iniciativas que la persona sigue), diario o los lunes (lib/track-updates-email.ts).
  const trackUpdatesEmails = await sendTrackUpdatesEmails({ limit: 500, budgetMs: 25_000 }).catch(() => null);
  // Link: revisión semanal de destinos contra Safe Browsing (claim por fila) y
  // limpieza de las visitas para deep linking diferido (viven una hora).
  const linkSafety = await recheckLinkSafety({ limit: 500 }).catch(() => null);
  const linkDeferred = await pruneDeferredClicks().catch(() => null);
  // Claves de altas hechas sin conexión (lib/offline-idempotency.ts).
  const offlineRequests = await pruneOfflineRequests().catch(() => null);
  // Subidas directas que quedaron sin terminar (lib/files/direct-upload.ts): no quedan en el storage.
  const incomingSwept = await (await import('@/lib/files/direct-upload')).sweepIncoming().catch(() => null);
  void incomingSwept;
  // Claves de envíos de Lines e Inbox (lib/send-once.ts).
  const sendClaims = await pruneSendClaims().catch(() => null);
  // CRM: ids de Resend de la dirección BCC de más de 30 días (lib/crm-bcc.ts).
  const crmBccPruned = await import('@/lib/crm-bcc').then((m) => m.pruneBccReceived()).catch(() => null);
  const linkHistory = await pruneLinkHistory().catch(() => null);
  // Inbox y Lines: caché global de vistas previas de links (vencido hace dos semanas y claves viejas con la URL).
  const linkPreviewsPruned = await import('@/lib/wa-extras').then((m) => m.prunePreviewCache()).catch(() => null);
  // Inbox y Lines: ¿el archivado se sincroniza con WhatsApp? Lectura del gateway por línea; escribe solo si cambia (lib/wa-archive-health.ts).
  const waArchiveHealth = await import('@/lib/wa-archive-health').then((m) => m.runArchiveHealth({ deadline: Date.now() + 15_000 })).catch(() => null);
  // Analytics: rollup diario, retención por proyecto y purga de proyectos borrados (claim por proyecto).
  const analytics = await runAnalyticsCron({ budgetMs: 20_000 }).catch(() => null);
  // Alertas de insights: con su propio tope de tiempo y claim por alerta.
  const analyticsAlerts = await runAlertsCron({ budgetMs: 8_000 }).catch(() => null);
  // Suscripciones de insights y tableros: claim por fila.
  const analyticsSubscriptions = await runSubscriptionsCron({ budgetMs: 8_000 }).catch(() => null);
  // Social: reportes de métricas por email, semanales o mensuales (claim por fila).
  const socialReports = await import('@/lib/social-reports').then((m) => m.runSocialReports({ budgetMs: 8_000 })).catch(() => null);
  // Analytics (tipo Metabase): suscripciones de tableros (claim por fila) y caché vencida.
  const biSubscriptions = await runBiSubscriptions({ budgetMs: 8_000 }).catch(() => null);
  const biCache = await pruneBiCache().catch(() => null);
  // Hiring: retención de candidatos (compare-and-set en purge_claimed_at), recordatorios de
  // scorecards (claim en reminded_at) y reservas de Cal de las entrevistas.
  const hiring = {
    purged: await purgeExpiredCandidates().catch(() => null),
    reminders: await sendFeedbackReminders().catch(() => null),
    interviews: await syncAllInterviews().catch(() => null),
  };
  // Lista de espera: una app que salió de Próximamente le avisa a su lista (claim por fila en notified_at).
  const waitlist = await import('@/lib/waitlist').then((m) => m.notifyLiveApps({ limit: 200 })).catch(() => null);
  // People: las licencias aprobadas que empiezan hoy ponen "fuera de la oficina" en Talk (claim por pedido).
  const peopleOoo = await peopleTick().catch(() => null);
  const peopleScheduled = await applyDueChanges().catch(() => null);
  const peopleReviewReminders = await reviewRemindersTick().catch(() => null);
  // People: recordatorios de tareas de onboarding y offboarding (el día antes, el día y el día después).
  const peopleTaskReminders = await taskRemindersTick().catch(() => null);
  // Books: facturas recurrentes (claim por fila en claimed_until + next_date), vencidas (status con compare-and-set) y
  // recordatorios de pago (reminder_count con compare-and-set).
  const books = await import('@/lib/books-recurring').then((m) => m.runBooksCron({ budgetMs: 20_000 })).catch(() => null);
  // Sign: sobres vencidos, recordatorios (claim en reminded_at) y cierres trabados (claim en finalize_claimed_at).
  const sign = await runSignCron().catch(() => null);
  // Forms: retención de respuestas, archivos subidos que nunca se enviaron y visitas viejas (claim por fila en purge_claimed_at).
  const forms = await import('@/lib/forms/responses').then((m) => m.purgeFormsRetention()).catch(() => null);
  // Papelera del CRM: lo borrado hace más de 90 días se descarta para siempre.
  const trashPurged = await purgeExpiredTrash().catch(() => null);
  // Archivo de propiedades del CRM: lo archivado hace más de 90 días se borra para siempre.
  const archivedPropertiesPurged = await purgeExpiredArchivedProperties().catch(() => null);
  // Papelera de las limpiezas por retención e inactividad (lib/soft-delete.ts): lo vencido se purga con sus archivos.
  const softDeletedPurged = await import('@/lib/soft-delete').then((m) => m.purgeDueSoftDeleted()).catch(() => null);
  // Push de Lines y Talk: los avisos guardan texto del mensaje; lo no pedido en 24 h se borra.
  const pushNotificationsPruned = await import('@/lib/groups-push').then((m) => m.pruneNotifications()).catch(() => null);
  // Retención de seguridad: eventos de más de un año, sesiones terminadas hace más de 90 días.
  const securityPurged = await import('@/lib/account-security').then((m) => m.purgeSecurityRecords()).catch(() => null);
  // Borrados de cuenta o workspace pedidos hace 30 días (lib/privacy.ts, reclamo por fila).
  const erasures = await import('@/lib/privacy').then((m) => m.runDueErasures()).catch((err) => {
    console.error('[cron] erasures', err);
    return null;
  });
  // Board: papelera de más de 30 días y eventos de tiempo real viejos (son efímeros).
  const boardTrashPurged = await purgeBoardTrash().catch(() => null);
  const boardEventsPruned = await pruneBoardEvents().catch(() => null);
  // Asistente: adjuntos que se subieron y nunca se mandaron (más de 24 h), con claim por fila.
  const assistantFilesSwept = await sweepUnclaimedAttachments({ limit: 200 }).catch(() => null);
  // Board: texto buscable de las pizarras de antes (por lotes, con claim por fila).
  const boardSearchBackfill = await backfillSearchText({ limit: 200 }).catch(() => null);
  // Docs: dominios del sitio publicado que nadie verificó en UNVERIFIED_TTL_DAYS se liberan.
  const docsDomainsPurged = await purgeExpiredSiteDomains().catch(() => null);
  // Flow: corridas y pasos más viejos que la retención del workspace (lotes acotados).
  // Emails de ciclo de vida: claim por persona (lifecycle_state) y por envío (UNIQUE en lifecycle_sends).
  // Sin RESEND_API_KEY no hace nada (lo dice una vez en el log).
  const lifecycle = await import('@/lib/lifecycle/scheduler').then((m) => m.runLifecycleEmails({ limit: 100, budgetMs: 15_000 })).catch(() => null);
  const flowPruned = await pruneFlowRuns({ budgetMs: 15_000 }).catch(() => null);
  // Primero el sync (detecta respuestas → salen de la secuencia), después los envíos.
  // Van antes de la cola de Flow: son acotados y no pueden quedar sin correr.
  const emailSync = await syncDueMailboxes({ limit: 25, maxMessages: 50 }).catch(() => null);
  const outlookSync = await syncDueOutlookMailboxes({ limit: 25, maxMessages: 50 }).catch(() => null);
  const sequences = await processSequences({ limit: 100 }).catch(() => null);
  // Voice: lo mismo que cada minuto, más la limpieza de reuniones vacías y subidas huérfanas.
  const voice = await runVoiceCron({ budgetMs: 20_000 }).catch(() => null);
  // Groups: instancias del QR administrado que quedaron sin borrar (claim por fila).
  const groupsBridge = await retryManagedDeletes({ limit: 20 }).catch(() => null);
  // Lead scoring: recálculo completo una vez por día por workspace (ventanas de N días).
  const scoring = await runNightlyScoring(new Date(), 10).catch(() => null);
  // Flow con presupuesto: no empieza corridas nuevas pasados ~150 s del tick
  // (lo que quede sigue en cola para el próximo tick o el worker).
  // Agents: re-descarga las URLs de conocimiento con más de 24 h (de a pocas por tick).
  const agentKnowledge = await resyncStaleKnowledgeUrls({ limit: 30 }).catch(() => null);
  // Agents: eventos ya procesados de Slack/Messenger/Instagram de más de 3 días.
  await import('@/lib/agents-channels').then((m) => m.pruneChannelEvents()).catch(() => null);
  // Shop: recordatorios de checkouts abandonados (reclama cada fila; topes por tienda y de tiempo).
  const shopAbandoned = await sendAbandonedEmails().catch(() => null);
  // Agents: picos de la última hora → email al dueño (con throttle por agente).
  const agentAlerts = await checkAgentAlerts().catch(() => null);
  // Agents: puntaje con AI y memoria de las conversaciones inactivas (claim por fila), y redacción de datos personales.
  const agentQuality = await processIdleConversations({ limit: 40, budgetMs: 40_000 }).catch(() => null);
  const agentRedacted = await redactIdleConversations({ limit: 100 }).catch(() => null);
  const flow = await processFlowQueue({ limit: 200, budgetMs: Math.max(0, FLOW_BUDGET_MS - (Date.now() - tickStart)) });
  // Robots al final: son lo más lento y usan el tiempo que queda (con margen).
  // En Vercel también los corre /api/cron/robots cada 5 min; self-host puede
  // llamar solo al tick. El compare-and-set de next_run_at evita dobles corridas.
  const robots = await runDueRobots(new Date(), 100, Math.max(0, 270_000 - (Date.now() - tickStart)));
  const ideas = await importResearchIdeas(
    (researchIdeas as unknown[]).flatMap((i) => {
      const p = researchIdeaSchema.safeParse(i);
      return p.success ? [p.data] : [];
    }),
  )
    .then((r) => ({ created: r.created.length }))
    .catch(() => null);
  // Pedidos del asistente que no llegaron a su issue de GitHub (solo con BACKLOG_GITHUB_*).
  const backlogIssues = await syncPendingBacklogIssues({ limit: 20 }).catch(() => null);
  return NextResponse.json({ waArchiveHealth, shopAbandoned, lifecycle, groupsBridge, peopleScheduled, peopleReviewReminders, peopleTaskReminders, reminders: await reminders.json(), webhookRetries, dueTasks, crmWorkflowWaits, crmActivityCriteria, crmScheduledEmails, taskDigests, crmDashboardEmails, socialReports, chatEmails, noteReminders, talkRetention, docReminders, docVerify, docAuditPruned, trackCycles, trackRecurring, trackReminders, trackDueNotices, trackPlanReminders, trackInitiativeReminders, trackHousekeeping, trackSla, trackAgents, trackEmails, trackSlackDms, trackDigests, dailyBriefs, trackUpdatesEmails, linkSafety, linkDeferred, offlineRequests, sendClaims, crmBccPruned, linkHistory, analytics, biSubscriptions, biCache, peopleOoo, waitlist, hiring, sign, books, forms, trashPurged, archivedPropertiesPurged, softDeletedPurged, pushNotificationsPruned, securityPurged, erasures, boardTrashPurged, boardEventsPruned, assistantFilesSwept, boardSearchBackfill,
    docsDomainsPurged, linkPreviewsPruned, flowPruned, flow, emailSync, outlookSync, sequences, voice, scoring, agentKnowledge, agentAlerts, agentQuality, agentRedacted, robots, ideas, backlogIssues });
}
