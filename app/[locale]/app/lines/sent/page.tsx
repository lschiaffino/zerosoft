import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import PageHeader from '@/components/ui/PageHeader';
import LinesSent from '@/components/groups/LinesSent';

export const dynamic = 'force-dynamic';

/** Enviados: los chats donde escribiste, por tu último mensaje (components/groups/LinesSent.tsx). */
export default async function LinesSentPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'groups.sent' });
  return (
    <div className="ui-page" data-testid="lines-sent-page">
      <PageHeader title={t('pageTitle')} description={t('desc')} />
      <LinesSent />
    </div>
  );
}
