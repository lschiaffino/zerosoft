/**
 * Adjuntos de un email del CRM: los topes que comparten el composer (para avisar
 * antes de subir) y el servidor (lib/crm-email-attachments.ts). Sin base de datos.
 */

/** Tope de archivos por email. */
export const EMAIL_ATTACHMENTS_MAX = 10;
/** Tope de lo adjunto en total: entra en Gmail (25 MB con la codificación), Outlook y el remitente del sistema. */
export const EMAIL_ATTACHMENTS_MAX_BYTES = 15 * 1024 * 1024;
