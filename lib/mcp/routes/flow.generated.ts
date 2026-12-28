// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_flow_ai_build_bd585f from "@/app/api/flow/ai/build/route";
import * as r_flow_credentials_592bae from "@/app/api/flow/credentials/route";
import * as r_flow_flows_322f36 from "@/app/api/flow/flows/route";
import * as r_flow_flows_id_685d46 from "@/lib/routes/flow/flows/[id]/route";
import * as r_flow_flows_id_held_d48714 from "@/lib/routes/flow/flows/[id]/held/route";
import * as r_flow_flows_id_pins_affa3d from "@/lib/routes/flow/flows/[id]/pins/route";
import * as r_flow_flows_id_run_1a53fd from "@/app/api/flow/flows/[id]/run/route";
import * as r_flow_flows_id_runs_bac3c3 from "@/lib/routes/flow/flows/[id]/runs/route";
import * as r_flow_flows_id_test_step_840ffa from "@/app/api/flow/flows/[id]/test-step/route";
import * as r_flow_flows_id_versions_b6f0a8 from "@/lib/routes/flow/flows/[id]/versions/route";
import * as r_flow_flows_id_versions_versionId_43dfbb from "@/lib/routes/flow/flows/[id]/versions/[versionId]/route";
import * as r_flow_folders_ef63f7 from "@/app/api/flow/folders/route";
import * as r_flow_folders_id_772f21 from "@/lib/routes/flow/folders/[id]/route";
import * as r_flow_runs_82d34f from "@/app/api/flow/runs/route";
import * as r_flow_runs_id_ec12db from "@/lib/routes/flow/runs/[id]/route";
import * as r_flow_runs_id_cancel_30a15f from "@/lib/routes/flow/runs/[id]/cancel/route";
import * as r_flow_runs_id_chat_b90fa4 from "@/app/api/flow/runs/[id]/chat/route";
import * as r_flow_runs_id_explain_19e5f8 from "@/app/api/flow/runs/[id]/explain/route";
import * as r_flow_runs_id_replay_4daf87 from "@/app/api/flow/runs/[id]/replay/route";
import * as r_flow_runs_id_rerun_893a2d from "@/app/api/flow/runs/[id]/rerun/route";
import * as r_flow_runs_export_5dd96e from "@/app/api/flow/runs/export/route";
import * as r_flow_settings_223a45 from "@/app/api/flow/settings/route";
import * as r_flow_stats_388c85 from "@/app/api/flow/stats/route";
import * as r_flow_tables_a468f6 from "@/app/api/flow/tables/route";
import * as r_flow_tables_id_df3d13 from "@/lib/routes/flow/tables/[id]/route";
import * as r_flow_tables_id_rows_e08eb6 from "@/lib/routes/flow/tables/[id]/rows/route";
import * as r_flow_tables_id_rows_rowId_4311cf from "@/lib/routes/flow/tables/[id]/rows/[rowId]/route";
import * as r_flow_variables_1b8845 from "@/app/api/flow/variables/route";
import * as r_flow_variables_id_875455 from "@/lib/routes/flow/variables/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/flow/ai/build": r_flow_ai_build_bd585f,
  "/api/flow/credentials": r_flow_credentials_592bae,
  "/api/flow/flows": r_flow_flows_322f36,
  "/api/flow/flows/[id]": r_flow_flows_id_685d46,
  "/api/flow/flows/[id]/held": r_flow_flows_id_held_d48714,
  "/api/flow/flows/[id]/pins": r_flow_flows_id_pins_affa3d,
  "/api/flow/flows/[id]/run": r_flow_flows_id_run_1a53fd,
  "/api/flow/flows/[id]/runs": r_flow_flows_id_runs_bac3c3,
  "/api/flow/flows/[id]/test-step": r_flow_flows_id_test_step_840ffa,
  "/api/flow/flows/[id]/versions": r_flow_flows_id_versions_b6f0a8,
  "/api/flow/flows/[id]/versions/[versionId]": r_flow_flows_id_versions_versionId_43dfbb,
  "/api/flow/folders": r_flow_folders_ef63f7,
  "/api/flow/folders/[id]": r_flow_folders_id_772f21,
  "/api/flow/runs": r_flow_runs_82d34f,
  "/api/flow/runs/[id]": r_flow_runs_id_ec12db,
  "/api/flow/runs/[id]/cancel": r_flow_runs_id_cancel_30a15f,
  "/api/flow/runs/[id]/chat": r_flow_runs_id_chat_b90fa4,
  "/api/flow/runs/[id]/explain": r_flow_runs_id_explain_19e5f8,
  "/api/flow/runs/[id]/replay": r_flow_runs_id_replay_4daf87,
  "/api/flow/runs/[id]/rerun": r_flow_runs_id_rerun_893a2d,
  "/api/flow/runs/export": r_flow_runs_export_5dd96e,
  "/api/flow/settings": r_flow_settings_223a45,
  "/api/flow/stats": r_flow_stats_388c85,
  "/api/flow/tables": r_flow_tables_a468f6,
  "/api/flow/tables/[id]": r_flow_tables_id_df3d13,
  "/api/flow/tables/[id]/rows": r_flow_tables_id_rows_e08eb6,
  "/api/flow/tables/[id]/rows/[rowId]": r_flow_tables_id_rows_rowId_4311cf,
  "/api/flow/variables": r_flow_variables_1b8845,
  "/api/flow/variables/[id]": r_flow_variables_id_875455,
};
