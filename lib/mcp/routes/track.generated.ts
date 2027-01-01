// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_track_access_bb9223 from "@/app/api/track/access/route";
import * as r_track_agent_sessions_id_26acd4 from "@/lib/routes/track/agent-sessions/[id]/route";
import * as r_track_archive_461a7c from "@/app/api/track/archive/route";
import * as r_track_audit_4fb906 from "@/app/api/track/audit/route";
import * as r_track_customer_requests_id_e85ca0 from "@/lib/routes/track/customer-requests/[id]/route";
import * as r_track_customers_da38cb from "@/app/api/track/customers/route";
import * as r_track_customers_search_49bac8 from "@/app/api/track/customers/search/route";
import * as r_track_cycles_6359eb from "@/app/api/track/cycles/route";
import * as r_track_cycles_id_c159e1 from "@/lib/routes/track/cycles/[id]/route";
import * as r_track_cycles_id_complete_4f1153 from "@/lib/routes/track/cycles/[id]/complete/route";
import * as r_track_cycles_id_metrics_eb4a9e from "@/lib/routes/track/cycles/[id]/metrics/route";
import * as r_track_dashboard_widgets_id_63698f from "@/lib/routes/track/dashboard-widgets/[id]/route";
import * as r_track_dashboards_e551d3 from "@/app/api/track/dashboards/route";
import * as r_track_dashboards_id_6b9098 from "@/lib/routes/track/dashboards/[id]/route";
import * as r_track_dashboards_id_widgets_c1929a from "@/lib/routes/track/dashboards/[id]/widgets/route";
import * as r_track_drafts_48e5a5 from "@/app/api/track/drafts/route";
import * as r_track_email_replies_da855c from "@/app/api/track/email-replies/route";
import * as r_track_export_dc8f8c from "@/app/api/track/export/route";
import * as r_track_favorites_cba8f2 from "@/app/api/track/favorites/route";
import * as r_track_flows_44bf8b from "@/app/api/track/flows/route";
import * as r_track_github_rules_ae7f54 from "@/app/api/track/github/rules/route";
import * as r_track_initiative_updates_id_234a0f from "@/lib/routes/track/initiative-updates/[id]/route";
import * as r_track_initiative_updates_id_comments_73b1df from "@/lib/routes/track/initiative-updates/[id]/comments/route";
import * as r_track_initiatives_80c1b0 from "@/app/api/track/initiatives/route";
import * as r_track_initiatives_id_b1209e from "@/lib/routes/track/initiatives/[id]/route";
import * as r_track_initiatives_id_comments_9600dd from "@/lib/routes/track/initiatives/[id]/comments/route";
import * as r_track_initiatives_id_comments_commentId_669f8c from "@/lib/routes/track/initiatives/[id]/comments/[commentId]/route";
import * as r_track_initiatives_id_comments_commentId_reactions_407b25 from "@/lib/routes/track/initiatives/[id]/comments/[commentId]/reactions/route";
import * as r_track_initiatives_id_comments_commentId_resolve_d70129 from "@/lib/routes/track/initiatives/[id]/comments/[commentId]/resolve/route";
import * as r_track_initiatives_id_documents_004758 from "@/lib/routes/track/initiatives/[id]/documents/route";
import * as r_track_initiatives_id_documents_pageId_65deae from "@/lib/routes/track/initiatives/[id]/documents/[pageId]/route";
import * as r_track_initiatives_id_updates_b987a4 from "@/lib/routes/track/initiatives/[id]/updates/route";
import * as r_track_insights_2ad2f5 from "@/app/api/track/insights/route";
import * as r_track_integrations_5e00b3 from "@/app/api/track/integrations/route";
import * as r_track_integrations_linear_88c9f3 from "@/app/api/track/integrations/linear/route";
import * as r_track_integrations_msteams_152480 from "@/app/api/track/integrations/msteams/route";
import * as r_track_integrations_slack_asks_d2f41d from "@/app/api/track/integrations/slack/asks/route";
import * as r_track_integrations_slack_channels_3a7533 from "@/app/api/track/integrations/slack/channels/route";
import * as r_track_issues_58b997 from "@/app/api/track/issues/route";
import * as r_track_issues_id_bea1d8 from "@/lib/routes/track/issues/[id]/route";
import * as r_track_issues_id_activities_cdc5c8 from "@/lib/routes/track/issues/[id]/activities/route";
import * as r_track_issues_id_agent_b99b64 from "@/lib/routes/track/issues/[id]/agent/route";
import * as r_track_issues_id_ai_suggestions_31d705 from "@/lib/routes/track/issues/[id]/ai/suggestions/route";
import * as r_track_issues_id_ai_suggestions_sid_e34a49 from "@/lib/routes/track/issues/[id]/ai/suggestions/[sid]/route";
import * as r_track_issues_id_ai_summary_447e8f from "@/lib/routes/track/issues/[id]/ai/summary/route";
import * as r_track_issues_id_attachments_b105ae from "@/lib/routes/track/issues/[id]/attachments/route";
import * as r_track_issues_id_children_9e5b4d from "@/lib/routes/track/issues/[id]/children/route";
import * as r_track_issues_id_comments_20eea8 from "@/lib/routes/track/issues/[id]/comments/route";
import * as r_track_issues_id_comments_commentId_9a4d95 from "@/lib/routes/track/issues/[id]/comments/[commentId]/route";
import * as r_track_issues_id_comments_commentId_reactions_687c84 from "@/lib/routes/track/issues/[id]/comments/[commentId]/reactions/route";
import * as r_track_issues_id_comments_commentId_resolve_43a7cd from "@/lib/routes/track/issues/[id]/comments/[commentId]/resolve/route";
import * as r_track_issues_id_convert_to_project_d36039 from "@/lib/routes/track/issues/[id]/convert-to-project/route";
import * as r_track_issues_id_customer_requests_e56b2f from "@/lib/routes/track/issues/[id]/customer-requests/route";
import * as r_track_issues_id_customer_requests_reply_2bf90b from "@/lib/routes/track/issues/[id]/customer-requests/reply/route";
import * as r_track_issues_id_duplicate_of_99d6e8 from "@/lib/routes/track/issues/[id]/duplicate-of/route";
import * as r_track_issues_id_duplicates_30f0b7 from "@/lib/routes/track/issues/[id]/duplicates/route";
import * as r_track_issues_id_favorite_cff566 from "@/lib/routes/track/issues/[id]/favorite/route";
import * as r_track_issues_id_flow_runs_1327dc from "@/lib/routes/track/issues/[id]/flow-runs/route";
import * as r_track_issues_id_github_63187a from "@/lib/routes/track/issues/[id]/github/route";
import * as r_track_issues_id_insights_1b4adc from "@/lib/routes/track/issues/[id]/insights/route";
import * as r_track_issues_id_links_c9b0db from "@/lib/routes/track/issues/[id]/links/route";
import * as r_track_issues_id_move_c9b802 from "@/lib/routes/track/issues/[id]/move/route";
import * as r_track_issues_id_reactions_dfa5a1 from "@/lib/routes/track/issues/[id]/reactions/route";
import * as r_track_issues_id_relations_76637c from "@/lib/routes/track/issues/[id]/relations/route";
import * as r_track_issues_id_reminder_f8c364 from "@/lib/routes/track/issues/[id]/reminder/route";
import * as r_track_issues_id_snooze_4bc173 from "@/lib/routes/track/issues/[id]/snooze/route";
import * as r_track_issues_id_subscription_3416ae from "@/lib/routes/track/issues/[id]/subscription/route";
import * as r_track_issues_id_triage_2fc3b8 from "@/lib/routes/track/issues/[id]/triage/route";
import * as r_track_issues_branch_copy_a30bea from "@/app/api/track/issues/branch-copy/route";
import * as r_track_issues_bulk_dc1d08 from "@/app/api/track/issues/bulk/route";
import * as r_track_issues_description_history_2d7ba8 from "@/app/api/track/issues/description-history/route";
import * as r_track_issues_favorites_60c810 from "@/app/api/track/issues/favorites/route";
import * as r_track_issues_recent_44dbd6 from "@/app/api/track/issues/recent/route";
import * as r_track_labels_7c2978 from "@/app/api/track/labels/route";
import * as r_track_labels_id_6c329a from "@/lib/routes/track/labels/[id]/route";
import * as r_track_list_views_6a9fe7 from "@/app/api/track/list-views/route";
import * as r_track_live_4bc7b1 from "@/app/api/track/live/route";
import * as r_track_milestones_id_f51005 from "@/lib/routes/track/milestones/[id]/route";
import * as r_track_notify_prefs_908131 from "@/app/api/track/notify-prefs/route";
import * as r_track_offline_f06928 from "@/app/api/track/offline/route";
import * as r_track_plan_milestones_id_12f4f6 from "@/lib/routes/track/plan-milestones/[id]/route";
import * as r_track_plan_statuses_3e01d6 from "@/app/api/track/plan-statuses/route";
import * as r_track_plan_statuses_id_b0fc24 from "@/lib/routes/track/plan-statuses/[id]/route";
import * as r_track_plan_templates_d2a2fe from "@/app/api/track/plan-templates/route";
import * as r_track_plan_templates_id_97ce02 from "@/lib/routes/track/plan-templates/[id]/route";
import * as r_track_plan_updates_id_a7e304 from "@/lib/routes/track/plan-updates/[id]/route";
import * as r_track_plan_updates_id_comments_7f4711 from "@/lib/routes/track/plan-updates/[id]/comments/route";
import * as r_track_plans_c812f7 from "@/app/api/track/plans/route";
import * as r_track_plans_id_f37628 from "@/lib/routes/track/plans/[id]/route";
import * as r_track_plans_id_comments_f24dc3 from "@/lib/routes/track/plans/[id]/comments/route";
import * as r_track_plans_id_comments_commentId_6d7f97 from "@/lib/routes/track/plans/[id]/comments/[commentId]/route";
import * as r_track_plans_id_comments_commentId_reactions_77b7ae from "@/lib/routes/track/plans/[id]/comments/[commentId]/reactions/route";
import * as r_track_plans_id_comments_commentId_resolve_2b95da from "@/lib/routes/track/plans/[id]/comments/[commentId]/resolve/route";
import * as r_track_plans_id_dependencies_630174 from "@/lib/routes/track/plans/[id]/dependencies/route";
import * as r_track_plans_id_documents_fe43cf from "@/lib/routes/track/plans/[id]/documents/route";
import * as r_track_plans_id_documents_pageId_574a8e from "@/lib/routes/track/plans/[id]/documents/[pageId]/route";
import * as r_track_plans_id_follow_9d4061 from "@/lib/routes/track/plans/[id]/follow/route";
import * as r_track_plans_id_issues_17db28 from "@/lib/routes/track/plans/[id]/issues/route";
import * as r_track_plans_id_milestones_3f4006 from "@/lib/routes/track/plans/[id]/milestones/route";
import * as r_track_plans_id_slack_527b92 from "@/lib/routes/track/plans/[id]/slack/route";
import * as r_track_plans_id_updates_6e0202 from "@/lib/routes/track/plans/[id]/updates/route";
import * as r_track_preferences_3cd9bf from "@/app/api/track/preferences/route";
import * as r_track_projects_720e2f from "@/app/api/track/projects/route";
import * as r_track_projects_id_9ec354 from "@/lib/routes/track/projects/[id]/route";
import * as r_track_projects_id_access_0a7155 from "@/lib/routes/track/projects/[id]/access/route";
import * as r_track_projects_id_ai_issue_from_text_a50707 from "@/lib/routes/track/projects/[id]/ai/issue-from-text/route";
import * as r_track_projects_id_ai_summary_d4ee51 from "@/lib/routes/track/projects/[id]/ai/summary/route";
import * as r_track_projects_id_automation_2554ba from "@/lib/routes/track/projects/[id]/automation/route";
import * as r_track_projects_id_cycles_59db24 from "@/lib/routes/track/projects/[id]/cycles/route";
import * as r_track_projects_id_deleted_issues_1941f0 from "@/lib/routes/track/projects/[id]/deleted-issues/route";
import * as r_track_projects_id_documents_b01c31 from "@/lib/routes/track/projects/[id]/documents/route";
import * as r_track_projects_id_documents_pageId_3ad26e from "@/lib/routes/track/projects/[id]/documents/[pageId]/route";
import * as r_track_projects_id_email_intake_4b9d38 from "@/lib/routes/track/projects/[id]/email-intake/route";
import * as r_track_projects_id_issues_e7b7e3 from "@/lib/routes/track/projects/[id]/issues/route";
import * as r_track_projects_id_members_5de15b from "@/lib/routes/track/projects/[id]/members/route";
import * as r_track_projects_id_milestones_8a9aaf from "@/lib/routes/track/projects/[id]/milestones/route";
import * as r_track_projects_id_recurring_c88f06 from "@/lib/routes/track/projects/[id]/recurring/route";
import * as r_track_projects_id_statuses_149032 from "@/lib/routes/track/projects/[id]/statuses/route";
import * as r_track_projects_id_statuses_reorder_c6168e from "@/lib/routes/track/projects/[id]/statuses/reorder/route";
import * as r_track_projects_id_templates_56a0f3 from "@/lib/routes/track/projects/[id]/templates/route";
import * as r_track_projects_id_triage_7ff6e0 from "@/lib/routes/track/projects/[id]/triage/route";
import * as r_track_projects_id_triage_rules_99fd3e from "@/lib/routes/track/projects/[id]/triage-rules/route";
import * as r_track_projects_id_triage_settings_e4e24d from "@/lib/routes/track/projects/[id]/triage-settings/route";
import * as r_track_projects_id_views_f128b7 from "@/lib/routes/track/projects/[id]/views/route";
import * as r_track_recurring_id_d5fbb1 from "@/lib/routes/track/recurring/[id]/route";
import * as r_track_refs_a04903 from "@/app/api/track/refs/route";
import * as r_track_releases_0cb98a from "@/app/api/track/releases/route";
import * as r_track_releases_id_0c0550 from "@/lib/routes/track/releases/[id]/route";
import * as r_track_releases_id_issues_46b22d from "@/lib/routes/track/releases/[id]/issues/route";
import * as r_track_statuses_id_1711c3 from "@/lib/routes/track/statuses/[id]/route";
import * as r_track_templates_id_56404b from "@/lib/routes/track/templates/[id]/route";
import * as r_track_templates_id_submit_e802a3 from "@/lib/routes/track/templates/[id]/submit/route";
import * as r_track_triage_rules_id_722bed from "@/lib/routes/track/triage-rules/[id]/route";
import * as r_track_updates_03ec39 from "@/app/api/track/updates/route";
import * as r_track_view_channels_b3d132 from "@/app/api/track/view-channels/route";
import * as r_track_view_subscriptions_f6e1a8 from "@/app/api/track/view-subscriptions/route";
import * as r_track_views_id_f37821 from "@/lib/routes/track/views/[id]/route";
import * as r_track_views_id_default_dffdba from "@/lib/routes/track/views/[id]/default/route";
import * as r_track_views_id_favorite_a4ef1f from "@/lib/routes/track/views/[id]/favorite/route";
import * as r_track_views_favorites_c69866 from "@/app/api/track/views/favorites/route";

