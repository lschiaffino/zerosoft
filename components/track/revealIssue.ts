/**
 * Muestra un issue recién creado en la lista o el tablero: lo trae a la vista
 * (sin saltos si ya se ve) y lo marca un momento. Si se creó desde la fila
 * "+ Nuevo issue" y el orden de la vista lo puso fuera de la pantalla, no se
 * mueve la lista (se seguiría escribiendo a ciegas): devuelve false para que
 * la vista avise dónde quedó.
 */
export function revealIssue(id: string): boolean {
  if (typeof document === 'undefined') return true;
  const el = document.querySelector<HTMLElement>(`[data-issue-key="${CSS.escape(id)}"]`);
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  const visible = rect.bottom > 0 && rect.top < window.innerHeight;
  const typing = Boolean(document.activeElement?.closest('.track-quick-add'));
  if (!visible && typing) return false;
  if (!visible) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }
  el.classList.remove('is-new');
  // Reinicia la animación si se crean dos seguidos en la misma fila.
  void el.offsetWidth;
  el.classList.add('is-new');
  window.setTimeout(() => el.classList.remove('is-new'), 1600);
  return true;
}
