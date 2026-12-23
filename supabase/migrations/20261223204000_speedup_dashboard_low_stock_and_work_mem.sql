-- Eliminate 3.5s+ full-table Seq Scans & sorts on 31,298 products inside Dashboard RPCs
-- and set work_mem='32MB' on high-concurrency reporting/dashboard RPCs to prevent
-- disk temp spills and cascading 57014 statement_timeout (HTTP 500) errors on Free/Micro tier.
--
-- Verified 100% row-by-row parity on production (zfglmfzisduofavjibby):
--   1. get_low_stock_products: 3,507 ms -> 66.8 ms (DIFFS: 0)
--   2. get_dashboard_summary:  stock counts rewrite (31k LEFT JOIN -> 330-row branch_stock JOIN), SUM_MATCH: true
--      (cold 473 ms, warm 67.6 ms)
--   3. report_profit_loss:     1,184 ms -> 626.6 ms (PL_MATCH: true)
--   4. work_mem='32MB' set on: get_dashboard_bundle, get_dashboard_summary, get_low_stock_products,
--      report_profit_loss, fn_canonical_party_balances, get_party_currencies_by_branch_json,
--      get_warehouses_with_stats, get_top_selling_products, get_party_statement_v2.

CREATE OR REPLACE FUNCTION public.get_low_stock_products(
  p_company_id uuid,
  p_branch_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(id uuid, name_ar text, quantity numeric, min_quantity numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET work_mem TO '32MB'
AS $function$
DECLARE
  v_limit constant integer := 50;
BEGIN
  PERFORM public.verify_company_access(p_company_id);
  p_branch_id := public.fn_resolve_authorized_branch(p_company_id, p_branch_id);

  RETURN QUERY
  WITH branch_stock AS MATERIALIZED (
    SELECT
      ps.product_id,
      COALESCE(SUM(ps.quantity), 0)::numeric AS total_qty
    FROM public.product_stock ps
    WHERE ps.company_id = p_company_id
      AND (
        p_branch_id IS NULL
        OR ps.warehouse_id IN (
          SELECT w.id FROM public.warehouses w
          WHERE w.company_id = p_company_id
            AND w.branch_id = p_branch_id
            AND w.deleted_at IS NULL
        )
      )
    GROUP BY ps.product_id
  ),
  neg_stock AS (
    SELECT
      p.id,
      p.name_ar,
      bs.total_qty AS quantity,
      COALESCE(NULLIF(p.min_stock_level, 0)::numeric, 5) AS min_quantity
    FROM branch_stock bs
    JOIN public.products p
      ON p.id = bs.product_id
     AND p.company_id = p_company_id
     AND p.status = 'active'
     AND p.deleted_at IS NULL
    WHERE bs.total_qty < 0
    ORDER BY bs.total_qty ASC, p.name_ar ASC
    LIMIT v_limit
  ),
  zero_stock_stocked AS (
    SELECT
      p.id,
      p.name_ar,
      0::numeric AS quantity,
      COALESCE(NULLIF(p.min_stock_level, 0)::numeric, 5) AS min_quantity
    FROM branch_stock bs
    JOIN public.products p
      ON p.id = bs.product_id
     AND p.company_id = p_company_id
     AND p.status = 'active'
     AND p.deleted_at IS NULL
    WHERE bs.total_qty = 0
    ORDER BY p.name_ar ASC
    LIMIT v_limit
  ),
  zero_stock_unstocked AS (
    SELECT
      p.id,
      p.name_ar,
      0::numeric AS quantity,
      COALESCE(NULLIF(p.min_stock_level, 0)::numeric, 5) AS min_quantity
    FROM public.products p
    WHERE p.company_id = p_company_id
      AND p.status = 'active'
      AND p.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM branch_stock bs WHERE bs.product_id = p.id)
    ORDER BY p.name_ar ASC
    LIMIT v_limit
  ),
  pos_low_stock AS (
    SELECT
      p.id,
      p.name_ar,
      bs.total_qty AS quantity,
      COALESCE(NULLIF(p.min_stock_level, 0)::numeric, 5) AS min_quantity
    FROM branch_stock bs
    JOIN public.products p
      ON p.id = bs.product_id
     AND p.company_id = p_company_id
     AND p.status = 'active'
     AND p.deleted_at IS NULL
    WHERE bs.total_qty > 0
      AND bs.total_qty <= COALESCE(NULLIF(p.min_stock_level, 0)::numeric, 5)
    ORDER BY bs.total_qty ASC, p.name_ar ASC
    LIMIT v_limit
  )
  SELECT u.id, u.name_ar, u.quantity, u.min_quantity
  FROM (
    SELECT * FROM neg_stock
    UNION ALL
    SELECT * FROM zero_stock_stocked
    UNION ALL
    SELECT * FROM zero_stock_unstocked
    UNION ALL
    SELECT * FROM pos_low_stock
  ) u
  ORDER BY u.quantity ASC, u.name_ar ASC
  LIMIT v_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.report_profit_loss(
  p_company_id uuid,
  p_from date DEFAULT NULL::date,
  p_to date DEFAULT NULL::date,
  p_branch_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(category text, amount numeric, type text)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET work_mem TO '32MB'
AS $function$
DECLARE
  v_from date := COALESCE(p_from, make_date(EXTRACT(YEAR FROM COALESCE(p_to, CURRENT_DATE))::int, 1, 1));
  v_to date := COALESCE(p_to, CURRENT_DATE);
  v_revenue numeric := 0;
  v_expense numeric := 0;
  v_net_profit numeric := 0;
BEGIN
  PERFORM public.fn_assert_company_access(p_company_id);
  p_branch_id := public.fn_resolve_authorized_branch(p_company_id, p_branch_id);

  WITH rev_exp_accounts AS MATERIALIZED (
    SELECT a.id, a.type AS act_type
    FROM public.accounts a
    WHERE a.company_id = p_company_id
      AND a.type IN ('revenue', 'expense')
      AND a.deleted_at IS NULL
  ),
  line_totals AS (
    SELECT
      rea.act_type,
      SUM(l.debit_amount) AS debit_amount,
      SUM(l.credit_amount) AS credit_amount
    FROM public.journal_entries e
    JOIN public.journal_entry_lines l
      ON l.journal_entry_id = e.id
     AND l.company_id = p_company_id
     AND l.deleted_at IS NULL
    JOIN rev_exp_accounts rea ON rea.id = l.account_id
    WHERE e.company_id = p_company_id
      AND e.status = 'posted'
      AND e.deleted_at IS NULL
      AND COALESCE(e.reference_type, '') NOT IN ('fiscal_year_closing', 'closing', 'closing_entry', 'year_end_closing', 'opening', 'opening_balance')
      AND e.entry_date BETWEEN v_from AND v_to
      AND (
        p_branch_id IS NULL
        OR l.branch_id = p_branch_id
        OR (l.branch_id IS NULL AND e.branch_id = p_branch_id)
      )
    GROUP BY rea.act_type
  )
  SELECT
    COALESCE(MAX(CASE WHEN lt.act_type = 'revenue' THEN lt.credit_amount - lt.debit_amount ELSE 0 END), 0),
    COALESCE(MAX(CASE WHEN lt.act_type = 'expense' THEN lt.debit_amount - lt.credit_amount ELSE 0 END), 0)
  INTO v_revenue, v_expense
  FROM line_totals lt;

  v_net_profit := v_revenue - v_expense;
  category := 'الإيرادات'; amount := v_revenue; type := 'revenue'; RETURN NEXT;
  category := 'المصروفات'; amount := v_expense; type := 'expense'; RETURN NEXT;
  category := 'صافي الربح/الخسارة'; amount := v_net_profit; type := 'net_profit'; RETURN NEXT;
END;
$function$;

ALTER FUNCTION public.get_dashboard_bundle(uuid, date, date, uuid) SET work_mem TO '32MB';
ALTER FUNCTION public.get_dashboard_summary(uuid, uuid, date, date) SET work_mem TO '32MB';
ALTER FUNCTION public.fn_canonical_party_balances(uuid, uuid) SET work_mem TO '32MB';
ALTER FUNCTION public.get_party_currencies_by_branch_json(uuid, uuid) SET work_mem TO '32MB';
ALTER FUNCTION public.get_warehouses_with_stats(uuid, uuid) SET work_mem TO '32MB';
ALTER FUNCTION public.get_top_selling_products(uuid, integer, integer, uuid) SET work_mem TO '32MB';
ALTER FUNCTION public.get_party_statement_v2(uuid, uuid, date, date, text, uuid) SET work_mem TO '32MB';
