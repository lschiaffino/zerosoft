// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_calls_ask_e189e8 from "@/app/api/calls/ask/route";
import * as r_calls_calls_3ad6f3 from "@/app/api/calls/calls/route";
import * as r_calls_calls_id_13384d from "@/lib/routes/calls/calls/[id]/route";
import * as r_calls_calls_id_ask_a6a3d5 from "@/lib/routes/calls/calls/[id]/ask/route";
import * as r_calls_calls_id_clips_d4e196 from "@/lib/routes/calls/calls/[id]/clips/route";
import * as r_calls_calls_id_clips_clipId_478ca6 from "@/lib/routes/calls/calls/[id]/clips/[clipId]/route";
import * as r_calls_calls_id_comments_2bbaf6 from "@/lib/routes/calls/calls/[id]/comments/route";
import * as r_calls_calls_id_comments_commentId_cf8625 from "@/lib/routes/calls/calls/[id]/comments/[commentId]/route";
import * as r_calls_calls_id_export_5a93f8 from "@/lib/routes/calls/calls/[id]/export/route";
import * as r_calls_calls_id_followup_7f2b1e from "@/lib/routes/calls/calls/[id]/followup/route";
import * as r_calls_calls_id_reanalyze_8ee621 from "@/lib/routes/calls/calls/[id]/reanalyze/route";
import * as r_calls_calls_id_share_e0d99e from "@/lib/routes/calls/calls/[id]/share/route";
import * as r_calls_calls_id_stop_10381e from "@/lib/routes/calls/calls/[id]/stop/route";
import * as r_calls_deals_adaf3c from "@/app/api/calls/deals/route";
import * as r_calls_export_ebb3e3 from "@/app/api/calls/export/route";
import * as r_calls_settings_4e6a70 from "@/app/api/calls/settings/route";
import * as r_calls_upcoming_15129d from "@/app/api/calls/upcoming/route";

export const routes: Record<string, unknown> = {
  "/api/calls/ask": r_calls_ask_e189e8,
  "/api/calls/calls": r_calls_calls_3ad6f3,
  "/api/calls/calls/[id]": r_calls_calls_id_13384d,
  "/api/calls/calls/[id]/ask": r_calls_calls_id_ask_a6a3d5,
  "/api/calls/calls/[id]/clips": r_calls_calls_id_clips_d4e196,
  "/api/calls/calls/[id]/clips/[clipId]": r_calls_calls_id_clips_clipId_478ca6,
  "/api/calls/calls/[id]/comments": r_calls_calls_id_comments_2bbaf6,
  "/api/calls/calls/[id]/comments/[commentId]": r_calls_calls_id_comments_commentId_cf8625,
  "/api/calls/calls/[id]/export": r_calls_calls_id_export_5a93f8,
  "/api/calls/calls/[id]/followup": r_calls_calls_id_followup_7f2b1e,
  "/api/calls/calls/[id]/reanalyze": r_calls_calls_id_reanalyze_8ee621,
  "/api/calls/calls/[id]/share": r_calls_calls_id_share_e0d99e,
  "/api/calls/calls/[id]/stop": r_calls_calls_id_stop_10381e,
  "/api/calls/deals": r_calls_deals_adaf3c,
  "/api/calls/export": r_calls_export_ebb3e3,
  "/api/calls/settings": r_calls_settings_4e6a70,
  "/api/calls/upcoming": r_calls_upcoming_15129d,
};
