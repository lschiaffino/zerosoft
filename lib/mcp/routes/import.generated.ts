// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_import_jobs_b0c3d0 from "@/app/api/import/jobs/route";
import * as r_import_jobs_id_c46282 from "@/app/api/import/jobs/[id]/route";
import * as r_import_jobs_id_run_a41205 from "@/app/api/import/jobs/[id]/run/route";
import * as r_import_jobs_id_start_9a7590 from "@/app/api/import/jobs/[id]/start/route";

export const routes: Record<string, unknown> = {
  "/api/import/jobs": r_import_jobs_b0c3d0,
  "/api/import/jobs/[id]": r_import_jobs_id_c46282,
  "/api/import/jobs/[id]/run": r_import_jobs_id_run_a41205,
  "/api/import/jobs/[id]/start": r_import_jobs_id_start_9a7590,
};
