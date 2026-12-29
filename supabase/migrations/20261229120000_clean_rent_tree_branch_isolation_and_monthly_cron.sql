-- ============================================================================
-- Migration: Restructure rent COA tree, enforce strict branch isolation for
--            rents/freight/expenses, remove duplicate rent accounts, and
--            re-enable automated month-end rent accruals (Wael branch)
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Highlights:
--   1) Rent COA Hierarchy under 321102:
--        3211020003  مصروف الإيجارات (parent header; allow_posting=false)
--          ├── 3211020011  إيجار المحل الرئيسي — فرع وائل
--          ├── 3211020021  إيجار مخزن بن عقيل — فرع وائل
--          ├── 3211020022  إيجار محل ومخزن — فرع غمدان
--          └── 3211020024  إيجار المحل الرئيسي — فرع محمد
--      Reclassifies 705.90 SAR from parent 3211020003 -> 3211020021 so the
--      header account holds 0.00 direct balance (immutable JE).
--   2) Soft-deletes unused duplicate rent accounts (1161010001, 4212020006)
--      and freezes legacy MZ- rent accounts (MZ-121556, MZ-1211209) from new
--      postings while keeping full history readable.
--   3) Strict per-branch isolation for ALL expense_categories (rents, freight,
--      operating, payroll, owner_draw): zero NULL branch_id templates left.
--   4) Re-seeds recurring_rent_schedules for Wael branch starting 2027-01-01
--      (Dec 2026 already posted by JE#8199 & JE#8201) crediting 2141020002
--      (إيجارات مستحقة غير مدفوعة) with landlord party_id so cash bonds AND
--      credit goods withdrawals both settle seamlessly in the same statement.
--      Re-schedules pg_cron job 'wael-branch-monthly-rent-accrual'.
-- ============================================================================

DO $$
DECLARE
  v_cid           CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id      CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fy_2026       CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_br_wael       CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1';
  v_br_ghamdan    CONSTANT uuid := '9c2e5d71-3a8f-4b6c-8d24-1e7f0a9b6c58';
  v_br_moh        CONSTANT uuid := '746cc6b9-9d30-4c5a-b519-e98407d7dea5';
  v_party_shop    CONSTANT uuid := 'a1be0811-bdc8-4188-ba83-b373a8ab214a';
  v_party_aqeel   CONSTANT uuid := '1f5c32af-5eab-4a39-9b07-fdb516d8137f';
  v_reclass_ref   CONSTANT uuid := 'a1b2c3d4-3211-0003-0021-000000070590';
  v_acc_parent    uuid;
  v_acc_wael_shop uuid;
  v_acc_wael_aq   uuid;
  v_acc_ghamdan   uuid;
  v_acc_moh       uuid;
  v_acc_accrued   uuid;
  v_acc_freight   uuid;
  v_acc_321102    uuid;
  v_je_id         uuid;
  v_parent_net    numeric(18, 4);
  v_br            uuid;
  v_cat           RECORD;
  v_existing_job  bigint;
BEGIN
  SELECT id INTO v_acc_321102    FROM public.accounts WHERE company_id = v_cid AND code = '321102'     AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_parent    FROM public.accounts WHERE company_id = v_cid AND code = '3211020003' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_wael_shop FROM public.accounts WHERE company_id = v_cid AND code = '3211020011' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_wael_aq   FROM public.accounts WHERE company_id = v_cid AND code = '3211020021' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_ghamdan   FROM public.accounts WHERE company_id = v_cid AND code = '3211020022' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_accrued   FROM public.accounts WHERE company_id = v_cid AND code = '2141020002' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_freight   FROM public.accounts WHERE company_id = v_cid AND code = '3211020023' AND deleted_at IS NULL LIMIT 1;

  IF v_acc_parent IS NULL OR v_acc_wael_shop IS NULL OR v_acc_wael_aq IS NULL OR v_acc_ghamdan IS NULL OR v_acc_accrued IS NULL THEN
    RAISE EXCEPTION 'Missing core rent accounts under 321102 / 2141020002';
  END IF;

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  -- 1) Reclassify any direct balance on parent 3211020003 -> 3211020021 (Bin Aqeel Wael)
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'rent_tree_reclassification'
      AND reference_id = v_reclass_ref
  ) THEN
    SELECT ROUND(COALESCE(SUM(jl.debit_amount - jl.credit_amount), 0), 4)
    INTO v_parent_net
    FROM public.journal_entry_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    WHERE je.company_id = v_cid
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND jl.deleted_at IS NULL
      AND jl.account_id = v_acc_parent;

    IF v_parent_net > 0 THEN
      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id, entry_date, description,
        reference_type, reference_id, status, created_by
      ) VALUES (
        v_cid, v_br_wael, v_fy_2026, CURRENT_DATE,
        'نقل رصيد إيجار مخزن بن عقيل من الحساب الرئيسي (3211020003) إلى الحساب الفرعي المخصص لفرع وائل (3211020021)',
        'rent_tree_reclassification', v_reclass_ref, 'draft', v_owner_id
      ) RETURNING id INTO v_je_id;

      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, debit_amount, credit_amount,
        description, currency_code, foreign_amount, exchange_rate,
        company_id, branch_id
      ) VALUES
        (v_je_id, v_acc_wael_aq, v_parent_net, 0,
         'إيجار مخزن بن عقيل — فرع وائل (تجميع من 3211020003)', 'SAR', v_parent_net, 1, v_cid, v_br_wael),
        (v_je_id, v_acc_parent, 0, v_parent_net,
         'تصفير الحساب التجميعي الرئيسي للإيجارات (3211020003)', 'SAR', v_parent_net, 1, v_cid, v_br_wael);

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
    END IF;
  END IF;

  -- 2) Create clean header/parent account 3211020030 (0 historical JEs) under 321102,
  --    freeze legacy 3211020003 (0.00 net after reclass), and reparent all 4 branch rent accounts.
  SELECT id INTO v_acc_moh
  FROM public.accounts
  WHERE company_id = v_cid AND code = '3211020030'
  LIMIT 1;

  IF v_acc_moh IS NULL THEN
    INSERT INTO public.accounts (
      company_id, code, name_ar, type, parent_id, currency_code,
      is_system, is_active, allow_posting
    ) VALUES (
      v_cid, '3211020030', 'مصروف الإيجارات (رئيسي)', 'expense',
      v_acc_321102, 'SAR', false, true, false
    ) RETURNING id INTO v_acc_moh;
  END IF;

  -- Freeze old 3211020003 (now 0.00 net balance; keep history readable, block new postings)
  UPDATE public.accounts
  SET name_ar = 'الايجارات (سابق — موقوف)',
      is_active = false,
      allow_posting = false,
      updated_at = NOW()
  WHERE id = v_acc_parent;

  -- Repoint v_acc_parent variable to the clean grouping header 3211020030
  v_acc_parent := v_acc_moh;
  v_acc_moh := NULL;

  UPDATE public.accounts
  SET name_ar = 'إيجار المحل الرئيسي — فرع وائل',
      parent_id = v_acc_parent,
      is_active = true,
      allow_posting = true,
      updated_at = NOW()
  WHERE id = v_acc_wael_shop;

  UPDATE public.accounts
  SET name_ar = 'إيجار مخزن بن عقيل — فرع وائل',
      parent_id = v_acc_parent,
      is_active = true,
      allow_posting = true,
      updated_at = NOW()
  WHERE id = v_acc_wael_aq;

  UPDATE public.accounts
  SET name_ar = 'إيجار محل ومخزن — فرع غمدان',
      parent_id = v_acc_parent,
      is_active = true,
      allow_posting = true,
      updated_at = NOW()
  WHERE id = v_acc_ghamdan;

  SELECT id INTO v_acc_moh
  FROM public.accounts
  WHERE company_id = v_cid AND code = '3211020024'
  LIMIT 1;

  IF v_acc_moh IS NULL THEN
    INSERT INTO public.accounts (
      company_id, code, name_ar, type, parent_id, currency_code,
      is_system, is_active, allow_posting
    ) VALUES (
      v_cid, '3211020024', 'إيجار المحل الرئيسي — فرع محمد', 'expense',
      v_acc_parent, 'SAR', false, true, true
    ) RETURNING id INTO v_acc_moh;
  ELSE
    UPDATE public.accounts
    SET name_ar = 'إيجار المحل الرئيسي — فرع محمد',
        parent_id = v_acc_parent,
        is_active = true,
        allow_posting = true,
        deleted_at = NULL,
        updated_at = NOW()
    WHERE id = v_acc_moh;
  END IF;

  -- 3) Soft-delete unused duplicate rent accounts (0 posted JEs, is_system=false)
  UPDATE public.accounts
  SET deleted_at = NOW(),
      is_active = false,
      allow_posting = false,
      updated_at = NOW()
  WHERE company_id = v_cid
    AND code IN ('1161010001', '4212020006')
    AND deleted_at IS NULL
    AND COALESCE(is_system, false) = false
    AND NOT EXISTS (
      SELECT 1 FROM public.journal_entry_lines jl
      WHERE jl.account_id = accounts.id AND jl.deleted_at IS NULL
    );

  -- 4) Freeze legacy MZ- rent accounts from new postings (keep full history intact)
  UPDATE public.accounts
  SET is_active = false,
      allow_posting = false,
      updated_at = NOW()
  WHERE company_id = v_cid
    AND code IN ('MZ-121556', 'MZ-1211209')
    AND deleted_at IS NULL;

  -- 5) Strict branch isolation for ALL expense_categories (rents, freight, operating, payroll)
  --    a) Soft-delete duplicate/broken rent categories (0 expenses)
  UPDATE public.expense_categories
  SET deleted_at = NOW(), is_archived = true, updated_at = NOW()
  WHERE company_id = v_cid
    AND deleted_at IS NULL
    AND (
      name = 'إيجارات المحل والسحبيات'
      OR (name = 'ايجار المحل' AND account_id IS NULL AND branch_id = v_br_ghamdan)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.expenses e
      WHERE e.category_id = expense_categories.id AND e.deleted_at IS NULL
    );

  --    b) Align existing rent categories to their exact branch + sub-account
  UPDATE public.expense_categories
  SET name = 'إيجار المحل الرئيسي — فرع وائل',
      account_id = v_acc_wael_shop,
      branch_id = v_br_wael,
      category_group = 'rent',
      default_amount = 1100.00,
      default_currency = 'SAR',
      updated_at = NOW()
  WHERE company_id = v_cid
    AND branch_id = v_br_wael
    AND category_group = 'rent'
    AND account_id = v_acc_wael_shop
    AND deleted_at IS NULL;

  UPDATE public.expense_categories
  SET name = 'إيجار مخزن بن عقيل — فرع وائل',
      account_id = v_acc_wael_aq,
      branch_id = v_br_wael,
      category_group = 'rent',
      default_amount = 100000.00,
      default_currency = 'YER',
      updated_at = NOW()
  WHERE company_id = v_cid
    AND branch_id = v_br_wael
    AND category_group = 'rent'
    AND account_id = v_acc_wael_aq
    AND deleted_at IS NULL;

  UPDATE public.expense_categories
  SET name = 'إيجار محل ومخزن — فرع غمدان',
      account_id = v_acc_ghamdan,
      branch_id = v_br_ghamdan,
      category_group = 'rent',
      default_amount = 2000.00,
      default_currency = 'SAR',
      updated_at = NOW()
  WHERE company_id = v_cid
    AND branch_id = v_br_ghamdan
    AND category_group = 'rent'
    AND account_id = v_acc_ghamdan
    AND deleted_at IS NULL;

  INSERT INTO public.expense_categories (
    company_id, branch_id, name, category_group, account_id, is_system, is_archived, color
  )
  SELECT v_cid, v_br_moh, 'إيجار المحل الرئيسي — فرع محمد', 'rent', v_acc_moh, false, false, '#059669'
  WHERE NOT EXISTS (
    SELECT 1 FROM public.expense_categories
    WHERE company_id = v_cid AND branch_id = v_br_moh AND account_id = v_acc_moh AND deleted_at IS NULL
  );

  --    c) Assign shared (branch_id IS NULL) categories that have Wael-only expenses directly to Wael,
  --       and ensure Ghamdan & Mohammed get their own separate copies (zero shared categories left).
  FOR v_cat IN
    SELECT * FROM public.expense_categories
    WHERE company_id = v_cid AND deleted_at IS NULL AND branch_id IS NULL
  LOOP
    -- First create per-branch copies for every branch that doesn't already have this category name
    FOREACH v_br IN ARRAY ARRAY[v_br_wael, v_br_ghamdan, v_br_moh]
    LOOP
      -- If original already has expenses in Wael, assign the original itself to Wael below
      IF v_br = v_br_wael AND EXISTS (
        SELECT 1 FROM public.expenses e
        WHERE e.category_id = v_cat.id AND e.deleted_at IS NULL AND e.branch_id = v_br_wael
      ) THEN
        CONTINUE;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM public.expense_categories ec
        WHERE ec.company_id = v_cid
          AND ec.branch_id = v_br
          AND ec.deleted_at IS NULL
          AND ec.name = v_cat.name
      ) THEN
        INSERT INTO public.expense_categories (
          company_id, branch_id, name, description, color, account_id,
          category_group, default_amount, default_currency, is_system, is_archived
        ) VALUES (
          v_cid, v_br, v_cat.name, v_cat.description, v_cat.color,
          CASE WHEN v_cat.category_group = 'freight' THEN COALESCE(v_acc_freight, v_cat.account_id) ELSE v_cat.account_id END,
          v_cat.category_group, v_cat.default_amount, v_cat.default_currency,
          false, false
        );
      END IF;
    END LOOP;

    -- Assign original to Wael if it has Wael expenses, otherwise soft-delete the shared NULL template
    IF EXISTS (
      SELECT 1 FROM public.expenses e
      WHERE e.category_id = v_cat.id AND e.deleted_at IS NULL AND e.branch_id = v_br_wael
    ) THEN
      UPDATE public.expense_categories
      SET branch_id = v_br_wael, updated_at = NOW()
      WHERE id = v_cat.id;
    ELSE
      UPDATE public.expense_categories
      SET deleted_at = NOW(), is_archived = true, updated_at = NOW()
      WHERE id = v_cat.id;
    END IF;
  END LOOP;

  -- 6) Allow landlord party_id on accrued rent liability 2141020002 (keeps rent payable
  --    separate from trade suppliers 2100 while uniting accrual/cash/goods on party statement)
  --    and ensure open fiscal year 2027 exists before 2027-01-31 cron run.
  IF NOT EXISTS (
    SELECT 1 FROM public.fiscal_years
    WHERE company_id = v_cid AND '2027-01-01'::date BETWEEN start_date AND end_date
  ) THEN
    INSERT INTO public.fiscal_years (company_id, name, start_date, end_date, is_closed)
    VALUES (v_cid, '2027', '2027-01-01', '2027-12-31', false);
  END IF;

  -- 7) Re-seed automated monthly rent schedules for فرع وائل النظاري starting 2027-01-01
  --    (December 2026 already posted by JE #8199 & JE #8201 — zero double-posting!)
  --    Credit goes to 2141020002 (إيجارات مستحقة غير مدفوعة) with landlord party_id so:
  --      - Cash payment bonds (سند صرف) deduct from the landlord's balance
  --      - Credit sales invoices (سحب بضاعة) ALSO deduct from the landlord's balance!
  INSERT INTO public.recurring_rent_schedules (
    company_id, branch_id, name, amount, currency_code,
    debit_account_id, credit_account_id, party_id,
    is_active, start_date, notes, created_by
  ) VALUES
    (
      v_cid, v_br_wael, 'إيجار المحل الرئيسي — فرع وائل',
      1100.00, 'SAR', v_acc_wael_shop, v_acc_accrued, v_party_shop,
      true, '2027-01-01',
      'استحقاق شهري تلقائي نهاية كل شهر — فرع وائل النظاري (1,100 ر.س)؛ يُخصم منه السداد النقدي ومسحوبات البضاعة من كشف حساب المؤجر',
      v_owner_id
    ),
    (
      v_cid, v_br_wael, 'إيجار مخزن بن عقيل — فرع وائل',
      100000.00, 'YER', v_acc_wael_aq, v_acc_accrued, v_party_aqeel,
      true, '2027-01-01',
      'استحقاق شهري تلقائي نهاية كل شهر — فرع وائل النظاري (100,000 ر.ي)؛ يُخصم منه السداد النقدي ومسحوبات البضاعة من كشف حساب المؤجر',
      v_owner_id
    )
  ON CONFLICT (company_id, branch_id, name) DO UPDATE SET
    amount = EXCLUDED.amount,
    currency_code = EXCLUDED.currency_code,
    debit_account_id = EXCLUDED.debit_account_id,
    credit_account_id = EXCLUDED.credit_account_id,
    party_id = EXCLUDED.party_id,
    is_active = true,
    start_date = EXCLUDED.start_date,
    notes = EXCLUDED.notes,
    updated_at = NOW();

  -- 8) Schedule / refresh pg_cron job for exact month-end execution (23:55 Asia/Riyadh = 20:55 UTC)
  SELECT jobid INTO v_existing_job
  FROM cron.job
  WHERE jobname = 'wael-branch-monthly-rent-accrual'
  LIMIT 1;

  IF v_existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(v_existing_job);
  END IF;

  PERFORM cron.schedule(
    'wael-branch-monthly-rent-accrual',
    '55 20 28-31 * *',
    $cron$SELECT public.post_due_monthly_rents(NULL, false);$cron$
  );
