/**
 * @menciones en las notas de un candidato. Se escribe `@Nombre Apellido` (o
 * `@Nombre` si es el único con ese nombre entre quienes se pueden mencionar).
 * Solo se puede mencionar a quien ya ve la postulación: el aviso lleva datos
 * del candidato.
 */
export interface Mentionable {
  userId: string;
  name: string;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentioned(text: string, label: string): boolean {
  if (!label.trim()) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}_])@${esc(label.trim())}(?![\\p{L}\\p{N}_])`, 'iu').test(text);
}

/** Ids de las personas mencionadas en `text`, sin repetir y en el orden de `people`. */
export function findMentions(text: string, people: Mentionable[]): string[] {
  if (!text.includes('@')) return [];
  const firstNames = new Map<string, number>();
  for (const p of people) {
    const first = p.name.trim().split(/\s+/)[0]?.toLowerCase();
    if (first) firstNames.set(first, (firstNames.get(first) ?? 0) + 1);
  }
  const out: string[] = [];
  for (const p of people) {
    const first = p.name.trim().split(/\s+/)[0] ?? '';
    const unique = first && firstNames.get(first.toLowerCase()) === 1;
    if (mentioned(text, p.name) || (unique && mentioned(text, first))) out.push(p.userId);
  }
  return [...new Set(out)];
}
