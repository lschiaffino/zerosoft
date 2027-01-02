// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_groups_access_93aa29 from "@/app/api/groups/access/route";
import * as r_groups_analytics_c1c04f from "@/app/api/groups/analytics/route";
import * as r_groups_assignments_47dac0 from "@/app/api/groups/assignments/route";
import * as r_groups_audit_a56d7c from "@/app/api/groups/audit/route";
import * as r_groups_auto_replies_c29d51 from "@/app/api/groups/auto-replies/route";
import * as r_groups_availability_4bd541 from "@/app/api/groups/availability/route";
import * as r_groups_blocked_2e98b1 from "@/app/api/groups/blocked/route";
import * as r_groups_brief_30d29a from "@/app/api/groups/brief/route";
import * as r_groups_broadcasts_0dfc18 from "@/app/api/groups/broadcasts/route";
import * as r_groups_broadcasts_id_d14b1c from "@/lib/routes/groups/broadcasts/[id]/route";
import * as r_groups_catalog_1b7854 from "@/app/api/groups/catalog/route";
import * as r_groups_chats_19caef from "@/app/api/groups/chats/route";
import * as r_groups_chats_id_7672de from "@/lib/routes/groups/chats/[id]/route";
import * as r_groups_chats_id_draft_cd92bc from "@/app/api/groups/chats/[id]/draft/route";
import * as r_groups_chats_id_group_08fff0 from "@/lib/routes/groups/chats/[id]/group/route";
import * as r_groups_chats_id_members_7bb1c4 from "@/lib/routes/groups/chats/[id]/members/route";
import * as r_groups_chats_id_messages_98009b from "@/lib/routes/groups/chats/[id]/messages/route";
import * as r_groups_chats_id_summary_af733f from "@/app/api/groups/chats/[id]/summary/route";
import * as r_groups_chats_id_translate_a5b7ef from "@/app/api/groups/chats/[id]/translate/route";
import * as r_groups_chats_id_viewers_3c4d09 from "@/lib/routes/groups/chats/[id]/viewers/route";
import * as r_groups_chats_bulk_c964fc from "@/app/api/groups/chats/bulk/route";
import * as r_groups_contacts_9f4855 from "@/app/api/groups/contacts/route";
import * as r_groups_cover_d82566 from "@/app/api/groups/cover/route";
import * as r_groups_create_d5726a from "@/app/api/groups/create/route";
import * as r_groups_export_a5d057 from "@/app/api/groups/export/route";
import * as r_groups_folders_71d524 from "@/app/api/groups/folders/route";
import * as r_groups_gifs_d21ecc from "@/app/api/groups/gifs/route";
import * as r_groups_hubspot_b2636a from "@/app/api/groups/hubspot/route";
import * as r_groups_hubspot_company_4ddd70 from "@/app/api/groups/hubspot/company/route";
import * as r_groups_hubspot_links_8d4933 from "@/app/api/groups/hubspot/links/route";
import * as r_groups_hubspot_log_11452d from "@/app/api/groups/hubspot/log/route";
import * as r_groups_hubspot_properties_ec08d1 from "@/app/api/groups/hubspot/properties/route";
import * as r_groups_hubspot_search_bda3e5 from "@/app/api/groups/hubspot/search/route";
import * as r_groups_hubspot_sync_864168 from "@/app/api/groups/hubspot/sync/route";
import * as r_groups_hubspot_tickets_3aa712 from "@/app/api/groups/hubspot/tickets/route";
import * as r_groups_hubspot_unlinked_d4cf9c from "@/app/api/groups/hubspot/unlinked/route";
import * as r_groups_integrations_5f00dc from "@/app/api/groups/integrations/route";
import * as r_groups_join_303898 from "@/app/api/groups/join/route";
import * as r_groups_kanban_0c3a75 from "@/app/api/groups/kanban/route";
import * as r_groups_kanban_move_f0c9c3 from "@/app/api/groups/kanban/move/route";
import * as r_groups_kanban_stages_1acb57 from "@/app/api/groups/kanban/stages/route";
import * as r_groups_labels_b7dcf4 from "@/app/api/groups/labels/route";
import * as r_groups_labels_id_0fce7a from "@/lib/routes/groups/labels/[id]/route";
import * as r_groups_line_groups_f1e888 from "@/app/api/groups/line-groups/route";
import * as r_groups_lists_34d1ac from "@/app/api/groups/lists/route";
import * as r_groups_lists_id_fe0c13 from "@/lib/routes/groups/lists/[id]/route";
import * as r_groups_media_id_daf9bc from "@/lib/routes/groups/media/[id]/route";
import * as r_groups_members_9cd55d from "@/app/api/groups/members/route";
import * as r_groups_messages_id_a3e269 from "@/lib/routes/groups/messages/[id]/route";
import * as r_groups_messages_id_transcript_aedb0d from "@/lib/routes/groups/messages/[id]/transcript/route";
import * as r_groups_numbers_2fa79f from "@/app/api/groups/numbers/route";
import * as r_groups_numbers_id_4d671a from "@/lib/routes/groups/numbers/[id]/route";
import * as r_groups_numbers_id_connect_f07502 from "@/lib/routes/groups/numbers/[id]/connect/route";
import * as r_groups_people_9dc092 from "@/app/api/groups/people/route";
import * as r_groups_people_person_acb116 from "@/app/api/groups/people/person/route";
import * as r_groups_phone_check_588093 from "@/app/api/groups/phone-check/route";
import * as r_groups_prefs_5ff743 from "@/app/api/groups/prefs/route";
import * as r_groups_privacy_508b09 from "@/app/api/groups/privacy/route";
import * as r_groups_profile_07a5d9 from "@/app/api/groups/profile/route";
import * as r_groups_properties_402189 from "@/app/api/groups/properties/route";
import * as r_groups_push_d7ad63 from "@/app/api/groups/push/route";
import * as r_groups_push_test_482441 from "@/app/api/groups/push/test/route";
import * as r_groups_quick_replies_cbfc7f from "@/app/api/groups/quick-replies/route";
import * as r_groups_quick_replies_id_media_8f4640 from "@/lib/routes/groups/quick-replies/[id]/media/route";
import * as r_groups_recurring_f57297 from "@/app/api/groups/recurring/route";
import * as r_groups_recurring_id_5a1559 from "@/lib/routes/groups/recurring/[id]/route";
import * as r_groups_rules_cc6d79 from "@/app/api/groups/rules/route";
import * as r_groups_rules_id_59a856 from "@/lib/routes/groups/rules/[id]/route";
import * as r_groups_sample_3d5284 from "@/app/api/groups/sample/route";
import * as r_groups_search_kind_efe132 from "@/app/api/groups/search-kind/route";
import * as r_groups_sent_383fb0 from "@/app/api/groups/sent/route";
import * as r_groups_settings_767928 from "@/app/api/groups/settings/route";
import * as r_groups_starred_17231e from "@/app/api/groups/starred/route";
import * as r_groups_status_9fbf62 from "@/app/api/groups/status/route";
import * as r_groups_status_id_media_b79278 from "@/app/api/groups/status/[id]/media/route";
import * as r_groups_stickers_1d09e1 from "@/app/api/groups/stickers/route";
import * as r_groups_table_c8bd49 from "@/app/api/groups/table/route";
import * as r_groups_tasks_17f029 from "@/app/api/groups/tasks/route";
import * as r_groups_tasks_id_3ea947 from "@/lib/routes/groups/tasks/[id]/route";
import * as r_groups_teams_682a80 from "@/app/api/groups/teams/route";
import * as r_groups_teams_id_e8e98d from "@/lib/routes/groups/teams/[id]/route";
import * as r_groups_templates_bd3bcc from "@/app/api/groups/templates/route";
import * as r_groups_templates_id_03fa83 from "@/lib/routes/groups/templates/[id]/route";
import * as r_groups_templates_id_use_e2876a from "@/app/api/groups/templates/[id]/use/route";
import * as r_groups_tickets_514824 from "@/app/api/groups/tickets/route";
import * as r_groups_tickets_id_8a4846 from "@/lib/routes/groups/tickets/[id]/route";
import * as r_groups_translate_b70ed1 from "@/app/api/groups/translate/route";
import * as r_groups_upload_42f9d0 from "@/app/api/groups/upload/route";

