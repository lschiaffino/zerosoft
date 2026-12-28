'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import FormSection from '@/components/ui/FormSection';
import { useSyncedState } from './useSyncedState';

/**
 * Ajustes › Datos: crear y asociar la empresa desde el dominio del email de
 * un contacto, como "Create and associate companies with contacts" de
 * HubSpot (lib/crm.ts, companyForContactEmail). Solo admins.
 */
export default function AutoCreateCompanySetting({ initial, canEdit }: { initial: boolean; canEdit: boolean }) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [on, setOn] = useSyncedState(initial);

  async function save() {
    const res = await fetch('/api/crm/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ autoCreateCompany: on }),
    }).catch(() => null);
    if (!res?.ok) return t('errors.generic');
    router.refresh();
  }

  return (
    <FormSection
      setting="crm-auto-company"
      title={t('autoCompany.title')}
      description={t('autoCompany.desc')}
      onSubmit={save}
      disabled={!canEdit}
      note={canEdit ? undefined : t('common.adminOnly')}
    >
      <label className="ui-switch">
        <input
          type="checkbox"
          role="switch"
          name="autoCreateCompany"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          disabled={!canEdit}
          data-testid="auto-create-company"
        />
        {t('autoCompany.label')}
      </label>
    </FormSection>
  );
}
