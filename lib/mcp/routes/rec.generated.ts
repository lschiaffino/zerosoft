// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_rec_folders_35ee1e from "@/app/api/rec/folders/route";
import * as r_rec_folders_id_dd9450 from "@/lib/routes/rec/folders/[id]/route";
import * as r_rec_settings_841942 from "@/app/api/rec/settings/route";
import * as r_rec_settings_logo_3c0860 from "@/app/api/rec/settings/logo/route";
import * as r_rec_spaces_ae1ed6 from "@/app/api/rec/spaces/route";
import * as r_rec_spaces_id_b51cb3 from "@/lib/routes/rec/spaces/[id]/route";
import * as r_rec_spaces_id_members_19cff1 from "@/lib/routes/rec/spaces/[id]/members/route";
import * as r_rec_trash_eb3d87 from "@/app/api/rec/trash/route";
import * as r_rec_videos_bb0e9b from "@/app/api/rec/videos/route";
import * as r_rec_videos_id_b08a91 from "@/lib/routes/rec/videos/[id]/route";
import * as r_rec_videos_id_analytics_148a07 from "@/lib/routes/rec/videos/[id]/analytics/route";
import * as r_rec_videos_id_asset_172dbe from "@/lib/routes/rec/videos/[id]/asset/route";
import * as r_rec_videos_id_complete_24c70b from "@/lib/routes/rec/videos/[id]/complete/route";
import * as r_rec_videos_id_derive_2ee3e0 from "@/lib/routes/rec/videos/[id]/derive/route";
import * as r_rec_videos_id_export_2b5bda from "@/lib/routes/rec/videos/[id]/export/route";
import * as r_rec_videos_id_file_be9c34 from "@/lib/routes/rec/videos/[id]/file/route";
import * as r_rec_videos_id_finalize_200106 from "@/app/api/rec/videos/[id]/finalize/route";
import * as r_rec_videos_id_later_492e13 from "@/lib/routes/rec/videos/[id]/later/route";
import * as r_rec_videos_id_parts_83726e from "@/lib/routes/rec/videos/[id]/parts/route";
import * as r_rec_videos_id_people_f69f47 from "@/lib/routes/rec/videos/[id]/people/route";
import * as r_rec_videos_id_recap_01fc01 from "@/lib/routes/rec/videos/[id]/recap/route";
import * as r_rec_videos_id_requests_00015c from "@/lib/routes/rec/videos/[id]/requests/route";
import * as r_rec_videos_id_requests_rid_9c049d from "@/lib/routes/rec/videos/[id]/requests/[rid]/route";
import * as r_rec_videos_id_transcribe_38df5d from "@/app/api/rec/videos/[id]/transcribe/route";

export const routes: Record<string, unknown> = {
  "/api/rec/folders": r_rec_folders_35ee1e,
  "/api/rec/folders/[id]": r_rec_folders_id_dd9450,
  "/api/rec/settings": r_rec_settings_841942,
  "/api/rec/settings/logo": r_rec_settings_logo_3c0860,
  "/api/rec/spaces": r_rec_spaces_ae1ed6,
  "/api/rec/spaces/[id]": r_rec_spaces_id_b51cb3,
  "/api/rec/spaces/[id]/members": r_rec_spaces_id_members_19cff1,
  "/api/rec/trash": r_rec_trash_eb3d87,
  "/api/rec/videos": r_rec_videos_bb0e9b,
  "/api/rec/videos/[id]": r_rec_videos_id_b08a91,
  "/api/rec/videos/[id]/analytics": r_rec_videos_id_analytics_148a07,
  "/api/rec/videos/[id]/asset": r_rec_videos_id_asset_172dbe,
  "/api/rec/videos/[id]/complete": r_rec_videos_id_complete_24c70b,
  "/api/rec/videos/[id]/derive": r_rec_videos_id_derive_2ee3e0,
  "/api/rec/videos/[id]/export": r_rec_videos_id_export_2b5bda,
  "/api/rec/videos/[id]/file": r_rec_videos_id_file_be9c34,
  "/api/rec/videos/[id]/finalize": r_rec_videos_id_finalize_200106,
  "/api/rec/videos/[id]/later": r_rec_videos_id_later_492e13,
  "/api/rec/videos/[id]/parts": r_rec_videos_id_parts_83726e,
  "/api/rec/videos/[id]/people": r_rec_videos_id_people_f69f47,
  "/api/rec/videos/[id]/recap": r_rec_videos_id_recap_01fc01,
  "/api/rec/videos/[id]/requests": r_rec_videos_id_requests_00015c,
  "/api/rec/videos/[id]/requests/[rid]": r_rec_videos_id_requests_rid_9c049d,
  "/api/rec/videos/[id]/transcribe": r_rec_videos_id_transcribe_38df5d,
};
