'use client';

/**
 * Board: lo que se suelta sobre la pizarra pasa por el mismo filtro que lo pegado (lib/board-paste.ts). Excalidraw
 * carga solo, sin pasar por onPaste, tres cosas que traen elementos de afuera:
 * - una escena: la de adentro de un PNG o SVG, o cualquier archivo que no sea imagen y se lea como escena (reemplaza
 *   la pizarra);
 * - una biblioteca en un archivo (entra a la biblioteca de formas, que es de todo el workspace);
 * - formas arrastradas desde una biblioteca (el JSON con el tipo de Excalidraw para bibliotecas, que se insertan).
 *
 * Se escucha el drop en captura, antes que Excalidraw: todo drop con un archivo o con formas se frena, se lee como lo
 * leería Excalidraw, se filtra y se vuelve a soltar en el mismo lugar. Excalidraw lo carga igual que siempre (mismo
 * reemplazo, misma biblioteca); lo que no cambia (una imagen común, una escena sin nada para sacar) se vuelve a soltar
 * tal cual. El "Abrir" de la pizarra (ExcalidrawCanvas) usa este mismo filtro y la misma forma de entregarle el archivo
 * a Excalidraw (dropFilteredFile); el de Excalidraw está apagado.
 */

import { useEffect, type RefObject } from 'react';
import { MIME_TYPES, loadSceneOrLibraryFromBlob, serializeAsJSON } from '@excalidraw/excalidraw';
import { cleanLibraryJson, sanitizePastedElements } from '@/lib/board-paste';
import { isFilteredDrop, markFilteredDrop } from './filteredDrops';

/** Las imágenes que Excalidraw inserta como imagen (isSupportedImageFile); entre ellas, solo PNG y SVG traen escena. */
const IMAGE_TYPES = new Set<string>(['image/svg+xml', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/x-icon', 'image/avif', 'image/jfif']);

/** PNG, JPEG o GIF por los primeros bytes, exactamente como los mira Excalidraw (getActualMimeTypeFromImage), o null. */
async function sniffImage(file: Blob): Promise<string | null> {
  const head = [...new Uint8Array(await file.slice(0, 8).arrayBuffer())];
  const starts = (sig: number[]) => sig.every((b, i) => head[i] === b);
  if (head.length === 8 && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return MIME_TYPES.png;
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  // Solo GIF89a: un "GIF87a" no cambia el tipo para Excalidraw (un SVG que empieza así se sigue leyendo como SVG).
  if (starts([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])) return 'image/gif';
  return null;
}

/**
 * El tipo con el que Excalidraw va a tratar el archivo (su normalizeFile): sin tipo, por la extensión o por los
 * primeros bytes; una imagen, por los primeros bytes (un PNG llamado .jpg es un PNG). Lo que decide Excalidraw es el
 * contenido, no el nombre: el filtro tiene que mirar igual.
 */
export async function excalidrawFileType(file: File): Promise<string> {
  if (!file.type) {
    if (file.name.endsWith('.excalidrawlib')) return MIME_TYPES.excalidrawlib;
    if (file.name.endsWith('.excalidraw')) return MIME_TYPES.excalidraw;
    return (await sniffImage(file)) ?? '';
  }
  if (IMAGE_TYPES.has(file.type)) return (await sniffImage(file)) ?? file.type;
  return file.type;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]*$/, '') || 'board';
}

/**
 * El archivo soltado, filtrado. Excalidraw carga una escena (o una biblioteca) de un PNG o SVG con la escena adentro
 * y de cualquier archivo que no sea imagen y se lea como escena (un .excalidraw, un .json, un .txt…): acá se lee
 * igual, con el mismo tipo que le daría Excalidraw. Una escena vuelve como .excalidraw y una biblioteca como
 * .excalidrawlib, sin lo que no entra pegado. Si no hay nada para sacar, o no es una escena (una imagen común, un
 * archivo roto), vuelve el mismo archivo y Excalidraw hace lo de siempre. Si se leyó pero no se pudo filtrar, null:
 * no se suelta.
 */
export async function cleanDroppedFile(file: File): Promise<File | null> {
  return (await cleanFileForBoard(file)).file;
}

/** Qué era el archivo: una escena, una biblioteca u otra cosa (una imagen común, un archivo que no se lee). */
export type BoardFileKind = 'scene' | 'library' | 'other';

/** Lo mismo que cleanDroppedFile, diciendo además qué era (el menú Abrir solo acepta escenas y bibliotecas). */
export async function cleanFileForBoard(file: File): Promise<{ file: File | null; kind: BoardFileKind }> {
  const type = await excalidrawFileType(file);
  // Las demás imágenes se insertan como imagen: no traen escena.
  if (IMAGE_TYPES.has(type) && type !== MIME_TYPES.png && type !== MIME_TYPES.svg) return { file, kind: 'other' };
  const typed = type === file.type ? file : new File([file], file.name, { type });
  let ret: Awaited<ReturnType<typeof loadSceneOrLibraryFromBlob>>;
  try {
    ret = await loadSceneOrLibraryFromBlob(typed, null, null);
  } catch {
    return { file, kind: 'other' };
  }
  // Ya se leyó como escena o biblioteca: si algo falla de acá en adelante, no se suelta nada (nunca el original).
  try {
    if (ret.type === MIME_TYPES.excalidraw) {
      const elements = ret.data.elements as readonly unknown[];
      const clean = sanitizePastedElements(elements);
      if (clean === elements) return { file, kind: 'scene' };
      const json = serializeAsJSON(clean as never, ret.data.appState, ret.data.files, 'local');
      return { file: new File([json], `${baseName(file.name)}.excalidraw`, { type: MIME_TYPES.excalidraw }), kind: 'scene' };
    }
    if (ret.type === MIME_TYPES.excalidrawlib) {
      // Excalidraw la devuelve como vino (formato nuevo con libraryItems o viejo con library).
      const json = JSON.stringify(ret.data);
      const clean = cleanLibraryJson(json);
      if (clean === json) return { file, kind: 'library' };
      return { file: clean ? new File([clean], `${baseName(file.name)}.excalidrawlib`, { type: MIME_TYPES.excalidrawlib }) : null, kind: 'library' };
    }
  } catch {
    return { file: null, kind: 'other' };
  }
  return { file: null, kind: 'other' };
}

/**
 * Suelta en `target` (el lienzo de Excalidraw) un archivo que ya pasó por el filtro, en el punto dado: Excalidraw lo
 * carga como un drop cualquiera (escena: reemplaza; biblioteca: la suma). Lo usan el filtro de drops y el menú Abrir.
 * Devuelve false si el navegador no pasa los datos en un drop armado (entonces no se suelta nada).
 */
export function dropFilteredFile(target: Element, data: DataTransfer, clientX: number, clientY: number): boolean {
  const event = new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, clientX, clientY, dataTransfer: data });
  if (event.dataTransfer !== data) return false;
  markFilteredDrop(event);
  target.dispatchEvent(event);
  return true;
}

