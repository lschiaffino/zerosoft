// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_notes_8819f6 from "@/app/api/notes/route";
import * as r_notes_id_b0708c from "@/lib/routes/notes/[id]/route";
import * as r_notes_id_access_ce0439 from "@/lib/routes/notes/[id]/access/route";
import * as r_notes_id_export_183d7b from "@/lib/routes/notes/[id]/export/route";
import * as r_notes_id_file_text_178c3a from "@/lib/routes/notes/[id]/file-text/route";
import * as r_notes_id_files_10f266 from "@/lib/routes/notes/[id]/files/route";
import * as r_notes_id_files_blockId_d852d0 from "@/lib/routes/notes/[id]/files/[blockId]/route";
import * as r_notes_id_lock_970005 from "@/lib/routes/notes/[id]/lock/route";
import * as r_notes_id_reminder_26b6ea from "@/lib/routes/notes/[id]/reminder/route";
import * as r_notes_id_shares_1a02f5 from "@/lib/routes/notes/[id]/shares/route";
import * as r_notes_id_tasks_63ef2d from "@/lib/routes/notes/[id]/tasks/route";
import * as r_notes_id_track_983a76 from "@/lib/routes/notes/[id]/track/route";
import * as r_notes_id_transcribe_c15e15 from "@/lib/routes/notes/[id]/transcribe/route";
import * as r_notes_id_versions_4d909e from "@/lib/routes/notes/[id]/versions/route";
import * as r_notes_id_versions_versionId_cf5f5f from "@/lib/routes/notes/[id]/versions/[versionId]/route";
import * as r_notes_id_versions_versionId_restore_08d4aa from "@/lib/routes/notes/[id]/versions/[versionId]/restore/route";
import * as r_notes_admin_929e76 from "@/app/api/notes/admin/route";
import * as r_notes_ai_630b6b from "@/app/api/notes/ai/route";
import * as r_notes_ask_723424 from "@/app/api/notes/ask/route";
import * as r_notes_bulk_02747e from "@/app/api/notes/bulk/route";
import * as r_notes_clip_e2e541 from "@/app/api/notes/clip/route";
import * as r_notes_email_address_fbea75 from "@/app/api/notes/email-address/route";
import * as r_notes_events_293436 from "@/app/api/notes/events/route";
import * as r_notes_export_6bafa1 from "@/app/api/notes/export/route";
import * as r_notes_import_0f28ec from "@/app/api/notes/import/route";
import * as r_notes_notebooks_d61874 from "@/app/api/notes/notebooks/route";
import * as r_notes_notebooks_id_cb6161 from "@/lib/routes/notes/notebooks/[id]/route";
import * as r_notes_notebooks_id_shares_a6a346 from "@/lib/routes/notes/notebooks/[id]/shares/route";
import * as r_notes_prefs_f60ecb from "@/app/api/notes/prefs/route";
import * as r_notes_searches_2af48e from "@/app/api/notes/searches/route";
import * as r_notes_searches_id_cec3a8 from "@/lib/routes/notes/searches/[id]/route";
import * as r_notes_semantic_a2d54d from "@/app/api/notes/semantic/route";
import * as r_notes_stacks_c38f91 from "@/app/api/notes/stacks/route";
import * as r_notes_sync_1e0cc6 from "@/app/api/notes/sync/route";
import * as r_notes_tags_c2f336 from "@/app/api/notes/tags/route";
import * as r_notes_tasks_959e2b from "@/app/api/notes/tasks/route";
import * as r_notes_templates_570072 from "@/app/api/notes/templates/route";
import * as r_notes_templates_id_852670 from "@/lib/routes/notes/templates/[id]/route";
import * as r_notes_trash_7b76d6 from "@/app/api/notes/trash/route";

export const routes: Record<string, unknown> = {
  "/api/notes": r_notes_8819f6,
  "/api/notes/[id]": r_notes_id_b0708c,
  "/api/notes/[id]/access": r_notes_id_access_ce0439,
  "/api/notes/[id]/export": r_notes_id_export_183d7b,
  "/api/notes/[id]/file-text": r_notes_id_file_text_178c3a,
  "/api/notes/[id]/files": r_notes_id_files_10f266,
  "/api/notes/[id]/files/[blockId]": r_notes_id_files_blockId_d852d0,
  "/api/notes/[id]/lock": r_notes_id_lock_970005,
  "/api/notes/[id]/reminder": r_notes_id_reminder_26b6ea,
  "/api/notes/[id]/shares": r_notes_id_shares_1a02f5,
  "/api/notes/[id]/tasks": r_notes_id_tasks_63ef2d,
  "/api/notes/[id]/track": r_notes_id_track_983a76,
  "/api/notes/[id]/transcribe": r_notes_id_transcribe_c15e15,
  "/api/notes/[id]/versions": r_notes_id_versions_4d909e,
  "/api/notes/[id]/versions/[versionId]": r_notes_id_versions_versionId_cf5f5f,
  "/api/notes/[id]/versions/[versionId]/restore": r_notes_id_versions_versionId_restore_08d4aa,
  "/api/notes/admin": r_notes_admin_929e76,
  "/api/notes/ai": r_notes_ai_630b6b,
  "/api/notes/ask": r_notes_ask_723424,
  "/api/notes/bulk": r_notes_bulk_02747e,
  "/api/notes/clip": r_notes_clip_e2e541,
  "/api/notes/email-address": r_notes_email_address_fbea75,
  "/api/notes/events": r_notes_events_293436,
  "/api/notes/export": r_notes_export_6bafa1,
  "/api/notes/import": r_notes_import_0f28ec,
  "/api/notes/notebooks": r_notes_notebooks_d61874,
  "/api/notes/notebooks/[id]": r_notes_notebooks_id_cb6161,
  "/api/notes/notebooks/[id]/shares": r_notes_notebooks_id_shares_a6a346,
  "/api/notes/prefs": r_notes_prefs_f60ecb,
  "/api/notes/searches": r_notes_searches_2af48e,
  "/api/notes/searches/[id]": r_notes_searches_id_cec3a8,
  "/api/notes/semantic": r_notes_semantic_a2d54d,
  "/api/notes/stacks": r_notes_stacks_c38f91,
  "/api/notes/sync": r_notes_sync_1e0cc6,
  "/api/notes/tags": r_notes_tags_c2f336,
  "/api/notes/tasks": r_notes_tasks_959e2b,
  "/api/notes/templates": r_notes_templates_570072,
  "/api/notes/templates/[id]": r_notes_templates_id_852670,
  "/api/notes/trash": r_notes_trash_7b76d6,
};
