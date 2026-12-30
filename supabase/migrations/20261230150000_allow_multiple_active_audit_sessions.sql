-- Allow opening multiple concurrent active stock audit sessions per warehouse.
-- Each session is already isolated by session_id in:
--   - audit_items (unique per session_id, product_id)
--   - inventory_session_drafts (unique per session_id)
--   - finalize_audit_session (locks product_stock rows FOR UPDATE and posts per session_id)
--   - journal_entries (uq_je_active_posted_audit_family is scoped per reference_id/session_id)
--   - Frontend sessionStorage draft key, React Query key, and Realtime channel.

DROP INDEX IF EXISTS public.ux_audit_sessions_company_warehouse_active;

CREATE INDEX IF NOT EXISTS idx_audit_sessions_company_warehouse_active
  ON public.audit_sessions USING btree (company_id, warehouse_id)
  WHERE (status = 'active'::text);
