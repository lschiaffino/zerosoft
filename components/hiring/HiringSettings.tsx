'use client';

import { useState, type FormEvent } from 'react';
import { embedSnippet } from '@/lib/hiring/embed-snippet';
import { useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import type { SettingsDto } from '@/lib/hiring/core';
import type { CandidateField } from '@/lib/hiring/types';
import { api, useErrorText, useToast } from './ui';
import HiringTrash from './HiringTrash';

/** Campos propios de candidatos: se guardan con el resto de los ajustes. */
function CandidateFieldsEditor({ value, onChange }: { value: CandidateField[]; onChange: (v: CandidateField[]) => void }) {
  const t = useTranslations('hiring');
  const set = (i: number, patch: Partial<CandidateField>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <section className="ui-fields" data-testid="hiring-candidate-fields">
      <h2 className="hr-panel-title">{t('candidateFields.title')}</h2>
      <p className="ui-help">{t('candidateFields.help')}</p>
      {value.map((f, i) => (
        <div key={f.id} className="hr-field-row">
          <label className="ui-field">
            <span className="label">{t('candidateFields.name')}</span>
            <input className="input" required maxLength={80} value={f.label} onChange={(e) => set(i, { label: e.target.value })} />
          </label>
          <label className="ui-field">
            <span className="label">{t('candidateFields.type')}</span>
            <select className="select" value={f.type} onChange={(e) => set(i, { type: e.target.value as CandidateField['type'] })}>
              {(['text', 'number', 'date', 'select'] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`candidateFields.types.${k}`)}
                </option>
              ))}
            </select>
          </label>
          {f.type === 'select' && (
            <label className="ui-field hr-field-wide">
              <span className="label">{t('candidateFields.options')}</span>
              <input className="input" required value={f.options.join(', ')} onChange={(e) => set(i, { options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
            </label>
          )}
          <label className="ui-check hr-field-wide">
            <input type="checkbox" checked={f.protected} onChange={(e) => set(i, { protected: e.target.checked })} />
            {t('candidateFields.protected')}
          </label>
          <button type="button" className="btn btn-ghost btn-sm" aria-label={t('candidateFields.removeNamed', { name: f.label })} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            {t('common.remove')}
          </button>
        </div>
      ))}
      {value.length === 0 && <p className="ui-help">{t('candidateFields.empty')}</p>}
      <div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={value.length >= 30} onClick={() => onChange([...value, { id: `f${Date.now().toString(36)}`, label: '', type: 'text', options: [], protected: false }])}>
          {t('candidateFields.add')}
        </button>
      </div>
    </section>
  );
}

/** Motivos de rechazo del workspace: editar, sacar, sumar y volver a los de fábrica. */
function RejectReasonsEditor({ value, defaults, required, onChange, onRequired }: { value: string[] | null; defaults: string[]; required: boolean; onChange: (v: string[] | null) => void; onRequired: (v: boolean) => void }) {
  const t = useTranslations('hiring');
  const list = value ?? defaults;
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v || list.some((r) => r.toLocaleLowerCase() === v.toLocaleLowerCase())) return setDraft('');
    onChange([...list, v]);
    setDraft('');
  };
  return (
    <section className="ui-fields" data-testid="hiring-reject-reasons-settings">
      <h2 className="hr-panel-title">{t('settings.rejectReasons')}</h2>
      <p className="ui-help">{t('settings.rejectReasonsHelp')}</p>
      <ul className="hr-reason-list">
        {list.map((r, i) => (
          <li key={i} className="hr-reason-row">
            <input
              className="input"
              required
              maxLength={120}
              aria-label={t('settings.reasonN', { n: i + 1 })}
              value={r}
              onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <button type="button" className="btn btn-ghost btn-sm" aria-label={t('settings.removeReason', { name: r })} onClick={() => onChange(list.filter((_, j) => j !== i))}>
              {t('common.remove')}
            </button>
          </li>
        ))}
      </ul>
      {list.length === 0 && <p className="ui-help">{t('settings.noReasons')}</p>}
      {list.length < 30 && (
        <div className="hr-reason-row">
          <input
            className="input"
            maxLength={120}
            data-testid="hr-reason-new"
            aria-label={t('settings.newReason')}
            placeholder={t('settings.newReason')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <button type="button" className="btn btn-secondary btn-sm" data-testid="hr-reason-add" disabled={!draft.trim()} onClick={add}>
            {t('settings.addReason')}
          </button>
        </div>
      )}
      {value !== null && (
        <div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>
            {t('settings.resetReasons')}
          </button>
        </div>
      )}
      <label className="ui-check">
        <input type="checkbox" data-testid="hr-reason-required" checked={required} onChange={(e) => onRequired(e.target.checked)} />
        {t('settings.requireReason')}
      </label>
    </section>
  );
}

