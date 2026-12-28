// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_assistant_93d344 from "@/app/api/assistant/route";
import * as r_assistant_chat_access_app_6c061a from "@/lib/routes/assistant/chat-access/[app]/route";
import * as r_assistant_conversations_543d30 from "@/app/api/assistant/conversations/route";
import * as r_assistant_conversations_id_8e3c46 from "@/lib/routes/assistant/conversations/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/assistant": r_assistant_93d344,
  "/api/assistant/chat-access/[app]": r_assistant_chat_access_app_6c061a,
  "/api/assistant/conversations": r_assistant_conversations_543d30,
  "/api/assistant/conversations/[id]": r_assistant_conversations_id_8e3c46,
};
