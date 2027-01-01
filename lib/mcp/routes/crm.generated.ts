// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_crm_activities_90a04e from "@/app/api/crm/activities/route";
import * as r_crm_activities_id_b4f5d1 from "@/lib/routes/crm/activities/[id]/route";
import * as r_crm_activities_id_comments_743369 from "@/lib/routes/crm/activities/[id]/comments/route";
import * as r_crm_activities_id_comments_commentId_e2e9b3 from "@/lib/routes/crm/activities/[id]/comments/[commentId]/route";
import * as r_crm_activities_id_files_18a112 from "@/lib/routes/crm/activities/[id]/files/route";
import * as r_crm_activities_id_zoom_add564 from "@/lib/routes/crm/activities/[id]/zoom/route";
import * as r_crm_ai_assistant_265b75 from "@/app/api/crm/ai/assistant/route";
import * as r_crm_ai_call_summary_2975be from "@/app/api/crm/ai/call-summary/route";
import * as r_crm_ai_deal_score_b9bb7e from "@/app/api/crm/ai/deal-score/route";
import * as r_crm_ai_deal_score_batch_270345 from "@/app/api/crm/ai/deal-score/batch/route";
import * as r_crm_ai_followups_659652 from "@/app/api/crm/ai/followups/route";
import * as r_crm_ai_followups_id_c92776 from "@/lib/routes/crm/ai/followups/[id]/route";
import * as r_crm_ai_runs_a9b65b from "@/app/api/crm/ai/runs/route";
import * as r_crm_ai_runs_id_c768fe from "@/lib/routes/crm/ai/runs/[id]/route";
import * as r_crm_ai_runs_id_apply_all_0941d6 from "@/app/api/crm/ai/runs/[id]/apply-all/route";
import * as r_crm_ai_runs_id_items_itemId_3ed031 from "@/lib/routes/crm/ai/runs/[id]/items/[itemId]/route";
import * as r_crm_ai_runs_id_items_itemId_apply_2bb511 from "@/lib/routes/crm/ai/runs/[id]/items/[itemId]/apply/route";
import * as r_crm_ai_runs_id_items_itemId_send_59f8d6 from "@/lib/routes/crm/ai/runs/[id]/items/[itemId]/send/route";
import * as r_crm_ai_runs_id_step_89d7db from "@/app/api/crm/ai/runs/[id]/step/route";
import * as r_crm_ai_summary_4be0a3 from "@/app/api/crm/ai/summary/route";
import * as r_crm_app_cards_b09af7 from "@/app/api/crm/app-cards/route";
import * as r_crm_app_cards_secret_12a77b from "@/app/api/crm/app-cards/secret/route";
import * as r_crm_approval_rules_aa75d7 from "@/app/api/crm/approval-rules/route";
import * as r_crm_approval_rules_id_c6ea93 from "@/lib/routes/crm/approval-rules/[id]/route";
import * as r_crm_approvals_id_ad2a91 from "@/lib/routes/crm/approvals/[id]/route";
import * as r_crm_apps_e2856b from "@/app/api/crm/apps/route";
import * as r_crm_assignment_166bf2 from "@/app/api/crm/assignment/route";
import * as r_crm_assignment_availability_4bec32 from "@/app/api/crm/assignment/availability/route";
import * as r_crm_association_labels_ad63e4 from "@/app/api/crm/association-labels/route";
import * as r_crm_association_limits_574df1 from "@/app/api/crm/association-limits/route";
import * as r_crm_associations_aab74e from "@/app/api/crm/associations/route";
import * as r_crm_associations_search_cf1bb3 from "@/app/api/crm/associations/search/route";
import * as r_crm_audit_e80cc9 from "@/app/api/crm/audit/route";
import * as r_crm_calls_bulk_fb3ef1 from "@/app/api/crm/calls/bulk/route";
import * as r_crm_calls_export_3f2620 from "@/app/api/crm/calls/export/route";
import * as r_crm_companies_be71fd from "@/app/api/crm/companies/route";
import * as r_crm_companies_id_ea77e2 from "@/lib/routes/crm/companies/[id]/route";
import * as r_crm_companies_id_enrich_25fa54 from "@/lib/routes/crm/companies/[id]/enrich/route";
import * as r_crm_companies_id_files_f2f312 from "@/lib/routes/crm/companies/[id]/files/route";
import * as r_crm_companies_bulk_aa699d from "@/app/api/crm/companies/bulk/route";
import * as r_crm_companies_duplicates_90f9b2 from "@/app/api/crm/companies/duplicates/route";
import * as r_crm_companies_enrich_012f92 from "@/app/api/crm/companies/enrich/route";
import * as r_crm_companies_merge_8bae39 from "@/app/api/crm/companies/merge/route";
import * as r_crm_contacts_0634b6 from "@/app/api/crm/contacts/route";
import * as r_crm_contacts_id_daf620 from "@/lib/routes/crm/contacts/[id]/route";
import * as r_crm_contacts_id_files_1c9c07 from "@/lib/routes/crm/contacts/[id]/files/route";
import * as r_crm_contacts_bulk_afdbdf from "@/app/api/crm/contacts/bulk/route";
import * as r_crm_contacts_duplicates_3b80d5 from "@/app/api/crm/contacts/duplicates/route";
import * as r_crm_contacts_merge_c97da3 from "@/app/api/crm/contacts/merge/route";
import * as r_crm_create_form_8e4b1b from "@/app/api/crm/create-form/route";
import * as r_crm_custom_fields_c39501 from "@/app/api/crm/custom-fields/route";
import * as r_crm_custom_fields_id_0360dc from "@/lib/routes/crm/custom-fields/[id]/route";
import * as r_crm_custom_fields_id_archive_873b85 from "@/lib/routes/crm/custom-fields/[id]/archive/route";
import * as r_crm_custom_fields_archived_id_f1c2b1 from "@/lib/routes/crm/custom-fields/archived/[id]/route";
import * as r_crm_custom_reports_f7588d from "@/app/api/crm/custom-reports/route";
import * as r_crm_custom_reports_id_18a84d from "@/lib/routes/crm/custom-reports/[id]/route";
import * as r_crm_custom_reports_drill_402cd2 from "@/app/api/crm/custom-reports/drill/route";
import * as r_crm_custom_reports_run_efcba7 from "@/app/api/crm/custom-reports/run/route";
import * as r_crm_dashboards_093f7c from "@/app/api/crm/dashboards/route";
import * as r_crm_dashboards_id_7e8b43 from "@/lib/routes/crm/dashboards/[id]/route";
import * as r_crm_dashboards_id_widgets_c9fcaf from "@/lib/routes/crm/dashboards/[id]/widgets/route";
import * as r_crm_dashboards_data_8d1f04 from "@/app/api/crm/dashboards/data/route";
import * as r_crm_dashboards_drill_9a8d27 from "@/app/api/crm/dashboards/drill/route";
import * as r_crm_dashboards_schedules_98ce05 from "@/app/api/crm/dashboards/schedules/route";
import * as r_crm_dashboards_send_aabc5b from "@/app/api/crm/dashboards/send/route";
import * as r_crm_dashboards_widgets_widgetId_9728fc from "@/lib/routes/crm/dashboards/widgets/[widgetId]/route";
import * as r_crm_data_quality_8efdfa from "@/app/api/crm/data-quality/route";
import * as r_crm_deals_1de6fe from "@/app/api/crm/deals/route";
import * as r_crm_deals_id_1b15b6 from "@/lib/routes/crm/deals/[id]/route";
import * as r_crm_deals_id_approvals_89e79c from "@/lib/routes/crm/deals/[id]/approvals/route";
import * as r_crm_deals_id_files_c4db74 from "@/lib/routes/crm/deals/[id]/files/route";
import * as r_crm_deals_id_line_items_d153cc from "@/lib/routes/crm/deals/[id]/line-items/route";
import * as r_crm_deals_id_line_items_itemId_1b3484 from "@/lib/routes/crm/deals/[id]/line-items/[itemId]/route";
import * as r_crm_deals_id_move_344371 from "@/lib/routes/crm/deals/[id]/move/route";
import * as r_crm_deals_id_splits_f31bf7 from "@/lib/routes/crm/deals/[id]/splits/route";
import * as r_crm_deals_bulk_52eb28 from "@/app/api/crm/deals/bulk/route";
import * as r_crm_deals_merge_bb72cb from "@/app/api/crm/deals/merge/route";
import * as r_crm_documents_fdecd6 from "@/app/api/crm/documents/route";
import * as r_crm_documents_id_444a97 from "@/lib/routes/crm/documents/[id]/route";
import * as r_crm_documents_id_file_183bb4 from "@/lib/routes/crm/documents/[id]/file/route";
import * as r_crm_documents_id_links_ebe6e3 from "@/lib/routes/crm/documents/[id]/links/route";
import * as r_crm_email_drafts_aed192 from "@/app/api/crm/email-drafts/route";
import * as r_crm_email_settings_cf1795 from "@/app/api/crm/email-settings/route";
import * as r_crm_email_settings_personal_063977 from "@/app/api/crm/email-settings/personal/route";
import * as r_crm_email_settings_personal_image_5d3e57 from "@/app/api/crm/email-settings/personal/image/route";
import * as r_crm_email_templates_2f72b2 from "@/app/api/crm/email-templates/route";
import * as r_crm_email_templates_id_f189f8 from "@/lib/routes/crm/email-templates/[id]/route";
import * as r_crm_email_templates_preview_86a0df from "@/app/api/crm/email-templates/preview/route";
import * as r_crm_emails_d7a823 from "@/app/api/crm/emails/route";
import * as r_crm_emails_draft_3af3c6 from "@/app/api/crm/emails/draft/route";
import * as r_crm_emails_images_5ccff1 from "@/app/api/crm/emails/images/route";
import * as r_crm_emails_scheduled_aa9f17 from "@/app/api/crm/emails/scheduled/route";
import * as r_crm_exchange_rates_e5e3ee from "@/app/api/crm/exchange-rates/route";
import * as r_crm_export_033fd1 from "@/app/api/crm/export/route";
import * as r_crm_export_jobs_a3d2ae from "@/app/api/crm/export/jobs/route";
import * as r_crm_export_jobs_file_ab5eeb from "@/app/api/crm/export/jobs/file/route";
import * as r_crm_extension_download_4f308d from "@/app/api/crm/extension/download/route";
import * as r_crm_field_permissions_63866b from "@/app/api/crm/field-permissions/route";
import * as r_crm_field_permissions_fieldId_8841b4 from "@/lib/routes/crm/field-permissions/[fieldId]/route";
import * as r_crm_follows_9ff514 from "@/app/api/crm/follows/route";
import * as r_crm_forecast_3072d7 from "@/app/api/crm/forecast/route";
import * as r_crm_forecast_deals_id_a6ea4a from "@/lib/routes/crm/forecast/deals/[id]/route";
import * as r_crm_forecast_submissions_6a177e from "@/app/api/crm/forecast/submissions/route";
import * as r_crm_forms_5cb621 from "@/app/api/crm/forms/route";
import * as r_crm_forms_id_dd0e70 from "@/lib/routes/crm/forms/[id]/route";
import * as r_crm_forms_id_submissions_35243a from "@/lib/routes/crm/forms/[id]/submissions/route";
import * as r_crm_history_e09437 from "@/app/api/crm/history/route";
import * as r_crm_hubspot_sync_345f12 from "@/app/api/crm/hubspot-sync/route";
import * as r_crm_hubspot_sync_conflicts_a1155d from "@/app/api/crm/hubspot-sync/conflicts/route";
import * as r_crm_hubspot_sync_inbound_bee465 from "@/app/api/crm/hubspot-sync/inbound/route";
import * as r_crm_hubspot_sync_inbound_run_cb1e44 from "@/app/api/crm/hubspot-sync/inbound/run/route";
import * as r_crm_hubspot_sync_outbound_58da93 from "@/app/api/crm/hubspot-sync/outbound/route";
import * as r_crm_hubspot_sync_preview_c90549 from "@/app/api/crm/hubspot-sync/preview/route";
import * as r_crm_hubspot_sync_preview_run_ed4973 from "@/app/api/crm/hubspot-sync/preview/run/route";
import * as r_crm_import_9303ad from "@/app/api/crm/import/route";
import * as r_crm_import_history_0d60e1 from "@/app/api/crm/import/history/route";
import * as r_crm_import_history_errors_1b9575 from "@/app/api/crm/import/history/errors/route";
import * as r_crm_import_history_undo_404b6c from "@/app/api/crm/import/history/undo/route";
import * as r_crm_import_jobs_ef9bbc from "@/app/api/crm/import/jobs/route";
import * as r_crm_import_jobs_id_6ba5f7 from "@/lib/routes/crm/import/jobs/[id]/route";
import * as r_crm_import_jobs_id_run_16fa03 from "@/app/api/crm/import/jobs/[id]/run/route";
import * as r_crm_import_presets_b5139f from "@/app/api/crm/import/presets/route";
import * as r_crm_import_presets_id_8d18dc from "@/lib/routes/crm/import/presets/[id]/route";
import * as r_crm_layouts_89bf78 from "@/app/api/crm/layouts/route";
import * as r_crm_lead_stages_5959d2 from "@/app/api/crm/lead-stages/route";
import * as r_crm_lead_stages_id_a78667 from "@/lib/routes/crm/lead-stages/[id]/route";
import * as r_crm_leads_50b7f7 from "@/app/api/crm/leads/route";
import * as r_crm_leads_id_d1b033 from "@/lib/routes/crm/leads/[id]/route";
import * as r_crm_leads_id_companies_769f31 from "@/lib/routes/crm/leads/[id]/companies/route";
import * as r_crm_leads_id_contacts_dde63d from "@/lib/routes/crm/leads/[id]/contacts/route";
import * as r_crm_leads_id_convert_750fd7 from "@/lib/routes/crm/leads/[id]/convert/route";
import * as r_crm_list_folders_7d3137 from "@/app/api/crm/list-folders/route";
import * as r_crm_lists_157a5c from "@/app/api/crm/lists/route";
import * as r_crm_lists_id_9661c5 from "@/lib/routes/crm/lists/[id]/route";
import * as r_crm_lists_id_members_5e1a93 from "@/lib/routes/crm/lists/[id]/members/route";
import * as r_crm_logo_domain_d6ca67 from "@/lib/routes/crm/logo/[domain]/route";
import * as r_crm_meeting_links_0d84b5 from "@/app/api/crm/meeting-links/route";
import * as r_crm_meetings_bulk_7c8334 from "@/app/api/crm/meetings/bulk/route";
import * as r_crm_meetings_export_eafc21 from "@/app/api/crm/meetings/export/route";
import * as r_crm_mentionables_8c3bf3 from "@/app/api/crm/mentionables/route";
import * as r_crm_notify_prefs_fe0495 from "@/app/api/crm/notify-prefs/route";
import * as r_crm_objects_542f1c from "@/app/api/crm/objects/route";
import * as r_crm_objects_id_b74e1c from "@/lib/routes/crm/objects/[id]/route";
import * as r_crm_objects_id_import_a2c12e from "@/lib/routes/crm/objects/[id]/import/route";
import * as r_crm_objects_id_records_17aef5 from "@/lib/routes/crm/objects/[id]/records/route";
import * as r_crm_pipelines_d3b01d from "@/app/api/crm/pipelines/route";
import * as r_crm_pipelines_id_a16bc9 from "@/lib/routes/crm/pipelines/[id]/route";
import * as r_crm_pipelines_id_stages_b1e68e from "@/lib/routes/crm/pipelines/[id]/stages/route";
import * as r_crm_pipelines_id_stages_reorder_c5bed2 from "@/lib/routes/crm/pipelines/[id]/stages/reorder/route";
import * as r_crm_playbooks_254f75 from "@/app/api/crm/playbooks/route";
import * as r_crm_playbooks_id_9073eb from "@/lib/routes/crm/playbooks/[id]/route";
import * as r_crm_playbooks_id_runs_6068ad from "@/lib/routes/crm/playbooks/[id]/runs/route";
import * as r_crm_product_folders_5e1779 from "@/app/api/crm/product-folders/route";
import * as r_crm_products_64273a from "@/app/api/crm/products/route";
import * as r_crm_products_id_117a2c from "@/lib/routes/crm/products/[id]/route";
import * as r_crm_property_conditions_75982b from "@/app/api/crm/property-conditions/route";
import * as r_crm_property_groups_0a32c1 from "@/app/api/crm/property-groups/route";
import * as r_crm_property_labels_fe33bb from "@/app/api/crm/property-labels/route";
import * as r_crm_property_options_e596dd from "@/app/api/crm/property-options/route";
import * as r_crm_quotas_340c83 from "@/app/api/crm/quotas/route";
import * as r_crm_quotas_id_bfe27b from "@/lib/routes/crm/quotas/[id]/route";
import * as r_crm_quotes_066c38 from "@/app/api/crm/quotes/route";
import * as r_crm_quotes_id_74b93d from "@/lib/routes/crm/quotes/[id]/route";
import * as r_crm_quotes_id_certificate_6754ea from "@/lib/routes/crm/quotes/[id]/certificate/route";
import * as r_crm_recent_0147b8 from "@/app/api/crm/recent/route";
import * as r_crm_record_layouts_f59928 from "@/app/api/crm/record-layouts/route";
import * as r_crm_records_id_eb9d07 from "@/lib/routes/crm/records/[id]/route";
import * as r_crm_records_id_links_0cdfaa from "@/lib/routes/crm/records/[id]/links/route";
import * as r_crm_reports_3597e7 from "@/app/api/crm/reports/route";
import * as r_crm_row_expand_cb2aa8 from "@/app/api/crm/row-expand/route";
import * as r_crm_sales_teams_1f0967 from "@/app/api/crm/sales-teams/route";
import * as r_crm_sales_teams_id_1c0438 from "@/lib/routes/crm/sales-teams/[id]/route";
import * as r_crm_scoring_recalculate_171ef9 from "@/app/api/crm/scoring/recalculate/route";
import * as r_crm_scoring_rules_29fbed from "@/app/api/crm/scoring/rules/route";
import * as r_crm_scoring_rules_id_626772 from "@/lib/routes/crm/scoring/rules/[id]/route";
import * as r_crm_scoring_scores_fc4a2d from "@/app/api/crm/scoring/scores/route";
import * as r_crm_scoring_scores_id_f0dcec from "@/lib/routes/crm/scoring/scores/[id]/route";
import * as r_crm_search_be5aae from "@/app/api/crm/search/route";
import * as r_crm_sequences_9f20cd from "@/app/api/crm/sequences/route";
import * as r_crm_sequences_id_957b1c from "@/lib/routes/crm/sequences/[id]/route";
import * as r_crm_sequences_id_enroll_e58062 from "@/lib/routes/crm/sequences/[id]/enroll/route";
import * as r_crm_sequences_enrollments_id_d3d354 from "@/lib/routes/crm/sequences/enrollments/[id]/route";
import * as r_crm_settings_c337c2 from "@/app/api/crm/settings/route";
import * as r_crm_stage_rules_23345e from "@/app/api/crm/stage-rules/route";
import * as r_crm_stages_id_e5b803 from "@/lib/routes/crm/stages/[id]/route";
import * as r_crm_tags_e28e54 from "@/app/api/crm/tags/route";
import * as r_crm_tags_id_86211d from "@/lib/routes/crm/tags/[id]/route";
import * as r_crm_tags_apply_459cfd from "@/app/api/crm/tags/apply/route";
import * as r_crm_tags_record_48ca03 from "@/app/api/crm/tags/record/route";
import * as r_crm_tasks_id_files_84e471 from "@/lib/routes/crm/tasks/[id]/files/route";
import * as r_crm_tasks_id_snooze_83be59 from "@/lib/routes/crm/tasks/[id]/snooze/route";
import * as r_crm_tasks_id_track_7b622a from "@/lib/routes/crm/tasks/[id]/track/route";
import * as r_crm_tasks_bulk_669337 from "@/app/api/crm/tasks/bulk/route";
import * as r_crm_tasks_digest_6f3ab8 from "@/app/api/crm/tasks/digest/route";
import * as r_crm_tasks_due_count_59dbb3 from "@/app/api/crm/tasks/due-count/route";
import * as r_crm_tasks_projects_81012a from "@/app/api/crm/tasks/projects/route";
import * as r_crm_tasks_projects_id_6b028c from "@/lib/routes/crm/tasks/projects/[id]/route";
import * as r_crm_tasks_queues_3457e4 from "@/app/api/crm/tasks/queues/route";
import * as r_crm_tasks_queues_id_a77cf1 from "@/lib/routes/crm/tasks/queues/[id]/route";
import * as r_crm_ticket_pipelines_026784 from "@/app/api/crm/ticket-pipelines/route";
import * as r_crm_ticket_pipelines_id_8b6fe8 from "@/lib/routes/crm/ticket-pipelines/[id]/route";
import * as r_crm_ticket_stages_0eae18 from "@/app/api/crm/ticket-stages/route";
import * as r_crm_ticket_stages_id_5fa714 from "@/lib/routes/crm/ticket-stages/[id]/route";
import * as r_crm_tickets_f7117d from "@/app/api/crm/tickets/route";
import * as r_crm_tickets_id_74796a from "@/lib/routes/crm/tickets/[id]/route";
import * as r_crm_tickets_id_companies_519f06 from "@/lib/routes/crm/tickets/[id]/companies/route";
import * as r_crm_tickets_id_contacts_2912bc from "@/lib/routes/crm/tickets/[id]/contacts/route";
import * as r_crm_tickets_id_files_d964f9 from "@/lib/routes/crm/tickets/[id]/files/route";
import * as r_crm_tickets_export_2d77d7 from "@/app/api/crm/tickets/export/route";
import * as r_crm_timeline_552e5a from "@/app/api/crm/timeline/route";
import * as r_crm_trash_b347bb from "@/app/api/crm/trash/route";
import * as r_crm_trash_id_restore_fc6200 from "@/lib/routes/crm/trash/[id]/restore/route";
import * as r_crm_videos_663fac from "@/app/api/crm/videos/route";
import * as r_crm_videos_id_3902a2 from "@/lib/routes/crm/videos/[id]/route";
import * as r_crm_videos_id_file_c0dd64 from "@/lib/routes/crm/videos/[id]/file/route";
import * as r_crm_view_nav_bc690c from "@/app/api/crm/view-nav/route";
import * as r_crm_views_175361 from "@/app/api/crm/views/route";
import * as r_crm_views_id_952188 from "@/lib/routes/crm/views/[id]/route";
import * as r_crm_views_tabs_f19387 from "@/app/api/crm/views/tabs/route";
import * as r_crm_visibility_71dc36 from "@/app/api/crm/visibility/route";
import * as r_crm_visibility_members_f2a3f3 from "@/app/api/crm/visibility/members/route";
import * as r_crm_voice_calls_abc9a1 from "@/app/api/crm/voice/calls/route";
import * as r_crm_voice_calls_id_bdcbd2 from "@/lib/routes/crm/voice/calls/[id]/route";
import * as r_crm_voice_calls_id_end_43b44b from "@/lib/routes/crm/voice/calls/[id]/end/route";
import * as r_crm_voice_calls_id_recording_f956e9 from "@/lib/routes/crm/voice/calls/[id]/recording/route";
import * as r_crm_voice_calls_id_summarize_319aaf from "@/app/api/crm/voice/calls/[id]/summarize/route";
import * as r_crm_voice_fake_47465d from "@/app/api/crm/voice/fake/route";
import * as r_crm_voice_settings_4f2741 from "@/app/api/crm/voice/settings/route";
import * as r_crm_workflows_41d239 from "@/app/api/crm/workflows/route";
import * as r_crm_workflows_id_fa53a1 from "@/lib/routes/crm/workflows/[id]/route";
import * as r_crm_workflows_id_enroll_existing_4fc6f8 from "@/lib/routes/crm/workflows/[id]/enroll-existing/route";
import * as r_crm_workflows_id_enrollments_runId_db70b5 from "@/lib/routes/crm/workflows/[id]/enrollments/[runId]/route";
import * as r_crm_workflows_id_run_e386f3 from "@/lib/routes/crm/workflows/[id]/run/route";
import * as r_crm_workflows_id_toggle_1d3476 from "@/lib/routes/crm/workflows/[id]/toggle/route";

