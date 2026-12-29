-- ============================================================================
-- Migration: Reclassify 24 foundational stock_audit JEs (125,301.69 SAR)
--            from 5200 (مصروفات تشغيلية عامة) to 3200 (أرصدة افتتاحية — ترحيل)
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Rationale:
--   Company operated since 2020 without physical stocktake and migrated to a
--   new ERP. All 24 completed audit sessions (2026-11-23 .. 2026-12-29) were
--   posted as 'regular' (CR 5200), artificially reducing expenses by
--   125,301.69 SAR and leaving 5200 with a negative balance (-124,802.58 SAR).
-- Method:
--   Immutable accounting reclassification (zero mutations/deletions to posted
--   historical JEs). Inserts 2 balanced, branch-scoped adjustment JEs in open
--   fiscal year 2026:
--     1) فرع وائل النظاري:   DR 5200 / CR 3200 = 124,802.58 SAR (23 JEs)
--     2) فرع محمد النظاري:   DR 5200 / CR 3200 =     499.11 SAR (JE #8170)
--   Total reclassified = 125,301.69 SAR. Inventory (1200) is untouched.
-- Idempotent: skips insertion if deterministic reference_id already exists.
-- ============================================================================

DO $$
DECLARE
  v_company_id     CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id       CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fiscal_year_id CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_acc_5200       uuid;
  v_acc_3200       uuid;
  v_branch_wael    CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1';
  v_branch_moh     CONSTANT uuid := '746cc6b9-9d30-4c5a-b519-e98407d7dea5';
  v_ref_wael       CONSTANT uuid := 'a1b2c3d4-5200-3200-0001-000000124802';
  v_ref_moh        CONSTANT uuid := 'a1b2c3d4-5200-3200-0002-000000000499';
  v_amt_wael       CONSTANT numeric(18, 4) := 124802.5800;
  v_amt_moh        CONSTANT numeric(18, 4) := 499.1100;
  v_je_id          uuid;
BEGIN
  SELECT id INTO v_acc_5200
  FROM public.accounts
  WHERE company_id = v_company_id AND code = '5200' AND deleted_at IS NULL
  LIMIT 1;

  SELECT id INTO v_acc_3200
  FROM public.accounts
  WHERE company_id = v_company_id AND code = '3200' AND deleted_at IS NULL
  LIMIT 1;

  IF v_acc_5200 IS NULL OR v_acc_3200 IS NULL THEN
    RAISE EXCEPTION 'Required accounts 5200 or 3200 not found for company %', v_company_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.fiscal_years
    WHERE id = v_fiscal_year_id AND company_id = v_company_id AND is_closed = false
  ) THEN
    RAISE EXCEPTION 'Fiscal year % is not open', v_fiscal_year_id;
  END IF;

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  -- 1) فرع وائل النظاري: 23 قيد جرد تأسيسي (2026-12-21 .. 2026-12-29) = 124,802.58 ر.س
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_company_id
      AND reference_type = 'audit_opening_reclass'
      AND reference_id = v_ref_wael
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_company_id,
      v_branch_wael,
      v_fiscal_year_id,
      CURRENT_DATE,
      'إعادة تصنيف 23 قيد جرد تأسيسي (2026-12-21 إلى 2026-12-29: #40699..#41074) من مصروفات تشغيلية (5200) إلى أرصدة افتتاحية (3200)',
      'audit_opening_reclass',
      v_ref_wael,
      'draft',
      v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, debit_amount, credit_amount,
      description, currency_code, foreign_amount, exchange_rate,
      company_id, branch_id
    ) VALUES
      (v_je_id, v_acc_5200, v_amt_wael, 0,
       'عكس أثر الجرد التأسيسي عن المصروفات التشغيلية (23 جلسة — فرع وائل)',
       'SAR', v_amt_wael, 1, v_company_id, v_branch_wael),
      (v_je_id, v_acc_3200, 0, v_amt_wael,
       'إثبات بضاعة أول المدة مقابل الأرصدة الافتتاحية (23 جلسة — فرع وائل)',
       'SAR', v_amt_wael, 1, v_company_id, v_branch_wael);

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;

  -- 2) فرع محمد النظاري: قيد جرد تأسيسي #8170 (2026-11-23) = 499.11 ر.س
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_company_id
      AND reference_type = 'audit_opening_reclass'
      AND reference_id = v_ref_moh
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_company_id,
      v_branch_moh,
      v_fiscal_year_id,
      CURRENT_DATE,
      'إعادة تصنيف قيد الجرد التأسيسي #8170 (2026-11-23) من مصروفات تشغيلية (5200) إلى أرصدة افتتاحية (3200)',
      'audit_opening_reclass',
      v_ref_moh,
      'draft',
      v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, debit_amount, credit_amount,
      description, currency_code, foreign_amount, exchange_rate,
      company_id, branch_id
    ) VALUES
      (v_je_id, v_acc_5200, v_amt_moh, 0,
       'عكس أثر الجرد التأسيسي #8170 عن المصروفات التشغيلية (فرع محمد)',
       'SAR', v_amt_moh, 1, v_company_id, v_branch_moh),
      (v_je_id, v_acc_3200, 0, v_amt_moh,
       'إثبات بضاعة أول المدة مقابل الأرصدة الافتتاحية (#8170 — فرع محمد)',
       'SAR', v_amt_moh, 1, v_company_id, v_branch_moh);

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;
END $$;
