import { recordFilesHandlers } from '@/lib/crm-files-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Archivos del ticket: GET lista, POST sube (multipart `file`), DELETE ?fileId=. Subir y borrar piden poder editarlo. */
export const { GET, POST, DELETE } = recordFilesHandlers('ticket');
