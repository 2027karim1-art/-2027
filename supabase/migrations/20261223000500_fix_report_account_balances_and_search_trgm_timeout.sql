-- Fix HTTP 500 (57014 statement_timeout=8s) storm on report_account_balances & search_inventory_paginated:
--   1. report_account_balances:
--      - Replace non-sargable COALESCE(l.branch_id, j.branch_id) = p_branch_id (which caused a
--        165x row-estimate error and 30,080-loop Nested Loop on accounts_pkey = 91,481 buffer hits)
--        with dedicated IF p_branch_id IS NULL / ELSE branches + materialized excluded_opening & acct_map.
--      - Enables Index-Only Scan on idx_je_comp_status_date_cov and drops buffer hits 78x (91,481 -> 1,167).
--   2. search_inventory_paginated:
--      - Replace `p.normalized_search_text LIKE ALL ($5::text[])` (which Postgres pg_trgm GIN index
--        cannot use, forcing 3.3s full Seq Scans on 31k products and starving CPU under concurrent
--        searches -> cascading 57014 timeouts on report_account_balances and realtime) with safe
--        per-token `format(' AND p.normalized_search_text LIKE %L', '%' || t || '%')` predicates.
--      - Enables Bitmap Index Scan on idx_products_normalized_trgm (3,329 ms -> ~15-22 ms, ~150-200x faster).

