// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_time_approvals_8f9f92 from "@/app/api/time/approvals/route";
import * as r_time_clients_b62981 from "@/app/api/time/clients/route";
import * as r_time_clients_id_4676cb from "@/lib/routes/time/clients/[id]/route";
import * as r_time_entries_fc37c2 from "@/app/api/time/entries/route";
import * as r_time_entries_id_524771 from "@/lib/routes/time/entries/[id]/route";
import * as r_time_projects_5c5d63 from "@/app/api/time/projects/route";
import * as r_time_projects_id_d4e221 from "@/lib/routes/time/projects/[id]/route";
import * as r_time_report_e1fd82 from "@/app/api/time/report/route";
import * as r_time_settings_89cee9 from "@/app/api/time/settings/route";
import * as r_time_tasks_97fa2c from "@/app/api/time/tasks/route";
import * as r_time_tasks_id_4cf241 from "@/lib/routes/time/tasks/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/time/approvals": r_time_approvals_8f9f92,
  "/api/time/clients": r_time_clients_b62981,
  "/api/time/clients/[id]": r_time_clients_id_4676cb,
  "/api/time/entries": r_time_entries_fc37c2,
  "/api/time/entries/[id]": r_time_entries_id_524771,
  "/api/time/projects": r_time_projects_5c5d63,
  "/api/time/projects/[id]": r_time_projects_id_d4e221,
  "/api/time/report": r_time_report_e1fd82,
  "/api/time/settings": r_time_settings_89cee9,
  "/api/time/tasks": r_time_tasks_97fa2c,
  "/api/time/tasks/[id]": r_time_tasks_id_4cf241,
};
