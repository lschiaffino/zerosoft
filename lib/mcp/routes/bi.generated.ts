// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_bi_ask_660f4a from "@/app/api/bi/ask/route";
import * as r_bi_collections_77b667 from "@/app/api/bi/collections/route";
import * as r_bi_collections_id_7ee104 from "@/lib/routes/bi/collections/[id]/route";
import * as r_bi_compile_2dedde from "@/app/api/bi/compile/route";
import * as r_bi_dashboards_3a629f from "@/app/api/bi/dashboards/route";
import * as r_bi_dashboards_id_23312c from "@/lib/routes/bi/dashboards/[id]/route";
import * as r_bi_dashboards_id_cards_866ee0 from "@/lib/routes/bi/dashboards/[id]/cards/route";
import * as r_bi_dashboards_id_subscriptions_2fb226 from "@/lib/routes/bi/dashboards/[id]/subscriptions/route";
import * as r_bi_databases_113864 from "@/app/api/bi/databases/route";
import * as r_bi_databases_id_31e8fd from "@/lib/routes/bi/databases/[id]/route";
import * as r_bi_databases_id_sync_39e254 from "@/lib/routes/bi/databases/[id]/sync/route";
import * as r_bi_items_9ab92b from "@/app/api/bi/items/route";
import * as r_bi_query_036e4f from "@/app/api/bi/query/route";
import * as r_bi_questions_406096 from "@/app/api/bi/questions/route";
import * as r_bi_questions_id_5ca658 from "@/lib/routes/bi/questions/[id]/route";
import * as r_bi_questions_id_revisions_78efad from "@/lib/routes/bi/questions/[id]/revisions/route";
import * as r_bi_questions_id_run_27d7ad from "@/lib/routes/bi/questions/[id]/run/route";
import * as r_bi_schema_5aecbe from "@/app/api/bi/schema/route";
import * as r_bi_shares_11b328 from "@/app/api/bi/shares/route";
import * as r_bi_shares_id_27ba8a from "@/lib/routes/bi/shares/[id]/route";
import * as r_bi_subscriptions_id_ed5686 from "@/lib/routes/bi/subscriptions/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/bi/ask": r_bi_ask_660f4a,
  "/api/bi/collections": r_bi_collections_77b667,
  "/api/bi/collections/[id]": r_bi_collections_id_7ee104,
  "/api/bi/compile": r_bi_compile_2dedde,
  "/api/bi/dashboards": r_bi_dashboards_3a629f,
  "/api/bi/dashboards/[id]": r_bi_dashboards_id_23312c,
  "/api/bi/dashboards/[id]/cards": r_bi_dashboards_id_cards_866ee0,
  "/api/bi/dashboards/[id]/subscriptions": r_bi_dashboards_id_subscriptions_2fb226,
  "/api/bi/databases": r_bi_databases_113864,
  "/api/bi/databases/[id]": r_bi_databases_id_31e8fd,
  "/api/bi/databases/[id]/sync": r_bi_databases_id_sync_39e254,
  "/api/bi/items": r_bi_items_9ab92b,
  "/api/bi/query": r_bi_query_036e4f,
  "/api/bi/questions": r_bi_questions_406096,
  "/api/bi/questions/[id]": r_bi_questions_id_5ca658,
  "/api/bi/questions/[id]/revisions": r_bi_questions_id_revisions_78efad,
  "/api/bi/questions/[id]/run": r_bi_questions_id_run_27d7ad,
  "/api/bi/schema": r_bi_schema_5aecbe,
  "/api/bi/shares": r_bi_shares_11b328,
  "/api/bi/shares/[id]": r_bi_shares_id_27ba8a,
  "/api/bi/subscriptions/[id]": r_bi_subscriptions_id_ed5686,
};
