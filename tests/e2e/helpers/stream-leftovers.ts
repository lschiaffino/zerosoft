import type { BrowserContext, Page } from '@playwright/test';

/**
 * Copias ocultas del streaming de React (`<body> > <div hidden id="S:n">`) que duplican elementos por un rato y
 * rompen locators estrictos (crm-app-cards #2084, crm-timeline-sticky-head, wa-message-info en #2036,
 * lines-row-time-contrast en #2087).
 *
 * Qué pasa (React 19.2+, react-dom-server y react-dom-client que trae Next 15.5):
 * 1. El servidor manda el esqueleto de loading.tsx con un `<template id="B:n">` y, cuando termina, el contenido en
 *    `<div hidden id="S:n">` más `$RC("B:n","S:n")`. Desde React 19.2 `$RC` no lo revela en el acto: lo encola en
 *    `$RB` y `$RV` lo pasa a su lugar en el próximo frame, o hasta 300 ms después del reveal anterior (y hasta los
 *    2,3 s de la navegación).
 * 2. Si mientras tanto el boundary, todavía deshidratado y pendiente (`$?` o `$~`), recibe una actualización (un
 *    contexto o una prop que cambia arriba), React no puede hidratarlo y lo arma en el cliente
 *    (`retrySuspenseComponentWithoutHydrating`): saca el esqueleto y el template, y pone su copia con el RSC.
 * 3. El `S:n` del servidor sigue en el body, oculto, hasta que corre `$RV`, que lo saca. En esa ventana hay dos
 *    copias del mismo contenido: la visible y la oculta.
 *
 * No hay nada roto para quien usa la app (la copia está oculta y se va sola), pero un locator estricto cuenta dos.
 * Esto hace en el acto lo mismo que hará `$RV`: cuando un template encolado en `$RB` ya no está en el documento,
 * su segmento se saca. Un segmento cuyo template sigue en su lugar no se toca (React lo revela como siempre).
 *
 *   test.beforeEach(async ({ page }) => dropStreamLeftovers(page));
 */
export async function dropStreamLeftovers(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(watchStreamLeftovers);
}

/** Corre en la página, antes que sus scripts (sin nada de afuera: Playwright la manda serializada). */
export function watchStreamLeftovers(w: Window = window): void {
  const g = w as unknown as { $RB?: Node[]; __zsStreamLeftovers?: boolean };
  if (g.__zsStreamLeftovers) return;
  g.__zsStreamLeftovers = true;
  const sweep = () => {
    const queued = g.$RB;
    if (!queued || !queued.length) return;
    // $RB: [template B:n, segmento S:n, ...] en pares, como lo arma $RC.
    for (let i = 0; i + 1 < queued.length; i += 2) {
      const boundary = queued[i];
      const segment = queued[i + 1];
      if (!boundary.isConnected && segment.isConnected) segment.parentNode?.removeChild(segment);
    }
  };
  new w.MutationObserver(sweep).observe(w.document, { childList: true, subtree: true });
}
