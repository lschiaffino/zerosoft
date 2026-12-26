// @vitest-environment happy-dom
import { createRequire } from 'node:module';
import type { ReactNode } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARKER, patchReactHydrationReplay, patchSource } from '../../scripts/patch-react-hydration-replay.mjs';

/**
 * El #418 suelto de hiring-looks (CI, desde 2026-12-04): la copia de React de Next 15 se rendía al
 * reintentar un elemento del HTML que había suspendido por un hijo lazy de Flight todavía sin llegar
 * (scripts/patch-react-hydration-replay.mjs). Acá se arma lo mismo que pasa con div.app-frame: el
 * servidor manda el div con sus hijos, y en el cliente el último hijo es un lazy que suspende y llega
 * en el microtask siguiente. Con la copia de Next sin el arreglo, React reportaba #418 y rehacía todo.
 */

const require = createRequire(import.meta.url);
type ReactNS = typeof import('react');

function flightLikeLazy(React: ReactNS, pending: boolean) {
  // Como un chunk de Flight: un thenable con status, que se resuelve en el microtask siguiente.
  const listeners: Array<() => void> = [];
  const chunk: { status: string; value?: unknown; then: (ok: () => void) => void } = {
    status: pending ? 'pending' : 'fulfilled',
    then(ok) {
      if (chunk.status === 'fulfilled') ok();
      else listeners.push(ok);
    },
  };
  const resolve = () => {
    chunk.status = 'fulfilled';
    chunk.value = null;
    listeners.splice(0).forEach((f) => f());
  };
  return {
    $$typeof: Symbol.for('react.lazy'),
    _payload: null,
    _init: () => {
      if (chunk.status !== 'fulfilled') {
        queueMicrotask(resolve);
        throw chunk;
      }
      return React.createElement('p', { className: 'late' }, 'late');
    },
  } as unknown as ReactNode;
}

describe('React de Next: hidratar un elemento que suspende por un hijo lazy', () => {
  it('la copia de react-dom de Next tiene el arreglo', () => {
    patchReactHydrationReplay();
    const file = require.resolve('next/dist/compiled/react-dom/cjs/react-dom-client.production.js');
    const src = fs.readFileSync(file, 'utf8');
    // O lo tiene de React (19.3 en adelante), o el nuestro.
    expect(src.includes(MARKER) || /fiber === hydrationParentFiber/.test(src), path.basename(file)).toBe(true);
  });

  it('el parche es idempotente y no toca un React que ya lo trae', () => {
    const before = 'x;\n    case 5:\n      resetHooksOnUnwind(next);\n    default:\n      y();\nfunction popToNextHostParent(f) {}\nvar nextHydratableInstance;';
    const once = patchSource(before);
    expect(once).toContain(MARKER);
    expect(once).toContain('nextHydratableInstance = zsReplayed.stateNode');
    expect(patchSource(once!)).toBeNull();
    // node_modules/react-dom es 19.3: ya trae el arreglo.
    const fixed = path.join(path.dirname(require.resolve('react-dom/package.json')), 'cjs', 'react-dom-client.production.js');
    expect(patchSource(fs.readFileSync(fixed, 'utf8'))).toBeNull();
  });

  it('sin #418: el div del servidor se hidrata aunque un hijo llegue tarde', async () => {
    patchReactHydrationReplay();
    const React = require('next/dist/compiled/react') as ReactNS;
    const { renderToString } = require('next/dist/compiled/react-dom/server.node') as typeof import('react-dom/server');
    const { hydrateRoot } = require('next/dist/compiled/react-dom/client') as typeof import('react-dom/client');
    const h = React.createElement;
    const App = ({ late }: { late: ReactNode }) =>
      h('div', { className: 'frame' }, h('style', { key: 's' }, '.x{}'), h('span', { key: 'a' }, 'a'), h(React.Fragment, { key: 'l' }, late));
    // Sin Fragment el lazy queda directo en el arreglo de hijos del div, que es el caso del bug.
    const Direct = ({ late }: { late: ReactNode }) => h('div', { className: 'frame' }, [h('style', { key: 's' }, '.x{}'), h('span', { key: 'a' }, 'a'), late]);
    for (const Comp of [Direct, App]) {
      const container = document.createElement('div');
      container.innerHTML = renderToString(h(Comp, { late: flightLikeLazy(React, false) }));
      document.body.appendChild(container);
      const serverFrame = container.firstElementChild;
      const errors: string[] = [];
      React.startTransition(() => {
        hydrateRoot(container, h(Comp, { late: flightLikeLazy(React, true) }), {
          onRecoverableError: (e) => errors.push(String((e as Error).message)),
        });
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(errors).toEqual([]);
      // El mismo nodo del servidor, hidratado (no rehecho).
      expect(container.firstElementChild).toBe(serverFrame);
      expect(container.querySelector('p.late')).not.toBeNull();
      container.remove();
    }
  });
});
