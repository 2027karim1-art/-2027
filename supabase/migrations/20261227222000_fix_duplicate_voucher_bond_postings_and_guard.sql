-- ============================================================================
-- Migration: 20261227222000_fix_duplicate_voucher_bond_postings_and_guard.sql
-- Purpose:
--   1) Fix Ahmed Saleh Kalshat (JE#10082407, 6,000 SAR) and ALL 44 other
--      confirmed duplicate unlinked legacy `voucher` JEs (reference_id IS NULL)
--      created on 2026-11-15/16 that were double-posted on 2026-12-01 as
--      linked `receipt_bond` (19 JEs, 10,041.07 SAR) and `payment_bond`
--      (26 JEs, 48,402.00 SAR) entries.
--   2) Reverses strictly the orphaned `reference_id IS NULL` `voucher` JEs
--      using balanced mirror-image reversing JEs (`voucher_reversal`) with
--      `[REF-JE:<id>]` audit tags and `reversed_by_je_id` linking, keeping the
--      officially linked `receipt_bond` / `payment_bond` JEs intact.
--   3) Prevents recurrence at the root in BOTH:
--      - `fn_guard_payment_journal_source()` (blocks unlinked `voucher` JEs
--        and blocks `receipt_bond`/`payment_bond` JEs duplicating an unreversed
--        unlinked `voucher` JE for the same party/date/currency/side/amount).
--      - `fn_auto_post_payment_journal()` (idempotency check for `reference_id`
--        plus semantic guard against unlinked `voucher` JEs).
-- ============================================================================

-- 1. Extend reversal whitelist in fn_guard_journal_entry_posting() to allow
--    exact mirror-image `voucher_reversal` JEs even when the original legacy
--    cashbox account (e.g., MZ-135, MZ-132) was subsequently deactivated.
CREATE OR REPLACE FUNCTION public.fn_guard_journal_entry_posting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_line_count integer;
  v_sum_debit numeric(18,4);
  v_sum_credit numeric(18,4);
  v_invalid_accounts integer;
  v_caller_role text;
  v_is_authorized boolean := false;
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR OLD.status IS NULL OR OLD.status <> 'posted') THEN
    IF current_setting('app.rpc_authorized', true) = 'true' THEN
      v_is_authorized := true;
    ELSIF is_super_admin() THEN
      v_is_authorized := true;
    ELSE
      SELECT role INTO v_caller_role
      FROM public.user_company_roles
      WHERE user_id = (SELECT auth.uid()) AND company_id = NEW.company_id
      LIMIT 1;
      IF v_caller_role IN ('owner', 'admin', 'accountant') THEN
        v_is_authorized := true;
      END IF;
    END IF;

    IF NOT v_is_authorized THEN
      RAISE EXCEPTION 'access_denied: ليس لديك صلاحية ترحيل قيود اليومية. يتطلب دور (محاسب / مدير / مالك)';
    END IF;

    SELECT COUNT(*), COALESCE(SUM(debit_amount),0), COALESCE(SUM(credit_amount),0)
      INTO v_line_count, v_sum_debit, v_sum_credit
    FROM public.journal_entry_lines
    WHERE journal_entry_id = NEW.id AND deleted_at IS NULL;

    IF v_line_count < 2 THEN
      RAISE EXCEPTION 'accounting_error: لا يمكن ترحيل قيد يومية فارغ أو يحتوي على أقل من سطرين (عدد السطور الحالية: %)', v_line_count;
    END IF;
    IF v_sum_debit <= 0 THEN
      RAISE EXCEPTION 'accounting_error: إجمالي مدين القيد يجب أن يكون أكبر من الصفر (المدين: %)', v_sum_debit;
    END IF;
    IF ABS(v_sum_debit - v_sum_credit) > 0.001 THEN
      RAISE EXCEPTION 'accounting_error: القيد غير متوازن! إجمالي المدين (%) لا يساوي إجمالي الدائن (%)، الفرق: %', v_sum_debit, v_sum_credit, ABS(v_sum_debit - v_sum_credit);
    END IF;

    SELECT COUNT(*) INTO v_invalid_accounts
    FROM public.journal_entry_lines jel
    JOIN public.accounts a ON a.id = jel.account_id
    WHERE jel.journal_entry_id = NEW.id
      AND jel.deleted_at IS NULL
      AND (
        a.company_id <> NEW.company_id
        OR (
          (a.deleted_at IS NOT NULL OR a.is_active = false OR a.allow_posting = false)
          AND NOT (
            NEW.reference_type IN (
              'payment_bond_void','payment_bond_reversal',
              'receipt_bond_void','receipt_bond_reversal',
              'transfer_bond_void','transfer_bond_reversal',
              'voucher_reversal'
            )
            AND NEW.reference_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.journal_entries original_je
              JOIN public.journal_entry_lines original_line
                ON original_line.journal_entry_id = original_je.id
               AND original_line.deleted_at IS NULL
              WHERE original_je.company_id = NEW.company_id
                AND (
                  (NEW.reference_type = 'voucher_reversal' AND original_je.id = NEW.reference_id AND original_je.reference_type = 'voucher')
                  OR (NEW.reference_type <> 'voucher_reversal' AND original_je.reference_id = NEW.reference_id
                      AND original_je.reference_type IN ('receipt_bond','payment_bond','transfer_bond','payment','voucher'))
                )
                AND original_je.status = 'posted'
                AND original_je.deleted_at IS NULL
                AND original_line.account_id = jel.account_id
                AND original_line.party_id IS NOT DISTINCT FROM jel.party_id
                AND original_line.debit_amount = jel.credit_amount
                AND original_line.credit_amount = jel.debit_amount
                AND original_line.currency_code IS NOT DISTINCT FROM jel.currency_code
                AND original_line.exchange_rate IS NOT DISTINCT FROM jel.exchange_rate
                AND original_line.foreign_amount IS NOT DISTINCT FROM jel.foreign_amount
            )
          )
        )
      );

    IF v_invalid_accounts > 0 THEN
      RAISE EXCEPTION 'accounting_error: يحتوي القيد على حسابات غير مسموح بالترحيل عليها أو لا تنتمي لنفس الشركة';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- 1b. Mirror the exact same `voucher_reversal` whitelist in fn_check_journal_line_account_postable().
