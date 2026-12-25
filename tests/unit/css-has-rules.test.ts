import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * Una regla con `:has()` cuyo último tramo es una etiqueta pelada (`... :has(x) ... svg`, `> div`, `*`) sale cara:
 * cada vez que se agrega o se saca un nodo, el navegador vuelve a calcular el estilo de TODOS los elementos con esa
 * etiqueta en la página, no solo los de la regla. En una página de Docs de 1000 bloques eran 15.000 elementos por
 * cada Enter. El último tramo tiene que llevar una clase, un id o un atributo; si no se puede, el valor viaja por
 * una variable CSS puesta en el elemento del `:has()` (ver styles/assistant.css y styles/board-public.css).
 */

const STYLES = path.join(process.cwd(), 'styles');

/** Corta por separadores que no estén adentro de paréntesis o corchetes. */
function splitTop(text: string, seps: string[]): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && seps.includes(ch)) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** El texto sin lo que va entre paréntesis (los argumentos de :not(), :is(), :nth-child()…). */
function withoutParens(text: string): string {
  let depth = 0;
  let out = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Selectores con `:has()` antes del último tramo, y ese tramo sin clase, id ni atributo. */
export function bareHasSelectors(css: string): string[] {
  const out: string[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of clean.matchAll(/([^{}]+)\{/g)) {
    const head = match[1].trim();
    if (!head.includes(':has(') || head.startsWith('@')) continue;
    for (const raw of splitTop(head, [','])) {
      if (!raw.includes(':has(')) continue;
      const selector = raw.trim().replace(/\s+/g, ' ');
      const parts = splitTop(selector.replace(/\s*([>+~])\s*/g, '$1'), [' ', '>', '+', '~']).filter(Boolean);
      const last = parts[parts.length - 1];
      // El :has() está en el propio elemento que recibe el estilo: solo se recalcula ese.
      if (last.includes(':has(')) continue;
      if (!/[.#[]/.test(withoutParens(last))) out.push(selector);
    }
  }
  return out;
}

/**
 * Las que ya existían en hojas que solo cargan sus apps (cada una afecta a su propia pantalla). No sumar acá:
 * arreglar la regla. Cuando una app corrija la suya, puede borrarla de la lista (si queda, no molesta).
 */
const KNOWN: Record<string, string[]> = {
  'calendar.css': ['.ui-switch:has(.cal-switch-help) input'],
  'crm-list-hs.css': ['.table-wrap.table-stack .table tbody tr.is-selected:has(> td.rs-check) > td'],
  'flow.css': ['.flow-table-flows tr:has(> td:nth-child(5)) > td:nth-child(1)'],
  'globals.css': ['.dbv-mermaid-block:has(> .zs-mermaid) > pre'],
  'groups-wa.css': ['.wa-thread:has(> .wa-chat-search) > :not(.wa-chat-search, .wa-head)'],
  'quote.css': ['body:has(.quote-app-view) *', 'body:has(.quote-app-view) .quote-app-view .qd *'],
  'track-ux.css': ['.track-table-wrap.is-linear tr:not(:hover):not(.is-kb-active) .track-col-due:has(.track-inline-text.is-dim) > *'],
};

describe('CSS: reglas con :has()', () => {
  it('el detector encuentra las que terminan en una etiqueta pelada y deja pasar las demás', () => {
    expect(bareHasSelectors('body:has(.a) #b svg { width: 1px; }')).toEqual(['body:has(.a) #b svg']);
    expect(bareHasSelectors('.x:has(+ .y) > div:last-child { border: 0; }')).toEqual(['.x:has(+ .y) > div:last-child']);
    expect(bareHasSelectors('body:has(.a) * { color: red; }')).toEqual(['body:has(.a) *']);
    expect(bareHasSelectors('body:has(.a) .b:not(:focus-within), html:has(.c) { color: red; }')).toEqual([]);
    expect(bareHasSelectors('.row:has(.check:checked) .text, .t:has(> td) td[data-card="main"] { color: red; }')).toEqual([]);
    expect(bareHasSelectors('/* body:has(.a) svg { } */ .a svg { color: red; }')).toEqual([]);
  });

  it('ninguna hoja suma una regla con :has() que termine en una etiqueta pelada', () => {
    const fresh: string[] = [];
    for (const file of fs.readdirSync(STYLES).filter((f) => f.endsWith('.css')).sort()) {
      const known = new Set(KNOWN[file] ?? []);
      for (const selector of new Set(bareHasSelectors(fs.readFileSync(path.join(STYLES, file), 'utf8')))) {
        if (!known.has(selector)) fresh.push(`${file}: ${selector}`);
      }
    }
    // Una conocida que ya se arregló no hace fallar la prueba: se puede borrar de la lista cuando se quiera.
    expect(fresh).toEqual([]);
  });
});
