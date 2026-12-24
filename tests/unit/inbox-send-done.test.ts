/** Inbox: "enviar y hecho" (⌘⌥Enter) tiene su aviso y su ayuda en los tres idiomas. */
import { describe, expect, it } from 'vitest';
import en from '@/messages/en/inbox.json';
import es from '@/messages/es/inbox.json';
import pt from '@/messages/pt/inbox.json';

describe('inbox send and mark done', () => {
  it.each([
    ['en', en],
    ['es', es],
    ['pt', pt],
  ])('%s tiene el aviso y la ayuda del atajo', (_l, m) => {
    const j = m as unknown as { toast: { sentDone: string }; composer?: { hintEmail?: string }; hintEmail?: string };
    expect(j.toast.sentDone.length).toBeGreaterThan(0);
    expect(JSON.stringify(m)).toContain('⌘⌥Enter');
  });
});
