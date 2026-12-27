-- ============================================================================
-- Migration: 20261227234000_clean_duplicate_auto_invoices_and_entries.sql
-- Purpose:
--   1) Reverse 6 confirmed auto-backfill / currency-conversion duplicate JEs
--      (strictly balanced mirror-image reversals with [REF-JE:<id>] tags and
--      reversed_by_je_id linking — zero hard deletes):
--        - JE#10082525 (1,277.38 SAR, الذبحاني)   -> dup of JE#7448 (W1-2026-22237)
--        - JE#10082526 (3,083.48 SAR, ابو حامس)   -> dup of JE#7449 (W1-2026-22238)
--        - JE#10082522 (  420.00 SAR, زايد بن لادن) -> dup of JE#7452 (W2-2026-66144)
--        - JE#7453 + JE#7454 (0.032 + 14.398 = 14.43 SAR, مبارك بن شوخ قشن)
--          -> garbled auto-backfill dup of clean JE#10082527 (6,500 YER / 14.43 SAR)
--        - JE#10077103 (0.4723 SAR, W2-2026-61829) -> leftover after conversion JE#10083639
--   2) Void 5 confirmed byte-for-byte duplicate re-entered purchase invoices
--      (10,198.00 SAR total; all 5 have 0 inventory_transactions so stock is
--      untouched; keeps the original/stock-linked invoices intact):
--        - PUR-B1-20261208-0026 (2,275.00 SAR, الرياد) -> keep PUR-WA-20261226-0003 (6 stock tx)
--        - PUR-B1-20261220-0004 (3,623.00 SAR, موسسة الطيري) -> keep PUR-B1-20261204-0005 (#9560)
--        - PUR-B1-20261209-0004 (2,650.00 SAR, الرياد) -> keep W1-2026-22232
--        - PUR-B1-20261209-0001 (  650.00 SAR, الرياد) -> keep W1-2026-22233
--        - PUR-B1-20261209-0003 (1,000.00 SAR, الرياد) -> keep W1-2026-22231
--   3) Add root-cause guard `fn_block_unlinked_legacy_invoice_je()` to prevent
--      any future orphaned `reference_type = 'invoice'` JE with NULL reference_id.
-- ============================================================================