/** Filtra lo que se suelta sobre el lienzo (dentro de `hostRef`) antes de que lo cargue Excalidraw. */
export function useSanitizedDrops(hostRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onDrop = (event: DragEvent) => {
      // Los que ya se filtraron (los que suelta este mismo hook) siguen de largo.
      if (isFilteredDrop(event)) return;
      const dt = event.dataTransfer;
      if (!dt) return;
      // Todo se lee ahora: después del evento el navegador ya no deja leer lo soltado.
      const libraryJson = dt.getData(MIME_TYPES.excalidrawlib);
      const files = Array.from(dt.files);
      // Cualquier archivo: Excalidraw decide por el contenido (un .txt o un PNG llamado .jpg pueden traer una escena).
      const first = files[0] as File | undefined;
      if (!libraryJson && !first) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const target = event.target instanceof Element ? event.target : null;
      const { clientX, clientY } = event;
      const text = dt.types.includes('text/plain') ? dt.getData('text/plain') : '';
      void (async () => {
        const next = new DataTransfer();
        if (libraryJson) {
          const clean = cleanLibraryJson(libraryJson);
          if (clean) next.setData(MIME_TYPES.excalidrawlib, clean);
        }
        // Si algo falla al leerlo o filtrarlo, no se suelta (Excalidraw solo mira el primero; los demás no cuentan).
        const cleanFile = first ? await cleanDroppedFile(first).catch(() => null) : null;
        if (cleanFile) {
          next.items.add(cleanFile);
          for (const f of files.slice(1)) next.items.add(f);
        }
        if (text) next.setData('text/plain', text);
        if (!next.types.length) return;
        // Si el elemento de abajo ya no está (Excalidraw redibujó), al contenedor de Excalidraw, que es quien lo maneja.
        // Un navegador que no pasa los datos en un drop armado: no se suelta nada (nunca lo que vino sin filtrar).
        const into = target?.isConnected ? target : host.querySelector('.excalidraw-container');
        if (into) dropFilteredFile(into, next, clientX, clientY);
      })();
    };
    host.addEventListener('drop', onDrop, true);
    return () => host.removeEventListener('drop', onDrop, true);
  }, [hostRef]);
}
