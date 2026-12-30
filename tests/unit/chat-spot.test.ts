import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatSpot, readChatSpot, resetChatSpots, restoreChatSpot, saveChatSpot, SPOT_MAX_CHATS, SPOT_TTL_MS } from '@/lib/chat-spot';

/**
 * Volver a donde se estaba leyendo un chat (Lines e Inbox): la memoria por pestaña y la lectura y el arreglo del
 * scroll sobre una lista de mentira (mensajes de 100 px uno debajo del otro).
 */

interface FakeMsg {
  id: string;
  hidden?: boolean;
}

function fakeBox(msgs: FakeMsg[], opts: { scrollTop: number; clientHeight: number; top?: number }) {
  const viewTop = opts.top ?? 50;
  const H = 100;
  const box = {
    scrollTop: opts.scrollTop,
    clientHeight: opts.clientHeight,
    get scrollHeight() {
      return msgs.length * H;
    },
    getBoundingClientRect: () => ({ top: viewTop }) as DOMRect,
    querySelectorAll: () => els as unknown as NodeListOf<HTMLElement>,
    querySelector: (sel: string) => els.find((e) => `#${e.id}` === sel) ?? null,
  };
  const els = msgs.map((m, i) => ({
    id: `m-${m.id}`,
    getBoundingClientRect: () => (m.hidden ? ({ top: 0, bottom: 0, width: 0, height: 0 } as DOMRect) : ({ top: viewTop + i * H - box.scrollTop, bottom: viewTop + (i + 1) * H - box.scrollTop, width: 300, height: H } as DOMRect)),
  }));
  return box as unknown as HTMLElement & { scrollTop: number };
}

const msgs = (n: number): FakeMsg[] => Array.from({ length: n }, (_, i) => ({ id: String(i) }));

beforeEach(() => {
  resetChatSpots();
  vi.stubGlobal('CSS', { escape: (s: string) => s });
});
afterEach(() => vi.unstubAllGlobals());

describe('chat spot memory', () => {
  it('remembers per chat and forgets with null (back at the end)', () => {
    saveChatSpot('lines:a', { id: 'm-3', offset: -20 }, 1000);
    saveChatSpot('inbox:a', { id: 'm-9', offset: 0 }, 1000);
    expect(chatSpot('lines:a', 2000)).toEqual({ id: 'm-3', offset: -20 });
    expect(chatSpot('inbox:a', 2000)).toEqual({ id: 'm-9', offset: 0 });
    expect(chatSpot('lines:b', 2000)).toBeNull();
    saveChatSpot('lines:a', null, 3000);
    expect(chatSpot('lines:a', 3000)).toBeNull();
  });

  it('expires after 30 minutes', () => {
    saveChatSpot('lines:a', { id: 'm-3', offset: 0 }, 0);
    expect(chatSpot('lines:a', SPOT_TTL_MS)).not.toBeNull();
    expect(chatSpot('lines:a', SPOT_TTL_MS + 1)).toBeNull();
    // Vencido se borra: no vuelve aunque se pregunte con otra hora.
    expect(chatSpot('lines:a', 0)).toBeNull();
  });

  it('keeps only the last chats, the most recently saved ones', () => {
    for (let i = 0; i <= SPOT_MAX_CHATS; i++) saveChatSpot(`lines:${i}`, { id: 'm-1', offset: 0 }, 1000);
    expect(chatSpot('lines:0', 1000)).toBeNull();
    expect(chatSpot(`lines:${SPOT_MAX_CHATS}`, 1000)).not.toBeNull();
    // Volver a anotar uno lo pasa al final de la fila.
    saveChatSpot('lines:1', { id: 'm-2', offset: 0 }, 1000);
    saveChatSpot('lines:new', { id: 'm-2', offset: 0 }, 1000);
    expect(chatSpot('lines:1', 1000)).not.toBeNull();
    expect(chatSpot('lines:2', 1000)).toBeNull();
  });

  it('ignores an empty key', () => {
    saveChatSpot('', { id: 'm-1', offset: 0 });
    expect(chatSpot('')).toBeNull();
  });
});

describe('reading and restoring the spot', () => {
  it('reads the first visible message and its offset, nothing at the end', () => {
    const box = fakeBox(msgs(50), { scrollTop: 1230, clientHeight: 600 });
    expect(readChatSpot(box)).toEqual({ id: 'm-12', offset: -30 });
    box.scrollTop = 50 * 100 - 600;
    expect(readChatSpot(box)).toBeNull();
  });

  it('skips hidden messages', () => {
    const list = msgs(50);
    list[12].hidden = true;
    const box = fakeBox(list, { scrollTop: 1230, clientHeight: 600 });
    expect(readChatSpot(box)).toEqual({ id: 'm-13', offset: 70 });
  });

  it('puts the same message back at the same place', () => {
    const before = fakeBox(msgs(50), { scrollTop: 1230, clientHeight: 600 });
    const spot = readChatSpot(before)!;
    // Abierto de nuevo: abajo de todo, con la lista en otra posición de la pantalla.
    const after = fakeBox(msgs(50), { scrollTop: 4400, clientHeight: 600, top: 120 });
    expect(restoreChatSpot(after, spot)).toBe(true);
    expect(after.scrollTop).toBe(1230);
    expect(readChatSpot(after)).toEqual(spot);
  });

  it('does nothing when that message is not loaded', () => {
    const box = fakeBox(msgs(10), { scrollTop: 400, clientHeight: 600 });
    expect(restoreChatSpot(box, { id: 'm-99', offset: 0 })).toBe(false);
    expect(box.scrollTop).toBe(400);
  });
});
