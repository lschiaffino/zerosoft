'use client';

import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import type { RunnerState } from '@/lib/crew/types';
import SetupChecklist from './SetupChecklist';

const PRIVACY = ['private', 'shared', 'token', 'key', 'stored'] as const;
const HOW = ['vm', 'branch', 'pr', 'followUp'] as const;

/** Ajustes de Crew: qué falta para correr agentes, cómo funciona y qué se guarda. */
export default function CrewSettings({ runner, connections, repos }: { runner: RunnerState; connections: number; repos: number }) {
  const t = useTranslations('crew.settings');
  return (
    <div className="app-page ui-page cw-page cw-narrow">
      <PageHeader title={t('title')} description={t('desc')} />
      <SetupChecklist runner={runner} connections={connections} repos={repos} />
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
