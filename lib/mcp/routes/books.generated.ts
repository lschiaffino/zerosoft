// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_books_accounts_a72542 from "@/app/api/books/accounts/route";
import * as r_books_accounts_id_d2c49a from "@/lib/routes/books/accounts/[id]/route";
import * as r_books_assets_ef8597 from "@/app/api/books/assets/route";
import * as r_books_assets_id_533307 from "@/lib/routes/books/assets/[id]/route";
import * as r_books_assets_depreciation_34b65f from "@/app/api/books/assets/depreciation/route";
import * as r_books_audit_88aa0c from "@/app/api/books/audit/route";
import * as r_books_bank_accounts_cdca86 from "@/app/api/books/bank-accounts/route";
import * as r_books_bank_accounts_id_ef60f6 from "@/lib/routes/books/bank-accounts/[id]/route";
import * as r_books_bank_accounts_id_apply_rules_da1ebf from "@/lib/routes/books/bank-accounts/[id]/apply-rules/route";
import * as r_books_bank_accounts_id_import_9c4831 from "@/lib/routes/books/bank-accounts/[id]/import/route";
import * as r_books_bank_rules_8fb210 from "@/app/api/books/bank-rules/route";
import * as r_books_bank_rules_id_5b4640 from "@/lib/routes/books/bank-rules/[id]/route";
import * as r_books_bank_transactions_id_reconcile_528d69 from "@/lib/routes/books/bank-transactions/[id]/reconcile/route";
import * as r_books_bank_transactions_id_unreconcile_349aa0 from "@/lib/routes/books/bank-transactions/[id]/unreconcile/route";
import * as r_books_batches_674dd8 from "@/app/api/books/batches/route";
import * as r_books_batches_id_79df9e from "@/lib/routes/books/batches/[id]/route";
import * as r_books_budgets_e9c39d from "@/app/api/books/budgets/route";
import * as r_books_budgets_id_398d48 from "@/lib/routes/books/budgets/[id]/route";
import * as r_books_contacts_f38b2a from "@/app/api/books/contacts/route";
import * as r_books_contacts_id_5f1446 from "@/lib/routes/books/contacts/[id]/route";
import * as r_books_contacts_id_portal_b23ae8 from "@/lib/routes/books/contacts/[id]/portal/route";
import * as r_books_contacts_id_statement_58b44b from "@/lib/routes/books/contacts/[id]/statement/route";
import * as r_books_contacts_crm_faa2e5 from "@/app/api/books/contacts/crm/route";
import * as r_books_documents_c4fede from "@/app/api/books/documents/route";
import * as r_books_documents_id_0c8c26 from "@/lib/routes/books/documents/[id]/route";
import * as r_books_documents_id_approve_652485 from "@/lib/routes/books/documents/[id]/approve/route";
import * as r_books_documents_id_credit_note_a7b6a6 from "@/lib/routes/books/documents/[id]/credit-note/route";
import * as r_books_documents_id_einvoice_9107e6 from "@/lib/routes/books/documents/[id]/einvoice/route";
import * as r_books_documents_id_payments_2ad62e from "@/lib/routes/books/documents/[id]/payments/route";
import * as r_books_documents_id_pdf_c75402 from "@/lib/routes/books/documents/[id]/pdf/route";
import * as r_books_documents_id_send_46b8e4 from "@/lib/routes/books/documents/[id]/send/route";
import * as r_books_documents_id_void_b4ae8f from "@/lib/routes/books/documents/[id]/void/route";
import * as r_books_documents_from_quote_b27270 from "@/app/api/books/documents/from-quote/route";
import * as r_books_expenses_8a9a7f from "@/app/api/books/expenses/route";
import * as r_books_expenses_id_068575 from "@/lib/routes/books/expenses/[id]/route";
import * as r_books_expenses_id_extract_37c2d8 from "@/lib/routes/books/expenses/[id]/extract/route";
import * as r_books_expenses_id_post_fec223 from "@/lib/routes/books/expenses/[id]/post/route";
import * as r_books_expenses_id_receipt_5c5703 from "@/lib/routes/books/expenses/[id]/receipt/route";
import * as r_books_expenses_id_void_fae411 from "@/lib/routes/books/expenses/[id]/void/route";
import * as r_books_export_396f88 from "@/app/api/books/export/route";
import * as r_books_import_ef9ba1 from "@/app/api/books/import/route";
import * as r_books_items_9573a9 from "@/app/api/books/items/route";
import * as r_books_items_id_c12f2a from "@/lib/routes/books/items/[id]/route";
import * as r_books_items_id_stock_8a792f from "@/lib/routes/books/items/[id]/stock/route";
import * as r_books_items_shop_variants_ca5145 from "@/app/api/books/items/shop-variants/route";
import * as r_books_journals_1ec02f from "@/app/api/books/journals/route";
import * as r_books_journals_id_efde88 from "@/lib/routes/books/journals/[id]/route";
import * as r_books_journals_id_reverse_9d8da1 from "@/lib/routes/books/journals/[id]/reverse/route";
import * as r_books_opening_balances_bd6972 from "@/app/api/books/opening-balances/route";
import * as r_books_payments_id_fe31b2 from "@/lib/routes/books/payments/[id]/route";
import * as r_books_purchase_orders_af81a3 from "@/app/api/books/purchase-orders/route";
import * as r_books_purchase_orders_id_de9a3c from "@/lib/routes/books/purchase-orders/[id]/route";
import * as r_books_purchase_orders_id_bill_50c652 from "@/lib/routes/books/purchase-orders/[id]/bill/route";
import * as r_books_purchase_orders_id_receive_1ef8cf from "@/lib/routes/books/purchase-orders/[id]/receive/route";
import * as r_books_quotes_f2612d from "@/app/api/books/quotes/route";
import * as r_books_quotes_id_34992a from "@/lib/routes/books/quotes/[id]/route";
import * as r_books_quotes_id_invoice_c112fd from "@/lib/routes/books/quotes/[id]/invoice/route";
import * as r_books_quotes_id_send_8f298e from "@/lib/routes/books/quotes/[id]/send/route";
import * as r_books_recurring_32115e from "@/app/api/books/recurring/route";
import * as r_books_recurring_id_a12cdf from "@/lib/routes/books/recurring/[id]/route";
import * as r_books_reports_979678 from "@/app/api/books/reports/route";
import * as r_books_series_cc7636 from "@/app/api/books/series/route";
import * as r_books_series_id_0da937 from "@/lib/routes/books/series/[id]/route";
import * as r_books_settings_a503e9 from "@/app/api/books/settings/route";
import * as r_books_settings_country_500c25 from "@/app/api/books/settings/country/route";
import * as r_books_settings_logo_aace78 from "@/app/api/books/settings/logo/route";
import * as r_books_settings_roles_e1e55a from "@/app/api/books/settings/roles/route";
import * as r_books_taxes_0f4823 from "@/app/api/books/taxes/route";
import * as r_books_taxes_id_e84e91 from "@/lib/routes/books/taxes/[id]/route";
import * as r_books_tracking_97b461 from "@/app/api/books/tracking/route";
import * as r_books_transfers_3c8336 from "@/app/api/books/transfers/route";

