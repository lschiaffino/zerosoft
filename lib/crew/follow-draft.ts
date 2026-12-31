import { LIMITS } from './types';

/**
 * Crew: el texto del seguimiento que estás escribiendo queda en este navegador hasta que lo mandás, como las notas del
 * diff (`crew-notes:<id>:<ronda>`). Salir de la tarea (J/K, N, la lista, recargar) ya no lo tira. Va atado a la ronda:
 * cuando sale un seguimiento (desde esta pestaña o desde otra) la ronda cambia y el borrador viejo no vuelve.
 * Nada en la base.
 */

export const followDraftKey = (taskId: string, round: number) => `crew-follow:${taskId}:${round}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage, o null si no hay (servidor) o si el navegador lo bloquea (leerlo puede tirar SecurityError). */
function local(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Lo guardado, o '' si no hay nada, si no se puede leer o si no es texto. Nunca más largo que un pedido. */
export function readFollowDraft(key: string, store: Store | null = local()): string {
  try {
    const raw = store?.getItem(key);
    return typeof raw === 'string' ? raw.slice(0, LIMITS.prompt) : '';
  } catch {
    return '';
  }
}

/** Guarda lo escrito; solo espacios o vacío borra la clave. Sin almacenamiento (ventana privada) no hace nada. */
export function writeFollowDraft(key: string, text: string, store: Store | null = local()): void {
  try {
    if (!store) return;
    if (text.trim()) store.setItem(key, text.slice(0, LIMITS.prompt));
    else store.removeItem(key);
  } catch {
    // Lleno o bloqueado: el texto sigue en la página mientras esté abierta.
  }
}
