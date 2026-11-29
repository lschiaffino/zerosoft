/**
 * Board: Mermaid a formas de Excalidraw sin correr Mermaid en la página. El import del conversor que hace Excalidraw
 * va a lib/board/mermaid-to-excalidraw-sandbox.ts, que lo corre en un iframe con sandbox y sin red; de vuelta solo
 * acepta formas y SVG como data URL. El conversor para el iframe se arma de node_modules con esbuild.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sandbox = vi.hoisted(() => ({ reply: null as Record<string, unknown> | null, asked: [] as Array<{ path: string; message: Record<string, unknown> }>, reset: [] as string[] }));
vi.mock('@/lib/sandbox-frame', () => ({
  sandboxRequest: async (path: string, message: Record<string, unknown>) => {
    sandbox.asked.push({ path, message });
    return sandbox.reply;
  },
  resetSandbox: (path: string) => sandbox.reset.push(path),
}));

const { parseMermaidToExcalidraw } = await import('@/lib/board/mermaid-to-excalidraw-sandbox');

afterEach(() => {
  sandbox.reply = null;
  sandbox.asked = [];
  sandbox.reset = [];
});

const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`;

describe('Board: Mermaid a formas en el iframe con sandbox', () => {
  it('pide la conversión al iframe de Board y devuelve solo formas y SVG como data URL', async () => {
    sandbox.reply = {
      elements: [{ type: 'rectangle', id: 'a' }, { type: 'arrow', id: 'b' }, 'junk', null, [1], { id: 'no-type' }],
      files: {
        f1: { id: 'f1', mimeType: 'image/svg+xml', dataURL: SVG, created: 1 },
        f2: { id: 'f2', mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' },
        f3: { id: 'f3', mimeType: 'image/svg+xml', dataURL: 'https://x.invalid/a.svg' },
        f4: { id: 'f4', mimeType: 'image/svg+xml', dataURL: 'javascript:alert(1)' },
        f5: 'junk',
      },
    };
    const r = await parseMermaidToExcalidraw('flowchart TD\n  A --> B', { themeVariables: { fontSize: '16px' } });
    expect(sandbox.asked).toEqual([{ path: '/sandbox/mermaid-excalidraw.html', message: { type: 'zs-m2e-parse', text: 'flowchart TD\n  A --> B', fontSize: 16 } }]);
    expect(r.elements).toEqual([{ type: 'rectangle', id: 'a' }, { type: 'arrow', id: 'b' }]);
    expect(r.files).toEqual({ f1: { id: 'f1', mimeType: 'image/svg+xml', dataURL: SVG, created: 1 } });
  });

  it('errores: el del texto llega tal cual; sin iframe o sin Mermaid, un aviso y el iframe se arma de nuevo', async () => {
    sandbox.reply = { error: 'Parse error on line 2' };
    await expect(parseMermaidToExcalidraw('flowchart TD\n  A -->')).rejects.toThrow('Parse error on line 2');
    sandbox.reply = null;
    await expect(parseMermaidToExcalidraw('flowchart TD\n  A --> B')).rejects.toThrow('could not be loaded');
    sandbox.reply = { error: 'unavailable' };
    await expect(parseMermaidToExcalidraw('flowchart TD\n  A --> B')).rejects.toThrow('could not be loaded');
    expect(sandbox.reset).toEqual(['/sandbox/mermaid-excalidraw.html']);
    // Vacío o enorme: ni se manda.
    sandbox.asked = [];
    await expect(parseMermaidToExcalidraw('  ')).rejects.toThrow();
    await expect(parseMermaidToExcalidraw(`flowchart TD\n${'  A --> B\n'.repeat(6000)}`)).rejects.toThrow('too large');
    expect(sandbox.asked).toEqual([]);
  });

  it('Excalidraw importa este archivo en lugar del conversor (webpack y turbopack)', () => {
    const config = readFileSync('next.config.mjs', 'utf8');
    expect(config).toContain("'@excalidraw/mermaid-to-excalidraw$': fileURLToPath(new URL('./lib/board/mermaid-to-excalidraw-sandbox.ts', import.meta.url))");
    expect(config).toContain("resolveAlias: { '@excalidraw/mermaid-to-excalidraw': './lib/board/mermaid-to-excalidraw-sandbox.ts' }");
    // Y el archivo no importa el conversor real (correría en la página).
    expect(readFileSync('lib/board/mermaid-to-excalidraw-sandbox.ts', 'utf8')).not.toMatch(/from ['"]@excalidraw\/mermaid-to-excalidraw['"]/);
  });

  it('el conversor para el iframe se arma con Mermaid tomado de la página y se rearma solo si cambia', async () => {
    const { ensureMermaidToExcalidrawBundle, bundleStamp } = await import('../../scripts/sandbox/build-mermaid-to-excalidraw.mjs');
    const dir = mkdtempSync(path.join(os.tmpdir(), 'zs-m2e-'));
    const out = path.join(dir, 'mermaid-to-excalidraw.js');
    try {
      expect(await ensureMermaidToExcalidrawBundle(process.cwd(), out)).toBe('built');
      expect(await ensureMermaidToExcalidrawBundle(process.cwd(), out)).toBe('fresh');
      const js = readFileSync(out, 'utf8');
      expect(js.startsWith(bundleStamp(process.cwd()))).toBe(true);
      expect(js).toContain('zsMermaidToExcalidraw');
      // Sin una copia de Mermaid adentro (usa la de /vendor/mermaid.min.js): chico.
      expect(js.length).toBeLessThan(300_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
