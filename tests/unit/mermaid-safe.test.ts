import { describe, expect, it } from 'vitest';
import { fitDiagramSize, isMermaidLang, MERMAID_MAX, MERMAID_MAX_SIDE, MERMAID_TYPES, mermaidSourceIsAllowed, mermaidSvgIsSafe, svgViewBoxSize } from '@/lib/mermaid-safe';
import { renderTrackMarkdown } from '@/lib/track-markdown';

const SVG = (inner: string, attrs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.5 80"${attrs}><style>#m .node rect{fill:#eee}</style><g><path marker-end="url(#m_pointEnd)" d="M0 0L10 10"></path><text>A</text></g>${inner}</svg>`;

describe('Mermaid: lo que se revisa antes de mostrar un diagrama', () => {
  it('reconoce ```mermaid y el "Mermaid" de Docs', () => {
    expect(isMermaidLang('mermaid')).toBe(true);
    expect(isMermaidLang('Mermaid')).toBe(true);
    expect(isMermaidLang(' mermaid title')).toBe(true);
    expect(isMermaidLang('js')).toBe(false);
    expect(isMermaidLang(undefined)).toBe(false);
    expect(MERMAID_MAX).toBeGreaterThan(1000);
  });

  it('acepta un SVG de diagrama (estilos y marcadores internos) y rechaza scripts, eventos, HTML, links y recursos de afuera', () => {
    expect(mermaidSvgIsSafe(SVG(''))).toBe(true);
    for (const bad of [
      SVG('<script>alert(1)</script>'),
      SVG('<foreignObject><div>x</div></foreignObject>'),
      SVG('', ' onload="alert(1)"'),
      SVG('<g onclick="x()"></g>'),
      SVG('<a href="https://evil.test"><text>x</text></a>'),
      SVG('<use xlink:href="https://evil.test/s.svg#x"></use>'),
      SVG('<image href="https://evil.test/p.png"></image>'),
      SVG('<style>@import url(https://evil.test/a.css);</style>'),
      SVG('<rect style="fill:url(https://evil.test/a)"></rect>'),
      SVG('<rect fill="javascript:alert(1)"></rect>'),
      SVG('<iframe src="x"></iframe>'),
      SVG('<svg:script>x</svg:script>'),
      SVG('<g><set attributeName="href" to="https://evil.test"></set></g>'),
      '<div>not svg</div>',
      '',
    ]) {
      expect(mermaidSvgIsSafe(bad), bad).toBe(false);
    }
  });

  it('el texto de las etiquetas no cuenta: "javascript: tips" o "onClick=save" pueden ser un título', () => {
    expect(mermaidSvgIsSafe(SVG('<text>javascript: tips</text><text>Button onClick=save</text><text>url(https://x.test)</text>'))).toBe(true);
  });

  it('no se dibujan nodos con la sintaxis extendida (A@{ img: … } pediría la imagen al dibujar)', () => {
    expect(mermaidSourceIsAllowed('graph TD\n  A --> B')).toBe(true);
    expect(mermaidSourceIsAllowed('flowchart TD\n  A@{ img: "https://x.invalid/p.png" }')).toBe(false);
    expect(mermaidSourceIsAllowed('flowchart TD\n  A @ { "\\x69mg": "https://x.invalid" }')).toBe(false);
    // Las propiedades de un participante (íconos) tampoco: el lexer no distingue mayúsculas.
    expect(mermaidSourceIsAllowed('sequenceDiagram\n  participant A\n  properties A: {"icon": "https://x.invalid/i.png"}')).toBe(false);
    expect(mermaidSourceIsAllowed('sequenceDiagram\n  DETAILS A: x')).toBe(false);
    expect(mermaidSourceIsAllowed('sequenceDiagram\n  A->>B: the details are below')).toBe(true);
    // También después de `;` o pegado al encabezado.
    for (const bad of [
      'sequenceDiagram\n  participant A; properties A: {"icon": "https://x.invalid"}',
      'sequenceDiagram\n  A->>A: hi;properties A: {}',
      'sequenceDiagram;properties A: {}',
      'sequenceDiagram\r  participant A\r  properties A: {"icon": "https://x.invalid/i.png"}',
      'sequenceDiagram\r\n  participant A\r\n  details A: {}',
      'sequenceDiagram\n  loop x\n  A->>A: m\n  end properties A: {"icon": "https://x.invalid/i.png"}',
      'sequenceDiagram\n  loop x\n  A->>A: m\n  end end details A: x',
      'sequenceDiagram\n  A->>B: hi %% properties A: {"icon": "https://x.invalid/i.png"}',
      'sequenceDiagram properties A: {}',
    ]) {
      expect(mermaidSourceIsAllowed(bad), bad).toBe(false);
    }
    // CSS que carga algo, también escondido con escapes.
    for (const bad of [
      'stateDiagram-v2\n  classDef c fill:url(https://x.invalid)',
      'stateDiagram-v2\n  classDef c mask-image:URL(https://x.invalid)',
      'stateDiagram-v2\n  classDef c fill:u\\72l(https://x.invalid)',
      'stateDiagram-v2\n  classDef c mask-image:u\\rl(https://x.invalid/m.png)',
      'flowchart TD\n  A["a\\b"] --> B',
      'classDiagram\n  style A fill:image-set("https://x.invalid" 1x)',
    ]) {
      expect(mermaidSourceIsAllowed(bad), bad).toBe(false);
    }
    expect(mermaidSourceIsAllowed('stateDiagram-v2\n  classDef c fill:#f9f,stroke:#333\n  A --> B')).toBe(true);
  });

  it('solo se dibujan los tipos revisados (architecture y eventmodeling, no)', () => {
    for (const t of ['flowchart-v2', 'sequence', 'classDiagram', 'stateDiagram', 'er', 'gantt', 'pie', 'journey']) expect(MERMAID_TYPES.has(t)).toBe(true);
    for (const t of ['architecture', 'eventmodeling', 'block', 'kanban', 'packet']) expect(MERMAID_TYPES.has(t)).toBe(false);
  });

  it('los iframes con sandbox no pueden pedir nada a la red (páginas y header) y hablan solo por su canal', async () => {
    const { readFileSync } = await import('node:fs');
    for (const name of ['mermaid', 'mermaid-excalidraw']) {
      const html = readFileSync(`public/sandbox/${name}.html`, 'utf8');
      const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
      for (const directive of ["default-src 'none'", "script-src 'self'", 'img-src data:', 'font-src data:', "connect-src 'none'", "base-uri 'none'"]) {
        expect(meta, `${name}: ${directive}`).toContain(directive);
      }
      expect(meta, name).not.toMatch(/https?:|\*|unsafe-eval/);
      // Solo scripts propios.
      for (const src of html.match(/<script[^>]*src="([^"]+)"/g) ?? []) expect(src, name).toMatch(/src="\/(vendor|sandbox)\//);
      expect(html, name).not.toMatch(/<script>(?!\s*<\/script>)/);
    }
    const config = readFileSync('next.config.mjs', 'utf8');
    expect(config).toMatch(/source: '\/sandbox\/:path\*'[\s\S]{0,400}default-src 'none'; script-src 'self'[^"]*img-src data:[^"]*connect-src 'none'[^"]*frame-ancestors 'self'/);
    // Página e iframes hablan solo por el canal que abre cada iframe (con el número del fragmento); nada se manda
    // a "cualquier ventana" ('*') y los iframes no escuchan mensajes de ventanas.
    const frame = readFileSync('lib/sandbox-frame.ts', 'utf8');
    expect(frame).toContain('d?.nonce !== nonce');
    expect(frame).toContain('crypto.getRandomValues');
    expect(frame).toContain("e.origin !== 'null'");
    expect(frame).toContain("frame.setAttribute('sandbox', 'allow-scripts')");
    for (const [name, ready] of [['mermaid-render', 'zs-mermaid-ready'], ['mermaid-excalidraw', 'zs-sandbox-ready']]) {
      const js = readFileSync(`public/sandbox/${name}.js`, 'utf8');
      expect(js, name).toContain('new MessageChannel()');
      expect(js, name).toContain(`window.parent.postMessage({ type: '${ready}', nonce: window.location.hash.slice(1) }, new URL(window.location.href).origin, [channel.port2]);`);
      expect(js, name).not.toMatch(/addEventListener\(\s*'message'/);
      expect(js, name).not.toMatch(/postMessage\([^;]*['"]\*['"]/);
    }
    for (const file of ['components/mermaid.ts', 'lib/sandbox-frame.ts', 'lib/board/mermaid-to-excalidraw-sandbox.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/postMessage\([^;]*['"]\*['"]/);
    }
  });

  it('el tamaño sale del viewBox', () => {
    expect(svgViewBoxSize(SVG(''))).toEqual({ width: 121, height: 80 });
    expect(svgViewBoxSize('<svg viewBox="0 0 0 10">')).toBeNull();
    expect(svgViewBoxSize('<svg>')).toBeNull();
    // Un diagrama gigante (con %%{init}%% o miles de nodos) se achica sin deformarse: no estira la página.
    expect(fitDiagramSize({ width: 121, height: 80 })).toEqual({ width: 121, height: 80 });
    expect(fitDiagramSize({ width: 30_000_000, height: 20_000_000 })).toEqual({ width: MERMAID_MAX_SIDE, height: 2731 });
    expect(fitDiagramSize({ width: 28_092, height: 2_035_157 })).toEqual({ width: 57, height: MERMAID_MAX_SIDE });
    expect(fitDiagramSize({ width: 1, height: 9_000_000 })).toEqual({ width: 1, height: MERMAID_MAX_SIDE });
  });

  it('Markdown: un bloque ```mermaid queda como código escapado dentro de .track-mermaid (el cliente dibuja)', () => {
    const html = renderTrackMarkdown('```mermaid\ngraph TD; A["<img src=x onerror=alert(1)>"]-->B\n```');
    expect(html).toContain('<div class="track-mermaid"><pre class="track-code">');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toMatch(/<img/);
    // Otro lenguaje sigue igual (resaltado, sin el contenedor).
    expect(renderTrackMarkdown('```js\nconst a = 1\n```')).not.toContain('track-mermaid');
  });
});
