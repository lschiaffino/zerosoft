'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { FOLDER_COLORS, LIMITS, SHORTCUTS, type FolderDto, type FolderRule, type InboxAccountDto, type ThreadDto } from '@/lib/inbox/types';
import { api } from './api';
import { waNumberLabel } from './wa/util';
import { AttachButton, AttachmentList, useEmailAttachments } from './EmailAttachments';
import ReceiptToggle from './ReceiptToggle';
import { EmailFormatBar, formatShortcut } from './EmailFormatBar';
import { InlineImageStrip, useInlineImages } from './InlineImages';
import AiComposeBar, { AiComposeButton } from '@/components/ai/AiComposeBar';
import { useAiCompose, type ComposeAdapter } from '@/components/ai/useAiCompose';
import { splitSubject } from '@/lib/ai-compose';
import { INBOX_TRANSLATE_LANGS, inboxCompose } from './ai-compose';
import { canMoveFolder, depthOf, flattenTree, MAX_FOLDER_DEPTH } from '@/lib/inbox/folder-tree';
import { TOUCH_QUERY, useBackLayer, useMediaQuery } from '@/components/groups/wa/backLayer';
import FolderPickerDialog from '@/components/ui/FolderPickerDialog';
import WaShortcutList from '@/components/groups/wa/WaShortcutList';
import { forwardSubject } from '@/lib/inbox/forward-text';

/** Reenviar un correo: de qué cuenta sale, qué correo y lo que se muestra de él (lib/inbox/forward.ts). */
export interface ForwardTarget {
  accountId: string;
  messageId: string;
  subject: string;
  attachments: Array<{ name: string }>;
}

