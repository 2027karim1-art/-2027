-- ============================================================================
-- Migration: Auto-reconcile valid missing draft items into audit_items
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Root Cause:
--   1) save_audit_progress() previously wrote optimistic items into
--      inventory_session_drafts without inserting valid company products into
--      audit_items, leaving orphan draft items in `missing_product_ids`.
--   2) finalize_audit_session() then failed with ERRCODE 22023
--      ("المنتج % غير مرصود في بنود جلسة الجرد") when closing the session.
-- Fix (zero SQL overloads — exact existing signatures preserved):
--   1) save_audit_progress(uuid, jsonb):
--        - updates existing audit_items rows (preserving IS DISTINCT FROM guard)
--        - auto-inserts any missing product_id that exists in public.products
--          for the session's company (deleted_at IS NULL), using current
--          warehouse product_stock as expected_quantity
--        - only invalid / deleted / cross-tenant product IDs remain in
--          missing_product_ids and are excluded from inventory_session_drafts
--        - returns inserted_count alongside existing keys
--   2) finalize_audit_session(uuid, uuid, jsonb):
--        - preserves 100% of live DB checks (branch access, fiscal_year_id,
--          opening stocktake 3200 routing, app.rpc_authorized, draft cleanup)
--        - validates product belongs to session company & not deleted FIRST,
--          then auto-inserts valid missing products into audit_items instead
--          of blocking finalization
-- ============================================================================

CREATE OR REPLACE FUNCTION public.save_audit_progress(p_session_id uuid, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_session record;
    v_user_id uuid;
    v_updated_count integer := 0;
    v_inserted_count integer := 0;
    v_missing_product_ids jsonb := '[]'::jsonb;
    v_clean_items jsonb := '[]'::jsonb;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    SELECT s.id, s.warehouse_id, s.company_id, s.status, w.branch_id
    INTO v_session
    FROM public.audit_sessions s
    JOIN public.warehouses w ON w.id = s.warehouse_id AND w.company_id = s.company_id
    WHERE s.id = p_session_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'جلسة الجرد غير موجودة' USING ERRCODE = 'P0002';
    END IF;

    PERFORM public.fn_assert_branch_access(v_session.company_id, v_session.branch_id);

    IF v_session.status <> 'active' THEN
        IF v_session.status = 'completed' THEN
            RAISE EXCEPTION 'لا يمكن تعديل كميات جلسة جرد مكتملة' USING ERRCODE = '22023';
        ELSE
            RAISE EXCEPTION 'لا يمكن تعديل كميات جلسة جرد ملغاة أو غير نشطة' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF NOT public.user_is_admin_or_manager(v_session.company_id) THEN
        RAISE EXCEPTION 'عذراً، لا تمتلك صلاحية تعديل كميات الجرد' USING ERRCODE = '42501';
    END IF;

    IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' AND jsonb_array_length(p_items) > 0 THEN
        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_items) elem
            WHERE elem->>'counted_quantity' IS NOT NULL
              AND elem->>'counted_quantity' <> ''
              AND (
                    (elem->>'counted_quantity')::numeric < 0
                 OR (elem->>'counted_quantity')::numeric = 'NaN'::numeric
                 OR (elem->>'counted_quantity')::numeric = 'Infinity'::numeric
                 OR (elem->>'counted_quantity')::numeric > 1000000
              )
        ) THEN
            RAISE EXCEPTION 'كمية الجرد غير صالحة (يجب أن تكون بين 0 و 1000000)' USING ERRCODE = '22023';
        END IF;

        -- 1) Update existing rows whose counted_quantity actually changed (prevents Realtime storms).
        WITH parsed_items AS (
            SELECT DISTINCT ON (
                COALESCE(NULLIF(elem->>'id', '')::uuid, NULLIF(elem->>'product_id', '')::uuid)
            )
                NULLIF(elem->>'id', '')::uuid AS item_id,
                NULLIF(elem->>'product_id', '')::uuid AS product_id,
                CASE
                    WHEN elem->>'counted_quantity' IS NULL OR elem->>'counted_quantity' = '' THEN NULL
                    ELSE (elem->>'counted_quantity')::numeric
                END AS counted_qty,
                ord
            FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
            WHERE NULLIF(elem->>'id', '') IS NOT NULL OR NULLIF(elem->>'product_id', '') IS NOT NULL
            ORDER BY COALESCE(NULLIF(elem->>'id', '')::uuid, NULLIF(elem->>'product_id', '')::uuid), ord DESC
        )
        UPDATE public.audit_items ai
        SET
            counted_quantity = pi.counted_qty,
            updated_at = timezone('utc'::text, now())
        FROM parsed_items pi
        WHERE ai.session_id = p_session_id
          AND (
              (pi.item_id IS NOT NULL AND ai.id = pi.item_id)
              OR (pi.item_id IS NULL AND pi.product_id IS NOT NULL AND ai.product_id = pi.product_id)
          )
          AND ai.counted_quantity IS DISTINCT FROM pi.counted_qty;

        GET DIAGNOSTICS v_updated_count = ROW_COUNT;

        -- 2) Auto-reconcile any missing product_id that is a valid active product of this company.
        --    Prevents optimistic draft items from ever being stranded outside audit_items.
        WITH missing_candidates AS (
            SELECT DISTINCT ON (pi.product_id)
                pi.product_id,
                pi.counted_qty
            FROM (
                SELECT
                    NULLIF(elem->>'product_id', '')::uuid AS product_id,
                    CASE
                        WHEN elem->>'counted_quantity' IS NULL OR elem->>'counted_quantity' = '' THEN NULL
                        ELSE (elem->>'counted_quantity')::numeric
                    END AS counted_qty,
                    ord
                FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
            ) pi
            WHERE pi.product_id IS NOT NULL
            ORDER BY pi.product_id, pi.ord DESC
        )
        INSERT INTO public.audit_items (
            session_id,
            product_id,
            expected_quantity,
            counted_quantity,
            company_id,
            created_by,
            updated_at
        )
        SELECT
            p_session_id,
            mc.product_id,
            COALESCE(ps.quantity, 0),
            mc.counted_qty,
            v_session.company_id,
            v_user_id,
            timezone('utc'::text, now())
        FROM missing_candidates mc
        JOIN public.products p
          ON p.id = mc.product_id
         AND p.company_id = v_session.company_id
         AND p.deleted_at IS NULL
        LEFT JOIN public.product_stock ps
          ON ps.company_id = v_session.company_id
         AND ps.warehouse_id = v_session.warehouse_id
         AND ps.product_id = mc.product_id
        WHERE NOT EXISTS (
            SELECT 1 FROM public.audit_items ai
            WHERE ai.session_id = p_session_id AND ai.product_id = mc.product_id
        )
        ON CONFLICT (session_id, product_id) DO UPDATE
        SET
            counted_quantity = EXCLUDED.counted_quantity,
            updated_at = timezone('utc'::text, now())
        WHERE public.audit_items.counted_quantity IS DISTINCT FROM EXCLUDED.counted_quantity;

        GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

        -- 3) Report only truly invalid / deleted / cross-tenant product_ids still absent from audit_items.
        SELECT COALESCE(jsonb_agg(DISTINCT pi.product_id::text), '[]'::jsonb)
        INTO v_missing_product_ids
        FROM (
            SELECT NULLIF(elem->>'product_id', '')::uuid AS product_id
            FROM jsonb_array_elements(p_items) elem
        ) pi
        WHERE pi.product_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM public.audit_items ai
              WHERE ai.session_id = p_session_id AND ai.product_id = pi.product_id
          );

        -- 4) Sync clean draft items only (never poison inventory_session_drafts with unverified IDs).
        IF jsonb_array_length(v_missing_product_ids) = 0 THEN
            v_clean_items := p_items;
        ELSE
            SELECT COALESCE(jsonb_agg(elem ORDER BY ord), '[]'::jsonb)
            INTO v_clean_items
            FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(elem, ord)
            WHERE NULLIF(elem->>'product_id', '') IS NULL
               OR NOT (v_missing_product_ids ? (NULLIF(elem->>'product_id', '')::uuid)::text);
        END IF;

        INSERT INTO public.inventory_session_drafts (session_id, warehouse_id, items, updated_at)
        VALUES (p_session_id, v_session.warehouse_id, v_clean_items, timezone('utc'::text, now()))
        ON CONFLICT (session_id) DO UPDATE
        SET items = EXCLUDED.items, updated_at = EXCLUDED.updated_at
        WHERE inventory_session_drafts.items IS DISTINCT FROM EXCLUDED.items;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'session_id', p_session_id,
        'updated_count', v_updated_count,
        'inserted_count', v_inserted_count,
        'missing_product_ids', v_missing_product_ids
    );
