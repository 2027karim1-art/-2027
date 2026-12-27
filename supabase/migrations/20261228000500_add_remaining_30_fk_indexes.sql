-- ============================================================================
-- Migration: 20261228000500_add_remaining_30_fk_indexes.sql
-- Purpose:
--   Index the remaining 30 unindexed foreign keys in `public`, bringing
--   foreign-key index coverage from 489/519 (94.2%) to 519/519 (100%).
--   Speeds up JOINs and parent-row UPDATE/DELETE referential integrity checks
--   and clears Supabase Performance Advisor `unindexed_foreign_keys` notices.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_accounting_watchdog_runs_created_by_fk ON public.accounting_watchdog_runs (created_by);
CREATE INDEX IF NOT EXISTS idx_approval_requests_branch_id_fk ON public.approval_requests (branch_id);
CREATE INDEX IF NOT EXISTS idx_approval_requests_decided_by_fk ON public.approval_requests (decided_by);
CREATE INDEX IF NOT EXISTS idx_approval_requests_requested_by_fk ON public.approval_requests (requested_by);
CREATE INDEX IF NOT EXISTS idx_branch_edge_nodes_branch_id_fk ON public.branch_edge_nodes (branch_id);
CREATE INDEX IF NOT EXISTS idx_branch_sync_targets_branch_id_fk ON public.branch_sync_targets (branch_id);
CREATE INDEX IF NOT EXISTS idx_cashier_shift_counts_company_id_fk ON public.cashier_shift_counts (company_id);
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_branch_id_fk ON public.cashier_shifts (branch_id);
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_cashier_id_fk ON public.cashier_shifts (cashier_id);
CREATE INDEX IF NOT EXISTS idx_expense_categories_branch_id_fk ON public.expense_categories (branch_id);
CREATE INDEX IF NOT EXISTS idx_expenses_party_id_fk ON public.expenses (party_id);
CREATE INDEX IF NOT EXISTS idx_intelligence_dispatch_logs_created_by_fk ON public.intelligence_dispatch_logs (created_by);
CREATE INDEX IF NOT EXISTS idx_interbranch_fulfillment_orders_fulfilling_warehouse_id_fk ON public.interbranch_fulfillment_orders (fulfilling_warehouse_id);
CREATE INDEX IF NOT EXISTS idx_interbranch_fulfillment_orders_invoice_item_id_fk ON public.interbranch_fulfillment_orders (invoice_item_id);
CREATE INDEX IF NOT EXISTS idx_interbranch_fulfillment_orders_product_id_fk ON public.interbranch_fulfillment_orders (product_id);
CREATE INDEX IF NOT EXISTS idx_interbranch_fulfillment_orders_transfer_je_id_fk ON public.interbranch_fulfillment_orders (transfer_je_id);
CREATE INDEX IF NOT EXISTS idx_inv_agent_execution_logs_job_id_fk ON public.inv_agent_execution_logs (job_id);
CREATE INDEX IF NOT EXISTS idx_inv_decision_audit_trail_actor_id_fk ON public.inv_decision_audit_trail (actor_id);
CREATE INDEX IF NOT EXISTS idx_inv_decision_audit_trail_recommendation_id_fk ON public.inv_decision_audit_trail (recommendation_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_source_branch_id_fk ON public.invoice_items (source_branch_id);
CREATE INDEX IF NOT EXISTS idx_invoices_company_id_payment_account_id_fk ON public.invoices (company_id, payment_account_id);
CREATE INDEX IF NOT EXISTS idx_invoices_company_id_reference_invoice_id_fk ON public.invoices (company_id, reference_invoice_id);
CREATE INDEX IF NOT EXISTS idx_parties_category_id_fk ON public.parties (category_id);
CREATE INDEX IF NOT EXISTS idx_party_aliases_source_branch_id_fk ON public.party_aliases (source_branch_id);
CREATE INDEX IF NOT EXISTS idx_payments_counterparty_account_id_fk ON public.payments (counterparty_account_id);
CREATE INDEX IF NOT EXISTS idx_payments_currency_code_fk ON public.payments (currency_code);
CREATE INDEX IF NOT EXISTS idx_payments_settlement_currency_code_fk ON public.payments (settlement_currency_code);
CREATE INDEX IF NOT EXISTS idx_products_category_id_fk ON public.products (category_id);
CREATE INDEX IF NOT EXISTS idx_sync_party_map_branch_id_fk ON public.sync_party_map (branch_id);
CREATE INDEX IF NOT EXISTS idx_system_backup_runs_branch_id_fk ON public.system_backup_runs (branch_id);
