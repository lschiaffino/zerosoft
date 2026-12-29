'use client';

import { forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { FolderDto, MessageDto, ScheduledDto, SnippetDto, ThreadDto } from '@/lib/inbox/types';
import { avatarHue, longWhen, api } from './api';
import { formatTimeAgo } from '@/lib/datetime';
import Avatar from '@/components/groups/wa/Avatar';
import { fileSize } from '@/components/groups/wa/format';
import { EMAIL_ATTACHMENT_MAX_BYTES } from '@/lib/inbox/attachments-shared';
import { chatName, phoneLabel } from './wa/util';
import { parseRecipients, recipientLabel, recipientLine } from './email-recipients';
import ScheduledList from './ScheduledList';
import ChatViewers from '@/components/groups/wa/ChatViewers';
import Composer, { type ComposerHandle, type ReplyContext } from './Composer';
import { useInboxThreadCommands } from './slash-commands';
import { useChatCommands } from '@/components/ui/useChatCommands';
import { Forwarded, Person, Sparkle, UserPlus } from '@/components/groups/wa/icons';
import { showDetailsTab } from '@/components/groups/wa/DetailsTabs';
import { TEAM_TAB } from './team-tab';
import InviteCard from './InviteCard';
import MailFrame from './MailFrame';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { hasInvite } from './invite-match';
import { PromiseCue } from '@/components/groups/wa/PromiseCue';
import { onePlayerProps, useOnePlayer } from '@/lib/one-player';

export interface ThreadDetail {
  thread: ThreadDto;
  messages: MessageDto[];
  more: boolean;
  scheduled: ScheduledDto[];
  /** Mensaje al que ir (resultado de búsqueda). */
  focus?: string;
}

/** Partes de un texto con links clicables (con y sin https://) y emails. */
function linkify(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(https?:\/\/[^\s<]+|www\.[^\s<]+|[\w.+-]+@[\w-]+\.[\w.-]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const raw = m[0].replace(/[).,;:!?]+$/, '');
    const href = raw.includes('@') && !raw.startsWith('http') ? `mailto:${raw}` : raw.startsWith('www.') ? `https://${raw}` : raw;
    out.push(
      <a key={i++} href={href} target="_blank" rel="noopener noreferrer nofollow">
        {raw}
      </a>,
    );
    last = m.index + raw.length;
    re.lastIndex = last;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Separa el texto propio de la parte citada de un correo. */
function splitQuoted(body: string): [string, string] {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^(On|El|Em) .{4,200}(wrote|escribió|escreveu):$/.test(l) || (/^>/.test(l) && i > 0)) {
      return [lines.slice(0, i).join('\n').trim(), lines.slice(i).join('\n')];
    }
  }
  return [body, ''];
}

function Media({ m }: { m: MessageDto }) {
  const t = useTranslations('inbox.message');
  const label = t(`media.${['image', 'video', 'audio', 'document', 'sticker'].includes(m.mediaType) ? m.mediaType : 'document'}`);
  useOnePlayer();
  if (!m.hasMedia) return <span className="ib-media-tag">{m.mediaName || label}</span>;
  const src = `/api/inbox/media/${m.id}`;
  if (m.mediaType === 'image' || m.mediaType === 'sticker') {
    return (
      <a href={src} target="_blank" rel="noopener noreferrer" className="ib-media-img">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={m.body || label} loading="lazy" />
      </a>
    );
  }
  if (m.mediaType === 'audio') return <audio className="ib-media-audio" {...onePlayerProps} controls preload="none" src={src} aria-label={label} />;
  if (m.mediaType === 'video') return <video className="ib-media-video" {...onePlayerProps} controls preload="none" src={src} aria-label={label} />;
  return (
    <a href={src} className="ib-media-doc" download>
      {m.mediaName || label}
    </a>
  );
}

/** Lo que dice el ícono de un adjunto: la extensión (PDF, ZIP), o el tipo si no tiene. */
function attachmentLabel(name: string, type: string): string {
  const sub = type.split('/')[1]?.split(/[+.;-]/)[0] ?? '';
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? (sub && sub !== 'vnd' && sub.length <= 4 ? sub : '');
  return ext.slice(0, 4).toUpperCase() || '·';
}

/**
 * Confirmación de lectura de un correo que mandé (lib/inbox/read-receipts.ts): "Abierto hace 2 h" con la cantidad de
 * veces y la última en el título, o "Sin abrir todavía". El tiempo relativo se recalcula cada minuto.
 */
