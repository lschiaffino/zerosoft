import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createProject } from '@/lib/track-data';
import { createIssueFromWaChat, inboxThreadHref, linesChatHref, linkWaChatToIssue, unlinkWaIssue, waLinkedIssues, type WaChatRef } from '@/lib/wa-track';
import { makeUser } from './helpers';

/** Un chat de WhatsApp (de Lines o de Inbox) como lo arman las rutas después de comprobar el acceso. */
function chat(ws: string, href: string, extra: Partial<WaChatRef> = {}): WaChatRef {
  return {
    href,
    ws,
    name: 'Ana Pérez',
    contactId: null,
    companyId: null,
    messages: [
      { fromMe: false, body: 'Hola, la factura no llega. Mi número es +54 9 11 5555 1234' },
      { fromMe: true, body: 'Lo vemos ya' },
      { fromMe: false, body: 'Gracias, sigue sin llegar' },
    ],
    ...extra,
  };
}

describe('WhatsApp → Track (Lines e Inbox)', () => {
  it('crea un issue desde un chat de Lines, vincula un chat de Inbox al mismo y los lista', async () => {
    const owner = await makeUser('watrack1');
    const project = await createProject(owner.id, null, { name: 'Web', color: '#5e6ad2' });
    const scope = { teamId: null, ownerId: owner.id };
    const lines = chat(owner.id, linesChatHref(`c-${crypto.randomUUID()}`));
    const linked = await createIssueFromWaChat({ ...scope, chat: lines, projectId: project.id, title: '  La factura   no llega ', personId: owner.id });
    expect(linked.title).toBe('La factura no llega');
    expect(linked.statusName).toBeTruthy();

    // El issue lleva el link y los últimos mensajes, sin teléfonos.
    const issue = (await getDb().prepare('SELECT description FROM track_issues WHERE id = ?').get(linked.issueId)) as { description: string };
    expect(issue.description).toContain(lines.href);
    expect(issue.description).toContain('Gracias, sigue sin llegar');
    expect(issue.description).not.toContain('5555');

    // El pedido de cliente: source 'groups', con el último mensaje del cliente y el link al chat.
    const req = (await getDb().prepare('SELECT source, source_url, customer_name, body FROM track_customer_requests WHERE issue_id = ?').get(linked.issueId)) as Record<
      string,
      string
    >;
    expect(req).toMatchObject({ source: 'groups', source_url: lines.href, customer_name: 'Ana Pérez', body: 'Gracias, sigue sin llegar' });

    const inbox = chat(owner.id, inboxThreadHref(`t-${crypto.randomUUID()}`), { name: '+54 9 11 5555 1234' });
    const again = await linkWaChatToIssue({ ...scope, chat: inbox, identifier: linked.identifier.toLowerCase(), personId: owner.id });
    expect(again.issueId).toBe(linked.issueId);
    // Un chat sin nombre (solo el teléfono) no deja el número en Track.
    const inboxReq = (await getDb().prepare('SELECT customer_name FROM track_customer_requests WHERE source_url = ?').get(inbox.href)) as { customer_name: string };
    expect(inboxReq.customer_name).not.toContain('5555');
    await expect(linkWaChatToIssue({ ...scope, chat: inbox, identifier: linked.identifier, personId: owner.id })).rejects.toThrow('already_linked');
    await expect(linkWaChatToIssue({ ...scope, chat: inbox, identifier: 'nada', personId: owner.id })).rejects.toThrow('invalid_identifier');

    expect((await waLinkedIssues(lines.href, scope)).map((i) => i.identifier)).toEqual([linked.identifier]);
    expect((await waLinkedIssues(inbox.href, scope)).map((i) => i.issueId)).toEqual([linked.issueId]);
    // Un link que no es de un chat de WhatsApp no lista nada.
    expect(await waLinkedIssues('/app/chat/inbox/x', scope)).toEqual([]);

    // Desvincular saca el pedido y deja el issue.
    const [{ requestId }] = await waLinkedIssues(inbox.href, scope);
    expect(await unlinkWaIssue(inbox.href, requestId, scope)).toBe(true);
    expect(await waLinkedIssues(inbox.href, scope)).toEqual([]);
    expect(await waLinkedIssues(lines.href, scope)).toHaveLength(1);
  });

  it('otro workspace no ve, no vincula ni desvincula issues ajenos', async () => {
    const owner = await makeUser('watrack2');
    const stranger = await makeUser('watrack2b');
    const project = await createProject(owner.id, null, { name: 'Web', color: '#5e6ad2' });
    const href = linesChatHref(`c-${crypto.randomUUID()}`);
    const linked = await createIssueFromWaChat({ teamId: null, ownerId: owner.id, personId: owner.id, chat: chat(owner.id, href), projectId: project.id, title: 'Bug' });
    const other = { teamId: null, ownerId: stranger.id };
    expect(await waLinkedIssues(href, other)).toEqual([]);
    expect(await unlinkWaIssue(href, linked.requestId, other)).toBe(false);
    const strangerChat = chat(stranger.id, linesChatHref(`c-${crypto.randomUUID()}`));
    await expect(linkWaChatToIssue({ ...other, chat: strangerChat, identifier: linked.identifier, personId: stranger.id })).rejects.toThrow('issue_not_found');
    await expect(createIssueFromWaChat({ ...other, chat: strangerChat, projectId: project.id, title: 'X', personId: stranger.id })).rejects.toThrow('project_not_found');
    await expect(createIssueFromWaChat({ ...other, chat: strangerChat, projectId: project.id, title: '   ', personId: stranger.id })).rejects.toThrow('missing_title');
  });
});
