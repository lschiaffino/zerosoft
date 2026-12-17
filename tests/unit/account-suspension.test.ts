/**
 * Cuentas suspendidas (lib/account-suspension.ts): la sesión, las API keys, el workspace, las páginas públicas y los
 * sobres de Sign que ya habían salido. Datos inventados.
 */
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, getUserById, upsertUser } from '@/lib/db';
import { createSession, getSessionRow, sessionState } from '@/lib/account-security';
import { forgetSuspension, isSuspended, listSuspendedAccounts, ownerSuspended, suspendAccount, unsuspendAccount } from '@/lib/account-suspension';
import { createApiKey, validateApiKeyAuth } from '@/lib/api-auth';
import { addMember, resolveWorkspace } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { createEnvelope, getEnvelopeRow, listRecipients, recipientToken, saveFields, saveRecipients, sendEnvelope, setDocument } from '@/lib/sign/core';
import { resolveToken } from '@/lib/sign/signing';
import type { SignActor } from '@/lib/sign/types';
import { makeUser } from './helpers';

process.env.UPLOADS_DIR = path.join(os.tmpdir(), `zs-suspension-uploads-${process.pid}`);

const uid = () => Math.random().toString(36).slice(2, 10);

async function pdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText('Page 1', { x: 50, y: 700 });
  return Buffer.from(await doc.save());
}

async function sentEnvelope(actor: SignActor) {
  const env = await createEnvelope(actor, { title: `Contract ${uid()}`, otpRequired: false, signingOrder: 'parallel' });
  await setDocument(actor, env.id, { bytes: await pdf(), name: 'contract.pdf' });
  const [r] = await saveRecipients(actor, env.id, [{ role: 'signer', name: 'Ana', email: `a-${uid()}@example.com`, routingOrder: 1 }]);
  await saveFields(actor, env.id, [{ recipientId: r.id, kind: 'signature', page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.06 }]);
  await sendEnvelope(actor, env.id);
  const [fresh] = await listRecipients(env.id);
  return { env, token: await recipientToken(fresh) };
}

beforeEach(() => forgetSuspension());

