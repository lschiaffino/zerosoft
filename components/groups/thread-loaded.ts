'use client';

import type { ComponentType } from 'react';
import type { ThreadProps } from './ChatThread';

/**
 * El componente del chat (ChatThread) una vez que su código está en la página: lo anota el propio módulo al cargarse
 * (la página de un chat lo trae con ella) o la carga diferida de ClientChat. Así no se vuelve a bajar lo que ya está.
 */
let loaded: ComponentType<ThreadProps> | null = null;

export function setLoadedThread(c: ComponentType<ThreadProps>): void {
  loaded = c;
}

export function loadedThread(): ComponentType<ThreadProps> | null {
  return loaded;
}
