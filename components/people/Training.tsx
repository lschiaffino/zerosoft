'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { EmployeeTraining, TrainingReportRow, TrainingStatus, TrainingType } from '@/lib/people-training';
import { api, Dialog, Field, useDay, useErrorText, useNumber, useToast } from './people-ui';
import { Loading, LoadError, useLoad } from './ProfileSections';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const TONE: Record<TrainingStatus, string> = { done: 'badge-ok', due: 'badge-warn', overdue: 'badge-bad' };

function StatusBadge({ status }: { status: TrainingStatus }) {
  const t = useTranslations('people.training');
  return (
    <span className={`badge ${TONE[status]}`} data-status={status}>
      {t(`status.${status}`)}
    </span>
  );
}

/** Diálogo para registrar un curso completado. */
function RecordDialog({ employeeId, options, initialType, onClose, onDone }: { employeeId: string; options: Array<{ id: string; name: string }>; initialType: string; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('people');
  const errText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await api(`/api/people/employees/${employeeId}/trainings`, {
      method: 'POST',
      json: { typeId: fd.get('typeId'), completedOn: fd.get('completedOn'), hours: fd.get('hours'), instructor: fd.get('instructor'), notes: fd.get('notes') },
    });
    setBusy(false);
    if (!res.ok) return setError(errText(res.data.error));
    onDone();
  };
  return (
    <Dialog open title={t('training.record')} onClose={onClose}>
      <form onSubmit={submit} data-testid="people-training-form">
        <div className="ui-modal-body ui-fields">
          {error && (
            <p className="ppl-error" role="alert">
              {error}
            </p>
          )}
          <Field label={t('training.course')} htmlFor="trn-type">
            <select id="trn-type" name="typeId" className="select" defaultValue={initialType || options[0]?.id} required autoFocus>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="ui-fields-2">
            <Field label={t('training.completedOn')} htmlFor="trn-date">
              <input id="trn-date" name="completedOn" type="date" className="input" required max={today()} defaultValue={today()} />
            </Field>
            <Field label={t('training.hours')} htmlFor="trn-hours">
              <input id="trn-hours" name="hours" type="number" className="input" min={0} max={10000} step="0.25" inputMode="decimal" />
            </Field>
          </div>
          <Field label={t('training.instructor')} htmlFor="trn-instructor">
            <input id="trn-instructor" name="instructor" className="input" maxLength={120} />
          </Field>
          <Field label={t('training.notes')} htmlFor="trn-notes">
            <textarea id="trn-notes" name="notes" className="textarea" maxLength={2000} rows={3} />
          </Field>
        </div>
        <div className="ui-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Pestaña Capacitaciones de la ficha. */
export function TrainingSection({ employeeId, hr }: { employeeId: string; hr: boolean }) {
  const t = useTranslations('people');
  const day = useDay();
  const num = useNumber();
  const errText = useErrorText();
  const [toast, push] = useToast();
  const data = useLoad<EmployeeTraining>(`/api/people/employees/${employeeId}/trainings`);
  const [recording, setRecording] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (data.error) return <LoadError retry={data.reload} />;
  if (!data.data) return <Loading />;
  const { trainings, records, recordable } = data.data;
  const names = new Map(trainings.map((s) => [s.type.id, s.type.name]));
  for (const r of recordable) names.set(r.id, r.name);
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const res = await api(`/api/people/training-records/${removing}`, { method: 'DELETE' });
    setBusy(false);
    setRemoving(null);
    if (!res.ok) return push(errText(res.data.error), 'bad');
    data.reload();
  };
  const when = (s: (typeof trainings)[number]) => {
    if (s.status === 'done') return s.dueOn ? t('training.validUntil', { date: day(s.dueOn) }) : t('training.completed', { date: day(s.lastCompleted ?? '') });
    if (!s.dueOn) return t('training.noDueDate');
    return s.status === 'overdue' ? t('training.overdueSince', { date: day(s.dueOn) }) : t('training.dueBy', { date: day(s.dueOn) });
  };
  return (
    <div className="ppl-stack" data-testid="people-training">
      {toast}
      <section className="ppl-panel">
        <div className="ppl-panel-head">
          <h2 className="ppl-panel-title">{t('training.title')}</h2>
          {recordable.length > 0 && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setRecording('')} data-testid="people-training-record">
              {t('training.record')}
            </button>
          )}
        </div>
        {trainings.length === 0 ? (
          <EmptyState
            compact
            quiet
            body={hr ? t('training.emptyHr') : t('training.empty')}
            action={hr ? { label: t('training.manage'), href: '/app/people/settings?tab=training' } : undefined}
          />
        ) : (
          <ul className="ppl-list">
            {trainings.map((s) => (
              <li key={s.type.id} className="ppl-row ppl-training-row" data-testid="people-training-item" data-status={s.status}>
                <span className="ppl-training-main">
                  <span className="ppl-training-name">
                    {s.type.url ? (
                      <a href={s.type.url} target="_blank" rel="noreferrer noopener">
                        {s.type.name}
                      </a>
                    ) : (
                      <strong>{s.type.name}</strong>
                    )}
                    {s.type.category && <span className="ppl-muted"> · {s.type.category}</span>}
                  </span>
                  <span className="ppl-hint">{when(s)}</span>
                </span>
                <span className="ppl-actions">
                  <StatusBadge status={s.status} />
                  {s.canRecord && s.status !== 'done' && (
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRecording(s.type.id)} aria-label={t('training.recordOne', { name: s.type.name })}>
                      {t('training.markDone')}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="ppl-panel">
        <h2 className="ppl-panel-title">{t('training.history')}</h2>
        {records.length === 0 ? (
          <EmptyState compact quiet body={t('training.noHistory')} />
        ) : (
          <div className="table-wrap">
            <table className="table ppl-table" data-testid="people-training-history">
              <thead>
                <tr>
                  <th scope="col">{t('training.course')}</th>
                  <th scope="col">{t('training.completedOn')}</th>
                  <th scope="col" className="num ppl-hide-sm">
                    {t('training.hours')}
                  </th>
                  <th scope="col" className="ppl-hide-sm">
                    {t('training.instructor')}
                  </th>
                  <th scope="col">
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id} data-testid="people-training-record-row">
                    <th scope="row">
                      {names.get(r.typeId) ?? ''}
                      {r.notes && <span className="ppl-hint ppl-training-note">{r.notes}</span>}
                    </th>
                    <td>{day(r.completedOn)}</td>
                    <td className="num ppl-hide-sm">{r.hours == null ? '' : num(r.hours, 2)}</td>
                    <td className="ppl-hide-sm">{r.instructor}</td>
                    <td className="ppl-actions">
                      {r.canDelete && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRemoving(r.id)}>
                          {t('common.delete')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {recording !== null && (
        <RecordDialog
          employeeId={employeeId}
          options={recordable}
          initialType={recording || trainings.find((s) => s.status !== 'done' && s.canRecord)?.type.id || ''}
          onClose={() => setRecording(null)}
          onDone={() => {
            setRecording(null);
            push(t('common.saved'));
            data.reload();
          }}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('training.deleteRecordTitle')}
        body={t('training.deleteRecordBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

/** Ajustes › Capacitaciones: los cursos del workspace. */
export function TrainingSettings() {
  const t = useTranslations('people');
  const errText = useErrorText();
  const [toast, push] = useToast();
  const list = useLoad<{ types: TrainingType[] }>('/api/people/trainings');
  const [editing, setEditing] = useState<TrainingType | 'new' | null>(null);
  const [required, setRequired] = useState(false);
  const [removing, setRemoving] = useState<TrainingType | null>(null);
  const [busy, setBusy] = useState(false);
  const open = (v: TrainingType | 'new') => {
    setRequired(v !== 'new' && v.required);
    setEditing(v);
  };
  const current = editing && editing !== 'new' ? editing : null;
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.currentTarget);
    const body = {
      name: fd.get('name'),
      category: fd.get('category'),
      required: fd.get('required') === 'on',
      renewMonths: fd.get('renewMonths') || null,
      dueDays: fd.get('dueDays') || null,
      url: fd.get('url'),
      selfComplete: fd.get('selfComplete') === 'on',
    };
    setBusy(true);
    const res = current ? await api(`/api/people/trainings/${current.id}`, { method: 'PATCH', json: body }) : await api('/api/people/trainings', { method: 'POST', json: body });
    setBusy(false);
    if (!res.ok) return push(errText(res.data.error), 'bad');
    setEditing(null);
    push(t('common.saved'));
    list.reload();
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const res = await api(`/api/people/trainings/${removing.id}`, { method: 'DELETE' });
    setBusy(false);
    setRemoving(null);
    if (!res.ok) return push(errText(res.data.error), 'bad');
    list.reload();
  };
  const renewText = (x: TrainingType) => (x.renewMonths ? t('training.everyMonths', { n: x.renewMonths }) : t('training.once'));
  return (
    <section className="ppl-panel" data-testid="people-training-types">
      {toast}
      <div className="ppl-panel-head">
        <h2 className="ppl-panel-title">{t('settings.tabs.training')}</h2>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => open('new')} data-testid="people-training-new">
          {t('training.newCourse')}
        </button>
      </div>
      <p className="ppl-hint">{t('training.settingsHint')}</p>
      {list.error ? (
        <LoadError retry={list.reload} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.types.length === 0 ? (
        <EmptyState compact quiet body={t('training.noCourses')} />
      ) : (
        <ul className="ppl-list">
          {list.data.types.map((x) => (
            <li key={x.id} className="ppl-row ppl-training-row" data-testid="people-training-type">
              <span className="ppl-training-main">
                <span className="ppl-training-name">
                  <strong>{x.name}</strong>
                  {x.category && <span className="ppl-muted"> · {x.category}</span>}
                </span>
                <span className="ppl-hint">
                  {renewText(x)}
                  {x.required && ` · ${x.dueDays ? t('training.requiredWithin', { n: x.dueDays }) : t('training.requiredFirstDay')}`}
                  {x.selfComplete && ` · ${t('training.selfShort')}`}
                </span>
              </span>
              <span className="ppl-actions">
                {x.required && <span className="badge badge-outline">{t('training.required')}</span>}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => open(x)} aria-label={t('training.editOne', { name: x.name })}>
                  {t('common.edit')}
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRemoving(x)} aria-label={t('training.deleteOne', { name: x.name })}>
                  {t('common.delete')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={editing !== null} title={current ? current.name : t('training.newCourse')} onClose={() => setEditing(null)}>
        <form onSubmit={save} data-testid="people-training-type-form">
          <div className="ui-modal-body ui-fields">
            <Field label={t('training.courseName')} htmlFor="trt-name">
              <input id="trt-name" name="name" className="input" required maxLength={80} defaultValue={current?.name ?? ''} autoFocus />
            </Field>
            <Field label={t('training.category')} htmlFor="trt-category" hint={t('training.categoryHint')}>
              <input id="trt-category" name="category" className="input" maxLength={60} defaultValue={current?.category ?? ''} />
            </Field>
            <Field label={t('training.renew')} htmlFor="trt-renew" hint={t('training.renewHint')}>
              <input id="trt-renew" name="renewMonths" type="number" className="input" min={1} max={120} step={1} defaultValue={current?.renewMonths ?? ''} />
            </Field>
            <label className="ppl-check">
              <input type="checkbox" name="required" checked={required} onChange={(e) => setRequired(e.target.checked)} />
              <span>{t('training.requiredLabel')}</span>
            </label>
            {required && (
              <Field label={t('training.dueDays')} htmlFor="trt-due" hint={t('training.dueDaysHint')}>
                <input id="trt-due" name="dueDays" type="number" className="input" min={0} max={730} step={1} defaultValue={current?.dueDays ?? ''} />
              </Field>
            )}
            <Field label={t('training.link')} htmlFor="trt-url" hint={t('training.linkHint')}>
              <input id="trt-url" name="url" type="url" className="input" maxLength={500} defaultValue={current?.url ?? ''} placeholder="https://" />
            </Field>
            <label className="ppl-check">
              <input type="checkbox" name="selfComplete" defaultChecked={current?.selfComplete ?? false} />
              <span>{t('training.selfComplete')}</span>
            </label>
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t('common.save')}
            </button>
          </div>
        </form>
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        title={t('training.deleteCourseTitle', { name: removing?.name ?? '' })}
        body={t('training.deleteCourseBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}

/** Reportes › Capacitaciones: lo pendiente y lo vencido de todos. */
export function TrainingReport() {
  const t = useTranslations('people');
  const day = useDay();
  const rep = useLoad<{ report: { rows: TrainingReportRow[]; overdue: number; due: number; types: number } }>('/api/people/trainings?report=1');
  return (
    <section className="ppl-panel" data-testid="people-training-report">
      <h2 className="ppl-panel-title">{t('training.reportTitle')}</h2>
      {rep.error ? (
        <LoadError retry={rep.reload} />
      ) : !rep.data ? (
        <Loading />
      ) : rep.data.report.types === 0 ? (
        <EmptyState
          compact
          quiet
          body={t('training.noCourses')}
          action={{ label: t('training.manage'), href: '/app/people/settings?tab=training' }}
        />
      ) : rep.data.report.rows.length === 0 ? (
        <EmptyState compact quiet body={t('training.reportClean')} />
      ) : (
        <>
          <p className="ppl-hint" data-testid="people-training-summary">
            {t('training.reportSummary', { overdue: rep.data.report.overdue, due: rep.data.report.due })}
          </p>
          <div className="table-wrap">
            <table className="table ppl-table">
              <thead>
                <tr>
                  <th scope="col">{t('fields.name')}</th>
                  <th scope="col">{t('training.course')}</th>
                  <th scope="col">{t('training.dueOn')}</th>
                </tr>
              </thead>
              <tbody>
                {rep.data.report.rows.map((r) => (
                  <tr key={`${r.employeeId}:${r.typeId}`} data-testid="people-training-report-row" data-status={r.status}>
                    <th scope="row">
                      <Link href={`/app/people/${r.employeeId}?tab=training`}>{r.name}</Link>
                    </th>
                    <td>{r.training}</td>
                    <td>
                      <span className="ppl-training-due">
                        <span>{r.dueOn ? day(r.dueOn) : t('training.noDueDate')}</span>
                        <StatusBadge status={r.status} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
