'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import ListRuleBuilder, { completeRules, draftRules, type DraftRule } from './ListRuleBuilder';
import type { RuleField } from './listRuleFields';
import type { FilterBuilderRule } from './FilterBuilder';
import { BUILTIN_LIST_ENTITIES, isObjectListKey, type ListKey, type ListObjectChoice } from '@/lib/crm-list-shared';

export interface EnumOption {
  value: string;
  label: string;
}

/** Filtro guardado de una lista dinámica (lib/crm.ts ListFilterJson). */
export interface ListFilterValue {
  q?: string;
  lifecycle?: string;
  leadStatus?: string;
  source?: string;
  filters?: FilterBuilderRule[];
  match?: 'all' | 'any';
  /** Grupos anidados: cada uno un ítem más del nivel de arriba, con su propio Y u O. */
  groups?: Array<{ filters: FilterBuilderRule[]; match?: 'all' | 'any' }>;
}

/** Grupos anidados de una lista como máximo (lib/crm-filter-model.ts MAX_LIST_GROUPS). */
const MAX_GROUPS = 10;

interface DraftGroup {
  _id: number;
  match: 'all' | 'any';
  rules: DraftRule[];
}

let groupSeq = 0;

/** Los filtros rápidos de las listas viejas pasan a ser reglas del constructor. */
export function filterToRules(filter: ListFilterValue): FilterBuilderRule[] {
  const rules: FilterBuilderRule[] = [];
  if (filter.lifecycle) rules.push({ f: 'lifecycle', o: 'is', v: filter.lifecycle });
  if (filter.leadStatus) rules.push({ f: 'leadStatus', o: 'is', v: filter.leadStatus });
  if (filter.source) rules.push({ f: 'source', o: 'is', v: filter.source });
  return [...rules, ...(filter.filters ?? [])];
}

interface ListFormProps {
  /** Campos del filtro de cada objeto que se puede elegir (en edición, el de la lista); los propios van como `obj:<id>`. */
  fields: Partial<Record<ListKey, RuleField[]>>;
  /** Los objetos propios del workspace que se pueden elegir, con su nombre. */
  objects?: ListObjectChoice[];
  onCancel: () => void;
  /** Edición del filtro de una lista dinámica existente (el objeto no cambia). */
  edit?: { id: string; name: string; filter: ListFilterValue; entity: ListKey };
  /** Carpeta donde va la lista nueva (la abierta en el índice); null = sin carpeta. */
  folderId?: string | null;
}

/**
 * Nueva lista (nombre, objeto y tipo) o edición de una dinámica. Una lista es
 * de contactos, empresas, deals, tickets, leads o de un objeto propio, como
 * los segmentos de HubSpot; las
 * dinámicas se arman con reglas sobre las propiedades, los campos propios y
 * la actividad de ese objeto, con AND u OR.
 */
