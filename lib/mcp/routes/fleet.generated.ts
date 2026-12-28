// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_fleet_board_88d95c from "@/app/api/fleet/board/route";
import * as r_fleet_connections_2f195f from "@/app/api/fleet/connections/route";
import * as r_fleet_connections_id_511872 from "@/lib/routes/fleet/connections/[id]/route";
import * as r_fleet_connections_id_options_6b158e from "@/lib/routes/fleet/connections/[id]/options/route";
import * as r_fleet_prefs_280471 from "@/app/api/fleet/prefs/route";
import * as r_fleet_sessions_id_ccb8d4 from "@/lib/routes/fleet/sessions/[id]/route";
import * as r_fleet_sessions_id_messages_c22550 from "@/lib/routes/fleet/sessions/[id]/messages/route";
import * as r_fleet_sessions_id_messages_messageId_d334b2 from "@/lib/routes/fleet/sessions/[id]/messages/[messageId]/route";
import * as r_fleet_sync_84974a from "@/app/api/fleet/sync/route";
import * as r_fleet_tokens_a60bf4 from "@/app/api/fleet/tokens/route";
import * as r_fleet_tokens_id_ec1eb2 from "@/lib/routes/fleet/tokens/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/fleet/board": r_fleet_board_88d95c,
  "/api/fleet/connections": r_fleet_connections_2f195f,
  "/api/fleet/connections/[id]": r_fleet_connections_id_511872,
  "/api/fleet/connections/[id]/options": r_fleet_connections_id_options_6b158e,
  "/api/fleet/prefs": r_fleet_prefs_280471,
  "/api/fleet/sessions/[id]": r_fleet_sessions_id_ccb8d4,
  "/api/fleet/sessions/[id]/messages": r_fleet_sessions_id_messages_c22550,
  "/api/fleet/sessions/[id]/messages/[messageId]": r_fleet_sessions_id_messages_messageId_d334b2,
  "/api/fleet/sync": r_fleet_sync_84974a,
  "/api/fleet/tokens": r_fleet_tokens_a60bf4,
  "/api/fleet/tokens/[id]": r_fleet_tokens_id_ec1eb2,
};
