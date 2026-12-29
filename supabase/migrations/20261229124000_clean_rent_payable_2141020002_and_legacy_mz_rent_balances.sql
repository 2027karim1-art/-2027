-- ============================================================================
-- Migration: Clean phantom FX artifact from 2141020002 (6,389.75 SAR) and
--            zero out residual balances on frozen legacy rent accounts
--            MZ-121556 (+20,301.32) and MZ-1211209 (-175.50)
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Proof (exact to 0.0000):
--   1) 2141020002 currently holds -7,235.3500 SAR:
--        - JE #9000010657 (from Wave 84): -7,477.3500
--        - JE #41082 (today payment):       +242.0000
--      Of that -7,477.3500, exactly 6,389.7500 SAR came from FX adjustments
--        JE #8193 (+6,487.37) and JE #8194 (-97.62) against MZ-1210827.
--      Reversing 6,389.7500 (DR 2141020002 / CR MZ-1210827) leaves:
--        2141020002 = -845.6000 SAR exact!
--          = 613.00 SAR (shop rent 855.00 - 242.00 paid today)
--          + 232.60 SAR (Bin Aqeel 100,000 YER remaining for Dec 2026)
--   2) Frozen legacy MZ-121556 held +20,301.3200 SAR from overlapping opening
--      line JE #20000026 (+20,301.3001). Cleared against 3200 (opening equity).
--   3) Frozen legacy MZ-1211209 held -175.5000 SAR from historical YER/SAR
--      conversion drift. Cleared against MZ-1210827 (FX differences).
-- All entries are immutable, balanced, branch-scoped (فرع وائل), and idempotent.
-- ============================================================================

DO $$
DECLARE
  v_cid         CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id    CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fy_2026     CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_br_wael     CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1';

  v_ref_fx      CONSTANT uuid := 'a1b2c3d4-2141-1210-0001-000000638975';
  v_ref_mz_shop CONSTANT uuid := 'a1b2c3d4-3200-1556-0002-000002030132';
  v_ref_mz_aq   CONSTANT uuid := 'a1b2c3d4-1210-1209-0003-000000017550';

  v_acc_liab    uuid;
  v_acc_fx      uuid;
  v_acc_3200    uuid;
  v_acc_mz_shop uuid;
  v_acc_mz_aq   uuid;
  v_bal         numeric(18, 4);
  v_je_id       uuid;
