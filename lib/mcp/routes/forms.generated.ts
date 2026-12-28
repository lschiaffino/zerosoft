// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_forms_ad99de from "@/app/api/forms/route";
import * as r_forms_id_2d7cef from "@/lib/routes/forms/[id]/route";
import * as r_forms_id_duplicate_965feb from "@/lib/routes/forms/[id]/duplicate/route";
import * as r_forms_id_export_4e4af7 from "@/lib/routes/forms/[id]/export/route";
import * as r_forms_id_responses_4aaeb2 from "@/lib/routes/forms/[id]/responses/route";
import * as r_forms_id_responses_rid_9f7a33 from "@/lib/routes/forms/[id]/responses/[rid]/route";
import * as r_forms_id_summary_f493f1 from "@/lib/routes/forms/[id]/summary/route";
import * as r_forms_id_trash_abbd26 from "@/lib/routes/forms/[id]/trash/route";
import * as r_forms_files_fileId_8e7372 from "@/lib/routes/forms/files/[fileId]/route";
import * as r_forms_people_8ca3a3 from "@/app/api/forms/people/route";
import * as r_forms_settings_2ad538 from "@/app/api/forms/settings/route";

export const routes: Record<string, unknown> = {
  "/api/forms": r_forms_ad99de,
  "/api/forms/[id]": r_forms_id_2d7cef,
  "/api/forms/[id]/duplicate": r_forms_id_duplicate_965feb,
  "/api/forms/[id]/export": r_forms_id_export_4e4af7,
  "/api/forms/[id]/responses": r_forms_id_responses_4aaeb2,
  "/api/forms/[id]/responses/[rid]": r_forms_id_responses_rid_9f7a33,
  "/api/forms/[id]/summary": r_forms_id_summary_f493f1,
  "/api/forms/[id]/trash": r_forms_id_trash_abbd26,
  "/api/forms/files/[fileId]": r_forms_files_fileId_8e7372,
  "/api/forms/people": r_forms_people_8ca3a3,
  "/api/forms/settings": r_forms_settings_2ad538,
};
