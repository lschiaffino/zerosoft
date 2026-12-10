'use client';

import LocalText from '@/components/ui/LocalText';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { ThreadProps } from './ChatThread';
import ChatDetails from './ChatDetails';
import { useLinesMentions, useMediaText } from './ui';
import { useNamedLidMembers } from './wa/useNamedLidMembers';
import { parseDbUtc } from '@/lib/utils';

/** Página del grupo: los detalles a lo ancho y los últimos mensajes. */
export default function GroupDetail({ data }: { data: ThreadProps }) {
  const t = useTranslations('groups');
  const locale = useLocale();
  const mediaText = useMediaText();
  // "@<dígitos>" → "@Nombre", como en la conversación.
  const lidMembers = useNamedLidMembers(data.lidMembers, data.members);
  const { textOf } = useLinesMentions(data.members, lidMembers);
  const [chat, setChat] = useState(data.chat);
  const recent = data.messages.filter((m) => m.direction === 'in' || m.direction === 'out').slice(-10);
  return (
    <div className="gr-group-page">
      <ChatDetails
        chat={chat}
        onChange={setChat}
        members={data.members}
        people={data.people}
        labels={data.labels}
        properties={data.properties}
        agents={data.agents}
        crm={data.crm}
        caps={data.caps}
        me={data.me}
        isAdmin={data.isAdmin}
      />
      <section className="gr-detail-section gr-recent">
        <h3 className="gr-detail-title">{t('detail.recent')}</h3>
        {recent.length === 0 ? (
          <p className="ui-help">{t('thread.noMessages')}</p>
        ) : (
          <ul className="gr-mini-list">
            {recent.map((m) => (
              <li key={m.id}>
                <span>
                  <strong>{m.direction === 'in' ? m.senderName || (m.senderPhone ? `+${m.senderPhone}` : '') : t('detail.team')}</strong>{' '}
                  {textOf(m).slice(0, 160) || mediaText({ media: m.media })}
                </span>
                <time className="ui-help" dateTime={m.createdAt}>
                  <LocalText>{parseDbUtc(m.createdAt).toLocaleString(locale)}</LocalText>
                </time>
              </li>
            ))}
          </ul>
        )}
        <Link href={`/app/lines/inbox/${chat.id}`}>{t('detail.openInbox')}</Link>
      </section>
    </div>
  );
}
