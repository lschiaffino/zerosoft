'use client';

import { useCrmLive } from './useCrmLive';

/**
 * En Ajustes › Datos: si otro admin cambia el formulario de alta, una vista
 * previa, los permisos de campos, una etiqueta de asociación, los tags o el
 * cambio automático de etapa, esta pestaña los toma sin recargar (la página
 * vuelve a pedirse y cada panel toma lo nuevo con useSyncedState). Sondea cada
 * CRM_SETTINGS_INTERVAL_MS; su respuesta trae también los nombres, así el
 * sondeo de solo ajustes del layout espera.
 */
export default function CrmDataSettingsLive() {
  useCrmLive({ data: true });
  return null;
}