-- 0. Extend exact mirror-image reversal whitelist for `invoice_duplicate_reversal`
--    (so inactive legacy accounts such as MZ-140 in JE#10077103 can be reversed cleanly).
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
              'voucher_reversal',
              'bond_currency_correction',
              'invoice_duplicate_reversal'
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
                  (NEW.reference_type = 'voucher_reversal'
                   AND original_je.id = NEW.reference_id
                   AND original_je.reference_type = 'voucher')
                  OR (NEW.reference_type = 'invoice_duplicate_reversal'
                      AND original_je.id = NEW.reference_id
                      AND original_je.reference_type IN ('invoice','sales_invoice','purchase_invoice','other'))
                  OR (NEW.reference_type = 'bond_currency_correction'
                      AND (
                        (original_je.id = NEW.reference_id
                         AND original_je.reference_type IN ('receipt_bond_reversal','payment_bond_reversal'))
                        OR (original_je.reference_type IN ('receipt_bond','payment_bond')
                            AND original_je.reference_id = (
                              SELECT rev_src.reference_id
                              FROM public.journal_entries rev_src
                              WHERE rev_src.id = NEW.reference_id
                                AND rev_src.company_id = NEW.company_id
                                AND rev_src.reference_type IN ('receipt_bond_reversal','payment_bond_reversal')
                            ))
                      ))
                  OR (NEW.reference_type NOT IN ('voucher_reversal','invoice_duplicate_reversal','bond_currency_correction')
                      AND original_je.reference_id = NEW.reference_id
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
       'voucher_reversal',
       'bond_currency_correction',
       'invoice_duplicate_reversal'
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
          (v_parent.reference_type = 'voucher_reversal'
           AND original_je.id = v_parent.reference_id
           AND original_je.reference_type = 'voucher')
          OR (v_parent.reference_type = 'invoice_duplicate_reversal'
              AND original_je.id = v_parent.reference_id
              AND original_je.reference_type IN ('invoice','sales_invoice','purchase_invoice','other'))
          OR (v_parent.reference_type = 'bond_currency_correction'
              AND (
                (original_je.id = v_parent.reference_id
                 AND original_je.reference_type IN ('receipt_bond_reversal','payment_bond_reversal'))
                OR (original_je.reference_type IN ('receipt_bond','payment_bond')
                    AND original_je.reference_id = (
                      SELECT rev_src.reference_id
                      FROM public.journal_entries rev_src
                      WHERE rev_src.id = v_parent.reference_id
                        AND rev_src.company_id = v_parent.company_id
                        AND rev_src.reference_type IN ('receipt_bond_reversal','payment_bond_reversal')
                    ))
              ))
          OR (v_parent.reference_type NOT IN ('voucher_reversal','invoice_duplicate_reversal','bond_currency_correction')
              AND original_je.reference_id = v_parent.reference_id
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

DO $$
DECLARE
  v_company_id CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_je RECORD;
  v_inv RECORD;
  v_rev_id uuid;
  v_rev_count integer := 0;
  v_void_count integer := 0;
  v_dup_je_numbers CONSTANT bigint[] := ARRAY[
    10082525, 10082526, 10082522,
    7453, 7454,
    10077103
  ];
  v_dup_invoice_numbers CONSTANT text[] := ARRAY[
    'PUR-B1-20261208-0026',
    'PUR-B1-20261220-0004',
    'PUR-B1-20261209-0004',
    'PUR-B1-20261209-0001',
    'PUR-B1-20261209-0003'
  ];
BEGIN
  PERFORM set_config('app.rpc_authorized', 'true', true);
  PERFORM set_config('app.reversing_doc', 'true', true);

  -- 1. Reverse 6 confirmed auto-backfill / currency-conversion duplicate JEs
  FOR v_je IN
    SELECT *
    FROM public.journal_entries
    WHERE company_id = v_company_id
      AND entry_number = ANY(v_dup_je_numbers)
      AND status = 'posted'
      AND deleted_at IS NULL
      AND reversed_by_je_id IS NULL
    ORDER BY entry_number
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.journal_entries rx
      WHERE rx.company_id = v_company_id
        AND rx.deleted_at IS NULL
        AND rx.description LIKE '%[REF-JE:' || v_je.id::text || ']%'
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date,
      reference_type, reference_id, description, status, created_by
    )
    VALUES (
      v_je.company_id, v_je.branch_id, v_je.fiscal_year_id, v_je.entry_date,
      'invoice_duplicate_reversal', v_je.id,
      'عكس قيد فاتورة مكرر تلقائياً #' || v_je.entry_number || ' [REF-JE:' || v_je.id::text || ']',
      'draft', v_je.created_by
    )
    RETURNING id INTO v_rev_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, company_id, branch_id,
      debit_amount, credit_amount, foreign_amount, currency_code,
      exchange_rate, description, party_id
    )
    SELECT
      v_rev_id, l.account_id, l.company_id, l.branch_id,
      l.credit_amount, l.debit_amount, l.foreign_amount, l.currency_code,
      l.exchange_rate,
      'عكس قيد فاتورة مكرر تلقائياً #' || v_je.entry_number,
      l.party_id
    FROM public.journal_entry_lines l
    WHERE l.journal_entry_id = v_je.id
      AND l.deleted_at IS NULL;

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_rev_id;
    UPDATE public.journal_entries SET reversed_by_je_id = v_rev_id WHERE id = v_je.id;
    v_rev_count := v_rev_count + 1;
  END LOOP;

  RAISE NOTICE 'Reversed % duplicate auto-backfill/conversion journal entries.', v_rev_count;

  -- 2. Void 5 confirmed byte-for-byte duplicate re-entered purchase invoices
  --    and reverse their active posted JEs (all 5 verified to have 0 stock tx).
  PERFORM set_config('app.voiding_invoice', 'true', true);

  FOR v_inv IN
    SELECT *
    FROM public.invoices
    WHERE company_id = v_company_id
      AND invoice_number = ANY(v_dup_invoice_numbers)
      AND deleted_at IS NULL
      AND status <> 'void'
    ORDER BY invoice_number
  LOOP
    FOR v_je IN
      SELECT *
      FROM public.journal_entries
      WHERE company_id = v_company_id
        AND reference_id = v_inv.id
        AND reference_type IN ('purchase_invoice', 'purchase_invoice_edit', 'invoice')
        AND status = 'posted'
        AND deleted_at IS NULL
        AND reversed_by_je_id IS NULL
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.journal_entries rx
        WHERE rx.company_id = v_company_id
          AND rx.deleted_at IS NULL
          AND rx.description LIKE '%[REF-JE:' || v_je.id::text || ']%'
      ) THEN
        CONTINUE;
      END IF;

      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id, entry_date,
        reference_type, reference_id, description, status, created_by
      )
      VALUES (
        v_je.company_id, v_je.branch_id, v_je.fiscal_year_id, v_je.entry_date,
        'purchase_invoice_void', v_inv.id,
        'عكس وإلغاء فاتورة مشتريات مكررة ' || v_inv.invoice_number || ' (قيد #' || v_je.entry_number || ') [REF-JE:' || v_je.id::text || ']',
        'draft', v_je.created_by
      )
      RETURNING id INTO v_rev_id;

      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, company_id, branch_id,
        debit_amount, credit_amount, foreign_amount, currency_code,
        exchange_rate, description, party_id
      )
      SELECT
        v_rev_id, l.account_id, l.company_id, l.branch_id,
        l.credit_amount, l.debit_amount, l.foreign_amount, l.currency_code,
        l.exchange_rate,
        'عكس فاتورة مشتريات مكررة ' || v_inv.invoice_number,
        l.party_id
      FROM public.journal_entry_lines l
      WHERE l.journal_entry_id = v_je.id
        AND l.deleted_at IS NULL;

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_rev_id;
      UPDATE public.journal_entries SET reversed_by_je_id = v_rev_id WHERE id = v_je.id;
    END LOOP;

    UPDATE public.invoices
    SET status = 'void',
        paid_amount = 0,
        advance_payment = 0,
        notes = TRIM(COALESCE(notes, '') || CASE WHEN COALESCE(notes, '') = '' THEN '' ELSE ' | ' END || 'ملغاة تلقائياً: فاتورة مشتريات مكررة مطابقة لفاتورة سابقة معتمدة'),
        updated_at = NOW()
    WHERE id = v_inv.id;

    v_void_count := v_void_count + 1;
  END LOOP;

  PERFORM set_config('app.voiding_invoice', 'false', true);
  RAISE NOTICE 'Voided % duplicate re-entered purchase invoices.', v_void_count;
END $$;

-- 3. Prevent any future orphaned `reference_type = 'invoice'` JE with NULL reference_id
CREATE OR REPLACE FUNCTION public.fn_block_unlinked_legacy_invoice_je()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('app.reversing_doc', true) = 'true'
     AND OLD.status = 'posted'
     AND NEW.status = 'posted'
     AND OLD.reversed_by_je_id IS NULL
     AND NEW.reversed_by_je_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.deleted_at IS NULL
     AND NEW.reference_type = 'invoice'
     AND NEW.reference_id IS NULL
     AND current_setting('app.allow_unlinked_invoice', true) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'unlinked_invoice_blocked: يُمنع إنشاء أو ترحيل قيد فاتورة (invoice) بدون معرّف مرجع (reference_id) لمنع التكرار المحاسبي.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_block_unlinked_legacy_invoice_je ON public.journal_entries;
CREATE TRIGGER trg_block_unlinked_legacy_invoice_je
  BEFORE INSERT OR UPDATE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_unlinked_legacy_invoice_je();
