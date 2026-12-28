// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_links_a01579 from "@/app/api/links/route";
import * as r_links_id_9a004f from "@/lib/routes/links/[id]/route";
import * as r_links_id_analytics_ce313e from "@/lib/routes/links/[id]/analytics/route";
import * as r_links_id_clicks_e91a46 from "@/lib/routes/links/[id]/clicks/route";
import * as r_links_id_comments_35adc6 from "@/lib/routes/links/[id]/comments/route";
import * as r_links_id_comments_commentId_0908cf from "@/lib/routes/links/[id]/comments/[commentId]/route";
import * as r_links_id_duplicate_116edb from "@/lib/routes/links/[id]/duplicate/route";
import * as r_links_id_export_csv_023b48 from "@/lib/routes/links/[id]/export.csv/route";
import * as r_links_id_qr_0ab6e4 from "@/lib/routes/links/[id]/qr/route";
import * as r_links_ai_17d968 from "@/app/api/links/ai/route";
import * as r_links_analytics_70ac7d from "@/app/api/links/analytics/route";
import * as r_links_analytics_export_csv_9f2662 from "@/app/api/links/analytics/export.csv/route";
import * as r_links_batch_719f0d from "@/app/api/links/batch/route";
import * as r_links_bio_f5cde6 from "@/app/api/links/bio/route";
import * as r_links_bulk_0cce00 from "@/app/api/links/bulk/route";
import * as r_links_check_slug_513bfc from "@/app/api/links/check-slug/route";
import * as r_links_domains_3a57b9 from "@/app/api/links/domains/route";
import * as r_links_domains_id_a2f67b from "@/lib/routes/links/domains/[id]/route";
import * as r_links_domains_id_verify_c031b9 from "@/lib/routes/links/domains/[id]/verify/route";
import * as r_links_events_0ffb80 from "@/app/api/links/events/route";
import * as r_links_export_d963a7 from "@/app/api/links/export/route";
import * as r_links_folders_7b7076 from "@/app/api/links/folders/route";
import * as r_links_folders_id_c8739b from "@/lib/routes/links/folders/[id]/route";
import * as r_links_integrations_1ed5de from "@/app/api/links/integrations/route";
import * as r_links_publishable_key_e1dfa3 from "@/app/api/links/publishable-key/route";
import * as r_links_qr_templates_ebb3d2 from "@/app/api/links/qr-templates/route";
import * as r_links_qr_templates_id_9d77da from "@/lib/routes/links/qr-templates/[id]/route";
import * as r_links_shares_66d5f2 from "@/app/api/links/shares/route";
import * as r_links_shares_id_7d88d7 from "@/lib/routes/links/shares/[id]/route";
import * as r_links_utm_templates_4aac37 from "@/app/api/links/utm-templates/route";
import * as r_links_utm_templates_id_5c6825 from "@/lib/routes/links/utm-templates/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/links": r_links_a01579,
  "/api/links/[id]": r_links_id_9a004f,
  "/api/links/[id]/analytics": r_links_id_analytics_ce313e,
  "/api/links/[id]/clicks": r_links_id_clicks_e91a46,
  "/api/links/[id]/comments": r_links_id_comments_35adc6,
  "/api/links/[id]/comments/[commentId]": r_links_id_comments_commentId_0908cf,
  "/api/links/[id]/duplicate": r_links_id_duplicate_116edb,
  "/api/links/[id]/export.csv": r_links_id_export_csv_023b48,
  "/api/links/[id]/qr": r_links_id_qr_0ab6e4,
  "/api/links/ai": r_links_ai_17d968,
  "/api/links/analytics": r_links_analytics_70ac7d,
  "/api/links/analytics/export.csv": r_links_analytics_export_csv_9f2662,
  "/api/links/batch": r_links_batch_719f0d,
  "/api/links/bio": r_links_bio_f5cde6,
  "/api/links/bulk": r_links_bulk_0cce00,
  "/api/links/check-slug": r_links_check_slug_513bfc,
  "/api/links/domains": r_links_domains_3a57b9,
  "/api/links/domains/[id]": r_links_domains_id_a2f67b,
  "/api/links/domains/[id]/verify": r_links_domains_id_verify_c031b9,
  "/api/links/events": r_links_events_0ffb80,
  "/api/links/export": r_links_export_d963a7,
  "/api/links/folders": r_links_folders_7b7076,
  "/api/links/folders/[id]": r_links_folders_id_c8739b,
  "/api/links/integrations": r_links_integrations_1ed5de,
  "/api/links/publishable-key": r_links_publishable_key_e1dfa3,
  "/api/links/qr-templates": r_links_qr_templates_ebb3d2,
  "/api/links/qr-templates/[id]": r_links_qr_templates_id_9d77da,
  "/api/links/shares": r_links_shares_66d5f2,
  "/api/links/shares/[id]": r_links_shares_id_7d88d7,
  "/api/links/utm-templates": r_links_utm_templates_4aac37,
  "/api/links/utm-templates/[id]": r_links_utm_templates_id_5c6825,
};
