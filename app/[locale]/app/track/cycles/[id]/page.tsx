import { Suspense } from 'react';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { CycleDetail } from '@/components/track/planning/Cycles';

export const dynamic = 'force-dynamic';

export default async function Page(props: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await props.params;
  const user = await requireUser(locale);
  return (
    <div className="app-page track-page ui-page">
      <Suspense fallback={null}>
        <CycleDetail cycleId={id} userId={realUserId(user)} canDelete={isWorkspaceAdmin(user)} />
      </Suspense>
    </div>
  );
}
