/**
 * Track: SLAs en días hábiles, como Linear. Sábado y domingo (en la zona del
 * equipo) no cuentan, una semana son 5 días hábiles, y prender o apagar la
 * opción recalcula los SLAs abiertos. Fechas fijas, nunca la hora actual.
 */
import { describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, updateProject } from '@/lib/track-data';
import { getTriageSettings, updateTriageSettings } from '@/lib/track-triage';
import { getIssueSla } from '@/lib/track-sla';
import { addBusinessTime, businessDurationMs, slaDeadlines, slaTimeZone } from '@/lib/track-sla-time';
import { slaRiskAt } from '@/lib/track-triage-shared';
import { makeUser } from './helpers';

vi.mock('@/lib/events', () => ({ emitEvent: async () => {}, emitEventSoon: async () => {} }));

const H = 3_600_000;
const iso = (d: Date) => d.toISOString();

describe('addBusinessTime y slaDeadlines', () => {
  it('en UTC salta el fin de semana', () => {
    // 2026-12-18 es viernes.
    const fri18 = new Date('2026-12-18T18:00:00Z');
    expect(iso(addBusinessTime(fri18, 24 * H, 'UTC'))).toBe('2026-12-21T18:00:00.000Z');
    // Justo hasta el final del viernes.
    expect(iso(addBusinessTime(fri18, 6 * H, 'UTC'))).toBe('2026-12-19T00:00:00.000Z');
    expect(iso(addBusinessTime(fri18, 5 * H, 'UTC'))).toBe('2026-12-18T23:00:00.000Z');
    // Empezar el sábado: corre desde el lunes a las 0 h.
    expect(iso(addBusinessTime(new Date('2026-12-19T10:00:00Z'), 4 * H, 'UTC'))).toBe('2026-12-21T04:00:00.000Z');
    // Un martes, sin fin de semana en el medio: igual que horas corridas.
    expect(iso(addBusinessTime(new Date('2026-12-15T09:00:00Z'), 48 * H, 'UTC'))).toBe('2026-12-17T09:00:00.000Z');
  });

  it('usa los fines de semana de la zona del equipo', () => {
    // Viernes 22:00 en Buenos Aires (UTC-3) = sábado 01:00 UTC: todavía es viernes allá.
    const start = new Date('2026-12-19T01:00:00Z');
    expect(iso(addBusinessTime(start, 1 * H, 'America/Argentina/Buenos_Aires'))).toBe('2026-12-19T02:00:00.000Z');
    // Tres horas: 2 h del viernes y 1 h del lunes (lunes 00:00 local = 03:00 UTC).
    expect(iso(addBusinessTime(start, 3 * H, 'America/Argentina/Buenos_Aires'))).toBe('2026-12-21T04:00:00.000Z');
    // En UTC ese instante ya es sábado: corre desde el lunes.
    expect(iso(addBusinessTime(start, 1 * H, 'UTC'))).toBe('2026-12-21T01:00:00.000Z');
  });

  it('cruza un cambio de horario sin perder horas', () => {
    // Nueva York pasa a horario de verano el domingo 2027-03-14 (fin de semana, no cuenta).
    const fri = new Date('2027-03-12T20:00:00Z'); // viernes 15:00 EST
    // 24 h hábiles: 9 h del viernes (hasta 00:00 EST = 05:00 UTC) y 15 h del lunes desde 00:00 EDT (04:00 UTC).
    expect(iso(addBusinessTime(fri, 24 * H, 'America/New_York'))).toBe('2027-03-15T19:00:00.000Z');
  });

  it('una semana son 5 días hábiles; en horas corridas, como antes', () => {
    expect(businessDurationMs(168)).toBe(5 * 24 * H);
    expect(businessDurationMs(336)).toBe(10 * 24 * H);
    expect(businessDurationMs(72)).toBe(72 * H);
    const mon = new Date('2026-12-14T12:00:00Z');
    expect(iso(slaDeadlines(mon, 168, { businessDays: true, timeZone: 'UTC' }).dueAt)).toBe('2026-12-21T12:00:00.000Z');
    // En riesgo: 24 h hábiles antes (el viernes, no el domingo).
    expect(iso(slaDeadlines(mon, 168, { businessDays: true, timeZone: 'UTC' }).riskAt)).toBe('2026-12-18T12:00:00.000Z');
    const calendar = slaDeadlines(mon, 168, { businessDays: false, timeZone: 'UTC' });
    expect(calendar.dueAt.getTime() - mon.getTime()).toBe(168 * H);
    expect(iso(calendar.riskAt)).toBe(iso(slaRiskAt(mon, 168)));
    expect(iso(slaDeadlines(mon, 12).riskAt)).toBe(iso(slaRiskAt(mon, 12)));
  });

  it('zona inválida = UTC', () => {
    expect(slaTimeZone('Mars/Base')).toBe('UTC');
    expect(slaTimeZone(null)).toBe('UTC');
    expect(slaTimeZone('Europe/Madrid')).toBe('Europe/Madrid');
  });
});

describe('Ajustes del equipo', () => {
  it('prender días hábiles recalcula los SLAs abiertos y valida la zona', async () => {
    const owner = await makeUser('slabd');
    const project = await createProject(owner.id, null, { name: `S ${crypto.randomUUID().slice(0, 6)}` });
    await updateProject(project.id, { triageEnabled: true });
    await updateTriageSettings(project.id, { slaEnabled: true, slaHours: { urgent: 24 } });
    const issue = await createIssue(project.id, owner.id, { title: 'Down', priority: 'urgent' }, { source: 'app' });
    // Inicio fijo un viernes para no depender del día en que corre el test.
    await getDb().prepare('UPDATE track_issue_slas SET started_at = ? WHERE issue_id = ?').run('2026-12-18T18:00:00.000Z', issue.id);

    await expect(updateTriageSettings(project.id, { slaTimeZone: 'Nowhere/City' })).rejects.toMatchObject({ code: 'invalid_timezone' });
    const on = await updateTriageSettings(project.id, { slaBusinessDays: true, slaTimeZone: 'UTC' });
    expect(on.slaBusinessDays).toBe(true);
    expect((await getTriageSettings(project.id)).slaTimeZone).toBe('UTC');
    expect((await getIssueSla(issue.id))?.dueAt).toBe('2026-12-21T18:00:00.000Z');

    await updateTriageSettings(project.id, { slaBusinessDays: false });
    expect((await getIssueSla(issue.id))?.dueAt).toBe('2026-12-19T18:00:00.000Z');
  });
});
