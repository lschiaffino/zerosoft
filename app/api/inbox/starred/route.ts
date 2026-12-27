import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { inboxStarred } from '@/lib/inbox/starred';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Los mensajes destacados de todos los chats de la persona (lib/inbox/starred.ts), con la misma forma que los de Lines
 * (app/api/groups/starred) para la misma pantalla. Destacar y quitar el destacado sigue en /api/inbox/messages/:id.
 */
export async function GET() {
  return withOwnerWs(async (owner) => iJson({ items: await inboxStarred(owner) }));
}
