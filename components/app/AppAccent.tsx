'use client';

import { usePathname } from '@/i18n/navigation';
import { PRODUCT_CONFIG } from '@/lib/products';
import { appButtonColors, type ButtonTone } from '@/lib/app-accent';
import { appProductFromPath, productKeyOf } from './sidebar-nav';

/**
 * Dentro de una app, los botones primarios (.btn-primary) toman el color de
 * esa app (styles/ui.css lee --app-btn, --app-btn-on, --app-btn-hover y
 * --app-btn-active). El tono cambia con el tema: el bloque oscuro sigue el mismo
 * patrón que styles/themes/dark.css (preferencia del sistema y data-theme). En
 * Inicio, Ajustes y el asistente no hay app: quedan en tinta. Va como <style>
 * para que salga en el HTML del servidor y no haya un salto de color al hidratar.
 *
 * Siempre es el mismo nodo (un <style>, vacío fuera de una app) y con
 * suppressHydrationWarning: es el primer hijo de .app-frame, fuera de todo
 * Suspense, y un desajuste acá (null en un lado, <style> en el otro) hace que
 * React tire y rehaga la página entera (#418 en la raíz, hiring-looks en CI).
 * Con el mismo tipo de nodo en los dos lados, una diferencia de ruta solo cambia
 * el texto del estilo, que React deja pasar sin rendirse.
 */
const vars = (t: ButtonTone) => `--app-btn:${t.bg};--app-btn-on:${t.on};--app-btn-hover:${t.hover};--app-btn-active:${t.active}`;

function accentCss(light: ButtonTone, darkTone: ButtonTone): string {
  const dark = vars(darkTone);
  return (
    `.app-frame{${vars(light)}}` +
    `@media (prefers-color-scheme: dark){:root:not([data-theme='light']) .app-frame{${dark}}}` +
    `:root[data-theme='dark'] .app-frame{${dark}}`
  );
}

export default function AppAccent() {
  const key = productKeyOf(appProductFromPath(usePathname()));
  const colors = key ? appButtonColors(PRODUCT_CONFIG[key]?.color) : null;
  return (
    <style data-app-accent="" suppressHydrationWarning>
      {colors ? accentCss(colors.light, colors.dark) : ''}
    </style>
  );
}
