#!/usr/bin/env node
/**
 * Arreglo de React que Next 15 todavía no trae: el #418 (hidratación) suelto de hiring-looks y otros.
 *
 * Next 15.5 (hasta 15.5.31) usa su propia copia de React para el App Router
 * (next/dist/compiled/react-dom, 19.2.0-canary-0bdb9206-20250818), no la de node_modules/react-dom.
 * Esa copia tiene un bug al hidratar: si un elemento del HTML (p. ej. div.app-frame) tiene entre sus
 * hijos un elemento lazy de Flight que todavía no llegó (el chunk de un componente cliente sin cargar o
 * una fila del payload RSC que viene después), React suspende en ese div ya tomado del servidor y, al
 * reintentarlo (replaySuspendedUnitOfWork), lo vuelve a buscar desde el cursor que ya estaba adentro
 * del div (en su primer hijo): no coincide, tira #418 y rehace todo lo que está arriba del primer
 * Suspense. Con .app-frame, que está fuera de todo Suspense, se rinde en la raíz y rehace body y head.
 * Depende de si el chunk llegó a tiempo: por eso es intermitente y el HTML del servidor es igual.
 *
 * React 19.3 lo arregla en replayBeginWork: al reintentar un host que es el padre de hidratación,
 * vuelve el cursor al nodo del propio host. Acá se agrega esa misma línea a las copias de Next. Lo
 * llaman next.config.mjs (antes de dev y build) y vitest.config.mts; si el archivo ya lo tiene (o una
 * versión de Next que ya lo trae), no toca nada. tests/unit/react-hydration-replay.test.ts lo prueba.
 * Cuando Next traiga un React con el arreglo, el patrón deja de aparecer y esto no hace nada.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MARKER = '/* zerosoft: hydration replay fix (React 19.3) */';

// `case 5: resetHooksOnUnwind(x); default:` de replayBeginWork / replaySuspendedUnitOfWork.
const PATTERN = /(case 5:\s*resetHooksOnUnwind\((\w+)\);)(\s*default:)/g;

/** El texto con el arreglo aplicado, o null si no hace falta (ya lo tiene o no es esa versión). */
export function patchSource(src) {
  if (src.includes(MARKER)) return null;
  // React 19.3 ya trae el arreglo (y entonces el case 5 tiene más líneas y no coincide).
  const matches = [...src.matchAll(PATTERN)];
  if (matches.length !== 1) return null;
  if (!/function popToNextHostParent\(/.test(src) || !/\bnextHydratableInstance\b/.test(src)) return null;
  return src.replace(
    PATTERN,
    (_, head, v, tail) =>
      `${head} ${MARKER} var zsReplayed = ${v};` +
      ` zsReplayed === hydrationParentFiber && (isHydrating ? (popToNextHostParent(zsReplayed), 5 === zsReplayed.tag && null != zsReplayed.stateNode && (nextHydratableInstance = zsReplayed.stateNode)) : (popToNextHostParent(zsReplayed), (isHydrating = !0)));` +
      tail,
  );
}

/** Aplica el arreglo a las copias de react-dom de Next. Devuelve los archivos que cambió. */
export function patchReactHydrationReplay(base = root) {
  const changed = [];
  for (const channel of ['react-dom', 'react-dom-experimental']) {
    const dir = path.join(base, 'node_modules', 'next', 'dist', 'compiled', channel, 'cjs');
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.js') || name.includes('server')) continue;
      const file = path.join(dir, name);
      const src = fs.readFileSync(file, 'utf8');
      const next = patchSource(src);
      if (next === null) continue;
      // Aparte y renombrado: un next dev que lo está leyendo nunca ve una copia a medias.
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(tmp, next);
        fs.renameSync(tmp, file);
        changed.push(path.relative(base, file));
      } catch (err) {
        // node_modules de solo lectura (la imagen Docker ya lo trae del build): no frena el arranque.
        console.warn(`[patch-react-hydration-replay] ${path.relative(base, file)}: ${err.message}`);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  return changed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const changed = patchReactHydrationReplay();
  console.log(changed.length ? `patched: ${changed.join(', ')}` : 'nothing to patch');
}