CREATE OR REPLACE FUNCTION public.report_account_balances(
  p_company_id uuid,
  p_as_of_date date DEFAULT CURRENT_DATE,
  p_branch_id uuid DEFAULT NULL::uuid
)
 RETURNS TABLE(account_id uuid, balance numeric, total_debit numeric, total_credit numeric, foreign_balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET work_mem TO '32MB'
AS $function$
DECLARE
  v_base_currency text;
  v_as_of date;
BEGIN
  PERFORM public.fn_assert_company_access(p_company_id);
  p_branch_id := public.fn_resolve_authorized_branch(p_company_id, p_branch_id);

  SELECT base_currency INTO v_base_currency
  FROM public.companies
  WHERE id = p_company_id;

  v_as_of := COALESCE(p_as_of_date, CURRENT_DATE);

  IF p_branch_id IS NULL THEN
    RETURN QUERY
    WITH excluded_opening AS MATERIALIZED (
      SELECT je_ex.id
      FROM public.journal_entries je_ex
      WHERE je_ex.company_id = p_company_id
        AND je_ex.reference_type = 'opening'
        AND je_ex.deleted_at IS NULL
        AND je_ex.description LIKE '%ترحيل إقفال%'
    ),
    acct_map AS MATERIALIZED (
      SELECT a.id, a.currency_code
      FROM public.accounts a
      WHERE a.company_id = p_company_id
    )
    SELECT
      l.account_id,
      (SUM(l.debit_amount) - SUM(l.credit_amount))::numeric AS balance,
      SUM(l.debit_amount)::numeric AS total_debit,
      SUM(l.credit_amount)::numeric AS total_credit,
      CASE
        WHEN a.currency_code = v_base_currency OR a.currency_code IS NULL THEN
          SUM(l.debit_amount) - SUM(l.credit_amount)
        ELSE
          SUM(
            CASE
              WHEN l.foreign_amount IS NOT NULL AND l.foreign_amount <> 0 THEN
                CASE WHEN l.debit_amount >= l.credit_amount THEN ABS(l.foreign_amount) ELSE -ABS(l.foreign_amount) END
              WHEN COALESCE(l.exchange_rate, 0) > 0 THEN
                CASE
                  WHEN l.debit_amount >= l.credit_amount THEN
                    CASE
                      WHEN (l.debit_amount - l.credit_amount) = 0 THEN 0::numeric
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code, 'SAR'))) = 'SAR' THEN ROUND(l.debit_amount - l.credit_amount, 4)
                      WHEN l.exchange_rate < 1 THEN ROUND((l.debit_amount - l.credit_amount) / l.exchange_rate, 4)
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code))) = 'YER' THEN ROUND((l.debit_amount - l.credit_amount) * l.exchange_rate, 4)
                      ELSE ROUND((l.debit_amount - l.credit_amount) / l.exchange_rate, 4)
                    END
                  ELSE
                    -CASE
                      WHEN (l.credit_amount - l.debit_amount) = 0 THEN 0::numeric
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code, 'SAR'))) = 'SAR' THEN ROUND(l.credit_amount - l.debit_amount, 4)
                      WHEN l.exchange_rate < 1 THEN ROUND((l.credit_amount - l.debit_amount) / l.exchange_rate, 4)
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code))) = 'YER' THEN ROUND((l.credit_amount - l.debit_amount) * l.exchange_rate, 4)
                      ELSE ROUND((l.credit_amount - l.debit_amount) / l.exchange_rate, 4)
                    END
                END
              ELSE
                l.debit_amount - l.credit_amount
            END
          )
      END::numeric AS foreign_balance
    FROM public.journal_entry_lines l
    JOIN public.journal_entries j
      ON j.id = l.journal_entry_id
     AND j.company_id = p_company_id
     AND j.status = 'posted'
     AND j.deleted_at IS NULL
     AND j.entry_date <= v_as_of
     AND NOT EXISTS (SELECT 1 FROM excluded_opening eo WHERE eo.id = j.id)
    JOIN acct_map a
      ON a.id = l.account_id
    WHERE l.company_id = p_company_id
      AND l.deleted_at IS NULL
    GROUP BY l.account_id, a.currency_code
    ORDER BY l.account_id;
  ELSE
    RETURN QUERY
    WITH excluded_opening AS MATERIALIZED (
      SELECT je_ex.id
      FROM public.journal_entries je_ex
      WHERE je_ex.company_id = p_company_id
        AND je_ex.reference_type = 'opening'
        AND je_ex.deleted_at IS NULL
        AND je_ex.description LIKE '%ترحيل إقفال%'
    ),
    acct_map AS MATERIALIZED (
      SELECT a.id, a.currency_code
      FROM public.accounts a
      WHERE a.company_id = p_company_id
    )
    SELECT
      l.account_id,
      (SUM(l.debit_amount) - SUM(l.credit_amount))::numeric AS balance,
      SUM(l.debit_amount)::numeric AS total_debit,
      SUM(l.credit_amount)::numeric AS total_credit,
      CASE
        WHEN a.currency_code = v_base_currency OR a.currency_code IS NULL THEN
          SUM(l.debit_amount) - SUM(l.credit_amount)
        ELSE
          SUM(
            CASE
              WHEN l.foreign_amount IS NOT NULL AND l.foreign_amount <> 0 THEN
                CASE WHEN l.debit_amount >= l.credit_amount THEN ABS(l.foreign_amount) ELSE -ABS(l.foreign_amount) END
              WHEN COALESCE(l.exchange_rate, 0) > 0 THEN
                CASE
                  WHEN l.debit_amount >= l.credit_amount THEN
                    CASE
                      WHEN (l.debit_amount - l.credit_amount) = 0 THEN 0::numeric
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code, 'SAR'))) = 'SAR' THEN ROUND(l.debit_amount - l.credit_amount, 4)
                      WHEN l.exchange_rate < 1 THEN ROUND((l.debit_amount - l.credit_amount) / l.exchange_rate, 4)
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code))) = 'YER' THEN ROUND((l.debit_amount - l.credit_amount) * l.exchange_rate, 4)
                      ELSE ROUND((l.debit_amount - l.credit_amount) / l.exchange_rate, 4)
                    END
                  ELSE
                    -CASE
                      WHEN (l.credit_amount - l.debit_amount) = 0 THEN 0::numeric
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code, 'SAR'))) = 'SAR' THEN ROUND(l.credit_amount - l.debit_amount, 4)
                      WHEN l.exchange_rate < 1 THEN ROUND((l.credit_amount - l.debit_amount) / l.exchange_rate, 4)
                      WHEN UPPER(TRIM(COALESCE(l.currency_code, a.currency_code))) = 'YER' THEN ROUND((l.credit_amount - l.debit_amount) * l.exchange_rate, 4)
                      ELSE ROUND((l.credit_amount - l.debit_amount) / l.exchange_rate, 4)
                    END
                END
              ELSE
                l.debit_amount - l.credit_amount
            END
          )
      END::numeric AS foreign_balance
    FROM public.journal_entry_lines l
    JOIN public.journal_entries j
      ON j.id = l.journal_entry_id
     AND j.company_id = p_company_id
     AND j.status = 'posted'
     AND j.deleted_at IS NULL
     AND j.entry_date <= v_as_of
     AND NOT EXISTS (SELECT 1 FROM excluded_opening eo WHERE eo.id = j.id)
    JOIN acct_map a
      ON a.id = l.account_id
    WHERE l.company_id = p_company_id
      AND l.deleted_at IS NULL
      AND (
        l.branch_id = p_branch_id
        OR (l.branch_id IS NULL AND j.branch_id = p_branch_id)
      )
    GROUP BY l.account_id, a.currency_code
    ORDER BY l.account_id;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_inventory_paginated(
  p_company_id uuid,
  p_term text,
  p_limit integer,
  p_offset integer,
  p_sort_key text,
  p_sort_dir text,
  p_branch_id uuid DEFAULT NULL::uuid,
  p_is_core boolean DEFAULT NULL::boolean
)
 RETURNS TABLE(
   id uuid, company_id uuid, name_ar text, sku text, part_number text, brand text,
   size text, description text, purchase_price numeric, sale_price numeric,
   min_stock_level numeric, unit text, image_url text, alternative_numbers text,
   barcode text, updated_at timestamp with time zone, created_at timestamp with time zone,
   status text, category_id uuid, category jsonb, stock jsonb, is_core boolean,
   total_count integer
 )
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tokens text[];
  v_term_clauses text := '';
  v_has_term boolean := (p_term IS NOT NULL AND trim(p_term) <> '');
  v_sort_key text := lower(coalesce(nullif(trim(p_sort_key), ''), 'updated_at'));
  v_is_asc boolean := (lower(coalesce(trim(p_sort_dir), 'desc')) = 'asc');
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 50), 500));
  v_offset integer := GREATEST(0, COALESCE(p_offset, 0));
  v_total integer;
  v_order_expr text;
  v_sql text;
