/**
 * Inbox, correos con formato y firma: el HTML escapa todo lo escrito y solo da formato a las marcas (negrita,
 * cursiva, links http(s)/mailto, listas); el texto plano sale sin las marcas; la firma va al final después de "-- ";
 * los botones del campo arman las marcas; la firma la cambia solo la dueña de la cuenta. Datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanSignature, emailHtml, emailParts, emailPlain, withSignature } from '@/lib/inbox/email-format';
import { applyEmailFormat } from '@/components/inbox/email-format-ui';
import { connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { getAccount } from '@/lib/inbox/core';
import { getDb } from '@/lib/db';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('el formato del correo', () => {
  it('negrita, cursiva, links y listas; todo lo demás escapado', () => {
    const html = emailHtml('Hola **Ana**, *mirá* esto: [la propuesta](https://example.test/p?a=1&b=2)\n- uno\n- dos\n\n1. primero\n<script>alert(1)</script>');
    expect(html).toContain('<strong>Ana</strong>');
    expect(html).toContain('<em>mirá</em>');
    expect(html).toContain('<a href="https://example.test/p?a=1&amp;b=2">la propuesta</a>');
    expect(html).toContain('<ul><li>uno</li><li>dos</li></ul>');
    expect(html).toContain('<ol><li>primero</li></ol>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('links: solo http(s) y mailto; un link suelto se arma; nunca un link dentro de otro', () => {
    expect(emailHtml('[clic](javascript:alert(1))')).not.toContain('<a ');
    expect(emailHtml('[clic](data:text/html,x)')).not.toContain('<a ');
    expect(emailHtml('escribime a [mí](mailto:ana@example.test)')).toContain('<a href="mailto:ana@example.test">mí</a>');
    expect(emailHtml('ver https://example.test/x, gracias')).toContain('<a href="https://example.test/x">https://example.test/x</a>,');
    const nested = emailHtml('[ver https://example.test/a](https://example.test/b)');
    expect(nested.match(/<a /g)).toHaveLength(1);
    // Una URL con guiones bajos no se vuelve cursiva por dentro.
    expect(emailHtml('https://example.test/a_b_c')).toContain('href="https://example.test/a_b_c"');
    // Una marca interna escrita a mano no inyecta nada.
    expect(emailHtml('x\u00000\u0000y')).not.toContain('<a ');
  });

  it('las URLs no cambian: ni en el texto plano ni en el HTML; paréntesis y comillas', () => {
    expect(emailPlain('ver https://example.test/_draft_/x y **ya**')).toBe('ver https://example.test/_draft_/x y ya');
    expect(emailPlain('[borrador](https://example.test/_a_/b)')).toBe('borrador (https://example.test/_a_/b)');
    expect(emailHtml('[w](https://en.wikipedia.org/wiki/Foo_(bar))')).toContain('<a href="https://en.wikipedia.org/wiki/Foo_(bar)">w</a>');
    expect(emailHtml('(ver https://example.test/a)')).toContain('<a href="https://example.test/a">https://example.test/a</a>)');
    expect(emailHtml('go "https://example.test/x" now')).toContain('<a href="https://example.test/x">');
    expect(emailHtml("it's https://example.test/y's")).not.toContain('&amp;#39;');
  });

  it('**negrita** solo como palabra: "2**3" no cambia', () => {
    expect(emailHtml('calc 2**3 and 4**5')).not.toContain('<strong>');
    expect(emailPlain('calc 2**3 and 4**5')).toBe('calc 2**3 and 4**5');
    expect(emailHtml('es **muy** bueno')).toContain('<strong>muy</strong>');
  });

  it('textos enormes no traban: la firma se corta antes de limpiarla y todo tarda poco', () => {
    const t0 = Date.now();
    expect(cleanSignature(`a${' '.repeat(200_000)}a`)).toBe('a');
    emailHtml(`${'*a '.repeat(20_000)}https://example.test/${'_'.repeat(20_000)} ${'[x]('.repeat(5_000)}`);
    emailPlain(`${'**'.repeat(20_000)}${'_a'.repeat(20_000)}`);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('el texto plano sale sin marcas; un link con texto queda "texto (url)"', () => {
    expect(emailPlain('**Ana**, *mirá* [esto](https://example.test)')).toBe('Ana, mirá esto (https://example.test)');
    expect(emailPlain('2 * 3 * 4 y snake_case_name')).toBe('2 * 3 * 4 y snake_case_name');
  });

  it('la firma va al final después de "-- "; sin formato ni firma sale solo texto, como antes', () => {
    expect(withSignature('Hola', 'Ana\nVentas')).toBe('Hola\n\n-- \nAna\nVentas');
    expect(emailParts('Hola, ¿cómo va?')).toEqual({ text: 'Hola, ¿cómo va?', images: [] });
    const parts = emailParts('Hola **Bea**', '*Ana*');
    expect(parts.text).toBe('Hola Bea\n\n-- \nAna');
    expect(parts.html).toContain('<strong>Bea</strong>');
    expect(parts.html).toContain('<em>Ana</em>');
  });
});

describe('los botones del campo', () => {
  it('negrita y cursiva envuelven la selección (y la sacan si ya está); link deja la URL seleccionada; lista por renglón', () => {
    expect(applyEmailFormat('hola Ana', 5, 8, 'bold')).toEqual({ text: 'hola **Ana**', start: 7, end: 10 });
    expect(applyEmailFormat('hola **Ana**', 7, 10, 'bold')).toEqual({ text: 'hola Ana', start: 5, end: 8 });
    expect(applyEmailFormat('hola Ana', 5, 8, 'italic')).toEqual({ text: 'hola *Ana*', start: 6, end: 9 });
    const link = applyEmailFormat('ver propuesta', 4, 13, 'link');
    expect(link.text).toBe('ver [propuesta](https://)');
    expect(link.text.slice(link.start, link.end)).toBe('https://');
    expect(applyEmailFormat('uno\ndos', 0, 7, 'list').text).toBe('- uno\n- dos');
    expect(applyEmailFormat('- uno\n- dos', 0, 11, 'list').text).toBe('uno\ndos');
  });
});

describe('la firma de la cuenta', () => {
  let w: AccessWorkspace;
  let accountId = '';
  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-sig');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    session.user = null;
    vi.unstubAllEnvs();
  });
  async function patch(json: unknown) {
    const { PATCH } = await import('@/app/api/inbox/accounts/route');
    return PATCH(new Request('http://localhost/api/inbox/accounts', { method: 'PATCH', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }));
  }

  it('anónimo 401; otra persona, otro workspace y el owner del workspace 404; la dueña la guarda', async () => {
    expect((await patch({ id: accountId, signature: 'x' })).status).toBe(401);
    for (const user of [asMember(w.owner, w.friend), { ...w.stranger, role: 'owner' }, { ...w.owner, role: 'owner' }]) {
      session.user = user;
      expect((await patch({ id: accountId, signature: 'x' })).status).toBe(404);
    }
    session.user = asMember(w.owner, w.member);
    // Una cuenta de WhatsApp no tiene firma.
    const { createAccount } = await import('@/lib/inbox/core');
    const wa = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    expect((await patch({ id: wa.id, signature: 'x' })).status).toBe(400);
    const res = await patch({ id: accountId, signature: `Ana Prueba\n*Ventas*   \n${'x'.repeat(3000)}` });
    expect(res.status).toBe(200);
    const { accounts } = (await res.json()) as { accounts: Array<{ id: string; signature?: string }> };
    const sig = accounts.find((a) => a.id === accountId)!.signature!;
    expect(sig.startsWith('Ana Prueba\n*Ventas*')).toBe(true);
    expect(sig.length).toBe(2000);
  });

  it('las respuestas salen con formato y la firma; lo guardado es el texto sin marcas', async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    session.user = asMember(w.owner, w.member);
    await patch({ id: accountId, signature: 'Ana Prueba\n*Ventas*' });
    const thread = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = 'fake-t3'").get(w.member.id)) as { id: string };
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    const res = await POST(new Request(`http://localhost/api/inbox/threads/${thread.id}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Voy **seguro**' }), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: thread.id }) });
    expect(res.status).toBe(201);
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.text).toBe('Voy seguro\n\n-- \nAna Prueba\nVentas');
    expect(sent.html).toContain('<strong>seguro</strong>');
    const stored = (await getDb().prepare('SELECT body FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC LIMIT 1').get(thread.id)) as { body: string };
    expect(stored.body).toBe('Voy seguro\n\n-- \nAna Prueba\nVentas');
  });
});
