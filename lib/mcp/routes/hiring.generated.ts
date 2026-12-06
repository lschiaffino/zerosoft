// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_hiring_applications_c1a123 from "@/app/api/hiring/applications/route";
import * as r_hiring_applications_id_11615a from "@/lib/routes/hiring/applications/[id]/route";
import * as r_hiring_applications_id_copy_819d2b from "@/lib/routes/hiring/applications/[id]/copy/route";
import * as r_hiring_applications_id_emails_57a6cb from "@/lib/routes/hiring/applications/[id]/emails/route";
import * as r_hiring_applications_id_evaluators_16dab2 from "@/lib/routes/hiring/applications/[id]/evaluators/route";
import * as r_hiring_applications_id_interviews_a8ff44 from "@/lib/routes/hiring/applications/[id]/interviews/route";
import * as r_hiring_applications_id_notes_48c362 from "@/lib/routes/hiring/applications/[id]/notes/route";
import * as r_hiring_applications_id_offers_df857c from "@/lib/routes/hiring/applications/[id]/offers/route";
import * as r_hiring_applications_id_scorecards_db0ae4 from "@/lib/routes/hiring/applications/[id]/scorecards/route";
import * as r_hiring_applications_bulk_3d926b from "@/app/api/hiring/applications/bulk/route";
import * as r_hiring_candidates_id_aefda0 from "@/lib/routes/hiring/candidates/[id]/route";
import * as r_hiring_candidates_id_ai_d6065e from "@/lib/routes/hiring/candidates/[id]/ai/route";
import * as r_hiring_candidates_id_merge_b1a0af from "@/lib/routes/hiring/candidates/[id]/merge/route";
import * as r_hiring_candidates_id_resume_539376 from "@/lib/routes/hiring/candidates/[id]/resume/route";
import * as r_hiring_docs_import_78e605 from "@/app/api/hiring/docs-import/route";
import * as r_hiring_evaluations_62e9a7 from "@/app/api/hiring/evaluations/route";
import * as r_hiring_export_a3dca7 from "@/app/api/hiring/export/route";
import * as r_hiring_jobs_cde092 from "@/app/api/hiring/jobs/route";
import * as r_hiring_jobs_id_94aa4e from "@/lib/routes/hiring/jobs/[id]/route";
import * as r_hiring_jobs_id_approval_576de5 from "@/lib/routes/hiring/jobs/[id]/approval/route";
import * as r_hiring_jobs_id_duplicate_995d3a from "@/lib/routes/hiring/jobs/[id]/duplicate/route";
import * as r_hiring_jobs_id_import_21f2a2 from "@/lib/routes/hiring/jobs/[id]/import/route";
import * as r_hiring_jobs_id_share_link_34f966 from "@/lib/routes/hiring/jobs/[id]/share-link/route";
import * as r_hiring_jobs_id_stages_4f3926 from "@/lib/routes/hiring/jobs/[id]/stages/route";
import * as r_hiring_jobs_id_team_bf53a5 from "@/lib/routes/hiring/jobs/[id]/team/route";
import * as r_hiring_offers_id_a8dfc8 from "@/lib/routes/hiring/offers/[id]/route";
import * as r_hiring_reports_70a17f from "@/app/api/hiring/reports/route";
import * as r_hiring_settings_20b9ef from "@/app/api/hiring/settings/route";
import * as r_hiring_templates_30477f from "@/app/api/hiring/templates/route";
import * as r_hiring_templates_id_ddbdd9 from "@/lib/routes/hiring/templates/[id]/route";
import * as r_hiring_trash_91f368 from "@/app/api/hiring/trash/route";

export const routes: Record<string, unknown> = {
  "/api/hiring/applications": r_hiring_applications_c1a123,
  "/api/hiring/applications/[id]": r_hiring_applications_id_11615a,
  "/api/hiring/applications/[id]/copy": r_hiring_applications_id_copy_819d2b,
  "/api/hiring/applications/[id]/emails": r_hiring_applications_id_emails_57a6cb,
  "/api/hiring/applications/[id]/evaluators": r_hiring_applications_id_evaluators_16dab2,
  "/api/hiring/applications/[id]/interviews": r_hiring_applications_id_interviews_a8ff44,
  "/api/hiring/applications/[id]/notes": r_hiring_applications_id_notes_48c362,
  "/api/hiring/applications/[id]/offers": r_hiring_applications_id_offers_df857c,
  "/api/hiring/applications/[id]/scorecards": r_hiring_applications_id_scorecards_db0ae4,
  "/api/hiring/applications/bulk": r_hiring_applications_bulk_3d926b,
  "/api/hiring/candidates/[id]": r_hiring_candidates_id_aefda0,
  "/api/hiring/candidates/[id]/ai": r_hiring_candidates_id_ai_d6065e,
  "/api/hiring/candidates/[id]/merge": r_hiring_candidates_id_merge_b1a0af,
  "/api/hiring/candidates/[id]/resume": r_hiring_candidates_id_resume_539376,
  "/api/hiring/docs-import": r_hiring_docs_import_78e605,
  "/api/hiring/evaluations": r_hiring_evaluations_62e9a7,
  "/api/hiring/export": r_hiring_export_a3dca7,
  "/api/hiring/jobs": r_hiring_jobs_cde092,
  "/api/hiring/jobs/[id]": r_hiring_jobs_id_94aa4e,
  "/api/hiring/jobs/[id]/approval": r_hiring_jobs_id_approval_576de5,
  "/api/hiring/jobs/[id]/duplicate": r_hiring_jobs_id_duplicate_995d3a,
  "/api/hiring/jobs/[id]/import": r_hiring_jobs_id_import_21f2a2,
  "/api/hiring/jobs/[id]/share-link": r_hiring_jobs_id_share_link_34f966,
  "/api/hiring/jobs/[id]/stages": r_hiring_jobs_id_stages_4f3926,
  "/api/hiring/jobs/[id]/team": r_hiring_jobs_id_team_bf53a5,
  "/api/hiring/offers/[id]": r_hiring_offers_id_a8dfc8,
  "/api/hiring/reports": r_hiring_reports_70a17f,
  "/api/hiring/settings": r_hiring_settings_20b9ef,
  "/api/hiring/templates": r_hiring_templates_30477f,
  "/api/hiring/templates/[id]": r_hiring_templates_id_ddbdd9,
  "/api/hiring/trash": r_hiring_trash_91f368,
};
