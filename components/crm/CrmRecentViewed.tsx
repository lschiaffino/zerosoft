'use client';

/**
 * Inicio del CRM › "Recently viewed": los últimos registros abiertos en este navegador, para volver a lo que se estaba
 * trabajando sin buscarlo (lo piden en la comunidad de HubSpot; Salesforce lo tiene en su inicio). Es la misma lista
 * que ⌘K sin tipear (components/crm/recentRecords.ts): el navegador guarda solo ids y /api/crm/recent los resuelve
 * con el acceso de ahora, así que lo borrado o lo que la persona ya no ve no sale. Sin registros vistos no se muestra.
 */
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { CrmRecentRow } from '@/lib/crm-recent-shared';
import { CRM_RECENT_URL, recentRecordsParam } from './recentRecords';
import { recentHomeItems, recentHomeSkeletonCount, type CrmRecentHomeItem } from './recentHome';

type State = { status: 'idle' } | { status: 'loading'; count: number } | { status: 'ready'; items: CrmRecentHomeItem[] } | { status: 'error' };

export default function CrmRecentViewed({ userId, workspaceId }: { userId: string; workspaceId: string }) {
  const t = useTranslations('crmStage.cmdk');
  const tc = useTranslations('common.appHome');
  const locale = useLocale();
  const [state, setState] = useState<State>({ status: 'idle' });

  useEffect(() => {
    const r = recentRecordsParam(userId, workspaceId);
    if (!r) return;
    let alive = true;
    setState({ status: 'loading', count: recentHomeSkeletonCount(r) });
    fetch(`${CRM_RECENT_URL}?r=${encodeURIComponent(r)}`)
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<{ rows?: CrmRecentRow[] }>;
      })
      .then((data) => {
        if (alive) setState({ status: 'ready', items: recentHomeItems(data.rows ?? [], (kind) => t(kind), locale) });
      })
      .catch(() => {
        if (alive) setState({ status: 'error' });
      });
    return () => {
      alive = false;
    };
    // t y locale cambian solo al cambiar de idioma, que recarga la página: no hace falta volver a pedir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, workspaceId]);

  // Nada visto (o todo borrado o fuera de alcance): el inicio queda como siempre.
  if (state.status === 'idle' || (state.status === 'ready' && state.items.length === 0)) return null;

  return (
    <section className="panel" data-testid="crm-home-recent" aria-busy={state.status === 'loading'}>
      <p className="section-label" id="crm-home-recent-title">
        {t('recentRecords')}
      </p>
      {state.status === 'error' ? (
        <p className="muted" role="alert">
          {tc('error')}
        </p>
      ) : state.status === 'loading' ? (
        <ul className="recent-list" aria-labelledby="crm-home-recent-title">
          {Array.from({ length: state.count }, (_, i) => (
            <li key={i} className="recent-row crm-row" aria-hidden>
              <span className="ui-skeleton ui-skeleton-text" />
              <span className="ui-skeleton ui-skeleton-text" style={{ width: '40%' }} />
              <span />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="recent-list" aria-labelledby="crm-home-recent-title">
          {state.items.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="recent-row crm-row">
                <span className="recent-name">{item.label}</span>
                <span className="muted recent-meta">{item.meta}</span>
                <span className="mono recent-date muted">{item.kind}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
