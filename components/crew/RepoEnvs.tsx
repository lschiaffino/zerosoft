'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import LocalText from '@/components/ui/LocalText';
import { LIMITS, type RepoEnvDto } from '@/lib/crew/types';
import { api, useAgo, useErrorText } from './ui';

/**
 * Entornos de los repos: el comando que prepara la VM antes de que corra el agente (instalar dependencias, generar
 * archivos), como los entornos por repositorio de los agentes de código de Linear. Uno por repo y por workspace:
 * dueñas y admins lo cambian, el resto lo ve. Corre en las tareas que arrancan después.
 */
export default function RepoEnvs({ initial, canEdit }: { initial: RepoEnvDto[]; canEdit: boolean }) {
  const t = useTranslations('crew.envs');
  if (!initial.length) {
    return (
      <p className="ui-help" data-testid="crew-envs-empty">
        {t('empty')}
      </p>
    );
  }
  return (
    <ul className="cw-envs" data-testid="crew-envs">
      {initial.map((env) => (
        <RepoEnvRow key={env.repo} initial={env} canEdit={canEdit} />
      ))}
    </ul>
  );
}

function RepoEnvRow({ initial, canEdit }: { initial: RepoEnvDto; canEdit: boolean }) {
  const t = useTranslations('crew.envs');
  const errorText = useErrorText();
  const ago = useAgo();
  const [env, setEnv] = useState(initial);
  const [draft, setDraft] = useState(initial.setup);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const id = `cw-env-${initial.repo.replace(/[^a-z0-9]/gi, '-')}`;
  const dirty = draft.trim() !== env.setup;

  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setError('');
    setSaved(false);
    const r = await api<{ env: RepoEnvDto }>('/api/crew/repos', { method: 'PUT', json: { repo: env.repo, setup: draft } });
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    setEnv(r.data.env);
    setDraft(r.data.env.setup);
    setSaved(true);
  };

  return (
    <li className="cw-env" data-testid="crew-env" data-repo={env.repo} data-configured={env.setup ? 'true' : 'false'}>
      <div className="cw-env-head">
        {canEdit ? (
          <label htmlFor={id} className="cw-mono cw-env-repo">
            {env.repo}
          </label>
        ) : (
          <span className="cw-mono cw-env-repo">{env.repo}</span>
        )}
        <span className="ui-help cw-env-meta">
          {env.setup && env.updatedAt ? (
            <LocalText>{t('updated', { when: ago(env.updatedAt), name: env.updatedBy || '?' })}</LocalText>
          ) : (
            t('none')
          )}
        </span>
      </div>
      {canEdit ? (
        <form
          className="cw-env-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <textarea
            id={id}
            className="input cw-env-input"
            rows={3}
            maxLength={LIMITS.setup}
            value={draft}
            spellCheck={false}
            placeholder={t('placeholder')}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void save();
              }
              if (e.key === 'Escape' && dirty) {
                e.preventDefault();
                setDraft(env.setup);
              }
            }}
            data-testid="crew-env-input"
          />
          <div className="cw-env-foot">
            <span className="ui-help" role="status" data-testid="crew-env-status">
              {saved ? t('saved') : dirty ? t('unsaved') : ''}
            </span>
            <button type="submit" className="btn btn-sm" disabled={busy || !dirty} data-testid="crew-env-save">
              {busy ? t('saving') : t('save')}
            </button>
          </div>
          {error ? (
            <p className="ui-error" role="alert" data-testid="crew-env-error">
              {error}
            </p>
          ) : null}
        </form>
      ) : env.setup ? (
        <pre className="cw-env-read" tabIndex={0} aria-label={t('readLabel', { repo: env.repo })} data-testid="crew-env-read">
          {env.setup}
        </pre>
      ) : null}
    </li>
  );
}
