import { describe, expect, it } from 'vitest';
import { isValidElement, type ReactNode } from 'react';
import { orderMessageMenu } from '@/components/groups/wa/message-menu-order';
import { MESSAGE_MENU_GLYPH_KEYS, withMessageMenuIcons } from '@/components/groups/wa/message-menu-icons';

type Item = { key: string; label: string; glyph?: ReactNode; divider?: boolean };
const item = (key: string): Item => ({ key, label: key });

describe('withMessageMenuIcons: un ícono por opción del menú del mensaje, en Lines e Inbox', () => {
  it('cada opción que arman las dos apps lleva su ícono', () => {
    const all = ['retry', 'remove', 'info', 'reply', 'react', 'download', 'star', 'pin', 'forward', 'copy', 'copyImage', 'edit', 'stickerFav', 'replyPrivately', 'messageSender', 'report', 'hide', 'delete', 'deleteAll', 'select', 'ticket', 'task'];
    expect([...MESSAGE_MENU_GLYPH_KEYS].sort()).toEqual([...all].sort());
    for (const it of withMessageMenuIcons(all.map(item))) expect(isValidElement(it.glyph), it.key).toBe(true);
  });

  it('conserva el orden, las rayas y un ícono propio; una clave desconocida queda sin ícono', () => {
    const own: Item = { key: 'copy', label: 'copy', glyph: 'x' };
    const out = withMessageMenuIcons(orderMessageMenu([item('select'), own, item('reply'), item('nuevo')]));
    expect(out.map((i) => i.key)).toEqual(['reply', 'copy', 'select', 'nuevo']);
    expect(out.find((i) => i.key === 'select')?.divider).toBe(true);
    expect(out.find((i) => i.key === 'copy')?.glyph).toBe('x');
    expect(out.find((i) => i.key === 'nuevo')?.glyph).toBeUndefined();
  });
});
