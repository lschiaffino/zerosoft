'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import type { CrewNotify, ModelKeyDto, RepoEnvDto, RunnerState, SpendDto } from '@/lib/crew/types';
import SetupChecklist from './SetupChecklist';
import RepoEnvs from './RepoEnvs';
import ModelKeys from './ModelKeys';
import SpendLimit from './SpendLimit';
import NotifyPref from './NotifyPref';

const PRIVACY = ['private', 'shared', 'token', 'key', 'stored'] as const;
const HOW = ['vm', 'env', 'branch', 'pr', 'followUp'] as const;

/** Ajustes de Crew: qué falta para correr agentes, los avisos, la clave propia del modelo, el gasto y el tope del mes, los entornos de los repos, cómo funciona y qué se guarda. */
export default function CrewSettings({
  runner: initialRunner,
  connections,
  repos,
  envs,
  canEditEnvs,
  modelKeys,
  canEditKeys,
  spend,
  canEditSpend,
  notify,
}: {
  runner: RunnerState;
  connections: number;
  repos: number;
  envs: RepoEnvDto[];
  canEditEnvs: boolean;
  modelKeys: ModelKeyDto[];
  canEditKeys: boolean;
  spend: SpendDto;
  canEditSpend: boolean;
  notify: CrewNotify;
}) {
  // Guardar o borrar una clave cambia qué agentes corren: la lista de arriba se actualiza sin recargar.
  const [runner, setRunner] = useState(initialRunner);
  const tk = useTranslations('crew.keys');
  const te = useTranslations('crew.envs');
  const ts = useTranslations('crew.spend');
  const tn = useTranslations('crew.notify');
  const t = useTranslations('crew.settings');
  return (
    <div className="app-page ui-page cw-page cw-narrow">
      <PageHeader title={t('title')} description={t('desc')} />
      <SetupChecklist runner={runner} connections={connections} repos={repos} />
      <section className="cw-section" aria-labelledby="cw-notify-title" data-testid="crew-notify-section">
        <h2 id="cw-notify-title" className="cw-section-title">
          {tn('title')}
        </h2>
        <p className="ui-help cw-envs-desc">{tn('desc')}</p>
        <NotifyPref initial={notify} />
      </section>
      <section className="cw-section" aria-labelledby="cw-keys" data-testid="crew-keys-section">
        <h2 id="cw-keys" className="cw-section-title">
          {tk('title')}
        </h2>
        <p className="ui-help cw-envs-desc">{canEditKeys ? tk('desc') : tk('descReadOnly')}</p>
        <ModelKeys initial={modelKeys} canEdit={canEditKeys} onRunner={setRunner} />
      </section>
      <section className="cw-section" aria-labelledby="cw-spend" data-testid="crew-spend-section">
        <h2 id="cw-spend" className="cw-section-title">
          {ts('title')}
        </h2>
        <p className="ui-help cw-envs-desc">{canEditSpend ? ts('desc') : ts('descReadOnly')}</p>
        <SpendLimit initial={spend} canEdit={canEditSpend} />
      </section>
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
