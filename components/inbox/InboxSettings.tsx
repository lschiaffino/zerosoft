'use client';

import SettingsSearch from '@/components/app/SettingsSearch';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import InternalContactsPanel from '@/components/groups/InternalContacts';
import ScheduledExportsPanel from '@/components/groups/ScheduledExportsPanel';
import { Link, useRouter } from '@/i18n/navigation';
import { AUTO_REMIND_DAYS } from '@/lib/inbox/auto-remind-days';
import { AWAY_TEXT_MAX, awayDayLabel, dayEndIso, dayStartIso, isoToDay } from '@/lib/inbox/away-rules';
import { MAX_WHATSAPP_ACCOUNTS, SHORTCUTS, type FolderDto, type InboxAccountDto, type SnippetDto } from '@/lib/inbox/types';
import { api, longWhen, notifyInboxChanged } from './api';
import { FolderDialog, Modal } from './InboxDialogs';
import ImportPanel from './ImportPanel';
import InboxPushSection from './InboxPushSection';
import { formatPhone } from './wa/util';
import type { InboxStateDto } from './InboxApp';
import ChatStyleSection from '@/components/chat-style/ChatStyleSection';
import DisplaySection from '@/components/chat-style/DisplaySection';
import ScreenLockSection from '@/components/chat-lock/ScreenLockSection';
import { useRefetchOnReturn } from '@/lib/use-refetch-on-return';
import AutoRepliesPanel from '@/components/groups/AutoRepliesPanel';
import ChatLinkPanel from '@/components/groups/ChatLinkPanel';
import PairByPhone from '@/components/groups/wa/PairByPhone';
import CatalogPanel from '@/components/groups/wa/CatalogPanel';
import WaProfileDialog from '@/components/groups/wa/WaProfileDialog';
import WaBlockedDialog from '@/components/groups/wa/WaBlockedDialog';
import WaPrivacyDialog from '@/components/groups/wa/WaPrivacyDialog';
import SavedMediaField, { SavedMediaTag, appendSavedMedia, type SavedMediaValue } from '@/components/ui/SavedMediaField';

interface ConnectState {
  status: 'pending' | 'qr' | 'connected' | 'disconnected' | 'error';
  qr?: string;
  phone?: string;
}

/**
 * Vincular WhatsApp con QR: al abrirse pide la sesión, muestra el QR y lo
 * renueva cada 2 s hasta que el teléfono lo escanea. Lo usan la tarjeta de
 * Ajustes y el estado vacío de la bandeja.
 */
export function WhatsappQrDialog({
  open,
  resync = false,
  accountId,
  add = false,
  onClose,
  onLinked,
}: {
  open: boolean;
  resync?: boolean;
  /** Uno de los números de la persona (tiene varios). Sin él, el primero. */
  accountId?: string;
  /** Vincular un número más. */
  add?: boolean;
  onClose: () => void;
  onLinked: () => void;
}) {
  const t = useTranslations('inbox.settings.whatsapp');
  const te = useTranslations('inbox.errors');
  const [state, setState] = useState<ConnectState | null>(null);
  const [err, setErr] = useState('');
  // La cuenta que se está vinculando: la pedida o, al agregar un número, la que devolvió el servidor.
  const [target, setTarget] = useState(accountId ?? '');

  const start = useCallback(async () => {
    setErr('');
    setState(null);
    // resync: vuelve a vincular para traer de nuevo el historial. add: un número más.
    const qs = new URLSearchParams();
    if (resync) qs.set('resync', '1');
    if (add) qs.set('add', '1');
    else if (accountId) qs.set('account', accountId);
    const q = qs.toString();
    const r = await api<{ state: ConnectState; account: InboxAccountDto | null }>(`/api/inbox/whatsapp${q ? `?${q}` : ''}`, { method: 'POST' });
    if (!r.ok) {
      setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
      return;
    }
    setTarget(r.data.account?.id ?? accountId ?? '');
    setState(r.data.state);
  }, [te, resync, add, accountId]);

  // Una sesión por apertura (el doble efecto de StrictMode no pide dos QR).
  const started = useRef(false);
  useEffect(() => {
    if (!open) {
      started.current = false;
      return;
    }
    if (started.current) return;
    started.current = true;
    void start();
  }, [open, start]);

  // Mientras espera el escaneo, pide el estado (y el QR nuevo) cada 2 s.
  useEffect(() => {
    if (!open || !state || state.status === 'connected' || state.status === 'error') return;
    const id = window.setInterval(async () => {
      const r = await api<{ state: ConnectState }>(`/api/inbox/whatsapp${target ? `?account=${encodeURIComponent(target)}` : ''}`);
      if (r.ok) setState(r.data.state);
    }, 2000);
    return () => window.clearInterval(id);
  }, [open, state, target]);

  useEffect(() => {
    if (state?.status === 'connected') onLinked();
  }, [state?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal open={open} title={t('qrTitle')} onClose={onClose}>
      <div className="ui-modal-body" aria-live="polite">
        {err ? (
          <p className="ui-error" role="alert">
            {err}
          </p>
        ) : !state ? (
          <p className="ib-help">{t('starting')}</p>
        ) : state.status === 'connected' ? (
          <p className="ib-ok" role="status">
            {t('linked', { phone: state.phone ? `+${state.phone}` : '' })}
          </p>
        ) : state.qr ? (
          <div className="ib-qr">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.qr} alt={t('qrAlt')} width={220} height={220} />
            <ol className="ib-steps">
              <li>{t('qr1')}</li>
              <li>{t('qr2')}</li>
              <li>{t('qr3')}</li>
            </ol>
            <p className="ib-help">{t('qrRefresh')}</p>
            <PairByPhone
              request={async (phone) => {
                const qs = new URLSearchParams({ pair: '1' });
                if (target) qs.set('account', target);
                const r = await api<{ code: string }>(`/api/inbox/whatsapp?${qs}`, { method: 'POST', json: { phone } });
                return r.ok && r.data.code ? { code: r.data.code } : { error: r.data.error ?? 'generic' };
              }}
            />
          </div>
        ) : (
          <div>
            <p className="ib-help">{t('waiting')}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void start()}>
              {t('retry')}
            </button>
          </div>
        )}
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
          {state?.status === 'connected' ? t('done') : t('close')}
        </button>
      </div>
    </Modal>
  );
}

