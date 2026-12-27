-- ============================================================================
-- Migration: 20261227232000_settle_omar_baaqaba_draft_10083004.sql
-- Purpose:
--   Settle عمر باعقبة المكلا (f990bce2-9e9d-465a-9929-53a796d858d6) account
--   from -1,724.00 SAR (له) to 0.00 SAR by:
--     1) Soft-deleting broken legacy draft JE#10083004 (which had NULL
--        reference_id, inactive MZ-135, and orphaned party_id).
--     2) Creating a properly linked posted disbursement payment
--        (DSB-20261126-83004, 1,724.00 SAR, date 2026-11-26) against the
--        active SAR cashbox `101007` (صندوق الريال السعودي), letting
--        `fn_auto_post_payment_journal()` generate the balanced, linked
--        `payment_bond` journal entry automatically.
-- ============================================================================

DO $$
DECLARE
  v_company_id CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_branch_id  CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1'; -- WA
  v_party_id   CONSTANT uuid := 'f990bce2-9e9d-465a-9929-53a796d858d6'; -- عمر باعقبة المكلا
  v_cashbox_id CONSTANT uuid := '662e0202-0f27-43db-b143-bc9864c59a51'; -- 101007 صندوق الريال السعودي
  v_draft_id   CONSTANT uuid := '9b952f0b-b1dc-4c26-b045-364b1a7dbaca'; -- JE#10083004
  v_payment_id uuid;
  v_je_number  bigint;
BEGIN
  PERFORM set_config('app.rpc_authorized', 'true', true);

  -- 1. Soft-delete broken draft JE#10083004 (idempotent).
  UPDATE public.journal_entries
  SET deleted_at = NOW(),
      description = COALESCE(description, '') || ' [تم الاستبدال بسند صرف نظامي مربوط DSB-20261126-83004]'
  WHERE id = v_draft_id
    AND company_id = v_company_id
    AND status = 'draft'
    AND deleted_at IS NULL;

  -- 2. Create real linked disbursement payment (idempotent).
  SELECT id INTO v_payment_id
  FROM public.payments
  WHERE company_id = v_company_id
    AND payment_number = 'DSB-20261126-83004'
    AND deleted_at IS NULL
  LIMIT 1;

  IF v_payment_id IS NULL THEN
    INSERT INTO public.payments (
      company_id,
      branch_id,
      party_id,
      account_id,
      type,
      amount,
      currency_code,
      exchange_rate,
      payment_date,
      payment_method,
      payment_number,
      status,
      notes
    )
    VALUES (
      v_company_id,
      v_branch_id,
      v_party_id,
      v_cashbox_id,
      'disbursement',
      1724.00,
      'SAR',
      1,
      '2026-11-26',
      'cash',
      'DSB-20261126-83004',
      'posted',
      'تصفية حساب عمر باعقبة المكلا — استبدال وترحيل المسودة #10083004 عبر صندوق الريال السعودي (101007)'
    )
    RETURNING id INTO v_payment_id;
  END IF;

  SELECT je.entry_number INTO v_je_number
  FROM public.journal_entries je
  WHERE je.company_id = v_company_id
    AND je.reference_id = v_payment_id
    AND je.reference_type = 'payment_bond'
    AND je.status = 'posted'
    AND je.deleted_at IS NULL
  ORDER BY je.created_at DESC
  LIMIT 1;

  IF v_je_number IS NULL THEN
    RAISE EXCEPTION 'auto_post_missing: لم يُولّد قيد payment_bond تلقائياً للسند DSB-20261126-83004';
  END IF;

  RAISE NOTICE 'Settled Omar Baaqaba: payment_id=%, payment_bond JE#%', v_payment_id, v_je_number;
END $$;
