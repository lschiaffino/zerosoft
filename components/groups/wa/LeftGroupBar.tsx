'use client';

import { useTranslations } from 'next-intl';

/**
 * En lugar del campo de mensaje, en un grupo del que la cuenta (o la línea)
 * ya no es miembro, como WhatsApp: "No podés enviar mensajes a este grupo
 * porque ya no sos miembro". El chat sigue como historial de solo lectura.
 * Con `adminsOnly`, el grupo deja escribir solo a los admins y la cuenta no lo
 * es: "Solo los admins pueden enviar mensajes", como WhatsApp.
 * Lo usan Lines (components/groups/ChatThread.tsx) e Inbox
 * (components/inbox/wa/WaConversation.tsx).
 */
export default function LeftGroupBar({ adminsOnly = false }: { adminsOnly?: boolean }) {
  const t = useTranslations('groups.wa');
  return (
    <div className="wa-left-bar" role="status" data-testid={adminsOnly ? 'wa-admins-only-bar' : 'wa-left-bar'}>
      {t(adminsOnly ? 'adminsOnlyBar' : 'leftGroupBar')}
    </div>
  );
}

