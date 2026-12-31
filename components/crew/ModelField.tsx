'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { CREW_MODEL_CHOICES, type CrewAgent, type CrewModel } from '@/lib/crew/types';

/**
 * El modelo de la tarea: con Claude Code, Opus, Sonnet o Haiku; con Gemini CLI, Pro, Flash o Flash-Lite; con Codex, el
 * nivel de razonamiento. La primera
 * opción ('') deja el que traiga el agente.
 */
export function ModelField({ agent, value, onChange, testId, disabled }: { agent: CrewAgent; value: CrewModel; onChange: (v: CrewModel) => void; testId: string; disabled?: boolean }) {
  const t = useTranslations('crew.model');
  return (
    <label className="ui-field">
      <span className="label">{t(`label.${agent}`)}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as CrewModel)} name="model" data-testid={testId} disabled={disabled}>
        <option value="">{t('default')}</option>
        {CREW_MODEL_CHOICES[agent].map((m) => (
          <option key={m} value={m}>
            {t(m)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "Opus", "Razonamiento alto"; '' si corre el del agente. */
export function useModelName(): (agent: CrewAgent, model: CrewModel | undefined) => string {
  const t = useTranslations('crew.model');
  return useCallback((agent, model) => (!model ? '' : agent === 'codex' ? t('effort', { level: model }) : t(model)), [t]);
}
