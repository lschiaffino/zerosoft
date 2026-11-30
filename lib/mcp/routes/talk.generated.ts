// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_talk_admin_8adfbd from "@/app/api/talk/admin/route";
import * as r_talk_ai_e9f4a2 from "@/app/api/talk/ai/route";
import * as r_talk_bootstrap_5b3ece from "@/app/api/talk/bootstrap/route";
import * as r_talk_canvas_00598d from "@/app/api/talk/canvas/route";
import * as r_talk_channels_deb1d9 from "@/app/api/talk/channels/route";
import * as r_talk_channels_id_6da058 from "@/lib/routes/talk/channels/[id]/route";
import * as r_talk_channels_id_bookmarks_e1dc70 from "@/lib/routes/talk/channels/[id]/bookmarks/route";
import * as r_talk_channels_id_members_f286b4 from "@/lib/routes/talk/channels/[id]/members/route";
import * as r_talk_channels_id_messages_70aec2 from "@/lib/routes/talk/channels/[id]/messages/route";
import * as r_talk_channels_id_pins_038c6d from "@/lib/routes/talk/channels/[id]/pins/route";
import * as r_talk_channels_id_read_bffb12 from "@/lib/routes/talk/channels/[id]/read/route";
import * as r_talk_channels_id_typing_80f2de from "@/lib/routes/talk/channels/[id]/typing/route";
import * as r_talk_commands_run_d1ca36 from "@/app/api/talk/commands/run/route";
import * as r_talk_dms_cc0cc4 from "@/app/api/talk/dms/route";
import * as r_talk_drafts_5c495a from "@/app/api/talk/drafts/route";
import * as r_talk_events_28865f from "@/app/api/talk/events/route";
import * as r_talk_export_05ac5c from "@/app/api/talk/export/route";
import * as r_talk_files_4f974f from "@/app/api/talk/files/route";
import * as r_talk_files_id_7c7174 from "@/lib/routes/talk/files/[id]/route";
import * as r_talk_guests_41f01c from "@/app/api/talk/guests/route";
import * as r_talk_huddles_172f61 from "@/app/api/talk/huddles/route";
import * as r_talk_lists_84c7b0 from "@/app/api/talk/lists/route";
import * as r_talk_me_62778f from "@/app/api/talk/me/route";
import * as r_talk_messages_87ea6c from "@/app/api/talk/messages/route";
import * as r_talk_messages_id_17f646 from "@/lib/routes/talk/messages/[id]/route";
import * as r_talk_messages_id_issue_6139e7 from "@/lib/routes/talk/messages/[id]/issue/route";
import * as r_talk_messages_id_pin_d0adab from "@/lib/routes/talk/messages/[id]/pin/route";
import * as r_talk_messages_id_reactions_a67f74 from "@/lib/routes/talk/messages/[id]/reactions/route";
import * as r_talk_messages_id_save_5c5009 from "@/lib/routes/talk/messages/[id]/save/route";
import * as r_talk_profile_67b0b2 from "@/app/api/talk/profile/route";
import * as r_talk_reminders_09ab3b from "@/app/api/talk/reminders/route";
import * as r_talk_scheduled_b9bc33 from "@/app/api/talk/scheduled/route";
import * as r_talk_scheduled_id_2089cb from "@/lib/routes/talk/scheduled/[id]/route";
import * as r_talk_search_51f82d from "@/app/api/talk/search/route";
import * as r_talk_sections_f41362 from "@/app/api/talk/sections/route";
import * as r_talk_views_fbe01f from "@/app/api/talk/views/route";
import * as r_talk_workspace_cbefa9 from "@/app/api/talk/workspace/route";

export const routes: Record<string, unknown> = {
  "/api/talk/admin": r_talk_admin_8adfbd,
  "/api/talk/ai": r_talk_ai_e9f4a2,
  "/api/talk/bootstrap": r_talk_bootstrap_5b3ece,
  "/api/talk/canvas": r_talk_canvas_00598d,
  "/api/talk/channels": r_talk_channels_deb1d9,
  "/api/talk/channels/[id]": r_talk_channels_id_6da058,
  "/api/talk/channels/[id]/bookmarks": r_talk_channels_id_bookmarks_e1dc70,
  "/api/talk/channels/[id]/members": r_talk_channels_id_members_f286b4,
  "/api/talk/channels/[id]/messages": r_talk_channels_id_messages_70aec2,
  "/api/talk/channels/[id]/pins": r_talk_channels_id_pins_038c6d,
  "/api/talk/channels/[id]/read": r_talk_channels_id_read_bffb12,
  "/api/talk/channels/[id]/typing": r_talk_channels_id_typing_80f2de,
  "/api/talk/commands/run": r_talk_commands_run_d1ca36,
  "/api/talk/dms": r_talk_dms_cc0cc4,
  "/api/talk/drafts": r_talk_drafts_5c495a,
  "/api/talk/events": r_talk_events_28865f,
  "/api/talk/export": r_talk_export_05ac5c,
  "/api/talk/files": r_talk_files_4f974f,
  "/api/talk/files/[id]": r_talk_files_id_7c7174,
  "/api/talk/guests": r_talk_guests_41f01c,
  "/api/talk/huddles": r_talk_huddles_172f61,
  "/api/talk/lists": r_talk_lists_84c7b0,
  "/api/talk/me": r_talk_me_62778f,
  "/api/talk/messages": r_talk_messages_87ea6c,
  "/api/talk/messages/[id]": r_talk_messages_id_17f646,
  "/api/talk/messages/[id]/issue": r_talk_messages_id_issue_6139e7,
  "/api/talk/messages/[id]/pin": r_talk_messages_id_pin_d0adab,
  "/api/talk/messages/[id]/reactions": r_talk_messages_id_reactions_a67f74,
  "/api/talk/messages/[id]/save": r_talk_messages_id_save_5c5009,
  "/api/talk/profile": r_talk_profile_67b0b2,
  "/api/talk/reminders": r_talk_reminders_09ab3b,
  "/api/talk/scheduled": r_talk_scheduled_b9bc33,
  "/api/talk/scheduled/[id]": r_talk_scheduled_id_2089cb,
  "/api/talk/search": r_talk_search_51f82d,
  "/api/talk/sections": r_talk_sections_f41362,
  "/api/talk/views": r_talk_views_fbe01f,
  "/api/talk/workspace": r_talk_workspace_cbefa9,
};
