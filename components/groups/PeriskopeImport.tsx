'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PeriskopeKind, PeriskopeResult } from '@/lib/groups-periskope';
import type { PeriskopeApiResult } from '@/lib/groups-periskope-api';
import type { HistoryStatusDto } from '@/lib/groups-periskope-history';
import { api, useErrorText } from './ui';

const MAX_BYTES = 4 * 1024 * 1024;

const KINDS: PeriskopeKind[] = ['chats', 'contacts', 'labels', 'quick_replies'];

/**
 * Ajustes › Migrar: traer de Periskope. Con la clave de su API (lo
 * recomendado): etiquetas, asignado y propiedades de los chats, etiquetas de
 * contactos, tickets y notas privadas. Con CSV: lo mismo de chats y contactos
 * más etiquetas y respuestas rápidas (que la API no expone). En los dos,
 * primero una vista previa (no escribe), después importar.
 */
export default function PeriskopeImport() {
  const t = useTranslations('groups');
  return (
    <div className="ui-fields" data-testid="periskope-import">
      <p className="ui-help">{t('migrate.intro')}</p>
      <section className="ui-section" aria-labelledby="psk-api-h">
        <div className="ui-section-body">
          <div className="ui-section-head">
            <h2 className="ui-section-title" id="psk-api-h">
              {t('migrate.api.title')}
            </h2>
          </div>
          <PeriskopeApiImport />
        </div>
      </section>
      <section className="ui-section" aria-labelledby="psk-hist-h">
        <div className="ui-section-body">
          <div className="ui-section-head">
            <h2 className="ui-section-title" id="psk-hist-h">
              {t('migrate.history.title')}
            </h2>
          </div>
          <PeriskopeHistory />
        </div>
      </section>
      <section className="ui-section" aria-labelledby="psk-csv-h">
        <div className="ui-section-body">
          <div className="ui-section-head">
            <h2 className="ui-section-title" id="psk-csv-h">
              {t('migrate.csvTitle')}
            </h2>
          </div>
          <PeriskopeCsvImport />
        </div>
      </section>
    </div>
  );
}