/**
 * Un número de WhatsApp de la persona (puede vincular varios, hasta MAX_WHATSAPP_ACCOUNTS). `canAdd`: el último
 * número conectado ofrece "Vincular otro número".
 */
function WhatsappCard({
  account,
  available,
  canAdd = false,
  showPrivacy = true,
  openProfile = false,
  onChange,
}: {
  account: InboxAccountDto | undefined;
  /** Ctrl+Alt+P en la bandeja (el perfil de WhatsApp Web): abre el perfil de este número al llegar. */
  openProfile?: boolean;
  available: boolean;
  canAdd?: boolean;
  /** La nota de privacidad va una vez, en el primer número: es la misma para todos. */
  showPrivacy?: boolean;
  onChange: () => void;
}) {
  const t = useTranslations('inbox.settings.whatsapp');
  const te = useTranslations('inbox.errors');
  const tb = useTranslations('inboxWa.blockedList');
  const [blockedOpen, setBlockedOpen] = useState(false);
  const tpv = useTranslations('inboxWa.privacySettings');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [linking, setLinking] = useState<false | 'link' | 'resync' | 'add'>(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState<'' | 'unlink' | 'remove' | 'resync'>('');
  const [profileOpen, setProfileOpen] = useState(openProfile && account?.status === 'connected');
  const tp = useTranslations('inboxWa.profile');

  const unlink = async () => {
    setConfirm('');
    const r = await api(`/api/inbox/whatsapp${account ? `?account=${encodeURIComponent(account.id)}` : ''}`, { method: 'DELETE' });
    if (!r.ok) setErr(te('generic'));
    onChange();
  };
  const remove = async () => {
    setConfirm('');
    if (!account) return;
    const r = await api(`/api/inbox/accounts?id=${encodeURIComponent(account.id)}`, { method: 'DELETE' });
    if (!r.ok) setErr(te('generic'));
    onChange();
    notifyInboxChanged();
  };

  const connected = account?.status === 'connected';
  return (
    <div className="ib-card" data-testid="inbox-wa-card" data-account={account?.id}>
      <div className="ib-card-head">
        <div>
          <h3 className="ib-h3">WhatsApp</h3>
          <p className="ib-help">
            {connected ? t('connectedAs', { phone: account?.address ? formatPhone(account.address) : '' }) : account ? t('notConnected') : t('intro')}
            {connected && account?.backfilling ? ` · ${t('backfilling')}` : ''}
          </p>
        </div>
        <span className="gr-status ib-wa-status" data-tone={connected ? 'ok' : 'warn'}>
          <span className="gr-status-mark" aria-hidden="true" />
          <span>{connected ? t('statusOn') : t('statusOff')}</span>
        </span>
      </div>
      {/* El aviso en una línea; el porqué y cómo arreglarlo, al abrirlo. */}
      {connected && account?.archiveSyncBroken && (
        <details className="ib-wa-warn" data-testid="inbox-wa-archive-broken">
          <summary>
            {t('archiveShort')} <span className="ib-wa-warn-why">{t('archiveWhy')}</span>
          </summary>
          <p className="ib-help">{t('archiveBroken')}</p>
        </details>
      )}
      {!available ? (
        <p className="ib-help">{t('unavailable')}</p>
      ) : (
        <div className="ib-row">
          {!connected && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setLinking('link')} data-testid="inbox-wa-link">
              {t('connect')}
            </button>
          )}
          {/* El perfil de WhatsApp del número (foto, nombre e info), como Ajustes › Perfil. */}
          {connected && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setProfileOpen(true)} data-testid="inbox-wa-profile">
              {tp('open')}
            </button>
          )}
          {connected && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirm('resync')} data-testid="inbox-wa-resync">
              {t('resync')}
            </button>
          )}
          {/* Contactos bloqueados del número, como Ajustes › Privacidad de WhatsApp. */}
          {connected && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBlockedOpen(true)} data-testid="inbox-wa-blocked">
              {tb('open')}
            </button>
          )}
          {/* Ajustes › Privacidad de WhatsApp del número. */}
          {connected && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPrivacyOpen(true)} data-testid="inbox-wa-privacy-btn">
              {tpv('open')}
            </button>
          )}
          {connected && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirm('unlink')} data-testid="inbox-wa-unlink">
              {t('unlink')}
            </button>
          )}
          {account && (
            <button type="button" className="btn btn-ghost btn-sm ib-danger" onClick={() => setConfirm('remove')}>
              {t('remove')}
            </button>
          )}
          {connected && canAdd && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLinking('add')} data-testid="inbox-wa-add">
              {t('addAnother')}
            </button>
          )}
        </div>
      )}
      {err && (
        <p className="ui-error" role="alert">
          {err}
        </p>
      )}
      {showPrivacy && (
        <p className="ib-help" data-testid="inbox-wa-privacy">
          {t('privacy')}
        </p>
      )}
      {account && connected && (
        <WaProfileDialog open={profileOpen} api={`/api/inbox/whatsapp/profile?account=${encodeURIComponent(account.id)}`} onClose={() => setProfileOpen(false)} />
      )}
      <WhatsappQrDialog
        // Una sesión por cuenta: agregar un número no reusa el estado del QR de este.
        key={linking === 'add' ? 'add' : 'own'}
        open={!!linking}
        resync={linking === 'resync'}
        add={linking === 'add'}
        accountId={linking === 'add' ? undefined : account?.id}
        onClose={() => {
          setLinking(false);
          // Un número agregado aparece como su propia tarjeta al cerrar (o al vincularse).
          onChange();
        }}
        onLinked={onChange}
      />
      {account && connected && (
        <WaBlockedDialog open={blockedOpen} api={`/api/inbox/whatsapp/blocked?account=${encodeURIComponent(account.id)}`} onClose={() => setBlockedOpen(false)} />
      )}
      {account && connected && (
        <WaPrivacyDialog open={privacyOpen} api={`/api/inbox/whatsapp/privacy?account=${encodeURIComponent(account.id)}`} onClose={() => setPrivacyOpen(false)} />
      )}
      <Modal open={!!confirm} title={confirm === 'remove' ? t('removeTitle') : confirm === 'resync' ? t('resyncTitle') : t('unlinkTitle')} onClose={() => setConfirm('')}>
        <div className="ui-modal-body">
          <p>{confirm === 'remove' ? t('removeBody') : confirm === 'resync' ? t('resyncBody') : t('unlinkBody')}</p>
        </div>
        <div className="ui-modal-foot">
          <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={() => setConfirm('')}>
            {t('cancel')}
          </button>
          {confirm === 'resync' ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setConfirm('');
                setLinking('resync');
              }}
              data-testid="inbox-wa-resync-yes"
            >
              {t('resyncYes')}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => void (confirm === 'remove' ? remove() : unlink())}
              data-testid={confirm === 'remove' ? 'inbox-wa-remove-yes' : 'inbox-wa-unlink-yes'}
            >
              {confirm === 'remove' ? t('removeYes') : t('unlinkYes')}
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}

