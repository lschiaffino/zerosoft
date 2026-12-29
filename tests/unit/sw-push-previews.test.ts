import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { describe, expect, it } from 'vitest';
import { pushPreviewsOn } from '@/components/groups/wa/push-previews';

type Prefs = { previews: boolean; hidden: string };
type SwApi = {
  parsePushPrefs: (raw: unknown) => Prefs;
  noticeBody: (n: { body?: string; url?: string }, prefs: Prefs) => string;
  isWhatsAppNotice: (url: unknown) => boolean;
};

/** "Mostrar vistas previas" de los avisos de WhatsApp (public/sw.js), como en WhatsApp Web. */
function loadServiceWorker(): SwApi {
  const code = readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  const self: Record<string, unknown> = { addEventListener: () => undefined, location: { origin: 'https://app.test' } };
  vm.runInNewContext(code, { self, URL, Response, console });
  return self.__zsOffline as SwApi;
}

describe('avisos de WhatsApp sin vista previa', () => {
  const sw = loadServiceWorker();
  const off = sw.parsePushPrefs({ previews: false, hidden: 'New message' });
  const on = sw.parsePushPrefs(null);

  it('por defecto se ve el texto; apagado en este navegador, no', () => {
    expect(on).toEqual({ previews: true, hidden: '' });
    expect(off.previews).toBe(false);
    expect(pushPreviewsOn(null)).toBe(true);
    expect(pushPreviewsOn('off')).toBe(false);
  });

  it('Lines e Inbox muestran de qué chat es pero no lo que dice', () => {
    expect(sw.noticeBody({ body: 'texto', url: '/app/lines/inbox/abc' }, off)).toBe('New message');
    expect(sw.noticeBody({ body: 'Ana: texto', url: '/app/inbox?t=xyz' }, off)).toBe('New message');
    expect(sw.noticeBody({ body: 'texto', url: '/app/lines/inbox' }, off)).toBe('New message');
    expect(sw.noticeBody({ body: 'texto', url: '/app/lines/inbox/abc' }, on)).toBe('texto');
    // Sin el texto traducido, un ícono: el aviso nunca queda vacío.
    expect(sw.noticeBody({ body: 'texto', url: '/app/lines/inbox/abc' }, sw.parsePushPrefs({ previews: false }))).not.toBe('texto');
  });

  it('los avisos de las otras apps no cambian', () => {
    expect(sw.noticeBody({ body: 'hola', url: '/app/chat/c1' }, off)).toBe('hola');
    expect(sw.noticeBody({ body: 'hola', url: '/app/lines/inboxes' }, off)).toBe('hola');
    expect(sw.isWhatsAppNotice('/app/inbox/settings')).toBe(false);
  });
});
