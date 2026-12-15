/**
 * Lines: la primera página de la lista de chats se pide mientras el navegador todavía baja y arranca el JS de la
 * bandeja (un script en línea del layout), no después de hidratar. En un celular eso es lo que más tarda: el pedido
 * de la lista ya no espera al JS. InboxShell usa esa respuesta si su primer pedido es exactamente el mismo; si no
 * (otra vista, filtros guardados que cambian la lista), la ignora y pide como siempre.
 *
 * Mismo pedido, mismo acceso: es el GET /api/groups/chats de siempre, con la cookie de sesión, y el servidor aplica
 * los mismos permisos. Sin escrituras.
 */

/** Chats por página de la lista (lo mismo que PAGE en components/groups/InboxShell.tsx). */
export const LIST_PAGE = 60;
const GLOBAL = '__zsLinesList';

/**
 * La consulta del primer pedido de InboxShell (sin filtros ni búsqueda, en la línea elegida y la carpeta de la URL),
 * en el mismo orden de parámetros. `line`: 'all', el id de una línea o 'g:<grupo>'.
 */
export function firstListQuery(line: string, folder: string): string {
  const p = new URLSearchParams();
  if (line.startsWith('g:') && line.slice(2)) p.set('linegroup', line.slice(2));
  else if (line && line !== 'all') p.set('number', line);
  if (folder) p.set('folder', folder);
  return p.toString();
}

export function listUrl(query: string, limit = LIST_PAGE): string {
  return `/api/groups/chats?${query}&cursor=&limit=${limit}`;
}

/**
 * El script en línea del layout. `line` es la línea con la que arranca InboxShell (ya validada en el servidor contra
 * las líneas que ve quien mira). Con ?list= (una lista guardada) o ?q= no pide nada: su primer pedido es otro.
 */
export function listPrefetchScript(line: string): string {
  const l = JSON.stringify(line).replace(/</g, '\\u003c');
  return (
    `try{var s=new URLSearchParams(location.search);if(!s.get('list')&&!s.get('q')&&window.fetch){` +
    `var L=${l},p=new URLSearchParams();` +
    `if(L.indexOf('g:')===0&&L.length>2)p.set('linegroup',L.slice(2));else if(L&&L!=='all')p.set('number',L);` +
    `var f=s.get('folder');if(f)p.set('folder',f);` +
    `var u='/api/groups/chats?'+p.toString()+'&cursor=&limit=${LIST_PAGE}';` +
    `var x={url:u,res:fetch(u,{credentials:'same-origin'})};window.${GLOBAL}=x;` +
    // Nadie la tomó (otra vista que se armó distinto): se suelta, para no dejar el pedido abierto a medio leer.
    `setTimeout(function(){if(window.${GLOBAL}===x){window.${GLOBAL}=undefined;x.res.then(function(r){r.body&&r.body.cancel()}).catch(function(){})}},15000)}}catch(e){}`
  );
}

/** La respuesta pedida por el script para `url`, una sola vez (después, la lista pide como siempre). */
export function takeListPrefetch(url: string): Promise<Response> | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, { url: string; res: Promise<Response> } | undefined>;
  const pre = w[GLOBAL];
  if (!pre) return null;
  w[GLOBAL] = undefined;
  if (pre.url === url) return pre.res;
  releaseListPrefetch(pre.res);
  return null;
}

/**
 * Una respuesta pedida antes que al final no se usa: se cancela su cuerpo. Un fetch sin leer queda abierto (el
 * navegador no termina de bajarlo) y ocupa la conexión.
 */
export function releaseListPrefetch(res: Promise<Response>): void {
  void res.then((r) => r.body?.cancel()).catch(() => null);
}
