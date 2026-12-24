// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_crew_issues_b89f6f from "@/app/api/crew/issues/route";
import * as r_crew_prefs_29bd4b from "@/app/api/crew/prefs/route";
import * as r_crew_repos_682488 from "@/app/api/crew/repos/route";
import * as r_crew_spend_cb3252 from "@/app/api/crew/spend/route";
import * as r_crew_tasks_af4dda from "@/app/api/crew/tasks/route";
import * as r_crew_term_decd1e from "@/app/api/crew/term/route";
import * as r_crew_workspaces_419eb2 from "@/app/api/crew/workspaces/route";
import * as r_crew_workspaces_id_992329 from "@/lib/routes/crew/workspaces/[id]/route";
import * as r_crew_workspaces_id_diff_982e77 from "@/lib/routes/crew/workspaces/[id]/diff/route";
import * as r_crew_workspaces_id_pr_c572b5 from "@/lib/routes/crew/workspaces/[id]/pr/route";
import * as r_crew_workspaces_id_pr_feedback_180e3f from "@/lib/routes/crew/workspaces/[id]/pr-feedback/route";
import * as r_crew_workspaces_id_prompt_9bea04 from "@/lib/routes/crew/workspaces/[id]/prompt/route";

export const routes: Record<string, unknown> = {
  "/api/crew/issues": r_crew_issues_b89f6f,
  "/api/crew/prefs": r_crew_prefs_29bd4b,
  "/api/crew/repos": r_crew_repos_682488,
  "/api/crew/spend": r_crew_spend_cb3252,
  "/api/crew/tasks": r_crew_tasks_af4dda,
  "/api/crew/term": r_crew_term_decd1e,
  "/api/crew/workspaces": r_crew_workspaces_419eb2,
  "/api/crew/workspaces/[id]": r_crew_workspaces_id_992329,
  "/api/crew/workspaces/[id]/diff": r_crew_workspaces_id_diff_982e77,
  "/api/crew/workspaces/[id]/pr": r_crew_workspaces_id_pr_c572b5,
  "/api/crew/workspaces/[id]/pr-feedback": r_crew_workspaces_id_pr_feedback_180e3f,
  "/api/crew/workspaces/[id]/prompt": r_crew_workspaces_id_prompt_9bea04,
};
