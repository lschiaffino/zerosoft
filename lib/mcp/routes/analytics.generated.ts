// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_analytics_actions_67c78f from "@/app/api/analytics/actions/route";
import * as r_analytics_actions_id_7b6dd3 from "@/lib/routes/analytics/actions/[id]/route";
import * as r_analytics_alerts_12d756 from "@/app/api/analytics/alerts/route";
import * as r_analytics_alerts_id_6847c1 from "@/lib/routes/analytics/alerts/[id]/route";
import * as r_analytics_annotations_efc4db from "@/app/api/analytics/annotations/route";
import * as r_analytics_annotations_id_3037be from "@/lib/routes/analytics/annotations/[id]/route";
import * as r_analytics_cohorts_62933b from "@/app/api/analytics/cohorts/route";
import * as r_analytics_cohorts_id_148b5b from "@/lib/routes/analytics/cohorts/[id]/route";
import * as r_analytics_cohorts_id_members_849c44 from "@/lib/routes/analytics/cohorts/[id]/members/route";
import * as r_analytics_correlation_e7aef9 from "@/app/api/analytics/correlation/route";
import * as r_analytics_dashboards_71e5da from "@/app/api/analytics/dashboards/route";
import * as r_analytics_dashboards_id_683f14 from "@/lib/routes/analytics/dashboards/[id]/route";
import * as r_analytics_definitions_bd7084 from "@/app/api/analytics/definitions/route";
import * as r_analytics_errors_7110fb from "@/app/api/analytics/errors/route";
import * as r_analytics_errors_ref_e608d4 from "@/lib/routes/analytics/errors/[ref]/route";
import * as r_analytics_events_e5718d from "@/app/api/analytics/events/route";
import * as r_analytics_experiments_4de7df from "@/app/api/analytics/experiments/route";
import * as r_analytics_experiments_id_26d47b from "@/lib/routes/analytics/experiments/[id]/route";
import * as r_analytics_export_0a02f6 from "@/app/api/analytics/export/route";
import * as r_analytics_flags_de9231 from "@/app/api/analytics/flags/route";
import * as r_analytics_flags_id_37a632 from "@/lib/routes/analytics/flags/[id]/route";
import * as r_analytics_heatmaps_75d44f from "@/app/api/analytics/heatmaps/route";
import * as r_analytics_heatmaps_frame_4dbf31 from "@/app/api/analytics/heatmaps/frame/route";
import * as r_analytics_insights_c0a13d from "@/app/api/analytics/insights/route";
import * as r_analytics_insights_id_744a52 from "@/lib/routes/analytics/insights/[id]/route";
import * as r_analytics_llm_355b16 from "@/app/api/analytics/llm/route";
import * as r_analytics_llm_generations_b5b59a from "@/app/api/analytics/llm/generations/route";
import * as r_analytics_persons_196b2d from "@/app/api/analytics/persons/route";
import * as r_analytics_persons_id_c44870 from "@/lib/routes/analytics/persons/[id]/route";
import * as r_analytics_projects_de31a2 from "@/app/api/analytics/projects/route";
import * as r_analytics_projects_id_157178 from "@/lib/routes/analytics/projects/[id]/route";
import * as r_analytics_projects_id_trash_91bf0f from "@/lib/routes/analytics/projects/[id]/trash/route";
import * as r_analytics_properties_7d05ab from "@/app/api/analytics/properties/route";
import * as r_analytics_query_54a6c0 from "@/app/api/analytics/query/route";
import * as r_analytics_replay_85ff2d from "@/app/api/analytics/replay/route";
import * as r_analytics_replay_id_b4d6af from "@/lib/routes/analytics/replay/[id]/route";
import * as r_analytics_replay_sessions_88fc2d from "@/app/api/analytics/replay/sessions/route";
import * as r_analytics_shares_fa0088 from "@/app/api/analytics/shares/route";
import * as r_analytics_shares_id_283999 from "@/lib/routes/analytics/shares/[id]/route";
import * as r_analytics_subscriptions_a18a00 from "@/app/api/analytics/subscriptions/route";
import * as r_analytics_subscriptions_id_f09f3d from "@/lib/routes/analytics/subscriptions/[id]/route";
import * as r_analytics_surveys_1be9f0 from "@/app/api/analytics/surveys/route";
import * as r_analytics_surveys_id_1861a5 from "@/lib/routes/analytics/surveys/[id]/route";
import * as r_analytics_surveys_id_export_2c38e2 from "@/lib/routes/analytics/surveys/[id]/export/route";
import * as r_analytics_surveys_id_results_ca24ff from "@/lib/routes/analytics/surveys/[id]/results/route";
import * as r_analytics_web_live_959e47 from "@/app/api/analytics/web-live/route";
import * as r_analytics_web_vitals_585c58 from "@/app/api/analytics/web-vitals/route";

