import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import PageHeader from '@/components/ui/PageHeader';
import LinesDrafts from '@/components/groups/LinesDrafts';

export const dynamic = 'force-dynamic';

/** Borradores: los chats con algo escrito sin mandar (viven en el navegador; components/groups/LinesDrafts.tsx). */
export default async function LinesDraftsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'groups.drafts' });
  // La misma persona que arma la clave del borrador en el chat (lib/groups-page.ts › me).
  const me = user.actingUser?.id ?? user.id;
  return (
    <div className="ui-page" data-testid="lines-drafts-page">
      <PageHeader title={t('pageTitle')} description={t('desc')} />
      <LinesDrafts me={me} />
    </div>
  );
}