function ReadReceipt({ receipt }: { receipt: NonNullable<MessageDto['receipt']> }) {
  const t = useTranslations('inbox.message.receipt');
  const locale = useLocale();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  const opened = receipt.opens > 0 && !!receipt.firstOpenAt;
  const label = opened ? t('opened', { when: formatTimeAgo(receipt.firstOpenAt!, locale) }) : t('notOpened');
  const title = opened ? t('openedTitle', { count: receipt.opens, last: longWhen(receipt.lastOpenAt ?? receipt.firstOpenAt!, locale) }) : t('notOpenedTitle');
  return (
    <span className={`ib-receipt${opened ? ' is-opened' : ''}`} data-testid="mail-receipt" data-state={opened ? 'opened' : 'unopened'} data-opens={receipt.opens} title={title}>
      <span className="ib-receipt-dot" aria-hidden="true" />
      <span>{label}</span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

/**
 * Correo: el hilo en una línea (como el resumen de Superhuman), debajo de la cabecera. Se pide a mano ("Resumir en una
 * línea") y queda guardado; si llegaron correos después dice que está viejo y se actualiza con un clic. La fila de la
 * lista lo muestra mientras siga al día.
 */
function SummaryLine({ thread, onError }: { thread: ThreadDto; onError: (code: string) => void }) {
  const t = useTranslations('inbox.summary');
  const [busy, setBusy] = useState(false);
  // Lo recién pedido se ve enseguida; cuando llega el hilo con el resumen guardado, manda ese.
  const [fresh, setFresh] = useState<{ id: string; text: string } | null>(null);
  const text = fresh?.id === thread.id ? fresh.text : thread.summary;
  const stale = fresh?.id === thread.id ? false : !!thread.summaryStale;
  const summarize = async () => {
    setBusy(true);
    const id = thread.id;
    const r = await api<{ summary: { text: string } }>(`/api/inbox/threads/${encodeURIComponent(id)}/wa`, { method: 'POST', json: { action: 'summary' } });
    setBusy(false);
    if (!r.ok) onError(r.data.error ?? 'generic');
    else setFresh({ id, text: r.data.summary.text });
  };
  return (
    <div className="ib-summary-line" data-testid="mail-summary" aria-busy={busy || undefined}>
      <span className="ib-summary-icon" aria-hidden="true">
        <Sparkle size={14} />
      </span>
      {text ? (
        <p className="ib-summary-text" dir="auto" title={text} data-testid="mail-summary-text">
          <span className="sr-only">{t('label')}: </span>
          {text}
          {stale && <span className="ib-dim"> · {t('stale')}</span>}
        </p>
      ) : (
        <p className="ib-summary-text ib-dim">{t('hint')}</p>
      )}
      <button type="button" className="btn btn-ghost btn-sm ib-summary-btn" onClick={() => void summarize()} disabled={busy} data-testid="mail-summarize">
        {busy ? t('busy') : text ? t('refresh') : t('make')}
      </button>
    </div>
  );
}

function Bubble({
  m,
  group,
  email,
  outlook = false,
  onForward,
  onUnsubscribe,
  late = false,
  blocked = false,
  onBlock,
}: {
  m: MessageDto;
  group: boolean;
  email: boolean;
  outlook?: boolean;
  onForward?: (m: MessageDto) => void;
  onUnsubscribe?: (m: MessageDto) => void;
  /** Correo que la misma dirección mandó después de que pediste la baja: "sigue escribiendo". */
  late?: boolean;
  /** Quien lo manda está bloqueado (lib/inbox/subscriptions.ts). */
  blocked?: boolean;
  onBlock?: (m: MessageDto) => void;
}) {
  const t = useTranslations('inbox.message');
  const locale = useLocale();
  const [showQuote, setShowQuote] = useState(false);
  // Correo con HTML: se ve con su formato en un marco aislado; las imágenes de afuera, solo si se piden.
  const [asText, setAsText] = useState(false);
  const [images, setImages] = useState(false);
  const time = new Date(m.sentAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (email) {
    const [own, quoted] = splitQuoted(m.body);
    // La copia oculta solo está en los correos míos (lib/inbox/gmail.ts la guarda al mandar o al sincronizar Enviados).
    const recipients = recipientLine(m.emailTo, m.emailCc, m.fromMe ? (m.meta?.bcc ?? '') : '');
    return (
      <article className={`ib-mail${m.fromMe ? ' is-me' : ''}`}>
        <header className="ib-mail-head">
          <strong>{m.fromMe ? t('me') : m.senderName || m.senderHandle}</strong>
          {/* Salió desde un alias "Enviar como" de la cuenta (lib/inbox/send-as.ts). */}
          {m.fromMe && m.meta?.from && (
            <span className="ib-dim" data-testid="mail-from" title={m.meta.from}>
              {' '}
              {t('fromAlias', { address: m.meta.from })}
            </span>
          )}
          {!m.fromMe && m.senderHandle && m.senderName && <span className="ib-dim"> {m.senderHandle}</span>}
          {/* La respuesta automática de ausencia (lib/inbox/away.ts): no la escribió la persona. */}
          {m.fromMe && m.meta?.away && (
            <span className="ib-dim ib-mail-away" data-testid="mail-away">
              {t('autoReply')}
            </span>
          )}
          {/* Un correo de una lista (List-Unsubscribe): darse de baja al lado de quien lo manda, como Gmail. */}
          {/* Sigue escribiendo después de la baja: Bloquear (sus correos van directo a Hecho), o "Bloqueado". */}
          {!m.fromMe && late && (blocked ? (
            <span className="ib-dim ib-mail-unsub-done" data-testid="mail-blocked">
              {t('blocked')}
            </span>
          ) : onBlock ? (
            <button type="button" className="btn btn-ghost btn-sm ib-mail-unsub" data-testid="mail-block" title={t('blockHint')} onClick={() => onBlock(m)}>
              {t('block')}
            </button>
          ) : null)}
          {!m.fromMe && !late && m.meta?.unsub && (m.meta.unsub.at ? (
            <span className="ib-dim ib-mail-unsub-done" data-testid="mail-unsubscribed">
              {t('unsubscribed')}
            </span>
          ) : onUnsubscribe ? (
            <button type="button" className="btn btn-ghost btn-sm ib-mail-unsub" data-testid="mail-unsubscribe" data-method={m.meta.unsub.method} onClick={() => onUnsubscribe(m)}>
              {t('unsubscribe')}
            </button>
          ) : null)}
          <span className="ib-dim ib-mail-time">{longWhen(m.sentAt, locale)}</span>
          {m.fromMe && m.receipt && <ReadReceipt receipt={m.receipt} />}
          {onForward && m.status !== 'failed' && (
            <button type="button" className="btn btn-ghost btn-sm btn-icon ib-mail-forward" aria-label={t('forward')} title={t('forward')} data-testid="mail-forward" onClick={() => onForward(m)}>
              <Forwarded size={16} />
            </button>
          )}
        </header>
        {recipients && (
          <p className="ib-mail-recipients ib-dim" data-testid="mail-recipients">
            {recipients.to.length > 0 && (
              <span data-testid="mail-to" title={recipients.to.map((r) => r.email).join(', ')}>
                {t('to')} {recipients.to.map(recipientLabel).join(', ')}
              </span>
            )}
            {recipients.cc.length > 0 && (
              <span data-testid="mail-cc" title={recipients.cc.map((r) => r.email).join(', ')}>
                {t('cc')} {recipients.cc.map(recipientLabel).join(', ')}
              </span>
            )}
            {recipients.bcc.length > 0 && (
              <span data-testid="mail-bcc" title={recipients.bcc.map((r) => r.email).join(', ')}>
                {t('bcc')} {recipients.bcc.map(recipientLabel).join(', ')}
              </span>
            )}
          </p>
        )}
        {m.subject && <p className="ib-mail-subject">{m.subject}</p>}
        {/* Una invitación de calendario: la tarjeta con Sí / Quizás / No y los choques con la agenda (InviteCard). */}
        {!m.fromMe && hasInvite(m.meta?.attachments) && <InviteCard messageId={m.id} />}
        {m.hasHtml && !asText ? (
          <div className="ib-mail-html">
            <MailFrame
              src={`/api/inbox/media/${encodeURIComponent(m.id)}?html=1${images ? '&images=1' : ''}`}
              title={t('htmlTitle', { from: m.senderName || m.senderHandle || '' })}
            />
            <div className="ib-row ib-mail-html-bar">
              {!images && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImages(true)}>
                  {t('loadImages')}
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsText(true)}>
                {t('showText')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ib-mail-body">{linkify(own || m.body)}</div>
            {m.hasHtml && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsText(false)}>
                {t('showFormatted')}
              </button>
            )}
          </>
        )}
        {quoted && (!m.hasHtml || asText) && (
          <button type="button" className="btn btn-ghost btn-sm ib-quote-toggle" aria-expanded={showQuote} onClick={() => setShowQuote((v) => !v)}>
            {showQuote ? t('hideQuote') : t('showQuote')}
          </button>
        )}
        {quoted && showQuote && <div className="ib-mail-body ib-quoted">{quoted}</div>}
        {!!m.meta?.attachments?.length && (
          <ul className="ib-mail-atts" aria-label={t('attachments')} data-testid="mail-attachments">
            {m.meta.attachments.map((a, i) => {
              // Uno grande se abre en Gmail o en Outlook en la web (zerosoft no lo baja): pestaña nueva. Sin tamaño conocido,
              // también en otra pestaña: si resulta grande, el servidor lleva allá en vez de bajar su página como archivo.
              const big = a.size > EMAIL_ATTACHMENT_MAX_BYTES;
              const newTab = big || !a.size;
              const size = fileSize(a.size, locale);
              return (
                <li key={`${i}-${a.name}`}>
                  <a
                    className="ib-mail-att"
                    href={`/api/inbox/media/${encodeURIComponent(m.id)}?att=${i}`}
                    {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : { download: a.name })}
                    aria-label={big ? t(outlook ? 'attachmentOpenOutlook' : 'attachmentOpen', { name: a.name, size }) : t('attachmentDownload', { name: a.name, size })}
                  >
                    <span className="ib-mail-att-icon" aria-hidden="true">
                      {attachmentLabel(a.name, a.type)}
                    </span>
                    <span className="ib-mail-att-name" title={a.name}>
                      {a.name}
                    </span>
                    <span className="ib-dim ib-mail-att-size">{big ? t(outlook ? 'attachmentInOutlook' : 'attachmentInGmail', { size }) : size}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </article>
    );
  }
  return (
    <div className={`ib-msg${m.fromMe ? ' is-me' : ''}${m.revoked ? ' is-revoked' : ''}`}>
      <div className="ib-bubble">
        {group && !m.fromMe && <span className="ib-sender" style={{ color: `hsl(${avatarHue(m.senderHandle || m.senderName)} 55% 38%)` }}>{m.senderName || m.senderHandle}</span>}
        {m.mediaType && <Media m={m} />}
        {m.body && <p className="ib-text">{linkify(m.body)}</p>}
        <span className="ib-meta">
          {m.revoked && <span className="ib-revoked">{t('revoked')}</span>}
          {m.edited && <span>{t('edited')}</span>}
          <time dateTime={m.sentAt}>{time}</time>
          {m.fromMe && m.status && (
            <span className={`ib-ack ib-ack-${m.status}`} role="img" aria-label={t(`status.${['sent', 'delivered', 'read', 'failed'].includes(m.status) ? m.status : 'sent'}`)}>
              {m.status === 'failed' ? '!' : m.status === 'sent' ? '✓' : '✓✓'}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function dayLabel(iso: string, locale: string, today: string, yesterday: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return today;
  if (d.toDateString() === new Date(now.getTime() - 86_400_000).toDateString()) return yesterday;
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/**
 * Conversación abierta: cabecera con acciones, notas para la IA, mensajes
 * (burbujas como WhatsApp Web, tarjetas en correo), programados y el campo.
 */
const Conversation = forwardRef<
  ComposerHandle,
  {
    detail: ThreadDetail;
    folders: FolderDto[];
    snippets: SnippetDto[];
    connected: boolean;
    /** Se está abriendo otro chat (esta conversación es la anterior hasta que llegue). */
    paused?: boolean;
    onBack: () => void;
    onAction: (action: string) => void;
    onSent: (messages: MessageDto[], info?: { autoReminder?: string; done?: boolean }) => void;
    onSendLater: (text: string, opts?: { replyAll?: boolean; bcc?: string[]; from?: string }) => void;
    onScheduledChange: () => void;
    onRename: (title: string) => void;
    onError: (code: string) => void;
    loadOlder: () => Promise<unknown>;
    /** Correo: el panel de la persona (components/inbox/EmailPersonPanel.tsx) está abierto. */
    infoOpen?: boolean;
    onToggleInfo?: () => void;
    /** Correo: la cuenta es de Gmail o de Outlook (el nombre que se muestra y dónde se abre un adjunto grande). */
    mailProvider?: 'gmail' | 'outlook';
    /** Correo: la confirmación de lectura de la cuenta, el punto de partida del ojo del campo de respuesta. */
    readReceipts?: boolean;
    /** Correo: la dirección de la cuenta (la respuesta a todos no se manda a una misma). */
    mailAddress?: string;
    /** Gmail con alias "Enviar como": las direcciones desde las que puede salir la respuesta, la de la cuenta primero (lib/inbox/send-as.ts). */
    mailSendAs?: Array<{ email: string; name: string }>;
    /** Correo: reenviar uno de los correos del hilo (abre el diálogo de reenviar). */
    onForward?: (m: MessageDto) => void;
    /** Correo: se pidió la baja de la lista de un correo del hilo (lib/inbox/unsubscribe.ts); el hilo pasa a Hecho. */
    onUnsubscribed?: (name: string) => void;
    /** Correo: se bloqueó a quien sigue escribiendo después de la baja; `threadIds`, los hilos que pasaron a Hecho. */
    onBlocked?: (name: string, handle: string, threadIds: string[]) => void;
    /** Recordatorio del hilo para la promesa del último mensaje mío (components/groups/wa/PromiseCue.tsx). */
    onRemind?: (at: string) => Promise<boolean>;
  }
>(function Conversation({ detail, folders, snippets, connected, paused, onBack, onAction, onSent, onSendLater, onScheduledChange, onRename, onError, loadOlder, infoOpen, onToggleInfo, mailProvider, readReceipts = false, mailAddress = '', mailSendAs, onForward, onUnsubscribed, onBlocked, onRemind }, composerRef) {
  const t = useTranslations('inbox');
  const locale = useLocale();
  const { thread, messages, scheduled } = detail;
  // El último correo mío del hilo, para la promesa con fecha (components/groups/wa/PromiseCue.tsx).
  const lastMine = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.fromMe) return m.revoked || !m.body || m.meta?.away ? null : { id: m.id, body: m.body, sentAt: m.sentAt };
    }
    return null;
  }, [messages]);
  // Lo que te prometieron: el último correo del hilo, si es de la otra persona y lo escribió alguien (no un boletín
  // ni un correo automático: "we'll ship it tomorrow" de una tienda no es una promesa a seguir).
  const lastTheirs = useMemo(() => {
    const m = messages[messages.length - 1];
    return !m || m.fromMe || m.revoked || !m.body || m.meta?.auto || m.meta?.unsub ? null : { id: m.id, body: m.body, sentAt: m.sentAt };
  }, [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [notesState, setNotesState] = useState<'' | 'saving' | 'saved'>('');
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(thread.title);
  const lastId = useRef('');
  const email = thread.channel === 'gmail';
  const group = thread.kind === 'group';
  const w = useTranslations('inboxWa');
  const displayName = chatName(thread, w('group'));
  // Correo: a quién va la respuesta (el último correo del hilo) y los nombres que se conocen de cada dirección.
  const reply = useMemo<ReplyContext | undefined>(() => {
    if (!email) return undefined;
    const names: Record<string, string> = {};
    for (const m of messages) {
      if (!m.fromMe && m.senderName && m.senderHandle) names[m.senderHandle.toLowerCase()] ??= m.senderName;
      for (const r of [...parseRecipients(m.emailTo), ...parseRecipients(m.emailCc)]) if (r.name) names[r.email.toLowerCase()] ??= r.name;
    }
    const last = messages.length ? messages[messages.length - 1] : null;
    // Con alias "Enviar como": ninguna de mis direcciones recibe la respuesta, y se elige desde cuál sale.
    const aliases = mailSendAs && mailSendAs.length > 1 ? mailSendAs : undefined;
    return {
      last: last ? { fromMe: last.fromMe, senderHandle: last.senderHandle, emailTo: last.emailTo, emailCc: last.emailCc, ...(last.fromMe && last.meta?.from ? { from: last.meta.from } : {}) } : null,
      lastId: last?.id ?? '',
      own: aliases ? aliases.map((a) => a.email).join(', ') : mailAddress,
      names,
      ...(aliases ? { sendAs: aliases } : {}),
    };
  }, [email, messages, mailAddress, mailSendAs]);

  // Al abrir o al llegar uno nuevo: abajo de todo.
  useLayoutEffect(() => {
    const el = scroller.current;
    const last = messages[messages.length - 1]?.id ?? '';
    if (el && last !== lastId.current) {
      el.scrollTop = el.scrollHeight;
      lastId.current = last;
    }
  }, [messages]);

  // Ir al mensaje buscado: centrado y marcado un momento.
  useEffect(() => {
    if (!detail.focus) return;
    const el = scroller.current?.querySelector<HTMLElement>(`[data-msg="${CSS.escape(detail.focus)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('ib-msg-hit');
    const id = window.setTimeout(() => el.classList.remove('ib-msg-hit'), 2600);
    return () => window.clearTimeout(id);
  }, [detail.focus, detail.thread.id]);

  // Otro hilo: todo vuelve a cero. Un título nuevo (renombrar, o el que llega del servidor) solo cambia el
  // título (y no pisa el que se está escribiendo): las notas abiertas con texto sin guardar siguen como estaban.
  const renamingRef = useRef(renaming);
  renamingRef.current = renaming;
  useEffect(() => {
    setRenaming(false);
    setNotesOpen(false);
    setNotesState('');
    setTitle(thread.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread.id]);
  useEffect(() => {
    if (!renamingRef.current) setTitle(thread.title);
  }, [thread.title]);

  // Darse de baja de una lista: el correo más nuevo del hilo que dice cómo (List-Unsubscribe) y todavía no se pidió.
  const [unsubOf, setUnsubOf] = useState<MessageDto | null>(null);
  const [unsubBusy, setUnsubBusy] = useState(false);
  // Uno de quien ya se pidió la baja no cuenta (para ese está Bloquear).
  const unsubTarget = useMemo(() => {
    if (!email || !connected || !onUnsubscribed) return null;
    const asked = new Set(messages.filter((x) => !x.fromMe && x.meta?.unsub?.at).map((x) => (x.senderHandle || '').toLowerCase()));
    return [...messages].reverse().find((m) => !m.fromMe && m.meta?.unsub && !m.meta.unsub.at && !asked.has((m.senderHandle || '').toLowerCase())) ?? null;
  }, [email, connected, onUnsubscribed, messages]);
  useEffect(() => {
    setUnsubOf(null);
    setUnsubBusy(false);
  }, [thread.id]);
  const unsubName = (m: MessageDto) => m.senderName || m.senderHandle || thread.title;
  const confirmUnsub = async () => {
    const m = unsubOf;
    const info = m?.meta?.unsub;
    if (!m || !info) return;
    // La página de la baja se abre en el mismo clic (si no, el navegador la bloquea como ventana emergente).
    if (info.method === 'link' && info.url) window.open(info.url, '_blank', 'noopener,noreferrer');
    setUnsubBusy(true);
    const r = await api(`/api/inbox/messages/${encodeURIComponent(m.id)}`, { method: 'PATCH', json: { action: 'unsubscribe' } });
    setUnsubBusy(false);
    setUnsubOf(null);
    if (!r.ok) onError(r.data.error ?? 'generic');
    else onUnsubscribed?.(unsubName(m));
  };

  // Quien sigue escribiendo después de la baja: por dirección, la baja más vieja; lo que mandó después se puede bloquear.
  const unsubSince = useMemo(() => {
    const out = new Map<string, string>();
    for (const x of messages) {
      const at = x.meta?.unsub?.at;
      const h = (x.senderHandle || '').toLowerCase();
      if (!x.fromMe && at && h && (!out.has(h) || at < out.get(h)!)) out.set(h, at);
    }
    return out;
  }, [messages]);
  const isLate = (m: MessageDto) => {
    if (!email || m.fromMe) return false;
    const since = unsubSince.get((m.senderHandle || '').toLowerCase());
    return !!since && m.sentAt > since;
  };
  const [blockOf, setBlockOf] = useState<MessageDto | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  useEffect(() => {
    setBlockOf(null);
    setBlockBusy(false);
  }, [thread.id]);
  const confirmBlock = async () => {
    const m = blockOf;
    if (!m) return;
    setBlockBusy(true);
    const r = await api<{ handle: string; threadIds: string[] }>('/api/inbox/subscriptions', { method: 'POST', json: { op: 'block', handle: m.senderHandle } });
    setBlockBusy(false);
    setBlockOf(null);
    if (!r.ok) onError(r.data.error ?? 'generic');
    else onBlocked?.(unsubName(m), r.data.handle, r.data.threadIds ?? []);
  };

  // Comandos "/" del campo: las mismas acciones de esta cabecera y de "Más acciones".
  const slashCommands = useInboxThreadCommands({ thread, onAction, openNotes: () => void openNotes(), rename: () => setRenaming(true), ...(unsubTarget ? { unsubscribe: () => setUnsubOf(unsubTarget) } : {}) });
  // Las mismas acciones también en ⌘K (como Superhuman).
  useChatCommands(thread.title, slashCommands, { prefix: 'inbox-chat' });

  const openNotes = async () => {
    if (notesOpen) {
      setNotesOpen(false);
      return;
    }
    const r = await api<{ notes: string }>(`/api/inbox/threads/${thread.id}`);
    setNotes(r.ok ? String(r.data.notes ?? '') : '');
    setNotesOpen(true);
  };

  const saveNotes = async () => {
    setNotesState('saving');
    const r = await api(`/api/inbox/threads/${thread.id}`, { method: 'PATCH', json: { notes } });
    setNotesState(r.ok ? 'saved' : '');
    if (!r.ok) onError(r.data.error ?? 'generic');
  };


  const folderNames = thread.folderIds.map((id) => folders.find((f) => f.id === id)?.name).filter(Boolean) as string[];
  let prevDay = '';

  return (
    <section className="ib-convo" aria-label={thread.title}>
      <header className="ib-convo-head">
        <button type="button" className="btn btn-ghost btn-sm btn-icon ib-back" onClick={onBack} aria-label={t('actions.back')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <Avatar name={displayName} kind={group ? 'group' : 'dm'} src={thread.avatar || undefined} seed={thread.id} size={36} />
        <div className="ib-convo-title">
          {renaming ? (
            <form
              className="ib-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (title.trim()) onRename(title.trim());
                setRenaming(false);
              }}
            >
              <label className="sr-only" htmlFor="ib-rename">
                {t('actions.rename')}
              </label>
              <input
                id="ib-rename"
                className="input"
                value={title}
                maxLength={200}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setTitle(thread.title);
                    setRenaming(false);
                  }
                }}
              />
              <button type="submit" className="btn btn-primary btn-sm">
                {t('actions.save')}
              </button>
            </form>
          ) : (
            <button type="button" className="ib-title-btn" onClick={() => setRenaming(true)} title={t('actions.rename')}>
              <h2 className="ib-h2">{displayName}</h2>
            </button>
          )}
          <p className="ib-sub" data-testid="inbox-thread-sub">
            <span className="ib-chan" data-testid="inbox-thread-channel">{thread.channel === 'gmail' ? (mailProvider === 'outlook' ? 'Outlook' : 'Gmail') : group ? t('list.group') : 'WhatsApp'}</span>
            {thread.handle && !(thread.channel === 'whatsapp' && group) && <span className="ib-dim"> {thread.channel === 'whatsapp' ? phoneLabel(thread.handle) : thread.handle}</span>}
            {folderNames.map((n) => (
              <span key={n} className="ib-tag" data-testid="inbox-thread-folder">
                {n}
              </span>
            ))}
            {thread.snoozedUntil && <span className="ib-tag">{t('list.snoozedUntil', { when: longWhen(thread.snoozedUntil, locale) })}</span>}
            {thread.followUpAt && <span className="ib-tag" data-testid="ib-follow-up-tag">{t('list.followUpAt', { when: longWhen(thread.followUpAt, locale) })}</span>}
          </p>
        </div>
        <div className="ib-convo-actions" data-tour="inbox-triage">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAction(thread.done ? 'undone' : 'done')} title={thread.done ? '⇧E' : 'E'} data-testid="inbox-convo-done" data-done={thread.done ? '1' : '0'}>
            {thread.done ? t('actions.undone') : t('actions.done')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAction('snooze')} title="H">
            {t('actions.snooze')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm ib-hide-sm" onClick={() => onAction('followUp')} title="F">
            {t('actions.followUp')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm ib-hide-sm" onClick={() => onAction('move')} title="V">
            {t('actions.move')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm ib-hide-sm" onClick={() => void openNotes()} aria-expanded={notesOpen}>
            {t('actions.notes')}
          </button>
          {email && !group && onToggleInfo && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon"
              onClick={() => {
                // Compartir y comentar con el equipo: la pestaña Equipo del panel de la persona (components/inbox/ThreadTeam.tsx).
                showDetailsTab(TEAM_TAB);
                if (!infoOpen) onToggleInfo();
              }}
              aria-label={t('team.open')}
              title={t('team.open')}
              data-testid="inbox-team-open"
            >
              <UserPlus size={18} />
            </button>
          )}
          {email && !group && onToggleInfo && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm btn-icon ib-person-toggle${infoOpen ? ' is-on' : ''}`}
              onClick={onToggleInfo}
              aria-expanded={!!infoOpen}
              aria-label={t('person.open')}
              title={t('person.open')}
              data-testid="email-person-toggle"
            >
              <Person size={18} />
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onAction('more')} aria-label={t('actions.more')} title={t('actions.more')} data-testid="inbox-convo-more">
            ⋯
          </button>
        </div>
      </header>
      {email && <SummaryLine thread={thread} onError={onError} />}
      {notesOpen && (
        <div className="ib-notes">
          <label className="label" htmlFor="ib-notes-text">
            {t('notes.label')}
          </label>
          <p className="ib-help">{t('notes.help')}</p>
          <textarea id="ib-notes-text" className="textarea" rows={5} value={notes} maxLength={20000} onChange={(e) => {
            setNotes(e.target.value);
            setNotesState('');
          }} />
          <div className="ib-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void saveNotes()} disabled={notesState === 'saving'}>
              {notesState === 'saving' ? t('notes.saving') : t('notes.save')}
            </button>
            {notesState === 'saved' && <span className="ib-dim">{t('notes.saved')}</span>}
          </div>
        </div>
      )}
      <div className="ib-messages" ref={scroller} tabIndex={-1}>
        {detail.more && (
          <div className="ib-older">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadOlder()}>
              {t('message.older')}
            </button>
          </div>
        )}
        {messages.length === 0 && <p className="ib-empty-convo">{t('message.empty')}</p>}
        {messages.map((m) => {
          const day = new Date(m.sentAt).toDateString();
          const sep = day !== prevDay;
          prevDay = day;
          return (
            <div key={m.id} data-msg={m.id} data-focus-target={detail.focus === m.id ? 'true' : undefined}>
              {sep && (
                <div className="ib-day" role="separator">
                  <span>{dayLabel(m.sentAt, locale, t('message.today'), t('message.yesterday'))}</span>
                </div>
              )}
              <Bubble
                m={m}
                group={group}
                email={email}
                outlook={mailProvider === 'outlook'}
                onForward={email && connected ? onForward : undefined}
                onUnsubscribe={email && connected && onUnsubscribed ? setUnsubOf : undefined}
                late={isLate(m)}
                blocked={!!thread.blocked}
                onBlock={email && onBlocked ? setBlockOf : undefined}
              />
            </div>
          );
        })}
      </div>
      <ConfirmDialog
        open={!!unsubOf}
        title={unsubOf ? t('unsubscribe.title', { name: unsubName(unsubOf) }) : ''}
        body={
          unsubOf?.meta?.unsub
            ? unsubOf.meta.unsub.method === 'mailto'
              ? t('unsubscribe.bodyMailto', { to: unsubOf.meta.unsub.to ?? '', account: mailAddress })
              : t(unsubOf.meta.unsub.method === 'link' ? 'unsubscribe.bodyLink' : 'unsubscribe.bodyOneClick', { name: unsubName(unsubOf) })
            : undefined
        }
        confirmLabel={unsubOf?.meta?.unsub?.method === 'link' ? t('unsubscribe.openPage') : t('unsubscribe.confirm')}
        cancelLabel={t('unsubscribe.cancel')}
        busy={unsubBusy}
        onConfirm={() => void confirmUnsub()}
        onCancel={() => setUnsubOf(null)}
      />
      <ConfirmDialog
        open={!!blockOf}
        title={blockOf ? t('block.title', { name: unsubName(blockOf) }) : ''}
        body={blockOf ? t('block.body', { address: blockOf.senderHandle }) : undefined}
        confirmLabel={t('block.confirm')}
        cancelLabel={t('block.cancel')}
        busy={blockBusy}
        onConfirm={() => void confirmBlock()}
        onCancel={() => setBlockOf(null)}
      />
      <ScheduledList thread={thread} scheduled={scheduled} connected={connected} onChange={onScheduledChange} onError={onError} />
      {/* Un hilo compartido con el equipo: quién más lo tiene abierto o está respondiendo (detección de colisiones). */}
      <ChatViewers target={{ app: 'inbox', threadId: thread.id }} input={() => document.querySelector<HTMLTextAreaElement>('[data-testid="ib-composer-input"]')} />
      {onRemind && <PromiseCue message={lastMine} theirs={lastTheirs} hidden={!!thread.followUpAt} onRemind={(at) => onRemind(at)} />}
      <Composer
        key={thread.id}
        ref={composerRef}
        thread={thread}
        snippets={snippets}
        disabled={!connected}
        paused={paused}
        onSent={onSent}
        onSendLater={onSendLater}
        onError={onError}
        commands={slashCommands}
        receiptsDefault={readReceipts}
        reply={reply}
      />
    </section>
  );
});

export default Conversation;
