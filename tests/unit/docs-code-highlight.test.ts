import { describe, expect, it } from 'vitest';
import { CODE_HIGHLIGHT_MAX, codeLanguageKey, highlightCodeHtml, tokenizeCode } from '@/lib/docs-code-highlight';

/** Tokens como "tipo:texto", para leer el test de un vistazo. */
const toks = (text: string, lang?: string) => tokenizeCode(text, lang).map((t) => `${t.type}:${text.slice(t.start, t.end)}`);

describe('Docs: colores de sintaxis en bloques de código', () => {
  it('reconoce el lenguaje como lo escribe la persona', () => {
    expect(codeLanguageKey('TypeScript')).toBe('javascript');
    expect(codeLanguageKey(' c++ ')).toBe('c');
    expect(codeLanguageKey('C#')).toBe('csharp');
    expect(codeLanguageKey('Bash')).toBe('shell');
    expect(codeLanguageKey('YAML')).toBe('yaml');
    expect(codeLanguageKey('klingon')).toBeNull();
    expect(codeLanguageKey('')).toBeNull();
    expect(codeLanguageKey(undefined)).toBeNull();
  });

  it('JavaScript y TypeScript: palabras clave, textos, números, comentarios y decoradores', () => {
    expect(toks('const a = 1; // hi\nreturn `t ${x}` + "s" + null;\n@dec class A {}', 'TypeScript')).toEqual([
      'keyword:const',
      'number:1',
      'comment:// hi',
      'keyword:return',
      'string:`t ${x}`',
      'string:"s"',
      'literal:null',
      'meta:@dec',
      'keyword:class',
    ]);
  });

  it('un comentario o un texto no se colorean por dentro', () => {
    expect(toks('// const x = 1 "y"', 'js')).toEqual(['comment:// const x = 1 "y"']);
    expect(toks('"if (a) // no"', 'js')).toEqual(['string:"if (a) // no"']);
    expect(toks('/* a\n b */ let', 'js')).toEqual(['comment:/* a\n b */', 'keyword:let']);
  });

  it('un texto sin cerrar termina en el fin de línea; el escape no lo corta', () => {
    expect(toks('"abc\nconst', 'js')).toEqual(['string:"abc', 'keyword:const']);
    expect(toks('"a\\"b" x', 'js')).toEqual(['string:"a\\"b"']);
  });

  it('un número pegado a un nombre no es un número', () => {
    expect(toks('h1 = x2 + 3', 'js')).toEqual(['number:3']);
    expect(toks('0x1F 3.5e3 1_000', 'python')).toEqual(['number:0x1F', 'number:3.5e3', 'number:1_000']);
  });

  it('Python: # comenta, triple comilla y decoradores', () => {
    expect(toks('def f():\n    """doc\nmás"""\n    return None  # c\n@app.route("/")', 'Python')).toEqual([
      'keyword:def',
      'string:"""doc\nmás"""',
      'keyword:return',
      'literal:None',
      'comment:# c',
      'meta:@app.route',
      'string:"/"',
    ]);
  });

  it('SQL: palabras clave en cualquier caja y comentarios con --', () => {
    expect(toks("select id FROM users -- todos\nWHERE name = 'x'", 'SQL')).toEqual([
      'keyword:select',
      'keyword:FROM',
      'comment:-- todos',
      'keyword:WHERE',
      "string:'x'",
    ]);
  });

  it('JSON: claves distintas de los valores', () => {
    expect(toks('{ "a": 1, "b": [true, null, "x"] }', 'JSON')).toEqual(['key:"a"', 'number:1', 'key:"b"', 'literal:true', 'literal:null', 'string:"x"']);
  });

  it('HTML: etiquetas, atributos, valores y comentarios', () => {
    expect(toks('<a href="/x" hidden><!-- c --></a>', 'HTML')).toEqual(['tag:<a', 'attr:href', 'string:"/x"', 'attr:hidden', 'tag:>', 'comment:<!-- c -->', 'tag:</a', 'tag:>']);
  });

  it('CSS: propiedades dentro del bloque, no los selectores', () => {
    expect(toks('a:hover { color: #fff; margin: 0 4px }', 'CSS')).toEqual(['key:color', 'number:#fff', 'key:margin', 'number:0', 'number:4px']);
  });

  it('Shell y YAML: # comenta solo después de un espacio; YAML marca las claves', () => {
    expect(toks('echo "a#b" # fin\ncurl x#y', 'Bash')).toEqual(['keyword:echo', 'string:"a#b"', 'comment:# fin']);
    expect(toks('name: x\nitems:\n  - id: 3 # c', 'YAML')).toEqual(['key:name', 'key:items', 'key:id', 'number:3', 'comment:# c']);
  });

  it('Diff: líneas agregadas y quitadas', () => {
    expect(toks('@@ -1 +1 @@\n-old\n+new\n same', 'Diff')).toEqual(['keyword:@@ -1 +1 @@', 'tag:-old', 'string:+new']);
  });

  it('C y Rust: directivas, y la comilla simple de Rust no abre un texto', () => {
    expect(toks("#include <x.h>\nchar c = 'a';", 'C')).toEqual(['meta:#include', 'keyword:char', "string:'a'"]);
    expect(toks("let x: &'static str = \"a\";", 'Rust')).toEqual(['keyword:let', 'keyword:static', 'string:"a"']);
  });

  it('sin lenguaje adivina por la forma; texto plano, Markdown y Mermaid quedan sin color', () => {
    expect(toks('{"n": 2}')).toEqual(['key:"n"', 'number:2']);
    expect(toks('<p>hola</p>')).toEqual(['tag:<p', 'tag:>', 'tag:</p', 'tag:>']);
    expect(toks('const x = 1')).toEqual(['keyword:const', 'number:1']);
    expect(toks('const x = 1', 'un lenguaje que no existe')).toEqual(['keyword:const', 'number:1']);
    expect(toks('const x = 1', 'Plain text')).toEqual([]);
    expect(toks('# const x = 1', 'Markdown')).toEqual([]);
    expect(toks('graph TD; A-->B', 'Mermaid')).toEqual([]);
  });

  it('los tokens van en orden, sin superponerse y dentro del texto', () => {
    const text = 'function f(a) { return "x" + 1; } // fin\n/* b */ const y = `z`;';
    const list = tokenizeCode(text, 'js');
    let at = 0;
    for (const t of list) {
      expect(t.start).toBeGreaterThanOrEqual(at);
      expect(t.end).toBeGreaterThan(t.start);
      expect(t.end).toBeLessThanOrEqual(text.length);
      at = t.end;
    }
  });

  it('un bloque enorme o vacío no se colorea', () => {
    expect(tokenizeCode('', 'js')).toEqual([]);
    expect(tokenizeCode('const a = 1;\n'.repeat(CODE_HIGHLIGHT_MAX / 10), 'js')).toEqual([]);
  });

  it('el HTML de lectura escapa el código y envuelve cada token', () => {
    expect(highlightCodeHtml('if (a < b) return "<b>";', 'js')).toBe(
      '<span class="tok-keyword">if</span> (a &lt; b) <span class="tok-keyword">return</span> <span class="tok-string">&quot;&lt;b&gt;&quot;</span>;',
    );
    expect(highlightCodeHtml('<script>alert(1)</script>', 'Plain text')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(highlightCodeHtml('<img src=x onerror=alert(1)>', 'HTML')).not.toMatch(/<img/);
  });
});
