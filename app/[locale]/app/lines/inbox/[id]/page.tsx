import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { loadChatPage } from '@/lib/groups-page';
import { timeServer } from '@/lib/speed/collector';
import { chatLockBlocks } from '@/lib/chat-lock-http';
import ChatThread from '@/components/groups/ChatThread';
import ChatLockGate from '@/components/chat-lock/ChatLockGate';

export const dynamic = 'force-dynamic';

/** Chat abierto: columnas 2 y 3 de la bandeja (la lista vive en el layout). */
export default async function GroupsChatPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await props.params;
  const user = await requireUser(locale);
  // Un chat que la persona bloqueó pide su PIN antes de mostrar nada (lib/chat-lock.ts).
  if (await chatLockBlocks('lines', user.actingUser?.id ?? user.id, id)) return <ChatLockGate app="lines" backHref="/app/lines/inbox" />;
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const data = await timeServer('lines.open', () => loadChatPage(user, id));
  if (!data) notFound();
  return <ChatThread key={id} {...data} />;
}