/** Modal (<dialog>): Esc y el telón cierran, el foco queda adentro. */
export function Modal({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Teléfono: "atrás" cierra el diálogo (no la pantalla de abajo).
  useBackLayer(open, onClose, { enabled: useMediaQuery(TOUCH_QUERY) });
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`ui-modal ib-dialog${wide ? ' ui-modal-wide' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title">{title}</h2>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}

/**
 * Mover a carpeta (V): el diálogo compartido con Lines (components/ui/FolderPickerDialog). Filtrar escribiendo,
 * flechas y Enter; las carpetas donde ya está se marcan y elegirlas lo saca. "Sin carpeta" lo saca de todas y
 * "+ Carpeta nueva" la crea ahí mismo y lo pone adentro.
 */
export function MoveDialog({
  open,
  folders,
  current,
  onClose,
  onPick,
  onClear,
  onCreate,
}: {
  open: boolean;
  folders: FolderDto[];
  current: string[];
  onClose: () => void;
  onPick: (folderId: string, add: boolean) => void;
  /** "Sin carpeta": lo saca de las que tiene. */
  onClear?: () => void;
  onCreate?: (name: string) => Promise<string | void>;
}) {
  const t = useTranslations('inbox.move');
  return (
    <FolderPickerDialog
      open={open}
      title={t('title')}
      testIdPrefix="ib-move"
      toggle
      sections={[
        {
          key: 'inbox',
          folders: folders.map((f) => ({ id: f.id, parentId: f.parentId, position: f.position, name: f.name, color: f.color || 'var(--c-inbox)' })),
          current,
          none: onClear && current.length > 0 ? { label: t('noFolder'), testId: 'ib-move-none' } : null,
          testId: 'ib-move-list',
        },
      ]}
      labels={{
        filter: t('filter'),
        empty: t('none'),
        noMatch: t('noMatch'),
        current: t('current'),
        remove: t('remove'),
        newFolder: t('newFolder'),
        folderName: t('folderName'),
        create: t('create'),
        close: t('close'),
      }}
      onClose={onClose}
      onPick={(_, id) => {
        if (id === null) onClear?.();
        else onPick(id, !current.includes(id));
      }}
      onCreate={onCreate}
    />
  );
}

export type MoreAction = 'unread' | 'pin' | 'mute8h' | 'muteWeek' | 'muteAlways' | 'unmute' | 'clearFollowUp' | 'unsnooze' | 'aiDraft' | 'trash' | 'spam' | 'lock' | 'clear' | 'delete';

/** Más acciones del chat: leído, fijar, silenciar, quitar recordatorio, papelera y spam (correo), sacar de Inbox. */
export function MoreDialog({
  open,
  thread,
  onClose,
  onAction,
  startConfirm = false,
  lockLabel,
}: {
  open: boolean;
  thread: ThreadDto | null;
  onClose: () => void;
  onAction: (a: MoreAction) => void;
  startConfirm?: boolean;
  /** Bloquear o desbloquear el chat (chats de WhatsApp, lib/chat-lock.ts): el texto del botón; sin él, no aparece. */
  lockLabel?: string;
}) {
  const t = useTranslations('inbox.more');
  const gw = useTranslations('groups.wa');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (open) setConfirm(startConfirm);
  }, [open, startConfirm]);
  if (!thread) return null;
  const items: MoreAction[] = [
    'unread',
    'pin',
    'aiDraft',
    ...(thread.mutedUntil ? (['unmute'] as const) : (['mute8h', 'muteWeek', 'muteAlways'] as const)),
    ...(thread.followUpAt ? (['clearFollowUp'] as const) : []),
    ...(thread.snoozedUntil ? (['unsnooze'] as const) : []),
  ];
  return (
    <Modal open={open} title={thread.title} onClose={onClose}>
      <div className="ui-modal-body">
        {confirm ? (
          <div className="ib-confirm">
            <p>{t('deleteConfirm')}</p>
            <div className="ib-row">
              <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={() => setConfirm(false)} data-testid="inbox-delete-cancel">
                {t('cancel')}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => onAction('delete')} data-testid="inbox-delete-confirm">
                {t('deleteYes')}
              </button>
            </div>
          </div>
        ) : (
          <ul className="ib-pick-list">
            {items.map((a, i) => (
              <li key={a}>
                <button type="button" className="ib-pick" autoFocus={i === 0} onClick={() => onAction(a)}>
                  {a === 'pin' ? (thread.pinned ? t('unpin') : t('pin')) : a === 'unread' ? (thread.unread ? t('read') : t('unread')) : t(a)}
                </button>
              </li>
            ))}
            {thread.channel === 'gmail' &&
              (['trash', 'spam'] as const).map((a) => (
                <li key={a}>
                  <button type="button" className="ib-pick" onClick={() => onAction(a)} data-testid={`inbox-more-${a}`}>
                    <span className="ib-pick-name">{t(a)}</span>
                    <span className="kbd" aria-hidden>
                      {a === 'trash' ? '#' : '!'}
                    </span>
                  </button>
                </li>
              ))}
            {lockLabel && (
              <li>
                <button type="button" className="ib-pick" onClick={() => onAction('lock')} data-testid="inbox-more-lock">
                  {lockLabel}
                </button>
              </li>
            )}
            {/* Vaciar chat, como WhatsApp (lib/inbox/clear.ts): pregunta en su propio diálogo. */}
            {thread.channel === 'whatsapp' && (
              <li>
                <button type="button" className="ib-pick ib-danger" onClick={() => onAction('clear')} data-testid="inbox-more-clear">
                  {gw('clearChat.menu')}
                </button>
              </li>
            )}
            <li>
              <button type="button" className="ib-pick ib-danger" onClick={() => setConfirm(true)}>
                {t('delete')}
              </button>
            </li>
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** Chat nuevo (número de WhatsApp) o correo nuevo. */
export function ComposeDialog({
  open,
  accounts,
  onClose,
  onCreated,
  channel: initialChannel,
  forward,
}: {
  open: boolean;
  accounts: InboxAccountDto[];
  onClose: () => void;
  onCreated: (t: ThreadDto) => void;
  /** Abrir directo en ese canal ("Correo nuevo" del panel de chat nuevo). */
  channel?: 'gmail';
  /** Reenviar ese correo: sale desde su cuenta, con el asunto "Fwd: ..." y, si se quiere, sus adjuntos. */
  forward?: ForwardTarget | null;
}) {
  const t = useTranslations('inbox.compose');
  const te = useTranslations('inbox.errors');
  // Los números de WhatsApp conectados: con más de uno se elige desde cuál se escribe.
  const was = accounts.filter((a) => a.kind === 'whatsapp' && a.status === 'connected');
  const [waId, setWaId] = useState('');
  const wa = was.find((a) => a.id === waId) ?? was[0];
  // Las cuentas de correo conectadas (Gmail y Outlook): con más de una se elige desde cuál se escribe.
  const gmail = accounts.filter((a) => a.kind === 'gmail' && a.status === 'connected');
  const [mailId, setMailId] = useState('');
  const mail = forward ? accounts.find((a) => a.id === forward.accountId) : (gmail.find((a) => a.id === mailId) ?? gmail[0]);
  // Reenviar: con los adjuntos del original salvo que se saquen.
  const [withAtts, setWithAtts] = useState(true);
  // Confirmación de lectura de este correo: null es la de la cuenta elegida (cambiar de cuenta vuelve a esa).
  const [receipts, setReceipts] = useState<boolean | null>(null);
  const receiptsOn = receipts ?? !!mail?.readReceipts;
  // El nombre de la pestaña de correo: el del proveedor si todas son del mismo, si no "Correo".
  const mailTab = gmail.every((a) => a.mail === 'outlook') ? 'Outlook' : gmail.every((a) => a.mail !== 'outlook') ? 'Gmail' : t('email');
  const [channel, setChannel] = useState<'whatsapp' | 'gmail'>(wa ? 'whatsapp' : 'gmail');
  const [to, setTo] = useState('');
  // Correo: con copia y con copia oculta, a la vista con el botón "Cc / Bcc" (como Gmail).
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [copies, setCopies] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Adjuntos del correo nuevo (los mismos que en el campo de respuesta).
  const att = useEmailAttachments((code) => setErr(te.has(code) ? te(code) : te('generic')));
  useEffect(() => {
    // Cerrado sin mandar (o abierto de nuevo): lo subido para el correo anterior se borra (no lo que está saliendo).
    att.discard();
    if (open) {
      setTo('');
      setCc('');
      setBcc('');
      setCopies(false);
      setWithAtts(true);
      setSubject(forward ? forwardSubject(forward.subject) : '');
      setBody('');
      setErr('');
      setReceipts(null);
      setChannel(wa && initialChannel !== 'gmail' && !forward ? 'whatsapp' : 'gmail');
    }
  }, [open, forward?.messageId]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = forward ? !mail : !wa && gmail.length === 0;
  // "Ayudame a escribir" para un mensaje que todavía no tiene chat: el modelo sabe el canal, a quién va y el asunto.
  const tc = useTranslations('common.aiCompose');
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // Imágenes pegadas o arrastradas dentro del texto del correo (components/inbox/InlineImages.tsx).
  const pics = useInlineImages(bodyRef, setBody, (code) => setErr(te.has(code) ? te(code) : te('generic')));
  const aiAdapter = useMemo<ComposeAdapter>(
    () => ({
      languages: INBOX_TRANSLATE_LANGS.map((code) => ({ code, label: tc(`langs.${code}`) })),
      run: (request, onText, signal) => inboxCompose(request, { channel, to, subject }, onText, signal),
    }),
    [channel, to, subject, tc],
  );
  const ai = useAiCompose({
    adapter: aiAdapter,
    text: body,
    // Un correo nuevo vuelve con "Subject: ..." arriba: va al campo Asunto si está vacío, y el resto al mensaje.
    setText: (v) => {
      if (channel !== 'gmail') return setBody(v);
      const parts = splitSubject(v);
      if (parts.subject && !subject.trim()) setSubject(parts.subject);
      setBody(parts.body);
    },
    focusComposer: () => bodyRef.current?.focus(),
    resetKey: `${open ? 'open' : 'closed'}:${channel}`,
  });
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    if (channel === 'gmail') att.sendingStart(att.payload.map((a) => a.url));
    setErr('');
    const r = forward
      ? await api<{ thread: ThreadDto }>(`/api/inbox/messages/${encodeURIComponent(forward.messageId)}`, {
          method: 'PATCH',
          json: {
            action: 'forwardEmail',
            to,
            ...(copies && cc.trim() ? { cc } : {}),
            ...(copies && bcc.trim() ? { bcc } : {}),
            subject,
            body,
            ...(forward.attachments.length && !withAtts ? { includeAttachments: false } : {}),
            ...(att.payload.length ? { attachments: att.payload } : {}),
            ...(receipts !== null ? { receipts } : {}),
          },
        })
      : await api<{ thread: ThreadDto }>('/api/inbox/compose', {
      method: 'POST',
      json:
        channel === 'whatsapp'
          ? { channel, to, body: body || undefined, ...(wa ? { accountId: wa.id } : {}) }
          : { channel, to, ...(copies && cc.trim() ? { cc } : {}), ...(copies && bcc.trim() ? { bcc } : {}), subject, body, accountId: mail?.id, ...(att.payload.length ? { attachments: att.payload } : {}), ...(receipts !== null ? { receipts } : {}) },
    });
    setBusy(false);
    if (!r.ok) {
      att.sendingEnd();
      setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
      return;
    }
    att.sendingEnd();
    // Salió por correo: el servidor ya borró lo subido. Si salió por WhatsApp, lo adjuntado para el correo sobra.
    if (channel === 'gmail') att.clear();
    else att.discard();
    onCreated(r.data.thread);
  };
  return (
    <Modal open={open} title={forward ? t('forwardTitle') : t('title')} onClose={onClose}>
      {none ? (
        <div className="ui-modal-body">
          <p>{t('noAccounts')}</p>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="ui-modal-body ib-form">
            {!forward && wa && gmail.length > 0 && (
              <div className="ui-tabs ib-tabs" role="tablist" aria-label={t('channel')}>
                {(['whatsapp', 'gmail'] as const).map((c) => (
                  <button key={c} type="button" role="tab" aria-selected={channel === c} className={`ui-tab${channel === c ? ' is-active' : ''}`} onClick={() => setChannel(c)}>
                    {c === 'whatsapp' ? 'WhatsApp' : mailTab}
                  </button>
                ))}
              </div>
            )}
            {channel === 'whatsapp' && was.length > 1 && (
              <div className="ui-field">
                <label className="label" htmlFor="ib-from">
                  {t('from')}
                </label>
                <select id="ib-from" className="select" value={wa?.id ?? ''} onChange={(e) => setWaId(e.target.value)} data-testid="inbox-compose-account">
                  {was.map((a) => (
                    <option key={a.id} value={a.id}>
                      {waNumberLabel(a)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!forward && channel === 'gmail' && gmail.length > 1 && (
              <div className="ui-field">
                <label className="label" htmlFor="ib-from-mail">
                  {t('fromEmail')}
                </label>
                <select
                  id="ib-from-mail"
                  className="select"
                  value={mail?.id ?? ''}
                  onChange={(e) => {
                    setMailId(e.target.value);
                    setReceipts(null);
                  }}
                  data-testid="inbox-compose-mail-account"
                >
                  {gmail.map((a) => (
                    <option key={a.id} value={a.id}>
                      {`${a.address} (${a.mail === 'outlook' ? 'Outlook' : 'Gmail'})`}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="ui-field">
              <div className="ib-compose-label">
                <label className="label" htmlFor="ib-to">
                  {channel === 'whatsapp' ? t('phone') : t('to')}
                </label>
                {channel === 'gmail' && (
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={copies} aria-controls="ib-copies" data-testid="inbox-compose-copies" onClick={() => setCopies((v) => !v)}>
                    {t('copies')}
                  </button>
                )}
              </div>
              <input id="ib-to" className="input" autoFocus required value={to} maxLength={channel === 'whatsapp' ? 40 : 1000} inputMode={channel === 'whatsapp' ? 'tel' : 'email'} placeholder={channel === 'whatsapp' ? '+54 9 11 5555 0000' : 'ana@example.com'} onChange={(e) => setTo(e.target.value)} />
              {channel === 'whatsapp' && <p className="ui-help">{t('phoneHelp')}</p>}
            </div>
            {channel === 'gmail' && copies && (
              <div id="ib-copies" className="ib-form">
                <div className="ui-field">
                  <label className="label" htmlFor="ib-cc">
                    {t('cc')}
                  </label>
                  <input id="ib-cc" className="input" value={cc} maxLength={2000} inputMode="email" onChange={(e) => setCc(e.target.value)} data-testid="inbox-compose-cc" />
                </div>
                <div className="ui-field">
                  <label className="label" htmlFor="ib-bcc">
                    {t('bcc')}
                  </label>
                  <input id="ib-bcc" className="input" value={bcc} maxLength={2000} inputMode="email" onChange={(e) => setBcc(e.target.value)} data-testid="inbox-compose-bcc" />
                  <p className="ui-help">{t('bccHelp')}</p>
                </div>
              </div>
            )}
            {channel === 'gmail' && (
              <div className="ui-field">
                <label className="label" htmlFor="ib-subject">
                  {t('subject')}
                </label>
                <input id="ib-subject" className="input" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} />
              </div>
            )}
            <div className="ui-field">
              <div className="ib-compose-label">
                <label className="label" htmlFor="ib-body">
                  {forward ? t('forwardNote') : t('message')}
                </label>
                <span className="ib-row ib-compose-label-tools">
                  {/* Correo: el mismo formato que el campo de respuesta (⌘B, ⌘I; ⌘Z lo deshace). */}
                  {channel === 'gmail' && <EmailFormatBar target={bodyRef} setText={setBody} disabled={busy} compact />}
                  {channel === 'gmail' && <ReceiptToggle on={receiptsOn} onChange={setReceipts} disabled={busy} />}
                  <AiComposeButton ai={ai} className="btn btn-ghost btn-sm aic-open-label" showLabel size={15} />
                </span>
              </div>
              <AiComposeBar ai={ai} tone="app" />
              <textarea
                id="ib-body"
                ref={bodyRef}
                className="textarea"
                rows={5}
                value={body}
                maxLength={8000}
                required={!forward && channel === 'gmail' && att.payload.length === 0}
                onChange={(e) => setBody(e.target.value)}
                {...(channel === 'gmail' ? { onPaste: pics.onPaste, onDrop: pics.onDrop, onDragOver: pics.onDragOver } : {})}
                onKeyDown={(e) => {
                  if (channel === 'gmail' && formatShortcut(e, setBody)) return;
                  // ⌘J (Ctrl+J): "Ayudame a escribir", igual que en el campo de respuesta.
                  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
                    e.preventDefault();
                    e.stopPropagation();
                    ai.openBar();
                  }
                }}
              />
            </div>
            {channel === 'gmail' && <InlineImageStrip text={body} uploading={pics.uploading} />}
            {forward && forward.attachments.length > 0 && (
              <label className="ib-row ib-forward-atts">
                <span className="ui-switch">
                  <input type="checkbox" role="switch" checked={withAtts} onChange={(e) => setWithAtts(e.target.checked)} data-testid="inbox-forward-attachments" />
                </span>
                <span className="ib-forward-atts-text">
                  {t('forwardAttachments', { count: forward.attachments.length })}
                  <span className="ib-dim ib-forward-att-names" title={forward.attachments.map((a) => a.name).join(', ')}>
                    {forward.attachments.map((a) => a.name).join(', ')}
                  </span>
                </span>
              </label>
            )}
            {channel === 'gmail' && (
              <div className="ib-compose-attach">
                <AttachmentList state={att} disabled={busy} />
                <AttachButton state={att} disabled={busy} className="btn btn-ghost btn-sm ib-compose-attach-btn" />
              </div>
            )}
            {err && (
              <p className="ui-error" role="alert">
                {err}
              </p>
            )}
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (channel === 'gmail' && (att.uploading || att.failed || pics.uploading))}>
              {busy ? t('sending') : channel === 'whatsapp' && !body.trim() ? t('openChat') : t('send')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Atajos de teclado (?). */
export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('inbox.help');
  return (
    <Modal open={open} title={t('title')} onClose={onClose} wide>
      <div className="ui-modal-body">
        <dl className="ib-keys">
          {SHORTCUTS.map((s) => (
            <div key={s.id} className="ib-key-row">
              <dt>
                <span className="kbd">{s.keys}</span>
              </dt>
              <dd>{t(`keys.${s.id}`)}</dd>
            </div>
          ))}
        </dl>
        <WaShortcutList app="inbox" />
        <p className="ib-help">{t('dictation')}</p>
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={onClose}>
          {t('close')}
        </button>
      </div>
    </Modal>
  );
}

/** Crear, renombrar o borrar una carpeta, con su regla (qué chats entran solos). */
export function FolderDialog({
  open,
  folder,
  folders = [],
  parentId: defaultParent = null,
  onClose,
  onSaved,
}: {
  open: boolean;
  folder: FolderDto | null;
  /** Todas las carpetas, para elegir dentro de cuál va (sin ellas no se muestra el campo). */
  folders?: FolderDto[];
  /** Carpeta padre de una nueva ("Nueva subcarpeta"). */
  parentId?: string | null;
  onClose: () => void;
  onSaved: (f: FolderDto | null, deleted?: boolean) => void;
}) {
  const t = useTranslations('inbox.folders');
  const te = useTranslations('inbox.errors');
  const tTabs = useTranslations('inbox.tabs');
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(FOLDER_COLORS[0]);
  const [rule, setRule] = useState<FolderRule>({});
  // Etiqueta por IA (lib/inbox/ai-labels.ts): descripción, saltear la bandeja, marcar leído y pasar la bandeja actual.
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiSkip, setAiSkip] = useState(false);
  const [aiRead, setAiRead] = useState(false);
  const [aiBackfill, setAiBackfill] = useState(false);
  const [parent, setParent] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(folder?.name ?? '');
    setColor(folder?.color || FOLDER_COLORS[0]);
    setRule(folder?.rule ?? {});
    setAiPrompt(folder?.ai?.prompt ?? '');
    setAiSkip(folder?.ai?.skipInbox ?? false);
    setAiRead(folder?.ai?.markRead ?? false);
    setAiBackfill(false);
    setParent((folder ? folder.parentId : defaultParent) ?? '');
    setErr('');
    setConfirmDelete(false);
  }, [open, folder, defaultParent]);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setErr('');
    const cleanRule = rule.channel || rule.kind || rule.from?.trim() ? rule : null;
    const ai = aiPrompt.trim() ? { prompt: aiPrompt.trim(), skipInbox: aiSkip, markRead: aiRead } : null;
    const backfill = !!ai && aiBackfill;
    const parentId = parent || null;
    const r = folder
      ? await api<{ folders: FolderDto[] }>(`/api/inbox/folders/${folder.id}`, {
          method: 'PATCH',
          json: { name: name.trim(), color, rule: cleanRule, ai, backfill, ...(folders.length && parentId !== folder.parentId ? { move: { parentId, before: null } } : {}) },
        })
      : await api<{ folder: FolderDto }>('/api/inbox/folders', { method: 'POST', json: { name: name.trim(), color, rule: cleanRule, ai, backfill, parentId } });
    setBusy(false);
    if (!r.ok) {
      setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
      return;
    }
    const saved = folder ? ((r.data as { folders: FolderDto[] }).folders.find((f) => f.id === folder.id) ?? null) : (r.data as { folder: FolderDto }).folder;
    onSaved(saved);
  };
  const remove = async () => {
    if (!folder) return;
    setBusy(true);
    const r = await api(`/api/inbox/folders/${folder.id}`, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) {
      setErr(te('generic'));
      return;
    }
    onSaved(null, true);
  };
  return (
    <Modal open={open} title={folder ? t('editTitle') : t('newTitle')} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="ui-modal-body ib-form">
          <div className="ui-field">
            <label className="label" htmlFor="ib-folder-name">
              {t('name')}
            </label>
            <input id="ib-folder-name" className="input" autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {folders.length > 0 && (
            <div className="ui-field">
              <label className="label" htmlFor="ib-folder-parent">
                {t('parent')}
              </label>
              <select id="ib-folder-parent" className="select" value={parent} onChange={(e) => setParent(e.target.value)}>
                <option value="">{t('topLevel')}</option>
                {flattenTree(folders).map(({ folder: f, depth }) => {
                  const ok = folder ? canMoveFolder(folders, folder.id, f.id) === 'ok' : depthOf(folders, f.id) + 1 <= MAX_FOLDER_DEPTH;
                  return (
                    <option key={f.id} value={f.id} disabled={!ok}>
                      {`${'\u00a0\u00a0'.repeat(depth)}${f.name}`}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          <fieldset className="ib-fieldset">
            <legend className="label">{t('color')}</legend>
            <div className="ib-swatches">
              {FOLDER_COLORS.map((c) => (
                <label key={c} className={`ib-swatch-pick${color === c ? ' is-on' : ''}`} style={{ background: c }}>
                  <input type="radio" name="ib-color" className="sr-only" value={c} checked={color === c} onChange={() => setColor(c)} />
                  <span className="sr-only">{c}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="ib-fieldset">
            <legend className="label">{t('rule')}</legend>
            <p className="ui-help">{t('ruleHelp')}</p>
            <div className="ib-rule">
              <label className="sr-only" htmlFor="ib-rule-ch">
                {t('ruleChannel')}
              </label>
              <select id="ib-rule-ch" className="select" value={rule.channel ?? ''} onChange={(e) => setRule({ ...rule, channel: (e.target.value || undefined) as FolderRule['channel'] })}>
                <option value="">{t('anyChannel')}</option>
                <option value="whatsapp">WhatsApp</option>
                {/* El canal de correo: Gmail y Outlook. */}
                <option value="gmail">{tTabs('email')}</option>
              </select>
              <label className="sr-only" htmlFor="ib-rule-kind">
                {t('ruleKind')}
              </label>
              <select id="ib-rule-kind" className="select" value={rule.kind ?? ''} onChange={(e) => setRule({ ...rule, kind: (e.target.value || undefined) as FolderRule['kind'] })}>
                <option value="">{t('anyKind')}</option>
                <option value="dm">{t('kindDm')}</option>
                <option value="group">{t('kindGroup')}</option>
                <option value="email">{t('kindEmail')}</option>
              </select>
              <label className="sr-only" htmlFor="ib-rule-from">
                {t('ruleFrom')}
              </label>
              <input id="ib-rule-from" className="input" placeholder={t('ruleFrom')} maxLength={80} value={rule.from ?? ''} onChange={(e) => setRule({ ...rule, from: e.target.value })} />
            </div>
          </fieldset>
          <fieldset className="ib-fieldset" data-testid="ib-folder-ai">
            <legend className="label">{t('ai.title')}</legend>
            <label className="ui-help" htmlFor="ib-folder-ai-prompt">
              {t('ai.help')}
            </label>
            <textarea
              id="ib-folder-ai-prompt"
              className="textarea"
              rows={3}
              maxLength={LIMITS.folderAiPrompt}
              placeholder={t('ai.placeholder')}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              data-testid="ib-folder-ai-prompt"
            />
            {aiPrompt.trim() && (
              <div className="ib-ai-opts">
                <label className="ib-row">
                  <span className="ui-switch">
                    <input type="checkbox" role="switch" checked={aiSkip} onChange={(e) => setAiSkip(e.target.checked)} data-testid="ib-folder-ai-skip" />
                  </span>
                  <span>{t('ai.skipInbox')}</span>
                </label>
                <label className="ib-row">
                  <span className="ui-switch">
                    <input type="checkbox" role="switch" checked={aiRead} onChange={(e) => setAiRead(e.target.checked)} data-testid="ib-folder-ai-read" />
                  </span>
                  <span>{t('ai.markRead')}</span>
                </label>
                <label className="ib-row">
                  <span className="ui-switch">
                    <input type="checkbox" role="switch" checked={aiBackfill} onChange={(e) => setAiBackfill(e.target.checked)} data-testid="ib-folder-ai-backfill" />
                  </span>
                  <span>{t('ai.backfill')}</span>
                </label>
              </div>
            )}
          </fieldset>
          {err && (
            <p className="ui-error" role="alert">
              {err}
            </p>
          )}
          {confirmDelete && (
            <div className="ib-confirm" role="alert">
              <p>{t('deleteConfirm', { name: folder?.name ?? '' })}</p>
              <div className="ib-row">
                <button type="button" className="btn btn-secondary btn-sm" autoFocus onClick={() => setConfirmDelete(false)}>
                  {t('cancel')}
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => void remove()} disabled={busy}>
                  {t('deleteYes')}
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="ui-modal-foot">
          {folder && !confirmDelete && (
            <button type="button" className="btn btn-ghost btn-sm ib-danger ib-foot-left" onClick={() => setConfirmDelete(true)}>
              {t('delete')}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !name.trim()}>
            {folder ? t('save') : t('create')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