export const routes: Record<string, unknown> = {
  "/api/books/accounts": r_books_accounts_a72542,
  "/api/books/accounts/[id]": r_books_accounts_id_d2c49a,
  "/api/books/assets": r_books_assets_ef8597,
  "/api/books/assets/[id]": r_books_assets_id_533307,
  "/api/books/assets/depreciation": r_books_assets_depreciation_34b65f,
  "/api/books/audit": r_books_audit_88aa0c,
  "/api/books/bank-accounts": r_books_bank_accounts_cdca86,
  "/api/books/bank-accounts/[id]": r_books_bank_accounts_id_ef60f6,
  "/api/books/bank-accounts/[id]/apply-rules": r_books_bank_accounts_id_apply_rules_da1ebf,
  "/api/books/bank-accounts/[id]/import": r_books_bank_accounts_id_import_9c4831,
  "/api/books/bank-rules": r_books_bank_rules_8fb210,
  "/api/books/bank-rules/[id]": r_books_bank_rules_id_5b4640,
  "/api/books/bank-transactions/[id]/reconcile": r_books_bank_transactions_id_reconcile_528d69,
  "/api/books/bank-transactions/[id]/unreconcile": r_books_bank_transactions_id_unreconcile_349aa0,
  "/api/books/batches": r_books_batches_674dd8,
  "/api/books/batches/[id]": r_books_batches_id_79df9e,
  "/api/books/budgets": r_books_budgets_e9c39d,
  "/api/books/budgets/[id]": r_books_budgets_id_398d48,
  "/api/books/contacts": r_books_contacts_f38b2a,
  "/api/books/contacts/[id]": r_books_contacts_id_5f1446,
  "/api/books/contacts/[id]/portal": r_books_contacts_id_portal_b23ae8,
  "/api/books/contacts/[id]/statement": r_books_contacts_id_statement_58b44b,
  "/api/books/contacts/crm": r_books_contacts_crm_faa2e5,
  "/api/books/documents": r_books_documents_c4fede,
  "/api/books/documents/[id]": r_books_documents_id_0c8c26,
  "/api/books/documents/[id]/approve": r_books_documents_id_approve_652485,
  "/api/books/documents/[id]/credit-note": r_books_documents_id_credit_note_a7b6a6,
  "/api/books/documents/[id]/einvoice": r_books_documents_id_einvoice_9107e6,
  "/api/books/documents/[id]/payments": r_books_documents_id_payments_2ad62e,
  "/api/books/documents/[id]/pdf": r_books_documents_id_pdf_c75402,
  "/api/books/documents/[id]/send": r_books_documents_id_send_46b8e4,
  "/api/books/documents/[id]/void": r_books_documents_id_void_b4ae8f,
  "/api/books/documents/from-quote": r_books_documents_from_quote_b27270,
  "/api/books/expenses": r_books_expenses_8a9a7f,
  "/api/books/expenses/[id]": r_books_expenses_id_068575,
  "/api/books/expenses/[id]/extract": r_books_expenses_id_extract_37c2d8,
  "/api/books/expenses/[id]/post": r_books_expenses_id_post_fec223,
  "/api/books/expenses/[id]/receipt": r_books_expenses_id_receipt_5c5703,
  "/api/books/expenses/[id]/void": r_books_expenses_id_void_fae411,
  "/api/books/export": r_books_export_396f88,
  "/api/books/import": r_books_import_ef9ba1,
  "/api/books/items": r_books_items_9573a9,
  "/api/books/items/[id]": r_books_items_id_c12f2a,
  "/api/books/items/[id]/stock": r_books_items_id_stock_8a792f,
  "/api/books/items/shop-variants": r_books_items_shop_variants_ca5145,
  "/api/books/journals": r_books_journals_1ec02f,
  "/api/books/journals/[id]": r_books_journals_id_efde88,
  "/api/books/journals/[id]/reverse": r_books_journals_id_reverse_9d8da1,
  "/api/books/opening-balances": r_books_opening_balances_bd6972,
  "/api/books/payments/[id]": r_books_payments_id_fe31b2,
  "/api/books/purchase-orders": r_books_purchase_orders_af81a3,
  "/api/books/purchase-orders/[id]": r_books_purchase_orders_id_de9a3c,
  "/api/books/purchase-orders/[id]/bill": r_books_purchase_orders_id_bill_50c652,
  "/api/books/purchase-orders/[id]/receive": r_books_purchase_orders_id_receive_1ef8cf,
  "/api/books/quotes": r_books_quotes_f2612d,
  "/api/books/quotes/[id]": r_books_quotes_id_34992a,
  "/api/books/quotes/[id]/invoice": r_books_quotes_id_invoice_c112fd,
  "/api/books/quotes/[id]/send": r_books_quotes_id_send_8f298e,
  "/api/books/recurring": r_books_recurring_32115e,
  "/api/books/recurring/[id]": r_books_recurring_id_a12cdf,
  "/api/books/reports": r_books_reports_979678,
  "/api/books/series": r_books_series_cc7636,
  "/api/books/series/[id]": r_books_series_id_0da937,
  "/api/books/settings": r_books_settings_a503e9,
  "/api/books/settings/country": r_books_settings_country_500c25,
  "/api/books/settings/logo": r_books_settings_logo_aace78,
  "/api/books/settings/roles": r_books_settings_roles_e1e55a,
  "/api/books/taxes": r_books_taxes_0f4823,
  "/api/books/taxes/[id]": r_books_taxes_id_e84e91,
  "/api/books/tracking": r_books_tracking_97b461,
  "/api/books/transfers": r_books_transfers_3c8336,
};