/**
 * HubSpot en Inbox: el HubSpot es el del workspace activo (lo conecta un
 * admin en Ajustes de Lines). Cada persona decide si los chats 1:1 nuevos de
 * su Inbox crean su contacto en HubSpot (apagado por defecto).
 */
function HubspotCard() {
  const t = useTranslations('inbox.settings.hubspot');
  const tg = useTranslations('groups.errors');
  const [state, setState] = useState<{ connected: boolean; autoCreate: boolean; missingContactScopes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void api<{ connected: boolean; autoCreate: boolean; missingContactScopes: string[] }>('/api/inbox/hubspot').then((r) => r.ok && setState(r.data));
  }, []);
  const errText = (code: string | undefined) => {
    const [base, ...rest] = (code ?? '').split(':');
    if (rest.length && tg.has(`${base}_detail`)) return tg(`${base}_detail`, { detail: rest.join(':') });
    return tg.has(base) ? tg(base) : tg('generic');
  };
  const toggle = async (on: boolean) => {
    setBusy(true);
    setErr('');
    setSaved(false);
    const r = await api<{ connected: boolean; autoCreate: boolean; missingContactScopes: string[] }>('/api/inbox/hubspot', { method: 'POST', json: { autoCreate: on } });
    setBusy(false);
    if (!r.ok) return setErr(errText(r.data.error));
    setState(r.data);
    setSaved(true);
  };
  if (!state) return null;
  return (
    <div className="ib-card" data-testid="inbox-hubspot-card">
      <div className="ib-card-head">
        <div>
          <h3 className="ib-h3">HubSpot</h3>
          <p className="ib-help">{state.connected ? t('intro') : t('notConnected')}</p>
        </div>
        <span className={`badge ${state.connected ? 'badge-ok' : 'badge-warn'}`}>{state.connected ? t('statusOn') : t('statusOff')}</span>
      </div>
      {state.connected ? (
        <>
          <label className="ib-row ib-hs-auto">
            <span className="ui-switch">
              <input type="checkbox" role="switch" checked={state.autoCreate} disabled={busy} onChange={(e) => void toggle(e.target.checked)} data-testid="inbox-hs-auto-create" />
            </span>
            <span>{t('autoCreate')}</span>
          </label>
          <p className="ib-help">{t('autoCreateHelp')}</p>
          {state.missingContactScopes.length > 0 && <p className="ib-help">{t('needsScope', { scopes: state.missingContactScopes.join(', ') })}</p>}
        </>
      ) : (
        <p className="ib-help">
          <Link href="/app/lines/settings?tab=integrations">{t('linesLink')}</Link>
        </p>
      )}
      {err && (
        <p className="ui-error" role="alert">
          {err}
        </p>
      )}
      {saved && !err && (
        <p className="ib-help" role="status">
          {t('saved')}
        </p>
      )}
    </div>
  );
}

/**
 * Las cuentas de correo de un proveedor (Gmail u Outlook): sincronizar, firma, confirmación de lectura, quitar y
 * conectar otra. Lo que cambia entre los dos es el nombre, la ruta de conectar y los textos de inbox.settings.outlook.
 */
