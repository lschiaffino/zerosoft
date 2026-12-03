// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_docs_ai_e50a92 from "@/app/api/docs/ai/route";
import * as r_docs_ask_8f9946 from "@/app/api/docs/ask/route";
import * as r_docs_audit_499a35 from "@/app/api/docs/audit/route";
import * as r_docs_databases_0c673f from "@/app/api/docs/databases/route";
import * as r_docs_databases_pageId_blockId_e6a3e3 from "@/lib/routes/docs/databases/[pageId]/[blockId]/route";
import * as r_docs_databases_pageId_blockId_run_c87b23 from "@/app/api/docs/databases/[pageId]/[blockId]/run/route";
import * as r_docs_databases_pageId_blockId_runs_0ee740 from "@/lib/routes/docs/databases/[pageId]/[blockId]/runs/route";
import * as r_docs_export_e7818c from "@/app/api/docs/export/route";
import * as r_docs_favorites_200896 from "@/app/api/docs/favorites/route";
import * as r_docs_files_pageId_blockId_f62a6a from "@/lib/routes/docs/files/[pageId]/[blockId]/route";
import * as r_docs_meetings_731c0a from "@/app/api/docs/meetings/route";
import * as r_docs_meetings_id_b6d738 from "@/lib/routes/docs/meetings/[id]/route";
import * as r_docs_meetings_id_audio_a03dae from "@/app/api/docs/meetings/[id]/audio/route";
import * as r_docs_meetings_id_summary_ce749b from "@/app/api/docs/meetings/[id]/summary/route";
import * as r_docs_meetings_id_tasks_084011 from "@/lib/routes/docs/meetings/[id]/tasks/route";
import * as r_docs_members_01f444 from "@/app/api/docs/members/route";
import * as r_docs_notion_e364fb from "@/app/api/docs/notion/route";
import * as r_docs_notion_sync_115e2d from "@/app/api/docs/notion/sync/route";
import * as r_docs_pages_ffd553 from "@/app/api/docs/pages/route";
import * as r_docs_pages_id_52ef1b from "@/lib/routes/docs/pages/[id]/route";
import * as r_docs_pages_id_append_152602 from "@/lib/routes/docs/pages/[id]/append/route";
import * as r_docs_pages_id_autofill_e42ac0 from "@/app/api/docs/pages/[id]/autofill/route";
import * as r_docs_pages_id_comments_699027 from "@/lib/routes/docs/pages/[id]/comments/route";
import * as r_docs_pages_id_comments_commentId_718644 from "@/lib/routes/docs/pages/[id]/comments/[commentId]/route";
import * as r_docs_pages_id_duplicate_c8b8c7 from "@/lib/routes/docs/pages/[id]/duplicate/route";
import * as r_docs_pages_id_export_ff7b6f from "@/lib/routes/docs/pages/[id]/export/route";
import * as r_docs_pages_id_files_a470f4 from "@/lib/routes/docs/pages/[id]/files/route";
import * as r_docs_pages_id_import_611fae from "@/lib/routes/docs/pages/[id]/import/route";
import * as r_docs_pages_id_live_aca010 from "@/lib/routes/docs/pages/[id]/live/route";
import * as r_docs_pages_id_mentions_22026c from "@/lib/routes/docs/pages/[id]/mentions/route";
import * as r_docs_pages_id_site_dfbba9 from "@/lib/routes/docs/pages/[id]/site/route";
import * as r_docs_pages_id_verify_1501ec from "@/lib/routes/docs/pages/[id]/verify/route";
import * as r_docs_pages_id_versions_68089e from "@/lib/routes/docs/pages/[id]/versions/route";
import * as r_docs_pages_id_versions_versionId_a60d83 from "@/lib/routes/docs/pages/[id]/versions/[versionId]/route";
import * as r_docs_pages_id_versions_versionId_restore_304740 from "@/lib/routes/docs/pages/[id]/versions/[versionId]/restore/route";
import * as r_docs_pages_id_views_a82471 from "@/lib/routes/docs/pages/[id]/views/route";
import * as r_docs_search_76c27c from "@/app/api/docs/search/route";
import * as r_docs_settings_e976a1 from "@/app/api/docs/settings/route";
import * as r_docs_site_3feadf from "@/app/api/docs/site/route";
import * as r_docs_site_domain_1bbae1 from "@/app/api/docs/site/domain/route";
import * as r_docs_sync_id_9b36f7 from "@/app/api/docs/sync/[id]/route";
import * as r_docs_synced_id_0f79e9 from "@/lib/routes/docs/synced/[id]/route";
import * as r_docs_teamspaces_2b9b45 from "@/app/api/docs/teamspaces/route";
import * as r_docs_teamspaces_id_f3b0c3 from "@/lib/routes/docs/teamspaces/[id]/route";
import * as r_docs_teamspaces_id_members_938aaa from "@/lib/routes/docs/teamspaces/[id]/members/route";
import * as r_docs_templates_bd197f from "@/app/api/docs/templates/route";
import * as r_docs_unfurl_8c41f7 from "@/app/api/docs/unfurl/route";

