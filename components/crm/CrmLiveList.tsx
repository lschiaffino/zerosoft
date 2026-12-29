'use client';

import { useCrmLive } from './useCrmLive';

/**
 * Para listas que se arman en el servidor (las tablas de leads y tickets, el
 * listado de un objeto propio y la página de una lista): sondea la firma
 * de las filas que hay en pantalla y recarga la página cuando un compañero
 * cambia algo que esta persona ve. No dibuja nada.
 */
export default function CrmLiveList(props: { list: 'leads' | 'tickets'; ids: string[] } | { object: string; ids: string[] } | { crmList: string }) {
  useCrmLive('crmList' in props ? { crmList: props.crmList } : 'object' in props ? { object: props.object, ids: props.ids } : { list: props.list, ids: props.ids });
  return null;
}
