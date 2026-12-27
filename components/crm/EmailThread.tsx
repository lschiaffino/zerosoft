'use client';

import LocalText from '@/components/ui/LocalText';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { EmailThreadView } from '@/lib/crm-email';
import { parseDbUtc } from '@/lib/utils';
import { formatBytes } from './FilesPanel';
import { RichNoteBody } from './RichNote';

function when(iso: string, locale: string): string {
  const d = parseDbUtc(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}

function displayName(header: string): string {
  const m = /^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/.exec(header);
  return (m ? m[1] : header).trim();
}

/**
 * Un thread de emails en el timeline: colapsado muestra el último mensaje y
 * el resumen de tracking; expandido, todos los mensajes en orden.
 */
export default function EmailThread({
  thread,
  locale,
  onReply,
  onForward,
}: {
  thread: EmailThreadView;
  locale: string;
  onReply?: (thread: EmailThreadView) => void;
  /** Reenviar el último mensaje del hilo a otra persona (un email nuevo). */
  onForward?: (thread: EmailThreadView) => void;
}) {
  const t = useTranslations('crm');
  const [open, setOpen] = useState(false);
  const last = thread.messages[thread.messages.length - 1];
  const count = thread.messages.length;
  const shown = open ? thread.messages : [last];
  /** Un solo mensaje corto (pocas líneas): se muestra entero con sus saltos de línea; no hay nada que desplegar. */
  const short = count === 1 && last.body.length <= 600 && last.body.split('\n').length <= 12;

  return (
    <div className="em-thread">
      <div className="tl-head">
        <span className="tl-type">{t('enums.activityType.email')}</span>
        <span className="tl-subject">{thread.subject || '—'}</span>
        {count > 1 && <span className="em-count mono">{t('email.messages', { n: count })}</span>}
        <span className="tl-date"><LocalText>{when(thread.lastAt, locale)}</LocalText></span>
      </div>
      <div className="em-messages">
        {shown.map((m) => (
          <div key={m.id} className={`em-msg em-${m.direction}`}>
            <div className="em-msg-head">
              <span className="em-from">{m.direction === 'out' ? t('email.you') : displayName(m.from)}</span>
              <span className="em-arrow muted" aria-hidden>
                →
              </span>
              <span className="em-to muted">{displayName(m.to)}</span>
              {open && count > 1 && <span className="em-date muted"><LocalText>{when(m.sentAt, locale)}</LocalText></span>}
            </div>
            {(m.cc || m.bcc) && (
              <p className="em-copies muted" data-testid="email-copies">
                {m.cc && (
                  <span className="em-copy" title={m.cc}>
                    {t('email.cc')}: {m.cc}
                  </span>
                )}
                {m.bcc && (
                  <span className="em-copy" title={m.bcc}>
                    {t('email.bcc')}: {m.bcc}
                  </span>
                )}
              </p>
            )}
            {m.bodyMd && (open || short) ? (
              // Mandado con formato desde el composer: se lee con su negrita, sus listas y sus links.
              <RichNoteBody body={m.bodyMd} format="md" people={[]} className="em-body em-body-rich" testId="email-body-rich" />
            ) : (
              <p className={`em-body${open ? '' : short ? ' em-body-short' : ' clamp'}`}>{open || short ? m.body : m.snippet || m.body}</p>
            )}
            {m.files && m.files.length > 0 && (
              <ul className="file-list em-files" aria-label={t('email.attachments')} data-testid="email-attachments">
                {m.files.map((f) => (
                  <li key={f.id} className="file-item" data-testid="email-attachment">
                    <a href={f.url} target="_blank" rel="noreferrer" className="file-name">
                      {f.filename}
                    </a>
                    <span className="file-meta muted">{formatBytes(f.size)}</span>
                  </li>
                ))}
              </ul>
            )}
            {m.direction === 'out' && m.tracked && (
              <p className="em-track mono">
                {m.openCount > 0 ? t('email.opened', { n: m.openCount }) : t('email.notOpened')}
                {m.clicks.map((c) => (
                  <span key={c.url}>
                    {' · '}
                    {t('email.clickedLink', { url: shortUrl(c.url) })}
                    {c.count > 1 ? ` ×${c.count}` : ''}
                  </span>
                ))}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="tl-meta">
        {count > 1 && (
          <button type="button" className="link-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? t('email.collapse') : t('email.expand')}
          </button>
        )}
        {count === 1 && !short && last.body.length > (last.snippet || '').length + 20 && (
          <button type="button" className="link-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? t('email.collapse') : t('email.expand')}
          </button>
        )}
        {onReply && (
          <button type="button" className="link-btn" onClick={() => onReply(thread)} data-testid="email-reply">
            {t('email.reply')}
          </button>
        )}
        {onForward && (
          <button type="button" className="link-btn" onClick={() => onForward(thread)} data-testid="email-forward">
            {t('email.forwardAction')}
          </button>
        )}
      </div>
    </div>
  );
}
