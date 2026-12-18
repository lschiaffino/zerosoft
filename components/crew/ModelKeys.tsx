'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import LocalText from '@/components/ui/LocalText';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { ModelKeyDto, RunnerState } from '@/lib/crew/types';
import { api, useAgo, useErrorText } from './ui';

/**
 * La clave propia del modelo del workspace, por proveedor (Anthropic para Claude Code, OpenAI para Codex). Dueñas y
 * admins pegan una (no se vuelve a mostrar: solo sus últimos 4) o la borran; el resto ve si hay una. Con una
 * guardada, las tareas que arrancan después corren con ella.
 */
export default function ModelKeys({
  initial,
  canEdit,
  onRunner,
}: {
  initial: ModelKeyDto[];
  canEdit: boolean;
  onRunner: (r: RunnerState) => void;
}) {
  return (
    <ul className="cw-envs" data-testid="crew-model-keys">
      {initial.map((k) => (
        <ModelKeyRow key={k.provider} initial={k} canEdit={canEdit} onRunner={onRunner} />
      ))}
    </ul>
  );
}

function ModelKeyRow({ initial, canEdit, onRunner }: { initial: ModelKeyDto; canEdit: boolean; onRunner: (r: RunnerState) => void }) {
  const t = useTranslations('crew.keys');
  const errorText = useErrorText();
  const ago = useAgo();
  const [key, setKey] = useState(initial);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const id = `cw-key-${key.provider}`;

  const send = async (method: 'PUT' | 'DELETE') => {
    setBusy(method === 'PUT' ? 'save' : 'remove');
    setError('');
    setSaved(false);
    const r =
      method === 'PUT'
        ? await api<{ key: ModelKeyDto; runner: RunnerState }>('/api/crew/model-keys', { method: 'PUT', json: { provider: key.provider, key: draft.trim() } })
        : await api<{ key: ModelKeyDto; runner: RunnerState }>(`/api/crew/model-keys?provider=${key.provider}`, { method: 'DELETE' });
    setBusy(null);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return false;
    }
    setKey(r.data.key);
    setDraft('');
    setSaved(method === 'PUT');
    onRunner(r.data.runner);
    return true;
  };

  return (
    <li className="cw-env" data-testid="crew-model-key" data-provider={key.provider} data-set={key.set ? 'true' : 'false'}>
      <div className="cw-env-head">
        {canEdit ? (
          <label htmlFor={id} className="cw-env-repo">
            {t(`provider.${key.provider}`)}
          </label>
        ) : (
          <span className="cw-env-repo">{t(`provider.${key.provider}`)}</span>
        )}
        <span className="ui-help cw-env-meta" data-testid="crew-model-key-meta">
          {key.set && key.updatedAt ? (
            <LocalText>{t('set', { hint: key.hint, when: ago(key.updatedAt), name: key.updatedBy || '?' })}</LocalText>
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
            if (draft.trim() && !busy) void send('PUT');
          }}
        >
          <input
            id={id}
            type="password"
            className="input cw-key-input"
            autoComplete="off"
            spellCheck={false}
            maxLength={400}
            value={draft}
            placeholder={t(key.set ? 'replacePlaceholder' : 'placeholder', { prefix: key.provider === 'anthropic' ? 'sk-ant-' : 'sk-' })}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
              setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && draft) {
                e.preventDefault();
                setDraft('');
              }
            }}
            aria-describedby={error ? `${id}-error` : undefined}
            data-testid="crew-model-key-input"
          />
          <div className="cw-env-foot">
            <span className="ui-help" role="status" data-testid="crew-model-key-status">
              {saved ? t('saved') : ''}
            </span>
            {key.set ? (
              <button type="button" className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => setConfirmRemove(true)} data-testid="crew-model-key-remove">
                {t('remove')}
              </button>
            ) : null}
            <button type="submit" className="btn btn-sm" disabled={!!busy || !draft.trim()} data-testid="crew-model-key-save">
              {busy === 'save' ? t('saving') : key.set ? t('replace') : t('save')}
            </button>
          </div>
          {error ? (
            <p className="ui-error" role="alert" id={`${id}-error`} data-testid="crew-model-key-error">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
      <ConfirmDialog
        open={confirmRemove}
        danger
        busy={busy === 'remove'}
        title={t('removeTitle', { provider: t(`provider.${key.provider}`) })}
        body={t('removeBody')}
        confirmLabel={t('remove')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={async () => {
          await send('DELETE');
          setConfirmRemove(false);
        }}
      />
    </li>
  );
}
