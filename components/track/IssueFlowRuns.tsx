'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { IssueRunDto } from '@/lib/flow-run-chat';
import { relDate } from '@/lib/utils';
import { RUN_BADGE } from '@/components/flow/flow-ui';
import LocalText from '@/components/ui/LocalText';
import RunChat from '@/components/flow/RunChat';
import { FLOW_RUNS_EVENT } from './trackFlows';

/** Corridas que se muestran antes de "Ver más". */
const FIRST = 3;

/**
 * Corridas de flows sobre el issue (⌘K › Run flow… o un evento de issue),
 * como las sesiones de los Loops de Linear en el issue: cada una se abre
 * como chat con su agente. Sin corridas no se muestra nada. Mientras alguna
 * corre, se refresca sola.
 */
export default function IssueFlowRuns({ issueId, locale }: { issueId: string; locale: string }) {
  const t = useTranslations('flow.runChat');
  const tr = useTranslations('flow.runs.status');
  const [runs, setRuns] = useState<IssueRunDto[]>([]);
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/track/issues/${issueId}/flow-runs`, { cache: 'no-store' }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { runs?: IssueRunDto[] } | null;
    if (res?.ok && data?.runs) setRuns(data.runs);
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Una corrida recién lanzada desde ⌘K aparece sin recargar.
  useEffect(() => {
    const on = () => void load();
    window.addEventListener(FLOW_RUNS_EVENT, on);
    return () => window.removeEventListener(FLOW_RUNS_EVENT, on);
  }, [load]);

  const busy = runs.some((r) => r.status === 'queued' || r.status === 'running');
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 3000);
    return () => clearInterval(id);
  }, [busy, load]);

  if (runs.length === 0) return null;
  const shown = all ? runs : runs.slice(0, FIRST);

  return (
    <section className="track-detail-section" aria-labelledby={`frc-runs-${issueId}`} data-testid="track-flow-runs">
      <h2 className="track-section-title" id={`frc-runs-${issueId}`}>
        {t('issueRuns.title')}
      </h2>
      <ul className="frc-issue-runs">
        {shown.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className="frc-issue-run"
              onClick={() => setOpenId(r.id)}
              aria-haspopup="dialog"
              aria-label={t('openRun', { flow: r.flowName })}
              data-testid="track-flow-run"
              data-run-id={r.id}
            >
              <span className="frc-issue-run-name">
                {r.flowName}
                {r.dryRun && <span className="frc-muted">{t('dryRun')}</span>}
                {!r.canOpen && <span className="frc-muted">{t('issueRuns.hidden')}</span>}
              </span>
              <span className={`badge ${RUN_BADGE[r.status] ?? ''}`}>{tr(r.status)}</span>
              <time className="frc-issue-run-time" dateTime={r.createdAt}>
                <LocalText>{relDate(r.createdAt, locale)}</LocalText>
              </time>
            </button>
          </li>
        ))}
      </ul>
      {runs.length > FIRST && !all && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAll(true)}>
          {t('issueRuns.more', { count: runs.length - FIRST })}
        </button>
      )}
      {openId && (
        <RunChat
          runId={openId}
          onClose={() => {
            setOpenId(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
