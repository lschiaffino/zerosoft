// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_sign_docs_a1d650 from "@/app/api/sign/docs/route";
import * as r_sign_envelopes_5f58d6 from "@/app/api/sign/envelopes/route";
import * as r_sign_envelopes_id_d6d6a7 from "@/lib/routes/sign/envelopes/[id]/route";
import * as r_sign_envelopes_id_actions_cf234b from "@/lib/routes/sign/envelopes/[id]/actions/route";
import * as r_sign_envelopes_id_document_2aba91 from "@/lib/routes/sign/envelopes/[id]/document/route";
import * as r_sign_envelopes_id_fields_5c0cef from "@/lib/routes/sign/envelopes/[id]/fields/route";
import * as r_sign_envelopes_id_recipients_367275 from "@/lib/routes/sign/envelopes/[id]/recipients/route";
import * as r_sign_integrations_hiring_offer_606988 from "@/app/api/sign/integrations/hiring-offer/route";
import * as r_sign_templates_2cee35 from "@/app/api/sign/templates/route";
import * as r_sign_templates_id_ad6481 from "@/lib/routes/sign/templates/[id]/route";
import * as r_sign_templates_id_document_4cc08d from "@/lib/routes/sign/templates/[id]/document/route";
import * as r_sign_templates_id_use_a843f0 from "@/lib/routes/sign/templates/[id]/use/route";

export const routes: Record<string, unknown> = {
  "/api/sign/docs": r_sign_docs_a1d650,
  "/api/sign/envelopes": r_sign_envelopes_5f58d6,
  "/api/sign/envelopes/[id]": r_sign_envelopes_id_d6d6a7,
  "/api/sign/envelopes/[id]/actions": r_sign_envelopes_id_actions_cf234b,
  "/api/sign/envelopes/[id]/document": r_sign_envelopes_id_document_2aba91,
  "/api/sign/envelopes/[id]/fields": r_sign_envelopes_id_fields_5c0cef,
  "/api/sign/envelopes/[id]/recipients": r_sign_envelopes_id_recipients_367275,
  "/api/sign/integrations/hiring-offer": r_sign_integrations_hiring_offer_606988,
  "/api/sign/templates": r_sign_templates_2cee35,
  "/api/sign/templates/[id]": r_sign_templates_id_ad6481,
  "/api/sign/templates/[id]/document": r_sign_templates_id_document_4cc08d,
  "/api/sign/templates/[id]/use": r_sign_templates_id_use_a843f0,
};
