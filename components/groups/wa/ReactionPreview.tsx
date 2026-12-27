'use client';

import { useTranslations } from 'next-intl';
import type { LastReactionDto } from '@/lib/wa-reaction-preview';
import { plainWa } from './rich';

/** Tipos de mensaje sin texto con nombre en groups.media (los de la vista previa de la lista). */
const KINDS = new Set(['image', 'audio', 'video', 'file', 'deleted', 'voice', 'sticker', 'gif', 'location', 'contact', 'poll', 'viewOnce', 'event']);

/**
 * La última reacción en la fila de la lista, como WhatsApp: "Reaccionaste con 👍 a "…"", "Ana reaccionó con 👍 a
 * "…"" (grupos) o "Reaccionó con 👍 a "…"" (1:1). El mensaje citado va sin marcas de formato; uno sin texto, con el
 * nombre de su tipo ("Foto"). La usan Lines (components/groups/InboxShell.tsx) e Inbox (components/inbox/wa/ChatRow.tsx).
 */
export default function ReactionPreview({ reaction, className }: { reaction: LastReactionDto; className?: string }) {
  const t = useTranslations('groups');
  // Inbox nombra "document" lo que Lines llama "file".
  const kind = reaction.kind === 'document' ? 'file' : reaction.kind;
  const text = reaction.quote ? plainWa(reaction.quote) : KINDS.has(kind) ? t(`media.${kind}`) : t('wa.reactionPreview.message');
  const key = reaction.me ? 'me' : reaction.name ? 'named' : 'them';
  return (
    <span className={className} data-testid="row-reaction" dir="auto">
      {t(`wa.reactionPreview.${key}`, { emoji: reaction.emoji, name: reaction.name, text })}
    </span>
  );
}