export const routes: Record<string, unknown> = {
  "/api/track/access": r_track_access_bb9223,
  "/api/track/agent-sessions/[id]": r_track_agent_sessions_id_26acd4,
  "/api/track/archive": r_track_archive_461a7c,
  "/api/track/audit": r_track_audit_4fb906,
  "/api/track/customer-requests/[id]": r_track_customer_requests_id_e85ca0,
  "/api/track/customers": r_track_customers_da38cb,
  "/api/track/customers/search": r_track_customers_search_49bac8,
  "/api/track/cycles": r_track_cycles_6359eb,
  "/api/track/cycles/[id]": r_track_cycles_id_c159e1,
  "/api/track/cycles/[id]/complete": r_track_cycles_id_complete_4f1153,
  "/api/track/cycles/[id]/metrics": r_track_cycles_id_metrics_eb4a9e,
  "/api/track/dashboard-widgets/[id]": r_track_dashboard_widgets_id_63698f,
  "/api/track/dashboards": r_track_dashboards_e551d3,
  "/api/track/dashboards/[id]": r_track_dashboards_id_6b9098,
  "/api/track/dashboards/[id]/widgets": r_track_dashboards_id_widgets_c1929a,
  "/api/track/drafts": r_track_drafts_48e5a5,
  "/api/track/email-replies": r_track_email_replies_da855c,
  "/api/track/export": r_track_export_dc8f8c,
  "/api/track/favorites": r_track_favorites_cba8f2,
  "/api/track/flows": r_track_flows_44bf8b,
  "/api/track/github/rules": r_track_github_rules_ae7f54,
  "/api/track/initiative-updates/[id]": r_track_initiative_updates_id_234a0f,
  "/api/track/initiative-updates/[id]/comments": r_track_initiative_updates_id_comments_73b1df,
  "/api/track/initiatives": r_track_initiatives_80c1b0,
  "/api/track/initiatives/[id]": r_track_initiatives_id_b1209e,
  "/api/track/initiatives/[id]/comments": r_track_initiatives_id_comments_9600dd,
  "/api/track/initiatives/[id]/comments/[commentId]": r_track_initiatives_id_comments_commentId_669f8c,
  "/api/track/initiatives/[id]/comments/[commentId]/reactions": r_track_initiatives_id_comments_commentId_reactions_407b25,
  "/api/track/initiatives/[id]/comments/[commentId]/resolve": r_track_initiatives_id_comments_commentId_resolve_d70129,
  "/api/track/initiatives/[id]/documents": r_track_initiatives_id_documents_004758,
  "/api/track/initiatives/[id]/documents/[pageId]": r_track_initiatives_id_documents_pageId_65deae,
  "/api/track/initiatives/[id]/updates": r_track_initiatives_id_updates_b987a4,
  "/api/track/insights": r_track_insights_2ad2f5,
  "/api/track/integrations": r_track_integrations_5e00b3,
  "/api/track/integrations/linear": r_track_integrations_linear_88c9f3,
  "/api/track/integrations/msteams": r_track_integrations_msteams_152480,
  "/api/track/integrations/slack/asks": r_track_integrations_slack_asks_d2f41d,
  "/api/track/integrations/slack/channels": r_track_integrations_slack_channels_3a7533,
  "/api/track/issues": r_track_issues_58b997,
  "/api/track/issues/[id]": r_track_issues_id_bea1d8,
  "/api/track/issues/[id]/activities": r_track_issues_id_activities_cdc5c8,
  "/api/track/issues/[id]/agent": r_track_issues_id_agent_b99b64,
  "/api/track/issues/[id]/ai/suggestions": r_track_issues_id_ai_suggestions_31d705,
  "/api/track/issues/[id]/ai/suggestions/[sid]": r_track_issues_id_ai_suggestions_sid_e34a49,
  "/api/track/issues/[id]/ai/summary": r_track_issues_id_ai_summary_447e8f,
  "/api/track/issues/[id]/attachments": r_track_issues_id_attachments_b105ae,
  "/api/track/issues/[id]/children": r_track_issues_id_children_9e5b4d,
  "/api/track/issues/[id]/comments": r_track_issues_id_comments_20eea8,
  "/api/track/issues/[id]/comments/[commentId]": r_track_issues_id_comments_commentId_9a4d95,
  "/api/track/issues/[id]/comments/[commentId]/reactions": r_track_issues_id_comments_commentId_reactions_687c84,
  "/api/track/issues/[id]/comments/[commentId]/resolve": r_track_issues_id_comments_commentId_resolve_43a7cd,
  "/api/track/issues/[id]/convert-to-project": r_track_issues_id_convert_to_project_d36039,
  "/api/track/issues/[id]/customer-requests": r_track_issues_id_customer_requests_e56b2f,
  "/api/track/issues/[id]/customer-requests/reply": r_track_issues_id_customer_requests_reply_2bf90b,
  "/api/track/issues/[id]/duplicate-of": r_track_issues_id_duplicate_of_99d6e8,
  "/api/track/issues/[id]/duplicates": r_track_issues_id_duplicates_30f0b7,
  "/api/track/issues/[id]/favorite": r_track_issues_id_favorite_cff566,
  "/api/track/issues/[id]/flow-runs": r_track_issues_id_flow_runs_1327dc,
  "/api/track/issues/[id]/github": r_track_issues_id_github_63187a,
  "/api/track/issues/[id]/insights": r_track_issues_id_insights_1b4adc,
  "/api/track/issues/[id]/links": r_track_issues_id_links_c9b0db,
  "/api/track/issues/[id]/move": r_track_issues_id_move_c9b802,
  "/api/track/issues/[id]/reactions": r_track_issues_id_reactions_dfa5a1,
  "/api/track/issues/[id]/relations": r_track_issues_id_relations_76637c,
  "/api/track/issues/[id]/reminder": r_track_issues_id_reminder_f8c364,
  "/api/track/issues/[id]/snooze": r_track_issues_id_snooze_4bc173,
  "/api/track/issues/[id]/subscription": r_track_issues_id_subscription_3416ae,
  "/api/track/issues/[id]/triage": r_track_issues_id_triage_2fc3b8,
  "/api/track/issues/branch-copy": r_track_issues_branch_copy_a30bea,
  "/api/track/issues/bulk": r_track_issues_bulk_dc1d08,
  "/api/track/issues/description-history": r_track_issues_description_history_2d7ba8,
  "/api/track/issues/favorites": r_track_issues_favorites_60c810,
  "/api/track/issues/recent": r_track_issues_recent_44dbd6,
  "/api/track/labels": r_track_labels_7c2978,
  "/api/track/labels/[id]": r_track_labels_id_6c329a,
  "/api/track/list-views": r_track_list_views_6a9fe7,
  "/api/track/live": r_track_live_4bc7b1,
  "/api/track/milestones/[id]": r_track_milestones_id_f51005,
  "/api/track/notify-prefs": r_track_notify_prefs_908131,
  "/api/track/offline": r_track_offline_f06928,
  "/api/track/plan-milestones/[id]": r_track_plan_milestones_id_12f4f6,
  "/api/track/plan-statuses": r_track_plan_statuses_3e01d6,
  "/api/track/plan-statuses/[id]": r_track_plan_statuses_id_b0fc24,
  "/api/track/plan-templates": r_track_plan_templates_d2a2fe,
  "/api/track/plan-templates/[id]": r_track_plan_templates_id_97ce02,
  "/api/track/plan-updates/[id]": r_track_plan_updates_id_a7e304,
  "/api/track/plan-updates/[id]/comments": r_track_plan_updates_id_comments_7f4711,
  "/api/track/plans": r_track_plans_c812f7,
  "/api/track/plans/[id]": r_track_plans_id_f37628,
  "/api/track/plans/[id]/comments": r_track_plans_id_comments_f24dc3,
  "/api/track/plans/[id]/comments/[commentId]": r_track_plans_id_comments_commentId_6d7f97,
  "/api/track/plans/[id]/comments/[commentId]/reactions": r_track_plans_id_comments_commentId_reactions_77b7ae,
  "/api/track/plans/[id]/comments/[commentId]/resolve": r_track_plans_id_comments_commentId_resolve_2b95da,
  "/api/track/plans/[id]/dependencies": r_track_plans_id_dependencies_630174,
  "/api/track/plans/[id]/documents": r_track_plans_id_documents_fe43cf,
  "/api/track/plans/[id]/documents/[pageId]": r_track_plans_id_documents_pageId_574a8e,
  "/api/track/plans/[id]/follow": r_track_plans_id_follow_9d4061,
  "/api/track/plans/[id]/issues": r_track_plans_id_issues_17db28,
  "/api/track/plans/[id]/milestones": r_track_plans_id_milestones_3f4006,
  "/api/track/plans/[id]/slack": r_track_plans_id_slack_527b92,
  "/api/track/plans/[id]/updates": r_track_plans_id_updates_6e0202,
  "/api/track/preferences": r_track_preferences_3cd9bf,
  "/api/track/projects": r_track_projects_720e2f,
  "/api/track/projects/[id]": r_track_projects_id_9ec354,
  "/api/track/projects/[id]/access": r_track_projects_id_access_0a7155,
  "/api/track/projects/[id]/ai/issue-from-text": r_track_projects_id_ai_issue_from_text_a50707,
  "/api/track/projects/[id]/ai/summary": r_track_projects_id_ai_summary_d4ee51,
  "/api/track/projects/[id]/automation": r_track_projects_id_automation_2554ba,
  "/api/track/projects/[id]/cycles": r_track_projects_id_cycles_59db24,
  "/api/track/projects/[id]/deleted-issues": r_track_projects_id_deleted_issues_1941f0,
  "/api/track/projects/[id]/documents": r_track_projects_id_documents_b01c31,
  "/api/track/projects/[id]/documents/[pageId]": r_track_projects_id_documents_pageId_3ad26e,
  "/api/track/projects/[id]/email-intake": r_track_projects_id_email_intake_4b9d38,
  "/api/track/projects/[id]/issues": r_track_projects_id_issues_e7b7e3,
  "/api/track/projects/[id]/members": r_track_projects_id_members_5de15b,
  "/api/track/projects/[id]/milestones": r_track_projects_id_milestones_8a9aaf,
  "/api/track/projects/[id]/recurring": r_track_projects_id_recurring_c88f06,
  "/api/track/projects/[id]/statuses": r_track_projects_id_statuses_149032,
  "/api/track/projects/[id]/statuses/reorder": r_track_projects_id_statuses_reorder_c6168e,
  "/api/track/projects/[id]/templates": r_track_projects_id_templates_56a0f3,
  "/api/track/projects/[id]/triage": r_track_projects_id_triage_7ff6e0,
  "/api/track/projects/[id]/triage-rules": r_track_projects_id_triage_rules_99fd3e,
  "/api/track/projects/[id]/triage-settings": r_track_projects_id_triage_settings_e4e24d,
  "/api/track/projects/[id]/views": r_track_projects_id_views_f128b7,
  "/api/track/recurring/[id]": r_track_recurring_id_d5fbb1,
  "/api/track/refs": r_track_refs_a04903,
  "/api/track/releases": r_track_releases_0cb98a,
  "/api/track/releases/[id]": r_track_releases_id_0c0550,
  "/api/track/releases/[id]/issues": r_track_releases_id_issues_46b22d,
  "/api/track/statuses/[id]": r_track_statuses_id_1711c3,
  "/api/track/templates/[id]": r_track_templates_id_56404b,
  "/api/track/templates/[id]/submit": r_track_templates_id_submit_e802a3,
  "/api/track/triage-rules/[id]": r_track_triage_rules_id_722bed,
  "/api/track/updates": r_track_updates_03ec39,
  "/api/track/view-channels": r_track_view_channels_b3d132,
  "/api/track/view-subscriptions": r_track_view_subscriptions_f6e1a8,
  "/api/track/views/[id]": r_track_views_id_f37821,
  "/api/track/views/[id]/default": r_track_views_id_default_dffdba,
  "/api/track/views/[id]/favorite": r_track_views_id_favorite_a4ef1f,
  "/api/track/views/favorites": r_track_views_favorites_c69866,
};
