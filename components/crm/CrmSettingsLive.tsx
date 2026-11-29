'use client';

import { useEffect } from 'react';
import { seedLabels } from './crmLiveShared';
import { useCrmLive } from './useCrmLive';

/**
 * En el layout del CRM: si un admin renombra una propiedad o una opción en
 * Ajustes › Datos, las demás pestañas abiertas toman el nombre nuevo sin
 * recargar. En páginas con una tabla o una ficha en vivo lo trae su propio
 * sondeo; en las demás (reportes, dashboards, ajustes) sondea solo esto.
 * `initial`: la firma con la que el servidor armó este layout, así un cambio
 * entre el render y el primer sondeo también se aplica.
 */
export default function CrmSettingsLive({ initial }: { initial?: string }) {
  useEffect(() => {
    seedLabels(initial);
  }, [initial]);
  useCrmLive({ settings: true });
  return null;
}
