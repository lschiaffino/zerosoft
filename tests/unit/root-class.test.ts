import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { ROOT_CLASSES, holdRootClass, rootClassScript } from '@/lib/root-class';

/** Un <html> de mentira: solo la lista de clases. */
function fakeRoot() {
  const set = new Set<string>();
  const root = { classList: { add: (c: string) => void set.add(c), remove: (c: string) => void set.delete(c) } } as unknown as Element;
  return { root, has: (c: string) => set.has(c) };
}

function read(dir: string, ext: string[]): string {
  let out = '';
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out += read(full, ext);
    else if (ext.some((e) => entry.name.endsWith(e))) out += fs.readFileSync(full, 'utf8');
  }
  return out;
}

describe('clases en <html> en lugar de :has() en la raíz', () => {
  it('la clase queda mientras alguien la tenga y sale con el último que la suelta', () => {
    const { root, has } = fakeRoot();
    const a = holdRootClass('track-bulk-open', root);
    const b = holdRootClass('track-bulk-open', root);
    expect(has('track-bulk-open')).toBe(true);
    a();
    expect(has('track-bulk-open')).toBe(true);
    // Soltar dos veces lo mismo no le saca la clase al otro.
    a();
    expect(has('track-bulk-open')).toBe(true);
    b();
    expect(has('track-bulk-open')).toBe(false);
  });

  it('cada clase es independiente', () => {
    const { root, has } = fakeRoot();
    const frame = holdRootClass('has-app-frame', root);
    const bulk = holdRootClass('track-bulk-open', root);
    bulk();
    expect(has('has-app-frame')).toBe(true);
    expect(has('track-bulk-open')).toBe(false);
    frame();
    expect(has('has-app-frame')).toBe(false);
  });

  it('el script del servidor pone la misma clase', () => {
    expect(rootClassScript('has-app-frame')).toBe("document.documentElement.classList.add('has-app-frame')");
  });

  const css = read(path.join(process.cwd(), 'styles'), ['.css']).replace(/\/\*[\s\S]*?\*\//g, '');
  const code = read(path.join(process.cwd(), 'components'), ['.tsx']) + read(path.join(process.cwd(), 'app'), ['.tsx']);

  it('cada clase tiene una regla que la lee y un componente que la pone', () => {
    for (const name of ROOT_CLASSES) {
      expect(css, name).toContain(`html.${name}`);
      expect(code, name).toMatch(new RegExp(`(useRootClass\\('${name}'|<RootClass name="${name}")`));
    }
  });

  it('no vuelven los :has() anclados en la raíz que estas clases reemplazan', () => {
    for (const anchor of ['.app-frame', '.wl-page', '.track-bulk-bar', '.bp-root']) {
      expect(css, anchor).not.toMatch(new RegExp(`:has\\(\\s*\\${anchor}\\b`));
    }
  });
});
