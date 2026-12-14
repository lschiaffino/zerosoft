/**
 * Cómo se nombra una línea en un aviso corto: su nombre y los últimos 4 dígitos
 * ("WhatsApp ··1510"), así dos líneas con el nombre por defecto no se confunden.
 * Sin nombre, el teléfono; sin nada, `fallback`. Si el nombre ya trae esos
 * dígitos, no se repiten.
 *
 * Pendiente: cuando exista el helper compartido de nombres de líneas (rama
 * lines-line-labels), este archivo pasa a usarlo.
 */
export function lineShortLabel(n: { name?: string | null; phone?: string | null }, fallback: string): string {
  const name = (n.name ?? '').trim();
  const digits = String(n.phone ?? '').replace(/\D/g, '');
  const tail = digits.length >= 4 ? digits.slice(-4) : '';
  if (!name) return digits ? `+${digits}` : fallback;
  if (!tail || name.replace(/\D/g, '').endsWith(tail)) return name;
  return `${name} ··${tail}`;
}