CREATE OR REPLACE FUNCTION public.fn_check_journal_line_account_postable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_allow_posting boolean;
  v_is_active boolean;
  v_exact_reversal boolean := false;
  v_parent public.journal_entries%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
     AND NEW.debit_amount IS NOT DISTINCT FROM OLD.debit_amount
     AND NEW.credit_amount IS NOT DISTINCT FROM OLD.credit_amount
     AND NEW.currency_code IS NOT DISTINCT FROM OLD.currency_code
     AND NEW.exchange_rate IS NOT DISTINCT FROM OLD.exchange_rate
     AND NEW.foreign_amount IS NOT DISTINCT FROM OLD.foreign_amount THEN
    RETURN NEW;
  END IF;

  SELECT allow_posting, is_active
    INTO v_allow_posting, v_is_active
  FROM public.accounts
  WHERE id = NEW.account_id;

  SELECT * INTO v_parent
  FROM public.journal_entries
  WHERE id = NEW.journal_entry_id;

  IF v_parent.id IS NOT NULL
     AND v_parent.status IN ('draft','posted')
     AND v_parent.reference_type IN (
       'payment_bond_void','payment_bond_reversal',
       'receipt_bond_void','receipt_bond_reversal',
       'transfer_bond_void','transfer_bond_reversal',
       'voucher_reversal'
     )
     AND v_parent.reference_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.journal_entries original_je
      JOIN public.journal_entry_lines original_line
        ON original_line.journal_entry_id = original_je.id
       AND original_line.deleted_at IS NULL
      WHERE original_je.company_id = v_parent.company_id
        AND (
          (v_parent.reference_type = 'voucher_reversal' AND original_je.id = v_parent.reference_id AND original_je.reference_type = 'voucher')
          OR (v_parent.reference_type <> 'voucher_reversal' AND original_je.reference_id = v_parent.reference_id
              AND original_je.reference_type IN ('receipt_bond','payment_bond','transfer_bond','payment','voucher'))
        )
        AND original_je.status = 'posted'
        AND original_je.deleted_at IS NULL
        AND original_line.account_id = NEW.account_id
        AND original_line.party_id IS NOT DISTINCT FROM NEW.party_id
        AND original_line.debit_amount = NEW.credit_amount
        AND original_line.credit_amount = NEW.debit_amount
        AND original_line.currency_code IS NOT DISTINCT FROM NEW.currency_code
        AND original_line.exchange_rate IS NOT DISTINCT FROM NEW.exchange_rate
        AND original_line.foreign_amount IS NOT DISTINCT FROM NEW.foreign_amount
    ) INTO v_exact_reversal;
  END IF;

  IF (v_is_active IS DISTINCT FROM true OR v_allow_posting IS DISTINCT FROM true)
     AND NOT v_exact_reversal THEN
    IF v_is_active IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'account_inactive: لا يمكن الترحيل على حساب غير نشط (account_id=%)', NEW.account_id;
    ELSE
      RAISE EXCEPTION 'account_not_postable: هذا حساب تجميعي/أب لا يُسمح بالترحيل عليه مباشرة (account_id=%)', NEW.account_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Reverse all confirmed unlinked duplicate `voucher` JEs (including JE#10082407).
DO $$
DECLARE
  v_rec RECORD;
  v_rev_je_id uuid;
  v_reversed_count integer := 0;
BEGIN
  PERFORM set_config('app.rpc_authorized', 'true', true);
  PERFORM set_config('app.reversing_doc', 'true', true);

  FOR v_rec IN
    SELECT DISTINCT ON (je2.id)
      je2.id,
      je2.company_id,
      je2.branch_id,
      je2.fiscal_year_id,
      je2.entry_date,
      je2.entry_number,
      je2.created_by,
      je1.entry_number AS canonical_je_number,
      je1.reference_type AS canonical_ref_type
    FROM public.journal_entries je1
    JOIN public.journal_entry_lines l1
      ON l1.journal_entry_id = je1.id
     AND l1.deleted_at IS NULL
     AND l1.party_id IS NOT NULL
    JOIN public.journal_entries je2
      ON je2.company_id = je1.company_id
     AND je2.entry_date = je1.entry_date
     AND je2.id <> je1.id
     AND je2.status = 'posted'
     AND je2.deleted_at IS NULL
     AND je2.reversed_by_je_id IS NULL
     AND je2.reference_type = 'voucher'
     AND je2.reference_id IS NULL
    JOIN public.journal_entry_lines l2
      ON l2.journal_entry_id = je2.id
     AND l2.deleted_at IS NULL
     AND l2.party_id = l1.party_id
     AND l2.currency_code IS NOT DISTINCT FROM l1.currency_code
     AND (
       (je1.reference_type = 'receipt_bond' AND l1.credit_amount > 0 AND l2.credit_amount = l1.credit_amount)
       OR (je1.reference_type = 'payment_bond' AND l1.debit_amount > 0 AND l2.debit_amount = l1.debit_amount)
     )
    WHERE je1.status = 'posted'
      AND je1.deleted_at IS NULL
      AND je1.reversed_by_je_id IS NULL
      AND je1.reference_type IN ('receipt_bond', 'payment_bond')
      -- Safety: strictly 2-line, single-party legacy voucher JEs only
      AND (SELECT COUNT(*) FROM public.journal_entry_lines xl WHERE xl.journal_entry_id = je2.id AND xl.deleted_at IS NULL) = 2
      AND (SELECT COUNT(DISTINCT xl.party_id) FROM public.journal_entry_lines xl WHERE xl.journal_entry_id = je2.id AND xl.deleted_at IS NULL AND xl.party_id IS NOT NULL) = 1
      -- Idempotency: skip if already tagged as reversed
      AND NOT EXISTS (
        SELECT 1 FROM public.journal_entries rx
        WHERE rx.company_id = je2.company_id
          AND rx.deleted_at IS NULL
          AND rx.description LIKE '%[REF-JE:' || je2.id::text || ']%'
      )
    ORDER BY je2.id, je1.created_at
  LOOP
    INSERT INTO public.journal_entries (
      company_id,
      branch_id,
      fiscal_year_id,
      entry_date,
      reference_type,
      reference_id,
      description,
      status,
      created_by
    )
    VALUES (
      v_rec.company_id,
      v_rec.branch_id,
      v_rec.fiscal_year_id,
      v_rec.entry_date,
      'voucher_reversal',
      v_rec.id,
      'عكس قيد سند مكرر (بلا مرجع) #' || v_rec.entry_number || ' — القيد المعتمد #' || v_rec.canonical_je_number || ' [REF-JE:' || v_rec.id::text || ']',
      'draft',
      v_rec.created_by
    )
    RETURNING id INTO v_rev_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id,
      account_id,
      company_id,
      branch_id,
      debit_amount,
      credit_amount,
      foreign_amount,
      currency_code,
      exchange_rate,
      description,
      party_id
    )
    SELECT
      v_rev_je_id,
      l.account_id,
      l.company_id,
      l.branch_id,
      l.credit_amount,
      l.debit_amount,
      l.foreign_amount,
      l.currency_code,
      l.exchange_rate,
      'عكس قيد مكرر #' || v_rec.entry_number || ' — القيد المعتمد #' || v_rec.canonical_je_number,
      l.party_id
    FROM public.journal_entry_lines l
    WHERE l.journal_entry_id = v_rec.id
      AND l.deleted_at IS NULL;

    UPDATE public.journal_entries
    SET status = 'posted'
    WHERE id = v_rev_je_id;

    UPDATE public.journal_entries
    SET reversed_by_je_id = v_rev_je_id
    WHERE id = v_rec.id;

    v_reversed_count := v_reversed_count + 1;
  END LOOP;

  RAISE NOTICE 'Reversed % duplicate unlinked voucher journal entries.', v_reversed_count;
