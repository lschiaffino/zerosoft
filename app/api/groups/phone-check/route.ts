import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getChat, type ChatDto } from '@/lib/groups';
import { maskChat, scopeChatCrmRef } from '@/lib/groups-access';
import { groupsSession, handleGroupsError, lineGuard } from '@/lib/groups-http';
import { PHONE_CHECK_MAX } from '@/lib/groups-new-chat-shared';
import { invalidInput, limitWrites } from '@/lib/write-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Hasta 100 consultas a WhatsApp, de a 8 y con 4 s de tope cada una.
export const maxDuration = 60;

const schema = z.object({
  numberId: z.string().min(1).max(100),
  // Lo pegado, un valor por elemento (la pantalla ya lo separó); un poco más que el tope para poder decir "demasiados".
  phones: z.array(z.string().max(60)).min(1).max(PHONE_CHECK_MAX * 2),
  // true: abre el chat 1:1 de cada teléfono (como "Chat nuevo") y devuelve los chats para sumarlos al envío.
  open: z.boolean().optional(),
});

/**
 * "¿Tienen WhatsApp?" del envío masivo de Lines: { numberId, phones } →
 * { rows: [{ phone, status: on|off|unknown }], invalid }. Con open: true →
 * { chats, failed }: los chats 1:1 de esos teléfonos en la línea, listos para
 * elegir como destinatarios. No le manda nada a nadie.
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidInput(parsed.error);
  const line = await lineGuard(s, parsed.data.numberId);
  if (line instanceof NextResponse) return line;
  // Cada pedido son hasta 100 consultas a WhatsApp: un tope propio y bajo.
  const limited = await limitWrites('groups-phone-check', s.me, 10, 600);
  if (limited) return limited;
  try {
    const { checkPhones, openPhoneChats } = await import('@/lib/groups-new-chat');
    if (!parsed.data.open) return NextResponse.json(await checkPhones(line.viewer, parsed.data.numberId, parsed.data.phones));
    const res = await openPhoneChats(line.viewer, parsed.data.numberId, parsed.data.phones);
    const chats: ChatDto[] = [];
    for (const id of res.chatIds) {
      const dto = await getChat(s.ws, id);
      if (dto) chats.push(await scopeChatCrmRef(line.viewer, maskChat(line.viewer, dto)));
    }
    return NextResponse.json({ chats, failed: res.failed });
  } catch (err) {
    return handleGroupsError(err);
  }
}
