// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_webhooks_527074 from "@/app/api/webhooks/route";
import * as r_webhooks_id_d96b1c from "@/app/api/webhooks/[id]/route";
import * as r_webhooks_id_deliveries_e49c4d from "@/app/api/webhooks/[id]/deliveries/route";

export const routes: Record<string, unknown> = {
  "/api/webhooks": r_webhooks_527074,
  "/api/webhooks/[id]": r_webhooks_id_d96b1c,
  "/api/webhooks/[id]/deliveries": r_webhooks_id_deliveries_e49c4d,
};