/** Por API: la clave se manda en cada pedido y no se guarda. */
function PeriskopeApiImport() {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PeriskopeApiResult | null>(null);

  async function run(preview: boolean) {
    setBusy(true);
    setError('');
    const res = await api<PeriskopeApiResult>('/api/groups/periskope', { body: { source: 'api', key, preview } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    setResult(res.data);
  }

  const total = result ? result.chats.applied + result.contacts.applied + result.tickets.applied + result.notes.applied : 0;
  // Los avisos por motivo, con cuántas veces (en la API no hay "fila N" que sirva).
  const reasons = new Map<string, number>();
  if (result) {
    for (const i of [...result.chats.issues, ...result.contacts.issues, ...result.tickets.issues, ...result.notes.issues]) {
      const [base, detail] = i.reason.split(':');
      const n = base === 'notes_chat_not_found' ? Number(detail) || 1 : 1;
      const k = base === 'notes_chat_not_found' ? 'chat_not_found' : base;
      reasons.set(k, (reasons.get(k) ?? 0) + n);
    }
  }
  const reasonText = (base: string) => (t.has(`migrate.issues.${base}`) ? t(`migrate.issues.${base}`, { detail: '' }) : base);

  return (
    <div className="ui-fields">
      <ol className="gr-steps">
        <li>{t('migrate.step1')}</li>
        <li>{t('migrate.api.step2')}</li>
        <li>{t('migrate.api.step3')}</li>
      </ol>
      <label className="ui-field">
        <span className="label">{t('migrate.api.key')}</span>
        <input
          className="input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          data-testid="periskope-api-key"
          onChange={(e) => {
            setKey(e.target.value);
            setResult(null);
          }}
        />
        <span className="ui-help">{t('migrate.api.keyHelp')}</span>
      </label>
      <div className="gr-inline-form">
        <button type="button" className="btn btn-secondary" data-testid="periskope-api-preview" disabled={!key.trim() || busy} onClick={() => void run(true)}>
          {t('migrate.preview')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="periskope-api-run"
          disabled={!key.trim() || busy || !result?.dryRun || total === 0}
          onClick={() => void run(false)}
          aria-busy={busy || undefined}
        >
          {t('migrate.import')}
        </button>
      </div>
      {busy && (
        <p className="ui-help" role="status">
          {t('migrate.api.working')}
        </p>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div
          className={`gr-banner gr-import-result${total ? ' is-ok' : ' is-warn'}`}
          role="status"
          data-testid="periskope-api-result"
          data-dry-run={result.dryRun ? '1' : '0'}
          data-applied={total}
          data-tickets={result.tickets.applied}
          data-notes={result.notes.applied}
        >
          <strong>{result.dryRun ? t('migrate.api.previewTitle') : t('migrate.api.doneTitle')}</strong>
          <ul>
            <li>{t('migrate.api.chats', { applied: result.chats.applied, rows: result.chats.rows })}</li>
            <li>{t('migrate.api.contacts', { applied: result.contacts.applied, rows: result.contacts.rows })}</li>
            <li>{t('migrate.api.tickets', { applied: result.tickets.applied, found: result.tickets.found, existing: result.tickets.existing })}</li>
            <li>{t('migrate.api.notes', { applied: result.notes.applied, found: result.notes.found, existing: result.notes.existing })}</li>
            <li>
              {t('migrate.api.created', {
                labels: result.chats.created.labels + result.contacts.created.labels,
                properties: result.properties.created,
              })}
            </li>
          </ul>
          {result.truncated && <span>{t('migrate.api.truncated')}</span>}
          {reasons.size > 0 && (
            <ul data-testid="periskope-api-issues">
              {[...reasons].map(([base, n]) => (
                <li key={base}>{t('migrate.api.issue', { n, reason: reasonText(base) })}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Chats y contactos: qué cambia en cada fila, para revisar antes de importar. */
function ChangesTable({ result }: { result: PeriskopeResult }) {
  const t = useTranslations('groups');
  const changes = result.changes ?? [];
  const more = result.changesMore ?? 0;
  const unchanged = result.unchanged ?? 0;
  if (changes.length === 0 && unchanged === 0) return null;
  return (
    <div className="gr-import-changes" data-testid="periskope-changes">
      {changes.length > 0 && (
        <>
          <span>{t(result.dryRun ? 'migrate.changes.titlePreview' : 'migrate.changes.titleDone')}</span>
          <div className="gr-import-changes-scroll">
            <table className="gr-import-changes-table">
              <thead>
                <tr>
                  <th scope="col">{t('migrate.changes.row')}</th>
                  <th scope="col">{t('migrate.changes.chat')}</th>
                  <th scope="col">{t('migrate.changes.what')}</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((c) => (
                  <tr key={c.line} data-testid="periskope-change" data-line={c.line}>
                    <td className="num">{c.line}</td>
                    <td className="gr-import-changes-chat">
                      {c.chats.join(', ')}
                      {c.more > 0 && ` ${t('migrate.changes.more', { n: c.more })}`}
                    </td>
                    <td>
                      <ul className="gr-import-changes-list">
                        {c.labels.length > 0 && <li data-kind="labels">{t('migrate.changes.labels', { names: c.labels.join(', ') })}</li>}
                        {c.properties.map((pr) => (
                          <li key={pr.name} data-kind="property">
                            {t('migrate.changes.property', { name: pr.name, value: pr.value })}
                          </li>
                        ))}
                        {c.assignee && <li data-kind="assignee">{t('migrate.changes.assignee', { name: c.assignee })}</li>}
                        {c.name && <li data-kind="name">{t('migrate.changes.name', { name: c.name })}</li>}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more > 0 && <span>{t('migrate.changes.moreRows', { n: more })}</span>}
        </>
      )}
      {unchanged > 0 && <span data-testid="periskope-unchanged">{t('migrate.changes.unchanged', { n: unchanged })}</span>}
    </div>
  );
}

/** Por CSV: un archivo por tipo. */
function PeriskopeCsvImport() {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [kind, setKind] = useState<PeriskopeKind>('labels');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PeriskopeResult | null>(null);

  async function run(preview: boolean) {
    setBusy(true);
    setError('');
    const res = await api<PeriskopeResult>('/api/groups/periskope', { body: { kind, csv, preview } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    setResult(res.data);
  }

  const issueText = (reason: string) => {
    const [base, detail] = reason.split(':');
    return t.has(`migrate.issues.${base}`) ? t(`migrate.issues.${base}`, { detail: detail ?? '' }) : reason;
  };

  return (
    <div className="ui-fields">
      <ol className="gr-steps">
        <li>{t('migrate.step1')}</li>
        <li>{t('migrate.step2')}</li>
        <li>{t('migrate.step3')}</li>
      </ol>
      <label className="ui-field">
        <span className="label">{t('migrate.kind')}</span>
        <select
          className="select"
          value={kind}
          data-testid="periskope-kind"
          onChange={(e) => {
            setKind(e.target.value as PeriskopeKind);
            setResult(null);
          }}
        >
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`migrate.kinds.${k}`)}
            </option>
          ))}
        </select>
        <span className="ui-help">{t(`migrate.columns.${kind}`)}</span>
      </label>
      <label className="ui-field">
        <span className="label">{t('migrate.file')}</span>
        <input
          className="input"
          type="file"
          accept=".csv,text/csv"
          data-testid="periskope-file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            setResult(null);
            if (!f) return;
            setError('');
            if (f.size > MAX_BYTES) return setError(t('migrate.tooBig'));
            setFileName(f.name);
            setCsv(await f.text());
          }}
        />
        {fileName && <span className="ui-help">{fileName}</span>}
      </label>
      <details>
        <summary>{t('migrate.paste')}</summary>
        <textarea
          className="input gr-mono"
          rows={6}
          value={csv}
          data-testid="periskope-csv"
          onChange={(e) => {
            setCsv(e.target.value);
            setResult(null);
          }}
          aria-label={t('migrate.paste')}
        />
      </details>
      <div className="gr-inline-form">
        <button type="button" className="btn btn-secondary" data-testid="periskope-preview" disabled={!csv.trim() || busy} onClick={() => void run(true)}>
          {t('migrate.preview')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-testid="periskope-import-run"
          disabled={!csv.trim() || busy || !result?.dryRun || result.applied === 0} onClick={() => void run(false)} aria-busy={busy || undefined}>
          {t('migrate.import')}
        </button>
      </div>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div
          className={`gr-banner gr-import-result${result.applied ? ' is-ok' : ' is-warn'}`}
          role="status"
          data-testid="periskope-result"
          data-dry-run={result.dryRun ? '1' : '0'}
          data-applied={result.applied}
          data-rows={result.rows}
        >
          <strong>
            {result.dryRun ? t('migrate.previewResult', { applied: result.applied, rows: result.rows }) : t('migrate.done', { applied: result.applied, rows: result.rows })}
          </strong>
          {result.created.labels > 0 && <span>{t('migrate.createdLabels', { labels: result.created.labels })}</span>}
          {result.created.quickReplies > 0 && <span>{t('migrate.createdReplies', { replies: result.created.quickReplies })}</span>}
          {result.ignoredColumns.length > 0 && <span>{t('migrate.ignored', { cols: result.ignoredColumns.join(', ') })}</span>}
          {result.changes && <ChangesTable result={result} />}
          {result.issues.length > 0 && (
            <ul>
              {result.issues.slice(0, 20).map((i) => (
                <li key={`${i.line}-${i.reason}`}>{t('migrate.issueLine', { line: i.line, reason: issueText(i.reason) })}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Historial de mensajes: un trabajo en segundo plano y retomable. Con esta
 * pantalla abierta empuja una tanda cada pocos segundos; cerrada, sigue el
 * cron de cada minuto.
 */
function PeriskopeHistory() {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [key, setKey] = useState('');
  const [media, setMedia] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [st, setSt] = useState<HistoryStatusDto | null>(null);
  const active = st?.status === 'queued' || st?.status === 'running';
  const pushing = useRef(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/groups/periskope').catch(() => null);
    if (res?.ok) setSt(((await res.json()) as { history: HistoryStatusDto | null }).history);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(async () => {
      if (pushing.current) return;
      pushing.current = true;
      const res = await api<{ history: HistoryStatusDto | null }>('/api/groups/periskope', { body: { source: 'history', action: 'continue' } });
      pushing.current = false;
      if (res.data) setSt(res.data.history);
    }, 4000);
    return () => window.clearInterval(id);
  }, [active]);

  async function act(action: 'start' | 'cancel' | 'resume') {
    setBusy(true);
    setError('');
    const res = await api<{ history: HistoryStatusDto | null }>('/api/groups/periskope', { body: { source: 'history', action, key, includeMedia: media } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    setSt(res.data.history);
    if (action === 'start') setKey('');
  }

  const pct = st && st.chatsTotal > 0 ? Math.min(100, Math.round((st.chatsDone / st.chatsTotal) * 100)) : 0;
  return (
    <div className="ui-fields" data-testid="periskope-history">
      <p className="ui-help">{t('migrate.history.intro')}</p>
      <ul className="ui-help gr-steps">
        <li>{t('migrate.history.what')}</li>
        <li>{t('migrate.history.private')}</li>
        <li>{t('migrate.history.limits')}</li>
      </ul>
      {!active && (
        <>
          <label className="ui-field">
            <span className="label">{t('migrate.api.key')}</span>
            <input className="input" type="password" autoComplete="off" spellCheck={false} value={key} data-testid="periskope-history-key" onChange={(e) => setKey(e.target.value)} />
            <span className="ui-help">{t('migrate.history.keyHelp')}</span>
          </label>
          <label className="ui-field" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
            <input type="checkbox" checked={media} onChange={(e) => setMedia(e.target.checked)} data-testid="periskope-history-media" />
            <span>{t('migrate.history.media')}</span>
          </label>
          <div className="gr-inline-form">
            <button type="button" className="btn btn-primary gr-pk-start" data-testid="periskope-history-start" disabled={!key.trim() || busy} onClick={() => void act('start')} aria-busy={busy || undefined}>
              {t('migrate.history.start')}
            </button>
            {st?.status === 'error' && st.error !== 'periskope_auth' && (
              <button type="button" className="btn btn-secondary" data-testid="periskope-history-resume" disabled={busy} onClick={() => void act('resume')}>
                {t('migrate.history.resume')}
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {st && (
        <div className={`gr-banner gr-import-result${st.status === 'done' ? ' is-ok' : st.status === 'error' ? ' is-warn' : ''}`} role="status" data-testid="periskope-history-status" data-status={st.status} data-messages={st.messages} data-chats-done={st.chatsDone}>
          <strong>{t(`migrate.history.state.${st.status}`)}</strong>
          {st.chatsTotal > 0 && <progress value={pct} max={100} aria-label={t('migrate.history.progress')} style={{ width: '100%' }} />}
          <ul>
            <li>{t('migrate.history.chats', { done: st.chatsDone, total: st.chatsTotal, skipped: st.chatsSkipped })}</li>
            <li>{t('migrate.history.messages', { n: st.messages, dup: st.duplicates })}</li>
            <li>{t('migrate.history.files', { saved: st.mediaSaved, failed: st.mediaFailed })}</li>
            <li>{t('migrate.history.extras', { reactions: st.reactions, notes: st.notes })}</li>
          </ul>
          {st.error && st.status !== 'done' && <span>{t.has(`errors.${st.error}`) ? t(`errors.${st.error}`) : st.error}</span>}
          {active && (
            <button type="button" className="btn btn-secondary" data-testid="periskope-history-cancel" disabled={busy} onClick={() => void act('cancel')}>
              {t('migrate.history.cancel')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