export const routes: Record<string, unknown> = {
  "/api/groups/access": r_groups_access_93aa29,
  "/api/groups/analytics": r_groups_analytics_c1c04f,
  "/api/groups/assignments": r_groups_assignments_47dac0,
  "/api/groups/audit": r_groups_audit_a56d7c,
  "/api/groups/auto-replies": r_groups_auto_replies_c29d51,
  "/api/groups/availability": r_groups_availability_4bd541,
  "/api/groups/blocked": r_groups_blocked_2e98b1,
  "/api/groups/brief": r_groups_brief_30d29a,
  "/api/groups/broadcasts": r_groups_broadcasts_0dfc18,
  "/api/groups/broadcasts/[id]": r_groups_broadcasts_id_d14b1c,
  "/api/groups/catalog": r_groups_catalog_1b7854,
  "/api/groups/chats": r_groups_chats_19caef,
  "/api/groups/chats/[id]": r_groups_chats_id_7672de,
  "/api/groups/chats/[id]/draft": r_groups_chats_id_draft_cd92bc,
  "/api/groups/chats/[id]/group": r_groups_chats_id_group_08fff0,
  "/api/groups/chats/[id]/members": r_groups_chats_id_members_7bb1c4,
  "/api/groups/chats/[id]/messages": r_groups_chats_id_messages_98009b,
  "/api/groups/chats/[id]/summary": r_groups_chats_id_summary_af733f,
  "/api/groups/chats/[id]/translate": r_groups_chats_id_translate_a5b7ef,
  "/api/groups/chats/[id]/viewers": r_groups_chats_id_viewers_3c4d09,
  "/api/groups/chats/bulk": r_groups_chats_bulk_c964fc,
  "/api/groups/contacts": r_groups_contacts_9f4855,
  "/api/groups/cover": r_groups_cover_d82566,
  "/api/groups/create": r_groups_create_d5726a,
  "/api/groups/export": r_groups_export_a5d057,
  "/api/groups/folders": r_groups_folders_71d524,
  "/api/groups/gifs": r_groups_gifs_d21ecc,
  "/api/groups/hubspot": r_groups_hubspot_b2636a,
  "/api/groups/hubspot/company": r_groups_hubspot_company_4ddd70,
  "/api/groups/hubspot/links": r_groups_hubspot_links_8d4933,
  "/api/groups/hubspot/log": r_groups_hubspot_log_11452d,
  "/api/groups/hubspot/properties": r_groups_hubspot_properties_ec08d1,
  "/api/groups/hubspot/search": r_groups_hubspot_search_bda3e5,
  "/api/groups/hubspot/sync": r_groups_hubspot_sync_864168,
  "/api/groups/hubspot/tickets": r_groups_hubspot_tickets_3aa712,
  "/api/groups/hubspot/unlinked": r_groups_hubspot_unlinked_d4cf9c,
  "/api/groups/integrations": r_groups_integrations_5f00dc,
  "/api/groups/join": r_groups_join_303898,
  "/api/groups/kanban": r_groups_kanban_0c3a75,
  "/api/groups/kanban/move": r_groups_kanban_move_f0c9c3,
  "/api/groups/kanban/stages": r_groups_kanban_stages_1acb57,
  "/api/groups/labels": r_groups_labels_b7dcf4,
  "/api/groups/labels/[id]": r_groups_labels_id_0fce7a,
  "/api/groups/line-groups": r_groups_line_groups_f1e888,
  "/api/groups/lists": r_groups_lists_34d1ac,
  "/api/groups/lists/[id]": r_groups_lists_id_fe0c13,
  "/api/groups/media/[id]": r_groups_media_id_daf9bc,
  "/api/groups/members": r_groups_members_9cd55d,
  "/api/groups/messages/[id]": r_groups_messages_id_a3e269,
  "/api/groups/messages/[id]/transcript": r_groups_messages_id_transcript_aedb0d,
  "/api/groups/numbers": r_groups_numbers_2fa79f,
  "/api/groups/numbers/[id]": r_groups_numbers_id_4d671a,
  "/api/groups/numbers/[id]/connect": r_groups_numbers_id_connect_f07502,
  "/api/groups/people": r_groups_people_9dc092,
  "/api/groups/people/person": r_groups_people_person_acb116,
  "/api/groups/phone-check": r_groups_phone_check_588093,
  "/api/groups/prefs": r_groups_prefs_5ff743,
  "/api/groups/privacy": r_groups_privacy_508b09,
  "/api/groups/profile": r_groups_profile_07a5d9,
  "/api/groups/properties": r_groups_properties_402189,
  "/api/groups/push": r_groups_push_d7ad63,
  "/api/groups/push/test": r_groups_push_test_482441,
  "/api/groups/quick-replies": r_groups_quick_replies_cbfc7f,
  "/api/groups/quick-replies/[id]/media": r_groups_quick_replies_id_media_8f4640,
  "/api/groups/recurring": r_groups_recurring_f57297,
  "/api/groups/recurring/[id]": r_groups_recurring_id_5a1559,
  "/api/groups/rules": r_groups_rules_cc6d79,
  "/api/groups/rules/[id]": r_groups_rules_id_59a856,
  "/api/groups/sample": r_groups_sample_3d5284,
  "/api/groups/search-kind": r_groups_search_kind_efe132,
  "/api/groups/sent": r_groups_sent_383fb0,
  "/api/groups/settings": r_groups_settings_767928,
  "/api/groups/starred": r_groups_starred_17231e,
  "/api/groups/status": r_groups_status_9fbf62,
  "/api/groups/status/[id]/media": r_groups_status_id_media_b79278,
  "/api/groups/stickers": r_groups_stickers_1d09e1,
  "/api/groups/table": r_groups_table_c8bd49,
  "/api/groups/tasks": r_groups_tasks_17f029,
  "/api/groups/tasks/[id]": r_groups_tasks_id_3ea947,
  "/api/groups/teams": r_groups_teams_682a80,
  "/api/groups/teams/[id]": r_groups_teams_id_e8e98d,
  "/api/groups/templates": r_groups_templates_bd3bcc,
  "/api/groups/templates/[id]": r_groups_templates_id_03fa83,
  "/api/groups/templates/[id]/use": r_groups_templates_id_use_e2876a,
  "/api/groups/tickets": r_groups_tickets_514824,
  "/api/groups/tickets/[id]": r_groups_tickets_id_8a4846,
  "/api/groups/translate": r_groups_translate_b70ed1,
  "/api/groups/upload": r_groups_upload_42f9d0,
};
