'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { parseNewChatPhone } from '@/lib/groups-new-chat-shared';
import { MessageMenu, type MenuItem } from './Menu';
import { ChatIcon, CopyIcon } from './icons';

/**
 * Lo que la app hace con un teléfono escrito en un mensaje (Lines y su chat, Inbox y el suyo). Sin proveedor,
 * el teléfono solo se puede copiar.
 */
export interface PhoneActions {
  /** Abre (o crea) el chat 1:1 con ese número en la misma línea. `phone`: solo dígitos, internacional. */
  chatWith?: (phone: string) => void | Promise<void>;
  onCopied?: () => void;
}

const PhoneActionsContext = createContext<PhoneActions>({});

export function PhoneActionsProvider({ value, children }: { value: PhoneActions; children: ReactNode }) {
  return <PhoneActionsContext.Provider value={value}>{children}</PhoneActionsContext.Provider>;
}

/**
 * Un teléfono dentro de un mensaje, como en WhatsApp: subrayado como un link, y un clic abre un menú con
 * "Chatear con +54 …" y "Copiar número". Esc o un clic afuera lo cierran (MessageMenu).
 */
export default function PhoneLink({ text }: { text: string }) {
  const t = useTranslations('groups.wa');
  const { chatWith, onCopied } = useContext(PhoneActionsContext);
  const parsed = parseNewChatPhone(text);
  const shown = text.trim();
  const items: MenuItem[] = [];
  if (chatWith && parsed.ok) {
    const phone = parsed.phone;
    items.push({ key: 'phoneChat', label: t('phoneChat', { phone: shown }), glyph: <ChatIcon size={18} />, onSelect: () => void chatWith(phone) });
  }
  items.push({
    key: 'phoneCopy',
    label: t('copyPhone'),
    glyph: <CopyIcon size={18} />,
    onSelect: () => {
      const value = parsed.ok ? `+${parsed.phone}` : shown;
      void navigator.clipboard?.writeText(value).then(() => onCopied?.(), () => null);
    },
  });
  return <MessageMenu label={shown} items={items} trigger={<span dir="ltr">{text}</span>} className="wa-phone-link" align="left" />;
}
