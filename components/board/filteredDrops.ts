/**
 * Board: los drops que el filtro de lo soltado (boardDropFilter.ts) vuelve a soltar ya filtrados. Aparte y sin
 * Excalidraw: quien escucha drops antes que Excalidraw (las tarjetas de archivos de BoardCanvasTools) lo consulta para
 * dejarlos pasar (el original ya lo vio y lo dejó), sin cargar Excalidraw.
 */

const filtered = new WeakSet<Event>();

export function markFilteredDrop(event: Event): void {
  filtered.add(event);
}

export function isFilteredDrop(event: Event): boolean {
  return filtered.has(event);
}