describe('suspensión de cuentas', () => {
  it('cierra las sesiones, la sesión deja de valer y queda en la lista', async () => {
    const staff = await makeUser('staff');
    const u = await makeUser('bad');
    const sid = await createSession(u.id, { method: 'email' });
    expect(sessionState(u, sid, await getSessionRow(sid))).toBe('ok');

    const res = await suspendAccount({ target: u.email.toUpperCase(), reason: 'abuse prevention', staffId: staff.id });
    expect(res).toMatchObject({ ok: true, userId: u.id });
    const after = (await getUserById(u.id))!;
    expect(isSuspended(after)).toBe(true);
    expect(after.suspended_reason).toBe('abuse prevention');
    expect(sessionState(after, sid, await getSessionRow(sid))).toBe('invalid');
    // Sin sesión del servidor (JWT de antes) tampoco.
    expect(sessionState(after, null, null)).toBe('invalid');
    expect((await listSuspendedAccounts()).some((a) => a.id === u.id)).toBe(true);

    const audit = (await getDb().prepare("SELECT user_id, target FROM security_events WHERE action = 'account.suspended' AND target = ?").get(u.id)) as { user_id: string } | undefined;
    expect(audit?.user_id).toBe(staff.id);
  });

  it('no se suspende a uno mismo, ni dos veces, ni a quien no existe', async () => {
    const staff = await makeUser('staff');
    const u = await makeUser('bad');
    expect(await suspendAccount({ target: staff.id, reason: '', staffId: staff.id })).toEqual({ ok: false, error: 'self' });
    expect(await suspendAccount({ target: `nobody-${uid()}@example.com`, reason: '', staffId: staff.id })).toEqual({ ok: false, error: 'not_found' });
    expect((await suspendAccount({ target: u.id, reason: '', staffId: staff.id })).ok).toBe(true);
    expect(await suspendAccount({ target: u.id, reason: '', staffId: staff.id })).toEqual({ ok: false, error: 'already' });
    expect(await unsuspendAccount({ target: staff.id, staffId: staff.id })).toEqual({ ok: false, error: 'not_suspended' });
  });

  it('reactivar vuelve a dejar entrar (con un login nuevo) y lo registra', async () => {
    const staff = await makeUser('staff');
    const u = await makeUser('bad');
    await suspendAccount({ target: u.id, reason: '', staffId: staff.id });
    expect(await ownerSuspended(u.id)).toBe(true);
    expect((await unsuspendAccount({ target: u.email, staffId: staff.id })).ok).toBe(true);
    expect(await ownerSuspended(u.id)).toBe(false);
    const after = (await getUserById(u.id))!;
    const sid = await createSession(u.id, { method: 'email' });
    expect(sessionState(after, sid, await getSessionRow(sid))).toBe('ok');
  });

  it('ownerSuspended guarda la respuesta un minuto', async () => {
    const u = await makeUser('cache');
    const t0 = Date.now();
    expect(await ownerSuspended(u.id, t0)).toBe(false);
    await getDb().prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(new Date().toISOString(), u.id);
    // Dentro del minuto, lo cacheado (sin leer la base).
    expect(await ownerSuspended(u.id, t0 + 30_000)).toBe(false);
    expect(await ownerSuspended(u.id, t0 + 61_000)).toBe(true);
    expect(await ownerSuspended(null)).toBe(false);
  });

  it('las API keys del workspace suspendido, y las de quien está suspendido, no sirven', async () => {
    const staff = await makeUser('staff');
    const owner = await makeUser('owner');
    const member = await makeUser('member');
    const team = await ensureWorkspace(owner.id);
    await addMember(team.id, member.id, 'member');
    const own = await createApiKey(owner.id, 'k');
    const theirs = await createApiKey(owner.id, 'k2', member.id);
    expect(await validateApiKeyAuth(own.key)).not.toBeNull();
    expect(await validateApiKeyAuth(theirs.key)).not.toBeNull();

    await suspendAccount({ target: member.id, reason: '', staffId: staff.id });
    expect(await validateApiKeyAuth(own.key)).not.toBeNull();
    expect(await validateApiKeyAuth(theirs.key)).toBeNull();

    await suspendAccount({ target: owner.id, reason: '', staffId: staff.id });
    expect(await validateApiKeyAuth(own.key)).toBeNull();
  });

  it('nadie abre el workspace de una cuenta suspendida: cada miembro queda en el suyo', async () => {
    const staff = await makeUser('staff');
    const owner = await makeUser('owner');
    const member = await makeUser('member');
    const team = await ensureWorkspace(owner.id);
    await addMember(team.id, member.id, 'member');
    await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(team.id, member.id);
    const before = await resolveWorkspace((await getUserById(member.id))!);
    expect(before.owner.id).toBe(owner.id);

    await suspendAccount({ target: owner.id, reason: '', staffId: staff.id });
    const after = await resolveWorkspace((await getUserById(member.id))!);
    expect(after.owner.id).toBe(member.id);
  });

  it('anula sin emails los sobres enviados y el link de firma deja de existir', async () => {
    const staff = await makeUser('staff');
    const email = `owner-${uid()}@example.com`;
    const o = await upsertUser({ email, name: 'Owner', image: null });
    await ensureWorkspace(o.id);
    const actor: SignActor = { ws: o.id, person: o.id, admin: true, email, name: 'Owner' };
    const { env, token } = await sentEnvelope(actor);
    expect(await resolveToken(token)).not.toBeNull();

    const res = await suspendAccount({ target: o.id, reason: '', staffId: staff.id });
    expect(res).toMatchObject({ ok: true, voided: 1 });
    const voided = (await getEnvelopeRow(o.id, env.id))!;
    expect(voided.status).toBe('voided');
    const ev = (await getDb().prepare("SELECT detail FROM sign_events WHERE envelope_id = ? AND kind = 'voided'").get(env.id)) as { detail: string };
    expect(JSON.parse(ev.detail)).toMatchObject({ quiet: true });
    expect(await resolveToken(token)).toBeNull();
  });
});
