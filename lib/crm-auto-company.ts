/**
 * CRM — empresa creada sola desde el dominio del email de un contacto, como
 * el ajuste de HubSpot "Create and associate companies with contacts".
 * Funciones puras; la escritura vive en lib/crm.ts (createContact,
 * updateContact) y el ajuste en crm_settings.auto_create_company.
 */

/** Sufijos de segundo nivel comunes (acme.com.ar, acme.co.uk): el nombre sale del label anterior. */
const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'gob', 'edu', 'ac', 'ltd', 'plc']);

/** Dominio limpio para guardar en la empresa: minúsculas, sin `www.` ni punto final; '' si no sirve. */
export function companyDomainFromEmailDomain(domain: string): string {
  const d = domain.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return '';
  return d;
}

/**
 * Nombre de la empresa a partir del dominio: el label registrable con la
 * primera letra en mayúscula y los guiones como espacios
 * ("norte-labs.com" → "Norte Labs", "acme.com.ar" → "Acme").
 */
export function companyNameFromDomain(domain: string): string {
  const parts = domain.split('.').filter(Boolean);
  if (parts.length < 2) return domain;
  const last = parts[parts.length - 1];
  const second = parts[parts.length - 2];
  const label = parts.length >= 3 && last.length === 2 && SECOND_LEVEL.has(second) ? parts[parts.length - 3] : second;
  const words = label.split('-').filter(Boolean);
  if (!words.length) return domain;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