export default function ListForm({ fields, objects = [], onCancel, edit, folderId = null }: ListFormProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(edit?.name ?? '');
  const [kind, setKind] = useState<'static' | 'dynamic'>(edit ? 'dynamic' : 'static');
  // Los objetos de fábrica y después los propios del workspace (como el selector de objeto de HubSpot).
  const entities: ListKey[] = [...BUILTIN_LIST_ENTITIES.filter((e) => fields[e]), ...objects.map((o) => o.key).filter((k) => fields[k])];
  const objectLabel = (k: ListKey) => (isObjectListKey(k) ? (objects.find((o) => o.key === k)?.label ?? k) : t(`lists.objects.${k}`));
  const [entity, setEntity] = useState<ListKey>(edit?.entity ?? entities[0] ?? 'contacts');
  const entityFields = fields[entity] ?? [];
  const [q, setQ] = useState(edit?.filter.q ?? '');
  const [rules, setRules] = useState<DraftRule[]>(() => draftRules(edit ? filterToRules(edit.filter) : []));
  const [match, setMatch] = useState<'all' | 'any'>(edit?.filter.match ?? 'all');
  const [groups, setGroups] = useState<DraftGroup[]>(() =>
    (edit?.filter.groups ?? []).map((g) => ({ _id: ++groupSeq, match: g.match ?? 'all', rules: draftRules(g.filters) })),
  );
  const setGroup = (id: number, patch: Partial<DraftGroup>) => setGroups((prev) => prev.map((g) => (g._id === id ? { ...g, ...patch } : g)));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError(t('errors.missing_name'));
      return;
    }
    setBusy(true);
    const filter: ListFilterValue = {};
    if (kind === 'dynamic') {
      if (q.trim()) filter.q = q.trim();
      const done = completeRules(rules, entityFields);
      if (done.length) filter.filters = done;
      // Un grupo sin reglas completas no se guarda.
      const doneGroups = groups
        .map((g) => ({ filters: completeRules(g.rules, entityFields), match: g.match }))
        .filter((g) => g.filters.length)
        .map((g) => (g.filters.length > 1 && g.match === 'any' ? { filters: g.filters, match: 'any' as const } : { filters: g.filters }));
      if (doneGroups.length) filter.groups = doneGroups;
      if (done.length + doneGroups.length > 1 && match === 'any') filter.match = 'any';
    }
    const res = await fetch(edit ? `/api/crm/lists/${edit.id}` : '/api/crm/lists', {
      method: edit ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        edit
          ? { name: name.trim(), filter }
          : { name: name.trim(), entity, kind, ...(kind === 'dynamic' ? { filter } : {}), ...(folderId ? { folderId } : {}) },
      ),
    }).catch(() => null);
    if (res && (res.status === 201 || (edit && res.ok))) {
      if (edit) {
        setBusy(false);
        onCancel();
        router.refresh();
        return;
      }
      const created = (await res.json()) as { id: string };
      router.push(`/app/crm/lists/${created.id}`);
      return;
    }
    setError(t('errors.generic'));
    setBusy(false);
  }

  return (
    <form className="crm-form" onSubmit={onSubmit}>
      <div className="ui-fields-2">
        <label className="ui-field">
          <span className="label">{t('lists.nameLabel')}</span>
          {/* Al abrir con C o con el botón, el foco va directo al nombre. */}
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} autoFocus={!edit} />
        </label>
        {!edit && entities.length > 1 && (
          <label className="ui-field">
            <span className="label">{t('lists.object')}</span>
            <select
              className="select"
              value={entity}
              data-testid="list-form-object"
              onChange={(e) => {
                // Otro objeto, otras propiedades: las reglas empiezan de nuevo.
                setEntity(e.target.value as ListKey);
                setRules([]);
                setGroups([]);
              }}
            >
              {entities.map((e) => (
                <option key={e} value={e}>
                  {objectLabel(e)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!edit && (
          <label className="ui-field">
            <span className="label">{t('lists.kind')}</span>
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value as 'static' | 'dynamic')} data-testid="list-form-kind">
              <option value="static">{t('lists.static')}</option>
              <option value="dynamic">{t('lists.dynamic')}</option>
            </select>
          </label>
        )}
      </div>

      {kind === 'dynamic' && (
        <>
          <p className="ui-help">{t('lists.dynamicNote')}</p>
          <ListRuleBuilder fields={entityFields} rules={rules} match={match} onChange={setRules} onMatch={setMatch} extraItems={groups.length} />
          {groups.map((g, i) => (
            <fieldset key={g._id} className="list-group" data-testid="list-filter-group">
              <legend className="list-group-legend">
                {(rules.length > 0 || i > 0) && <span className="list-rule-join mono">{match === 'any' ? t('listFilters.or') : t('listFilters.and')}</span>}{' '}
                {t('listFilters.group', { n: i + 1 })}
              </legend>
              <ListRuleBuilder
                nested
                fields={entityFields}
                rules={g.rules}
                match={g.match}
                onChange={(next) => setGroup(g._id, { rules: next })}
                onMatch={(m) => setGroup(g._id, { match: m })}
              />
              <button
                type="button"
                className="btn btn-ghost btn-danger btn-small list-group-remove"
                onClick={() => setGroups((prev) => prev.filter((x) => x._id !== g._id))}
                aria-label={t('listFilters.removeGroup', { n: i + 1 })}
                data-testid="list-filter-group-remove"
              >
                {t('listFilters.removeGroupShort')}
              </button>
            </fieldset>
          ))}
          {groups.length < MAX_GROUPS && (
            <button
              type="button"
              className="btn btn-ghost btn-small list-group-add"
              // Un grupo nuevo arranca en O (el caso de HubSpot: "A y (B o C)"); se cambia en el grupo.
              onClick={() => setGroups((prev) => [...prev, { _id: ++groupSeq, match: 'any', rules: [] }])}
              disabled={!entityFields.length}
              data-testid="list-filter-add-group"
            >
              {t('listFilters.addGroup')}
            </button>
          )}
          <label className="ui-field">
            <span className="label">{t('lists.filterQ')}</span>
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('common.search')}
              maxLength={500}
            />
          </label>
        </>
      )}

      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy} aria-busy={busy || undefined} data-testid="list-form-save">
          {edit ? t('listFilters.save') : t('record.createList')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
