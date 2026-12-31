// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getActiveIssueId, noteOpenIssue, resetCursor, restoreCursorOnReturn, syncCursor, takeReturnIssue } from '@/components/track/kbCursor';

/**
 * Al volver de un issue (Esc o Atrás) la fila queda marcada y a la vista. El efecto del cambio de ruta
 * (resetCursor) puede correr después de que la fila apareció: antes borraba ese cursor, y si la lista
 * se movía después (scroll repuesto, datos frescos) nadie la volvía a traer.
 */

let scrolled: string[] = [];
let tops: Record<string, number> = {};

function list(ids: string[]) {
  document.body.innerHTML = `<table><tbody>${ids.map((id) => `<tr data-issue-row data-issue-key="${id}"><td>${id}</td></tr>`).join('')}</tbody></table>`;
  for (const row of document.querySelectorAll<HTMLElement>('[data-issue-row]')) {
    const id = row.dataset.issueKey!;
    Object.defineProperty(row, 'offsetParent', { get: () => document.body });
    row.getBoundingClientRect = () => {
      const top = tops[id] ?? 0;
      return { top, bottom: top + 36, left: 0, right: 100, width: 100, height: 36, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    };
    row.scrollIntoView = () => {
      scrolled.push(id);
      tops[id] = 100;
    };
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  scrolled = [];
  tops = {};
  Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
  resetCursor();
  vi.advanceTimersByTime(5000);
  resetCursor();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('cursor al volver de un issue', () => {
  it('la fila aparece, se marca y baja hasta ella', () => {
    restoreCursorOnReturn('b');
    tops = { a: 0, b: 2000 };
    list(['a', 'b']);
    syncCursor();
    expect(getActiveIssueId()).toBe('b');
    expect(scrolled).toContain('b');
    expect(document.querySelector('[data-issue-key="b"]')!.classList.contains('is-kb-active')).toBe(true);
  });

  it('el reset del cambio de ruta que llega después no borra el cursor repuesto', () => {
    restoreCursorOnReturn('b');
    list(['a', 'b']);
    syncCursor();
    resetCursor();
    expect(getActiveIssueId()).toBe('b');
  });

  it('si la lista se vuelve a pintar y la fila queda fuera de la vista, la trae de nuevo', () => {
    restoreCursorOnReturn('b');
    tops = { b: 2000 };
    list(['a', 'b']);
    syncCursor();
    scrolled = [];
    // Datos frescos: la lista se vuelve a montar más abajo.
    tops = { b: 1800 };
    list(['a', 'b']);
    syncCursor();
    expect(scrolled).toEqual(['b']);
  });

  it('un gesto de la persona corta el reacomodo', () => {
    restoreCursorOnReturn('b');
    list(['a', 'b']);
    syncCursor();
    window.dispatchEvent(new Event('wheel'));
    scrolled = [];
    tops = { b: 1800 };
    list(['a', 'b']);
    syncCursor();
    vi.advanceTimersByTime(3000);
    expect(scrolled).toEqual([]);
  });

  it('si la lista se queda un momento sin filas (cargando) y vuelven, la fila sigue marcada y a la vista', () => {
    restoreCursorOnReturn('b');
    tops = { b: 2000 };
    list(['a', 'b']);
    syncCursor();
    // La lista se vuelve a montar: primero el esqueleto (ninguna fila), después los datos.
    document.body.innerHTML = '<div aria-busy="true"></div>';
    syncCursor();
    vi.advanceTimersByTime(1200);
    syncCursor();
    scrolled = [];
    tops = { b: 1520 };
    list(['a', 'b']);
    syncCursor();
    expect(getActiveIssueId()).toBe('b');
    expect(document.querySelector('[data-issue-key="b"]')!.classList.contains('is-kb-active')).toBe(true);
    expect(scrolled).toEqual(['b']);
  });

  it('borrar un issue con otros en pantalla sigue pasando al vecino', () => {
    list(['a', 'b', 'c']);
    restoreCursorOnReturn('b');
    syncCursor();
    list(['a', 'c']);
    syncCursor();
    vi.advanceTimersByTime(400);
    syncCursor();
    expect(getActiveIssueId()).toBe('c');
  });

  it('pasado el margen, cambiar de página suelta el cursor como siempre', () => {
    restoreCursorOnReturn('b');
    list(['a', 'b']);
    syncCursor();
    vi.advanceTimersByTime(3500);
    resetCursor();
    expect(getActiveIssueId()).toBeNull();
  });

  it('el issue abierto se entrega una sola vez al salir de su página', () => {
    expect(takeReturnIssue()).toBeNull();
    noteOpenIssue('a');
    noteOpenIssue('b');
    expect(takeReturnIssue()).toBe('b');
    expect(takeReturnIssue()).toBeNull();
  });

  it('con la lista ya pintada antes del cambio de ruta, syncCursor la marca sin esperar otra mutación', () => {
    list(['a', 'b', 'c']);
    noteOpenIssue('c');
    const back = takeReturnIssue();
    resetCursor();
    restoreCursorOnReturn(back!);
    syncCursor();
    expect(getActiveIssueId()).toBe('c');
    expect(document.querySelector('[data-issue-key="c"]')?.classList.contains('is-kb-active')).toBe(true);
  });
});