BEGIN
  PERFORM public.fn_assert_company_access(p_company_id);

  IF v_sort_key NOT IN ('name_ar', 'sku', 'part_number', 'brand', 'sale_price', 'purchase_price', 'created_at', 'updated_at') THEN
    v_sort_key := 'updated_at';
  END IF;

  IF v_has_term THEN
    v_tokens := regexp_split_to_array(public.normalize_arabic(trim(p_term)), E'\\s+');
    SELECT string_agg(
      format(' AND p.normalized_search_text LIKE %L', '%' || t || '%'),
      ''
    )
    INTO v_term_clauses
    FROM (
      SELECT trim(tok) AS t
      FROM unnest(v_tokens) AS tok
      WHERE trim(tok) <> ''
      LIMIT 12
    ) sub;
    v_has_term := (v_term_clauses IS NOT NULL AND v_term_clauses <> '');
  END IF;

  -- Whitelisted ORDER BY expression so Postgres can pick the exact B-tree index
  v_order_expr := CASE v_sort_key
    WHEN 'name_ar' THEN CASE WHEN v_is_asc THEN 'p.name_ar ASC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'p.name_ar DESC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'sku' THEN CASE WHEN v_is_asc THEN 'p.sku ASC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'p.sku DESC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'part_number' THEN CASE WHEN v_is_asc THEN 'p.part_number ASC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'p.part_number DESC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'brand' THEN CASE WHEN v_is_asc THEN 'p.brand ASC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'p.brand DESC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'sale_price' THEN CASE WHEN v_is_asc THEN 'COALESCE(p.sale_price, 0) ASC, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'COALESCE(p.sale_price, 0) DESC, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'purchase_price' THEN CASE WHEN v_is_asc THEN 'COALESCE(NULLIF(p.cost_price, 0), p.purchase_price, 0) ASC, p.updated_at DESC, p.created_at DESC, p.id ASC' ELSE 'COALESCE(NULLIF(p.cost_price, 0), p.purchase_price, 0) DESC, p.updated_at DESC, p.created_at DESC, p.id ASC' END
    WHEN 'created_at' THEN CASE WHEN v_is_asc THEN 'p.created_at ASC NULLS LAST, p.updated_at DESC, p.id ASC' ELSE 'p.created_at DESC NULLS LAST, p.updated_at DESC, p.id ASC' END
    ELSE CASE WHEN v_is_asc THEN 'p.updated_at ASC NULLS LAST, p.created_at DESC, p.id ASC' ELSE 'p.updated_at DESC, p.created_at DESC, p.id ASC' END
  END;

  IF NOT v_has_term THEN
    -- Fast index-only count (no giant window sort across 31k rows)
    SELECT COUNT(*)::integer INTO v_total
    FROM public.products p
    WHERE p.company_id = p_company_id
      AND p.deleted_at IS NULL
      AND (p.status = 'active' OR p.status IS NULL)
      AND (p_is_core IS NULL OR p.is_core = p_is_core);

    IF p_branch_id IS NULL THEN
      v_sql := format($f$
        WITH page_ids AS (
          SELECT p.id, row_number() OVER () AS rn
          FROM (
            SELECT p.id
            FROM public.products p
            WHERE p.company_id = $1
              AND p.deleted_at IS NULL
              AND (p.status = 'active' OR p.status IS NULL)
              AND ($2::boolean IS NULL OR p.is_core = $2)
            ORDER BY %s
            LIMIT $3 OFFSET $4
          ) p
        )
        SELECT
          p.id, p.company_id, p.name_ar, p.sku, p.part_number, p.brand, p.size, p.description,
          COALESCE(NULLIF(p.cost_price, 0), p.purchase_price, 0) AS purchase_price,
          COALESCE(p.sale_price, 0) AS sale_price,
          p.min_stock_level::numeric, p.unit, p.image_url, p.alternative_numbers, p.barcode,
          p.updated_at, p.created_at, p.status, p.category_id,
          CASE WHEN cat.id IS NOT NULL THEN jsonb_build_object('id', cat.id, 'name', cat.name) ELSE NULL::jsonb END AS category,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'warehouse_id', ps.warehouse_id, 'quantity', ps.quantity,
                'warehouse_name', w.name_ar, 'location', w.location,
                'branch_id', w.branch_id, 'branch_name', b.name, 'branch_code', b.code
              )
              ORDER BY ps.quantity DESC, w.name_ar ASC
            )
            FROM public.product_stock ps
            JOIN public.warehouses w ON w.id = ps.warehouse_id AND w.company_id = $1 AND w.deleted_at IS NULL
            LEFT JOIN public.branches b ON b.id = w.branch_id
            WHERE ps.product_id = p.id AND ps.company_id = $1
          ), '[]'::jsonb) AS stock,
          p.is_core,
          $5::integer AS total_count
        FROM page_ids m
        JOIN public.products p ON p.id = m.id
        LEFT JOIN public.product_categories cat ON cat.id = p.category_id AND cat.company_id = $1
        ORDER BY m.rn ASC
      $f$, v_order_expr);
      RETURN QUERY EXECUTE v_sql USING p_company_id, p_is_core, v_limit, v_offset, v_total;
      RETURN;
    ELSE
      -- Two-slice union: stocked-in-branch items first (tiny set, indexed), then unstocked via exact B-tree index
      v_sql := format($f$
        WITH branch_stocked AS MATERIALIZED (
          SELECT DISTINCT ps_b.product_id
          FROM public.product_stock ps_b
          JOIN public.warehouses w_b
            ON w_b.id = ps_b.warehouse_id
           AND w_b.company_id = $1
           AND w_b.deleted_at IS NULL
          WHERE ps_b.company_id = $1
            AND w_b.branch_id = $6
            AND ps_b.quantity <> 0
        ),
        stocked_sorted AS (
          SELECT p.id, 0 AS grp, row_number() OVER (ORDER BY %s) AS ord
          FROM branch_stocked bs
          JOIN public.products p ON p.id = bs.product_id
          WHERE p.company_id = $1
            AND p.deleted_at IS NULL
            AND (p.status = 'active' OR p.status IS NULL)
            AND ($2::boolean IS NULL OR p.is_core = $2)
        ),
        stocked_cnt AS (
          SELECT COUNT(*)::integer AS cnt FROM stocked_sorted
        ),
        unstocked_slice AS (
          SELECT p.id, 1 AS grp, row_number() OVER () AS ord
          FROM (
            SELECT p.id
            FROM public.products p
            WHERE p.company_id = $1
              AND p.deleted_at IS NULL
              AND (p.status = 'active' OR p.status IS NULL)
              AND ($2::boolean IS NULL OR p.is_core = $2)
              AND NOT EXISTS (SELECT 1 FROM branch_stocked bs WHERE bs.product_id = p.id)
            ORDER BY %s
            LIMIT GREATEST(0, ($3 + $4) - (SELECT cnt FROM stocked_cnt))
          ) p
        ),
        page_ids AS (
          SELECT u.id, row_number() OVER (ORDER BY u.grp ASC, u.ord ASC) AS rn
          FROM (
            SELECT id, grp, ord FROM stocked_sorted
            UNION ALL
            SELECT id, grp, ord FROM unstocked_slice
          ) u
          ORDER BY u.grp ASC, u.ord ASC
          LIMIT $3 OFFSET $4
        )
        SELECT
          p.id, p.company_id, p.name_ar, p.sku, p.part_number, p.brand, p.size, p.description,
          COALESCE(NULLIF(p.cost_price, 0), p.purchase_price, 0) AS purchase_price,
          COALESCE(p.sale_price, 0) AS sale_price,
          p.min_stock_level::numeric, p.unit, p.image_url, p.alternative_numbers, p.barcode,
          p.updated_at, p.created_at, p.status, p.category_id,
          CASE WHEN cat.id IS NOT NULL THEN jsonb_build_object('id', cat.id, 'name', cat.name) ELSE NULL::jsonb END AS category,
          COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'warehouse_id', ps.warehouse_id, 'quantity', ps.quantity,
                'warehouse_name', w.name_ar, 'location', w.location,
                'branch_id', w.branch_id, 'branch_name', b.name, 'branch_code', b.code
              )
              ORDER BY (w.branch_id = $6) DESC, ps.quantity DESC, w.name_ar ASC
            )
            FROM public.product_stock ps
            JOIN public.warehouses w ON w.id = ps.warehouse_id AND w.company_id = $1 AND w.deleted_at IS NULL
            LEFT JOIN public.branches b ON b.id = w.branch_id
            WHERE ps.product_id = p.id AND ps.company_id = $1
          ), '[]'::jsonb) AS stock,
          p.is_core,
          $5::integer AS total_count
        FROM page_ids m
        JOIN public.products p ON p.id = m.id
        LEFT JOIN public.product_categories cat ON cat.id = p.category_id AND cat.company_id = $1
        ORDER BY m.rn ASC
      $f$, v_order_expr, v_order_expr);
      RETURN QUERY EXECUTE v_sql USING p_company_id, p_is_core, v_limit, v_offset, v_total, p_branch_id;
      RETURN;
    END IF;
  END IF;

  -- Search-term path: individual LIKE literals per token so Postgres uses idx_products_normalized_trgm GIN index
  -- (LIKE ALL(text[]) cannot use gin_trgm_ops and caused 3.3s full Seq Scans on 31k products!)
  v_sql := format($f$
    WITH branch_stocked AS MATERIALIZED (
      SELECT DISTINCT ps_b.product_id
      FROM public.product_stock ps_b
      JOIN public.warehouses w_b
        ON w_b.id = ps_b.warehouse_id
       AND w_b.company_id = $1
       AND w_b.deleted_at IS NULL
      WHERE $5::uuid IS NOT NULL
        AND ps_b.company_id = $1
        AND w_b.branch_id = $5
        AND ps_b.quantity <> 0
    ),
    matched AS (
      SELECT
        p.id,
        COUNT(*) OVER()::integer AS total_count,
        row_number() OVER (ORDER BY (CASE WHEN bs.product_id IS NOT NULL THEN 0 ELSE 1 END) ASC, %s) AS rn
      FROM public.products p
      LEFT JOIN branch_stocked bs ON bs.product_id = p.id
      WHERE p.company_id = $1
        AND p.deleted_at IS NULL
        AND (p.status = 'active' OR p.status IS NULL)
        AND ($2::boolean IS NULL OR p.is_core = $2)
        %s
      ORDER BY (CASE WHEN bs.product_id IS NOT NULL THEN 0 ELSE 1 END) ASC, %s
      LIMIT $3 OFFSET $4
    )
    SELECT
      p.id, p.company_id, p.name_ar, p.sku, p.part_number, p.brand, p.size, p.description,
      COALESCE(NULLIF(p.cost_price, 0), p.purchase_price, 0) AS purchase_price,
      COALESCE(p.sale_price, 0) AS sale_price,
      p.min_stock_level::numeric, p.unit, p.image_url, p.alternative_numbers, p.barcode,
      p.updated_at, p.created_at, p.status, p.category_id,
      CASE WHEN cat.id IS NOT NULL THEN jsonb_build_object('id', cat.id, 'name', cat.name) ELSE NULL::jsonb END AS category,
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'warehouse_id', ps.warehouse_id, 'quantity', ps.quantity,
            'warehouse_name', w.name_ar, 'location', w.location,
            'branch_id', w.branch_id, 'branch_name', b.name, 'branch_code', b.code
          )
          ORDER BY ($5::uuid IS NOT NULL AND w.branch_id = $5) DESC, ps.quantity DESC, w.name_ar ASC
        )
        FROM public.product_stock ps
        JOIN public.warehouses w ON w.id = ps.warehouse_id AND w.company_id = $1 AND w.deleted_at IS NULL
        LEFT JOIN public.branches b ON b.id = w.branch_id
        WHERE ps.product_id = p.id AND ps.company_id = $1
      ), '[]'::jsonb) AS stock,
      p.is_core,
      m.total_count
    FROM matched m
    JOIN public.products p ON p.id = m.id
    LEFT JOIN public.product_categories cat ON cat.id = p.category_id AND cat.company_id = $1
    ORDER BY m.rn ASC
  $f$, v_order_expr, v_term_clauses, v_order_expr);
  RETURN QUERY EXECUTE v_sql USING p_company_id, p_is_core, v_limit, v_offset, p_branch_id;
END;
$function$;