END $$;

-- 3. Harden fn_guard_payment_journal_source() to prevent recurrence:
--    - Block creating/posting any new `voucher` JE with NULL `reference_id`.
--    - Block posting any `receipt_bond`/`payment_bond` JE that duplicates an
--      existing unreversed NULL-ref `voucher` JE for the same party/date/currency/side/amount.
CREATE OR REPLACE FUNCTION public.fn_guard_payment_journal_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_payment_status text;
  v_payment_deleted_at timestamptz;
  v_payment_company uuid;
  v_payment_found boolean := false;
  v_existing_entry bigint;
  v_source_types text[] := ARRAY['receipt_bond','payment_bond','transfer_bond','payment','voucher'];
BEGIN
  -- Allow linking reversed_by_je_id onto an already-posted JE during an authorized reversal.
  IF TG_OP = 'UPDATE'
     AND current_setting('app.reversing_doc', true) = 'true'
     AND OLD.status = 'posted'
     AND NEW.status = 'posted'
     AND OLD.reversed_by_je_id IS NULL
     AND NEW.reversed_by_je_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NOT NULL OR NOT (NEW.reference_type = ANY(v_source_types)) THEN
    RETURN NEW;
  END IF;

  -- Root guard 1: block new orphaned `voucher` JEs without reference_id.
  IF NEW.reference_type = 'voucher'
     AND NEW.reference_id IS NULL
     AND current_setting('app.allow_unlinked_voucher', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'unlinked_voucher_blocked: يُمنع إنشاء أو ترحيل قيد سند (voucher) بدون معرّف مرجع (reference_id) لمنع التكرار المحاسبي.'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> 'posted' OR NEW.reference_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('payment_journal_guard:' || NEW.company_id::text || ':' || NEW.reference_id::text));

  SELECT p.status, p.deleted_at, p.company_id
    INTO v_payment_status, v_payment_deleted_at, v_payment_company
  FROM public.payments p
  WHERE p.id = NEW.reference_id
  FOR UPDATE;
  v_payment_found := FOUND;

  IF v_payment_found THEN
    IF v_payment_company IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'payment_journal_tenant_mismatch: قيد السند لا ينتمي إلى الشركة نفسها.' USING ERRCODE='23514';
    END IF;
    IF v_payment_status IN ('void','cancelled') OR v_payment_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'void_payment_journal_blocked: مُنع ترحيل قيد لسند ملغى/محذوف (المرجع %).', NEW.reference_id USING ERRCODE='23514';
    END IF;
  END IF;

  -- Root guard 2: exact reference_id deduplication across all payment source types.
  SELECT je.entry_number INTO v_existing_entry
  FROM public.journal_entries je
  WHERE je.company_id = NEW.company_id
    AND je.reference_id = NEW.reference_id
    AND je.reference_type = ANY(v_source_types)
    AND je.id <> NEW.id
    AND je.status = 'posted'
    AND je.deleted_at IS NULL
    AND je.reversed_by_je_id IS NULL
  ORDER BY je.created_at
  LIMIT 1;

  IF v_existing_entry IS NOT NULL THEN
    RAISE EXCEPTION 'duplicate_payment_journal_blocked: مُنع تكرار قيد السند؛ يوجد قيد مرحّل رقم % للمرجع نفسه.', v_existing_entry USING ERRCODE='23514';
  END IF;

  -- Root guard 3: semantic deduplication against legacy unlinked `voucher` JEs (reference_id IS NULL).
  IF NEW.reference_type IN ('receipt_bond', 'payment_bond') THEN
    SELECT je_v.entry_number INTO v_existing_entry
    FROM public.journal_entry_lines l_new
    JOIN public.journal_entries je_v
      ON je_v.company_id = NEW.company_id
     AND je_v.entry_date = NEW.entry_date
     AND je_v.id <> NEW.id
     AND je_v.status = 'posted'
     AND je_v.deleted_at IS NULL
     AND je_v.reversed_by_je_id IS NULL
     AND je_v.reference_type = 'voucher'
     AND je_v.reference_id IS NULL
    JOIN public.journal_entry_lines l_v
      ON l_v.journal_entry_id = je_v.id
     AND l_v.deleted_at IS NULL
     AND l_v.party_id = l_new.party_id
     AND l_v.currency_code IS NOT DISTINCT FROM l_new.currency_code
     AND (
       (NEW.reference_type = 'receipt_bond' AND l_new.credit_amount > 0 AND l_v.credit_amount = l_new.credit_amount)
       OR (NEW.reference_type = 'payment_bond' AND l_new.debit_amount > 0 AND l_v.debit_amount = l_new.debit_amount)
     )
    WHERE l_new.journal_entry_id = NEW.id
      AND l_new.deleted_at IS NULL
      AND l_new.party_id IS NOT NULL
    ORDER BY je_v.created_at
    LIMIT 1;

    IF v_existing_entry IS NOT NULL THEN
      RAISE EXCEPTION 'duplicate_unlinked_voucher_blocked: مُنع تكرار قيد السند؛ يوجد قيد voucher قديم غير مربوط برقم (%) مطابق لنفس الطرف والتاريخ والمبلغ والعملة.', v_existing_entry
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 4. Add idempotency check + legacy unlinked-voucher guard inside fn_auto_post_payment_journal().
CREATE OR REPLACE FUNCTION public.fn_auto_post_payment_journal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_je_id uuid;
  v_acc_ar uuid;
  v_acc_ap uuid;
  v_acc_suspense uuid;
  v_base_amount numeric(18,4);
  v_fiscal_year_id uuid;
  v_party_type text;
  v_party_name text;
  v_src_acc_name text;
  v_dst_acc_name text;
  v_linked_inv_number text;
  v_party_line_desc text;
  v_treasury_line_desc text;
  v_transfer_desc text;
  v_reference_type text;
  v_base_currency text;
  v_pay_currency text;
  v_settle_currency text;
  v_settle_amount numeric(18,4);
  v_settle_rate numeric(18,6);
  v_is_cross boolean := false;
  v_existing_je_num bigint;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF old.status = 'posted' THEN
      PERFORM public.fn_reverse_journal_entries(
        old.id,
        ARRAY['payment_bond','receipt_bond','transfer_bond','payment_bond_edit','receipt_bond_edit','transfer_bond_edit','payment','voucher','customer_discount_adjustment'],
        CASE WHEN old.type = 'receipt' THEN 'receipt_bond_void'
             WHEN old.type = 'transfer' THEN 'transfer_bond_void'
             ELSE 'payment_bond_void' END,
        'عكس سند محذوف رقم ' || COALESCE(old.payment_number, '') || ' - ',
        COALESCE(old.updated_by, auth.uid()),
        old.company_id
      );
    END IF;
    RETURN old;
  END IF;

  IF current_setting('app.voiding_payment', true) = 'true' THEN
    RETURN new;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF new.deleted_at IS NOT NULL OR new.status IN ('void', 'cancelled', 'draft') THEN
      IF old.status = 'posted' THEN
        PERFORM public.fn_reverse_journal_entries(
          old.id,
          ARRAY['payment_bond','receipt_bond','transfer_bond','payment_bond_edit','receipt_bond_edit','transfer_bond_edit','payment','voucher','customer_discount_adjustment'],
          CASE WHEN old.type = 'receipt' THEN 'receipt_bond_void'
               WHEN old.type = 'transfer' THEN 'transfer_bond_void'
               ELSE 'payment_bond_void' END,
          'عكس سند ملغي رقم ' || COALESCE(old.payment_number, '') || ' - ',
          COALESCE(new.updated_by, auth.uid()),
          new.company_id
        );
      END IF;
      RETURN new;
    END IF;

    IF old.amount IS NOT DISTINCT FROM new.amount
       AND old.currency_code IS NOT DISTINCT FROM new.currency_code
       AND old.exchange_rate IS NOT DISTINCT FROM new.exchange_rate
       AND old.settlement_currency_code IS NOT DISTINCT FROM new.settlement_currency_code
       AND old.settlement_amount IS NOT DISTINCT FROM new.settlement_amount
       AND old.settlement_exchange_rate IS NOT DISTINCT FROM new.settlement_exchange_rate
       AND old.payment_date IS NOT DISTINCT FROM new.payment_date
       AND old.account_id IS NOT DISTINCT FROM new.account_id
       AND old.counterparty_account_id IS NOT DISTINCT FROM new.counterparty_account_id
       AND old.party_id IS NOT DISTINCT FROM new.party_id
       AND old.type IS NOT DISTINCT FROM new.type
       AND old.branch_id IS NOT DISTINCT FROM new.branch_id
       AND old.status IS NOT DISTINCT FROM new.status THEN
      RETURN new;
    END IF;

    IF old.status = 'posted' THEN
      PERFORM public.fn_reverse_journal_entries(
        old.id,
        ARRAY['payment_bond','receipt_bond','transfer_bond','payment_bond_edit','receipt_bond_edit','transfer_bond_edit','payment','voucher'],
        CASE WHEN old.type = 'receipt' THEN 'receipt_bond_reversal'
             WHEN old.type = 'transfer' THEN 'transfer_bond_reversal'
             ELSE 'payment_bond_reversal' END,
        'عكس تعديل سند رقم ' || COALESCE(old.payment_number, '') || ' - ',
        COALESCE(new.updated_by, auth.uid()),
        new.company_id
      );
    END IF;
  END IF;

  IF new.deleted_at IS NOT NULL OR new.status <> 'posted' THEN
    RETURN new;
  END IF;

  -- Idempotency guard: if an unreversed posted JE already exists for this payment ID, skip cleanly.
  IF EXISTS (
    SELECT 1 FROM public.journal_entries je
    WHERE je.company_id = new.company_id
      AND je.reference_id = new.id
      AND je.reference_type IN ('receipt_bond','payment_bond','transfer_bond','payment','voucher')
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND je.reversed_by_je_id IS NULL
  ) THEN
    RETURN new;
  END IF;

  SELECT UPPER(COALESCE(NULLIF(TRIM(base_currency), ''), 'SAR'))
  INTO v_base_currency
  FROM public.companies
  WHERE id = new.company_id;
  v_base_currency := COALESCE(v_base_currency, 'SAR');

  IF new.account_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(TRIM(name_ar), ''), code)
    INTO v_src_acc_name
    FROM public.accounts
    WHERE id = new.account_id AND company_id = new.company_id
    LIMIT 1;
  END IF;

  IF new.counterparty_account_id IS NOT NULL THEN
    SELECT COALESCE(NULLIF(TRIM(name_ar), ''), code)
    INTO v_dst_acc_name
    FROM public.accounts
    WHERE id = new.counterparty_account_id AND company_id = new.company_id
    LIMIT 1;
  END IF;

  v_pay_currency := UPPER(TRIM(COALESCE(NULLIF(new.currency_code, ''), v_base_currency)));
  v_settle_currency := UPPER(TRIM(COALESCE(NULLIF(new.settlement_currency_code, ''), v_pay_currency)));
  v_is_cross := (new.party_id IS NOT NULL AND v_settle_currency <> v_pay_currency);

  IF v_is_cross AND v_settle_currency = v_base_currency AND COALESCE(new.settlement_amount, 0) > 0 THEN
    v_base_amount := ROUND(new.settlement_amount, 2);
  ELSIF v_pay_currency = 'YER' AND COALESCE(new.exchange_rate, 0) > 1 THEN
    v_base_amount := ROUND(new.amount / new.exchange_rate, 2);
  ELSE
    v_base_amount := ROUND(public.fn_to_base_amount(v_pay_currency, new.amount, new.exchange_rate, v_base_currency), 2);
  END IF;

  IF v_is_cross THEN
    v_settle_rate := NULLIF(new.settlement_exchange_rate, 0);
    IF v_settle_rate IS NULL AND v_settle_currency <> v_base_currency THEN
      SELECT lr.rate_to_base INTO v_settle_rate
      FROM public.exchange_rates lr
      WHERE lr.company_id = new.company_id
        AND UPPER(TRIM(lr.currency_code)) = v_settle_currency
        AND lr.effective_date <= COALESCE(new.payment_date, CURRENT_DATE)
      ORDER BY lr.effective_date DESC, lr.created_at DESC
      LIMIT 1;
    END IF;
    IF v_settle_currency = v_base_currency THEN
      v_settle_rate := 1.0;
    ELSIF COALESCE(v_settle_rate, 0) <= 0 THEN
      RAISE EXCEPTION 'invalid_settlement_rate: لا يوجد سعر صرف لتسوية عملة (%) للسند %', v_settle_currency, COALESCE(new.payment_number, '');
    END IF;

    v_settle_amount := COALESCE(
      NULLIF(ROUND(new.settlement_amount, 2), 0),
      CASE
        WHEN v_settle_currency = v_base_currency THEN v_base_amount
        WHEN v_settle_currency = 'YER' AND v_settle_rate > 1 THEN ROUND(v_base_amount * v_settle_rate, 2)
        ELSE ROUND(v_base_amount / v_settle_rate, 2)
      END
    );
  ELSE
    v_settle_amount := new.amount;
    v_settle_rate := COALESCE(new.exchange_rate, 1);
  END IF;

  -- Check against existing unlinked legacy `voucher` JEs (reference_id IS NULL) before posting.
  IF new.party_id IS NOT NULL AND new.type IN ('receipt', 'disbursement', 'payment') THEN
    SELECT je.entry_number INTO v_existing_je_num
    FROM public.journal_entries je
    JOIN public.journal_entry_lines l
      ON l.journal_entry_id = je.id
     AND l.deleted_at IS NULL
     AND l.party_id = new.party_id
     AND l.currency_code IS NOT DISTINCT FROM v_settle_currency
     AND (
       (new.type = 'receipt' AND l.credit_amount = v_base_amount)
       OR (new.type IN ('disbursement', 'payment') AND l.debit_amount = v_base_amount)
     )
    WHERE je.company_id = new.company_id
      AND je.entry_date = new.payment_date
      AND je.reference_type = 'voucher'
      AND je.reference_id IS NULL
      AND je.status = 'posted'
      AND je.deleted_at IS NULL
      AND je.reversed_by_je_id IS NULL
    LIMIT 1;

    IF v_existing_je_num IS NOT NULL THEN
      RAISE EXCEPTION 'duplicate_unlinked_voucher_blocked: يوجد قيد سند سابق غير مربوط برقم (%) مطابق لنفس الطرف والتاريخ والمبلغ والعملة — تم منع التكرار.', v_existing_je_num
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT fy.id INTO v_fiscal_year_id
  FROM public.fiscal_years fy
  WHERE fy.company_id = new.company_id
    AND COALESCE(fy.is_closed, false) = false
    AND COALESCE(new.payment_date, CURRENT_DATE) BETWEEN fy.start_date AND fy.end_date
  ORDER BY fy.start_date DESC
  LIMIT 1;

  IF v_fiscal_year_id IS NULL THEN
    RAISE EXCEPTION 'closed_fiscal_year: تاريخ السند (%) يقع خارج سنة مالية مفتوحة', COALESCE(new.payment_date, CURRENT_DATE) USING ERRCODE = '23514';
  END IF;

  PERFORM set_config('app.rpc_authorized', 'true', true);

  IF new.reference_id IS NOT NULL THEN
    SELECT invoice_number INTO v_linked_inv_number
    FROM public.invoices
    WHERE id = new.reference_id AND company_id = new.company_id;
  END IF;

  IF v_linked_inv_number IS NULL THEN
    SELECT inv.invoice_number INTO v_linked_inv_number
    FROM public.payment_allocations pa
    JOIN public.invoices inv ON inv.id = pa.invoice_id
    WHERE pa.payment_id = new.id
      AND pa.deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF new.party_id IS NULL THEN
    v_acc_suspense := new.counterparty_account_id;
    IF v_acc_suspense IS NULL THEN
      SELECT id INTO v_acc_suspense
      FROM public.accounts
      WHERE company_id = new.company_id AND allow_posting = true AND is_active = true AND deleted_at IS NULL
        AND code IN ('2199', '2190', '1199')
      ORDER BY CASE code WHEN '2199' THEN 0 WHEN '2190' THEN 1 WHEN '1199' THEN 2 END
      LIMIT 1;
      IF v_acc_suspense IS NULL THEN
        RAISE EXCEPTION 'auto_post_failed: السند % بدون طرف تجاري وبدون حساب مقابل — يجب تحديد الطرف أو الحساب المقابل بدلاً من ترحيله بدون هوية.', new.payment_number
          USING ERRCODE = '23514';
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.accounts WHERE id = v_acc_suspense AND company_id = new.company_id
    ) THEN
      RAISE EXCEPTION 'tenant_violation: الحساب المقابل للسند % لا ينتمي لشركة السند', new.payment_number;
    END IF;

    v_reference_type := CASE
      WHEN new.type = 'transfer' THEN 'transfer_bond'
      WHEN new.type = 'receipt' THEN 'receipt_bond'
      ELSE 'payment_bond'
    END;
    v_transfer_desc := 'تحويل من ' || COALESCE(v_src_acc_name, 'خزينة')
      || ' إلى ' || COALESCE(v_dst_acc_name, 'خزينة')
      || CASE WHEN new.payment_number IS NOT NULL AND new.payment_number <> '' THEN ' - سند ' || new.payment_number ELSE '' END;

    INSERT INTO public.journal_entries (company_id, branch_id, fiscal_year_id, entry_date, reference_type, reference_id, description, status, created_by)
    VALUES (new.company_id, new.branch_id, v_fiscal_year_id, new.payment_date, v_reference_type, new.id,
            COALESCE(NULLIF(TRIM(new.notes), ''), CASE WHEN new.type = 'transfer' THEN v_transfer_desc ELSE 'ترحيل تلقائي - سند حساب عام ' || COALESCE(new.payment_number,'') END),
            'draft', COALESCE(new.updated_by, new.created_by, auth.uid()))
    RETURNING id INTO v_je_id;

    IF new.type = 'transfer' THEN
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, v_acc_suspense, new.company_id, new.branch_id, v_base_amount, 0, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_transfer_desc);
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, 0, v_base_amount, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_transfer_desc);
    ELSIF new.type = 'receipt' THEN
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, v_base_amount, 0, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), 'قبض - ' || COALESCE(new.payment_number,''));
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, v_acc_suspense, new.company_id, new.branch_id, 0, v_base_amount, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), COALESCE(NULLIF(TRIM(new.notes),''), 'إيراد/مقابل - ' || COALESCE(new.payment_number,'')));
    ELSE
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, v_acc_suspense, new.company_id, new.branch_id, v_base_amount, 0, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), COALESCE(NULLIF(TRIM(new.notes),''), 'مقابل/صرف - ' || COALESCE(new.payment_number,'')));
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, 0, v_base_amount, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), 'صرف - ' || COALESCE(new.payment_number,''));
    END IF;

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
    RETURN new;
  END IF;

  SELECT type, COALESCE(NULLIF(TRIM(name), ''), '')
  INTO v_party_type, v_party_name
  FROM public.parties
  WHERE id = new.party_id;
  IF v_party_type IS NULL THEN
    RAISE EXCEPTION 'auto_post_failed: لا يوجد طرف (عميل/مورد) للسند % - party_id % غير موجود', new.payment_number, new.party_id;
  END IF;

  IF v_linked_inv_number IS NOT NULL THEN
    v_party_line_desc := (CASE WHEN new.type = 'receipt' THEN 'سداد فاتورة مبيعات رقم ' ELSE 'سداد فاتورة مشتريات رقم ' END)
      || v_linked_inv_number
      || CASE WHEN new.payment_number IS NOT NULL AND new.payment_number <> '' THEN ' - سند رقم ' || new.payment_number ELSE '' END;
  ELSIF new.notes IS NOT NULL AND TRIM(new.notes) <> '' THEN
    IF STRPOS(TRIM(new.notes), COALESCE(new.payment_number, '___')) > 0 THEN
      v_party_line_desc := TRIM(new.notes);
    ELSE
      v_party_line_desc := TRIM(new.notes) || CASE WHEN new.payment_number IS NOT NULL AND new.payment_number <> '' THEN ' - سند ' || new.payment_number ELSE '' END;
    END IF;
  ELSE
    v_party_line_desc := (CASE WHEN new.type = 'receipt' THEN 'تخفيض مدينون' ELSE 'تخفيض دائنون' END)
      || CASE WHEN new.payment_number IS NOT NULL AND new.payment_number <> '' THEN ' - سند ' || new.payment_number ELSE '' END;
  END IF;

  IF v_src_acc_name IS NOT NULL AND STRPOS(v_party_line_desc, v_src_acc_name) = 0 THEN
    v_party_line_desc := v_party_line_desc || ' (' || v_src_acc_name || ')';
  END IF;

  IF v_is_cross AND STRPOS(v_party_line_desc, 'بسعر صرف') = 0 THEN
    v_party_line_desc := v_party_line_desc
      || ' — بسعر صرف: سداد ' || TRIM(TO_CHAR(new.amount, 'FM999,999,999,990.##')) || ' ' || v_pay_currency
      || ' مقابل ' || TRIM(TO_CHAR(v_settle_amount, 'FM999,999,999,990.##')) || ' ' || v_settle_currency;
  END IF;

  v_treasury_line_desc :=
    (CASE
      WHEN new.type = 'receipt' THEN 'قبض من '
      WHEN LOWER(COALESCE(new.payment_method, '')) IN ('bank', 'transfer')
           OR STRPOS(COALESCE(v_src_acc_name, ''), 'صراف') > 0
           OR STRPOS(COALESCE(v_src_acc_name, ''), 'بنك') > 0
        THEN 'تحويل إلى '
      ELSE 'صرف إلى '
    END)
    || COALESCE(NULLIF(v_party_name, ''), 'طرف تجاري')
    || CASE WHEN new.payment_number IS NOT NULL AND new.payment_number <> '' THEN ' - سند ' || new.payment_number ELSE '' END;

  v_acc_ar := fn_get_account_id(new.company_id, '1100');
  v_acc_ap := fn_get_account_id(new.company_id, '2100');

  IF v_party_type = 'customer' OR (v_party_type = 'both' AND new.type = 'receipt') THEN
    IF v_acc_ar IS NULL THEN
      RAISE EXCEPTION 'auto_post_failed: حساب AR(1100) غير موجود للشركة %', new.company_id;
    END IF;
    INSERT INTO public.journal_entries (company_id, branch_id, fiscal_year_id, entry_date, reference_type, reference_id, description, status, created_by)
    VALUES (new.company_id, new.branch_id, v_fiscal_year_id, new.payment_date,
      CASE WHEN new.type = 'receipt' THEN 'receipt_bond' ELSE 'payment_bond' END, new.id,
      COALESCE(NULLIF(TRIM(new.notes), ''), v_party_line_desc),
      'draft', COALESCE(new.updated_by, new.created_by, auth.uid()))
    RETURNING id INTO v_je_id;

    IF new.type = 'receipt' THEN
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, v_base_amount, 0, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_treasury_line_desc, NULL);
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, v_acc_ar, new.company_id, new.branch_id, 0, v_base_amount, v_settle_amount, v_settle_currency, v_settle_rate, v_party_line_desc, new.party_id);
    ELSE
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, v_acc_ar, new.company_id, new.branch_id, v_base_amount, 0, v_settle_amount, v_settle_currency, v_settle_rate, v_party_line_desc, new.party_id);
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, 0, v_base_amount, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_treasury_line_desc, NULL);
    END IF;

  ELSIF v_party_type = 'supplier' OR (v_party_type = 'both' AND new.type IN ('disbursement', 'payment')) THEN
    IF v_acc_ap IS NULL THEN
      RAISE EXCEPTION 'auto_post_failed: حساب AP(2100) غير موجود للشركة %', new.company_id;
    END IF;
    INSERT INTO public.journal_entries (company_id, branch_id, fiscal_year_id, entry_date, reference_type, reference_id, description, status, created_by)
    VALUES (new.company_id, new.branch_id, v_fiscal_year_id, new.payment_date,
      CASE WHEN new.type IN ('disbursement', 'payment') THEN 'payment_bond' ELSE 'receipt_bond' END, new.id,
      COALESCE(NULLIF(TRIM(new.notes), ''), v_party_line_desc),
      'draft', COALESCE(new.updated_by, new.created_by, auth.uid()))
    RETURNING id INTO v_je_id;

    IF new.type IN ('disbursement', 'payment') THEN
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, v_acc_ap, new.company_id, new.branch_id, v_base_amount, 0, v_settle_amount, v_settle_currency, v_settle_rate, v_party_line_desc, new.party_id);
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, 0, v_base_amount, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_treasury_line_desc, NULL);
    ELSE
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, new.account_id, new.company_id, new.branch_id, v_base_amount, 0, new.amount, v_pay_currency, COALESCE(new.exchange_rate,1), v_treasury_line_desc, NULL);
      INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, company_id, branch_id, debit_amount, credit_amount, foreign_amount, currency_code, exchange_rate, description, party_id)
      VALUES (v_je_id, v_acc_ap, new.company_id, new.branch_id, 0, v_base_amount, v_settle_amount, v_settle_currency, v_settle_rate, v_party_line_desc, new.party_id);
    END IF;
  END IF;

  UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  RETURN new;
END;
$function$;
