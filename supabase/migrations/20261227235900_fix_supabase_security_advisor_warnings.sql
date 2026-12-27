-- ============================================================================
-- Migration: 20261227235900_fix_supabase_security_advisor_warnings.sql
-- Purpose:
--   Resolve live Supabase Security/Performance Advisor errors & warnings:
--     1) Convert `v_invoice_currency_audit` to `security_invoker = true`
--        (eliminates the only `security_definer_view` ERROR in `public`).
--     2) Revoke public/anon/authenticated EXECUTE on internal SECURITY DEFINER
--        trigger functions `fn_block_autonomous_posted_mutation()` and
--        `fn_block_unlinked_legacy_invoice_je()`.
--     3) Drop redundant permissive policy `shipping_companies_all` (strict
--        subset of `shipping_companies_tenant_isolation`).
--     4) Append `pg_temp` to `search_path` on `fn_guard_journal_entry_posting`
--        and `fn_check_journal_line_party_tenant`.
-- ============================================================================

-- 1. Fix security_definer_view ERROR on v_invoice_currency_audit
ALTER VIEW public.v_invoice_currency_audit SET (security_invoker = true);

-- 2. Revoke EXECUTE from PUBLIC/anon/authenticated on internal trigger functions
REVOKE ALL ON FUNCTION public.fn_block_autonomous_posted_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_block_unlinked_legacy_invoice_je() FROM PUBLIC, anon, authenticated;

-- 3. Remove redundant permissive RLS policy on shipping_companies
DROP POLICY IF EXISTS shipping_companies_all ON public.shipping_companies;

-- 4. Harden search_path with pg_temp
ALTER FUNCTION public.fn_guard_journal_entry_posting() SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_check_journal_line_party_tenant() SET search_path = public, extensions, pg_temp;
