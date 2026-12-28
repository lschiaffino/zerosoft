// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_chat_agent_status_2a5667 from "@/app/api/chat/agent-status/route";
import * as r_chat_audit_914534 from "@/app/api/chat/audit/route";
import * as r_chat_campaigns_14d4a8 from "@/app/api/chat/campaigns/route";
import * as r_chat_campaigns_id_9b0e14 from "@/lib/routes/chat/campaigns/[id]/route";
import * as r_chat_canned_id_c86d89 from "@/lib/routes/chat/canned/[id]/route";
import * as r_chat_companies_d33126 from "@/app/api/chat/companies/route";
import * as r_chat_companies_id_f61b65 from "@/lib/routes/chat/companies/[id]/route";
import * as r_chat_conversations_323310 from "@/app/api/chat/conversations/route";
import * as r_chat_conversations_id_51d4eb from "@/lib/routes/chat/conversations/[id]/route";
import * as r_chat_conversations_id_attachments_525090 from "@/lib/routes/chat/conversations/[id]/attachments/route";
import * as r_chat_conversations_id_copilot_015cfd from "@/lib/routes/chat/conversations/[id]/copilot/route";
import * as r_chat_conversations_id_crm_97e082 from "@/lib/routes/chat/conversations/[id]/crm/route";
import * as r_chat_conversations_id_follow_4cc1ac from "@/lib/routes/chat/conversations/[id]/follow/route";
import * as r_chat_conversations_id_macro_12073e from "@/lib/routes/chat/conversations/[id]/macro/route";
import * as r_chat_conversations_id_merge_19e4bd from "@/lib/routes/chat/conversations/[id]/merge/route";
import * as r_chat_conversations_id_messages_0a4a4b from "@/lib/routes/chat/conversations/[id]/messages/route";
import * as r_chat_conversations_id_messages_messageId_5c2ab3 from "@/lib/routes/chat/conversations/[id]/messages/[messageId]/route";
import * as r_chat_conversations_id_presence_fc6fe4 from "@/lib/routes/chat/conversations/[id]/presence/route";
import * as r_chat_conversations_id_read_b70d03 from "@/lib/routes/chat/conversations/[id]/read/route";
import * as r_chat_conversations_id_tags_ccd441 from "@/lib/routes/chat/conversations/[id]/tags/route";
import * as r_chat_conversations_id_track_5f7b5d from "@/lib/routes/chat/conversations/[id]/track/route";
import * as r_chat_conversations_id_transcript_f01854 from "@/lib/routes/chat/conversations/[id]/transcript/route";
import * as r_chat_conversations_id_typing_3d2081 from "@/lib/routes/chat/conversations/[id]/typing/route";
import * as r_chat_conversations_bulk_d3b286 from "@/app/api/chat/conversations/bulk/route";
import * as r_chat_custom_reports_68ebf3 from "@/app/api/chat/custom-reports/route";
import * as r_chat_custom_reports_id_a771d1 from "@/lib/routes/chat/custom-reports/[id]/route";
import * as r_chat_export_e000e4 from "@/app/api/chat/export/route";
import * as r_chat_import_519eec from "@/app/api/chat/import/route";
import * as r_chat_inbound_email_f37542 from "@/app/api/chat/inbound-email/route";
import * as r_chat_outbound_id_64042b from "@/lib/routes/chat/outbound/[id]/route";
import * as r_chat_reports_d0d9c8 from "@/app/api/chat/reports/route";
import * as r_chat_routing_4dab85 from "@/app/api/chat/routing/route";
import * as r_chat_rules_id_7e4dbb from "@/lib/routes/chat/rules/[id]/route";
import * as r_chat_rules_id_reorder_01e299 from "@/lib/routes/chat/rules/[id]/reorder/route";
import * as r_chat_snooze_options_9eeffe from "@/app/api/chat/snooze-options/route";
import * as r_chat_tags_02d9c6 from "@/app/api/chat/tags/route";
import * as r_chat_teams_4332e7 from "@/app/api/chat/teams/route";
import * as r_chat_teams_id_a23f44 from "@/lib/routes/chat/teams/[id]/route";
import * as r_chat_views_8a3e46 from "@/app/api/chat/views/route";
import * as r_chat_views_id_07a64f from "@/lib/routes/chat/views/[id]/route";
import * as r_chat_visitors_9837fb from "@/app/api/chat/visitors/route";
import * as r_chat_visitors_id_0e5e0f from "@/lib/routes/chat/visitors/[id]/route";
import * as r_chat_widgets_9b2806 from "@/app/api/chat/widgets/route";
import * as r_chat_widgets_id_ad4d50 from "@/lib/routes/chat/widgets/[id]/route";
import * as r_chat_widgets_id_access_96961c from "@/lib/routes/chat/widgets/[id]/access/route";
import * as r_chat_widgets_id_canned_491466 from "@/lib/routes/chat/widgets/[id]/canned/route";
import * as r_chat_widgets_id_email_900220 from "@/lib/routes/chat/widgets/[id]/email/route";
import * as r_chat_widgets_id_outbound_641869 from "@/lib/routes/chat/widgets/[id]/outbound/route";
import * as r_chat_widgets_id_rules_00048b from "@/lib/routes/chat/widgets/[id]/rules/route";
import * as r_chat_widgets_id_sla_b89aae from "@/lib/routes/chat/widgets/[id]/sla/route";