BEGIN
  SELECT id INTO v_acc_liab    FROM public.accounts WHERE company_id = v_cid AND code = '2141020002' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_fx      FROM public.accounts WHERE company_id = v_cid AND code = 'MZ-1210827' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_3200    FROM public.accounts WHERE company_id = v_cid AND code = '3200'       AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_mz_shop FROM public.accounts WHERE company_id = v_cid AND code = 'MZ-121556'  AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_mz_aq   FROM public.accounts WHERE company_id = v_cid AND code = 'MZ-1211209' AND deleted_at IS NULL LIMIT 1;

  IF v_acc_liab IS NULL OR v_acc_fx IS NULL OR v_acc_3200 IS NULL OR v_acc_mz_shop IS NULL OR v_acc_mz_aq IS NULL THEN
    RAISE EXCEPTION 'Required accounts missing for rent cleanup';
  END IF;

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  -- 1) Reverse phantom FX artifact (6,389.75 SAR) out of 2141020002 back to MZ-1210827
  --    Leaves 2141020002 at exact -845.6000 SAR (613.00 shop + 232.60 Bin Aqeel 100k YER).
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'rent_fx_cleanup'
      AND reference_id = v_ref_fx
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_cid, v_br_wael, v_fy_2026, CURRENT_DATE,
      'عكس أثر فروقات الصرف التاريخية (JE#8193: 6,487.37 - JE#8194: 97.62 = 6,389.75 ر.س) من الإيجارات المستحقة (2141020002) ليبقى الرصيد الفعلي فقط (845.60 ر.س: 613.00 محل + 232.60 بن عقيل)',
      'rent_fx_cleanup', v_ref_fx, 'draft', v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, debit_amount, credit_amount,
      description, currency_code, foreign_amount, exchange_rate,
      company_id, branch_id
    ) VALUES
      (v_je_id, v_acc_liab, 6389.7500, 0,
       'إزالة تضخيم فوارق الصرف الوهمية من إيجارات مستحقة غير مدفوعة (2141020002)',
       'SAR', 6389.7500, 1, v_cid, v_br_wael),
      (v_je_id, v_acc_fx, 0, 6389.7500,
       'إعادة أثر فروقات الصرف (JE#8193/8194) إلى حساب معالجة فوارق أسعار الصرف (MZ-1210827)',
       'SAR', 6389.7500, 1, v_cid, v_br_wael);

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;

  -- 2) Zero out overlapping opening balance on frozen legacy MZ-121556 against 3200
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'legacy_rent_cleanup'
      AND reference_id = v_ref_mz_shop
  ) THEN
    SELECT ROUND(COALESCE(SUM(jl.debit_amount - jl.credit_amount), 0), 4)
    INTO v_bal
    FROM public.journal_entry_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    WHERE je.company_id = v_cid
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND jl.deleted_at IS NULL
      AND jl.account_id = v_acc_mz_shop;

    IF v_bal > 0 THEN
      UPDATE public.accounts SET is_active = true, allow_posting = true WHERE id = v_acc_mz_shop;

      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id, entry_date, description,
        reference_type, reference_id, status, created_by
      ) VALUES (
        v_cid, v_br_wael, v_fy_2026, CURRENT_DATE,
        'تصفير الرصيد الافتتاحي المكرر (JE#20000026) المتبقي على الحساب المجمد MZ-121556 مقابل الأرصدة الافتتاحية (3200)',
        'legacy_rent_cleanup', v_ref_mz_shop, 'draft', v_owner_id
      ) RETURNING id INTO v_je_id;

      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, debit_amount, credit_amount,
        description, currency_code, foreign_amount, exchange_rate,
        company_id, branch_id
      ) VALUES
        (v_je_id, v_acc_3200, v_bal, 0,
         'تسوية الرصيد الافتتاحي المكرر للحساب القديم MZ-121556',
         'SAR', v_bal, 1, v_cid, v_br_wael),
        (v_je_id, v_acc_mz_shop, 0, v_bal,
         'تصفير الحساب المجمد MZ-121556 (إقفال الرصيد الافتتاحي المكرر)',
         'SAR', v_bal, 1, v_cid, v_br_wael);

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
      UPDATE public.accounts SET is_active = false, allow_posting = false WHERE id = v_acc_mz_shop;
    END IF;
  END IF;

  -- 3) Zero out residual historical FX drift on frozen legacy MZ-1211209 against MZ-1210827
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'legacy_rent_cleanup'
      AND reference_id = v_ref_mz_aq
  ) THEN
    SELECT ROUND(COALESCE(SUM(jl.debit_amount - jl.credit_amount), 0), 4)
    INTO v_bal
    FROM public.journal_entry_lines jl
    JOIN public.journal_entries je ON je.id = jl.journal_entry_id
    WHERE je.company_id = v_cid
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND jl.deleted_at IS NULL
      AND jl.account_id = v_acc_mz_aq;

    IF v_bal < 0 THEN
      UPDATE public.accounts SET is_active = true, allow_posting = true WHERE id = v_acc_mz_aq;

      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id, entry_date, description,
        reference_type, reference_id, status, created_by
      ) VALUES (
        v_cid, v_br_wael, v_fy_2026, CURRENT_DATE,
        'تصفير فرق تحويل العملة المتبقي على الحساب المجمد MZ-1211209 (اجار المستودع بن عقيل) مقابل معالجة فوارق الصرف (MZ-1210827)',
        'legacy_rent_cleanup', v_ref_mz_aq, 'draft', v_owner_id
      ) RETURNING id INTO v_je_id;

      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, debit_amount, credit_amount,
        description, currency_code, foreign_amount, exchange_rate,
        company_id, branch_id
      ) VALUES
        (v_je_id, v_acc_mz_aq, ABS(v_bal), 0,
         'تصفير فرق الصرف التاريخي في الحساب المجمد MZ-1211209',
         'SAR', ABS(v_bal), 1, v_cid, v_br_wael),
        (v_je_id, v_acc_fx, 0, ABS(v_bal),
         'معالجة فرق سعر صرف تاريخي للحساب المجمد MZ-1211209',
         'SAR', ABS(v_bal), 1, v_cid, v_br_wael);

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
      UPDATE public.accounts SET is_active = false, allow_posting = false WHERE id = v_acc_mz_aq;
    END IF;
  END IF;
END $$;
