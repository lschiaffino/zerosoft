import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { listNumbers } from '@/lib/groups';
import { pageViewer } from '@/lib/groups-page';
import { maskChatName } from '@/lib/groups-access';
import { listStatuses } from '@/lib/wa-statuses';
import { lineLabelText } from '@/lib/line-label';
import PageHeader from '@/components/ui/PageHeader';
import StatusView from '@/components/wa-status/StatusView';
import '@/styles/wa-status.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'inboxWa.stories' });
  return { title: `${t('title')} · Lines` };
}

/**
 * Lines › Estados: los estados de WhatsApp (historias de 24 h) de los contactos de las líneas que quien mira ve
 * (lib/wa-statuses.ts), como la pestaña Estados de WhatsApp Web. Lo mismo que /api/groups/status.
 */
export default async function LinesStatusPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'inboxWa.stories' });
  const viewer = await pageViewer(user);
  const numbers = await listNumbers(user.id, viewer);
  const list = await listStatuses('lines', numbers.map((n) => n.id), '');
  const mask = (p: (typeof list.recent)[number]) => (viewer.mask ? { ...p, name: maskChatName(viewer, p.name), author: '' } : p);
  const canPost = !viewer.restricted && user.role !== 'guest';
  return (
    <div className="ui-page">
      <PageHeader title={t('title')} description={t('descLines')} />
      <StatusView
        app="lines"
        initial={{ mine: list.mine, recent: list.recent.map(mask), viewed: list.viewed.map(mask) }}
        lines={canPost ? numbers.filter((n) => n.status === 'connected').map((n) => ({ id: n.id, name: lineLabelText({ name: n.name, phone: n.phone, status: 'connected' }) || n.id })) : []}
      />
    </div>
  );
}