function EmailCard({ provider, accounts, available, onChange }: { provider: 'gmail' | 'outlook'; accounts: InboxAccountDto[]; available: boolean; onChange: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const tOutlook = useTranslations('inbox.settings.outlook');
  const outlook = provider === 'outlook';
  const tp = (key: 'intro' | 'connect' | 'connectAnother' | 'unavailable' | 'removeTitle' | 'removeBody') => (outlook ? tOutlook(key) : t(key));
  const te = useTranslations('inbox.errors');
  const locale = useLocale();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [removeId, setRemoveId] = useState<string | null>(null);
  const sync = async (id: string) => {
    setBusy(id);
    setErr('');
    const r = await api('/api/inbox/gmail', { method: 'POST', json: { accountId: id } });
    setBusy('');
    if (!r.ok) setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
    onChange();
    notifyInboxChanged();
  };
  const remove = async () => {
    const id = removeId;
    setRemoveId(null);
    if (!id) return;
    const r = await api(`/api/inbox/accounts?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!r.ok) setErr(te('generic'));
    onChange();
    notifyInboxChanged();
  };
  return (
    <div className="ib-card" data-testid={`inbox-${provider}-card`}>
      <div className="ib-card-head">
        <div>
          <h3 className="ib-h3">{outlook ? 'Outlook' : 'Gmail'}</h3>
          <p className="ib-help">{tp('intro')}</p>
        </div>
      </div>
      {accounts.length > 0 && (
        <ul className="ib-accounts">
          {accounts.map((a) => (
            <li key={a.id} className="ib-account" data-testid="inbox-email-account">
              <span className="ib-account-main">
                <strong>{a.address}</strong>
                <span className="ib-help">
                  {a.status === 'connected' ? (a.lastSyncAt ? t('synced', { when: longWhen(a.lastSyncAt, locale) }) : t('syncPending')) : te.has(a.error) ? te(a.error) : t('reconnect')}
                </span>
              </span>
              <span className="ib-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void sync(a.id)} disabled={busy === a.id || a.status !== 'connected'} data-testid="inbox-email-sync">
                  {busy === a.id ? t('syncing') : t('sync')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm ib-danger" onClick={() => setRemoveId(a.id)} data-testid="inbox-email-remove">
                  {t('remove')}
                </button>
              </span>
              <SignatureField account={a} onSaved={onChange} />
              <ReadReceiptsField account={a} onSaved={onChange} />
              <AutoRemindField account={a} onSaved={onChange} />
              <AutoDraftsField account={a} onSaved={onChange} />
              <AwayField account={a} onSaved={onChange} />
            </li>
          ))}
        </ul>
      )}
      {available ? (
        <div className="ib-row">
          {/* Redirección de OAuth (ruta de API): navegación completa, no del router. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="btn btn-primary btn-sm" href={outlook ? '/api/inbox/outlook' : '/api/inbox/gmail'} data-testid={`inbox-${provider}-connect`}>
            {accounts.length ? tp('connectAnother') : tp('connect')}
          </a>
        </div>
      ) : (
        <p className="ib-help" data-testid={`inbox-${provider}-unavailable`}>
          {tp('unavailable')}
        </p>
      )}
      {err && (
        <p className="ui-error" role="alert">
          {err}
        </p>
      )}
      <Modal open={!!removeId} title={tp('removeTitle')} onClose={() => setRemoveId(null)}>
        <div className="ui-modal-body">
          <p>{tp('removeBody')}</p>
        </div>
        <div className="ui-modal-foot">
          <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={() => setRemoveId(null)}>
            {t('cancel')}
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void remove()} data-testid="inbox-email-remove-confirm">
            {t('removeYes')}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function SnippetsSection({ snippets, onChange }: { snippets: SnippetDto[]; onChange: () => void }) {
  const t = useTranslations('inbox.settings.snippets');
  const te = useTranslations('inbox.errors');
  const [edit, setEdit] = useState<SnippetDto | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [body, setBody] = useState('');
  const [shared, setShared] = useState(false);
  // El archivo que sale con el texto (como las respuestas rápidas de WhatsApp Business o los snippets de Superhuman).
  const [media, setMedia] = useState<SavedMediaValue>({ current: null, picked: null });
  const [saving, setSaving] = useState(false);
  const tm = useTranslations('common.savedMedia');
  const [err, setErr] = useState('');
  const [delId, setDelId] = useState<string | null>(null);
  useEffect(() => {
    if (!edit) return;
    setTitle(edit === 'new' ? '' : edit.title);
    setShortcut(edit === 'new' ? '' : edit.shortcut);
    setBody(edit === 'new' ? '' : edit.body);
    setShared(edit === 'new' ? false : edit.shared);
    setMedia({ current: edit !== 'new' && edit.media ? { name: edit.media.name, size: edit.media.size } : null, picked: null });
    setErr('');
  }, [edit]);
  const hasMedia = !!(media.picked || media.current);
  // Los propios se editan; los del equipo (de otra persona) solo se usan.
  const mine = snippets.filter((s) => s.mine);
  const team = snippets.filter((s) => !s.mine);
  const save = async () => {
    const json = { title: title.trim(), shortcut, body, shared };
    const isNew = edit === 'new' || !edit;
    const had = !isNew && !!edit.media;
    const url = isNew ? '/api/inbox/snippets' : `/api/inbox/snippets/${edit.id}`;
    setSaving(true);
    let r;
    if (media.picked || (had && !media.current)) {
      // Con un archivo nuevo, o sacando el que tenía: multipart.
      const form = new FormData();
      form.append('title', json.title);
      form.append('shortcut', shortcut);
      form.append('body', body);
      form.append('shared', shared ? '1' : '0');
      appendSavedMedia(form, media, had);
      r = await api(url, { method: isNew ? 'POST' : 'PATCH', body: form });
    } else {
      r = await api(url, { method: isNew ? 'POST' : 'PATCH', json });
    }
    setSaving(false);
    if (!r.ok) {
      const code = r.data.error ?? '';
      setErr(code === 'too_large' ? tm('tooLarge') : te.has(code) ? te(code) : te('generic'));
      return;
    }
    setEdit(null);
    onChange();
  };
  const del = async () => {
    const id = delId;
    setDelId(null);
    if (!id) return;
    await api(`/api/inbox/snippets/${id}`, { method: 'DELETE' });
    onChange();
  };
  return (
    <section className="ib-section" id="snippets" aria-labelledby="ib-snippets-h" data-setting="inbox-snippets">
      <div className="ib-section-head">
        <h2 className="ib-h2" id="ib-snippets-h">
          {t('title')}
        </h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit('new')} data-testid="inbox-snippet-new">
          {t('new')}
        </button>
      </div>
      <p className="ib-help">{t('help')}</p>
      {mine.length === 0 ? (
        <p className="ib-empty-line">{t('empty')}</p>
      ) : (
        <ul className="ib-snippet-list" aria-label={t('mineLabel')} data-testid="inbox-snippets-mine">
          {mine.map((s) => (
            <li key={s.id} className="ib-snippet-row" data-testid="inbox-snippet-row" data-shared={s.shared ? '1' : '0'}>
              <span className="ib-snippet-main">
                <strong>{s.title}</strong>
                {s.shortcut && <span className="kbd">;{s.shortcut}</span>}
                {s.shared && <span className="ib-snippet-team">{t('sharedBadge')}</span>}
                <span className="ib-snippet-body">{s.body}</span>
                {s.media && <SavedMediaTag name={s.media.name} />}
              </span>
              <span className="ib-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(s)} data-testid="inbox-snippet-edit">
                  {t('edit')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm ib-danger" onClick={() => setDelId(s.id)} aria-label={t('deleteNamed', { name: s.title })}>
                  {t('delete')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {team.length > 0 && (
        <>
          <h3 className="ib-h3 ib-snippet-team-h" id="ib-snippets-team-h">
            {t('teamTitle')}
          </h3>
          <p className="ib-help">{t('teamHelp')}</p>
          <ul className="ib-snippet-list" aria-labelledby="ib-snippets-team-h" data-testid="inbox-snippets-team">
            {team.map((s) => (
              <li key={s.id} className="ib-snippet-row" data-testid="inbox-snippet-row" data-shared="1">
                <span className="ib-snippet-main">
                  <strong>{s.title}</strong>
                  {s.shortcut && <span className="kbd">;{s.shortcut}</span>}
                  {s.author && <span className="ib-snippet-team">{t('by', { name: s.author })}</span>}
                  <span className="ib-snippet-body">{s.body}</span>
                  {s.media && <SavedMediaTag name={s.media.name} />}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Modal open={!!edit} title={edit === 'new' ? t('newTitle') : t('editTitle')} onClose={() => setEdit(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="ui-modal-body ib-form">
            <div className="ui-field">
              <label className="label" htmlFor="ib-sn-title">
                {t('name')}
              </label>
              <input id="ib-sn-title" className="input" required autoFocus maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="ib-sn-key">
                {t('shortcut')}
              </label>
              <input id="ib-sn-key" className="input" maxLength={24} value={shortcut} placeholder="gracias" onChange={(e) => setShortcut(e.target.value)} />
              <p className="ui-help">{t('shortcutHelp')}</p>
            </div>
            <div className="ui-field">
              <label className="label" htmlFor="ib-sn-body">
                {t('body')}
              </label>
              <textarea id="ib-sn-body" className="textarea" required={!hasMedia} rows={5} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} data-testid="inbox-snippet-body" />
              <p className="ui-help">{t('variables')}</p>
            </div>
            <SavedMediaField value={media} onChange={setMedia} onError={setErr} testId="inbox-snippet-media" />
            <label className="ib-row ib-hs-auto">
              <span className="ui-switch">
                <input type="checkbox" role="switch" checked={shared} onChange={(e) => setShared(e.target.checked)} data-testid="inbox-snippet-shared" />
              </span>
              <span>{t('shareTeam')}</span>
            </label>
            <p className="ib-help">{t('shareTeamHelp')}</p>
            {err && (
              <p className="ui-error" role="alert">
                {err}
              </p>
            )}
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(null)}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim() || (!body.trim() && !hasMedia) || saving} data-testid="inbox-snippet-save">
              {t('save')}
            </button>
          </div>
        </form>
      </Modal>
      <Modal open={!!delId} title={t('deleteTitle')} onClose={() => setDelId(null)}>
        <div className="ui-modal-body">
          <p>{t('deleteBody')}</p>
        </div>
        <div className="ui-modal-foot">
          <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={() => setDelId(null)}>
            {t('cancel')}
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void del()}>
            {t('delete')}
          </button>
        </div>
      </Modal>
    </section>
  );
}

function FoldersSection({ folders, onChange }: { folders: FolderDto[]; onChange: () => void }) {
  const t = useTranslations('inbox.folders');
  const [edit, setEdit] = useState<FolderDto | 'new' | null>(null);
  return (
    <section className="ib-section" id="folders" aria-labelledby="ib-folders-h" data-setting="inbox-folders">
      <div className="ib-section-head">
        <h2 className="ib-h2" id="ib-folders-h">
          {t('title')}
        </h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit('new')} data-testid="inbox-folder-new">
          {t('new')}
        </button>
      </div>
      <p className="ib-help">{t('settingsHelp')}</p>
      {folders.length === 0 ? (
        <p className="ib-empty-line">{t('branchEmpty')}</p>
      ) : (
        <ul className="ib-snippet-list">
          {folders.map((f) => (
            <li key={f.id} className="ib-snippet-row">
              <span className="ib-snippet-main">
                <span className="ib-swatch" style={{ background: f.color || 'var(--c-inbox)' }} aria-hidden />
                <Link href={`/app/inbox/f/${f.id}`}>{f.name}</Link>
                {f.rule && <span className="ib-dim">{t('hasRule')}</span>}
                {f.ai && (
                  <span className="ib-dim" data-testid="inbox-folder-ai-mark">
                    {t(f.ai.skipInbox ? 'ai.markSkip' : 'ai.mark')}
                  </span>
                )}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(f)} data-testid="inbox-folder-edit">
                {t('edit')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <FolderDialog
        open={!!edit}
        folder={edit === 'new' ? null : edit}
        onClose={() => setEdit(null)}
        onSaved={() => {
          setEdit(null);
          onChange();
          notifyInboxChanged();
        }}
      />
    </section>
  );
}

/** Ajustes de Inbox: cuentas, carpetas, snippets, importar y atajos. */
export default function InboxSettings({
  initial,
  gmailResult,
  outlookResult = null,
  canManageInternal = false,
  openProfile = null,
}: {
  initial: InboxStateDto;
  gmailResult: string | null;
  outlookResult?: string | null;
  /** El número cuyo perfil abrir (Ctrl+Alt+P en la bandeja); si no está conectado, el primero conectado. */
  openProfile?: string | null;
  canManageInternal?: boolean;
}) {
  const t = useTranslations('inbox.settings');
  const ti = useTranslations('groups.wa.internal');
  const te = useTranslations('groups.wa.exports');
  const th = useTranslations('inbox.help');
  const router = useRouter();
  const [state, setState] = useState(initial);
  const reload = useCallback(async () => {
    const r = await api<InboxStateDto>('/api/inbox/state');
    if (r.ok) setState(r.data);
  }, []);
  const reloadQuiet = useCallback(() => void reload(), [reload]);
  // Conectar pasa en otra pestaña o en el navegador del sistema (app de escritorio): al volver se actualiza.
  useRefetchOnReturn(reload);
  const was = state.accounts.filter((a) => a.kind === 'whatsapp');
  // El último número vinculado ofrece agregar otro (las cuentas sin vincular no cuentan: se reusan al agregar).
  const lastLinked = [...was].reverse().find((a) => a.status === 'connected');
  const profileId = openProfile ? (was.find((a) => a.id === openProfile && a.status === 'connected') ?? was.find((a) => a.status === 'connected'))?.id : undefined;
  const canAddWa = was.filter((a) => a.status === 'connected' || a.address).length < MAX_WHATSAPP_ACCOUNTS;
  const gmail = state.accounts.filter((a) => a.kind === 'gmail' && a.mail !== 'outlook');
  const outlookAccounts = state.accounts.filter((a) => a.kind === 'gmail' && a.mail === 'outlook');
  return (
    <div className="app-page ui-page ib-settings">
      <div className="ui-page-header">
        <div className="ui-page-header-text">
          <h1 className="ui-page-title">{t('title')}</h1>
          <p className="ui-page-subtitle">{t('subtitle')}</p>
        </div>
        <div className="ui-page-actions">
          <SettingsSearch variant="header" />
        </div>
      </div>
      {gmailResult && (
        <p className={gmailResult === 'connected' ? 'ib-ok' : 'ui-error'} role="status">
          {t(`gmailResult.${['connected', 'denied', 'scope', 'unavailable'].includes(gmailResult) ? gmailResult : 'error'}`)}
          <button type="button" className="ib-link-btn" onClick={() => router.replace('/app/inbox/settings')}>
            {t('dismiss')}
          </button>
        </p>
      )}
      {outlookResult && (
        <p className={outlookResult === 'connected' ? 'ib-ok' : 'ui-error'} role="status" data-testid="inbox-outlook-result" data-result={outlookResult}>
          {t(`outlookResult.${['connected', 'denied', 'scope', 'unavailable'].includes(outlookResult) ? outlookResult : 'error'}`)}
          <button type="button" className="ib-link-btn" onClick={() => router.replace('/app/inbox/settings')}>
            {t('dismiss')}
          </button>
        </p>
      )}
      <section className="ib-section" id="accounts" aria-labelledby="ib-accounts-h" data-setting="inbox-accounts">
        <h2 className="ib-h2" id="ib-accounts-h">
          {t('accounts')}
        </h2>
        <div className="ib-cards">
          {/* Una sola lista y la primera tarjeta con la misma clave con y sin cuenta: al vincular por primera vez la
              cuenta aparece y la tarjeta (con el diálogo abierto, que muestra "Vinculado") no se desmonta. */}
          {(was.length ? was : [undefined]).map((a, i) => (
            <WhatsappCard
              key={i === 0 || !a ? 'wa-first' : a.id}
              account={a}
              available={state.available.whatsapp}
              canAdd={!!a && canAddWa && a.id === lastLinked?.id}
              showPrivacy={i === 0}
              openProfile={!!a && a.id === profileId}
              onChange={() => void reload()}
            />
          ))}
          <EmailCard provider="gmail" accounts={gmail} available={state.available.gmail} onChange={() => void reload()} />
          <EmailCard provider="outlook" accounts={outlookAccounts} available={!!state.available.outlook} onChange={() => void reload()} />
          <HubspotCard />
        </div>
      </section>
      <InboxPushSection />
      <ChatStyleSection variant="inbox" />
      <DisplaySection variant="inbox" />
      <ScreenLockSection app="inbox" variant="inbox" />
      <FoldersSection folders={state.folders} onChange={() => void reload()} />
      <SnippetsSection snippets={state.snippets} onChange={() => void reload()} />
      {/* Catálogo de productos, como el de WhatsApp Business (se manda desde Adjuntar › Catálogo). */}
      <div className="ib-section" id="catalog" data-setting="inbox-catalog">
        <CatalogPanel api="/api/inbox/catalog" />
      </div>
      {/* Bienvenida y ausencia de cada número de WhatsApp, como en WhatsApp Business (y en Lines, por línea). */}
      <AutoRepliesPanel inbox />
      {/* Link y QR para chatear con cada número de WhatsApp, como el link corto de WhatsApp Business. */}
      <ChatLinkPanel lines={was.filter((a) => a.status === 'connected' || a.address).map((a) => ({ id: a.id, name: a.label || 'WhatsApp', phone: a.address }))} />
      <ImportPanel
        whatsappConnected={state.accounts.some((a) => a.kind === 'whatsapp' && a.status === 'connected')}
        gmailConnected={state.accounts.some((a) => a.kind === 'gmail' && a.mail !== 'outlook' && a.status === 'connected')}
        outlookConnected={state.accounts.some((a) => a.kind === 'gmail' && a.mail === 'outlook' && a.status === 'connected')}
        onDone={reloadQuiet}
      />
      {/* Exportaciones programadas (lib/chat-exports.ts): sus chats o sus mensajes, por mail a la persona. */}
      <section className="ib-section" id="exports" aria-label={te('title')} data-setting="inbox-exports">
        <ScheduledExportsPanel app="inbox" />
      </section>
      {/* Contactos internos del workspace (lib/internal-contacts.ts): los mismos que en Lines; los cambian los admins. */}
      <section className="ib-section" id="internal" aria-label={ti('title')} data-setting="inbox-internal">
        {canManageInternal ? (
          <InternalContactsPanel apiBase="/api/inbox/internal" />
        ) : (
          <>
            <h2 className="ib-h2">{ti('title')}</h2>
            <p className="ib-help" data-testid="internal-admins-only">
              {ti('adminsOnly')}
            </p>
          </>
        )}
      </section>
      <section className="ib-section" id="shortcuts" aria-labelledby="ib-keys-h" data-setting="inbox-shortcuts">
        <h2 className="ib-h2" id="ib-keys-h">
          {th('title')}
        </h2>
        <dl className="ib-keys">
          {SHORTCUTS.map((s) => (
            <div key={s.id} className="ib-key-row">
              <dt>
                <span className="kbd">{s.keys}</span>
              </dt>
              <dd>{th(`keys.${s.id}`)}</dd>
            </div>
          ))}
        </dl>
        <p className="ib-help">
          <Link href="/app/voice/settings">{th('dictation')}</Link>
        </p>
      </section>
    </div>
  );
}

/**
 * Confirmación de lectura de una cuenta de Gmail (lib/inbox/read-receipts.ts): apagada por defecto. Prendida, lo que
 * se manda desde Inbox lleva un pixel y el hilo muestra si se abrió.
 */
function ReadReceiptsField({ account, onSaved }: { account: InboxAccountDto; onSaved: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const te = useTranslations('inbox.errors');
  const [on, setOn] = useState(!!account.readReceipts);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => setOn(!!account.readReceipts), [account.readReceipts]);
  const toggle = async (next: boolean) => {
    setOn(next);
    setBusy(true);
    setErr(false);
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: account.id, readReceipts: next } });
    setBusy(false);
    if (!r.ok) {
      setOn(!next);
      setErr(true);
      return;
    }
    onSaved();
  };
  const id = `ib-rr-${account.id}`;
  return (
    <div className="ib-signature ib-receipts">
      <label className="ib-row" htmlFor={id}>
        <span className="ui-switch">
          <input id={id} type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} data-testid="gmail-read-receipts" />
        </span>
        <span>{t('readReceipts')}</span>
      </label>
      <p className="ib-help">{t('readReceiptsHelp')}</p>
      {err && (
        <p className="ui-error" role="alert">
          {te('generic')}
        </p>
      )}
    </div>
  );
}

/**
 * Borradores automáticos de una cuenta de correo (lib/inbox/auto-drafts.ts): apagados por defecto. Prendidos, un
 * correo que llega y pide respuesta queda con un borrador de la IA en el hilo, que nunca sale solo.
 */
function AutoDraftsField({ account, onSaved }: { account: InboxAccountDto; onSaved: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const te = useTranslations('inbox.errors');
  const [on, setOn] = useState(!!account.autoDrafts);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => setOn(!!account.autoDrafts), [account.autoDrafts]);
  const toggle = async (next: boolean) => {
    setOn(next);
    setBusy(true);
    setErr(false);
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: account.id, autoDrafts: next } });
    setBusy(false);
    if (!r.ok) {
      setOn(!next);
      setErr(true);
      return;
    }
    onSaved();
  };
  const id = `ib-ad-${account.id}`;
  return (
    <div className="ib-signature ib-receipts">
      <label className="ib-row" htmlFor={id}>
        <span className="ui-switch">
          <input id={id} type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => void toggle(e.target.checked)} data-testid="email-auto-drafts" />
        </span>
        <span>{t('autoDrafts')}</span>
      </label>
      <p className="ib-help">{t('autoDraftsHelp')}</p>
      {err && (
        <p className="ui-error" role="alert">
          {te('generic')}
        </p>
      )}
    </div>
  );
}

/**
 * Respuesta automática de ausencia de una cuenta de correo (lib/inbox/away.ts): apagada por defecto. Prenderla abre
 * el texto y las fechas (opcionales); se guarda con Guardar. Apagarla, si estaba guardada prendida, se guarda en el acto.
 */
function AwayField({ account, onSaved }: { account: InboxAccountDto; onSaved: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const te = useTranslations('inbox.errors');
  const locale = useLocale();
  const saved = account.away ?? { on: false, text: '', from: null, until: null, active: false };
  const [on, setOn] = useState(saved.on);
  const [text, setText] = useState(saved.text);
  const [from, setFrom] = useState(isoToDay(saved.from));
  const [until, setUntil] = useState(isoToDay(saved.until, true));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    setOn(saved.on);
    setText(saved.text);
    setFrom(isoToDay(saved.from));
    setUntil(isoToDay(saved.until, true));
  }, [saved.on, saved.text, saved.from, saved.until]);
  const save = async (next: { on: boolean; text: string; from: string; until: string }) => {
    setBusy(true);
    setErr('');
    setDone(false);
    const away = { on: next.on, text: next.text, from: next.from ? dayStartIso(next.from) : null, until: next.until ? dayEndIso(next.until) : null };
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: account.id, away } });
    setBusy(false);
    if (!r.ok) {
      setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
      return false;
    }
    setDone(next.on);
    onSaved();
    notifyInboxChanged();
    return true;
  };
  const toggle = (next: boolean) => {
    setOn(next);
    setDone(false);
    // Apagarla cuando estaba guardada prendida: en el acto. Prenderla: se completa el texto y se guarda.
    if (!next && saved.on) void save({ on: false, text, from, until }).then((ok) => ok || setOn(true));
  };
  const badDates = !!from && !!until && until < from;
  const changed = on !== saved.on || text.trim() !== saved.text || from !== isoToDay(saved.from) || until !== isoToDay(saved.until, true);
  const id = `ib-away-${account.id}`;
  const status = !saved.on
    ? ''
    : saved.active
      ? saved.until
        ? t('awayActiveUntil', { when: awayDayLabel(saved.until, locale, true) })
        : t('awayActive')
      : saved.from && Date.parse(saved.from) > Date.now()
        ? t('awayStarts', { when: awayDayLabel(saved.from, locale) })
        : t('awayEnded');
  return (
    <div className="ib-signature ib-receipts ib-away" data-testid="email-away">
      <label className="ib-row" htmlFor={id}>
        <span className="ui-switch">
          <input id={id} type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} data-testid="email-away-toggle" />
        </span>
        <span>{t('away')}</span>
      </label>
      <p className="ib-help">{t('awayHelp')}</p>
      {status && (
        <p className="ib-help ib-away-status" data-testid="email-away-status" data-active={saved.active ? '1' : '0'}>
          {status}
        </p>
      )}
      {on && (
        <form
          className="ib-away-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim() || badDates) return;
            void save({ on: true, text: text.trim(), from, until });
          }}
        >
          <label className="label" htmlFor={`${id}-text`}>
            {t('awayMessage')}
          </label>
          <textarea id={`${id}-text`} className="textarea" rows={4} maxLength={AWAY_TEXT_MAX} value={text} placeholder={t('awayPlaceholder')} onChange={(e) => setText(e.target.value)} data-testid="email-away-text" />
          <div className="ib-away-dates">
            <span className="ui-field">
              <label className="label" htmlFor={`${id}-from`}>
                {t('awayFrom')}
              </label>
              <input id={`${id}-from`} type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="email-away-from" />
            </span>
            <span className="ui-field">
              <label className="label" htmlFor={`${id}-until`}>
                {t('awayUntil')}
              </label>
              <input id={`${id}-until`} type="date" className="input" value={until} min={from || undefined} onChange={(e) => setUntil(e.target.value)} data-testid="email-away-until" />
            </span>
          </div>
          <p className="ib-help">{t('awayDatesHelp')}</p>
          {badDates && (
            <p className="ui-error" role="alert">
              {t('awayBadDates')}
            </p>
          )}
          <span className="ib-row">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim() || badDates || !changed} data-testid="email-away-save">
              {t('awaySave')}
            </button>
            {done && !changed && (
              <span className="ib-help" role="status">
                {t('awaySaved')}
              </span>
            )}
          </span>
        </form>
      )}
      {err && (
        <p className="ui-error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/**
 * Recordatorios automáticos de una cuenta de correo (lib/inbox/auto-remind.ts): apagados por defecto. Con días, un
 * correo mandado que pide respuesta deja el hilo con "Recordame si no contesta".
 */
function AutoRemindField({ account, onSaved }: { account: InboxAccountDto; onSaved: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const te = useTranslations('inbox.errors');
  const saved = account.autoRemindDays ?? 0;
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => setValue(saved), [saved]);
  const change = async (next: number) => {
    const prev = value;
    setValue(next);
    setBusy(true);
    setErr(false);
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: account.id, autoRemindDays: next } });
    setBusy(false);
    if (!r.ok) {
      setValue(prev);
      setErr(true);
      return;
    }
    onSaved();
  };
  const id = `ib-ar-${account.id}`;
  return (
    <div className="ib-signature ib-receipts">
      <label className="label" htmlFor={id}>
        {t('autoRemind')}
      </label>
      <select id={id} className="select ib-auto-remind" value={value} disabled={busy} onChange={(e) => void change(Number(e.target.value))} data-testid="email-auto-remind">
        {AUTO_REMIND_DAYS.map((n) => (
          <option key={n} value={n}>
            {n === 0 ? t('autoRemindOff') : t('autoRemindDays', { n })}
          </option>
        ))}
      </select>
      <p className="ib-help">{t('autoRemindHelp')}</p>
      {err && (
        <p className="ui-error" role="alert">
          {te('generic')}
        </p>
      )}
    </div>
  );
}

/**
 * La firma de una cuenta de Gmail: se agrega al final de las respuestas y los correos nuevos, con el mismo formato
 * que el correo (**negrita**, *cursiva*, [texto](link)). Se guarda con el botón; Esc vuelve a lo guardado.
 */
function SignatureField({ account, onSaved }: { account: InboxAccountDto; onSaved: () => void }) {
  const t = useTranslations('inbox.settings.gmail');
  const te = useTranslations('inbox.errors');
  const saved = account.signature ?? '';
  const [value, setValue] = useState(saved);
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'error'>('');
  useEffect(() => setValue(saved), [saved]);
  const id = `ib-sig-${account.id}`;
  const save = async () => {
    setState('saving');
    const r = await api('/api/inbox/accounts', { method: 'PATCH', json: { id: account.id, signature: value } });
    setState(r.ok ? 'saved' : 'error');
    if (r.ok) onSaved();
  };
  return (
    <div className="ib-signature">
      <label className="label" htmlFor={id}>
        {t('signature')}
      </label>
      <textarea
        id={id}
        className="textarea"
        rows={3}
        maxLength={2000}
        value={value}
        placeholder={t('signaturePlaceholder')}
        data-testid="gmail-signature"
        onChange={(e) => {
          setValue(e.target.value);
          setState('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value !== saved) {
            e.preventDefault();
            e.stopPropagation();
            setValue(saved);
          }
        }}
      />
      <p className="ib-help">{t('signatureHelp')}</p>
      <div className="ib-row">
        <button type="button" className="btn btn-secondary btn-sm" disabled={value === saved || state === 'saving'} onClick={() => void save()}>
          {state === 'saving' ? t('signatureSaving') : t('signatureSave')}
        </button>
        <span className="ib-help" role="status">
          {state === 'saved' ? t('signatureSaved') : state === 'error' ? te('generic') : ''}
        </span>
      </div>
    </div>
  );
}
