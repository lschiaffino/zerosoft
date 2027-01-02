// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_v1_agents_id_messages_a40d76 from "@/app/api/v1/agents/[id]/messages/route";
import * as r_v1_boards_5c6300 from "@/app/api/v1/boards/route";
import * as r_v1_boards_id_04f0d5 from "@/lib/routes/v1/boards/[id]/route";
import * as r_v1_boards_id_elements_19e882 from "@/lib/routes/v1/boards/[id]/elements/route";
import * as r_v1_books_invoices_70ef12 from "@/app/api/v1/books/invoices/route";
import * as r_v1_calendar_bookings_09e039 from "@/app/api/v1/calendar/bookings/route";
import * as r_v1_calendar_bookings_id_fbf509 from "@/lib/routes/v1/calendar/bookings/[id]/route";
import * as r_v1_calendar_bookings_id_cancel_ba57f3 from "@/lib/routes/v1/calendar/bookings/[id]/cancel/route";
import * as r_v1_calendar_bookings_id_no_show_ae74ba from "@/lib/routes/v1/calendar/bookings/[id]/no-show/route";
import * as r_v1_calendar_bookings_id_reschedule_d117ab from "@/lib/routes/v1/calendar/bookings/[id]/reschedule/route";
import * as r_v1_calendar_event_types_8dbb1b from "@/app/api/v1/calendar/event-types/route";
import * as r_v1_chat_conversations_66f72e from "@/app/api/v1/chat/conversations/route";
import * as r_v1_chat_conversations_id_7557fd from "@/lib/routes/v1/chat/conversations/[id]/route";
import * as r_v1_chat_conversations_id_assign_753965 from "@/lib/routes/v1/chat/conversations/[id]/assign/route";
import * as r_v1_chat_conversations_id_messages_9926c3 from "@/lib/routes/v1/chat/conversations/[id]/messages/route";
import * as r_v1_chat_conversations_id_reopen_9c8826 from "@/lib/routes/v1/chat/conversations/[id]/reopen/route";
import * as r_v1_chat_conversations_id_resolve_2dbc5f from "@/lib/routes/v1/chat/conversations/[id]/resolve/route";
import * as r_v1_crm_activities_2f78c6 from "@/app/api/v1/crm/activities/route";
import * as r_v1_crm_associations_34e79e from "@/app/api/v1/crm/associations/route";
import * as r_v1_crm_companies_f8319e from "@/app/api/v1/crm/companies/route";
import * as r_v1_crm_companies_id_7bb3f7 from "@/lib/routes/v1/crm/companies/[id]/route";
import * as r_v1_crm_companies_batch_042d93 from "@/app/api/v1/crm/companies/batch/route";
import * as r_v1_crm_contacts_2d5c7b from "@/app/api/v1/crm/contacts/route";
import * as r_v1_crm_contacts_id_7675a0 from "@/lib/routes/v1/crm/contacts/[id]/route";
import * as r_v1_crm_contacts_batch_05c9c4 from "@/app/api/v1/crm/contacts/batch/route";
import * as r_v1_crm_deals_022b40 from "@/app/api/v1/crm/deals/route";
import * as r_v1_crm_deals_id_b8505c from "@/lib/routes/v1/crm/deals/[id]/route";
import * as r_v1_crm_deals_id_line_items_9a6aad from "@/lib/routes/v1/crm/deals/[id]/line-items/route";
import * as r_v1_crm_deals_id_line_items_itemId_c79bcd from "@/lib/routes/v1/crm/deals/[id]/line-items/[itemId]/route";
import * as r_v1_crm_deals_id_move_af9265 from "@/lib/routes/v1/crm/deals/[id]/move/route";
import * as r_v1_crm_deals_batch_e0c070 from "@/app/api/v1/crm/deals/batch/route";
import * as r_v1_crm_email_templates_00dc3a from "@/app/api/v1/crm/email-templates/route";
import * as r_v1_crm_email_templates_id_ecbc37 from "@/lib/routes/v1/crm/email-templates/[id]/route";
import * as r_v1_crm_extension_log_email_7b38b2 from "@/app/api/v1/crm/extension/log-email/route";
import * as r_v1_crm_extension_me_ea1597 from "@/app/api/v1/crm/extension/me/route";
import * as r_v1_crm_extension_sidebar_b1b304 from "@/app/api/v1/crm/extension/sidebar/route";
import * as r_v1_crm_extension_templates_3b8276 from "@/app/api/v1/crm/extension/templates/route";
import * as r_v1_crm_extension_track_8dbb63 from "@/app/api/v1/crm/extension/track/route";
import * as r_v1_crm_forms_159659 from "@/app/api/v1/crm/forms/route";
import * as r_v1_crm_forms_id_submissions_ef694b from "@/lib/routes/v1/crm/forms/[id]/submissions/route";
import * as r_v1_crm_leads_dadc5b from "@/app/api/v1/crm/leads/route";
import * as r_v1_crm_leads_id_51ba12 from "@/lib/routes/v1/crm/leads/[id]/route";
import * as r_v1_crm_leads_batch_5f2eee from "@/app/api/v1/crm/leads/batch/route";
import * as r_v1_crm_lists_d03f5b from "@/app/api/v1/crm/lists/route";
import * as r_v1_crm_lists_id_b50797 from "@/lib/routes/v1/crm/lists/[id]/route";
import * as r_v1_crm_lists_id_members_a4dde3 from "@/lib/routes/v1/crm/lists/[id]/members/route";
import * as r_v1_crm_objects_f10dec from "@/app/api/v1/crm/objects/route";
import * as r_v1_crm_objects_slug_records_fecb41 from "@/lib/routes/v1/crm/objects/[slug]/records/route";
import * as r_v1_crm_objects_slug_records_id_1eb50a from "@/lib/routes/v1/crm/objects/[slug]/records/[id]/route";
import * as r_v1_crm_owners_f653a4 from "@/app/api/v1/crm/owners/route";
import * as r_v1_crm_pipelines_163946 from "@/app/api/v1/crm/pipelines/route";
import * as r_v1_crm_products_de2c3b from "@/app/api/v1/crm/products/route";
import * as r_v1_crm_products_id_ddd061 from "@/lib/routes/v1/crm/products/[id]/route";
import * as r_v1_crm_properties_abfc9a from "@/app/api/v1/crm/properties/route";
import * as r_v1_crm_quotes_7acad9 from "@/app/api/v1/crm/quotes/route";
import * as r_v1_crm_quotes_id_84a458 from "@/lib/routes/v1/crm/quotes/[id]/route";
import * as r_v1_crm_sequences_06b373 from "@/app/api/v1/crm/sequences/route";
import * as r_v1_crm_sequences_id_enroll_0295d5 from "@/lib/routes/v1/crm/sequences/[id]/enroll/route";
import * as r_v1_crm_sequences_id_unenroll_a3f6e2 from "@/lib/routes/v1/crm/sequences/[id]/unenroll/route";
import * as r_v1_crm_tags_fc5e3d from "@/app/api/v1/crm/tags/route";
import * as r_v1_crm_tags_id_baa5fc from "@/lib/routes/v1/crm/tags/[id]/route";
import * as r_v1_crm_tags_id_records_f68ab8 from "@/lib/routes/v1/crm/tags/[id]/records/route";
import * as r_v1_crm_tasks_769d24 from "@/app/api/v1/crm/tasks/route";
import * as r_v1_crm_tasks_id_8f4c61 from "@/lib/routes/v1/crm/tasks/[id]/route";
import * as r_v1_crm_tickets_8edc89 from "@/app/api/v1/crm/tickets/route";
import * as r_v1_crm_tickets_id_4d9966 from "@/lib/routes/v1/crm/tickets/[id]/route";
import * as r_v1_crm_tickets_pipelines_330d97 from "@/app/api/v1/crm/tickets/pipelines/route";
import * as r_v1_crm_timeline_events_e79611 from "@/app/api/v1/crm/timeline-events/route";
import * as r_v1_crm_timeline_events_id_18ca27 from "@/lib/routes/v1/crm/timeline-events/[id]/route";
import * as r_v1_design_5b0431 from "@/app/api/v1/design/route";
import * as r_v1_docs_databases_4d6c03 from "@/app/api/v1/docs/databases/route";
import * as r_v1_docs_databases_pageId_blockId_7cd84f from "@/lib/routes/v1/docs/databases/[pageId]/[blockId]/route";
import * as r_v1_docs_databases_pageId_blockId_rows_38b871 from "@/lib/routes/v1/docs/databases/[pageId]/[blockId]/rows/route";
import * as r_v1_docs_databases_pageId_blockId_rows_rowId_68923e from "@/lib/routes/v1/docs/databases/[pageId]/[blockId]/rows/[rowId]/route";
import * as r_v1_docs_pages_9bc3d6 from "@/app/api/v1/docs/pages/route";
import * as r_v1_docs_pages_id_c733f8 from "@/lib/routes/v1/docs/pages/[id]/route";
import * as r_v1_docs_pages_id_blocks_e46ffc from "@/lib/routes/v1/docs/pages/[id]/blocks/route";
import * as r_v1_docs_pages_id_comments_237e02 from "@/lib/routes/v1/docs/pages/[id]/comments/route";
import * as r_v1_docs_search_3721be from "@/app/api/v1/docs/search/route";
import * as r_v1_flows_eb4c35 from "@/app/api/v1/flows/route";
import * as r_v1_flows_id_runs_6511f3 from "@/app/api/v1/flows/[id]/runs/route";
import * as r_v1_flows_runs_id_f73ef9 from "@/lib/routes/v1/flows/runs/[id]/route";
import * as r_v1_forms_forms_dfd42f from "@/app/api/v1/forms/forms/route";
import * as r_v1_forms_responses_646ef0 from "@/app/api/v1/forms/responses/route";
import * as r_v1_groups_broadcasts_b91746 from "@/app/api/v1/groups/broadcasts/route";
import * as r_v1_groups_chats_59e887 from "@/app/api/v1/groups/chats/route";
import * as r_v1_groups_chats_id_db283e from "@/lib/routes/v1/groups/chats/[id]/route";
import * as r_v1_groups_chats_id_members_43f60e from "@/lib/routes/v1/groups/chats/[id]/members/route";
import * as r_v1_groups_chats_id_messages_138caa from "@/lib/routes/v1/groups/chats/[id]/messages/route";
import * as r_v1_groups_groups_cda629 from "@/app/api/v1/groups/groups/route";
import * as r_v1_groups_hubspot_send_3b087f from "@/app/api/v1/groups/hubspot/send/route";
import * as r_v1_groups_labels_23dde1 from "@/app/api/v1/groups/labels/route";
import * as r_v1_groups_messages_f0b09f from "@/app/api/v1/groups/messages/route";
import * as r_v1_groups_messages_id_06cd47 from "@/lib/routes/v1/groups/messages/[id]/route";
import * as r_v1_groups_messages_id_actions_290b5c from "@/lib/routes/v1/groups/messages/[id]/actions/route";
import * as r_v1_groups_messages_id_media_428fb1 from "@/lib/routes/v1/groups/messages/[id]/media/route";
import * as r_v1_groups_numbers_7da556 from "@/app/api/v1/groups/numbers/route";
import * as r_v1_groups_recurring_9824a1 from "@/app/api/v1/groups/recurring/route";
import * as r_v1_groups_tasks_906476 from "@/app/api/v1/groups/tasks/route";
import * as r_v1_groups_tasks_id_fd7416 from "@/lib/routes/v1/groups/tasks/[id]/route";
import * as r_v1_groups_tickets_45cca8 from "@/app/api/v1/groups/tickets/route";
import * as r_v1_groups_tickets_id_8ab2e7 from "@/lib/routes/v1/groups/tickets/[id]/route";
import * as r_v1_groups_uploads_446c4e from "@/app/api/v1/groups/uploads/route";
import * as r_v1_hiring_candidates_f1a49e from "@/app/api/v1/hiring/candidates/route";
import * as r_v1_hiring_jobs_f69627 from "@/app/api/v1/hiring/jobs/route";
import * as r_v1_inbox_accounts_cf0ac5 from "@/app/api/v1/inbox/accounts/route";
import * as r_v1_inbox_messages_id_c712f0 from "@/lib/routes/v1/inbox/messages/[id]/route";
import * as r_v1_inbox_messages_id_actions_dd2ee4 from "@/lib/routes/v1/inbox/messages/[id]/actions/route";
import * as r_v1_inbox_messages_id_media_d49f27 from "@/lib/routes/v1/inbox/messages/[id]/media/route";
import * as r_v1_inbox_threads_64086d from "@/app/api/v1/inbox/threads/route";
import * as r_v1_inbox_threads_id_f56011 from "@/lib/routes/v1/inbox/threads/[id]/route";
import * as r_v1_inbox_threads_id_actions_537549 from "@/lib/routes/v1/inbox/threads/[id]/actions/route";
import * as r_v1_inbox_threads_id_messages_0dfe7a from "@/lib/routes/v1/inbox/threads/[id]/messages/route";
import * as r_v1_inbox_threads_id_presence_722138 from "@/lib/routes/v1/inbox/threads/[id]/presence/route";
import * as r_v1_inbox_webhooks_2378eb from "@/app/api/v1/inbox/webhooks/route";
import * as r_v1_inbox_webhooks_id_10f3af from "@/lib/routes/v1/inbox/webhooks/[id]/route";
import * as r_v1_inbox_webhooks_id_test_bbc328 from "@/lib/routes/v1/inbox/webhooks/[id]/test/route";
import * as r_v1_links_30e21f from "@/app/api/v1/links/route";
import * as r_v1_links_id_b879ba from "@/lib/routes/v1/links/[id]/route";
import * as r_v1_links_id_stats_c00646 from "@/lib/routes/v1/links/[id]/stats/route";
import * as r_v1_links_analytics_d41f49 from "@/app/api/v1/links/analytics/route";
import * as r_v1_links_track_lead_d2e1c1 from "@/app/api/v1/links/track/lead/route";
import * as r_v1_links_track_sale_add1b6 from "@/app/api/v1/links/track/sale/route";
import * as r_v1_notes_4795a8 from "@/app/api/v1/notes/route";
import * as r_v1_notes_id_bcd106 from "@/lib/routes/v1/notes/[id]/route";
import * as r_v1_notes_notebooks_006b65 from "@/app/api/v1/notes/notebooks/route";
import * as r_v1_people_employees_f363fd from "@/app/api/v1/people/employees/route";
import * as r_v1_robots_6559c8 from "@/app/api/v1/robots/route";
import * as r_v1_robots_id_bulk_7b215d from "@/lib/routes/v1/robots/[id]/bulk/route";
import * as r_v1_robots_id_runs_c1513a from "@/app/api/v1/robots/[id]/runs/route";
import * as r_v1_robots_batches_id_959956 from "@/lib/routes/v1/robots/batches/[id]/route";
import * as r_v1_robots_runs_id_73a45e from "@/lib/routes/v1/robots/runs/[id]/route";
import * as r_v1_send_documents_e675ff from "@/app/api/v1/send/documents/route";
import * as r_v1_shop_orders_8dc1d4 from "@/app/api/v1/shop/orders/route";
import * as r_v1_shop_products_500e06 from "@/app/api/v1/shop/products/route";
import * as r_v1_sign_envelopes_72d972 from "@/app/api/v1/sign/envelopes/route";
import * as r_v1_social_posts_3931e3 from "@/app/api/v1/social/posts/route";
import * as r_v1_talk_channels_3bc9cc from "@/app/api/v1/talk/channels/route";
import * as r_v1_talk_messages_d5fac8 from "@/app/api/v1/talk/messages/route";
import * as r_v1_track_issues_d44f7d from "@/app/api/v1/track/issues/route";
import * as r_v1_track_issues_id_281012 from "@/lib/routes/v1/track/issues/[id]/route";
import * as r_v1_track_issues_id_comments_f94e81 from "@/lib/routes/v1/track/issues/[id]/comments/route";
import * as r_v1_track_labels_0c0451 from "@/app/api/v1/track/labels/route";
import * as r_v1_track_projects_a22312 from "@/app/api/v1/track/projects/route";
import * as r_v1_track_projects_id_2e2141 from "@/lib/routes/v1/track/projects/[id]/route";
import * as r_v1_track_projects_id_cycles_b119a7 from "@/lib/routes/v1/track/projects/[id]/cycles/route";
import * as r_v1_track_projects_id_statuses_3ba443 from "@/lib/routes/v1/track/projects/[id]/statuses/route";
import * as r_v1_track_releases_020035 from "@/app/api/v1/track/releases/route";
import * as r_v1_track_releases_sync_f3681e from "@/app/api/v1/track/releases/sync/route";
import * as r_v1_track_requests_911bd5 from "@/app/api/v1/track/requests/route";
import * as r_v1_track_teams_76c22a from "@/app/api/v1/track/teams/route";
import * as r_v1_track_teams_id_9f7af1 from "@/lib/routes/v1/track/teams/[id]/route";
import * as r_v1_track_teams_id_cycles_bb7f7c from "@/lib/routes/v1/track/teams/[id]/cycles/route";
import * as r_v1_track_teams_id_statuses_a6ceed from "@/lib/routes/v1/track/teams/[id]/statuses/route";
import * as r_v1_track_tickets_7362c7 from "@/app/api/v1/track/tickets/route";
import * as r_v1_track_users_6f79d2 from "@/app/api/v1/track/users/route";
import * as r_v1_voice_dictate_953dac from "@/app/api/v1/voice/dictate/route";
import * as r_v1_voice_dictionary_052a1f from "@/app/api/v1/voice/dictionary/route";
import * as r_v1_voice_sessions_22d0bc from "@/app/api/v1/voice/sessions/route";
import * as r_v1_voice_sessions_id_77d44a from "@/lib/routes/v1/voice/sessions/[id]/route";
import * as r_v1_voice_sessions_id_chunks_ad853c from "@/app/api/v1/voice/sessions/[id]/chunks/route";

