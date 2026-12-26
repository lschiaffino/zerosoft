'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import type { ImportResult } from '@/lib/crm';
import {
  CSV_PRESETS,
  CUSTOM_PREFIX,
  MULTI_IMPORT_OBJECTS,
  finalizeMultiRow,
  finalizeRow,
  guessMapping,
  guessMultiMapping,
  importTargets,
  multiImportTargets,
  mappingToObject,
  parseCsv,
  presetColumnsMapping,
  presetMapping,
  type CsvPreset,
  type ImportEntity as Entity,
  type MappableCustomField,
  type MultiImportObject,
  splitMultiTarget,
} from './csv';
import { IMPORT_DONE_EVENT } from './import-events';
import type { XlsxBook, XlsxError } from '@/lib/crm-xlsx';

/** Filas de datos que acepta el import (app/api/crm/import). */
const MAX_IMPORT_ROWS = 5000;

/** Tipos que admiten valor único (lib/crm-custom-fields.ts, UNIQUE_FIELD_TYPES). */
const UNIQUE_TYPES: ReadonlySet<string> = new Set(['text', 'number', 'url', 'phone']);

interface SavedPreset {
  id: string;
  name: string;
  mapping: Record<string, string>;
}

/** Objeto del import: uno, o varios en un archivo (contactos, empresas y deals; lib/crm-import-multi.ts). */
type PanelEntity = Entity | 'multi';

/** Lo que trae la respuesta de un import de varios objetos, por objeto. */
type ObjectCounts = Partial<Record<MultiImportObject, { total: number; created: number; updated: number; skipped: number; errors: number }>>;

/** Preset de mapeo elegido: auto-detect, el export de otro CRM o uno guardado (id). */
type PresetChoice = 'auto' | CsvPreset | string;

