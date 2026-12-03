// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_teams_256917 from "@/app/api/teams/route";
import * as r_teams_apps_featured_a7b5f2 from "@/app/api/teams/apps/featured/route";
import * as r_teams_groups_6aa234 from "@/app/api/teams/groups/route";
import * as r_teams_groups_id_78e2d0 from "@/lib/routes/teams/groups/[id]/route";
import * as r_teams_invites_a2d16c from "@/app/api/teams/invites/route";
import * as r_teams_members_ddd2b8 from "@/app/api/teams/members/route";
import * as r_teams_members_userId_6c48c3 from "@/lib/routes/teams/members/[userId]/route";
import * as r_teams_permission_sets_c15dc8 from "@/app/api/teams/permission-sets/route";
import * as r_teams_workspace_8f9a24 from "@/app/api/teams/workspace/route";
import * as r_teams_workspace_logo_d1da22 from "@/app/api/teams/workspace/logo/route";

export const routes: Record<string, unknown> = {
  "/api/teams": r_teams_256917,
  "/api/teams/apps/featured": r_teams_apps_featured_a7b5f2,
  "/api/teams/groups": r_teams_groups_6aa234,
  "/api/teams/groups/[id]": r_teams_groups_id_78e2d0,
  "/api/teams/invites": r_teams_invites_a2d16c,
  "/api/teams/members": r_teams_members_ddd2b8,
  "/api/teams/members/[userId]": r_teams_members_userId_6c48c3,
  "/api/teams/permission-sets": r_teams_permission_sets_c15dc8,
  "/api/teams/workspace": r_teams_workspace_8f9a24,
  "/api/teams/workspace/logo": r_teams_workspace_logo_d1da22,
};
