-- ============================================================================
-- Migration: Harden stocktake accuracy & enforce zero duplicate adjustments
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Safeguards:
--   1) Unique partial index on journal_entries preventing any audit session
--      from ever posting more than one active 'stock_audit' /
--      'opening_stock_audit' journal entry.
--   2) Unique partial index on inventory_transactions preventing duplicate
--      stock adjustment rows for the same (company_id, reference_id, product_id)
--      when reference_type = 'stock_audit'.
--   3) Update finalize_audit_session(uuid, uuid, jsonb) (exact same signature,
--      zero overloads):
--        - Deduplicate p_items by product_id (latest entry wins via ord DESC)
--          so duplicate payload entries never double-adjust stock.
--        - Align unit cost formula EXACTLY with get_inventory_valuation():
--            COALESCE(NULLIF(ps.weighted_avg_cost, 0),
--                     NULLIF(p.cost_price, 0),
--                     p.purchase_price, 0)
--          eliminating WAC-vs-cost_price drift between GL 1200 and subledger.
--        - Preserve 4-decimal net adjustment rounding (threshold 0.0001) to
--          eliminate penny-rounding drift across dozens of audit sessions.
--        - Preserve all existing checks: auth, branch access, fiscal_year_id,
--          opening 3200 routing, auto-reconcile valid missing draft items,
--          app.rpc_authorized, and draft cleanup.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_je_active_posted_audit_family
  ON public.journal_entries (company_id, reference_id)
  WHERE reference_id IS NOT NULL
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
    AND reference_type IN ('stock_audit', 'opening_stock_audit');

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_txn_stock_audit_session_product
  ON public.inventory_transactions (company_id, reference_id, product_id)
  WHERE reference_type = 'stock_audit'
    AND reference_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.finalize_audit_session(
    p_session_id uuid,
    p_user_id uuid,
    p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_session RECORD;
    v_item JSONB;
    v_product_id UUID;
    v_new_qty NUMERIC;
    v_raw_qty NUMERIC;
    v_current_qty NUMERIC;
    v_wac NUMERIC;
    v_diff NUMERIC;
    v_adj_count INT := 0;
    v_product RECORD;
    v_txn_type TEXT;
    v_effective_user_id UUID;
    v_unit_cost NUMERIC;
    v_line_cost NUMERIC;
    v_total_adj_gain NUMERIC := 0;
    v_total_adj_loss NUMERIC := 0;
    v_inv_account_id UUID;
    v_adj_account_id UUID;
    v_branch_id UUID;
    v_journal_id UUID;
    v_fiscal_year_id UUID;
    v_net_adj NUMERIC;
    v_is_opening BOOLEAN := false;
    v_je_ref_type TEXT;
    v_je_desc TEXT;
    v_je_gain_desc TEXT;
    v_je_loss_desc TEXT;
BEGIN
    v_effective_user_id := auth.uid();

    IF v_effective_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_session
    FROM public.audit_sessions
    WHERE id = p_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'جلسة الجرد غير موجودة' USING ERRCODE = 'P0002';
    END IF;

    SELECT w.branch_id INTO v_branch_id
    FROM public.warehouses w
    WHERE w.id = v_session.warehouse_id AND w.company_id = v_session.company_id;

    PERFORM public.fn_assert_branch_access(v_session.company_id, v_branch_id);

    IF v_session.status <> 'active' THEN
        IF v_session.status = 'completed' THEN
            RETURN jsonb_build_object('status', 'already_completed', 'adjusted', 0);
        ELSE
            RAISE EXCEPTION 'لا يمكن اعتماد جلسة جرد ملغاة أو غير نشطة' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF NOT public.user_is_admin_or_manager(v_session.company_id) THEN
        RAISE EXCEPTION 'عذراً، لا تمتلك صلاحية اعتماد وترحيل الجرد' USING ERRCODE = '42501';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'بنود الاعتماد غير صالحة' USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(p_items) > 10000 THEN
        RAISE EXCEPTION 'عدد بنود الاعتماد يتجاوز الحد المسموح (10000)' USING ERRCODE = '22023';
    END IF;

    v_is_opening := (COALESCE(v_session.session_type, 'regular') = 'opening');

    -- Deduplicate by product_id (latest entry wins) so duplicate payload rows never double-adjust stock.
    FOR v_item IN
        SELECT elem
        FROM (
            SELECT DISTINCT ON (NULLIF(elem->>'product_id', '')::UUID)
                elem,
                ord
            FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
            WHERE (elem->>'counted_quantity') IS NOT NULL
              AND NULLIF(elem->>'product_id', '') IS NOT NULL
            ORDER BY NULLIF(elem->>'product_id', '')::UUID, ord DESC
        ) deduped
        ORDER BY deduped.ord
    LOOP
        v_product_id := (v_item->>'product_id')::UUID;
        v_raw_qty := (v_item->>'counted_quantity')::NUMERIC;

        IF v_raw_qty IS NULL
           OR v_raw_qty = 'NaN'::NUMERIC
           OR v_raw_qty = 'Infinity'::NUMERIC
           OR v_raw_qty = '-Infinity'::NUMERIC
           OR v_raw_qty < 0
           OR v_raw_qty > 1000000 THEN
            RAISE EXCEPTION 'كمية الجرد غير صالحة للمنتج %', v_product_id USING ERRCODE = '22023';
        END IF;

        -- Validate tenant ownership & active status first so deleted/foreign products are always rejected.
        SELECT id, purchase_price, cost_price INTO v_product
        FROM public.products
        WHERE id = v_product_id
          AND company_id = v_session.company_id
          AND deleted_at IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'المنتج غير موجود أو لا ينتمي لمنشأة جلسة الجرد' USING ERRCODE = '22023';
        END IF;

        SELECT quantity, weighted_avg_cost
        INTO v_current_qty, v_wac
        FROM public.product_stock
        WHERE company_id = v_session.company_id
          AND product_id = v_product_id
          AND warehouse_id = v_session.warehouse_id
        FOR UPDATE;

        IF NOT FOUND THEN
            v_current_qty := 0;
            v_wac := NULL;
        END IF;

        v_new_qty := v_raw_qty;

        -- Auto-reconcile valid missing draft/payload items into audit_items instead of aborting close.
        INSERT INTO public.audit_items (
            session_id,
            product_id,
            expected_quantity,
            counted_quantity,
            company_id,
            created_by,
            updated_at
        ) VALUES (
            p_session_id,
            v_product_id,
            COALESCE(v_current_qty, 0),
            v_new_qty,
            v_session.company_id,
            v_effective_user_id,
            timezone('utc'::text, now())
        )
        ON CONFLICT (session_id, product_id) DO UPDATE
        SET
            counted_quantity = EXCLUDED.counted_quantity,
            updated_at = timezone('utc'::text, now());

        v_diff := v_new_qty - v_current_qty;

        IF v_diff = 0 THEN
            INSERT INTO public.product_stock (product_id, warehouse_id, quantity, company_id, updated_by, updated_at)
            VALUES (
                v_product_id,
                v_session.warehouse_id,
                v_new_qty,
                v_session.company_id,
                v_effective_user_id,
                NOW()
            )
            ON CONFLICT (company_id, product_id, warehouse_id) DO NOTHING;
        ELSE
            -- Match get_inventory_valuation() formula identically so GL 1200 never drifts from subledger.
            v_unit_cost := COALESCE(NULLIF(v_wac, 0), NULLIF(v_product.cost_price, 0), v_product.purchase_price, 0);
            v_line_cost := ROUND(ABS(v_diff) * v_unit_cost, 4);
            v_txn_type := CASE WHEN v_diff > 0 THEN 'adj_in' ELSE 'adj_out' END;

            IF v_diff > 0 THEN
                v_total_adj_gain := v_total_adj_gain + v_line_cost;
            ELSE
                v_total_adj_loss := v_total_adj_loss + v_line_cost;
            END IF;

            INSERT INTO public.inventory_transactions (
                company_id, product_id, warehouse_id, quantity,
                unit_cost, total_cost, transaction_type,
                reference_type, reference_id, created_by
            ) VALUES (
                v_session.company_id,
                v_product_id,
                v_session.warehouse_id,
                ABS(v_diff),
                v_unit_cost,
                v_line_cost,
                v_txn_type,
                'stock_audit',
                p_session_id,
                v_effective_user_id
            );
        END IF;

        v_adj_count := v_adj_count + 1;
    END LOOP;

    v_net_adj := ROUND(v_total_adj_gain - v_total_adj_loss, 4);
    IF ABS(v_net_adj) >= 0.0001 THEN
        SELECT fy.id INTO v_fiscal_year_id
        FROM public.fiscal_years fy
        WHERE fy.company_id = v_session.company_id
          AND CURRENT_DATE BETWEEN fy.start_date AND fy.end_date
          AND fy.is_closed = false
        ORDER BY fy.start_date DESC
        LIMIT 1;

        IF v_fiscal_year_id IS NULL THEN
            RAISE EXCEPTION 'لا توجد سنة مالية مفتوحة تغطي تاريخ ترحيل تسوية الجرد (%)' , CURRENT_DATE
                USING ERRCODE = '22023';
        END IF;

        SELECT a.id INTO v_inv_account_id
        FROM public.accounts a
        WHERE a.company_id = v_session.company_id
          AND a.deleted_at IS NULL
          AND COALESCE(a.allow_posting, true) = true
          AND (a.code = '1200' OR a.code LIKE 'MZ-131%' OR a.code LIKE '131%')
        ORDER BY CASE WHEN a.code = '1200' THEN 0 ELSE 1 END, a.code
        LIMIT 1;

        IF v_is_opening THEN
            SELECT a.id INTO v_adj_account_id
            FROM public.accounts a
            WHERE a.company_id = v_session.company_id
              AND a.deleted_at IS NULL
              AND COALESCE(a.allow_posting, true) = true
              AND COALESCE(a.is_active, true) = true
              AND a.code = '3200'
            LIMIT 1;

            IF v_adj_account_id IS NULL THEN
                RAISE EXCEPTION 'لم يتم العثور على حساب الأرصدة الافتتاحية النشط (3200) لتوجيه الجرد الافتتاحي'
                    USING ERRCODE = 'P0002';
            END IF;

            v_je_ref_type := 'opening_stock_audit';
            v_je_desc := 'جرد افتتاحي — إثبات بضاعة أول المدة مقابل الأرصدة الافتتاحية (3200)';
            v_je_gain_desc := 'جرد مخزني افتتاحي — بضاعة أول المدة';
            v_je_loss_desc := 'تسوية عجز جرد مخزني افتتاحي';
        ELSE
            SELECT a.id INTO v_adj_account_id
            FROM public.accounts a
            WHERE a.company_id = v_session.company_id
              AND a.deleted_at IS NULL
              AND COALESCE(a.allow_posting, true) = true
              AND (a.code = '5200' OR a.code = '5100' OR a.code LIKE '50%')
            ORDER BY CASE WHEN a.code = '5200' THEN 0 WHEN a.code = '5100' THEN 1 ELSE 2 END, a.code
            LIMIT 1;

            v_je_ref_type := 'stock_audit';
            v_je_desc := 'تسوية فروقات الجرد المخزني';
            v_je_gain_desc := 'فائض جرد مخزني';
            v_je_loss_desc := 'عجز جرد مخزني';
        END IF;

        IF v_inv_account_id IS NOT NULL AND v_adj_account_id IS NOT NULL THEN
            PERFORM set_config('app.rpc_authorized', 'true', true);

            INSERT INTO public.journal_entries (
                company_id, branch_id, fiscal_year_id, entry_date, description, reference_type, reference_id, status, created_by
            ) VALUES (
                v_session.company_id,
                v_branch_id,
                v_fiscal_year_id,
                CURRENT_DATE,
                v_je_desc,
                v_je_ref_type,
                p_session_id,
                'draft',
                v_effective_user_id
            ) RETURNING id INTO v_journal_id;

            IF v_net_adj > 0 THEN
                INSERT INTO public.journal_entry_lines (
                    journal_entry_id, account_id, debit_amount, credit_amount, description, company_id, branch_id
                ) VALUES
                    (v_journal_id, v_inv_account_id, v_net_adj, 0, v_je_gain_desc, v_session.company_id, v_branch_id),
                    (v_journal_id, v_adj_account_id, 0, v_net_adj, v_je_gain_desc, v_session.company_id, v_branch_id);
            ELSE
                INSERT INTO public.journal_entry_lines (
                    journal_entry_id, account_id, debit_amount, credit_amount, description, company_id, branch_id
                ) VALUES
                    (v_journal_id, v_adj_account_id, ABS(v_net_adj), 0, v_je_loss_desc, v_session.company_id, v_branch_id),
                    (v_journal_id, v_inv_account_id, 0, ABS(v_net_adj), v_je_loss_desc, v_session.company_id, v_branch_id);
            END IF;

            UPDATE public.journal_entries SET status = 'posted' WHERE id = v_journal_id;
        END IF;
    END IF;

    UPDATE public.audit_sessions
    SET status = 'completed',
        completed_at = NOW(),
        completed_by = v_effective_user_id
    WHERE id = p_session_id;

    UPDATE public.inventory_session_drafts
    SET items = '[]'::jsonb, updated_at = NOW()
    WHERE session_id = p_session_id;

    RETURN jsonb_build_object(
        'status', 'completed',
        'session_type', COALESCE(v_session.session_type, 'regular'),
        'adjusted', v_adj_count,
        'journal_id', v_journal_id
    );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.finalize_audit_session(uuid, uuid, jsonb) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_audit_session(uuid, uuid, jsonb) TO authenticated;
