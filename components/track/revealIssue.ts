/**
 * Muestra un issue recién creado en la lista o el tablero: lo trae a la vista
 * (sin saltos si ya se ve) y lo marca un momento. Espera a que la fila esté
 * dibujada (hasta ~600 ms). Si se creó desde la fila "+ Nuevo issue" y el
 * orden de la vista lo puso fuera de la pantalla, no se mueve la lista (se
 * seguiría escribiendo a ciegas) y se llama a `onOffscreen` para avisar.
 * Si la fila no aparece (grupo plegado o en una página sin cargar), no hace nada.
 */
export function revealIssue(id: string, onOffscreen?: () => void): void {
  if (typeof document === 'undefined') return;
  const started = performance.now();
  const tick = () => {
    const el = document.querySelector<HTMLElement>(`[data-issue-key="${CSS.escape(id)}"]`);
    if (!el) {
      if (performance.now() - started < 600) requestAnimationFrame(tick);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.height === 0) return;
    const visible = rect.top >= 0 && rect.bottom <= window.innerHeight;
    if (!visible) {
      if (document.activeElement?.closest('.track-quick-add')) {
        onOffscreen?.();
      } else {
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      }
    }
    el.classList.remove('is-new');
    // Reinicia la animación si se crean dos seguidos.
    void el.offsetWidth;
    el.classList.add('is-new');
    window.setTimeout(() => el.classList.remove('is-new'), 1600);
  };
  requestAnimationFrame(tick);
}
