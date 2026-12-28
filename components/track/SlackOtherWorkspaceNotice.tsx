'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Track › Ajustes › Avisos abierto desde el aviso de "confirmá tu cuenta de Slack" de otro workspace (?ws=): lo dice
 * y ofrece cambiar a ese workspace, donde está el vínculo. Solo se muestra si la persona es parte de ese workspace.
 */
export default function SlackOtherWorkspaceNotice({ teamId, workspace }: { teamId: string | null; workspace: string }) {
  const t = useTranslations('track');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function go() {
    setBusy(true);
    setError(false);
    const res = await fetch('/api/teams/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ teamId }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.reload();
      return;
    }
    setBusy(false);
    setError(true);
  }

  return (
    <div className="ws-notice" role="note" data-testid="track-slack-other-workspace">
      <p>{t('slackDm.otherWorkspace', { workspace })}</p>
      <button type="button" className="btn btn-secondary" onClick={() => void go()} disabled={busy} aria-busy={busy || undefined}>
        {t('slackDm.switchWorkspace', { workspace })}
      </button>
      {error && (
        <p className="ui-error" role="alert">
          {t('slackDm.switchError')}
        </p>
      )}
    </div>
  );
}
