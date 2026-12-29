-- ============================================================================
-- Migration: Reclassify JE #41080 (242.00 SAR, 2026-12-29, voucher 39503)
--            from duplicate rent expense (3211020011) to landlord payment
--            against accrued rent liability (2141020002)
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Rationale:
--   User confirmed JE #41080 (242.00 SAR transferred via صرافة البسيري - سعودي)
--   was a partial payment toward the Wael main shop landlord's account, NOT a
--   new rent expense (2026 full-year rent was already accrued by JE #8199).
-- Method:
--   Immutable adjustment JE (zero mutation/deletion to posted JE #41080):
--     DR 2141020002 (إيجارات مستحقة غير مدفوعة, party_id=shop landlord) 242.00 SAR
--     CR 3211020011 (إيجار المحل الرئيسي — فرع وائل)                    242.00 SAR
--   Cash/exchange 103011 (صرافة البسيري - سعودي) stays untouched.
-- ============================================================================

DO $$
DECLARE
  v_cid        CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id   CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fy_2026    CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_br_wael    CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1';
  v_party_shop CONSTANT uuid := 'a1be0811-bdc8-4188-ba83-b373a8ab214a';
  v_exp_ref    CONSTANT uuid := '5040c001-f5a1-412f-88e1-a3800f00f730';
  v_amount     CONSTANT numeric(18, 4) := 242.0000;
  v_acc_exp    uuid;
  v_acc_liab   uuid;
  v_je_id      uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'expense_reclassification'
      AND reference_id = v_exp_ref
  ) THEN
    RETURN;
  END IF;

  SELECT id INTO v_acc_exp
  FROM public.accounts
  WHERE company_id = v_cid AND code = '3211020011' AND deleted_at IS NULL
  LIMIT 1;

  SELECT id INTO v_acc_liab
  FROM public.accounts
  WHERE company_id = v_cid AND code = '2141020002' AND deleted_at IS NULL
  LIMIT 1;

  IF v_acc_exp IS NULL OR v_acc_liab IS NULL THEN
    RAISE EXCEPTION 'Required accounts 3211020011 or 2141020002 not found';
  END IF;

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  INSERT INTO public.journal_entries (
    company_id, branch_id, fiscal_year_id, entry_date, description,
    reference_type, reference_id, status, created_by
  ) VALUES (
    v_cid, v_br_wael, v_fy_2026, DATE '2026-12-29',
    'تحويل دفعة إيجار المحل (JE #41080 — سند 39503 — 242.00 ر.س من صرافة البسيري) من مصروف مكرر إلى سداد في حساب المؤجر',
    'expense_reclassification', v_exp_ref, 'draft', v_owner_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO public.journal_entry_lines (
    journal_entry_id, account_id, debit_amount, credit_amount,
    description, currency_code, foreign_amount, exchange_rate,
    company_id, branch_id, party_id
  ) VALUES
    (
      v_je_id, v_acc_liab, v_amount, 0,
      'سداد جزء من حساب إيجار المحل — حوالة من صرافة البسيري (سند 39503)',
      'SAR', v_amount, 1, v_cid, v_br_wael, v_party_shop
    ),
    (
      v_je_id, v_acc_exp, 0, v_amount,
      'إزالة تكرار المصروف عن قيد #41080 (سداد من حساب المؤجر لا مصروف جديد)',
      'SAR', v_amount, 1, v_cid, v_br_wael, NULL
    );

  UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
END $$;
