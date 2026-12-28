/**
 * Inbox, correos recibidos con HTML: se guarda aparte, la conversación marca cuáles lo tienen y se sirve como un
 * documento aislado (sin scripts ni origen ni cargas de afuera; imágenes remotas solo con ?images=1; links a otra
 * pestaña sin opener), solo a la dueña. Cuenta de Gmail de prueba (INBOX_FAKE=1) y datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { emailHtmlCsp, emailHtmlDocument } from '@/lib/inbox/email-html';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { getAccount, listMessages } from '@/lib/inbox/core';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

describe('el documento del correo', () => {
  it('links a otra pestaña sin opener; el <base> del correo afuera', () => {
    const doc = emailHtmlDocument('<base href="https://evil.example/"><a href="https://x.example" target="_self" rel="opener">x</a><A HREF="https://y.example">y</A>');
    expect(doc).toContain('<a href="https://x.example" target="_blank" rel="noopener noreferrer">x</a>');
    expect(doc).toContain('<a href="https://y.example" target="_blank" rel="noopener noreferrer">y</a>');
    expect(doc).not.toContain('evil.example');
    expect(doc).toContain('<base target="_blank">');
    expect(doc).toContain('<meta name="referrer" content="no-referrer">');
  });

  it('lo que intentaría escapar del marco o avisar que se abrió no queda', () => {
    const tricks = [
      '<a/rel="opener"/target="_blank"/href="https://evil.example/1">a</a>',
      `<a x='>' href=https://evil.example/2 target=_blank rel=opener>b</a>`,
      '<map name="m"><area href="https://evil.example/3" target="_blank" rel="opener" shape="rect" coords="0,0,1,1"></map><img usemap="#m" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">',
      '<meta http-equiv="refresh" content="0;url=https://evil.example/4">',
      '<link rel="preconnect" href="https://track.example"><link rel="dns-prefetch" href="//track2.example">',
      '<script>document.body.dataset.ran="1"</script><img src=x onerror="alert(1)"><svg onload="alert(1)"></svg>',
      '<form action="https://evil.example/5"><input name="p"></form><iframe src="https://evil.example/6"></iframe><object data="x"></object><embed src="x">',
      '<a href="javascript:alert(1)">j</a><a href="//evil.example/7">p</a>',
    ].join('');
    const doc = emailHtmlDocument(tricks);
    expect(doc).not.toMatch(/rel="opener"|rel=opener|<meta http-equiv|<link|<script|onerror|onload|<form|<input|<iframe|<object|<embed|javascript:|track\.example|track2\.example|\/\/evil\.example\/7"/i);
    // Cada <a> y <area> que queda va a otra pestaña sin opener.
    const anchors = doc.match(/<(a|area)\b[^>]*>/gi) ?? [];
    expect(anchors.length).toBeGreaterThan(2);
    for (const a of anchors) {
      if (!/href=/i.test(a)) continue;
      expect(a).toContain('target="_blank"');
      expect(a).toContain('rel="noopener noreferrer"');
      expect(a.match(/\brel=/g)).toHaveLength(1);
      expect(a.match(/\btarget=/g)).toHaveLength(1);
    }
  });

  it('la política: sin scripts ni formularios ni cargas; imágenes remotas solo si se piden', () => {
    const csp = emailHtmlCsp(false);
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/script-src|allow-scripts|allow-forms|allow-top-navigation|allow-modals/);
    // El mismo origen solo para que la conversación mida el alto del correo: sin allow-scripts no corre nada adentro.
    expect(csp).toContain('sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toContain('https:');
    expect(emailHtmlCsp(true)).toContain('img-src data: https:');
  });
});

describe('correos con HTML en Inbox', () => {
  let w: AccessWorkspace;
  let htmlId = '';
  let textId = '';
  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-html');
    const created = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, created.id));
    const id = async (ext: string) => String(((await getDb().prepare('SELECT m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.external_id = ?').get(w.member.id, ext)) as { id: string }).id);
    htmlId = await id('fake-t2');
    textId = await id('fake-t3');
    vi.unstubAllEnvs();
  });
  afterEach(() => {
    session.user = null;
  });

  async function get(id: string, q = 'html=1') {
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    return GET(new Request(`http://localhost/api/inbox/media/${id}?${q}`), { params: Promise.resolve({ id }) });
  }

  it('la conversación marca el que tiene HTML (y no el de solo texto)', async () => {
    const thread = (await getDb().prepare('SELECT thread_id FROM inbox_messages WHERE id = ?').get(htmlId)) as { thread_id: string };
    const page = await listMessages(w.member.id, thread.thread_id);
    expect(page.messages.find((m) => m.id === htmlId)?.hasHtml).toBe(true);
    const other = (await getDb().prepare('SELECT thread_id FROM inbox_messages WHERE id = ?').get(textId)) as { thread_id: string };
    expect((await listMessages(w.member.id, other.thread_id)).messages[0].hasHtml).toBeUndefined();
  });

  it('anónimo 401; otra persona, otro workspace y el owner del workspace 404; la dueña lo ve aislado', async () => {
    expect((await get(htmlId)).status).toBe(401);
    for (const user of [asMember(w.owner, w.friend), asOwner(w.stranger), asOwner(w.owner)]) {
      session.user = user;
      expect((await get(htmlId)).status).toBe(404);
    }
    session.user = asMember(w.owner, w.member);
    const res = await get(htmlId);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(emailHtmlCsp(false));
    const body = await res.text();
    expect(body).toContain('<b>resumen del mes</b>');
    expect(body).toContain('target="_blank" rel="noopener noreferrer"');
    // El script queda en el documento pero no puede correr (sin allow-scripts ni script-src).
    expect(res.headers.get('content-security-policy')).not.toContain('script');
    expect((await get(htmlId, 'html=1&images=1')).headers.get('content-security-policy')).toContain('https:');
    // Uno sin HTML: 404.
    expect((await get(textId)).status).toBe(404);
  });
});
