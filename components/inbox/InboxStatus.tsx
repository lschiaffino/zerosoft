import { getTranslations } from 'next-intl/server';
import { getDb } from '@/lib/db';
import { listStatuses } from '@/lib/wa-statuses';
import PageHeader from '@/components/ui/PageHeader';
import StatusView from '@/components/wa-status/StatusView';
import '@/styles/wa-status.css';

/**
 * Inbox › Estados (/app/inbox/status): los estados de WhatsApp (historias de 24 h) de los contactos de las cuentas de
 * WhatsApp de la persona (lib/wa-statuses.ts), como en Lines. Lo mismo que /api/inbox/status.
 */
export default async function InboxStatus({ locale, owner }: { locale: string; owner: string }) {
  const t = await getTranslations({ locale, namespace: 'inboxWa.stories' });
  const accounts = (await getDb()
    .prepare("SELECT id, label, address, status FROM inbox_accounts WHERE owner_id = ? AND kind = 'whatsapp' ORDER BY created_at")
    .all(owner)) as Array<{ id: string; label: string; address: string; status: string }>;
  const list = await listStatuses('inbox', accounts.map((a) => a.id), '');
  return (
    <div className="ui-page">
      <PageHeader title={t('title')} description={t('descInbox')} />
      <StatusView
        app="inbox"
        initial={list}
        lines={accounts.filter((a) => a.status === 'connected').map((a) => ({ id: a.id, name: a.label || (a.address ? `+${a.address.replace(/\D/g, '')}` : a.id) }))}
      />
    </div>
  );
}