/** Import en 3 pasos: pegar/elegir CSV o Excel → mapear columnas → resultado. */
export default function ImportPanel() {
  const t = useTranslations('crm');
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [entity, setEntity] = useState<PanelEntity>('contacts');
  const multi = entity === 'multi';
  const [raw, setRaw] = useState('');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<string[]>([]);
  const [mode, setMode] = useState<'skip' | 'update'>('skip');
  // Propiedad única que encuentra el registro a actualizar ('' = la clave de siempre).
  const [matchField, setMatchField] = useState('');
  const [result, setResult] = useState<(ImportResult & { objects?: ObjectCounts }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customFields, setCustomFields] = useState<MappableCustomField[]>([]);
  // Varios objetos: las propiedades propias de cada uno.
  const [multiCustom, setMultiCustom] = useState<Partial<Record<MultiImportObject, MappableCustomField[]>>>({});
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [preset, setPreset] = useState<PresetChoice>('auto');
  const [presetName, setPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState<string | null>(null);
  // Excel: el libro abierto (lib/crm-xlsx.ts), sus hojas y la elegida.
  const book = useRef<XlsxBook | null>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheet, setSheet] = useState(0);
  const [reading, setReading] = useState(false);
  /** Sube con cada archivo elegido: lo que termina de leerse de uno anterior no pisa al nuevo. */
  const fileSeq = useRef(0);

  // Custom fields y presets guardados de la entidad elegida.
  useEffect(() => {
    let cancelled = false;
    // Solo las que la persona edita: las de solo lectura y las calculadas no se importan.
    const editable = (object: Entity): Promise<MappableCustomField[]> =>
      fetch(`/api/crm/custom-fields?entity=${object}`)
        .then((r) => (r.ok ? r.json() : { rows: [] }))
        .then((d: { rows: Array<{ name: string; label: string; type?: string; is_unique?: number; access?: string }> }) =>
          d.rows
            .filter((f) => !f.access || f.access === 'edit')
            .map((f) => ({ name: f.name, label: f.label, unique: !!f.is_unique && UNIQUE_TYPES.has(f.type ?? '') })),
        )
        .catch(() => []);
    if (entity === 'multi') {
      // Varios objetos: las propias de los tres, sin mapeos guardados.
      void Promise.all(MULTI_IMPORT_OBJECTS.map((o) => editable(o))).then((lists) => {
        if (cancelled) return;
        setMultiCustom(Object.fromEntries(MULTI_IMPORT_OBJECTS.map((o, i) => [o, lists[i]])));
        setPresets([]);
      });
      return () => {
        cancelled = true;
      };
    }
    // Las actividades no tienen propiedades propias: la ruta responde 400 y la lista queda vacía.
    void editable(entity).then((list) => {
      if (!cancelled) setCustomFields(list);
    });
    fetch(`/api/crm/import/presets?entity=${entity}`)
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((d: { rows: SavedPreset[] }) => {
        if (!cancelled) setPresets(d.rows);
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [entity]);

  // Otro objeto, o llegaron sus campos propios: el mapeo sugerido se vuelve a armar con ellos.
  useEffect(() => {
    if (step === 1 && headers.length) setMapping(mappingFor(preset, headers));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, customFields, multiCustom]);

  // Las propiedades únicas mapeadas a alguna columna pueden ser la clave (no en tickets ni actividades: no tienen únicas).
  const matchOptions = entity === 'tickets' || entity === 'activities' || entity === 'multi' ? [] : customFields.filter((f) => f.unique && mapping.includes(`custom.${f.name}`));
  const activeMatch = matchOptions.some((f) => f.name === matchField) ? matchField : '';

  function mappingFor(choice: PresetChoice, hdrs: string[]): string[] {
    if (entity === 'multi') return guessMultiMapping(hdrs, multiCustom);
    if ((CSV_PRESETS as readonly string[]).includes(choice)) {
      return presetColumnsMapping(choice as CsvPreset, hdrs, entity, customFields);
    }
    const saved = presets.find((p) => p.id === choice);
    if (saved) return presetMapping(hdrs, saved.mapping, importTargets(entity, customFields));
    return guessMapping(hdrs, entity, customFields);
  }

  function onPreset(choice: PresetChoice) {
    setPreset(choice);
    setPresetNotice(null);
    setMapping(mappingFor(choice, headers));
  }

  async function savePreset() {
    const name = presetName.trim();
    if (!name) return;
    setPresetNotice(null);
    const res = await fetch('/api/crm/import/presets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity, name, mapping: mappingToObject(headers, mapping) }),
    }).catch(() => null);
    if (!res || res.status !== 201) {
      setPresetNotice(t('errors.generic'));
      return;
    }
    const created = (await res.json()) as SavedPreset;
    setPresets((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
    setPreset(created.id);
    setPresetName('');
    setPresetNotice(t('importP.presetSaved'));
  }

  async function deletePreset(id: string) {
    const res = await fetch(`/api/crm/import/presets/${id}`, { method: 'DELETE' }).catch(() => null);
    if (!res || !res.ok) {
      setPresetNotice(t('errors.generic'));
      return;
    }
    setPresets((prev) => prev.filter((p) => p.id !== id));
    setPreset('auto');
    setPresetNotice(null);
  }

  function fieldLabel(f: string, own: MappableCustomField[] = customFields): string {
    if (f.startsWith(CUSTOM_PREFIX)) {
      const name = f.slice(CUSTOM_PREFIX.length);
      const cf = own.find((c) => c.name === name);
      return t('importP.customField', { label: cf?.label ?? name });
    }
    return t(`importP.fields.${f}`);
  }

  /** Varios objetos: "Empresas: Dominio" (en el select cerrado se ve de qué objeto es). */
  function multiLabel(target: string): string {
    const split = splitMultiTarget(target);
    if (!split) return target;
    return t('importP.multiField', { object: t(`settings.entities.${split.object}`), field: fieldLabel(split.field, multiCustom[split.object] ?? []) });
  }

  function clearTable() {
    setHeaders([]);
    setRows([]);
    setMapping([]);
  }

  function closeBook() {
    book.current = null;
    setSheets([]);
    setSheet(0);
  }

  /** La tabla leída (CSV o una hoja de Excel) → encabezados, filas y el mapeo sugerido. */
  function applyTable(table: string[][], emptyError: string): void {
    if (table.length < 2 || table[0].length === 0) {
      clearTable();
      setError(emptyError);
      return;
    }
    const dataRows = table.slice(1);
    if (dataRows.filter((r) => r.some((c) => c.trim())).length > MAX_IMPORT_ROWS) {
      clearTable();
      setError(t('importP.fileErrors.too_many_rows'));
      return;
    }
    const hdrs = table[0].map((h) => h.trim());
    setHeaders(hdrs);
    setRows(dataRows);
    setMapping(mappingFor(preset, hdrs));
  }

  function fileError(code: XlsxError) {
    clearTable();
    setError(t(`importP.fileErrors.${code}`));
  }

  async function loadSheet(index: number) {
    const current = book.current;
    if (!current) return;
    setSheet(index);
    setError(null);
    setReading(true);
    const res = await current.read(index).catch(() => ({ ok: false as const, error: 'invalid' as const }));
    setReading(false);
    // Otro archivo o el texto pegado reemplazaron a este libro mientras se leía.
    if (book.current !== current) return;
    if (!res.ok) fileError(res.error);
    else applyTable(res.rows, t('importP.fileErrors.empty'));
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    // Se puede volver a elegir el mismo archivo (después de corregirlo en Excel).
    input.value = '';
    if (!file) return;
    const seq = ++fileSeq.current;
    setFileName(file.name);
    setError(null);
    closeBook();
    clearTable();
    const { isSpreadsheetFile, openXlsx, XLSX_MAX_FILE } = await import('@/lib/crm-xlsx');
    if (!isSpreadsheetFile(file.name, file.type)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (fileSeq.current === seq) setRaw(String(reader.result ?? ''));
      };
      reader.readAsText(file);
      return;
    }
    setRaw('');
    if (file.size > XLSX_MAX_FILE) {
      fileError('too_big');
      return;
    }
    setReading(true);
    const opened = await file
      .arrayBuffer()
      .then((buf) => openXlsx(new Uint8Array(buf)))
      .catch(() => ({ ok: false as const, error: 'invalid' as const }));
    if (fileSeq.current !== seq) return;
    setReading(false);
    if (!opened.ok) {
      fileError(opened.error);
      return;
    }
    book.current = opened.book;
    setSheets(opened.book.sheets);
    await loadSheet(0);
  }

  function onParse() {
    setError(null);
    applyTable(parseCsv(raw), t('importP.parseError'));
  }

  /** Filas mapeadas y, alineadas, sus celdas originales (para el archivo de errores del historial). */
  function mappedRows(): { payload: Array<Record<string, string>>; original: string[][] } {
    const payload: Array<Record<string, string>> = [];
    const original: string[][] = [];
    for (const r of rows) {
      const obj: Record<string, string> = {};
      mapping.forEach((m, i) => {
        const v = (r[i] ?? '').trim();
        if (m && v) obj[m] = v;
      });
      const row = multi ? finalizeMultiRow(obj) : finalizeRow(obj);
      if (!Object.keys(row).length) continue;
      payload.push(row);
      original.push(r);
    }
    return { payload, original };
  }

  async function onRun() {
    const { payload, original } = mappedRows();
    if (payload.length === 0) {
      setError(t('errors.invalid_input'));
      return;
    }
    setError(null);
    setBusy(true);
    const res = await fetch('/api/crm/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity, mode, ...(activeMatch ? { matchField: activeMatch } : {}), rows: payload, source: { fileName, headers, rows: original } }),
    }).catch(() => null);
    if (res && res.status === 200) {
      setResult((await res.json()) as ImportResult);
      setStep(3);
      // El historial de importaciones (ImportHistory) se vuelve a cargar.
      window.dispatchEvent(new Event(IMPORT_DONE_EVENT));
      router.refresh();
    } else {
      const data = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
      setError(
        data?.error && t.has(`errors.${data.error}`)
          ? t(`errors.${data.error}`)
          : t('errors.import_failed'),
      );
    }
    setBusy(false);
  }

  function reset() {
    setStep(1);
    setRaw('');
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping([]);
    setResult(null);
    setError(null);
    setPreset('auto');
    setPresetNotice(null);
    setMatchField('');
    closeBook();
  }

  const parsed = headers.length > 0 && rows.length > 0;
  const preview = rows.slice(0, 5);

  return (
    <div className="imp">
      {/* Stepper */}
      {/* Pasos numerados, como el asistente de workflows. */}
      <ol className="wf-steps imp-steps" aria-label={t('importP.stepsLabel')}>
        {[t('importP.stepUpload'), t('importP.stepMap'), t('importP.stepResult')].map((label, i) => (
          <li key={label} className="wf-steps-item" data-state={i + 1 < step ? 'done' : i + 1 === step ? 'current' : 'next'}>
            <span className="wf-steps-btn" aria-current={i + 1 === step ? 'step' : undefined}>
              <span className="wf-steps-n" aria-hidden="true">{i + 1}</span>
              <span>{label}</span>
            </span>
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="imp-body">
          <div className="imp-entity">
            <span className="label">{t('settings.fieldEntity')}</span>
            <select
              className="filter-select"
              data-testid="imp-entity"
              value={entity}
              onChange={(e) => {
                // La tabla leída queda; el mapeo se vuelve a sugerir con los campos del objeto nuevo.
                setEntity(e.target.value as PanelEntity);
                setPreset('auto');
              }}
            >
              <option value="contacts">{t('settings.entities.contacts')}</option>
              <option value="companies">{t('settings.entities.companies')}</option>
              <option value="deals">{t('settings.entities.deals')}</option>
              <option value="tickets">{t('settings.entities.tickets')}</option>
              <option value="activities">{t('settings.entities.activities')}</option>
              <option value="multi">{t('importP.entityMulti')}</option>
            </select>
          </div>

          <p className="muted">{t('importP.pasteHint')}</p>
          <textarea
            data-testid="imp-textarea"
            className="input imp-textarea mono"
            rows={8}
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value);
              setFileName('');
              fileSeq.current++;
              setReading(false);
              if (book.current) {
                closeBook();
                clearTable();
              }
            }}
            placeholder={'email,first_name,last_name\nada@zero.ai,Ada,Lovelace'}
            spellCheck={false}
          />
          <div className="imp-file-row">
            <label className="btn btn-small imp-file">
              {t('importP.dropHint')}
              <input
                type="file"
                accept=".csv,text/csv,.xlsx,.xlsm,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                className="imp-file-input"
                onChange={onFile}
                data-testid="imp-file"
              />
            </label>
            {fileName && !raw && (
              <span className="muted imp-file-name" title={fileName} data-testid="imp-file-name">
                {fileName}
              </span>
            )}
          </div>
          {sheets.length > 1 && (
            <label className="imp-sheet">
              <span className="label">{t('importP.sheet')}</span>
              <select
                className="filter-select"
                value={sheet}
                onChange={(e) => void loadSheet(Number(e.target.value))}
                disabled={reading}
                data-testid="imp-sheet"
              >
                {sheets.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {reading && (
            <p className="muted" role="status" data-testid="imp-reading">
              {t('importP.reading')}
            </p>
          )}

          {error && <p className="form-error">{error}</p>}

          <div className="form-actions">
            {/* Un Excel se lee al elegirlo: "Leer" es para el CSV pegado o elegido. */}
            {!sheets.length && (
              <button
                type="button"
                className="btn btn-small"
                onClick={onParse}
                disabled={!raw.trim()}
                data-testid="imp-parse"
              >
                {t('importP.parse')}
              </button>
            )}
            {parsed && (
              <button type="button" className="btn btn-solid btn-small" onClick={() => setStep(2)} data-testid="imp-next">
                {t('importP.next')}
              </button>
            )}
          </div>

          {parsed && (
            <div className="imp-preview">
              <p className="label">{t('importP.preview', { count: preview.length })}</p>
              <div className="table-wrap">
                <table className="table imp-table">
                  <thead>
                    <tr>
                      {headers.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r, ri) => (
                      <tr key={ri}>
                        {headers.map((_, ci) => (
                          <td key={ci}>{r[ci] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="imp-body">
          {!multi && (
            <div className="imp-presets">
              <label className="imp-preset-pick">
                <span className="label">{t('importP.preset')}</span>
                <select
                  className="filter-select"
                  value={preset}
                  onChange={(e) => onPreset(e.target.value)}
                  aria-label={t('importP.preset')}
                >
                  <option value="auto">{t('importP.presetAuto')}</option>
                  {CSV_PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {t(`importP.presets.${p}`)}
                    </option>
                  ))}
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {presets.some((p) => p.id === preset) && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => deletePreset(preset)}>
                  {t('importP.presetDelete')}
                </button>
              )}
              <span className="imp-preset-save">
                <input
                  className="input"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={t('importP.presetNamePlaceholder')}
                  aria-label={t('importP.presetName')}
                  maxLength={100}
                />
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={savePreset}
                  disabled={!presetName.trim() || !mapping.some(Boolean)}
                >
                  {t('importP.presetSave')}
                </button>
              </span>
              {presetNotice && (
                <span className="muted imp-preset-notice" role="status">
                  {presetNotice}
                </span>
              )}
            </div>
          )}
          <p className="muted">{t(`importP.hint.${entity}`)}</p>

          <p className="label">{t('importP.mapTo')}</p>
          <div className="imp-map">
            {headers.map((h, i) => (
              <div className="imp-map-row" key={i}>
                <span className="mono imp-map-head" title={h}>
                  {h}
                </span>
                <span className="muted imp-map-sample" title={rows[0]?.[i] ?? ''}>
                  {rows[0]?.[i] ?? ''}
                </span>
                <select
                  className="filter-select"
                  aria-label={h}
                  data-testid="imp-map-select"
                  data-col={i}
                  value={mapping[i] ?? ''}
                  onChange={(e) =>
                    setMapping((prev) => prev.map((m, mi) => (mi === i ? e.target.value : m)))
                  }
                >
                  <option value="">{t('importP.ignore')}</option>
                  {entity === 'multi'
                    ? MULTI_IMPORT_OBJECTS.map((o) => (
                        <optgroup key={o} label={t(`settings.entities.${o}`)}>
                          {multiImportTargets(o, multiCustom[o] ?? []).map((f) => (
                            <option key={f} value={f}>
                              {multiLabel(f)}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    : importTargets(entity, customFields).map((f) => (
                        <option key={f} value={f}>
                          {fieldLabel(f)}
                        </option>
                      ))}
                </select>
              </div>
            ))}
          </div>

          {matchOptions.length > 0 && (
            <div className="imp-mode imp-match">
              <label className="label" htmlFor="imp-match-field">
                {t('importP.matchBy')}
              </label>
              <select
                id="imp-match-field"
                className="filter-select"
                value={activeMatch}
                onChange={(e) => setMatchField(e.target.value)}
                data-testid="imp-match-field"
              >
                <option value="">{t(`importP.matchDefault.${entity}`)}</option>
                {matchOptions.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.label}
                  </option>
                ))}
              </select>
              <span className="muted imp-match-hint">{t('importP.matchHint')}</span>
            </div>
          )}

          <div className="imp-mode">
            <span className="label">{t('importP.mode')}</span>
            <label className="imp-radio">
              <input
                type="radio"
                name="imp-mode"
                checked={mode === 'skip'}
                onChange={() => setMode('skip')}
              />{' '}
              {t('importP.modeSkip')}
            </label>
            <label className="imp-radio">
              <input
                type="radio"
                name="imp-mode"
                checked={mode === 'update'}
                onChange={() => setMode('update')}
                data-testid="imp-mode-update"
              />{' '}
              {t('importP.modeUpdate')}
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}

          <div className="form-actions">
            <button type="button" className="btn btn-small" onClick={() => setStep(1)} disabled={busy}>
              {t('common.back')}
            </button>
            <button
              type="button"
              className="btn btn-solid btn-small"
              onClick={onRun}
              disabled={busy}
              data-testid="imp-run"
            >
              {busy ? t('importP.running') : t('importP.run', { count: rows.length })}
            </button>
          </div>
        </div>
      )}

      {step === 3 && result && (
        <div className="imp-body" data-testid="imp-result">
          <p className="imp-done">{t('importP.done')}</p>
          <div className="stat-cards imp-result-cards">
            <div className="panel stat-card">
              <span className="stat-num" data-testid="imp-created">{result.created}</span>
              <span className="stat-label">{t('importP.created')}</span>
            </div>
            <div className="panel stat-card">
              <span className="stat-num" data-testid="imp-updated">{result.updated}</span>
              <span className="stat-label">{t('importP.updated')}</span>
            </div>
            <div className="panel stat-card">
              <span className="stat-num">{result.skipped}</span>
              <span className="stat-label">{t('importP.skipped')}</span>
            </div>
          </div>
          {result.objects && (
            <ul className="imp-objects" data-testid="imp-objects">
              {MULTI_IMPORT_OBJECTS.filter((o) => result.objects?.[o]).map((o) => {
                const c = result.objects![o]!;
                return (
                  <li key={o} data-object={o} data-testid="imp-object">
                    <span className="imp-object-name">{t(`settings.entities.${o}`)}</span>{' '}
                    <span className="muted">{t('importP.objectCounts', { created: c.created, updated: c.updated, skipped: c.skipped })}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {result.errors.length > 0 && (
            <div className="imp-errors">
              <p className="label">
                {t('importP.errorsAndWarnings')} ({result.errors.length})
              </p>
              <ul className="imp-error-list">
                {result.errors.slice(0, 20).map((err, i) => (
                  <li key={i} className="mono">
                    {err}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-small" onClick={reset}>
              {t('importP.again')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
