/**
 * Acción de workflow "Crear un registro" (como "Create record" de HubSpot) para
 * contactos, empresas, leads y registros de objetos propios. Los deals y los
 * tickets tienen su propia acción (create_deal, create_ticket).
 *
 * El registro nuevo queda asociado al registro inscripto y a su contacto,
 * empresa y deal, con el owner del registro inscripto. Server-only.
 */
import { createCompany, createContact } from './crm';
import { associateContactCompany, associateDealCompany, associateDealContact } from './crm-assoc';
import { ContactEmailTakenError } from './crm-contact-email';
import { createLead } from './crm-leads';
import { createRecord, getObject, linkRecord } from './crm-objects';
import { CrmRefError } from './crm-refs';
import { CREATE_RECORD_OBJECTS, type CreateRecordObject } from './crm-workflow-rules';

export interface CreateRecordLinks {
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  ownerId?: string | null;
  /** Qué tipo es el registro inscripto: una empresa nueva se asocia a él, no a su contexto. */
  enrolled?: string;
}

export type CreateRecordResult = { ok: true; object: CreateRecordObject; id: string } | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Crea el registro. `values` ya viene con las variables reemplazadas
 * (`render`). Devuelve códigos cortos de error, sin datos del registro.
 */
export async function createRecordFromWorkflow(
  workspaceId: string,
  config: Record<string, unknown>,
  render: (template: string) => string,
  links: CreateRecordLinks,
): Promise<CreateRecordResult> {
  const str = (k: string, max: number) => (typeof config[k] === 'string' ? render(config[k] as string).trim().slice(0, max) : '');
  const object = (CREATE_RECORD_OBJECTS as readonly string[]).includes(String(config.object)) ? (config.object as CreateRecordObject) : null;
  if (!object) return { ok: false, error: 'invalid_object' };
  const ownerId = links.ownerId ?? undefined;
  try {
    switch (object) {
      case 'contact': {
        const email = str('email', 254).toLowerCase();
        if (!email) return { ok: false, error: 'missing_field' };
        if (!EMAIL_RE.test(email)) return { ok: false, error: 'invalid_email' };
        const contact = await createContact(workspaceId, {
          email,
          firstName: str('firstName', 120),
          lastName: str('lastName', 120),
          ownerId,
          companyId: links.companyId ?? undefined,
        });
        if (links.dealId) await associateDealContact(workspaceId, links.dealId, contact.id);
        return { ok: true, object, id: contact.id };
      }
      case 'company': {
        const name = str('name', 200);
        if (!name) return { ok: false, error: 'missing_field' };
        const domain = str('domain', 200)
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/^www\./, '')
          .replace(/\/.*$/, '');
        const company = await createCompany(workspaceId, { name, domain: domain || undefined, ownerId });
        // Al contacto o al deal inscripto (en una empresa inscripta, su primer contacto no es el registro).
        if (links.enrolled === 'contact' && links.contactId) await associateContactCompany(workspaceId, links.contactId, company.id);
        if (links.enrolled === 'deal' && links.dealId) await associateDealCompany(workspaceId, links.dealId, company.id);
        return { ok: true, object, id: company.id };
      }
      case 'lead': {
        // Sin nombre, el lead toma el del contacto o la empresa (lib/crm-leads.ts).
        if (!links.contactId && !links.companyId && !str('name', 300)) return { ok: false, error: 'missing_field' };
        const lead = await createLead(workspaceId, {
          name: str('name', 300) || undefined,
          contactId: links.contactId ?? undefined,
          companyId: links.companyId ?? undefined,
          ownerId: links.ownerId ?? null,
        });
        return { ok: true, object, id: lead.id };
      }
      case 'custom': {
        const objectId = typeof config.objectId === 'string' ? config.objectId : '';
        const name = str('name', 300);
        if (!objectId || !name) return { ok: false, error: 'missing_field' };
        if (!(await getObject(workspaceId, objectId))) return { ok: false, error: 'invalid_object' };
        const record = await createRecord(workspaceId, objectId, { name, ownerId: links.ownerId ?? null });
        for (const [entity, id] of [
          ['contact', links.contactId],
          ['company', links.companyId],
          ['deal', links.dealId],
        ] as const) {
          if (!id) continue;
          // El registro ya está creado: una asociación que pasa el límite del par (Ajustes › Datos) se saltea.
          await linkRecord(workspaceId, record.id, entity, id).catch((e: unknown) => {
            if (!(e instanceof CrmRefError && e.code.startsWith('assoc_limit_'))) throw e;
          });
        }
        return { ok: true, object, id: record.id };
      }
    }
  } catch (e) {
    if (e instanceof ContactEmailTakenError) return { ok: false, error: 'email_taken' };
    // Un owner que ya no está, una etapa borrada: código corto, sin datos.
    if (e instanceof CrmRefError && /^[a-z0-9_]{1,40}$/.test(e.code)) return { ok: false, error: e.code };
    throw e;
  }
}
