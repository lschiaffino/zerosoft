import { describe, expect, it } from 'vitest';
import { INDEX_TABLES } from '@/components/crm/tableColumns';
import { orderedColumns } from '@/lib/crm-views-shared';

/**
 * Columnas por defecto de los listados del CRM: las de HubSpot, en su orden
 * (fila `default-columns` de content/feature-parity/crm.ts). Es lo que ve
 * quien abre el listado sin haber elegido columnas ni una vista.
 */
const defaults = (entity: keyof typeof INDEX_TABLES) => {
  const cols = INDEX_TABLES[entity].columns;
  return orderedColumns(cols.filter((c) => c.defaultVisible).map((c) => c.id), cols.map((c) => c.id), 'name');
};

describe('default columns of the CRM lists', () => {
  it('contacts: Name, Email, Phone number, Contact owner, Primary company, Last activity date, Lead status, Create date', () => {
    expect(defaults('contacts')).toEqual(['name', 'email', 'phone', 'owner', 'company', 'lastActivity', 'leadStatus', 'created']);
  });

  it('companies: Company name, Company owner, Create date, Phone number, Last activity date, City and Country/Region, Industry', () => {
    expect(defaults('companies')).toEqual(['name', 'owner', 'created', 'phone', 'lastActivity', 'location', 'industry']);
  });

  it('deals: Deal name, Deal stage, Close date, Deal owner, Amount', () => {
    expect(defaults('deals')).toEqual(['name', 'stage', 'closeDate', 'owner', 'amount']);
  });

  it('what left the defaults is still offered in Edit columns', () => {
    const ids = (e: keyof typeof INDEX_TABLES) => INDEX_TABLES[e].columns.map((c) => c.id);
    for (const id of ['lifecycle', 'tags', 'source', 'score']) expect(ids('contacts')).toContain(id);
    for (const id of ['domain', 'contacts', 'deals', 'lifecycle', 'tags']) expect(ids('companies')).toContain(id);
    for (const id of ['priority', 'company', 'tags', 'created']) expect(ids('deals')).toContain(id);
  });
});