export const routes: Record<string, unknown> = {
  "/api/chat/agent-status": r_chat_agent_status_2a5667,
  "/api/chat/audit": r_chat_audit_914534,
  "/api/chat/campaigns": r_chat_campaigns_14d4a8,
  "/api/chat/campaigns/[id]": r_chat_campaigns_id_9b0e14,
  "/api/chat/canned/[id]": r_chat_canned_id_c86d89,
  "/api/chat/companies": r_chat_companies_d33126,
  "/api/chat/companies/[id]": r_chat_companies_id_f61b65,
  "/api/chat/conversations": r_chat_conversations_323310,
  "/api/chat/conversations/[id]": r_chat_conversations_id_51d4eb,
  "/api/chat/conversations/[id]/attachments": r_chat_conversations_id_attachments_525090,
  "/api/chat/conversations/[id]/copilot": r_chat_conversations_id_copilot_015cfd,
  "/api/chat/conversations/[id]/crm": r_chat_conversations_id_crm_97e082,
  "/api/chat/conversations/[id]/follow": r_chat_conversations_id_follow_4cc1ac,
  "/api/chat/conversations/[id]/macro": r_chat_conversations_id_macro_12073e,
  "/api/chat/conversations/[id]/merge": r_chat_conversations_id_merge_19e4bd,
  "/api/chat/conversations/[id]/messages": r_chat_conversations_id_messages_0a4a4b,
  "/api/chat/conversations/[id]/messages/[messageId]": r_chat_conversations_id_messages_messageId_5c2ab3,
  "/api/chat/conversations/[id]/presence": r_chat_conversations_id_presence_fc6fe4,
  "/api/chat/conversations/[id]/read": r_chat_conversations_id_read_b70d03,
  "/api/chat/conversations/[id]/tags": r_chat_conversations_id_tags_ccd441,
  "/api/chat/conversations/[id]/track": r_chat_conversations_id_track_5f7b5d,
  "/api/chat/conversations/[id]/transcript": r_chat_conversations_id_transcript_f01854,
  "/api/chat/conversations/[id]/typing": r_chat_conversations_id_typing_3d2081,
  "/api/chat/conversations/bulk": r_chat_conversations_bulk_d3b286,
  "/api/chat/custom-reports": r_chat_custom_reports_68ebf3,
  "/api/chat/custom-reports/[id]": r_chat_custom_reports_id_a771d1,
  "/api/chat/export": r_chat_export_e000e4,
  "/api/chat/import": r_chat_import_519eec,
  "/api/chat/inbound-email": r_chat_inbound_email_f37542,
  "/api/chat/outbound/[id]": r_chat_outbound_id_64042b,
  "/api/chat/reports": r_chat_reports_d0d9c8,
  "/api/chat/routing": r_chat_routing_4dab85,
  "/api/chat/rules/[id]": r_chat_rules_id_7e4dbb,
  "/api/chat/rules/[id]/reorder": r_chat_rules_id_reorder_01e299,
  "/api/chat/snooze-options": r_chat_snooze_options_9eeffe,
  "/api/chat/tags": r_chat_tags_02d9c6,
  "/api/chat/teams": r_chat_teams_4332e7,
  "/api/chat/teams/[id]": r_chat_teams_id_a23f44,
  "/api/chat/views": r_chat_views_8a3e46,
  "/api/chat/views/[id]": r_chat_views_id_07a64f,
  "/api/chat/visitors": r_chat_visitors_9837fb,
  "/api/chat/visitors/[id]": r_chat_visitors_id_0e5e0f,
  "/api/chat/widgets": r_chat_widgets_9b2806,
  "/api/chat/widgets/[id]": r_chat_widgets_id_ad4d50,
  "/api/chat/widgets/[id]/access": r_chat_widgets_id_access_96961c,
  "/api/chat/widgets/[id]/canned": r_chat_widgets_id_canned_491466,
  "/api/chat/widgets/[id]/email": r_chat_widgets_id_email_900220,
  "/api/chat/widgets/[id]/outbound": r_chat_widgets_id_outbound_641869,
  "/api/chat/widgets/[id]/rules": r_chat_widgets_id_rules_00048b,
  "/api/chat/widgets/[id]/sla": r_chat_widgets_id_sla_b89aae,
};
