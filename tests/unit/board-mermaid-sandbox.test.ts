/**
 * Board: Mermaid a formas de Excalidraw sin correr Mermaid en la página. El import del conversor que hace Excalidraw
 * va a lib/board/mermaid-to-excalidraw-sandbox.ts, que lo corre en un iframe con sandbox y sin red; de vuelta solo
 * acepta formas y SVG como data URL. El conversor para el iframe se arma de node_modules con esbuild.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sandbox = vi.hoisted(() => ({
  reply: null as Record<string, unknown> | null,
  asked: [] as Array<{ path: string; message: Record<string, unknown> }>,
  reset: [] as string[],
  delayMs: 0,
  inFlight: 0,
  most: 0,
}));
vi.mock('@/lib/sandbox-frame', () => ({
  sandboxRequest: async (path: string, message: Record<string, unknown>) => {
    sandbox.asked.push({ path, message });
    sandbox.inFlight++;
    sandbox.most = Math.max(sandbox.most, sandbox.inFlight);
    if (sandbox.delayMs) await new Promise((r) => setTimeout(r, sandbox.delayMs));
    sandbox.inFlight--;
    return sandbox.reply;
  },
  resetSandbox: (path: string) => sandbox.reset.push(path),
}));

const { parseMermaidToExcalidraw } = await import('@/lib/board/mermaid-to-excalidraw-sandbox');

afterEach(() => {
  sandbox.reply = null;
  sandbox.asked = [];
  sandbox.reset = [];
  sandbox.delayMs = 0;
  sandbox.most = 0;
});

const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`;

describe('Board: Mermaid a formas en el iframe con sandbox', () => {
  it('pide la conversión al iframe de Board y devuelve solo formas y SVG como data URL', async () => {
    sandbox.reply = {
      elements: [
        { type: 'rectangle', id: 'a', link: 'https://example.com/x', customData: { generationData: { html: '<script>' } } },
        { type: 'arrow', id: 'b', link: 'javascript:alert(1)' },
        { type: 'iframe', id: 'c', customData: { generationData: { status: 'done', html: '<script>' } } },
        { type: 'embeddable', id: 'd', link: 'https://example.com/embed' },
        { type: 'freedraw', id: 'e' },
        'junk',
        null,
        [1],
        { id: 'no-type' },
      ],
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
    // Solo las formas del conversor; sin customData y con link solo si es http(s).
    expect(r.elements).toEqual([{ type: 'rectangle', id: 'a', link: 'https://example.com/x' }, { type: 'arrow', id: 'b' }]);
    expect(r.files).toEqual({ f1: { id: 'f1', mimeType: 'image/svg+xml', dataURL: SVG, created: 1 } });
  });

  it('de a un pedido por vez (el diálogo convierte mientras se escribe)', async () => {
    sandbox.reply = { elements: [{ type: 'text', id: 't' }], files: {} };
    sandbox.delayMs = 20;
    const texts = ['graph TD\n A-->B', 'graph TD\n A-->C', 'graph TD\n A-->D'];
    const results = await Promise.all(texts.map((t) => parseMermaidToExcalidraw(t)));
    expect(results.every((r) => r.elements.length === 1)).toBe(true);
    // Los tres se mandaron, en orden y nunca dos a la vez.
    expect(sandbox.asked.map((a) => a.message.text)).toEqual(texts);
    expect(sandbox.most).toBe(1);
    // Uno que falla no traba los que siguen.
    sandbox.reply = { error: 'Parse error' };
    const failing = parseMermaidToExcalidraw('graph TD\n A-->');
    await expect(failing).rejects.toThrow('Parse error');
    sandbox.reply = { elements: [{ type: 'text', id: 'u' }], files: {} };
    expect((await parseMermaidToExcalidraw('graph TD\n A-->E')).elements).toHaveLength(1);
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
