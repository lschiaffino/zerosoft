/**
 * Clases en <html> que avisan que un elemento está en pantalla (la barra de selección de Track, el marco de la
 * app, el onboarding). Reemplazan a `body:has(.x)` y `html:has(.x)`: con `:has()` anclado en la
 * raíz, cada nodo que entra o sale del DOM hace que el navegador vuelva a buscar `.x` en la página entera.
 *
 * La pone y la saca el componente dueño del elemento (components/ui/RootClass.tsx). Van en <html> y no en <body>
 * porque <html> ya lleva suppressHydrationWarning (app/[locale]/layout.tsx) y React no pisa su clase al hidratar.
 */
export const ROOT_CLASSES = ['has-app-frame', 'has-wl-page', 'track-bulk-open'] as const;
export type RootClassName = (typeof ROOT_CLASSES)[number];

const holders = new Map<string, number>();

/** Pone la clase mientras alguien la tenga tomada. Devuelve cómo soltarla: la clase sale con el último que suelta. */
export function holdRootClass(name: RootClassName, root: Element = document.documentElement): () => void {
  holders.set(name, (holders.get(name) ?? 0) + 1);
  root.classList.add(name);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (holders.get(name) ?? 1) - 1;
    if (left > 0) {
      holders.set(name, left);
      return;
    }
    holders.delete(name);
    root.classList.remove(name);
  };
}

/** Script inline para el HTML del servidor: la clase está antes del primer paint, sin esperar a React. */
export function rootClassScript(name: RootClassName): string {
  return `document.documentElement.classList.add('${name}')`;
}
