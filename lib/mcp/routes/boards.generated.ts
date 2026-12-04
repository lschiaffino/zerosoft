// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_boards_8bed7e from "@/app/api/boards/route";
import * as r_boards_id_29bcec from "@/lib/routes/boards/[id]/route";
import * as r_boards_id_access_6e7faf from "@/lib/routes/boards/[id]/access/route";
import * as r_boards_id_ai_37e195 from "@/lib/routes/boards/[id]/ai/route";
import * as r_boards_id_comments_13f6b7 from "@/lib/routes/boards/[id]/comments/route";
import * as r_boards_id_comments_threadId_862ef3 from "@/lib/routes/boards/[id]/comments/[threadId]/route";
import * as r_boards_id_comments_threadId_commentId_a3a850 from "@/lib/routes/boards/[id]/comments/[threadId]/[commentId]/route";
import * as r_boards_id_duplicate_6a35cf from "@/lib/routes/boards/[id]/duplicate/route";
import * as r_boards_id_embed_f03945 from "@/lib/routes/boards/[id]/embed/route";
import * as r_boards_id_files_e0d6dd from "@/lib/routes/boards/[id]/files/route";
import * as r_boards_id_files_fileId_967979 from "@/lib/routes/boards/[id]/files/[fileId]/route";
import * as r_boards_id_history_89ba6c from "@/lib/routes/boards/[id]/history/route";
import * as r_boards_id_history_snapshotId_bcc508 from "@/lib/routes/boards/[id]/history/[snapshotId]/route";
import * as r_boards_id_scene_b18ea2 from "@/lib/routes/boards/[id]/scene/route";
import * as r_boards_id_track_ddb857 from "@/lib/routes/boards/[id]/track/route";
import * as r_boards_id_trash_136805 from "@/lib/routes/boards/[id]/trash/route";
import * as r_boards_id_version_838fa6 from "@/lib/routes/boards/[id]/version/route";
import * as r_boards_id_workshop_dd5ae7 from "@/lib/routes/boards/[id]/workshop/route";
import * as r_boards_audit_4ed4b3 from "@/app/api/boards/audit/route";
import * as r_boards_folders_fa3279 from "@/app/api/boards/folders/route";
import * as r_boards_folders_folderId_52a27d from "@/lib/routes/boards/folders/[folderId]/route";
import * as r_boards_import_1b3798 from "@/app/api/boards/import/route";
import * as r_boards_library_99acf0 from "@/app/api/boards/library/route";

export const routes: Record<string, unknown> = {
  "/api/boards": r_boards_8bed7e,
  "/api/boards/[id]": r_boards_id_29bcec,
  "/api/boards/[id]/access": r_boards_id_access_6e7faf,
  "/api/boards/[id]/ai": r_boards_id_ai_37e195,
  "/api/boards/[id]/comments": r_boards_id_comments_13f6b7,
  "/api/boards/[id]/comments/[threadId]": r_boards_id_comments_threadId_862ef3,
  "/api/boards/[id]/comments/[threadId]/[commentId]": r_boards_id_comments_threadId_commentId_a3a850,
  "/api/boards/[id]/duplicate": r_boards_id_duplicate_6a35cf,
  "/api/boards/[id]/embed": r_boards_id_embed_f03945,
  "/api/boards/[id]/files": r_boards_id_files_e0d6dd,
  "/api/boards/[id]/files/[fileId]": r_boards_id_files_fileId_967979,
  "/api/boards/[id]/history": r_boards_id_history_89ba6c,
  "/api/boards/[id]/history/[snapshotId]": r_boards_id_history_snapshotId_bcc508,
  "/api/boards/[id]/scene": r_boards_id_scene_b18ea2,
  "/api/boards/[id]/track": r_boards_id_track_ddb857,
  "/api/boards/[id]/trash": r_boards_id_trash_136805,
  "/api/boards/[id]/version": r_boards_id_version_838fa6,
  "/api/boards/[id]/workshop": r_boards_id_workshop_dd5ae7,
  "/api/boards/audit": r_boards_audit_4ed4b3,
  "/api/boards/folders": r_boards_folders_fa3279,
  "/api/boards/folders/[folderId]": r_boards_folders_folderId_52a27d,
  "/api/boards/import": r_boards_import_1b3798,
  "/api/boards/library": r_boards_library_99acf0,
};
