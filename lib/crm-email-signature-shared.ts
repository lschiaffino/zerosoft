/**
 * Firma de email del CRM: lo que comparten el servidor (lib/crm-email-signature.ts)
 * y el navegador (ajustes y composer). Sin base de datos.
 */
export const SIGNATURE_MAX = 2000;

/** Normaliza lo escrito: saltos de línea simples, sin espacios al final de cada línea ni en las puntas. */
export function normalizeSignature(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .trim();
}

/** El cuerpo con la firma al final, separada por una línea en blanco. Sin firma, el cuerpo tal cual. */
export function withSignature(body: string, signature: string): string {
  const sig = signature.trim();
  if (!sig) return body;
  const text = body.replace(/\s+$/, '');
  return text ? `${text}\n\n${sig}` : sig;
}