export const routes: Record<string, unknown> = {
  "/api/docs/ai": r_docs_ai_e50a92,
  "/api/docs/ask": r_docs_ask_8f9946,
  "/api/docs/audit": r_docs_audit_499a35,
  "/api/docs/databases": r_docs_databases_0c673f,
  "/api/docs/databases/[pageId]/[blockId]": r_docs_databases_pageId_blockId_e6a3e3,
  "/api/docs/databases/[pageId]/[blockId]/run": r_docs_databases_pageId_blockId_run_c87b23,
  "/api/docs/databases/[pageId]/[blockId]/runs": r_docs_databases_pageId_blockId_runs_0ee740,
  "/api/docs/export": r_docs_export_e7818c,
  "/api/docs/favorites": r_docs_favorites_200896,
  "/api/docs/files/[pageId]/[blockId]": r_docs_files_pageId_blockId_f62a6a,
  "/api/docs/meetings": r_docs_meetings_731c0a,
  "/api/docs/meetings/[id]": r_docs_meetings_id_b6d738,
  "/api/docs/meetings/[id]/audio": r_docs_meetings_id_audio_a03dae,
  "/api/docs/meetings/[id]/summary": r_docs_meetings_id_summary_ce749b,
  "/api/docs/meetings/[id]/tasks": r_docs_meetings_id_tasks_084011,
  "/api/docs/members": r_docs_members_01f444,
  "/api/docs/notion": r_docs_notion_e364fb,
  "/api/docs/notion/sync": r_docs_notion_sync_115e2d,
  "/api/docs/pages": r_docs_pages_ffd553,
  "/api/docs/pages/[id]": r_docs_pages_id_52ef1b,
  "/api/docs/pages/[id]/append": r_docs_pages_id_append_152602,
  "/api/docs/pages/[id]/autofill": r_docs_pages_id_autofill_e42ac0,
  "/api/docs/pages/[id]/comments": r_docs_pages_id_comments_699027,
  "/api/docs/pages/[id]/comments/[commentId]": r_docs_pages_id_comments_commentId_718644,
  "/api/docs/pages/[id]/duplicate": r_docs_pages_id_duplicate_c8b8c7,
  "/api/docs/pages/[id]/export": r_docs_pages_id_export_ff7b6f,
  "/api/docs/pages/[id]/files": r_docs_pages_id_files_a470f4,
  "/api/docs/pages/[id]/import": r_docs_pages_id_import_611fae,
  "/api/docs/pages/[id]/live": r_docs_pages_id_live_aca010,
  "/api/docs/pages/[id]/mentions": r_docs_pages_id_mentions_22026c,
  "/api/docs/pages/[id]/site": r_docs_pages_id_site_dfbba9,
  "/api/docs/pages/[id]/verify": r_docs_pages_id_verify_1501ec,
  "/api/docs/pages/[id]/versions": r_docs_pages_id_versions_68089e,
  "/api/docs/pages/[id]/versions/[versionId]": r_docs_pages_id_versions_versionId_a60d83,
  "/api/docs/pages/[id]/versions/[versionId]/restore": r_docs_pages_id_versions_versionId_restore_304740,
  "/api/docs/pages/[id]/views": r_docs_pages_id_views_a82471,
  "/api/docs/search": r_docs_search_76c27c,
  "/api/docs/settings": r_docs_settings_e976a1,
  "/api/docs/site": r_docs_site_3feadf,
  "/api/docs/site/domain": r_docs_site_domain_1bbae1,
  "/api/docs/sync/[id]": r_docs_sync_id_9b36f7,
  "/api/docs/synced/[id]": r_docs_synced_id_0f79e9,
  "/api/docs/teamspaces": r_docs_teamspaces_2b9b45,
  "/api/docs/teamspaces/[id]": r_docs_teamspaces_id_f3b0c3,
  "/api/docs/teamspaces/[id]/members": r_docs_teamspaces_id_members_938aaa,
  "/api/docs/templates": r_docs_templates_bd197f,
  "/api/docs/unfurl": r_docs_unfurl_8c41f7,
};
