import { describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { getDb } from '@/lib/db';
import { createLink, linkDto, updateLink } from '@/lib/send/core';
import { acceptAgreement, createSession, loadSession, resolveLink, submitEmail, viewerState } from '@/lib/send/viewer';
import { analyticsCsv, documentAnalytics } from '@/lib/send/analytics';
import { linkSchema } from '@/lib/send/schema';
import { openSendValue } from '@/lib/send/files';
import { cleanAgreement, hasAgreement, linkNeedsEmail, linkNeedsVerify, MAX_AGREEMENT_CHARS, nextGate, SendError, type LinkRules, type SendActor, type SessionState } from '@/lib/send/types';
import migration from '@/lib/schema/migration-files/20261207_1338_send_link_agreement';
import { makeUser } from './helpers';

const open: LinkRules = { require_email: 0, verify_email: 0, passcode_hash: null, access_mode: 'none', access_list: '[]', watermark: 0, nda_template_id: null };
const fresh: SessionState = { passcode_ok: 0, email: null, email_verified: 0, nda_signed_at: null, agreed_at: null };
const TEXT = 'Keep this confidential.\nDo not share it outside your company.';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof SendError ? err.code : 'other';
  }
  return null;
};

describe('Send: acuerdo de un clic, reglas', () => {
  it('con texto pide email (sin verificar) y después el acuerdo', () => {
    const l = { ...open, agreement_text: TEXT };
    expect(hasAgreement(l)).toBe(true);
    expect(linkNeedsEmail(l)).toBe(true);
    expect(linkNeedsVerify(l)).toBe(false);
    expect(nextGate(l, null)).toBe('email');
    expect(nextGate(l, { ...fresh, email: 'ana@acme.com' })).toBe('agree');
    expect(nextGate(l, { ...fresh, email: 'ana@acme.com', agreed_at: '2026-12-07T10:00:00.000Z' })).toBeNull();
  });

  it('sin texto, o solo espacios, no hay acuerdo', () => {
    expect(hasAgreement({ agreement_text: '' })).toBe(false);
    expect(hasAgreement({ agreement_text: '  \n ' })).toBe(false);
    expect(hasAgreement({})).toBe(false);
    expect(nextGate({ ...open, agreement_text: '   ' }, null)).toBeNull();
  });

  it('va después de la lista y antes del NDA de Sign', () => {
    const l = { ...open, agreement_text: TEXT, access_mode: 'block', access_list: '["rival.com"]', nda_template_id: 'tpl_1' };
    const verified = { ...fresh, email: 'ana@acme.com', email_verified: 1 };
    expect(nextGate(l, { ...fresh, email: 'x@rival.com', email_verified: 1 })).toBe('denied');
    expect(nextGate(l, verified)).toBe('agree');
    expect(nextGate(l, { ...verified, agreed_at: '2026-12-07T10:00:00.000Z' })).toBe('nda');
    expect(nextGate(l, { ...verified, agreed_at: '2026-12-07T10:00:00.000Z', nda_signed_at: '2026-12-07T10:01:00.000Z' })).toBeNull();
  });

  it('el texto se limpia y tiene tope', () => {
    expect(cleanAgreement('  Line one   \r\n\r\n\r\n\r\nLine two  \n')).toBe('Line one\n\nLine two');
    expect(cleanAgreement('   ')).toBe('');
    expect(cleanAgreement(undefined)).toBe('');
    expect(cleanAgreement('x'.repeat(MAX_AGREEMENT_CHARS))).toHaveLength(MAX_AGREEMENT_CHARS);
    expect(code(() => cleanAgreement('x'.repeat(MAX_AGREEMENT_CHARS + 1)))).toBe('agreement_too_long');
    expect(linkSchema.safeParse({ agreement: TEXT }).success).toBe(true);
    expect(linkSchema.safeParse({ agreement: 'x'.repeat(10_001) }).success).toBe(false);
  });

  it('la migración suma las columnas y se puede correr dos veces', async () => {
    const client = createClient({ url: ':memory:' });
    await client.execute('CREATE TABLE send_links (id TEXT PRIMARY KEY)');
    await client.execute('CREATE TABLE send_sessions (id TEXT PRIMARY KEY)');
    await client.execute('CREATE TABLE send_visits (id TEXT PRIMARY KEY)');
    await client.execute("INSERT INTO send_links (id) VALUES ('sl_1')");
    await migration.up(client as unknown as Client);
    await migration.up(client as unknown as Client);
    const row = (await client.execute("SELECT agreement_text FROM send_links WHERE id = 'sl_1'")).rows[0];
    expect(row.agreement_text).toBe('');
    await client.execute("INSERT INTO send_sessions (id, agreed_at) VALUES ('ss_1', NULL)");
    await client.execute("INSERT INTO send_visits (id, agreed_at) VALUES ('sv_1', '2026-12-07T10:00:00.000Z')");
  });
});

