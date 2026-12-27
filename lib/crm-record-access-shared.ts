/**
 * Parte del permiso de edición que usa la UI (servidor y cliente): con un
 * registro que la persona ve pero no puede editar (lib/crm-record-access.ts),
 * todas sus propiedades quedan de solo lectura con el aviso de por qué.
 */
export interface RecordWriteAccess {
  edit: boolean;
  delete: boolean;
}

/** Sin el dato (respuestas viejas o un admin) se puede todo, como antes. */
export const FULL_ACCESS: RecordWriteAccess = { edit: true, delete: true };

export function lockFields<T extends { readOnly?: boolean; readOnlyNote?: string; extra?: unknown }>(
  canEdit: boolean,
  note: string,
  fields: T[],
): T[] {
  if (canEdit) return fields;
  return fields.map((f) => ({ ...f, readOnly: true, readOnlyNote: f.readOnly ? f.readOnlyNote : note, extra: undefined }));
}