END;
$function$;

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

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        IF (v_item->>'counted_quantity') IS NULL OR (v_item->>'product_id') IS NULL THEN
            CONTINUE;
        END IF;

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
        SELECT id INTO v_product
        FROM public.products
        WHERE id = v_product_id
          AND company_id = v_session.company_id
          AND deleted_at IS NULL;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'المنتج غير موجود أو لا ينتمي لمنشأة جلسة الجرد' USING ERRCODE = '22023';
        END IF;

        SELECT quantity INTO v_current_qty
        FROM public.product_stock
        WHERE company_id = v_session.company_id
          AND product_id = v_product_id
          AND warehouse_id = v_session.warehouse_id
        FOR UPDATE;

        IF NOT FOUND THEN
            v_current_qty := 0;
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
            SELECT id, purchase_price, cost_price INTO v_product
            FROM public.products
            WHERE id = v_product_id;

            v_unit_cost := COALESCE(NULLIF(v_product.cost_price, 0), v_product.purchase_price, 0);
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

    v_net_adj := ROUND(v_total_adj_gain - v_total_adj_loss, 2);
    IF ABS(v_net_adj) > 0.01 THEN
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

REVOKE EXECUTE ON FUNCTION public.save_audit_progress(uuid, jsonb) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_audit_progress(uuid, jsonb) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.finalize_audit_session(uuid, uuid, jsonb) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_audit_session(uuid, uuid, jsonb) TO authenticated;
