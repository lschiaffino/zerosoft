'use client';

import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import type { RepoEnvDto, RunnerState } from '@/lib/crew/types';
import SetupChecklist from './SetupChecklist';
import RepoEnvs from './RepoEnvs';

const PRIVACY = ['private', 'shared', 'token', 'key', 'stored'] as const;
const HOW = ['vm', 'env', 'branch', 'pr', 'followUp'] as const;

/** Ajustes de Crew: qué falta para correr agentes, los entornos de los repos, cómo funciona y qué se guarda. */
export default function CrewSettings({
  runner,
  connections,
  repos,
  envs,
  canEditEnvs,
}: {
  runner: RunnerState;
  connections: number;
  repos: number;
  envs: RepoEnvDto[];
  canEditEnvs: boolean;
}) {
  const te = useTranslations('crew.envs');
  const t = useTranslations('crew.settings');
  return (
    <div className="app-page ui-page cw-page cw-narrow">
      <PageHeader title={t('title')} description={t('desc')} />
      <SetupChecklist runner={runner} connections={connections} repos={repos} />
      <section className="cw-section" aria-labelledby="cw-envs" data-testid="crew-envs-section">
        <h2 id="cw-envs" className="cw-section-title">
          {te('title')}
        </h2>
        <p className="ui-help cw-envs-desc">{canEditEnvs ? te('desc') : te('descReadOnly')}</p>
        <RepoEnvs initial={envs} canEdit={canEditEnvs} />
      </section>
      <section className="cw-section" aria-labelledby="cw-how">
        <h2 id="cw-how" className="cw-section-title">
          {t('howTitle')}
        </h2>
        <ul className="cw-bullets">
          {HOW.map((k) => (
            <li key={k}>{t(`how.${k}`)}</li>
          ))}
        </ul>
      </section>
      <section className="cw-section" aria-labelledby="cw-privacy" data-testid="crew-privacy">
        <h2 id="cw-privacy" className="cw-section-title">
          {t('privacyTitle')}
        </h2>
        <ul className="cw-bullets">
          {PRIVACY.map((k) => (
            <li key={k}>{t(`privacy.${k}`)}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
