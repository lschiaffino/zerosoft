'use client';

/**
 * Board: lo que se suelta sobre la pizarra pasa por el mismo filtro que lo pegado (lib/board-paste.ts). Excalidraw
 * carga solo, sin pasar por onPaste, tres cosas que traen elementos de afuera:
 * - un PNG o SVG con la escena adentro (reemplaza la pizarra), o un .excalidraw;
 * - un .excalidrawlib (entra a la biblioteca de formas, que es de todo el workspace);
 * - formas arrastradas desde una biblioteca (el JSON con el tipo de Excalidraw para bibliotecas, que se insertan).
 *
 * Se escucha el drop en captura, antes que Excalidraw: si trae algo de eso, se frena, se lee, se filtra y se vuelve a
 * soltar en el mismo lugar con lo filtrado. Excalidraw lo carga igual que siempre (mismo reemplazo, misma biblioteca);
 * lo que no cambia (una imagen común, una escena sin nada para sacar) se vuelve a soltar tal cual.
 */

import { useEffect, type RefObject } from 'react';
import { MIME_TYPES, loadSceneOrLibraryFromBlob, serializeAsJSON } from '@excalidraw/excalidraw';
import { cleanLibraryJson, sanitizePastedElements } from '@/lib/board-paste';

/** Los drops que se vuelven a soltar ya filtrados: no se filtran de nuevo. */
const redispatched = new WeakSet<Event>();

const SCENE_TYPES = new Set<string>([MIME_TYPES.png, MIME_TYPES.svg, MIME_TYPES.excalidraw, MIME_TYPES.excalidrawlib, MIME_TYPES.json, '']);

/** Un archivo que puede traer una escena o una biblioteca de Excalidraw (por tipo o por extensión). */
export function mayCarryScene(file: Pick<File, 'type' | 'name'>): boolean {
  return SCENE_TYPES.has(file.type) || /\.(excalidraw|excalidrawlib|json|png|svg)$/i.test(file.name);
}

function baseName(name: string): string {
  return name.replace(/\.[^.]*$/, '') || 'board';
}

/**
 * El archivo soltado, filtrado: una escena (también la de adentro de un PNG o SVG) vuelve como .excalidraw y una
 * biblioteca como .excalidrawlib, sin lo que no entra pegado. Si no hay nada para sacar, o no es una escena (una
 * imagen común, un archivo roto), vuelve el mismo archivo y Excalidraw hace lo de siempre.
 */
export async function cleanDroppedFile(file: File): Promise<File> {
  let ret: Awaited<ReturnType<typeof loadSceneOrLibraryFromBlob>>;
  try {
    ret = await loadSceneOrLibraryFromBlob(file, null, null);
  } catch {
    return file;
  }
  if (ret.type === MIME_TYPES.excalidraw) {
    const elements = ret.data.elements as readonly unknown[];
    const clean = sanitizePastedElements(elements);
    if (clean === elements) return file;
    const json = serializeAsJSON(clean as never, ret.data.appState, ret.data.files, 'local');
    return new File([json], `${baseName(file.name)}.excalidraw`, { type: MIME_TYPES.excalidraw });
  }
  if (ret.type === MIME_TYPES.excalidrawlib) {
    // Excalidraw la devuelve como vino (formato nuevo con libraryItems o viejo con library).
    const json = JSON.stringify(ret.data);
    const clean = cleanLibraryJson(json);
    if (!clean || clean === json) return file;
    return new File([clean], `${baseName(file.name)}.excalidrawlib`, { type: MIME_TYPES.excalidrawlib });
  }
  return file;
}

/** Filtra lo que se suelta sobre el lienzo (dentro de `hostRef`) antes de que lo cargue Excalidraw. */
export function useSanitizedDrops(hostRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onDrop = (event: DragEvent) => {
      if (redispatched.has(event)) return;
      const dt = event.dataTransfer;
      if (!dt) return;
      // Todo se lee ahora: después del evento el navegador ya no deja leer lo soltado.
      const libraryJson = dt.getData(MIME_TYPES.excalidrawlib);
      const files = Array.from(dt.files);
      const first = files[0] as File | undefined;
      const sceneFile = first && mayCarryScene(first) ? first : undefined;
      if (!libraryJson && !sceneFile) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const target = event.target instanceof Element && event.target.isConnected ? event.target : host;
      const { clientX, clientY } = event;
      const text = dt.types.includes('text/plain') ? dt.getData('text/plain') : '';
      void (async () => {
        const next = new DataTransfer();
        if (libraryJson) {
          const clean = cleanLibraryJson(libraryJson);
          if (clean) next.setData(MIME_TYPES.excalidrawlib, clean);
        }
        if (first) next.items.add(sceneFile ? await cleanDroppedFile(sceneFile) : first);
        for (const f of files.slice(1)) next.items.add(f);
        if (text) next.setData('text/plain', text);
        const again = new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX, clientY, dataTransfer: next });
        redispatched.add(again);
        (target.isConnected ? target : host).dispatchEvent(again);
      })();
    };
    host.addEventListener('drop', onDrop, true);
    return () => host.removeEventListener('drop', onDrop, true);
  }, [hostRef]);
}
