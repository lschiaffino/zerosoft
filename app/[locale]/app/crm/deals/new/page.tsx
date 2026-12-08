import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { isWorkspaceAdmin, requireUser } from '@/lib/session';
import { listPipelinesWithStages } from '@/lib/crm';
import { createStageIdsFor } from '@/lib/crm-pipeline-rules';
import { createFormData } from '@/lib/crm-create-form';
import DealFullForm from '@/components/crm/DealFullForm';
import { sessionScope } from '@/lib/crm-visibility';

export const dynamic = 'force-dynamic';

interface NewDealPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function NewDealPage(props: NewDealPageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;

  const {
    locale
  } = params;

  const user = await requireUser(locale);
  // Sin parámetros, /new abre el alta rápida (modal) sobre la lista; el
  // formulario completo queda en /new?full=1 o con contexto (companyId…).
  if (Object.keys(searchParams).length === 0) redirect(`/${locale}/app/crm/deals?new=1`);
  const t = await getTranslations({ locale, namespace: 'crm' });

  const pipelines = (await listPipelinesWithStages(user.id, await sessionScope(user))).map((p) => ({
    id: p.id,
    name: p.name,
    stages: p.stages.map((s) => ({ id: s.id, name: s.name, is_won: s.is_won, is_lost: s.is_lost })),
    // "Crear solo en estas etapas" del pipeline (null: en cualquiera; owners y admins no la cumplen).
    createStageIds: createStageIdsFor(p, isWorkspaceAdmin(user)),
  }));

  const contactId = typeof searchParams.contactId === 'string' ? searchParams.contactId : undefined;
  const createForm = await createFormData(user, 'deals', { more: true });

  return (
    <div className="ui-page ui-page-narrow">
      <PageHeader back={{ href: '/app/crm/deals', label: t('record.back.deals') }} title={t('deals.newTitle')} />
      {pipelines.length === 0 ? (
        <EmptyState
          title={t('record.empty.noPipelineTitle')}
          body={t('record.empty.noPipelineBody')}
          action={{ label: t('record.empty.noPipelineCta'), href: '/app/crm/settings' }}
        />
      ) : (
        <DealFullForm
          pipelines={pipelines}
          form={createForm.fields}
          more={createForm.more}
          people={createForm.people}
          me={createForm.me}
          baseCurrency={createForm.baseCurrency}
          fixedContactId={contactId}
        />
      )}
    </div>
  );
}