END $$;

-- Update party_id allowlist so accrued rent liability 2141020002 can track landlord party_id cleanly.
CREATE OR REPLACE FUNCTION public.fn_enforce_journal_line_accounting_policy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_base_currency text := 'SAR';
  v_net_base numeric;
  v_acc_code text;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.debit_amount, 0) < 0 OR COALESCE(NEW.credit_amount, 0) < 0 THEN
    RAISE EXCEPTION 'accounting_policy_violation: لا يُسمح بقيم مدينة أو دائنة سالبة في سطور القيود'
      USING ERRCODE = '23514';
  END IF;

  IF COALESCE(NEW.debit_amount, 0) > 0 AND COALESCE(NEW.credit_amount, 0) > 0 THEN
    RAISE EXCEPTION 'accounting_policy_violation: لا يجوز أن يحمل سطر القيد الواحد قيمة مدينة ودائنة معاً'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.party_id IS NOT NULL THEN
    SELECT a.code INTO v_acc_code
    FROM public.accounts a
    WHERE a.id = NEW.account_id
      AND a.deleted_at IS NULL
    LIMIT 1;

    IF v_acc_code IS NULL OR NOT (
      v_acc_code LIKE '1100%' OR
      v_acc_code LIKE '1121%' OR
      v_acc_code LIKE '121%' OR
      v_acc_code LIKE 'MZ-121%' OR
      v_acc_code LIKE '2100%' OR
      v_acc_code LIKE '2141020002%' OR
      v_acc_code LIKE '231%' OR
      v_acc_code LIKE 'MZ-231%'
    ) THEN
      RAISE EXCEPTION 'party_id_non_arap_account: لا يُسمح بربط طرف تجاري (party_id) على حساب غير حسابات الذمم (%)', COALESCE(v_acc_code, 'unknown')
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT UPPER(COALESCE(NULLIF(TRIM(c.base_currency), ''), 'SAR'))
    INTO v_base_currency
    FROM public.companies c
   WHERE c.id = NEW.company_id
   LIMIT 1;
  v_base_currency := COALESCE(v_base_currency, 'SAR');

  NEW.currency_code := UPPER(COALESCE(NULLIF(TRIM(NEW.currency_code), ''), v_base_currency));

  v_net_base := ABS(COALESCE(NEW.debit_amount, 0) - COALESCE(NEW.credit_amount, 0));
  IF NEW.currency_code <> v_base_currency
     AND COALESCE(NEW.foreign_amount, 0) = 0
     AND COALESCE(NEW.exchange_rate, 0) > 0
     AND v_net_base > 0 THEN
    NEW.foreign_amount := public.fn_from_base_amount(NEW.currency_code, v_net_base, NEW.exchange_rate);
  END IF;

  RETURN NEW;
END;
$function$;
