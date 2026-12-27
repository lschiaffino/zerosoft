import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createCustomField, createPipeline, createStage } from '@/lib/crm';
import { detectDateOrder, importContacts, importDeals, normalizeImportDates, parseImportDate } from '@/lib/crm-import';
import { importActivities, parseImportDateTime } from '@/lib/crm-import-activities';
import { makeUser } from './helpers';

/**
 * Import de CSV: el orden día/mes de una columna se decide con todo el archivo. Si alguna fecha de la
 * columna solo puede ser día primero (25/03/2026), las ambiguas (05/03/2026) también lo son: 5 de marzo.
 * Sin pistas, o con pistas para los dos lados, queda mes primero (los exports de HubSpot).
 */
describe('orden de fechas de una columna', () => {
  it('detecta día primero, mes primero o sin pistas', () => {
    expect(detectDateOrder(['05/03/2026', '25/03/2026'])).toBe('dmy');
    expect(detectDateOrder(['05/03/2026', '03/25/2026'])).toBe('mdy');
    expect(detectDateOrder(['05/03/2026', '2026-03-25', '', undefined])).toBe('mdy');
    // Pistas contradictorias: no se adivina, queda como antes.
    expect(detectDateOrder(['25/03/2026', '03/25/2026'])).toBe('mdy');
    expect(detectDateOrder(['05.03.2026', '31.12.2026'])).toBe('dmy');
  });

  it('parseImportDate con el orden de la columna', () => {
    expect(parseImportDate('05/03/2026')).toBe('2026-05-03');
    expect(parseImportDate('05/03/2026', 'dmy')).toBe('2026-03-05');
    // Lo que no es ambiguo no cambia con el orden.
    expect(parseImportDate('25/03/2026', 'mdy')).toBe('2026-03-25');
    expect(parseImportDate('03/25/2026', 'dmy')).toBe('2026-03-25');
    expect(parseImportDate('2026-03-05', 'dmy')).toBe('2026-03-05');
  });

  it('normalizeImportDates reescribe solo las columnas de fecha que son día primero', () => {
    type Row = { closeDate: string; name: string; custom?: Record<string, string> };
    const rows: Row[] = [
      { closeDate: '05/03/2026', name: '05/03/2026', custom: { renewal: '01/02/2027', code: '01/02/2027' } },
      { closeDate: '25/03/2026', name: 'b', custom: { renewal: '13/02/2027' } },
    ];
    const out = normalizeImportDates(rows, ['closeDate'], ['renewal']);
    expect(out[0]).toEqual({ closeDate: '2026-03-05', name: '05/03/2026', custom: { renewal: '2027-02-01', code: '01/02/2027' } });
    expect(out[1]).toEqual({ closeDate: '2026-03-25', name: 'b', custom: { renewal: '2027-02-13' } });
    // Los originales no se tocan.
    expect(rows[0].closeDate).toBe('05/03/2026');
    // Una columna sin pistas queda igual (mes primero, como hasta ahora).
    const mdy = normalizeImportDates<{ closeDate: string; custom?: Record<string, string> }>([{ closeDate: '05/03/2026' }], ['closeDate'], []);
    expect(mdy[0].closeDate).toBe('05/03/2026');
  });
});

describe('Import de CSV con fechas día primero', () => {
  it('deal: la fecha de cierre ambigua sigue al resto de la columna', async () => {
    const u = await makeUser('impdate');
    const p = await createPipeline(u.id, 'Ventas');
    await createStage(u.id, p.id, { name: 'Nuevo' });
    await createCustomField(u.id, { entity: 'deals', name: 'kickoff', label: 'Kickoff', type: 'date' });
    const res = await importDeals(
      u.id,
      [
        { name: 'Uno', closeDate: '05/03/2026', custom: { kickoff: '02/01/2026' } },
        { name: 'Dos', closeDate: '25/03/2026', custom: { kickoff: '20/01/2026' } },
      ],
      'skip',
    );
    expect(res.errors).toEqual([]);
    const rows = (await getDb().prepare('SELECT name, close_date, custom FROM crm_deals WHERE user_id = ? ORDER BY name').all(u.id)) as Array<{
      name: string;
      close_date: string;
      custom: string;
    }>;
    const uno = rows.find((r) => r.name === 'Uno')!;
    expect(uno.close_date.slice(0, 10)).toBe('2026-03-05');
    expect(JSON.parse(uno.custom)).toMatchObject({ kickoff: '2026-01-02' });
  });

  it('actividades: la fecha con hora sigue al resto de la columna', async () => {
    expect(parseImportDateTime('05/03/2026 14:30')).toBe('2026-05-03 14:30:00');
    expect(parseImportDateTime('05/03/2026 14:30', 'dmy')).toBe('2026-03-05 14:30:00');
    expect(detectDateOrder(['05/03/2026 14:30', '25/03/2026 9:00 AM'])).toBe('dmy');

    const u = await makeUser('impdatea');
    await importContacts(u.id, [{ email: 'ana@impdate-act.example', firstName: 'Ana' }], 'skip');
    const res = await importActivities(
      u.id,
      [
        { activityType: 'Note', body: 'Primera', activityDate: '05/03/2026 14:30', contactEmail: 'ana@impdate-act.example' },
        { activityType: 'Note', body: 'Segunda', activityDate: '25/03/2026 09:00', contactEmail: 'ana@impdate-act.example' },
      ],
      'skip',
    );
    expect(res.errors).toEqual([]);
    const rows = (await getDb().prepare('SELECT * FROM crm_activities WHERE user_id = ? AND body = ?').all(u.id, 'Primera')) as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    const stored = JSON.stringify(rows[0]);
    expect(stored).toContain('2026-03-05 14:30:00');
    expect(stored).not.toContain('2026-05-03');
  });

  it('contacto: un campo de fecha día primero', async () => {
    const u = await makeUser('impdatec');
    await createCustomField(u.id, { entity: 'contacts', name: 'birthday', label: 'Birthday', type: 'date' });
    const res = await importContacts(
      u.id,
      [
        { email: 'uno@impdate.example', custom: { birthday: '04/07/1990' } },
        { email: 'dos@impdate.example', custom: { birthday: '30/11/1985' } },
      ],
      'skip',
    );
    expect(res.errors).toEqual([]);
    const row = (await getDb().prepare('SELECT custom FROM crm_contacts WHERE user_id = ? AND email = ?').get(u.id, 'uno@impdate.example')) as {
      custom: string;
    };
    expect(JSON.parse(row.custom)).toMatchObject({ birthday: '1990-07-04' });
  });
});
