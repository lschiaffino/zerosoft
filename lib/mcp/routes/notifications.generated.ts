// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_notifications_7287a9 from "@/app/api/notifications/route";
import * as r_notifications_id_32aa9c from "@/app/api/notifications/[id]/route";
import * as r_notifications_inbox_51389f from "@/app/api/notifications/inbox/route";

export const routes: Record<string, unknown> = {
  "/api/notifications": r_notifications_7287a9,
  "/api/notifications/[id]": r_notifications_id_32aa9c,
  "/api/notifications/inbox": r_notifications_inbox_51389f,
};
