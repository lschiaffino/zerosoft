'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { FollowEntity } from '@/lib/crm-follows-shared';

/**
 * Botón Seguir / Siguiendo de la ficha (como "Follow" en HubSpot). Quien
 * sigue el registro recibe un aviso en la campana cuando alguien registra una
 * nota, llamada, correo, reunión o tarea, comenta o cambia la etapa. El owner
 * lo sigue por defecto. El estado vuelve del server (lib/crm-follows.ts).
 */
export default function RecordFollowButton({ entity, id, initial }: { entity: FollowEntity; id: string; initial: boolean }) {
  const t = useTranslations('crm');
  const [following, setFollowing] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function toggle() {
    if (busy) return;
    const next = !following;
    setBusy(true);
    setError(false);
    const res = await fetch('/api/crm/follows', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity, ids: [id], follow: next }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setError(true);
      return;
    }
    setFollowing(next);
  }

  return (
    <span className="crm-follow" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-pressed={following}
        aria-busy={busy || undefined}
        onClick={toggle}
        title={following ? t('follow.followingHint') : t('follow.followHint')}
        data-testid="crm-follow-toggle"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill={following ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {following ? t('follow.following') : t('follow.follow')}
      </button>
      {error && (
        <span className="form-error" role="alert" data-testid="crm-follow-error">
          {t('errors.generic')}
        </span>
      )}
    </span>
  );
}
