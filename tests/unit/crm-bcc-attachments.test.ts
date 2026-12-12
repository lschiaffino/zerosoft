/**
 * CRM, dirección BCC: los adjuntos del email se guardan en los archivos de su
 * actividad (crm_task_files, storage privado con permiso del CRM), con tope
 * de cantidad, tipos permitidos y tamaño máximo, y se ven en el thread del
 * timeline. También por el webhook (CHAT_INBOUND_FAKE). Datos inventados.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createContact } from '@/lib/crm';
import { createTeam } from '@/lib/teams';
import { listEmailThreads } from '@/lib/crm-email';
import { fileRowForUrl } from '@/lib/files/store';
import { readUploadBytes, MAX_UPLOAD_SIZE } from '@/lib/uploads';
import { CRM_BCC_MAX_ATTACHMENTS, getCrmBccAddress, parseCrmBccAddress, processCrmBccInbound, type CrmBccInboundEmail } from '@/lib/crm-bcc';
import { makeUser } from './helpers';

vi.mock('@/lib/events', () => ({ emitEvent: async () => undefined, emitEventSoon: async () => undefined }));

const inbound = await import('@/app/api/chat/inbound-email/route');

const DOMAIN = 'in.zerosoft.test';
const uid = () => crypto.randomUUID().slice(0, 8);
const envBefore = process.env.CHAT_INBOUND_DOMAIN;
beforeAll(() => {
  process.env.CHAT_INBOUND_DOMAIN = DOMAIN;
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.CHAT_INBOUND_DOMAIN;
  else process.env.CHAT_INBOUND_DOMAIN = envBefore;
  delete process.env.CHAT_INBOUND_FAKE;
});

async function setup() {
  const owner = await makeUser('bcc-att');
  await createTeam(owner.id, 'Acme');
  const contact = await createContact(owner.id, { email: `buyer-${uid()}@customer.test` });
  const { address } = await getCrmBccAddress(owner.id, owner.id);
  return { owner, ws: owner.id, contact, address: address!, token: parseCrmBccAddress([address!])! };
}

function email(from: string, over: Partial<CrmBccInboundEmail> = {}): CrmBccInboundEmail {
  return {
    emailId: `e-${crypto.randomUUID()}`,
    from,
    to: [],
    cc: [],
    subject: 'Proposal',
    text: 'Attached.',
    messageId: `<${uid()}@mail.acme.test>`,
    headers: {},
    authentication: null,
    ...over,
  };
}

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

describe('adjuntos de la dirección BCC', () => {
  it('guarda los permitidos en la actividad del email y cuenta los que no', async () => {
    const s = await setup();
    const res = await processCrmBccInbound(
      s.token,
      email(s.owner.email!, {
        to: [s.contact.email],
        attachments: [
          { filename: 'quote.pdf', contentType: 'application/pdf', data: Buffer.from('%PDF-1.4 test') },
          { filename: 'logo.png', contentType: 'image/png', data: PNG },
          { filename: 'run.exe', contentType: 'application/x-msdownload', data: Buffer.from('MZ') },
          { filename: 'empty.txt', contentType: 'text/plain', data: Buffer.alloc(0) },
          { filename: 'huge.pdf', contentType: 'application/pdf', data: Buffer.alloc(MAX_UPLOAD_SIZE + 1) },
        ],
        skippedAttachments: 2,
      }),
    );
    expect(res).toMatchObject({ status: 'logged', attachments: { saved: 2, skipped: 5 } });
    if (res.status !== 'logged') throw new Error('not logged');

    const row = (await getDb().prepare('SELECT activity_id FROM crm_emails WHERE id = ?').get(res.emailId)) as { activity_id: string };
    const files = (await getDb().prepare('SELECT filename, url, size FROM crm_task_files WHERE activity_id = ? ORDER BY filename').all(row.activity_id)) as Array<{
      filename: string;
      url: string;
      size: number;
    }>;
    expect(files.map((f) => f.filename)).toEqual(['logo.png', 'quote.pdf']);
    for (const f of files) {
      // Storage privado: URL de /api/files (nunca una pública del storage), del workspace y con permiso del CRM.
      expect(f.url).toMatch(/^\/api\/files\//);
      const stored = await fileRowForUrl(f.url);
      expect(stored).toMatchObject({ workspace_id: s.ws, app: 'crm' });
    }
    expect(await readUploadBytes(files.find((f) => f.filename === 'logo.png')!.url, { workspaceId: s.ws, userId: s.owner.id })).toEqual(PNG);

    // En el thread del timeline, con nombre y tamaño.
    const { threads } = await listEmailThreads(s.ws, { contactId: s.contact.id });
    const msg = threads[0].messages[0];
    expect(msg.files?.map((f) => f.filename).sort()).toEqual(['logo.png', 'quote.pdf']);
    expect(msg.files?.find((f) => f.filename === 'logo.png')?.size).toBe(PNG.length);
  });

  it(`guarda como mucho ${CRM_BCC_MAX_ATTACHMENTS}`, async () => {
    const s = await setup();
    const many = Array.from({ length: CRM_BCC_MAX_ATTACHMENTS + 2 }, (_, i) => ({ filename: `n${i}.txt`, contentType: 'text/plain', data: Buffer.from(`note ${i}`) }));
    const res = await processCrmBccInbound(s.token, email(s.owner.email!, { to: [s.contact.email], attachments: many }));
    expect(res).toMatchObject({ status: 'logged', attachments: { saved: CRM_BCC_MAX_ATTACHMENTS, skipped: 2 } });
  });

  it('un email que no se registra no guarda adjuntos', async () => {
    const s = await setup();
    const before = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_task_files').get()) as { n: number };
    const res = await processCrmBccInbound(
      s.token,
      email('Mallory <mallory@evil.test>', { to: [s.contact.email], attachments: [{ filename: 'x.pdf', contentType: 'application/pdf', data: Buffer.from('%PDF') }] }),
    );
    expect(res).toEqual({ status: 'skipped', reason: 'not_owner' });
    const after = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_task_files').get()) as { n: number };
    expect(Number(after.n)).toBe(Number(before.n));
  });

  it('por el webhook: attachments_content llega a la actividad', async () => {
    const s = await setup();
    process.env.CHAT_INBOUND_FAKE = '1';
    try {
      const event = {
        type: 'email.received',
        data: {
          email_id: `e-${crypto.randomUUID()}`,
          from: `Owner <${s.owner.email}>`,
          to: [s.contact.email],
          received_for: [s.address],
          message_id: `<${uid()}@mail.acme.test>`,
          subject: 'Contract',
          text: 'See attached.',
          headers: {},
          attachments_content: [{ filename: 'contract.pdf', content_type: 'application/pdf', content: Buffer.from('%PDF-1.4 c').toString('base64') }],
        },
      };
      const res = await inbound.POST(
        new Request('http://x/api/chat/inbound-email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(event) }),
      );
      expect(await res.json()).toEqual({ ok: true, crm: 'logged' });
      const { threads } = await listEmailThreads(s.ws, { contactId: s.contact.id });
      expect(threads[0].messages[0].files?.map((f) => f.filename)).toEqual(['contract.pdf']);
    } finally {
      delete process.env.CHAT_INBOUND_FAKE;
    }
  });
});
