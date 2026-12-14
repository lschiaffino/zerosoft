import { getTranslations } from 'next-intl/server';

const ENTITIES = ['contacts', 'companies', 'deals', 'activities'] as const;

/**
 * Export directo por entidad: links <a> al endpoint, sin JS. Excel y CSV salen
 * para leer (nombres, una columna por propiedad, lib/crm-export-readable.ts);
 * JSON con los ids y los valores crudos.
 */
export default async function ExportPanel({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: 'crm' });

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
      {/* Tickets: su propio export (CSV o Excel para leer, con las propiedades que la persona ve). */}
      <div className="exp-row" data-testid="export-tickets">
        <span className="exp-name">{t('settings.entities.tickets')}</span>
        <span className="exp-actions">
          <a className="btn btn-small" href="/api/crm/tickets/export?format=xlsx" data-testid="export-xlsx" download>
            {t('settings.exportXlsx')}
          </a>
          <a className="btn btn-small" href="/api/crm/tickets/export?format=csv" data-testid="export-csv" download>
            {t('settings.exportCsv')}
          </a>
        </span>
      </div>
    </div>
  );
}
