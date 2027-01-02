// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_crew_groups_5d35f6 from "@/app/api/crew/groups/route";
import * as r_crew_groups_pr_5124ea from "@/app/api/crew/groups/pr/route";
import * as r_crew_issues_b89f6f from "@/app/api/crew/issues/route";
import * as r_crew_plan_ecfe5e from "@/app/api/crew/plan/route";
import * as r_crew_prefs_29bd4b from "@/app/api/crew/prefs/route";
import * as r_crew_repos_682488 from "@/app/api/crew/repos/route";
import * as r_crew_spend_cb3252 from "@/app/api/crew/spend/route";
import * as r_crew_tasks_af4dda from "@/app/api/crew/tasks/route";

export const routes: Record<string, unknown> = {
  "/api/crew/groups": r_crew_groups_5d35f6,
  "/api/crew/groups/pr": r_crew_groups_pr_5124ea,
  "/api/crew/issues": r_crew_issues_b89f6f,
  "/api/crew/plan": r_crew_plan_ecfe5e,
  "/api/crew/prefs": r_crew_prefs_29bd4b,
  "/api/crew/repos": r_crew_repos_682488,
  "/api/crew/spend": r_crew_spend_cb3252,
  "/api/crew/tasks": r_crew_tasks_af4dda,
};
