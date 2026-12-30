/**
 * Cuerpo de POST /api/v1/crm/timeline-events (lib/crm-app-events.ts): un evento de una app en el
 * timeline de un contacto, una empresa, un deal, un lead, un ticket o un registro de objeto propio. Sin
 * dependencias de servidor.
 */
import { z } from 'zod';

export const APP_EVENT_OBJECTS = ['contact', 'company', 'deal', 'lead', 'ticket', 'object_record'] as const;

export const APP_EVENT_LIMITS = {
  app: 80,
  eventType: 80,
  title: 200,
  body: 5000,
  url: 2000,
  externalId: 200,
  details: 20,
  detailLabel: 80,
  detailValue: 500,
} as const;

const L = APP_EVENT_LIMITS;

export const timelineEventSchema = z
  .object({
    /** contact, company, deal, lead, ticket u object_record (registro de un objeto propio). */
    objectType: z.enum(APP_EVENT_OBJECTS),
    /** Id del registro. En contactos se puede pasar `email` en su lugar. */
    recordId: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().email().max(320).optional(),
    /** Nombre de la app que escribe el evento (se muestra en la ficha). */
    app: z.string().trim().min(1).max(L.app),
    /** Tipo del evento en la app (invoice.paid, ticket.opened...). */
    eventType: z.string().trim().max(L.eventType).optional(),
    title: z.string().trim().min(1).max(L.title),
    body: z.string().max(L.body).optional(),
    /** Link de vuelta a la app (http o https). */
    url: z
      .string()
      .trim()
      .max(L.url)
      .refine((u) => {
        try {
          const p = new URL(u).protocol;
          return p === 'https:' || p === 'http:';
        } catch {
          return false;
        }
      }, 'invalid_url')
      .optional(),
    /** Hasta 20 datos que la ficha muestra como etiqueta y valor. */
    details: z
      .array(z.object({ label: z.string().trim().min(1).max(L.detailLabel), value: z.string().max(L.detailValue) }))
      .max(L.details)
      .optional(),
    /** Id del evento en la app: mandarlo otra vez actualiza el evento en vez de duplicarlo. */
    externalId: z.string().trim().min(1).max(L.externalId).optional(),
    /** Cuándo pasó (ISO 8601); sin dato, ahora. */
    occurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine((v) => !!v.recordId || (v.objectType === 'contact' && !!v.email), { message: 'missing_record', path: ['recordId'] });

export type TimelineEventBody = z.infer<typeof timelineEventSchema>;
