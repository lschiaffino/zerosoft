/**
 * "Copiar link al chat", como Front y Missive: la dirección de un chat de
 * Lines o de Inbox, con el idioma de la pantalla. Quien lo abre necesita
 * acceso al chat (el servidor lo controla igual que al entrar por la lista).
 */

/** Lo que va antes de /app en la dirección actual (el idioma, si lo hay). */
function base(pathname: string, origin: string): string {
  const i = pathname.indexOf('/app/');
  return `${origin}${i > 0 ? pathname.slice(0, i) : ''}`;
}

export function linesChatUrl(id: string, loc: { pathname: string; origin: string } = window.location): string {
  return `${base(loc.pathname, loc.origin)}/app/lines/inbox/${encodeURIComponent(id)}`;
}

export function inboxThreadUrl(id: string, loc: { pathname: string; origin: string } = window.location): string {
  return `${base(loc.pathname, loc.origin)}/app/inbox?t=${encodeURIComponent(id)}`;
}
