import { describe, expect, it } from 'vitest';
import { orderMessageMenu } from '@/components/groups/wa/message-menu-order';

const item = (key: string, divider?: boolean) => ({ key, ...(divider ? { divider } : {}) });
const keys = (items: Array<{ key: string }>) => items.map((i) => i.key);
const dividers = (items: Array<{ key: string; divider?: boolean }>) => items.filter((i) => i.divider).map((i) => i.key);

describe('orderMessageMenu: el menú del mensaje igual en Lines e Inbox', () => {
  it('ordena como WhatsApp, aunque cada app arme los ítems en otro orden', () => {
    // Como lo armaba Inbox: seleccionar antes de reportar.
    const inbox = orderMessageMenu([item('reply'), item('react'), item('copy'), item('replyPrivately'), item('messageSender'), item('select'), item('report'), item('hide')]);
    expect(keys(inbox)).toEqual(['reply', 'react', 'copy', 'replyPrivately', 'messageSender', 'report', 'hide', 'select']);
    // Como lo arma Lines, con la capa del equipo debajo.
    const lines = orderMessageMenu([item('reply'), item('react'), item('copy'), item('replyPrivately'), item('messageSender'), item('report'), item('delete'), item('select'), item('ticket'), item('task')]);
    expect(keys(lines)).toEqual(['reply', 'react', 'copy', 'replyPrivately', 'messageSender', 'report', 'delete', 'select', 'ticket', 'task']);
    // Borrar para mí antes que borrar para todos, en las dos apps (como el diálogo de WhatsApp).
    expect(keys(orderMessageMenu([item('select'), item('delete'), item('hide'), item('report')]))).toEqual(['report', 'hide', 'delete', 'select']);
  });

  it('pone una raya al empezar cada sección y descarta las que traía cada ítem', () => {
    const out = orderMessageMenu([item('select', true), item('task', true), item('ticket'), item('report', true), item('info', true), item('reply'), item('hide', true), item('deleteAll')]);
    expect(keys(out)).toEqual(['info', 'reply', 'report', 'hide', 'deleteAll', 'select', 'ticket', 'task']);
    expect(dividers(out)).toEqual(['report', 'ticket']);
  });

  it('un menú de una sola sección no lleva rayas; una clave desconocida va al final', () => {
    expect(dividers(orderMessageMenu([item('copy'), item('reply', true)]))).toEqual([]);
    expect(keys(orderMessageMenu([item('nuevo'), item('reply')]))).toEqual(['reply', 'nuevo']);
  });

  it('respeta el orden de llegada entre claves iguales y no cambia el resto del ítem', () => {
    const a = { key: 'remove', label: 'a', onSelect: () => {} };
    const b = { key: 'remove', label: 'b', onSelect: () => {} };
    const out = orderMessageMenu([a, b]);
    expect(out.map((i) => i.label)).toEqual(['a', 'b']);
    expect(out[0].onSelect).toBe(a.onSelect);
  });
});
