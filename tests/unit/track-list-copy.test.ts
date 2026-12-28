// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { listCopyPayload } from '@/lib/track-list-copy';

function editor(html: string): HTMLElement {
  document.body.innerHTML = `<div id="e" contenteditable>${html}</div>`;
  return document.getElementById('e')!;
}

function text(el: Node): Text {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  return walker.nextNode() as Text;
}

describe('Copiar una lista del editor deja los números y viñetas en el texto plano', () => {
  it('todo el contenido: párrafo, lista numerada, viñetas y tareas', () => {
    const root = editor('<p>Steps</p><ol><li>Open billing</li><li>Click export</li></ol><ul><li>dot</li></ul><ul><li data-task="" data-checked="true">done</li></ul>');
    const r = document.createRange();
    r.selectNodeContents(root);
    const out = listCopyPayload(r);
    expect(out?.text).toBe('Steps\n\n1. Open billing\n2. Click export\n- dot\n- [x] done');
    expect(out?.html).toContain('<ol>');
  });

  it('dos ítems del medio de la lista: siguen con su número, no desde 1', () => {
    const root = editor('<ol><li>One</li><li>Two</li><li>Three</li><li>Four</li></ol>');
    const items = root.querySelectorAll('li');
    const r = document.createRange();
    r.setStart(text(items[1]), 0);
    r.setEnd(text(items[2]), 'Three'.length);
    expect(listCopyPayload(r)?.text).toBe('2. Two\n3. Three');
  });

  it('desde el final de un ítem hasta el final del siguiente: solo el segundo, con su número', () => {
    const root = editor('<ol><li>Open billing</li><li>Click export</li></ol>');
    const [a, b] = [...root.querySelectorAll('li')].map((li) => text(li));
    const r = document.createRange();
    r.setStart(a, a.length);
    r.setEnd(b, b.length);
    expect(listCopyPayload(r)?.text).toBe('2. Click export');
  });

  it('desde la mitad de la lista hasta un párrafo de abajo', () => {
    const root = editor('<ol start="5"><li>Five</li><li>Six</li></ol><p>After</p>');
    const r = document.createRange();
    r.setStart(text(root.querySelectorAll('li')[1]), 0);
    r.setEnd(text(root.querySelector('p')!), 'After'.length);
    expect(listCopyPayload(r)?.text).toBe('6. Six\n\nAfter');
  });

  it('sin lista, o texto adentro de un solo ítem: queda lo del navegador', () => {
    const root = editor('<p>Just <b>text</b></p><ol><li>Only item</li></ol>');
    const r = document.createRange();
    r.selectNodeContents(root.querySelector('p')!);
    expect(listCopyPayload(r)).toBeNull();
    const inItem = document.createRange();
    inItem.setStart(text(root.querySelector('li')!), 0);
    inItem.setEnd(text(root.querySelector('li')!), 4);
    expect(listCopyPayload(inItem)).toBeNull();
  });
});