async function setup(label: string, agreement = TEXT) {
  const owner = await makeUser(label);
  const actor: SendActor = { ws: owner.id, person: owner.id, admin: true, email: owner.email ?? '', name: 'Owner' };
  const docId = `sd_${label}_${Math.random().toString(36).slice(2, 8)}`;
  const ts = new Date().toISOString();
  await getDb()
    .prepare("INSERT INTO send_documents (id, workspace_id, owner_id, title, sharing, created_at, updated_at) VALUES (?, ?, ?, ?, 'private', ?, ?)")
    .run(docId, owner.id, owner.id, 'Pitch', ts, ts);
  const row = await createLink(actor, { documentId: docId }, { name: 'Investors', agreement });
  const token = openSendValue(row.token_sealed)!;
  const link = (await resolveLink(token))!;
  return { actor, docId, link, token };
}

const agreedEvents = async (linkId: string) =>
  (await getDb().prepare("SELECT email FROM send_events WHERE link_id = ? AND type = 'agreed'").all(linkId)) as Array<{ email: string | null }>;

describe('Send: acuerdo de un clic, de punta a punta en la base', () => {
  it('se guarda limpio y vuelve en el link', async () => {
    const { actor, link } = await setup('agree-save', '  Confidential.  \r\n');
    expect(link.agreement_text).toBe('Confidential.');
    expect(linkDto(link, actor).agreement).toBe('Confidential.');
    const off = await updateLink(actor, link.id, { agreement: '' });
    expect(off.agreement_text).toBe('');
    expect(nextGate(off, null)).toBeNull();
  });

  it('el visor muestra el texto solo en ese paso; aceptar queda en la sesión y en un evento', async () => {
    const { link } = await setup('agree-flow');
    const { session, cookie } = await createSession(link);
    // Antes del email no se ve el texto.
    const first = await viewerState(link, session);
    expect(first).toMatchObject({ state: 'gate', step: 'email', agreement: '' });
    // Sin email no se puede aceptar.
    await expect(acceptAgreement(link, session)).rejects.toMatchObject({ code: 'not_on_this_step' });

    await submitEmail(link, session, 'Ana@Acme.com');
    const typed = (await loadSession(link, cookie))!;
    expect(await viewerState(link, typed)).toMatchObject({ state: 'gate', step: 'agree', agreement: TEXT, email: 'ana@acme.com' });

    await acceptAgreement(link, typed);
    const agreed = (await loadSession(link, cookie))!;
    expect(agreed.agreed_at).toBeTruthy();
    expect((await viewerState(link, agreed)).state).toBe('open');
    expect(await agreedEvents(link.id)).toEqual([{ email: 'ana@acme.com' }]);
    // Ya aceptó: otra vez es un error y no duplica el evento.
    await expect(acceptAgreement(link, agreed)).rejects.toMatchObject({ code: 'not_on_this_step' });
    expect(await agreedEvents(link.id)).toHaveLength(1);
  });

  it('otro email u otras reglas vuelven a pedir el acuerdo', async () => {
    const { actor, link } = await setup('agree-reset');
    const { session, cookie } = await createSession(link);
    await submitEmail(link, session, 'ana@acme.com');
    await acceptAgreement(link, (await loadSession(link, cookie))!);
    // Otro email es otra persona.
    await submitEmail(link, (await loadSession(link, cookie))!, 'leo@acme.com');
    expect(nextGate(link, (await loadSession(link, cookie))!)).toBe('agree');
    await acceptAgreement(link, (await loadSession(link, cookie))!);
    expect(nextGate(link, (await loadSession(link, cookie))!)).toBeNull();
    // Cambiar el texto hace pasar de nuevo por los pasos.
    await updateLink(actor, link.id, { agreement: 'New terms.' });
    const changed = (await resolveLink(openSendValue(link.token_sealed)!))!;
    const again = (await loadSession(changed, cookie))!;
    expect(again.agreed_at).toBeNull();
    expect(nextGate(changed, again)).toBe('email');
  });

  it('la visita guarda cuándo aceptó, y sale en los números y en el CSV', async () => {
    const { link, docId } = await setup('agree-visit');
    const { session, cookie } = await createSession(link);
    await submitEmail(link, session, 'ana@acme.com');
    await acceptAgreement(link, (await loadSession(link, cookie))!);
    const s = (await loadSession(link, cookie))!;
    const ts = new Date().toISOString();
    // Una visita como la arma recordPing: copia la hora del acuerdo de la sesión.
    await getDb()
      .prepare(
        `INSERT INTO send_visits (id, workspace_id, link_id, session_id, visitor_id, document_id, version_id, email, email_verified, forwarded, agreed_at, started_at, last_ping_at, page_total, base_seconds, device, os, browser, country, city)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, agreed_at, ?, ?, 1, 0, 'desktop', '', '', NULL, NULL FROM send_sessions WHERE id = ?`,
      )
      .run(`sv_${Math.random().toString(36).slice(2, 10)}`, link.workspace_id, link.id, s.id, s.visitor_id, docId, 'sv_none', s.email, ts, ts, s.id);
    const a = await documentAnalytics(docId);
    expect(a.visits[0].agreedAt).toBe(s.agreed_at);
    expect(a.visitors[0].agreedAt).toBe(s.agreed_at);
    const [head, row] = analyticsCsv(a).split('\r\n');
    const col = head.split(',').indexOf('agreed_at');
    expect(col).toBeGreaterThan(0);
    expect(row.split(',')[col]).toBe(s.agreed_at);
  });
});
