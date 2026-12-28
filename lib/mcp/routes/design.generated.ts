// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_design_ai_98135e from "@/app/api/design/ai/route";
import * as r_design_board_a6b73b from "@/app/api/design/board/route";
import * as r_design_brand_bd2d90 from "@/app/api/design/brand/route";
import * as r_design_designs_5a8360 from "@/app/api/design/designs/route";
import * as r_design_designs_id_92bba5 from "@/lib/routes/design/designs/[id]/route";
import * as r_design_designs_id_comments_88efbf from "@/lib/routes/design/designs/[id]/comments/route";
import * as r_design_designs_id_comments_cid_eefd00 from "@/lib/routes/design/designs/[id]/comments/[cid]/route";
import * as r_design_designs_id_duplicate_712636 from "@/lib/routes/design/designs/[id]/duplicate/route";
import * as r_design_designs_id_presence_8b533b from "@/lib/routes/design/designs/[id]/presence/route";
import * as r_design_designs_id_share_1b2696 from "@/lib/routes/design/designs/[id]/share/route";
import * as r_design_designs_id_template_22a278 from "@/lib/routes/design/designs/[id]/template/route";
import * as r_design_files_b907f1 from "@/app/api/design/files/route";
import * as r_design_files_id_d8ceca from "@/lib/routes/design/files/[id]/route";
import * as r_design_folders_cfcf63 from "@/app/api/design/folders/route";
import * as r_design_folders_id_acfa9a from "@/lib/routes/design/folders/[id]/route";
import * as r_design_people_704386 from "@/app/api/design/people/route";
import * as r_design_templates_ea9dc8 from "@/app/api/design/templates/route";

export const routes: Record<string, unknown> = {
  "/api/design/ai": r_design_ai_98135e,
  "/api/design/board": r_design_board_a6b73b,
  "/api/design/brand": r_design_brand_bd2d90,
  "/api/design/designs": r_design_designs_5a8360,
  "/api/design/designs/[id]": r_design_designs_id_92bba5,
  "/api/design/designs/[id]/comments": r_design_designs_id_comments_88efbf,
  "/api/design/designs/[id]/comments/[cid]": r_design_designs_id_comments_cid_eefd00,
  "/api/design/designs/[id]/duplicate": r_design_designs_id_duplicate_712636,
  "/api/design/designs/[id]/presence": r_design_designs_id_presence_8b533b,
  "/api/design/designs/[id]/share": r_design_designs_id_share_1b2696,
  "/api/design/designs/[id]/template": r_design_designs_id_template_22a278,
  "/api/design/files": r_design_files_b907f1,
  "/api/design/files/[id]": r_design_files_id_d8ceca,
  "/api/design/folders": r_design_folders_cfcf63,
  "/api/design/folders/[id]": r_design_folders_id_acfa9a,
  "/api/design/people": r_design_people_704386,
  "/api/design/templates": r_design_templates_ea9dc8,
};