export const routes: Record<string, unknown> = {
  "/api/analytics/actions": r_analytics_actions_67c78f,
  "/api/analytics/actions/[id]": r_analytics_actions_id_7b6dd3,
  "/api/analytics/alerts": r_analytics_alerts_12d756,
  "/api/analytics/alerts/[id]": r_analytics_alerts_id_6847c1,
  "/api/analytics/annotations": r_analytics_annotations_efc4db,
  "/api/analytics/annotations/[id]": r_analytics_annotations_id_3037be,
  "/api/analytics/cohorts": r_analytics_cohorts_62933b,
  "/api/analytics/cohorts/[id]": r_analytics_cohorts_id_148b5b,
  "/api/analytics/cohorts/[id]/members": r_analytics_cohorts_id_members_849c44,
  "/api/analytics/correlation": r_analytics_correlation_e7aef9,
  "/api/analytics/dashboards": r_analytics_dashboards_71e5da,
  "/api/analytics/dashboards/[id]": r_analytics_dashboards_id_683f14,
  "/api/analytics/definitions": r_analytics_definitions_bd7084,
  "/api/analytics/errors": r_analytics_errors_7110fb,
  "/api/analytics/errors/[ref]": r_analytics_errors_ref_e608d4,
  "/api/analytics/events": r_analytics_events_e5718d,
  "/api/analytics/experiments": r_analytics_experiments_4de7df,
  "/api/analytics/experiments/[id]": r_analytics_experiments_id_26d47b,
  "/api/analytics/export": r_analytics_export_0a02f6,
  "/api/analytics/flags": r_analytics_flags_de9231,
  "/api/analytics/flags/[id]": r_analytics_flags_id_37a632,
  "/api/analytics/heatmaps": r_analytics_heatmaps_75d44f,
  "/api/analytics/heatmaps/frame": r_analytics_heatmaps_frame_4dbf31,
  "/api/analytics/insights": r_analytics_insights_c0a13d,
  "/api/analytics/insights/[id]": r_analytics_insights_id_744a52,
  "/api/analytics/llm": r_analytics_llm_355b16,
  "/api/analytics/llm/generations": r_analytics_llm_generations_b5b59a,
  "/api/analytics/persons": r_analytics_persons_196b2d,
  "/api/analytics/persons/[id]": r_analytics_persons_id_c44870,
  "/api/analytics/projects": r_analytics_projects_de31a2,
  "/api/analytics/projects/[id]": r_analytics_projects_id_157178,
  "/api/analytics/projects/[id]/trash": r_analytics_projects_id_trash_91bf0f,
  "/api/analytics/properties": r_analytics_properties_7d05ab,
  "/api/analytics/query": r_analytics_query_54a6c0,
  "/api/analytics/replay": r_analytics_replay_85ff2d,
  "/api/analytics/replay/[id]": r_analytics_replay_id_b4d6af,
  "/api/analytics/replay/sessions": r_analytics_replay_sessions_88fc2d,
  "/api/analytics/shares": r_analytics_shares_fa0088,
  "/api/analytics/shares/[id]": r_analytics_shares_id_283999,
  "/api/analytics/subscriptions": r_analytics_subscriptions_a18a00,
  "/api/analytics/subscriptions/[id]": r_analytics_subscriptions_id_f09f3d,
  "/api/analytics/surveys": r_analytics_surveys_1be9f0,
  "/api/analytics/surveys/[id]": r_analytics_surveys_id_1861a5,
  "/api/analytics/surveys/[id]/export": r_analytics_surveys_id_export_2c38e2,
  "/api/analytics/surveys/[id]/results": r_analytics_surveys_id_results_ca24ff,
  "/api/analytics/web-live": r_analytics_web_live_959e47,
  "/api/analytics/web-vitals": r_analytics_web_vitals_585c58,
};
