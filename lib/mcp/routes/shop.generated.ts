// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_shop_abandoned_id_513c82 from "@/lib/routes/shop/abandoned/[id]/route";
import * as r_shop_analytics_2e78e8 from "@/app/api/shop/analytics/route";
import * as r_shop_collections_210e36 from "@/app/api/shop/collections/route";
import * as r_shop_collections_id_a834bd from "@/lib/routes/shop/collections/[id]/route";
import * as r_shop_customers_8685d9 from "@/app/api/shop/customers/route";
import * as r_shop_customers_id_e1af12 from "@/lib/routes/shop/customers/[id]/route";
import * as r_shop_discounts_65cf23 from "@/app/api/shop/discounts/route";
import * as r_shop_discounts_id_6316f6 from "@/lib/routes/shop/discounts/[id]/route";
import * as r_shop_drafts_2d67bb from "@/app/api/shop/drafts/route";
import * as r_shop_images_04c14f from "@/app/api/shop/images/route";
import * as r_shop_inventory_170cfc from "@/app/api/shop/inventory/route";
import * as r_shop_inventory_history_2be2e8 from "@/app/api/shop/inventory/history/route";
import * as r_shop_locations_8497c1 from "@/app/api/shop/locations/route";
import * as r_shop_locations_id_62e258 from "@/lib/routes/shop/locations/[id]/route";
import * as r_shop_orders_821e03 from "@/app/api/shop/orders/route";
import * as r_shop_orders_id_71ce9c from "@/lib/routes/shop/orders/[id]/route";
import * as r_shop_orders_id_cancel_2f1b95 from "@/lib/routes/shop/orders/[id]/cancel/route";
import * as r_shop_orders_id_draft_88d141 from "@/lib/routes/shop/orders/[id]/draft/route";
import * as r_shop_orders_id_fulfill_b74be3 from "@/lib/routes/shop/orders/[id]/fulfill/route";
import * as r_shop_orders_id_invoice_294032 from "@/lib/routes/shop/orders/[id]/invoice/route";
import * as r_shop_orders_id_mark_paid_c96edf from "@/lib/routes/shop/orders/[id]/mark-paid/route";
import * as r_shop_orders_id_notes_cbea3a from "@/lib/routes/shop/orders/[id]/notes/route";
import * as r_shop_orders_id_refund_f6bdaf from "@/lib/routes/shop/orders/[id]/refund/route";
import * as r_shop_orders_id_returns_52340c from "@/lib/routes/shop/orders/[id]/returns/route";
import * as r_shop_pages_182c7e from "@/app/api/shop/pages/route";
import * as r_shop_pages_id_2d9dc3 from "@/lib/routes/shop/pages/[id]/route";
import * as r_shop_payments_c45462 from "@/app/api/shop/payments/route";
import * as r_shop_products_37fd45 from "@/app/api/shop/products/route";
import * as r_shop_products_id_e19c65 from "@/lib/routes/shop/products/[id]/route";
import * as r_shop_products_bulk_fe9e24 from "@/app/api/shop/products/bulk/route";
import * as r_shop_products_export_efdf35 from "@/app/api/shop/products/export/route";
import * as r_shop_products_import_5d098d from "@/app/api/shop/products/import/route";
import * as r_shop_purchase_orders_3fe7db from "@/app/api/shop/purchase-orders/route";
import * as r_shop_purchase_orders_id_0e1be3 from "@/lib/routes/shop/purchase-orders/[id]/route";
import * as r_shop_reports_export_192102 from "@/app/api/shop/reports/export/route";
import * as r_shop_returns_id_9be372 from "@/lib/routes/shop/returns/[id]/route";
import * as r_shop_share_link_06fa97 from "@/app/api/shop/share-link/route";
import * as r_shop_shipping_7e0054 from "@/app/api/shop/shipping/route";
import * as r_shop_store_2147b4 from "@/app/api/shop/store/route";
import * as r_shop_taxes_918c07 from "@/app/api/shop/taxes/route";
import * as r_shop_transfers_626383 from "@/app/api/shop/transfers/route";

export const routes: Record<string, unknown> = {
  "/api/shop/abandoned/[id]": r_shop_abandoned_id_513c82,
  "/api/shop/analytics": r_shop_analytics_2e78e8,
  "/api/shop/collections": r_shop_collections_210e36,
  "/api/shop/collections/[id]": r_shop_collections_id_a834bd,
  "/api/shop/customers": r_shop_customers_8685d9,
  "/api/shop/customers/[id]": r_shop_customers_id_e1af12,
  "/api/shop/discounts": r_shop_discounts_65cf23,
  "/api/shop/discounts/[id]": r_shop_discounts_id_6316f6,
  "/api/shop/drafts": r_shop_drafts_2d67bb,
  "/api/shop/images": r_shop_images_04c14f,
  "/api/shop/inventory": r_shop_inventory_170cfc,
  "/api/shop/inventory/history": r_shop_inventory_history_2be2e8,
  "/api/shop/locations": r_shop_locations_8497c1,
  "/api/shop/locations/[id]": r_shop_locations_id_62e258,
  "/api/shop/orders": r_shop_orders_821e03,
  "/api/shop/orders/[id]": r_shop_orders_id_71ce9c,
  "/api/shop/orders/[id]/cancel": r_shop_orders_id_cancel_2f1b95,
  "/api/shop/orders/[id]/draft": r_shop_orders_id_draft_88d141,
  "/api/shop/orders/[id]/fulfill": r_shop_orders_id_fulfill_b74be3,
  "/api/shop/orders/[id]/invoice": r_shop_orders_id_invoice_294032,
  "/api/shop/orders/[id]/mark-paid": r_shop_orders_id_mark_paid_c96edf,
  "/api/shop/orders/[id]/notes": r_shop_orders_id_notes_cbea3a,
  "/api/shop/orders/[id]/refund": r_shop_orders_id_refund_f6bdaf,
  "/api/shop/orders/[id]/returns": r_shop_orders_id_returns_52340c,
  "/api/shop/pages": r_shop_pages_182c7e,
  "/api/shop/pages/[id]": r_shop_pages_id_2d9dc3,
  "/api/shop/payments": r_shop_payments_c45462,
  "/api/shop/products": r_shop_products_37fd45,
  "/api/shop/products/[id]": r_shop_products_id_e19c65,
  "/api/shop/products/bulk": r_shop_products_bulk_fe9e24,
  "/api/shop/products/export": r_shop_products_export_efdf35,
  "/api/shop/products/import": r_shop_products_import_5d098d,
  "/api/shop/purchase-orders": r_shop_purchase_orders_3fe7db,
  "/api/shop/purchase-orders/[id]": r_shop_purchase_orders_id_0e1be3,
  "/api/shop/reports/export": r_shop_reports_export_192102,
  "/api/shop/returns/[id]": r_shop_returns_id_9be372,
  "/api/shop/share-link": r_shop_share_link_06fa97,
  "/api/shop/shipping": r_shop_shipping_7e0054,
  "/api/shop/store": r_shop_store_2147b4,
  "/api/shop/taxes": r_shop_taxes_918c07,
  "/api/shop/transfers": r_shop_transfers_626383,
};
