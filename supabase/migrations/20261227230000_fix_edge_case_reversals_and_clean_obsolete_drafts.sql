-- ============================================================================
-- Migration: 20261227230000_fix_edge_case_reversals_and_clean_obsolete_drafts.sql
-- Purpose:
--   1) Reverse duplicate misattributed payment bond JE#13382 (W-V2026-3490-3,
--      6,500.00 SAR charged solely to الذبحاني لقطع الغيار), keeping the
--      correctly split legacy voucher JE#10082394 (حيدر جرمان 2,500 +
--      الذبحاني 2,000 + محمد عارف الزغروري 2,000 = 6,500 SAR) intact.
--   2) Fix currency mismatch on JE#20000047 (receipt_bond_reversal of JE#13397
--      for حسن عبده حسن مصلح الحلقي, 58,000 YER / 128.76 SAR) which was posted
--      in SAR (foreign_amount = 0) instead of YER. Posts a balanced 4-line
--      `bond_currency_correction` JE canceling the SAR lines of JE#20000047
--      and applying the exact YER mirror reversal of JE#13397.
--      Result: SAR = 0.00 (no phantom balance), YER = +56,497.00 (exact).
--   3) Soft-delete 20 confirmed obsolete/duplicate `draft` journal entries:
--      - 19 duplicate `voucher` drafts from 2026-12-07 that already have
--        exact posted counterparts (16 exact party+date+amount, plus 10083083
--        -> JE#11532, 10083408 -> JE#13526, 10083637 -> JE#39275).
--      - 1 obsolete `reclassification` draft JE#20000029 (3.00 SAR on 101005),
--        already superseded by Wave 74 JE#39215 (101005 posted balance = 0.00).
--      NOTE: JE#10083004 (2026-11-26, 1,724.00 SAR, عمر باعقبة المكلا) is
--      intentionally preserved as draft pending explicit user confirmation
--      because no posted JE, payment, or invoice matches 1,724.00 SAR.
-- ============================================================================

-- 1. Narrowly extend exact mirror-image reversal whitelist to support
--    `bond_currency_correction` (reversing wrong-currency reversal JE +
--    posting true-currency mirror of its parent receipt/payment bond).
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
              'bond_currency_correction'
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
                  OR (NEW.reference_type NOT IN ('voucher_reversal','bond_currency_correction')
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
       'bond_currency_correction'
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
          OR (v_parent.reference_type NOT IN ('voucher_reversal','bond_currency_correction')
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

-- 1b. Allow soft-deleting legacy draft lines whose party_id is unchanged
--     (some 2026-12-07 MZ-135 draft lines carry an orphaned party_id that no
--     longer exists in `parties`, which is why they failed to post).
CREATE OR REPLACE FUNCTION public.fn_check_journal_line_party_tenant()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_party_company uuid;
  v_entry_company uuid;
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.deleted_at IS NULL
     AND NEW.deleted_at IS NOT NULL
     AND NEW.party_id IS NOT DISTINCT FROM OLD.party_id THEN
    RETURN NEW;
  END IF;

  IF NEW.party_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT company_id INTO v_party_company
  FROM parties WHERE id = NEW.party_id;

  v_entry_company := COALESCE(NEW.company_id, (
    SELECT company_id FROM journal_entries WHERE id = NEW.journal_entry_id
  ));

  IF v_party_company IS NULL THEN
    RAISE EXCEPTION 'tenant_violation: الطرف التجاري % غير موجود', NEW.party_id;
  END IF;

  IF v_party_company != v_entry_company THEN
    RAISE EXCEPTION 'tenant_violation: الطرف % ينتمي للشركة % وليس للشركة %',
      NEW.party_id, v_party_company, v_entry_company;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Reverse duplicate misattributed JE#13382 (6,500 SAR -> الذبحاني فقط)
--    AND correct currency mismatch on JE#20000047 (58,000 YER reversed in SAR).
DO $$
DECLARE
  v_company_id CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_src RECORD;
  v_parent_je RECORD;
  v_new_je_id uuid;
  v_cleaned_count integer := 0;
BEGIN
  PERFORM set_config('app.rpc_authorized', 'true', true);
  PERFORM set_config('app.reversing_doc', 'true', true);

  -- 2a. Reverse JE#13382 (payment_bond W-V2026-3490-3, 6,500.00 SAR)
  SELECT * INTO v_src
  FROM public.journal_entries
  WHERE company_id = v_company_id
    AND entry_number = 13382
    AND reference_type = 'payment_bond'
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
  LIMIT 1;

  IF v_src.id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.journal_entries rx
    WHERE rx.company_id = v_company_id
      AND rx.deleted_at IS NULL
      AND rx.description LIKE '%[REF-JE:' || v_src.id::text || ']%'
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date,
      reference_type, reference_id, description, status, created_by
    )
    VALUES (
      v_src.company_id, v_src.branch_id, v_src.fiscal_year_id, v_src.entry_date,
      'payment_bond_reversal', v_src.reference_id,
      'عكس قيد صرف مكرر ومحمّل خطأ على مورد واحد #13382 (W-V2026-3490-3) — الإبقاء على القيد الموزّع الصحيح #10082394 [REF-JE:' || v_src.id::text || ']',
      'draft', v_src.created_by
    )
    RETURNING id INTO v_new_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, company_id, branch_id,
      debit_amount, credit_amount, foreign_amount, currency_code,
      exchange_rate, description, party_id
    )
    SELECT
      v_new_je_id, l.account_id, l.company_id, l.branch_id,
      l.credit_amount, l.debit_amount, l.foreign_amount, l.currency_code,
      l.exchange_rate,
      'عكس قيد صرف مكرر #13382 (الإبقاء على التوزيع الصحيح في #10082394)',
      l.party_id
    FROM public.journal_entry_lines l
    WHERE l.journal_entry_id = v_src.id
      AND l.deleted_at IS NULL;

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_new_je_id;
    UPDATE public.journal_entries SET reversed_by_je_id = v_new_je_id WHERE id = v_src.id;
    RAISE NOTICE 'Reversed duplicate JE#13382 -> new JE id=%', v_new_je_id;
  END IF;

  -- 2b. Fix currency mismatch on JE#20000047 (SAR -> YER 58,000.00 / 128.76 SAR)
  SELECT * INTO v_src
  FROM public.journal_entries
  WHERE company_id = v_company_id
    AND entry_number = 20000047
    AND reference_type = 'receipt_bond_reversal'
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
  LIMIT 1;

  IF v_src.id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.journal_entries rx
    WHERE rx.company_id = v_company_id
      AND rx.deleted_at IS NULL
      AND rx.description LIKE '%[REF-JE:' || v_src.id::text || ']%'
  ) THEN
    SELECT * INTO v_parent_je
    FROM public.journal_entries
    WHERE company_id = v_company_id
      AND entry_number = 13397
      AND reference_type = 'receipt_bond'
      AND reference_id = v_src.reference_id
      AND status = 'posted'
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_parent_je.id IS NOT NULL THEN
      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id, entry_date,
        reference_type, reference_id, description, status, created_by
      )
      VALUES (
        v_src.company_id, v_src.branch_id, v_src.fiscal_year_id, v_src.entry_date,
        'bond_currency_correction', v_src.id,
        'تصحيح عملة عكس القيد #20000047 من SAR إلى YER (58,000 ر.ي) لسند W-V2026-7585-4 [REF-JE:' || v_src.id::text || ']',
        'draft', v_src.created_by
      )
      RETURNING id INTO v_new_je_id;

      -- Cancel wrong SAR lines of JE#20000047
      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, company_id, branch_id,
        debit_amount, credit_amount, foreign_amount, currency_code,
        exchange_rate, description, party_id
      )
      SELECT
        v_new_je_id, l.account_id, l.company_id, l.branch_id,
        l.credit_amount, l.debit_amount, l.foreign_amount, l.currency_code,
        l.exchange_rate,
        'إلغاء أثر العملة الخاطئة (SAR) من القيد العكسي #20000047',
        l.party_id
      FROM public.journal_entry_lines l
      WHERE l.journal_entry_id = v_src.id
        AND l.deleted_at IS NULL;

      -- Apply exact YER mirror-reversal of JE#13397
      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, company_id, branch_id,
        debit_amount, credit_amount, foreign_amount, currency_code,
        exchange_rate, description, party_id
      )
      SELECT
        v_new_je_id, l.account_id, l.company_id, l.branch_id,
        l.credit_amount, l.debit_amount, l.foreign_amount, l.currency_code,
        l.exchange_rate,
        'عكس صحيح بعملة القيد الأصلية (YER 58,000) للقيد المكرر #13397',
        l.party_id
      FROM public.journal_entry_lines l
      WHERE l.journal_entry_id = v_parent_je.id
        AND l.deleted_at IS NULL;

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_new_je_id;
      UPDATE public.journal_entries SET reversed_by_je_id = v_new_je_id WHERE id = v_src.id;
      RAISE NOTICE 'Corrected currency on JE#20000047 -> new JE id=%', v_new_je_id;
    END IF;
  END IF;

  -- 3. Soft-delete 20 confirmed obsolete/duplicate draft JEs
  --    (trg_sync_journal_lines_delete automatically soft-deletes their lines).
  UPDATE public.journal_entries
  SET deleted_at = NOW(),
      description = COALESCE(description, '') || ' [تنظيف: مسودة مكررة/ملغاة تم ترحيل مقابلها مسبقاً]'
  WHERE company_id = v_company_id
    AND status = 'draft'
    AND deleted_at IS NULL
    AND entry_number IN (
      -- 19 duplicate legacy voucher drafts from 2026-12-07
      10083083, 10083224, 10083225, 10083294, 10083339,
      10083408, 10083443, 10083466, 10083467, 10083468,
      10083469, 10083470, 10083509, 10083533, 10083547,
      10083548, 10083555, 10083558, 10083637,
      -- 1 obsolete reclassification draft superseded by Wave 74 JE#39215
      20000029
    );
  GET DIAGNOSTICS v_cleaned_count = ROW_COUNT;
  RAISE NOTICE 'Soft-deleted % obsolete/duplicate draft journal entries.', v_cleaned_count;
END $$;