export const routes: Record<string, unknown> = {
  "/api/v1/agents/[id]/messages": r_v1_agents_id_messages_a40d76,
  "/api/v1/boards": r_v1_boards_5c6300,
  "/api/v1/boards/[id]": r_v1_boards_id_04f0d5,
  "/api/v1/boards/[id]/elements": r_v1_boards_id_elements_19e882,
  "/api/v1/books/invoices": r_v1_books_invoices_70ef12,
  "/api/v1/calendar/bookings": r_v1_calendar_bookings_09e039,
  "/api/v1/calendar/bookings/[id]": r_v1_calendar_bookings_id_fbf509,
  "/api/v1/calendar/bookings/[id]/cancel": r_v1_calendar_bookings_id_cancel_ba57f3,
  "/api/v1/calendar/bookings/[id]/no-show": r_v1_calendar_bookings_id_no_show_ae74ba,
  "/api/v1/calendar/bookings/[id]/reschedule": r_v1_calendar_bookings_id_reschedule_d117ab,
  "/api/v1/calendar/event-types": r_v1_calendar_event_types_8dbb1b,
  "/api/v1/chat/conversations": r_v1_chat_conversations_66f72e,
  "/api/v1/chat/conversations/[id]": r_v1_chat_conversations_id_7557fd,
  "/api/v1/chat/conversations/[id]/assign": r_v1_chat_conversations_id_assign_753965,
  "/api/v1/chat/conversations/[id]/messages": r_v1_chat_conversations_id_messages_9926c3,
  "/api/v1/chat/conversations/[id]/reopen": r_v1_chat_conversations_id_reopen_9c8826,
  "/api/v1/chat/conversations/[id]/resolve": r_v1_chat_conversations_id_resolve_2dbc5f,
  "/api/v1/crm/activities": r_v1_crm_activities_2f78c6,
  "/api/v1/crm/associations": r_v1_crm_associations_34e79e,
  "/api/v1/crm/companies": r_v1_crm_companies_f8319e,
  "/api/v1/crm/companies/[id]": r_v1_crm_companies_id_7bb3f7,
  "/api/v1/crm/companies/batch": r_v1_crm_companies_batch_042d93,
  "/api/v1/crm/contacts": r_v1_crm_contacts_2d5c7b,
  "/api/v1/crm/contacts/[id]": r_v1_crm_contacts_id_7675a0,
  "/api/v1/crm/contacts/batch": r_v1_crm_contacts_batch_05c9c4,
  "/api/v1/crm/deals": r_v1_crm_deals_022b40,
  "/api/v1/crm/deals/[id]": r_v1_crm_deals_id_b8505c,
  "/api/v1/crm/deals/[id]/line-items": r_v1_crm_deals_id_line_items_9a6aad,
  "/api/v1/crm/deals/[id]/line-items/[itemId]": r_v1_crm_deals_id_line_items_itemId_c79bcd,
  "/api/v1/crm/deals/[id]/move": r_v1_crm_deals_id_move_af9265,
  "/api/v1/crm/deals/batch": r_v1_crm_deals_batch_e0c070,
  "/api/v1/crm/email-templates": r_v1_crm_email_templates_00dc3a,
  "/api/v1/crm/email-templates/[id]": r_v1_crm_email_templates_id_ecbc37,
  "/api/v1/crm/extension/log-email": r_v1_crm_extension_log_email_7b38b2,
  "/api/v1/crm/extension/me": r_v1_crm_extension_me_ea1597,
  "/api/v1/crm/extension/sidebar": r_v1_crm_extension_sidebar_b1b304,
  "/api/v1/crm/extension/templates": r_v1_crm_extension_templates_3b8276,
  "/api/v1/crm/extension/track": r_v1_crm_extension_track_8dbb63,
  "/api/v1/crm/forms": r_v1_crm_forms_159659,
  "/api/v1/crm/forms/[id]/submissions": r_v1_crm_forms_id_submissions_ef694b,
  "/api/v1/crm/leads": r_v1_crm_leads_dadc5b,
  "/api/v1/crm/leads/[id]": r_v1_crm_leads_id_51ba12,
  "/api/v1/crm/leads/batch": r_v1_crm_leads_batch_5f2eee,
  "/api/v1/crm/lists": r_v1_crm_lists_d03f5b,
  "/api/v1/crm/lists/[id]": r_v1_crm_lists_id_b50797,
  "/api/v1/crm/lists/[id]/members": r_v1_crm_lists_id_members_a4dde3,
  "/api/v1/crm/objects": r_v1_crm_objects_f10dec,
  "/api/v1/crm/objects/[slug]/records": r_v1_crm_objects_slug_records_fecb41,
  "/api/v1/crm/objects/[slug]/records/[id]": r_v1_crm_objects_slug_records_id_1eb50a,
  "/api/v1/crm/owners": r_v1_crm_owners_f653a4,
  "/api/v1/crm/pipelines": r_v1_crm_pipelines_163946,
  "/api/v1/crm/products": r_v1_crm_products_de2c3b,
  "/api/v1/crm/products/[id]": r_v1_crm_products_id_ddd061,
  "/api/v1/crm/properties": r_v1_crm_properties_abfc9a,
  "/api/v1/crm/quotes": r_v1_crm_quotes_7acad9,
  "/api/v1/crm/quotes/[id]": r_v1_crm_quotes_id_84a458,
  "/api/v1/crm/sequences": r_v1_crm_sequences_06b373,
  "/api/v1/crm/sequences/[id]/enroll": r_v1_crm_sequences_id_enroll_0295d5,
  "/api/v1/crm/sequences/[id]/unenroll": r_v1_crm_sequences_id_unenroll_a3f6e2,
  "/api/v1/crm/tags": r_v1_crm_tags_fc5e3d,
  "/api/v1/crm/tags/[id]": r_v1_crm_tags_id_baa5fc,
  "/api/v1/crm/tags/[id]/records": r_v1_crm_tags_id_records_f68ab8,
  "/api/v1/crm/tasks": r_v1_crm_tasks_769d24,
  "/api/v1/crm/tasks/[id]": r_v1_crm_tasks_id_8f4c61,
  "/api/v1/crm/tickets": r_v1_crm_tickets_8edc89,
  "/api/v1/crm/tickets/[id]": r_v1_crm_tickets_id_4d9966,
  "/api/v1/crm/tickets/pipelines": r_v1_crm_tickets_pipelines_330d97,
  "/api/v1/crm/timeline-events": r_v1_crm_timeline_events_e79611,
  "/api/v1/crm/timeline-events/[id]": r_v1_crm_timeline_events_id_18ca27,
  "/api/v1/design": r_v1_design_5b0431,
  "/api/v1/docs/databases": r_v1_docs_databases_4d6c03,
  "/api/v1/docs/databases/[pageId]/[blockId]": r_v1_docs_databases_pageId_blockId_7cd84f,
  "/api/v1/docs/databases/[pageId]/[blockId]/rows": r_v1_docs_databases_pageId_blockId_rows_38b871,
  "/api/v1/docs/databases/[pageId]/[blockId]/rows/[rowId]": r_v1_docs_databases_pageId_blockId_rows_rowId_68923e,
  "/api/v1/docs/pages": r_v1_docs_pages_9bc3d6,
  "/api/v1/docs/pages/[id]": r_v1_docs_pages_id_c733f8,
  "/api/v1/docs/pages/[id]/blocks": r_v1_docs_pages_id_blocks_e46ffc,
  "/api/v1/docs/pages/[id]/comments": r_v1_docs_pages_id_comments_237e02,
  "/api/v1/docs/search": r_v1_docs_search_3721be,
  "/api/v1/flows": r_v1_flows_eb4c35,
  "/api/v1/flows/[id]/runs": r_v1_flows_id_runs_6511f3,
  "/api/v1/flows/runs/[id]": r_v1_flows_runs_id_f73ef9,
  "/api/v1/forms/forms": r_v1_forms_forms_dfd42f,
  "/api/v1/forms/responses": r_v1_forms_responses_646ef0,
  "/api/v1/groups/broadcasts": r_v1_groups_broadcasts_b91746,
  "/api/v1/groups/chats": r_v1_groups_chats_59e887,
  "/api/v1/groups/chats/[id]": r_v1_groups_chats_id_db283e,
  "/api/v1/groups/chats/[id]/members": r_v1_groups_chats_id_members_43f60e,
  "/api/v1/groups/chats/[id]/messages": r_v1_groups_chats_id_messages_138caa,
  "/api/v1/groups/groups": r_v1_groups_groups_cda629,
  "/api/v1/groups/hubspot/send": r_v1_groups_hubspot_send_3b087f,
  "/api/v1/groups/labels": r_v1_groups_labels_23dde1,
  "/api/v1/groups/messages": r_v1_groups_messages_f0b09f,
  "/api/v1/groups/messages/[id]": r_v1_groups_messages_id_06cd47,
  "/api/v1/groups/messages/[id]/actions": r_v1_groups_messages_id_actions_290b5c,
  "/api/v1/groups/messages/[id]/media": r_v1_groups_messages_id_media_428fb1,
  "/api/v1/groups/numbers": r_v1_groups_numbers_7da556,
  "/api/v1/groups/recurring": r_v1_groups_recurring_9824a1,
  "/api/v1/groups/tasks": r_v1_groups_tasks_906476,
  "/api/v1/groups/tasks/[id]": r_v1_groups_tasks_id_fd7416,
  "/api/v1/groups/tickets": r_v1_groups_tickets_45cca8,
  "/api/v1/groups/tickets/[id]": r_v1_groups_tickets_id_8ab2e7,
  "/api/v1/groups/uploads": r_v1_groups_uploads_446c4e,
  "/api/v1/hiring/candidates": r_v1_hiring_candidates_f1a49e,
  "/api/v1/hiring/jobs": r_v1_hiring_jobs_f69627,
  "/api/v1/inbox/accounts": r_v1_inbox_accounts_cf0ac5,
  "/api/v1/inbox/messages/[id]": r_v1_inbox_messages_id_c712f0,
  "/api/v1/inbox/messages/[id]/actions": r_v1_inbox_messages_id_actions_dd2ee4,
  "/api/v1/inbox/messages/[id]/media": r_v1_inbox_messages_id_media_d49f27,
  "/api/v1/inbox/threads": r_v1_inbox_threads_64086d,
  "/api/v1/inbox/threads/[id]": r_v1_inbox_threads_id_f56011,
  "/api/v1/inbox/threads/[id]/actions": r_v1_inbox_threads_id_actions_537549,
  "/api/v1/inbox/threads/[id]/messages": r_v1_inbox_threads_id_messages_0dfe7a,
  "/api/v1/inbox/threads/[id]/presence": r_v1_inbox_threads_id_presence_722138,
  "/api/v1/inbox/webhooks": r_v1_inbox_webhooks_2378eb,
  "/api/v1/inbox/webhooks/[id]": r_v1_inbox_webhooks_id_10f3af,
  "/api/v1/inbox/webhooks/[id]/test": r_v1_inbox_webhooks_id_test_bbc328,
  "/api/v1/links": r_v1_links_30e21f,
  "/api/v1/links/[id]": r_v1_links_id_b879ba,
  "/api/v1/links/[id]/stats": r_v1_links_id_stats_c00646,
  "/api/v1/links/analytics": r_v1_links_analytics_d41f49,
  "/api/v1/links/track/lead": r_v1_links_track_lead_d2e1c1,
  "/api/v1/links/track/sale": r_v1_links_track_sale_add1b6,
  "/api/v1/notes": r_v1_notes_4795a8,
  "/api/v1/notes/[id]": r_v1_notes_id_bcd106,
  "/api/v1/notes/notebooks": r_v1_notes_notebooks_006b65,
  "/api/v1/people/employees": r_v1_people_employees_f363fd,
  "/api/v1/robots": r_v1_robots_6559c8,
  "/api/v1/robots/[id]/bulk": r_v1_robots_id_bulk_7b215d,
  "/api/v1/robots/[id]/runs": r_v1_robots_id_runs_c1513a,
  "/api/v1/robots/batches/[id]": r_v1_robots_batches_id_959956,
  "/api/v1/robots/runs/[id]": r_v1_robots_runs_id_73a45e,
  "/api/v1/send/documents": r_v1_send_documents_e675ff,
  "/api/v1/shop/orders": r_v1_shop_orders_8dc1d4,
  "/api/v1/shop/products": r_v1_shop_products_500e06,
  "/api/v1/sign/envelopes": r_v1_sign_envelopes_72d972,
  "/api/v1/social/posts": r_v1_social_posts_3931e3,
  "/api/v1/talk/channels": r_v1_talk_channels_3bc9cc,
  "/api/v1/talk/messages": r_v1_talk_messages_d5fac8,
  "/api/v1/track/issues": r_v1_track_issues_d44f7d,
  "/api/v1/track/issues/[id]": r_v1_track_issues_id_281012,
  "/api/v1/track/issues/[id]/comments": r_v1_track_issues_id_comments_f94e81,
  "/api/v1/track/labels": r_v1_track_labels_0c0451,
  "/api/v1/track/projects": r_v1_track_projects_a22312,
  "/api/v1/track/projects/[id]": r_v1_track_projects_id_2e2141,
  "/api/v1/track/projects/[id]/cycles": r_v1_track_projects_id_cycles_b119a7,
  "/api/v1/track/projects/[id]/statuses": r_v1_track_projects_id_statuses_3ba443,
  "/api/v1/track/releases": r_v1_track_releases_020035,
  "/api/v1/track/releases/sync": r_v1_track_releases_sync_f3681e,
  "/api/v1/track/requests": r_v1_track_requests_911bd5,
  "/api/v1/track/teams": r_v1_track_teams_76c22a,
  "/api/v1/track/teams/[id]": r_v1_track_teams_id_9f7af1,
  "/api/v1/track/teams/[id]/cycles": r_v1_track_teams_id_cycles_bb7f7c,
  "/api/v1/track/teams/[id]/statuses": r_v1_track_teams_id_statuses_a6ceed,
  "/api/v1/track/tickets": r_v1_track_tickets_7362c7,
  "/api/v1/track/users": r_v1_track_users_6f79d2,
  "/api/v1/voice/dictate": r_v1_voice_dictate_953dac,
  "/api/v1/voice/dictionary": r_v1_voice_dictionary_052a1f,
  "/api/v1/voice/sessions": r_v1_voice_sessions_22d0bc,
  "/api/v1/voice/sessions/[id]": r_v1_voice_sessions_id_77d44a,
  "/api/v1/voice/sessions/[id]/chunks": r_v1_voice_sessions_id_chunks_ad853c,
};
