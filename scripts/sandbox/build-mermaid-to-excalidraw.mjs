// Arma public/vendor/mermaid-to-excalidraw.js (el conversor de Mermaid a formas de Excalidraw para el iframe con
// sandbox de Board, public/sandbox/mermaid-excalidraw.html) desde node_modules, con esbuild. Lo llama next.config.mjs
// antes de dev y build. No va en el repo: se arma de nuevo solo si falta o si cambió la versión del conversor o
// esta entrada (la primera línea lleva esa marca). Se escribe aparte y se renombra: un servidor que lo está
// sirviendo nunca lee uno a medias.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** La marca del archivo armado: versión del conversor y de lo que se arma. */
export function bundleStamp(root) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'node_modules/@excalidraw/mermaid-to-excalidraw/package.json'), 'utf8'));
  const hash = createHash('sha256');
  for (const f of ['mermaid-to-excalidraw.entry.mjs', 'mermaid-global.mjs', 'build-mermaid-to-excalidraw.mjs']) hash.update(readFileSync(path.join(HERE, f)));
  return `/* zs-mermaid-to-excalidraw ${pkg.version} ${hash.digest('hex').slice(0, 16)} */`;
}

/**
 * Deja armado `out` (por defecto, public/vendor/mermaid-to-excalidraw.js en `root`). Devuelve 'built' si lo armó,
 * 'fresh' si ya estaba al día.
 */
export async function ensureMermaidToExcalidrawBundle(root, out = path.join(root, 'public/vendor/mermaid-to-excalidraw.js')) {
  const stamp = bundleStamp(root);
  if (existsSync(out) && readFileSync(out, 'utf8').slice(0, stamp.length) === stamp) return 'fresh';
  const { build } = await import('esbuild');
  const result = await build({
    entryPoints: [path.join(HERE, 'mermaid-to-excalidraw.entry.mjs')],
    absWorkingDir: root,
    nodePaths: [path.join(root, 'node_modules')],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
    alias: { mermaid: path.join(HERE, 'mermaid-global.mjs') },
  });
  mkdirSync(path.dirname(out), { recursive: true });
  const tmp = `${out}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${stamp}\n${result.outputFiles[0].text}`);
    renameSync(tmp, out);
  } finally {
    rmSync(tmp, { force: true });
  }
  return 'built';
}
