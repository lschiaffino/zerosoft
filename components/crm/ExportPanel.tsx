import { getTranslations } from 'next-intl/server';
import { listObjects } from '@/lib/crm-objects';
import { Link } from '@/i18n/navigation';

const ENTITIES = ['contacts', 'companies', 'deals', 'activities'] as const;
/** Sin JSON: CSV o Excel para leer (lib/crm-export-records.ts). */
const RECORD_ENTITIES = ['leads', 'products', 'quotes'] as const;

/**
 * Export directo por entidad: links <a> al endpoint, sin JS. Excel y CSV salen
 * para leer (nombres, una columna por propiedad, lib/crm-export-readable.ts);
 * JSON con los ids y los valores crudos.
 */
export default async function ExportPanel({ locale, workspaceId }: { locale: string; workspaceId: string }) {
  const [t, objects] = await Promise.all([getTranslations({ locale, namespace: 'crm' }), listObjects(workspaceId)]);
  const readableRow = (key: string, testId: string, label: string, href: string) => (
    <div className="exp-row" key={key} data-testid={testId}>
      <span className="exp-name">{label}</span>
      <span className="exp-actions">
        <a className="btn btn-small" href={`${href}format=xlsx`} data-testid="export-xlsx" download>
          {t('settings.exportXlsx')}
        </a>
        <a className="btn btn-small" href={`${href}format=csv`} data-testid="export-csv" download>
          {t('settings.exportCsv')}
        </a>
      </span>
    </div>
  );

  return (
    <div className="exp">
      <p className="ui-help exp-tagline">{t('settings.exportFormatsHelp')}</p>
      {ENTITIES.map((entity) => (
        <div className="exp-row" key={entity} data-testid={`export-${entity}`}>
          <span className="exp-name">{t(`settings.entities.${entity}`)}</span>
          <span className="exp-actions">
            <a className="btn btn-small" href={`/api/crm/export?entity=${entity}&format=xlsx`} data-testid="export-xlsx" download>
              {t('settings.exportXlsx')}
            </a>
            <a className="btn btn-small" href={`/api/crm/export?entity=${entity}&format=csv&layout=readable`} data-testid="export-csv" download>
              {t('settings.exportCsv')}
            </a>
            <a className="btn btn-small" href={`/api/crm/export?entity=${entity}&format=json`} data-testid="export-json" download>
              {t('settings.exportJson')}
            </a>
          </span>
        </div>
      ))}
      {RECORD_ENTITIES.map((entity) => readableRow(entity, `export-${entity}`, t(`settings.entities.${entity}`), `/api/crm/export?entity=${entity}&`))}
      {/* Tickets: su propio export (CSV o Excel para leer, con las propiedades que la persona ve). */}
      {readableRow('tickets', 'export-tickets', t('settings.entities.tickets'), '/api/crm/tickets/export?')}
      {/* Objetos propios: uno por fila, con su nombre en plural. */}
      {objects.map((o) => readableRow(o.id, `export-obj-${o.slug}`, o.plural, `/api/crm/export?entity=${encodeURIComponent(`obj:${o.id}`)}&`))}
      {/* Los exports por mail de las vistas grandes (lib/crm-export-jobs.ts). */}
      <p className="ui-help exp-jobs">
        <Link href="/app/crm/exports" data-testid="export-jobs-link">
          {t('settings.exportJobsLink')}
        </Link>
      </p>
    </div>
  );
}
