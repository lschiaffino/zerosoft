'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FormSection from '@/components/ui/FormSection';
import { joinNames } from '@/lib/app-access-label';
import { CAPABILITIES, capabilityMessage, type Capability } from '@/lib/capabilities';
import { PRODUCT_CONFIG, type ProductKey } from '@/lib/products';
import type { PermissionSet } from '@/lib/permission-sets';
import type { GroupDto, MemberDto } from '@/lib/workspace-directory';

type Apps = '*' | ProductKey[];

interface Draft {
  id: string | null;
  name: string;
  caps: Capability[];
  people: string[];
  teams: string[];
}

const EMPTY: Draft = { id: null, name: '', caps: [], people: [], teams: [] };

/**
 * Ajustes › Miembros › Conjuntos de permisos (solo owner y admins): un nombre
 * y capacidades por app, asignado a members y a equipos de Miembros. Un admin
 * solo ve para marcar las capacidades de apps que tiene; el servidor lo
 * vuelve a mirar (/api/teams/permission-sets).
 */
export default function PermissionSetsPanel({
  sets,
  members,
  groups,
  setTeamIds,
  appOrder,
  actorApps,
  owner,
  workspaceId,
  onChanged,
}: {
  sets: PermissionSet[];
  members: MemberDto[];
  groups: GroupDto[];
  setTeamIds: string[];
  appOrder: readonly ProductKey[];
  actorApps: Apps;
  owner: boolean;
  workspaceId: string;
  onChanged: () => Promise<void> | void;
}) {
  const tp = useTranslations('settings.members.perm');
  const t = useTranslations('settings.members.perm.sets');
  const locale = useLocale();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PermissionSet | null>(null);
  const capText = (cap: Capability) => {
    const m = capabilityMessage(cap);
    return tp(`${m.base}.label` as 'capsFamily.invite.label', m.values);
  };
  const mayGive = (app: ProductKey) => owner || actorApps === '*' || actorApps.includes(app);
  const apps = appOrder.filter((a) => CAPABILITIES.some((c) => c.app === a));
  const people = members.filter((m) => m.role === 'member');
  const teams = groups.filter((g) => setTeamIds.includes(g.id));
  const editable = (s: PermissionSet) => s.caps.every((c) => mayGive(CAPABILITIES.find((d) => d.key === c)!.app as ProductKey));

  async function send(method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>): Promise<{ set?: PermissionSet } | null> {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/teams/permission-sets', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, workspaceId }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
      setError(code === 'apps_not_yours' ? t('errors.appsNotYours') : code === 'too_many' ? t('errors.tooMany') : t('errors.generic'));
      return null;
    }
    return (await res.json().catch(() => ({}))) as { set?: PermissionSet };
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!draft || !draft.name.trim() || busy) return;
    let id = draft.id;
    if (!id) {
      const made = await send('POST', { name: draft.name.trim(), caps: draft.caps });
      if (!made?.set) return;
      id = made.set.id;
      if (!(await send('PATCH', { id, assign: { people: draft.people, teams: draft.teams } }))) return;
    } else if (!(await send('PATCH', { id, name: draft.name.trim(), caps: draft.caps, assign: { people: draft.people, teams: draft.teams } }))) return;
    setDraft(null);
    await onChanged();
  }

  const toggle = <K extends 'caps' | 'people' | 'teams'>(key: K, value: Draft[K][number], on: boolean) =>
    setDraft((d) => (d ? { ...d, [key]: on ? [...(d[key] as string[]).filter((v) => v !== value), value] : (d[key] as string[]).filter((v) => v !== value) } : d));

  return (
    <FormSection setting="members-permission-sets" title={t('title')} description={t('desc')}>
      <div className="ws-sets" data-testid="permission-sets">
        {sets.length === 0 && !draft && <p className="ui-help">{t('empty')}</p>}
        {sets.length > 0 && (
          <ul className="ws-sets-list">
            {sets.map((s) => {
              const who = [...s.people.map((p) => members.find((m) => m.userId === p)).filter(Boolean).map((m) => m!.name || m!.email), ...s.teams.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean)] as string[];
              return (
                <li key={s.id} className="ws-sets-row" data-testid={`permission-set-${s.id}`}>
                  <span className="ws-sets-text">
                    <span className="st-strong">{s.name}</span>
                    <span className="ui-help">{s.caps.length ? joinNames(s.caps.map(capText), locale) : t('noCaps')}</span>
                    <span className="ui-help">{who.length ? t('assignedTo', { who: joinNames(who, locale) }) : t('unassigned')}</span>
                  </span>
                  {editable(s) && (
                    <span className="ws-sets-actions">
                      <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 40 }} onClick={() => setDraft({ id: s.id, name: s.name, caps: s.caps, people: s.people, teams: s.teams })} aria-label={t('editOf', { name: s.name })}>
                        {t('edit')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 40 }} onClick={() => setDeleting(s)} aria-label={t('deleteOf', { name: s.name })}>
                        {t('delete')}
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!draft ? (
          <div className="st-form-foot">
            <button type="button" className="btn btn-secondary" style={{ minHeight: 40 }} onClick={() => setDraft({ ...EMPTY })} data-testid="permission-set-new">
              {t('new')}
            </button>
          </div>
        ) : (
          <form
            className="ws-sets-form"
            onSubmit={onSave}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !busy) {
                e.stopPropagation();
                setDraft(null);
              }
            }}
            data-testid="permission-set-form"
          >
            <div className="ui-field">
              <label className="label" htmlFor="ws-set-name">
                {t('name')}
              </label>
              <input id="ws-set-name" className="input" value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={t('namePlaceholder')} autoComplete="off" />
            </div>
            <fieldset className="ws-sets-fieldset">
              <legend className="label">{t('caps')}</legend>
              <div className="ws-caps-grid-wrap">
                <table className="ws-caps-grid">
                  <thead>
                    <tr>
                      <th scope="col">{tp('capsCols.app')}</th>
                      <th scope="col">{tp('capsCols.invite')}</th>
                      <th scope="col">{tp('capsCols.people')}</th>
                      <th scope="col">{tp('capsCols.more')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {apps.filter(mayGive).map((app) => {
                      const caps = CAPABILITIES.filter((c) => c.app === app);
                      const cell = (key: Capability, withText = false) => (
                        <label key={key} className={withText ? 'ws-caps-more' : 'ws-caps-cell'}>
                          <input
                            type="checkbox"
                            className="ws-access-cap-input"
                            checked={draft.caps.includes(key)}
                            onChange={(e) => toggle('caps', key, e.target.checked)}
                            aria-label={withText ? undefined : capText(key)}
                            data-testid={`set-cap-${key}`}
                          />
                          {withText && <span>{capText(key)}</span>}
                        </label>
                      );
                      return (
                        <tr key={app}>
                          <th scope="row" className="ws-caps-app">
                            {PRODUCT_CONFIG[app].name}
                          </th>
                          <td>{cell(caps.find((c) => c.kind === 'invite')!.key)}</td>
                          <td>{cell(caps.find((c) => c.kind === 'people')!.key)}</td>
                          <td>{caps.filter((c) => c.kind === 'custom').map((c) => cell(c.key, true))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </fieldset>
            <fieldset className="ws-sets-fieldset">
              <legend className="label">{t('people')}</legend>
              {people.length === 0 ? (
                <p className="ui-help">{t('noPeople')}</p>
              ) : (
                <div className="ws-sets-pick">
                  {people.map((m) => (
                    <label key={m.userId} className="ws-delegated-app">
                      <input type="checkbox" checked={draft.people.includes(m.userId)} onChange={(e) => toggle('people', m.userId, e.target.checked)} data-testid={`set-person-${m.userId}`} />
                      <span>{m.name || m.email}</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {teams.length > 0 && (
              <fieldset className="ws-sets-fieldset">
                <legend className="label">{t('teams')}</legend>
                <div className="ws-sets-pick">
                  {teams.map((g) => (
                    <label key={g.id} className="ws-delegated-app">
                      <input type="checkbox" checked={draft.teams.includes(g.id)} onChange={(e) => toggle('teams', g.id, e.target.checked)} data-testid={`set-team-${g.id}`} />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="ui-help">{t('help')}</p>
            <div className="st-form-foot">
              <button type="button" className="btn btn-secondary" style={{ minHeight: 40 }} onClick={() => setDraft(null)} disabled={busy}>
                {t('cancel')}
              </button>
              <button type="submit" className="btn btn-primary" style={{ minHeight: 40 }} disabled={busy || !draft.name.trim()} aria-busy={busy || undefined} data-testid="permission-set-save">
                {t('save')}
              </button>
            </div>
          </form>
        )}
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        busy={busy}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        body={t('deleteBody')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        onConfirm={async () => {
          const s = deleting;
          setDeleting(null);
          if (s && (await send('DELETE', { id: s.id }))) await onChanged();
        }}
        onCancel={() => setDeleting(null)}
      />
    </FormSection>
  );
}
