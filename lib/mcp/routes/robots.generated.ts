// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_robots_3f1bbc from "@/app/api/robots/route";
import * as r_robots_id_c41fc8 from "@/lib/routes/robots/[id]/route";
import * as r_robots_id_bulk_0334cb from "@/lib/routes/robots/[id]/bulk/route";
import * as r_robots_id_export_ed22a8 from "@/lib/routes/robots/[id]/export/route";
import * as r_robots_id_recording_cf8236 from "@/lib/routes/robots/[id]/recording/route";
import * as r_robots_id_rows_995b63 from "@/lib/routes/robots/[id]/rows/route";
import * as r_robots_id_runs_032ed6 from "@/lib/routes/robots/[id]/runs/route";
import * as r_robots_id_session_d32105 from "@/lib/routes/robots/[id]/session/route";
import * as r_robots_id_takeover_c13d95 from "@/lib/routes/robots/[id]/takeover/route";
import * as r_robots_ai_build_5826ff from "@/app/api/robots/ai/build/route";
import * as r_robots_ai_steps_90aa6c from "@/app/api/robots/ai/steps/route";
import * as r_robots_batches_id_e44098 from "@/lib/routes/robots/batches/[id]/route";
import * as r_robots_recorder_extension_6ff3bc from "@/app/api/robots/recorder-extension/route";
import * as r_robots_recordings_id_ac3e48 from "@/lib/routes/robots/recordings/[id]/route";
import * as r_robots_run_id_6754ae from "@/app/api/robots/run/[id]/route";
import * as r_robots_runs_id_840990 from "@/lib/routes/robots/runs/[id]/route";
import * as r_robots_runs_id_approve_5a7019 from "@/lib/routes/robots/runs/[id]/approve/route";
import * as r_robots_runs_id_fix_a5e8d0 from "@/lib/routes/robots/runs/[id]/fix/route";
import * as r_robots_runs_id_login_site_4695a4 from "@/lib/routes/robots/runs/[id]/login-site/route";
import * as r_robots_settings_333a42 from "@/app/api/robots/settings/route";

export const routes: Record<string, unknown> = {
  "/api/robots": r_robots_3f1bbc,
  "/api/robots/[id]": r_robots_id_c41fc8,
  "/api/robots/[id]/bulk": r_robots_id_bulk_0334cb,
  "/api/robots/[id]/export": r_robots_id_export_ed22a8,
  "/api/robots/[id]/recording": r_robots_id_recording_cf8236,
  "/api/robots/[id]/rows": r_robots_id_rows_995b63,
  "/api/robots/[id]/runs": r_robots_id_runs_032ed6,
  "/api/robots/[id]/session": r_robots_id_session_d32105,
  "/api/robots/[id]/takeover": r_robots_id_takeover_c13d95,
  "/api/robots/ai/build": r_robots_ai_build_5826ff,
  "/api/robots/ai/steps": r_robots_ai_steps_90aa6c,
  "/api/robots/batches/[id]": r_robots_batches_id_e44098,
  "/api/robots/recorder-extension": r_robots_recorder_extension_6ff3bc,
  "/api/robots/recordings/[id]": r_robots_recordings_id_ac3e48,
  "/api/robots/run/[id]": r_robots_run_id_6754ae,
  "/api/robots/runs/[id]": r_robots_runs_id_840990,
  "/api/robots/runs/[id]/approve": r_robots_runs_id_approve_5a7019,
  "/api/robots/runs/[id]/fix": r_robots_runs_id_fix_a5e8d0,
  "/api/robots/runs/[id]/login-site": r_robots_runs_id_login_site_4695a4,
  "/api/robots/settings": r_robots_settings_333a42,
};
