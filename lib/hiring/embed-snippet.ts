/**
 * Hiring: el snippet de la lista de puestos para embeber (lib/hiring/embed.ts).
 * Sin dependencias de servidor: lo usa Ajustes en el cliente.
 */

/** URL del script, a partir de la URL de la página de empleos (reescrita a la ruta pública en next.config.mjs). */
export function embedScriptUrl(careersUrl: string): string {
  return `${careersUrl.replace(/\/+$/, '')}/embed.js`;
}

/** Lo que se pega en el sitio: dónde va la lista y el script que la dibuja. */
export function embedSnippet(careersUrl: string): string {
  return `<div id="zerosoft-jobs"></div>\n<script src="${embedScriptUrl(careersUrl)}" async></script>`;
}
