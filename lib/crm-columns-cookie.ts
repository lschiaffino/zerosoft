import { cookies } from 'next/headers';
import { INDEX_TABLES, type IndexEntity } from '@/components/crm/tableColumns';
import { parseBrowserColumns, type BrowserColumns } from '@/lib/crm-views-shared';

/**
 * Columnas que la persona eligió en este navegador para un índice del CRM
 * (cookie con el nombre de la clave de localStorage, la escribe
 * useTableColumns). Con esto el server dibuja la tabla y "Editar columnas" ya
 * como los dejó, sin pasar antes por las columnas de siempre.
 */
export async function browserColumnsFor(entity: IndexEntity): Promise<BrowserColumns> {
  const jar = await cookies();
  let raw = jar.get(INDEX_TABLES[entity].storageKey)?.value ?? null;
  if (raw?.startsWith('%')) {
    try {
      raw = decodeURIComponent(raw);
    } catch {
      raw = null;
    }
  }
  return parseBrowserColumns(raw);
}
