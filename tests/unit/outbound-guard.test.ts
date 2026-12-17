/**
 * Límites de email a personas de afuera (lib/outbound-guard.ts): el tope de los workspaces nuevos, los de adentro que
 * no cuentan, la pausa, la suspensión, el volumen raro que pausa y avisa una vez, y cómo lo usa Sign. Datos inventados.
 */
import { existsSync, readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { forgetSuspension } from '@/lib/account-suspension';
import {
  checkUnusualVolume,
  isNewWorkspace,
  limitsApply,
  outboundStanding,
  pauseOutbound,
  releaseOutbound,
  reserveOutbound,
  resumeOutbound,
  setOutboundTrusted,
} from '@/lib/outbound-guard';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { createEnvelope, listRecipients, saveFields, saveRecipients, sendEnvelope, setDocument } from '@/lib/sign/core';
import { runSignCron } from '@/lib/sign/signing';
import { bulkSend } from '@/lib/sign/templates';
import { SignError, type SignActor } from '@/lib/sign/types';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-outbound-uploads-${process.pid}`);
const MAIL = path.join(os.tmpdir(), `zs-outbound-mail-${process.pid}.jsonl`);
const ENV_KEYS = ['OUTBOUND_GUARD', 'EMAIL_CAPTURE_FILE', 'COST_REPORT_EMAIL', 'OUTBOUND_FLAG_DOMAINS', 'OUTBOUND_FLAG_DOC_DOMAINS', 'OUTBOUND_NEW_DAILY_CAP'] as const;
const saved: Record<string, string | undefined> = {};
const STAFF = 'alerts@staff.example';

beforeAll(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.OUTBOUND_GUARD = 'on';
  process.env.EMAIL_CAPTURE_FILE = MAIL;
  process.env.COST_REPORT_EMAIL = STAFF;
});
afterAll(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(() => {
  forgetSuspension();
  delete process.env.OUTBOUND_FLAG_DOMAINS;
  delete process.env.OUTBOUND_FLAG_DOC_DOMAINS;
  delete process.env.OUTBOUND_NEW_DAILY_CAP;
});

const uid = () => Math.random().toString(36).slice(2, 10);
const mailsTo = (to: string) =>
  existsSync(MAIL)
    ? readFileSync(MAIL, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { to: string; subject: string; text: string })
        .filter((m) => m.to === to)
    : [];

async function owner(label = 'ob') {
  const email = `${label}-${uid()}@owner.example`;
  const u = await upsertUser({ email, name: label, image: null });
  const team = await ensureWorkspace(u.id);
  return { id: u.id, email, teamId: team.id };
}

async function makeOld(id: string) {
  await getDb().prepare("UPDATE users SET created_at = datetime('now', '-30 days') WHERE id = ?").run(id);
}

describe('tope diario', () => {
  it('un workspace nuevo manda hasta 20 por día a gente de afuera; los de adentro no cuentan', async () => {
    const o = await owner();
    const member = await upsertUser({ email: `m-${uid()}@owner.example`, name: 'M', image: null });
    await addMember(o.teamId, member.id, 'member');
    const tag = { ownerId: o.id, source: 'test' };
    const ids: Array<string | null> = [];
    for (let i = 0; i < 20; i++) {
      const r = await reserveOutbound(tag, `p${i}@company${i}.example`);
      expect(r.ok).toBe(true);
      if (r.ok) ids.push(r.id);
    }
    expect(await reserveOutbound(tag, 'late@other.example')).toEqual({ ok: false, reason: 'cap' });
    // El owner y los miembros no cuentan.
    expect(await reserveOutbound(tag, member.email)).toEqual({ ok: true, id: null });
    expect(await reserveOutbound(tag, o.email.toUpperCase())).toEqual({ ok: true, id: null });
    expect((await outboundStanding(o.id)).remaining).toBe(0);
    // Uno que no salió libera su lugar.
    await releaseOutbound(ids[0]);
    expect((await reserveOutbound(tag, 'late@other.example')).ok).toBe(true);
  });

  it('el tope es configurable, y un workspace viejo o de confianza tiene el alto', async () => {
    process.env.OUTBOUND_NEW_DAILY_CAP = '2';
    const fresh = await owner();
    const tag = { ownerId: fresh.id, source: 'test' };
    expect((await reserveOutbound(tag, 'a@a.example')).ok).toBe(true);
    expect((await reserveOutbound(tag, 'b@b.example')).ok).toBe(true);
    expect((await reserveOutbound(tag, 'c@c.example')).ok).toBe(false);
    await setOutboundTrusted(fresh.id, true);
    expect((await reserveOutbound(tag, 'c@c.example')).ok).toBe(true);
    expect((await outboundStanding(fresh.id)).isNew).toBe(false);

    const old = await owner();
    await makeOld(old.id);
    expect(isNewWorkspace({ createdAt: new Date(Date.now() - 8 * 86_400_000).toISOString(), trustedAt: null })).toBe(false);
    expect(isNewWorkspace({ createdAt: new Date().toISOString(), trustedAt: null })).toBe(true);
    const st = await outboundStanding(old.id);
    expect(st.isNew).toBe(false);
    expect(st.cap).toBe(1000);
  });

  it('solo corre en los tests que lo piden', () => {
    process.env.OUTBOUND_GUARD = 'off';
    expect(limitsApply('x@y.example')).toBe(false);
    delete process.env.OUTBOUND_GUARD;
    // En los tests sin OUTBOUND_GUARD=on, solo el dominio del e2e.
    expect(limitsApply('x@y.example')).toBe(false);
    process.env.OUTBOUND_GUARD = 'on';
    expect(limitsApply('x@y.example')).toBe(true);
  });
});

describe('pausa y suspensión', () => {
  it('con el correo en pausa o la cuenta suspendida no sale nada; reanudar lo destraba', async () => {
    const o = await owner();
    const tag = { ownerId: o.id, source: 'test' };
    expect(await pauseOutbound(o.id, 'abuse_reports')).toBe(true);
    expect(await pauseOutbound(o.id, 'abuse_reports')).toBe(false);
    expect(await reserveOutbound(tag, 'a@a.example')).toEqual({ ok: false, reason: 'paused' });
    expect((await outboundStanding(o.id)).blocked).toBe('paused');
    expect(await resumeOutbound(o.id)).toBe(true);
    expect((await reserveOutbound(tag, 'a@a.example')).ok).toBe(true);

    await getDb().prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(new Date().toISOString(), o.id);
    forgetSuspension(o.id);
    expect(await reserveOutbound(tag, 'a@a.example')).toEqual({ ok: false, reason: 'suspended' });
  });

  it('sendEmail no lo manda y dice por qué', async () => {
    const o = await owner();
    await pauseOutbound(o.id, 'abuse_reports');
    const to = `blocked-${uid()}@far.example`;
    const res = await sendEmail({ to, subject: 'Hi', text: 'Hi', outbound: { ownerId: o.id, source: 'test' } });
    expect(res).toMatchObject({ ok: false, code: 'blocked', error: 'outbound_paused', retryable: false });
    expect(mailsTo(to)).toHaveLength(0);
    // Sin outbound (un aviso a la persona misma), sale igual.
    expect((await sendEmail({ to, subject: 'Hi', text: 'Hi' })).ok).toBe(true);
  });
});

describe('volumen raro', () => {
  it('muchos dominios en poco tiempo pausan el workspace y avisan al staff una vez', async () => {
    process.env.OUTBOUND_FLAG_DOMAINS = '5';
    const o = await owner();
    await makeOld(o.id);
    const before = mailsTo(STAFF).length;
    const tag = { ownerId: o.id, source: 'test', detect: true };
    for (let i = 0; i < 4; i++) {
      expect((await sendEmail({ to: `p@d${i}-${uid()}.example`, subject: 's', text: 't', outbound: tag })).ok).toBe(true);
    }
    expect((await outboundStanding(o.id)).blocked).toBeNull();
    expect((await sendEmail({ to: `p@d5-${uid()}.example`, subject: 's', text: 't', outbound: tag })).ok).toBe(true);
    expect((await outboundStanding(o.id)).blocked).toBe('paused');
    expect(mailsTo(STAFF).length).toBe(before + 1);
    expect(mailsTo(STAFF).pop()!.text).toContain(o.id);
    // Ya en pausa: no vuelve a avisar y no sale más.
    expect((await sendEmail({ to: `p@d6-${uid()}.example`, subject: 's', text: 't', outbound: tag })).ok).toBe(false);
    expect(await checkUnusualVolume(tag)).toBe(false);
    expect(mailsTo(STAFF).length).toBe(before + 1);
    // Reanudado, lo de antes no cuenta.
    await resumeOutbound(o.id);
    expect((await sendEmail({ to: `p@d7-${uid()}.example`, subject: 's', text: 't', outbound: tag })).ok).toBe(true);
    expect((await outboundStanding(o.id)).blocked).toBeNull();
  });

  it('el mismo documento a muchos dominios también; sin detect, no', async () => {
    process.env.OUTBOUND_FLAG_DOC_DOMAINS = '3';
    const o = await owner();
    await makeOld(o.id);
    const plain = { ownerId: o.id, source: 'test', docKey: 'doc-1' };
    for (let i = 0; i < 4; i++) await sendEmail({ to: `p@x${i}-${uid()}.example`, subject: 's', text: 't', outbound: plain });
    expect((await outboundStanding(o.id)).blocked).toBeNull();
    const tag = { ...plain, detect: true };
    await sendEmail({ to: `p@y-${uid()}.example`, subject: 's', text: 't', outbound: tag });
    expect((await outboundStanding(o.id)).blocked).toBe('paused');
    const state = (await getDb().prepare('SELECT paused_reason FROM outbound_mail_state WHERE owner_id = ?').get(o.id)) as { paused_reason: string };
    expect(state.paused_reason).toBe('volume_same_document');
  });
});

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('Page 1', { x: 50, y: 700 });
  return Buffer.from(await doc.save());
}

async function draft(actor: SignActor, emails: string[], reminderDays = 0) {
  const env = await createEnvelope(actor, { title: `Contract ${uid()}`, otpRequired: false, signingOrder: 'parallel', reminderDays });
  await setDocument(actor, env.id, { bytes: await pdf(), name: 'contract.pdf' });
  const rs = await saveRecipients(
    actor,
    env.id,
    emails.map((email, i) => ({ role: 'signer' as const, name: `Person ${i}`, email, routingOrder: 1 })),
  );
  await saveFields(
    actor,
    env.id,
    rs.map((r) => ({ recipientId: r.id, kind: 'signature' as const, page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.06 })),
  );
  return env;
}

describe('Sign', () => {
  it('enviar un sobre que pasa el tope da el error claro y no sale nada', async () => {
    process.env.OUTBOUND_NEW_DAILY_CAP = '2';
    const o = await owner('sg');
    const actor: SignActor = { ws: o.id, person: o.id, admin: true, email: o.email, name: 'Owner' };
    const ok = await draft(actor, [`a-${uid()}@a.example`, `b-${uid()}@b.example`]);
    await sendEnvelope(actor, ok.id);
    const over = await draft(actor, [`c-${uid()}@c.example`]);
    await expect(sendEnvelope(actor, over.id)).rejects.toMatchObject({ code: 'outbound_cap', status: 429 });
    const [r] = await listRecipients(over.id);
    expect(mailsTo(r.email)).toHaveLength(0);
  });

  it('un workspace nuevo no hace envíos masivos', async () => {
    const o = await owner('sg');
    const actor: SignActor = { ws: o.id, person: o.id, admin: true, email: o.email, name: 'Owner' };
    const err = await bulkSend(actor, 'tpl_missing', { csv: 'name,email\nA,a@a.example' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SignError);
    expect((err as SignError).code).toBe('bulk_new_workspace');
  });

  it('los recordatorios paran con el correo en pausa', async () => {
    const o = await owner('sg');
    await makeOld(o.id);
    const actor: SignActor = { ws: o.id, person: o.id, admin: true, email: o.email, name: 'Owner' };
    const to = `rem-${uid()}@r.example`;
    const env = await draft(actor, [to], 1);
    await sendEnvelope(actor, env.id);
    expect(mailsTo(to)).toHaveLength(1);
    await pauseOutbound(o.id, 'abuse_reports');
    await runSignCron(new Date(Date.now() + 2 * 86_400_000));
    expect(mailsTo(to)).toHaveLength(1);
    await resumeOutbound(o.id);
    await runSignCron(new Date(Date.now() + 2 * 86_400_000));
    expect(mailsTo(to)).toHaveLength(2);
  });
});
