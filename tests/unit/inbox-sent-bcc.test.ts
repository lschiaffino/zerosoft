/**
 * Inbox, la copia oculta en el correo enviado: se guarda en el mensaje propio y se ve en el hilo de quien lo mandó;
 * nunca en un correo recibido, ni en la vista de un hilo compartido, ni en lo que reciben los demás (Gmail recibe el
 * encabezado Bcc y lo saca al entregar; Graph la manda en bccRecipients). Gmail de prueba y Graph simulado; datos
 * inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { buildMime } from '@/lib/gmail';
import { getAccount, listMessages } from '@/lib/inbox/core';
import { composeGmail, connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect } from '@/lib/inbox/outlook';
import { composeOutlook } from '@/lib/inbox/outlook-send';
import { sharedThreadView } from '@/lib/inbox/team';
import { recipientLine } from '@/components/inbox/email-recipients';
import { fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { workspaceWithMember, type AccessWorkspace } from './access-helpers';

describe('la línea de destinatarios', () => {
  it('con copia oculta se muestra aunque vaya a una sola persona', () => {
    expect(recipientLine('ana@example.test', '')).toBeNull();
    expect(recipientLine('ana@example.test', '', 'beto@example.test')).toMatchObject({ to: [{ email: 'ana@example.test' }], cc: [], bcc: [{ email: 'beto@example.test' }] });
  });

  it('Gmail necesita el encabezado Bcc para mandarla (y lo saca del correo que entrega)', () => {
    expect(buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't', headers: { Bcc: 'c@x.test' } })).toContain('\r\nBcc: c@x.test');
  });
});

describe('guardar la copia oculta', () => {
  let w: AccessWorkspace;
  let gmailId = '';
  let outlookId = '';

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('MS_GRAPH_FAKE', '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-sent-bcc');
    gmailId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, gmailId));
    outlookId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    vi.unstubAllEnvs();
  });

  it('Gmail: el mensaje propio la guarda y la muestra; la vista compartida no', async () => {
    const t = await composeGmail(await getAccount(w.member.id, gmailId), { to: 'dana@example.test', bcc: 'fede@example.test, gabi@example.test', subject: 'Con oculta', text: 'Hola' });
    expect(fakeGmailSent().at(-1)).toMatchObject({ to: 'dana@example.test', bcc: 'fede@example.test, gabi@example.test' });
    const row = (await getDb().prepare('SELECT email_to, email_cc, email_bcc FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { email_to: string; email_cc: string; email_bcc: string };
    expect(row).toEqual({ email_to: 'dana@example.test', email_cc: '', email_bcc: 'fede@example.test, gabi@example.test' });
    const page = await listMessages(w.member.id, t.id, { merge: false });
    expect(page.messages.find((m) => m.fromMe)?.emailBcc).toBe('fede@example.test, gabi@example.test');
    expect(JSON.stringify(await sharedThreadView(w.member.id, t.id))).not.toContain('fede@example.test');
  });

  it('un correo recibido nunca muestra copia oculta, aunque la fila tuviera una', async () => {
    const got = (await getDb().prepare("SELECT m.id, m.thread_id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND m.from_me = 0 LIMIT 1").get(w.member.id, gmailId)) as { id: string; thread_id: string };
    await getDb().prepare('UPDATE inbox_messages SET email_bcc = ? WHERE id = ?').run('alguien@example.test', got.id);
    const page = await listMessages(w.member.id, got.thread_id, { merge: false });
    expect(page.messages.find((m) => m.id === got.id)?.emailBcc).toBeUndefined();
  });

  it('Outlook: va en bccRecipients y el mensaje propio la guarda', async () => {
    const t = await composeOutlook(await getAccount(w.member.id, outlookId), { to: 'eli@example.test', bcc: 'hugo@example.test', subject: 'Oculta', text: 'Hola' });
    expect(fakeOutlookSent().at(-1)!.bccRecipients?.map((r) => r.emailAddress.address)).toEqual(['hugo@example.test']);
    const row = (await getDb().prepare('SELECT email_bcc FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { email_bcc: string };
    expect(row.email_bcc).toBe('hugo@example.test');
  });
});