export const routes: Record<string, unknown> = {
  "/api/crm/activities": r_crm_activities_90a04e,
  "/api/crm/activities/[id]": r_crm_activities_id_b4f5d1,
  "/api/crm/activities/[id]/comments": r_crm_activities_id_comments_743369,
  "/api/crm/activities/[id]/comments/[commentId]": r_crm_activities_id_comments_commentId_e2e9b3,
  "/api/crm/activities/[id]/files": r_crm_activities_id_files_18a112,
  "/api/crm/activities/[id]/zoom": r_crm_activities_id_zoom_add564,
  "/api/crm/ai/assistant": r_crm_ai_assistant_265b75,
  "/api/crm/ai/call-summary": r_crm_ai_call_summary_2975be,
  "/api/crm/ai/deal-score": r_crm_ai_deal_score_b9bb7e,
  "/api/crm/ai/deal-score/batch": r_crm_ai_deal_score_batch_270345,
  "/api/crm/ai/followups": r_crm_ai_followups_659652,
  "/api/crm/ai/followups/[id]": r_crm_ai_followups_id_c92776,
  "/api/crm/ai/runs": r_crm_ai_runs_a9b65b,
  "/api/crm/ai/runs/[id]": r_crm_ai_runs_id_c768fe,
  "/api/crm/ai/runs/[id]/apply-all": r_crm_ai_runs_id_apply_all_0941d6,
  "/api/crm/ai/runs/[id]/items/[itemId]": r_crm_ai_runs_id_items_itemId_3ed031,
  "/api/crm/ai/runs/[id]/items/[itemId]/apply": r_crm_ai_runs_id_items_itemId_apply_2bb511,
  "/api/crm/ai/runs/[id]/items/[itemId]/send": r_crm_ai_runs_id_items_itemId_send_59f8d6,
  "/api/crm/ai/runs/[id]/step": r_crm_ai_runs_id_step_89d7db,
  "/api/crm/ai/summary": r_crm_ai_summary_4be0a3,
  "/api/crm/app-cards": r_crm_app_cards_b09af7,
  "/api/crm/app-cards/secret": r_crm_app_cards_secret_12a77b,
  "/api/crm/approval-rules": r_crm_approval_rules_aa75d7,
  "/api/crm/approval-rules/[id]": r_crm_approval_rules_id_c6ea93,
  "/api/crm/approvals/[id]": r_crm_approvals_id_ad2a91,
  "/api/crm/apps": r_crm_apps_e2856b,
  "/api/crm/assignment": r_crm_assignment_166bf2,
  "/api/crm/assignment/availability": r_crm_assignment_availability_4bec32,
  "/api/crm/association-labels": r_crm_association_labels_ad63e4,
  "/api/crm/association-limits": r_crm_association_limits_574df1,
  "/api/crm/associations": r_crm_associations_aab74e,
  "/api/crm/associations/search": r_crm_associations_search_cf1bb3,
  "/api/crm/audit": r_crm_audit_e80cc9,
  "/api/crm/calls/bulk": r_crm_calls_bulk_fb3ef1,
  "/api/crm/calls/export": r_crm_calls_export_3f2620,
  "/api/crm/companies": r_crm_companies_be71fd,
  "/api/crm/companies/[id]": r_crm_companies_id_ea77e2,
  "/api/crm/companies/[id]/enrich": r_crm_companies_id_enrich_25fa54,
  "/api/crm/companies/[id]/files": r_crm_companies_id_files_f2f312,
  "/api/crm/companies/bulk": r_crm_companies_bulk_aa699d,
  "/api/crm/companies/duplicates": r_crm_companies_duplicates_90f9b2,
  "/api/crm/companies/enrich": r_crm_companies_enrich_012f92,
  "/api/crm/companies/merge": r_crm_companies_merge_8bae39,
  "/api/crm/contacts": r_crm_contacts_0634b6,
  "/api/crm/contacts/[id]": r_crm_contacts_id_daf620,
  "/api/crm/contacts/[id]/files": r_crm_contacts_id_files_1c9c07,
  "/api/crm/contacts/bulk": r_crm_contacts_bulk_afdbdf,
  "/api/crm/contacts/duplicates": r_crm_contacts_duplicates_3b80d5,
  "/api/crm/contacts/merge": r_crm_contacts_merge_c97da3,
  "/api/crm/create-form": r_crm_create_form_8e4b1b,
  "/api/crm/custom-fields": r_crm_custom_fields_c39501,
  "/api/crm/custom-fields/[id]": r_crm_custom_fields_id_0360dc,
  "/api/crm/custom-fields/[id]/archive": r_crm_custom_fields_id_archive_873b85,
  "/api/crm/custom-fields/archived/[id]": r_crm_custom_fields_archived_id_f1c2b1,
  "/api/crm/custom-reports": r_crm_custom_reports_f7588d,
  "/api/crm/custom-reports/[id]": r_crm_custom_reports_id_18a84d,
  "/api/crm/custom-reports/drill": r_crm_custom_reports_drill_402cd2,
  "/api/crm/custom-reports/run": r_crm_custom_reports_run_efcba7,
  "/api/crm/dashboards": r_crm_dashboards_093f7c,
  "/api/crm/dashboards/[id]": r_crm_dashboards_id_7e8b43,
  "/api/crm/dashboards/[id]/widgets": r_crm_dashboards_id_widgets_c9fcaf,
  "/api/crm/dashboards/data": r_crm_dashboards_data_8d1f04,
  "/api/crm/dashboards/drill": r_crm_dashboards_drill_9a8d27,
  "/api/crm/dashboards/schedules": r_crm_dashboards_schedules_98ce05,
  "/api/crm/dashboards/send": r_crm_dashboards_send_aabc5b,
  "/api/crm/dashboards/widgets/[widgetId]": r_crm_dashboards_widgets_widgetId_9728fc,
  "/api/crm/data-quality": r_crm_data_quality_8efdfa,
  "/api/crm/deals": r_crm_deals_1de6fe,
  "/api/crm/deals/[id]": r_crm_deals_id_1b15b6,
  "/api/crm/deals/[id]/approvals": r_crm_deals_id_approvals_89e79c,
  "/api/crm/deals/[id]/files": r_crm_deals_id_files_c4db74,
  "/api/crm/deals/[id]/line-items": r_crm_deals_id_line_items_d153cc,
  "/api/crm/deals/[id]/line-items/[itemId]": r_crm_deals_id_line_items_itemId_1b3484,
  "/api/crm/deals/[id]/move": r_crm_deals_id_move_344371,
  "/api/crm/deals/[id]/splits": r_crm_deals_id_splits_f31bf7,
  "/api/crm/deals/bulk": r_crm_deals_bulk_52eb28,
  "/api/crm/deals/merge": r_crm_deals_merge_bb72cb,
  "/api/crm/documents": r_crm_documents_fdecd6,
  "/api/crm/documents/[id]": r_crm_documents_id_444a97,
  "/api/crm/documents/[id]/file": r_crm_documents_id_file_183bb4,
  "/api/crm/documents/[id]/links": r_crm_documents_id_links_ebe6e3,
  "/api/crm/email-drafts": r_crm_email_drafts_aed192,
  "/api/crm/email-settings": r_crm_email_settings_cf1795,
  "/api/crm/email-settings/personal": r_crm_email_settings_personal_063977,
  "/api/crm/email-settings/personal/image": r_crm_email_settings_personal_image_5d3e57,
  "/api/crm/email-templates": r_crm_email_templates_2f72b2,
  "/api/crm/email-templates/[id]": r_crm_email_templates_id_f189f8,
  "/api/crm/email-templates/preview": r_crm_email_templates_preview_86a0df,
  "/api/crm/emails": r_crm_emails_d7a823,
  "/api/crm/emails/draft": r_crm_emails_draft_3af3c6,
  "/api/crm/emails/images": r_crm_emails_images_5ccff1,
  "/api/crm/emails/scheduled": r_crm_emails_scheduled_aa9f17,
  "/api/crm/exchange-rates": r_crm_exchange_rates_e5e3ee,
  "/api/crm/export": r_crm_export_033fd1,
  "/api/crm/export/jobs": r_crm_export_jobs_a3d2ae,
  "/api/crm/export/jobs/file": r_crm_export_jobs_file_ab5eeb,
  "/api/crm/extension/download": r_crm_extension_download_4f308d,
  "/api/crm/field-permissions": r_crm_field_permissions_63866b,
  "/api/crm/field-permissions/[fieldId]": r_crm_field_permissions_fieldId_8841b4,
  "/api/crm/follows": r_crm_follows_9ff514,
  "/api/crm/forecast": r_crm_forecast_3072d7,
  "/api/crm/forecast/deals/[id]": r_crm_forecast_deals_id_a6ea4a,
  "/api/crm/forecast/submissions": r_crm_forecast_submissions_6a177e,
  "/api/crm/forms": r_crm_forms_5cb621,
  "/api/crm/forms/[id]": r_crm_forms_id_dd0e70,
  "/api/crm/forms/[id]/submissions": r_crm_forms_id_submissions_35243a,
  "/api/crm/history": r_crm_history_e09437,
  "/api/crm/hubspot-sync": r_crm_hubspot_sync_345f12,
  "/api/crm/hubspot-sync/conflicts": r_crm_hubspot_sync_conflicts_a1155d,
  "/api/crm/hubspot-sync/inbound": r_crm_hubspot_sync_inbound_bee465,
  "/api/crm/hubspot-sync/inbound/run": r_crm_hubspot_sync_inbound_run_cb1e44,
  "/api/crm/hubspot-sync/outbound": r_crm_hubspot_sync_outbound_58da93,
  "/api/crm/hubspot-sync/preview": r_crm_hubspot_sync_preview_c90549,
  "/api/crm/hubspot-sync/preview/run": r_crm_hubspot_sync_preview_run_ed4973,
  "/api/crm/import": r_crm_import_9303ad,
  "/api/crm/import/history": r_crm_import_history_0d60e1,
  "/api/crm/import/history/errors": r_crm_import_history_errors_1b9575,
  "/api/crm/import/history/undo": r_crm_import_history_undo_404b6c,
  "/api/crm/import/jobs": r_crm_import_jobs_ef9bbc,
  "/api/crm/import/jobs/[id]": r_crm_import_jobs_id_6ba5f7,
  "/api/crm/import/jobs/[id]/run": r_crm_import_jobs_id_run_16fa03,
  "/api/crm/import/presets": r_crm_import_presets_b5139f,
  "/api/crm/import/presets/[id]": r_crm_import_presets_id_8d18dc,
  "/api/crm/layouts": r_crm_layouts_89bf78,
  "/api/crm/lead-stages": r_crm_lead_stages_5959d2,
  "/api/crm/lead-stages/[id]": r_crm_lead_stages_id_a78667,
  "/api/crm/leads": r_crm_leads_50b7f7,
  "/api/crm/leads/[id]": r_crm_leads_id_d1b033,
  "/api/crm/leads/[id]/companies": r_crm_leads_id_companies_769f31,
  "/api/crm/leads/[id]/contacts": r_crm_leads_id_contacts_dde63d,
  "/api/crm/leads/[id]/convert": r_crm_leads_id_convert_750fd7,
  "/api/crm/list-folders": r_crm_list_folders_7d3137,
  "/api/crm/lists": r_crm_lists_157a5c,
  "/api/crm/lists/[id]": r_crm_lists_id_9661c5,
  "/api/crm/lists/[id]/members": r_crm_lists_id_members_5e1a93,
  "/api/crm/logo/[domain]": r_crm_logo_domain_d6ca67,
  "/api/crm/meeting-links": r_crm_meeting_links_0d84b5,
  "/api/crm/meetings/bulk": r_crm_meetings_bulk_7c8334,
  "/api/crm/meetings/export": r_crm_meetings_export_eafc21,
  "/api/crm/mentionables": r_crm_mentionables_8c3bf3,
  "/api/crm/notify-prefs": r_crm_notify_prefs_fe0495,
  "/api/crm/objects": r_crm_objects_542f1c,
  "/api/crm/objects/[id]": r_crm_objects_id_b74e1c,
  "/api/crm/objects/[id]/import": r_crm_objects_id_import_a2c12e,
  "/api/crm/objects/[id]/records": r_crm_objects_id_records_17aef5,
  "/api/crm/pipelines": r_crm_pipelines_d3b01d,
  "/api/crm/pipelines/[id]": r_crm_pipelines_id_a16bc9,
  "/api/crm/pipelines/[id]/stages": r_crm_pipelines_id_stages_b1e68e,
  "/api/crm/pipelines/[id]/stages/reorder": r_crm_pipelines_id_stages_reorder_c5bed2,
  "/api/crm/playbooks": r_crm_playbooks_254f75,
  "/api/crm/playbooks/[id]": r_crm_playbooks_id_9073eb,
  "/api/crm/playbooks/[id]/runs": r_crm_playbooks_id_runs_6068ad,
  "/api/crm/product-folders": r_crm_product_folders_5e1779,
  "/api/crm/products": r_crm_products_64273a,
  "/api/crm/products/[id]": r_crm_products_id_117a2c,
  "/api/crm/property-conditions": r_crm_property_conditions_75982b,
  "/api/crm/property-groups": r_crm_property_groups_0a32c1,
  "/api/crm/property-labels": r_crm_property_labels_fe33bb,
  "/api/crm/property-options": r_crm_property_options_e596dd,
  "/api/crm/quotas": r_crm_quotas_340c83,
  "/api/crm/quotas/[id]": r_crm_quotas_id_bfe27b,
  "/api/crm/quotes": r_crm_quotes_066c38,
  "/api/crm/quotes/[id]": r_crm_quotes_id_74b93d,
  "/api/crm/quotes/[id]/certificate": r_crm_quotes_id_certificate_6754ea,
  "/api/crm/recent": r_crm_recent_0147b8,
  "/api/crm/record-layouts": r_crm_record_layouts_f59928,
  "/api/crm/records/[id]": r_crm_records_id_eb9d07,
  "/api/crm/records/[id]/links": r_crm_records_id_links_0cdfaa,
  "/api/crm/reports": r_crm_reports_3597e7,
  "/api/crm/row-expand": r_crm_row_expand_cb2aa8,
  "/api/crm/sales-teams": r_crm_sales_teams_1f0967,
  "/api/crm/sales-teams/[id]": r_crm_sales_teams_id_1c0438,
  "/api/crm/scoring/recalculate": r_crm_scoring_recalculate_171ef9,
  "/api/crm/scoring/rules": r_crm_scoring_rules_29fbed,
  "/api/crm/scoring/rules/[id]": r_crm_scoring_rules_id_626772,
  "/api/crm/scoring/scores": r_crm_scoring_scores_fc4a2d,
  "/api/crm/scoring/scores/[id]": r_crm_scoring_scores_id_f0dcec,
  "/api/crm/search": r_crm_search_be5aae,
  "/api/crm/sequences": r_crm_sequences_9f20cd,
  "/api/crm/sequences/[id]": r_crm_sequences_id_957b1c,
  "/api/crm/sequences/[id]/enroll": r_crm_sequences_id_enroll_e58062,
  "/api/crm/sequences/enrollments/[id]": r_crm_sequences_enrollments_id_d3d354,
  "/api/crm/settings": r_crm_settings_c337c2,
  "/api/crm/stage-rules": r_crm_stage_rules_23345e,
  "/api/crm/stages/[id]": r_crm_stages_id_e5b803,
  "/api/crm/tags": r_crm_tags_e28e54,
  "/api/crm/tags/[id]": r_crm_tags_id_86211d,
  "/api/crm/tags/apply": r_crm_tags_apply_459cfd,
  "/api/crm/tags/record": r_crm_tags_record_48ca03,
  "/api/crm/tasks/[id]/files": r_crm_tasks_id_files_84e471,
  "/api/crm/tasks/[id]/snooze": r_crm_tasks_id_snooze_83be59,
  "/api/crm/tasks/[id]/track": r_crm_tasks_id_track_7b622a,
  "/api/crm/tasks/bulk": r_crm_tasks_bulk_669337,
  "/api/crm/tasks/digest": r_crm_tasks_digest_6f3ab8,
  "/api/crm/tasks/due-count": r_crm_tasks_due_count_59dbb3,
  "/api/crm/tasks/projects": r_crm_tasks_projects_81012a,
  "/api/crm/tasks/projects/[id]": r_crm_tasks_projects_id_6b028c,
  "/api/crm/tasks/queues": r_crm_tasks_queues_3457e4,
  "/api/crm/tasks/queues/[id]": r_crm_tasks_queues_id_a77cf1,
  "/api/crm/ticket-pipelines": r_crm_ticket_pipelines_026784,
  "/api/crm/ticket-pipelines/[id]": r_crm_ticket_pipelines_id_8b6fe8,
  "/api/crm/ticket-stages": r_crm_ticket_stages_0eae18,
  "/api/crm/ticket-stages/[id]": r_crm_ticket_stages_id_5fa714,
  "/api/crm/tickets": r_crm_tickets_f7117d,
  "/api/crm/tickets/[id]": r_crm_tickets_id_74796a,
  "/api/crm/tickets/[id]/companies": r_crm_tickets_id_companies_519f06,
  "/api/crm/tickets/[id]/contacts": r_crm_tickets_id_contacts_2912bc,
  "/api/crm/tickets/[id]/files": r_crm_tickets_id_files_d964f9,
  "/api/crm/tickets/export": r_crm_tickets_export_2d77d7,
  "/api/crm/timeline": r_crm_timeline_552e5a,
  "/api/crm/trash": r_crm_trash_b347bb,
  "/api/crm/trash/[id]/restore": r_crm_trash_id_restore_fc6200,
  "/api/crm/videos": r_crm_videos_663fac,
  "/api/crm/videos/[id]": r_crm_videos_id_3902a2,
  "/api/crm/videos/[id]/file": r_crm_videos_id_file_c0dd64,
  "/api/crm/view-nav": r_crm_view_nav_bc690c,
  "/api/crm/views": r_crm_views_175361,
  "/api/crm/views/[id]": r_crm_views_id_952188,
  "/api/crm/views/tabs": r_crm_views_tabs_f19387,
  "/api/crm/visibility": r_crm_visibility_71dc36,
  "/api/crm/visibility/members": r_crm_visibility_members_f2a3f3,
  "/api/crm/voice/calls": r_crm_voice_calls_abc9a1,
  "/api/crm/voice/calls/[id]": r_crm_voice_calls_id_bdcbd2,
  "/api/crm/voice/calls/[id]/end": r_crm_voice_calls_id_end_43b44b,
  "/api/crm/voice/calls/[id]/recording": r_crm_voice_calls_id_recording_f956e9,
  "/api/crm/voice/calls/[id]/summarize": r_crm_voice_calls_id_summarize_319aaf,
  "/api/crm/voice/fake": r_crm_voice_fake_47465d,
  "/api/crm/voice/settings": r_crm_voice_settings_4f2741,
  "/api/crm/workflows": r_crm_workflows_41d239,
  "/api/crm/workflows/[id]": r_crm_workflows_id_fa53a1,
  "/api/crm/workflows/[id]/enroll-existing": r_crm_workflows_id_enroll_existing_4fc6f8,
  "/api/crm/workflows/[id]/enrollments/[runId]": r_crm_workflows_id_enrollments_runId_db70b5,
  "/api/crm/workflows/[id]/run": r_crm_workflows_id_run_e386f3,
  "/api/crm/workflows/[id]/toggle": r_crm_workflows_id_toggle_1d3476,
};
