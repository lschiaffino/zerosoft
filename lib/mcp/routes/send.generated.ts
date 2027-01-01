// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_send_docs_0c86c0 from "@/app/api/send/docs/route";
import * as r_send_documents_aadb61 from "@/app/api/send/documents/route";
import * as r_send_documents_id_639265 from "@/lib/routes/send/documents/[id]/route";
import * as r_send_documents_id_analytics_5ac480 from "@/lib/routes/send/documents/[id]/analytics/route";
import * as r_send_documents_id_export_aef404 from "@/lib/routes/send/documents/[id]/export/route";
import * as r_send_documents_id_links_a74c60 from "@/lib/routes/send/documents/[id]/links/route";
import * as r_send_documents_id_live_e040cb from "@/lib/routes/send/documents/[id]/live/route";
import * as r_send_links_id_c60246 from "@/lib/routes/send/links/[id]/route";
import * as r_send_settings_a7c9ba from "@/app/api/send/settings/route";
import * as r_send_settings_contact_dbec12 from "@/app/api/send/settings/contact/route";
import * as r_send_spaces_336348 from "@/app/api/send/spaces/route";
import * as r_send_spaces_id_d5be93 from "@/lib/routes/send/spaces/[id]/route";
import * as r_send_spaces_id_analytics_4c6912 from "@/lib/routes/send/spaces/[id]/analytics/route";
import * as r_send_spaces_id_links_665af5 from "@/lib/routes/send/spaces/[id]/links/route";

export const routes: Record<string, unknown> = {
  "/api/send/docs": r_send_docs_0c86c0,
  "/api/send/documents": r_send_documents_aadb61,
  "/api/send/documents/[id]": r_send_documents_id_639265,
  "/api/send/documents/[id]/analytics": r_send_documents_id_analytics_5ac480,
  "/api/send/documents/[id]/export": r_send_documents_id_export_aef404,
  "/api/send/documents/[id]/links": r_send_documents_id_links_a74c60,
  "/api/send/documents/[id]/live": r_send_documents_id_live_e040cb,
  "/api/send/links/[id]": r_send_links_id_c60246,
  "/api/send/settings": r_send_settings_a7c9ba,
  "/api/send/settings/contact": r_send_settings_contact_dbec12,
  "/api/send/spaces": r_send_spaces_336348,
  "/api/send/spaces/[id]": r_send_spaces_id_d5be93,
  "/api/send/spaces/[id]/analytics": r_send_spaces_id_analytics_4c6912,
  "/api/send/spaces/[id]/links": r_send_spaces_id_links_665af5,
};
