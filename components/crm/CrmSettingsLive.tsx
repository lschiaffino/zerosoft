'use client';

import { useCrmLive } from './useCrmLive';

/**
 * En el layout del CRM: si un admin renombra una propiedad o una opción en
 * Ajustes › Datos, las demás pestañas abiertas toman el nombre nuevo sin
 * recargar. En páginas con una tabla o una ficha en vivo lo trae su propio
 * sondeo; en las demás (reportes, dashboards, ajustes) sondea solo esto.
 */
export default function CrmSettingsLive() {
  useCrmLive({ settings: true });
  return null;
}