/** Cadena de aprobadores, en orden. Vacía = no hace falta aprobación de este tipo. */
function ApproverChain({ label, people, value, onChange, addLabel, removeLabel }: { label: string; people: Array<{ id: string; name: string }>; value: string[]; onChange: (v: string[]) => void; addLabel: string; removeLabel: string }) {
  const free = people.filter((p) => !value.includes(p.id));
  return (
    <div className="ui-field">
      <span className="label">{label}</span>
      {value.length > 0 && (
        <ol className="hr-chain">
          {value.map((id) => (
            <li key={id}>
              <span>{people.find((p) => p.id === id)?.name ?? id}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(value.filter((x) => x !== id))}>
                {removeLabel}
              </button>
            </li>
          ))}
        </ol>
      )}
      {free.length > 0 && value.length < 6 && (
        <select
          className="select"
          aria-label={`${label}: ${addLabel}`}
          value=""
          onChange={(e) => {
            if (e.target.value) onChange([...value, e.target.value]);
          }}
        >
          <option value="">{addLabel}</option>
          {free.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** El snippet de la lista de puestos para el sitio de la empresa, con Copiar. Solo con la página publicada y guardada. */
function EmbedCode({ careersUrl }: { careersUrl: string }) {
  const t = useTranslations('hiring');
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');
  const snippet = embedSnippet(careersUrl);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setState('copied');
    } catch {
      setState('error');
    }
    setTimeout(() => setState('idle'), 2000);
  };
  return (
    <div className="ui-field hr-embed" data-testid="hiring-embed">
      <span className="label" id="hiring-embed-label">
        {t('settings.embedTitle')}
      </span>
      <p className="ui-help">{t('settings.embedHelp')}</p>
      <div className="hr-embed-row">
        <textarea className="textarea hr-embed-code" data-testid="hiring-embed-code" aria-labelledby="hiring-embed-label" readOnly rows={3} value={snippet} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn btn-secondary" data-testid="hiring-embed-copy" onClick={copy}>
          {state === 'copied' ? t('settings.embedCopied') : t('settings.embedCopy')}
        </button>
      </div>
      <p className="ui-help">{t('settings.embedOptions')}</p>
      <p className={state === 'error' ? 'ui-help hr-error' : 'sr-only'} role="status">
        {state === 'copied' ? t('settings.embedCopied') : state === 'error' ? t('settings.embedCopyError') : null}
      </p>
    </div>
  );
}

export default function HiringSettings({ initial, defaultRejectReasons, canAdmin, careersUrl, repliesEnabled, people = [] }: { initial: SettingsDto; defaultRejectReasons: string[]; canAdmin: boolean; careersUrl: string; repliesEnabled: boolean; people?: Array<{ id: string; name: string }> }) {
  const t = useTranslations('hiring');
  const errText = useErrorText();
  const [toast, push] = useToast();
  const [s, setS] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(careersUrl);
  // Lo guardado (no lo que se está editando): el snippet solo sirve con la página publicada.
  const [savedPublished, setSavedPublished] = useState(initial.published);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await api<{ settings: SettingsDto }>('/api/hiring/settings', { method: 'PUT', json: s });
    setBusy(false);
    if (!res.ok) return push(errText(res.data.error), 'bad');
    setS(res.data.settings);
    setSavedPublished(res.data.settings.published);
    setUrl(careersUrl.replace(/\/careers\/[^/]+$/, `/careers/${res.data.settings.handle}`));
    push(t('common.saved'));
  };

  return (
    <div className="app-page ui-page hr-page hr-narrow">
      <PageHeader title={t('settings.title')} description={t('settings.desc')} />
      {!canAdmin && <p className="ui-help">{t('settings.adminOnly')}</p>}
      <form className="ui-fields" onSubmit={save}>
        <fieldset disabled={!canAdmin} className="ui-fields hr-fieldset-plain">
          <section className="ui-fields">
            <h2 className="hr-panel-title">{t('settings.careersPage')}</h2>
            <label className="ui-switch">
              <input type="checkbox" role="switch" checked={s.published} onChange={(e) => setS({ ...s, published: e.target.checked })} aria-label={t('settings.published')} />
              {t('settings.published')}
            </label>
            {s.published && (
              <p className="ui-help" data-testid="hiring-feed-url">
                {t('settings.feed')} <code>{url.replace(/\/careers\/([^/]+)$/, '/api/hiring/public/$1/feed')}</code>
              </p>
            )}
            <p className="ui-help">
              <a href={url} target="_blank" rel="noreferrer">
                {url}
              </a>
            </p>
            {savedPublished && <EmbedCode careersUrl={url} />}
            <div className="ui-fields-2">
              <label className="ui-field">
                <span className="label">{t('settings.handle')}</span>
                <input className="input" data-testid="hiring-handle" required pattern="[a-z0-9][a-z0-9\-]{1,39}" maxLength={40} value={s.handle} onChange={(e) => setS({ ...s, handle: e.target.value.toLowerCase() })} />
              </label>
              <label className="ui-field">
                <span className="label">{t('settings.company')}</span>
                <input className="input" required maxLength={80} value={s.company} onChange={(e) => setS({ ...s, company: e.target.value })} />
              </label>
              <label className="ui-field">
                <span className="label">{t('settings.language')}</span>
                <select className="select" value={s.locale} onChange={(e) => setS({ ...s, locale: e.target.value })}>
                  <option value="en">English</option>
                  <option value="es">Español</option>
                  <option value="pt">Português</option>
                </select>
              </label>
              <label className="ui-field">
                <span className="label">{t('settings.color')}</span>
                <input className="input hr-color" type="color" value={s.color ?? '#111111'} onChange={(e) => setS({ ...s, color: e.target.value })} />
              </label>
            </div>
            <label className="ui-field">
              <span className="label">{t('settings.intro')}</span>
              <textarea className="textarea" rows={4} maxLength={2000} value={s.intro} onChange={(e) => setS({ ...s, intro: e.target.value })} />
            </label>
            <p className="ui-help">{t('settings.brandHelp')}</p>
          </section>
          <section className="ui-fields">
            <h2 className="hr-panel-title">{t('settings.emails')}</h2>
            <label className="ui-check">
              <input type="checkbox" checked={s.membersCreateJobs} onChange={(e) => setS({ ...s, membersCreateJobs: e.target.checked })} />
              {t('settings.membersCreateJobs')}
            </label>
            <label className="ui-check">
              <input type="checkbox" checked={s.autoAck} onChange={(e) => setS({ ...s, autoAck: e.target.checked })} />
              {t('settings.autoAck')}
            </label>
            <p className="ui-help">{repliesEnabled ? t('settings.repliesOn') : t('settings.repliesOff')}</p>
          </section>
          {canAdmin && (
            <section className="ui-fields" data-testid="hiring-approvers">
              <h2 className="hr-panel-title">{t('settings.approvals')}</h2>
              <p className="ui-help">{t('settings.approvalsHelp')}</p>
              <ApproverChain label={t('settings.jobApprovers')} people={people} value={s.jobApprovers} onChange={(jobApprovers) => setS({ ...s, jobApprovers })} addLabel={t('settings.addApprover')} removeLabel={t('common.remove')} />
              <ApproverChain label={t('settings.offerApprovers')} people={people} value={s.offerApprovers} onChange={(offerApprovers) => setS({ ...s, offerApprovers })} addLabel={t('settings.addApprover')} removeLabel={t('common.remove')} />
            </section>
          )}
          {canAdmin && (
            <RejectReasonsEditor
              value={s.rejectReasons}
              defaults={defaultRejectReasons}
              required={s.requireRejectReason}
              onChange={(rejectReasons) => setS({ ...s, rejectReasons })}
              onRequired={(requireRejectReason) => setS({ ...s, requireRejectReason })}
            />
          )}
          {canAdmin && <CandidateFieldsEditor value={s.candidateFields} onChange={(candidateFields) => setS({ ...s, candidateFields })} />}
          <section className="ui-fields">
            <h2 className="hr-panel-title">{t('settings.privacy')}</h2>
            <label className="ui-field">
              <span className="label">{t('settings.retention')}</span>
              <select className="select" value={s.retentionMonths} onChange={(e) => setS({ ...s, retentionMonths: Number(e.target.value) })}>
                {[0, 6, 12, 18, 24, 36].map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? t('settings.retentionOff') : t('settings.months', { count: m })}
                  </option>
                ))}
              </select>
              <span className="ui-help">{t('settings.retentionHelp')}</span>
            </label>
            {canAdmin && <HiringTrash onNotice={push} />}
            <label className="ui-field">
              <span className="label">{t('settings.consentText')}</span>
              <textarea className="textarea" rows={3} maxLength={1000} placeholder={t('apply.consentDefault', { company: s.company })} value={s.consentText} onChange={(e) => setS({ ...s, consentText: e.target.value })} />
            </label>
          </section>
          <div className="hr-actions-row">
            <button type="submit" className="btn btn-primary" data-testid="hiring-settings-save" disabled={busy}>
              {t('common.save')}
            </button>
          </div>
        </fieldset>
      </form>
      {toast}
    </div>
  );
}
