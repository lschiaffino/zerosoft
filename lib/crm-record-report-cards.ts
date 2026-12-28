/**
 * CRM — tarjetas de reporte de la ficha (las custom cards de HubSpot con un
 * reporte): corre un reporte propio (lib/crm-custom-reports.ts) filtrado al
 * registro abierto. Server-only.
 *
 * Mismas reglas que los reportes y los dashboards:
 * - el reporte tiene que ser del workspace (cualquier persona del workspace ve
 *   los reportes propios, igual que en Reportes › Propios);
 * - los registros que la persona no puede ver no cuentan (su alcance va al SQL);
 * - un reporte que usa una propiedad que la persona tiene oculta no se corre
 *   para ella: la tarjeta lo dice, sin mostrar el campo ni el valor.
 */
import type { SessionUser } from './session';
import { getDb, type Db } from './db';
import type { OwnerScope } from './crm-visibility';
import { sessionFieldViewer } from './crm-field-perms';
import { listReportOwners } from './crm-dashboards';
import {
  configUsesHidden,
  getCustomReport,
  ReportError,
  runReport,
  viewerHiddenKeys,
  type ReportRecordFilter,
} from './crm-custom-reports';
import type { ReportResult, ReportViz } from './crm-report-builder';
import type { RecordCustomCard } from './crm-record-layout-shared';

export type RecordReportCardData =
  | { kind: 'ok'; reportId: string; reportName: string; viz: ReportViz; result: ReportResult }
  | { kind: 'error'; code: 'report_missing' | 'hidden_field' | 'report_failed' };

/**
 * Datos de cada tarjeta de reporte (por id de tarjeta). Recibe solo las
 * tarjetas que la vista muestra (placedCustomCards): las demás no se corren.
 */
export async function recordReportCards(
  user: SessionUser,
  cards: readonly RecordCustomCard[],
  record: ReportRecordFilter,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<Record<string, RecordReportCardData>> {
  const reportCards = cards.filter((c) => c.type === 'report');
  if (!reportCards.length) return {};
  const viewer = sessionFieldViewer(user);
  const [isHidden, owners] = await Promise.all([viewerHiddenKeys(viewer, db), listReportOwners(user, scope)]);
  const people = owners.map((o) => ({ id: o.id, name: o.name || o.email }));
  const out: Record<string, RecordReportCardData> = {};
  await Promise.all(
    reportCards.map(async (card) => {
      const report = card.reportId ? await getCustomReport(user.id, card.reportId, db) : null;
      if (!report) {
        out[card.id] = { kind: 'error', code: 'report_missing' };
        return;
      }
      if (configUsesHidden(report.config, isHidden)) {
        out[card.id] = { kind: 'error', code: 'hidden_field' };
        return;
      }
      try {
        const result = await runReport(user.id, report.config, { scope, people, viewer, record }, db);
        out[card.id] = { kind: 'ok', reportId: report.id, reportName: report.name, viz: report.config.viz, result };
      } catch (e) {
        out[card.id] = { kind: 'error', code: e instanceof ReportError && e.code === 'invalid_field' ? 'hidden_field' : 'report_failed' };
      }
    }),
  );
  return out;
}
