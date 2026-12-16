/**
 * Volver a la página relee la lista de Lines y el chat abierto, pero el `focus` que llega al cargar la página
 * (sin haberse ido) no: antes la lista se pedía dos veces al entrar.
 */
import { describe, expect, it } from 'vitest';
import { onPageReturn } from '@/lib/page-return-client';

function setup() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  let calls = 0;
  const off = onPageReturn(() => calls++, win, doc);
  const fire = (t: EventTarget, type: string) => t.dispatchEvent(new Event(type));
  const visibility = (v: DocumentVisibilityState) => {
    doc.visibilityState = v;
    fire(doc, 'visibilitychange');
  };
  return { win, doc, off, fire, visibility, count: () => calls };
}

describe('onPageReturn', () => {
  it('el focus de la carga, sin haberse ido, no cuenta', () => {
    const s = setup();
    s.fire(s.win, 'focus');
    s.visibility('visible');
    expect(s.count()).toBe(0);
  });

  it('volver a la pestaña: una vez, aunque lleguen visibilitychange y focus juntos', () => {
    const s = setup();
    s.visibility('hidden');
    s.visibility('visible');
    s.fire(s.win, 'focus');
    expect(s.count()).toBe(1);
  });

  it('volver a la ventana después de perder el foco', () => {
    const s = setup();
    s.fire(s.win, 'blur');
    s.fire(s.win, 'focus');
    s.fire(s.win, 'focus');
    expect(s.count()).toBe(1);
    s.fire(s.win, 'blur');
    s.fire(s.win, 'focus');
    expect(s.count()).toBe(2);
  });

  it('con la pestaña oculta no relee; al apagarlo deja de escuchar', () => {
    const s = setup();
    s.visibility('hidden');
    s.fire(s.win, 'focus');
    expect(s.count()).toBe(0);
    s.off();
    s.visibility('visible');
    expect(s.count()).toBe(0);
  });
});
