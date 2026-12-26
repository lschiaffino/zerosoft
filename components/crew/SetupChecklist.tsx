'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { RunnerState } from '@/lib/crew/types';

/**
 * Lo que falta para correr una tarea, en orden: una cuenta de GitHub en Fleet, repos elegidos en esa cuenta y un
 * servidor con VMs y la clave del agente. Dice el nombre de las variables que faltan, nunca su valor.
 */
export default function SetupChecklist({ runner, connections, repos, compact = false }: { runner: RunnerState; connections: number; repos: number; compact?: boolean }) {
  const t = useTranslations('crew.setup');
  const steps = [
    { id: 'github', ok: connections > 0, title: t('github.title'), body: connections > 0 ? t('github.ok', { n: connections }) : t('github.missing'), href: '/app/fleet/settings', action: t('github.action') },
    { id: 'repos', ok: repos > 0, title: t('repos.title'), body: repos > 0 ? t('repos.ok', { n: repos }) : t('repos.missing'), href: '/app/fleet/settings', action: t('repos.action') },
    {
      id: 'runner',
      ok: runner.ready,
      title: t('runner.title'),
      body: runner.ready
        ? `${runner.fake ? t('runner.fake') : t('runner.ok')}${runner.workspaceKeys?.length ? ` ${t('runner.ownKey')}` : ''}`
        : runner.missing.map((m) => t(`runner.${m}`)).join(' '),
      href: null,
      action: '',
    },
  ];
  return (
    <section className={`cw-setup${compact ? ' is-compact' : ''}`} aria-labelledby="cw-setup-title" data-testid="crew-setup">
      <h2 id="cw-setup-title" className="cw-setup-title">
        {t('title')}
      </h2>
      {!compact && <p className="cw-setup-lead">{t('lead')}</p>}
      <ol className="cw-steps">
        {steps.map((s) => (
          <li key={s.id} className="cw-step" data-ok={s.ok ? 'true' : 'false'} data-testid={`crew-setup-${s.id}`}>
            <span className="cw-step-mark" aria-hidden="true">
              {s.ok ? '✓' : ''}
            </span>
            <span className="cw-step-text">
              <strong>{s.title}</strong>
              <span className="sr-only">{s.ok ? t('done') : t('todo')}</span>
              <span className="cw-step-body">{s.body}</span>
            </span>
            {!s.ok && s.href && (
              <Link href={s.href} className="btn">
                {s.action}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
