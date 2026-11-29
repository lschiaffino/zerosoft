/**
 * CRM C7: el nombre propio de una propiedad de fábrica también se ve en los
 * campos de los reportes propios (y sus widgets de dashboard), en el filtro de
 * lifecycle de la barra de contactos y de empresas, y en las columnas del
 * detalle de un dashboard (por objeto). Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import en from '@/messages/en/crm.json';
import { BUILTIN_FIELDS } from '@/lib/crm-report-builder';
import { applyMessageOverrides, customPropertyLabel, LABEL_PROPERTIES, labelOverrides, type LabelEntity } from '@/lib/crm-property-labels-shared';
import { drillEntity, drillStatusProperty } from '@/components/crm/dash/drillHeads';

/** Campo nativo de reportes → propiedad renombrable (los que nombran lo mismo). */
const REPORT_FIELDS: Record<'contact' | 'company' | 'deal', [LabelEntity, Record<string, string>]> = {
  contact: ['contacts', { email: 'email', phone: 'phone', jobTitle: 'jobTitle', city: 'city', country: 'country', lifecycle: 'lifecycleStage', leadStatus: 'leadStatus', source: 'source', owner: 'ownerId' }],
  company: ['companies', { name: 'name', domain: 'domain', industry: 'industry', employees: 'employees', city: 'city', country: 'country', lifecycle: 'lifecycleStage', owner: 'ownerId' }],
  deal: ['deals', { name: 'name', amount: 'amount', stage: 'stageId', priority: 'priority', source: 'source', owner: 'ownerId', closeDate: 'closeDate' }],
};

describe('nombres propios en reportes, dashboards y la barra de filtros', () => {
  it('cada campo nativo de reportes que nombra una propiedad renombrable toma su nombre propio', () => {
    for (const [obj, [entity, map]] of Object.entries(REPORT_FIELDS)) {
      const names = BUILTIN_FIELDS[obj as keyof typeof REPORT_FIELDS].map((f) => f.name);
      for (const [field, property] of Object.entries(map)) {
        expect(names, `${obj}.${field}`).toContain(field);
        expect(LABEL_PROPERTIES[entity][property], `${obj}.${field}`).toContain(`reportBuilder.fields.${obj}.${field}`);
      }
    }
  });

  it('el lifecycle de la barra de filtros es una clave por objeto', () => {
    const o = labelOverrides([
      { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' },
      { entity: 'companies', property: 'lifecycleStage', label: 'Account tier' },
      { entity: 'deals', property: 'priority', label: 'Urgency' },
    ]);
    expect(o).toMatchObject({
      'listBar.contactLifecycle': 'Customer stage',
      'listBar.companyLifecycle': 'Account tier',
      'reportBuilder.fields.contact.lifecycle': 'Customer stage',
      'reportBuilder.fields.company.lifecycle': 'Account tier',
      'reportBuilder.fields.deal.priority': 'Urgency',
    });
    const msgs = applyMessageOverrides({ crm: en } as Record<string, unknown>, o, 'crm') as { crm: typeof en };
    expect(msgs.crm.listBar.contactLifecycle).toBe('Customer stage');
    expect(msgs.crm.listBar.companyLifecycle).toBe('Account tier');
    expect(msgs.crm.reportBuilder.fields.deal.priority).toBe('Urgency');
    // Lo que nombra varios objetos con una sola clave queda igual.
    expect(msgs.crm.dash.drill.cols.owner).toBe(en.dash.drill.cols.owner);
  });

  it('columnas del detalle de un dashboard: el nombre propio del objeto que se ve, o null', () => {
    const o = labelOverrides([
      { entity: 'deals', property: 'ownerId', label: 'Account exec' },
      { entity: 'deals', property: 'amount', label: 'ARR' },
    ]);
    expect(customPropertyLabel(o, 'deals', 'ownerId')).toBe('Account exec');
    expect(customPropertyLabel(o, 'deals', 'amount')).toBe('ARR');
    expect(customPropertyLabel(o, 'contacts', 'ownerId')).toBeNull();
    expect(customPropertyLabel(o, 'deals', 'stageId')).toBeNull();
    expect(customPropertyLabel(o, 'deals', 'constructor')).toBeNull();
    expect(customPropertyLabel(o, 'leads' as LabelEntity, 'ownerId')).toBeNull();
    expect(customPropertyLabel({}, 'deals', 'ownerId')).toBeNull();
  });

  it('la columna de estado del detalle sigue a lo que traen las filas: etapa, lifecycle u origen', () => {
    const o = labelOverrides([
      { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' },
      { entity: 'contacts', property: 'source', label: 'Channel' },
      { entity: 'deals', property: 'stageId', label: 'Step' },
    ]);
    const head = (object: Parameters<typeof drillStatusProperty>[0], kind: Parameters<typeof drillStatusProperty>[1]) => {
      const prop = drillStatusProperty(object, kind);
      return prop ? customPropertyLabel(o, ...prop) : null;
    };
    expect(head('contact', 'lifecycle')).toBe('Customer stage');
    // "Contactos nuevos por origen": las filas traen el origen, no el lifecycle.
    expect(head('contact', 'source')).toBe('Channel');
    expect(head('deal', 'stage')).toBe('Step');
    expect(head('company', 'lifecycle')).toBeNull();
    expect(head('activity', 'activityType')).toBeNull();
    expect(head('deal', 'lifecycle')).toBeNull();
    expect(head('company', 'source')).toBeNull();
    expect(head(undefined, undefined)).toBeNull();
    expect(drillEntity('deal')).toBe('deals');
    expect(drillEntity('activity')).toBeNull();
  });
});
