// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { findFields, isDatabaseField, isHiddenText } from '@/lib/docs-find-fields';

/** Una página con un párrafo, una tabla simple y una base en cada vista, con el chrome de la base alrededor. */
function page(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <h1 class="docs-title">Plan</h1>
    <div data-block-anchor="p"><div class="docs-editable">Intro</div></div>
    <div data-block-anchor="t"><div class="docs-table-cell" data-cell="0:0">Celda</div></div>
    <div data-block-anchor="db">
      <div class="docs-db-wrap">
        <input class="docs-db-title" value="Tareas" />
        <div class="docs-db-tabs"><button class="docs-db-tab-btn">Tabla</button></div>
        <button class="docs-db-tool"><span class="docs-db-tool-label">Filter</span></button>
        <div class="docs-db-th"><span class="docs-db-th-name">Name</span></div>
        <div class="docs-db-td"><span class="docs-db-cell-value"><span class="docs-db-title-text">Fila tabla</span></span><button class="docs-db-open"><span>Open</span></button></div>
        <div class="docs-db-bcard"><span class="docs-db-bcard-title">Fila board</span><div class="docs-db-bcard-prop"><span class="sr-only">Estado: </span><span>Hecho</span></div></div>
        <div class="docs-db-bcard"><span class="docs-db-bcard-title empty">Untitled</span></div>
        <div class="docs-db-card"><button class="docs-db-card-title">Fila galería</button><span class="docs-db-prop-value">Alta</span></div>
        <li><span class="docs-db-list-title">Fila lista</span><span class="docs-db-list-prop">Ana</span></li>
        <div class="docs-db-calcard"><span class="docs-db-calcard-title">Fila calendario</span></div>
        <div class="docs-db-tl-side-row">Fila timeline</div>
        <button class="docs-db-new">New</button>
      </div>
    </div>`;
  return root;
}

const text = (el: Element) =>
  Array.from(el.childNodes)
    .flatMap(function walk(n: Node): Node[] {
      return n.nodeType === 3 ? [n] : Array.from(n.childNodes).flatMap(walk);
    })
    .filter((n) => !isHiddenText(n))
    .map((n) => n.nodeValue)
    .join('');

describe('findFields', () => {
  it('busca en la página y en lo que muestran las filas de una base, en orden', () => {
    expect(findFields(page()).map(text)).toEqual([
      'Plan',
      'Intro',
      'Celda',
      'Fila tabla',
      'Fila board',
      'Hecho',
      'Fila galería',
      'Alta',
      'Fila lista',
      'Ana',
      'Fila calendario',
      'Fila timeline',
    ]);
  });

  it('deja afuera el chrome de la base: botones, vistas, encabezados, el "Untitled" de relleno y el texto para lectores', () => {
    const all = findFields(page()).map(text).join('|');
    for (const chrome of ['Filter', 'Tabla', 'Name', 'Open', 'New', 'Untitled', 'Estado']) expect(all).not.toContain(chrome);
  });

  it('las clases de las vistas fuera de una base no cuentan (el panel de la fila va en un portal)', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="docs-db-row-panel"><span class="docs-db-cell-value">Fuera</span></div>';
    expect(findFields(root)).toEqual([]);
  });

  it('marca como de base solo los campos de adentro de una base', () => {
    const fields = findFields(page());
    expect(fields.map(isDatabaseField)).toEqual([false, false, false, true, true, true, true, true, true, true, true, true]);
  });
});
