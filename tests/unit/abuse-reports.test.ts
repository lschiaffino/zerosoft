/**
 * Reportar abuso (lib/abuse-reports.ts): el token firmado, un reporte por persona, la pausa con varios y un solo
 * aviso al staff, y el pie en los emails de Sign. Datos inventados.
 */
import { existsSync, readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { abuseFooter, abuseReportToken, abuseReportUrl, readAbuseReportToken, recordAbuseReport } from '@/lib/abuse-reports';
import { outboundStanding } from '@/lib/outbound-guard';

const MAIL = path.join(os.tmpdir(), `zs-abuse-mail-${process.pid}.jsonl`);
const STAFF = 'reports@staff.example';
const saved: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const k of ['EMAIL_CAPTURE_FILE', 'COST_REPORT_EMAIL', 'ABUSE_REPORT_PAUSE_AT']) saved[k] = process.env[k];
  process.env.EMAIL_CAPTURE_FILE = MAIL;
  process.env.COST_REPORT_EMAIL = STAFF;
  process.env.ABUSE_REPORT_PAUSE_AT = '3';
});
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const uid = () => Math.random().toString(36).slice(2, 10);
const staffMails = () =>
  existsSync(MAIL)
    ? readFileSync(MAIL, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { to: string; text: string })
        .filter((m) => m.to === STAFF)
    : [];

async function owner() {
  return upsertUser({ email: `rep-${uid()}@owner.example`, name: 'Owner', image: null });
}

describe('token', () => {
  it('ida y vuelta, y uno alterado no vale', () => {
    const token = abuseReportToken({ ownerId: 'u_1', source: 'sign', ref: 'env_1' })!;
    expect(readAbuseReportToken(token)).toEqual({ ownerId: 'u_1', source: 'sign', ref: 'env_1' });
    const [payload, sig] = token.split('.');
    const forged = `${Buffer.from('u_2|sign|env_1').toString('base64url')}.${sig}`;
    expect(readAbuseReportToken(forged)).toBeNull();
    expect(readAbuseReportToken(`${payload}.x${sig.slice(1)}`)).toBeNull();
    expect(readAbuseReportToken('')).toBeNull();
    expect(readAbuseReportToken(undefined)).toBeNull();
  });

  it('el link y el pie del email', () => {
    expect(abuseReportUrl('es', { ownerId: 'u_1', source: 'sign' })).toMatch(/\/es\/report-abuse\?t=/);
    const footer = abuseFooter('pt', { ownerId: 'u_1', source: 'send', ref: 'l_1' })!;
    expect(footer.text).toContain('Denunciar abuso: http');
    expect(footer.html).toContain('href="');
  });
});

describe('reportes', () => {
  it('uno por persona; con tres de personas distintas pausa el correo y avisa una vez', async () => {
    const o = await owner();
    const token = abuseReportToken({ ownerId: o.id, source: 'sign', ref: 'env_x' })!;
    const before = staffMails().length;
    expect(await recordAbuseReport({ token, ip: '198.51.100.1', reason: 'phishing' })).toEqual({ ok: true, paused: false });
    // La misma persona otra vez no suma.
    expect(await recordAbuseReport({ token, ip: '198.51.100.1' })).toEqual({ ok: true, paused: false });
    expect(await recordAbuseReport({ token, ip: '198.51.100.2' })).toEqual({ ok: true, paused: false });
    expect((await outboundStanding(o.id)).blocked).toBeNull();
    expect(await recordAbuseReport({ token, ip: '198.51.100.3' })).toEqual({ ok: true, paused: true });
    expect((await outboundStanding(o.id)).blocked).toBe('paused');
    expect(staffMails().length).toBe(before + 1);
    expect(staffMails().pop()!.text).toContain('abuse reports');
    // Más reportes no vuelven a avisar.
    expect(await recordAbuseReport({ token, ip: '198.51.100.4' })).toEqual({ ok: true, paused: false });
    expect(staffMails().length).toBe(before + 1);
    const rows = (await getDb().prepare('SELECT reason FROM abuse_reports WHERE owner_id = ? ORDER BY created_at').all(o.id)) as Array<{ reason: string }>;
    expect(rows).toHaveLength(4);
    expect(rows[0].reason).toBe('phishing');
  });

  it('un token inválido no guarda nada', async () => {
    expect(await recordAbuseReport({ token: 'nope.nope', ip: '198.51.100.9' })).toEqual({ ok: false, error: 'invalid' });
  });
});
