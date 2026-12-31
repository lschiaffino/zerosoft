/**
 * Import de varios objetos en un archivo (como el "multiple objects" de
 * HubSpot): cada columna va a una propiedad de contacto, empresa, deal o ticket
 * (`contact.email`, `company.domain`, `deal.amount`, `ticket.custom.x`), y cada
 * fila crea o actualiza esos registros y los asocia entre sí. Puro: parte las
 * filas por objeto con los vínculos de la fila; la ruta las importa en orden
 * (empresas, contactos, deals y tickets) con los importadores de siempre.
 */

export const MULTI_OBJECTS = ['companies', 'contacts', 'deals', 'tickets'] as const;
export type MultiObject = (typeof MULTI_OBJECTS)[number];

export const MULTI_PREFIX: Record<MultiObject, string> = { companies: 'company.', contacts: 'contact.', deals: 'deal.', tickets: 'ticket.' };

/** Lo que va a cada importador: las filas del objeto y su número de fila en el archivo (1 = la primera de datos). */
export interface MultiPart {
  rows: Array<Record<string, string>>;
  rowNumbers: number[];
}

/**
 * Columnas de vínculo que arma la fila (no se mapean a mano): el contacto, el
 * deal y el ticket van a la empresa de la fila, y el deal y el ticket al
 * contacto de la fila.
 */
export const MULTI_LINK_FIELDS: Record<MultiObject, ReadonlySet<string>> = {
  companies: new Set(),
  contacts: new Set(['companyName', 'companyDomain']),
  deals: new Set(['companyName', 'companyDomain', 'contactEmail']),
  tickets: new Set(['companyName', 'companyDomain', 'contactEmail']),
};

function pick(row: Record<string, string>, object: MultiObject): Record<string, string> {
  const prefix = MULTI_PREFIX[object];
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!key.startsWith(prefix)) continue;
    const field = key.slice(prefix.length);
    const v = (value ?? '').trim();
    if (!field || !v || MULTI_LINK_FIELDS[object].has(field)) continue;
    out[field] = v;
  }
  return out;
}

/** Dominio comparable: sin protocolo, "www.", ruta ni mayúsculas. */
function domainKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');
}

/** La misma empresa o el mismo deal en varias filas: por Record ID, dominio (empresas) o nombre. */
function recordKey(object: 'companies' | 'deals', rec: Record<string, string>): string {
  if (rec.recordId) return `id:${rec.recordId}`;
  if (object === 'companies' && rec.domain) return `domain:${domainKey(rec.domain)}`;
  return rec.name ? `name:${rec.name.trim().toLowerCase()}` : '';
}

/**
 * Parte las filas mapeadas por objeto. Una fila entra en un objeto si trae
 * algún valor suyo; el número de fila queda para los errores y el archivo de
 * errores del historial. Una empresa o un deal que se repite en varias filas
 * (como los contactos de una misma empresa) se importa una vez, con lo que
 * traiga cada fila; el deal suma los contactos de todas sus filas.
 */
export function splitMultiRows(rows: Array<Record<string, string>>): Record<MultiObject, MultiPart> {
  const parts: Record<MultiObject, MultiPart> = {
    companies: { rows: [], rowNumbers: [] },
    contacts: { rows: [], rowNumbers: [] },
    deals: { rows: [], rowNumbers: [] },
    tickets: { rows: [], rowNumbers: [] },
  };
  const seen: Record<'companies' | 'deals', Map<string, Record<string, string>>> = { companies: new Map(), deals: new Map() };
  const addOnce = (object: 'companies' | 'deals', rec: Record<string, string>, rowNo: number) => {
    const key = recordKey(object, rec);
    const first = key ? seen[object].get(key) : undefined;
    if (!first) {
      if (key) seen[object].set(key, rec);
      parts[object].rows.push(rec);
      parts[object].rowNumbers.push(rowNo);
      return;
    }
    // Lo que la primera fila no traía se completa con las siguientes; los contactos del deal se suman.
    for (const [k, v] of Object.entries(rec)) {
      if (k === 'contactEmail') {
        const list = (first.contactEmail ?? '').split(';').map((e) => e.trim()).filter(Boolean);
        if (!list.some((e) => e.toLowerCase() === v.toLowerCase())) first.contactEmail = [...list, v].join('; ');
      } else if (!first[k]) first[k] = v;
    }
  };
  rows.forEach((row, i) => {
    const rowNo = i + 1;
    const company = pick(row, 'companies');
    const contact = pick(row, 'contacts');
    const deal = pick(row, 'deals');
    const ticket = pick(row, 'tickets');
    const companyLink: Record<string, string> = {};
    if (company.name) companyLink.companyName = company.name;
    if (company.domain) companyLink.companyDomain = company.domain;
    if (Object.keys(company).length) addOnce('companies', company, rowNo);
    if (Object.keys(contact).length) {
      parts.contacts.rows.push({ ...contact, ...companyLink });
      parts.contacts.rowNumbers.push(rowNo);
    }
    if (Object.keys(deal).length) addOnce('deals', { ...deal, ...companyLink, ...(contact.email ? { contactEmail: contact.email } : {}) }, rowNo);
    // Cada fila es su ticket (como en HubSpot, los tickets no se juntan por nombre).
    if (Object.keys(ticket).length) {
      parts.tickets.rows.push({ ...ticket, ...companyLink, ...(contact.email ? { contactEmail: contact.email } : {}) });
      parts.tickets.rowNumbers.push(rowNo);
    }
  });
  return parts;
}

const OBJECT_LABEL: Record<MultiObject, string> = { companies: 'Company', contacts: 'Contact', deals: 'Deal', tickets: 'Ticket' };

/** "Row 3: missing name" de un importador → "Row 3: Company: missing name" (de qué objeto es el error). */
export function labelMultiError(object: MultiObject, message: string): string {
  const m = /^Row (\d+): ([\s\S]*)$/.exec(message);
  return m ? `Row ${m[1]}: ${OBJECT_LABEL[object]}: ${m[2]}` : `${OBJECT_LABEL[object]}: ${message}`;
}
