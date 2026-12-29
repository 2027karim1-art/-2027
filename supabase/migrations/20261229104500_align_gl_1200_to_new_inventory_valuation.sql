-- ============================================================================
-- Migration: Align GL Inventory (1200) to actual new physical stock valuation
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Rationale:
--   User requested GL 1200 to reflect ONLY the new counted inventory value.
--   Previously GL 1200 held 3,074,344.4358 SAR (90.8% from Wave 78 opening
--   entries #39236/#39239 totaling 2,791,475.62 SAR based on wiped old stock,
--   plus 162,119.83 SAR pre-reset drift), while actual subledger valuation
--   per get_inventory_valuation() is 120,748.9898 SAR (فرع وائل) and 0.0000
--   (فرع محمد & فرع غمدان).
-- Method:
--   Immutable, branch-scoped adjustment JEs in open fiscal year 2026:
--     - Computes exact delta (v_gl - v_subledger) dynamically per branch
--       matching get_inventory_valuation() formula.
--     - Posts DR 3200 / CR 1200 (or reverse if negative) with deterministic
--       reference_id for strict idempotency. Zero edits/deletes to posted JEs.
-- ============================================================================

DO $$
DECLARE
  v_company_id     CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id       CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fiscal_year_id CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_acc_1200       uuid;
  v_acc_3200       uuid;
  v_branch         RECORD;
  v_gl             numeric(18, 4);
  v_subledger      numeric(18, 4);
  v_diff           numeric(18, 4);
  v_je_id          uuid;
  v_ref_id         uuid;
BEGIN
  SELECT id INTO v_acc_1200
  FROM public.accounts
  WHERE company_id = v_company_id AND code = '1200' AND deleted_at IS NULL
  LIMIT 1;

  SELECT id INTO v_acc_3200
  FROM public.accounts
  WHERE company_id = v_company_id AND code = '3200' AND deleted_at IS NULL
  LIMIT 1;

  IF v_acc_1200 IS NULL OR v_acc_3200 IS NULL THEN
    RAISE EXCEPTION 'Required accounts 1200 or 3200 not found for company %', v_company_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.fiscal_years
    WHERE id = v_fiscal_year_id AND company_id = v_company_id AND is_closed = false
  ) THEN
    RAISE EXCEPTION 'Fiscal year % is not open', v_fiscal_year_id;
  END IF;

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  FOR v_branch IN
    SELECT * FROM (VALUES
      ('d8771318-20f8-4260-9ac6-e40c3378a5e1'::uuid, 'فرع وائل النظاري', 'a1b2c3d4-1200-3200-0001-000000000001'::uuid),
      ('746cc6b9-9d30-4c5a-b519-e98407d7dea5'::uuid, 'فرع محمد النظاري', 'a1b2c3d4-1200-3200-0002-000000000002'::uuid),
      ('9c2e5d71-3a8f-4b6c-8d24-1e7f0a9b6c58'::uuid, 'فرع غمدان',       'a1b2c3d4-1200-3200-0003-000000000003'::uuid)
    ) AS b(branch_id, branch_name, ref_id)
  LOOP
    v_ref_id := v_branch.ref_id;

    -- Idempotency guard: never adjust the same branch twice
    IF EXISTS (
      SELECT 1 FROM public.journal_entries
      WHERE company_id = v_company_id
        AND reference_type = 'inventory_opening_alignment'
        AND reference_id = v_ref_id
    ) THEN
      CONTINUE;
    END IF;

    SELECT ROUND(COALESCE(SUM(jel.debit_amount - jel.credit_amount), 0), 4)
    INTO v_gl
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    WHERE je.company_id = v_company_id
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND jel.deleted_at IS NULL
      AND COALESCE(jel.branch_id, je.branch_id) = v_branch.branch_id
      AND jel.account_id = v_acc_1200;

    SELECT ROUND(COALESCE(SUM(
      ps.quantity * COALESCE(NULLIF(ps.weighted_avg_cost, 0), NULLIF(p.cost_price, 0), p.purchase_price, 0)
    ), 0), 4)
    INTO v_subledger
    FROM public.product_stock ps
    JOIN public.warehouses w ON w.id = ps.warehouse_id AND w.deleted_at IS NULL
    JOIN public.products p ON p.id = ps.product_id AND p.deleted_at IS NULL
    WHERE ps.company_id = v_company_id
      AND w.branch_id = v_branch.branch_id;

    v_diff := ROUND(v_gl - v_subledger, 4);

    IF ABS(v_diff) < 0.0001 THEN
      CONTINUE;
    END IF;

    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_company_id,
      v_branch.branch_id,
      v_fiscal_year_id,
      CURRENT_DATE,
      format(
        'تسوية ومطابقة رصيد المخزون (1200) مع قيمة المخزون الفعلي الجديد (%s — من %s إلى %s ر.س) مقابل الأرصدة الافتتاحية (3200)',
        v_branch.branch_name, v_gl::text, v_subledger::text
      ),
      'inventory_opening_alignment',
      v_ref_id,
      'draft',
      v_owner_id
    ) RETURNING id INTO v_je_id;

    IF v_diff > 0 THEN
      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, debit_amount, credit_amount,
        description, currency_code, foreign_amount, exchange_rate,
        company_id, branch_id
      ) VALUES
        (v_je_id, v_acc_3200, v_diff, 0,
         format('عكس رصيد المخزون القديم غير الموجود فعلياً (%s)', v_branch.branch_name),
         'SAR', v_diff, 1, v_company_id, v_branch.branch_id),
        (v_je_id, v_acc_1200, 0, v_diff,
         format('مطابقة دفتر الأستاذ مع قيمة المخزون الفعلي الجديد (%s)', v_branch.branch_name),
         'SAR', v_diff, 1, v_company_id, v_branch.branch_id);
    ELSE
      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, debit_amount, credit_amount,
        description, currency_code, foreign_amount, exchange_rate,
        company_id, branch_id
      ) VALUES
        (v_je_id, v_acc_1200, ABS(v_diff), 0,
         format('مطابقة دفتر الأستاذ مع قيمة المخزون الفعلي الجديد (%s)', v_branch.branch_name),
         'SAR', ABS(v_diff), 1, v_company_id, v_branch.branch_id),
        (v_je_id, v_acc_3200, 0, ABS(v_diff),
         format('إثبات فرق المخزون الفعلي مقابل الأرصدة الافتتاحية (%s)', v_branch.branch_name),
         'SAR', ABS(v_diff), 1, v_company_id, v_branch.branch_id);
    END IF;

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END LOOP;
END $$;
