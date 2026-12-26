import { useTranslations } from 'next-intl';
import type { ApiKeyDto } from '@/lib/api-auth';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ApiKeysPanel from '@/components/app/ApiKeysPanel';

/**
 * API keys: el mismo panel de Ajustes › API (crear, ver una sola vez, revocar), acá para no salir de Relay.
 * `keys` es null para quien no las maneja (un member): no recibe ninguna.
 */
export default function RelayKeys({ keys }: { keys: ApiKeyDto[] | null }) {
  const t = useTranslations('relay');
  return (
    <div className="app-page ui-page ry-page st-page" data-testid="relay-keys">
      <PageHeader title={t('nav.keys')} description={t('keys.desc', { scope: 'groups:write' })} />
      {keys ? <ApiKeysPanel initialKeys={keys} isAdmin /> : <EmptyState product="relay" title={t('keys.adminOnlyTitle')} body={t('keys.adminOnlyBody')} />}
    </div>
  );
}
