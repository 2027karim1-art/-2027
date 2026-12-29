-- ============================================================================
-- Migration: Set exact 2026 closing rent balances on landlord statements
--            (Shop: 1,713.00 SAR owed | Bin Aqeel: 600,000.00 YER owed)
--            and update post_due_monthly_rents() with clear Arabic month notes
-- Target:    ALNDARI ERP (zfglmfzisduofavjibby)
-- Reconciliation (exact to 0.0000):
--   Before:
--     2141020002 total GL = -845.6000 SAR
--       - party_id = shop_landlord: +242.0000 SAR (from JE #41082 payment)
--       - party_id = NULL:          -1,087.6000 SAR (-855.00 shop - 232.60 Bin Aqeel 100k YER)
--     fn_canonical_party_currency_balances:
--       - Shop landlord (a1be0811...): +242.00 SAR
--       - Bin Aqeel    (1f5c32af...):    0.00 YER
--   After:
--     JE 1 (attribute NULL 2141020002 -> landlords):
--       DR 2141020002 (party_id=NULL)          1,087.60 SAR
--       CR 2141020002 (party_id=shop_landlord)   855.00 SAR
--       CR 2141020002 (party_id=bin_aqeel)       232.60 SAR (100,000.00 YER @ 0.002326)
--       => NULL on 2141020002 becomes exact 0.0000 SAR
--     JE 2 (remaining Dec 2026 shop rent):
--       DR 3211020011 (shop expense)           1,100.00 SAR
--       CR 2141020002 (party_id=shop_landlord) 1,100.00 SAR
--       => Shop landlord owed = exact 1,713.00 SAR (613.00 + 1,100.00)
--     JE 3 (remaining 5 months Jul-Nov 2026 Bin Aqeel warehouse):
--       DR 3211020021 (Bin Aqeel expense)      1,163.00 SAR (500,000.00 YER @ 0.002326)
--       CR 2141020002 (party_id=bin_aqeel)     1,163.00 SAR (500,000.00 YER @ 0.002326)
--       => Bin Aqeel owed = exact 600,000.00 YER (1,395.60 SAR)
--   2027-01-31 auto-accrual (pg_cron #6):
--     - Shop: +1,100.00 SAR  => 2,813.00 SAR
--     - Bin Aqeel: +100,000.00 YER => 700,000.00 YER
--     - Clear Arabic note: "إيجار شهر يناير 2027 (2027-01) — ..."
-- ============================================================================

DO $$
DECLARE
  v_cid           CONSTANT uuid := '7f3a9c21-5b4e-4d8a-9e12-6c0d3b8a5f47';
  v_owner_id      CONSTANT uuid := 'ed408868-2de1-451c-9dbd-abbe734c253c';
  v_fy_2026       CONSTANT uuid := 'a2e618c1-7f9e-512e-a9c0-ff8538dbd85b';
  v_br_wael       CONSTANT uuid := 'd8771318-20f8-4260-9ac6-e40c3378a5e1';
  v_party_shop    CONSTANT uuid := 'a1be0811-bdc8-4188-ba83-b373a8ab214a';
  v_party_aqeel   CONSTANT uuid := '1f5c32af-5eab-4a39-9b07-fdb516d8137f';

  v_ref_attr      CONSTANT uuid := 'a1b2c3d4-2141-2026-0001-000001087600';
  v_ref_shop_dec  CONSTANT uuid := 'a1b2c3d4-2141-2026-0002-000001100000';
  v_ref_aq_5m     CONSTANT uuid := 'a1b2c3d4-2141-2026-0003-000005000000';

  v_acc_liab      uuid;
  v_acc_shop_exp  uuid;
  v_acc_aq_exp    uuid;
  v_yer_rate      numeric;
  v_aq_1m_base    numeric(18, 4);
  v_aq_5m_base    numeric(18, 4);
  v_je_id         uuid;
BEGIN
  SELECT id INTO v_acc_liab     FROM public.accounts WHERE company_id = v_cid AND code = '2141020002' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_shop_exp FROM public.accounts WHERE company_id = v_cid AND code = '3211020011' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_acc_aq_exp   FROM public.accounts WHERE company_id = v_cid AND code = '3211020021' AND deleted_at IS NULL LIMIT 1;

  IF v_acc_liab IS NULL OR v_acc_shop_exp IS NULL OR v_acc_aq_exp IS NULL THEN
    RAISE EXCEPTION 'Required rent accounts (2141020002, 3211020011, 3211020021) missing';
  END IF;

  SELECT er.rate_to_base INTO v_yer_rate
  FROM public.exchange_rates er
  WHERE er.company_id = v_cid
    AND UPPER(TRIM(er.currency_code)) = 'YER'
    AND er.effective_date <= DATE '2026-12-31'
  ORDER BY er.effective_date DESC, er.created_at DESC
  LIMIT 1;

  IF v_yer_rate IS NULL OR v_yer_rate <= 0 THEN
    RAISE EXCEPTION 'Active YER exchange rate not found';
  END IF;

  v_aq_1m_base := ROUND(public.fn_to_base_amount('YER', 100000.00, v_yer_rate), 2);
  v_aq_5m_base := ROUND(public.fn_to_base_amount('YER', 500000.00, v_yer_rate), 2);

  PERFORM set_config('app.explicit_agent_edit', 'true', true);
  PERFORM set_config('app.rpc_authorized', 'true', true);

  -- 1) Attribute unallocated 2141020002 (party_id = NULL, -1,087.60 SAR) to both landlords
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'rent_payable_attribution'
      AND reference_id = v_ref_attr
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_cid, v_br_wael, v_fy_2026, DATE '2026-12-29',
      'تخصيص رصيد الإيجارات المستحقة (2141020002) على حسابي المؤجرين: إيجار المحل الرئيسي (855.00 ر.س) وإيجار مخزن بن عقيل لشهر ديسمبر 2026 (100,000 ر.ي)',
      'rent_payable_attribution', v_ref_attr, 'draft', v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, company_id, branch_id, party_id,
      debit_amount, credit_amount, currency_code, foreign_amount, exchange_rate, description
    ) VALUES
      (
        v_je_id, v_acc_liab, v_cid, v_br_wael, NULL,
        855.00 + v_aq_1m_base, 0, 'SAR', 855.00 + v_aq_1m_base, 1,
        'تصفير الرصيد غير الموزّع على حساب الإيجارات المستحقة (2141020002)'
      ),
      (
        v_je_id, v_acc_liab, v_cid, v_br_wael, v_party_shop,
        0, 855.00, 'SAR', 855.00, 1,
        'رصيد مستحق سابق من إيجار المحل الرئيسي — فرع وائل (2026)'
      ),
      (
        v_je_id, v_acc_liab, v_cid, v_br_wael, v_party_aqeel,
        0, v_aq_1m_base, 'YER', 100000.00, v_yer_rate,
        'إيجار شهر ديسمبر 2026 (2026-12) — إيجار مخزن بن عقيل — فرع وائل (100,000 ر.ي)'
      );

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;

  -- 2) Main Shop closing 2026 adjustment: +1,100.00 SAR => total owed 1,713.00 SAR exact
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'rent_2026_closing_accrual'
      AND reference_id = v_ref_shop_dec
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_cid, v_br_wael, v_fy_2026, DATE '2026-12-31',
      'إيجار شهر ديسمبر 2026 (2026-12) — إيجار المحل الرئيسي — فرع وائل (ضبط المتبقي له بنهاية 2026 إلى 1,713.00 ر.س)',
      'rent_2026_closing_accrual', v_ref_shop_dec, 'draft', v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, company_id, branch_id, party_id,
      debit_amount, credit_amount, currency_code, foreign_amount, exchange_rate, description
    ) VALUES
      (
        v_je_id, v_acc_shop_exp, v_cid, v_br_wael, NULL,
        1100.00, 0, 'SAR', 1100.00, 1,
        'إيجار شهر ديسمبر 2026 (2026-12) — إيجار المحل الرئيسي — فرع وائل'
      ),
      (
        v_je_id, v_acc_liab, v_cid, v_br_wael, v_party_shop,
        0, 1100.00, 'SAR', 1100.00, 1,
        'إيجار شهر ديسمبر 2026 (2026-12) — إيجار المحل الرئيسي — فرع وائل (المتبقي بنهاية 2026: 1,713.00 ر.س)'
      );

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;

  -- 3) Bin Aqeel Warehouse remaining 5 months of 2026 (Jul-Nov 2026 = 500,000.00 YER)
  --    Combined with Dec 2026 (100,000.00 YER) => exact 600,000.00 YER owed at end of 2026
  IF NOT EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE company_id = v_cid
      AND reference_type = 'rent_2026_closing_accrual'
      AND reference_id = v_ref_aq_5m
  ) THEN
    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      v_cid, v_br_wael, v_fy_2026, DATE '2026-12-31',
      'إيجار أشهر يوليو–نوفمبر 2026 (5 أشهر × 100,000 ر.ي) — إيجار مخزن بن عقيل — فرع وائل (المتبقي بنهاية 2026 مع شهر ديسمبر: 600,000.00 ر.ي)',
      'rent_2026_closing_accrual', v_ref_aq_5m, 'draft', v_owner_id
    ) RETURNING id INTO v_je_id;

    INSERT INTO public.journal_entry_lines (
      journal_entry_id, account_id, company_id, branch_id, party_id,
      debit_amount, credit_amount, currency_code, foreign_amount, exchange_rate, description
    ) VALUES
      (
        v_je_id, v_acc_aq_exp, v_cid, v_br_wael, NULL,
        v_aq_5m_base, 0, 'YER', 500000.00, v_yer_rate,
        'إيجار أشهر يوليو–نوفمبر 2026 (5 أشهر) — إيجار مخزن بن عقيل — فرع وائل'
      ),
      (
        v_je_id, v_acc_liab, v_cid, v_br_wael, v_party_aqeel,
        0, v_aq_5m_base, 'YER', 500000.00, v_yer_rate,
        'إيجار أشهر يوليو–نوفمبر 2026 (5 أشهر × 100,000 ر.ي) — إيجار مخزن بن عقيل — فرع وائل (المتبقي مع ديسمبر: 600,000.00 ر.ي)'
      );

    UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;
  END IF;
END $$;

-- 4) Update post_due_monthly_rents() so every month-end auto-posted JE header and lines
--    display a clear Arabic month note: "إيجار شهر يناير 2027 (2027-01) — ..."
CREATE OR REPLACE FUNCTION public.post_due_monthly_rents(
  p_target_date date DEFAULT NULL,
  p_force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $func$
DECLARE
  v_eff_date        date := COALESCE(p_target_date, (now() AT TIME ZONE 'Asia/Riyadh')::date);
  v_month_start     date := date_trunc('month', v_eff_date)::date;
  v_month_end       date := (date_trunc('month', v_eff_date) + INTERVAL '1 month - 1 day')::date;
  v_period_ym       text := to_char(v_month_start, 'YYYY-MM');
  v_ar_months       CONSTANT text[] := ARRAY[
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];
  v_month_label     text := v_ar_months[EXTRACT(MONTH FROM v_month_start)::int]
                            || ' ' || to_char(v_month_start, 'YYYY')
                            || ' (' || v_period_ym || ')';
  v_note            text;
  v_uid             uuid := auth.uid();
  v_rec             RECORD;
  v_rate            numeric;
  v_base_amount     numeric;
  v_fiscal_year_id  uuid;
  v_je_id           uuid;
  v_actor_id        uuid;
  v_posted_count    int := 0;
  v_skipped_count   int := 0;
  v_failed_count    int := 0;
  v_details         jsonb := '[]'::jsonb;
  v_err             text;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_super_admin() THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_company_roles ucr
      WHERE ucr.user_id = v_uid
        AND ucr.role IN ('owner', 'admin', 'accountant', 'manager')
    ) THEN
      RAISE EXCEPTION 'access_denied: لا تملك صلاحية ترحيل الإيجارات الشهرية' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT p_force AND v_eff_date <> v_month_end THEN
    RETURN jsonb_build_object(
      'success', true,
      'ran', false,
      'reason', 'not_month_end',
      'effective_date', v_eff_date,
      'month_end', v_month_end,
      'posted_count', 0,
      'skipped_count', 0,
      'failed_count', 0
    );
  END IF;

  FOR v_rec IN
    SELECT s.*
    FROM public.recurring_rent_schedules s
    WHERE s.is_active = true
      AND v_month_end >= s.start_date
      AND (s.end_date IS NULL OR v_month_end <= s.end_date)
      AND (
        v_uid IS NULL
        OR public.is_super_admin()
        OR s.company_id IN (SELECT public.get_auth_companies())
      )
    ORDER BY s.company_id, s.branch_id, s.created_at
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.recurring_rent_runs r
      WHERE r.schedule_id = v_rec.id
        AND r.period_month = v_month_start
        AND r.status = 'posted'
    ) THEN
      v_skipped_count := v_skipped_count + 1;
      v_details := v_details || jsonb_build_object(
        'schedule', v_rec.name,
        'status', 'skipped',
        'reason', 'already_posted_for_month'
      );
      CONTINUE;
    END IF;

    BEGIN
      IF UPPER(TRIM(v_rec.currency_code)) = 'SAR' THEN
        v_rate := 1;
      ELSE
        SELECT er.rate_to_base INTO v_rate
        FROM public.exchange_rates er
        WHERE er.company_id = v_rec.company_id
          AND UPPER(TRIM(er.currency_code)) = UPPER(TRIM(v_rec.currency_code))
          AND er.effective_date <= v_month_end
        ORDER BY er.effective_date DESC, er.created_at DESC
        LIMIT 1;

        IF v_rate IS NULL OR v_rate <= 0 THEN
          RAISE EXCEPTION 'لا يوجد سعر صرف فعّال للعملة % حتى تاريخ %', v_rec.currency_code, v_month_end;
        END IF;
      END IF;

      v_base_amount := ROUND(public.fn_to_base_amount(v_rec.currency_code, v_rec.amount, v_rate), 2);
      IF v_base_amount <= 0 THEN
        RAISE EXCEPTION 'المبلغ المحوّل بالعملة الأساسية غير صالح (%)', v_base_amount;
      END IF;

      SELECT fy.id INTO v_fiscal_year_id
      FROM public.fiscal_years fy
      WHERE fy.company_id = v_rec.company_id
        AND fy.is_closed = false
        AND v_month_end BETWEEN fy.start_date AND fy.end_date
      LIMIT 1;

      IF v_fiscal_year_id IS NULL THEN
        RAISE EXCEPTION 'لا توجد سنة مالية مفتوحة تغطي تاريخ %', v_month_end;
      END IF;

      v_actor_id := COALESCE(v_uid, v_rec.created_by);
      IF v_actor_id IS NULL THEN
        SELECT c.owner_id INTO v_actor_id FROM public.companies c WHERE c.id = v_rec.company_id;
      END IF;

      v_note := 'إيجار شهر ' || v_month_label || ' — ' || v_rec.name;

      PERFORM set_config('app.rpc_authorized', 'true', true);

      INSERT INTO public.journal_entries (
        company_id, branch_id, fiscal_year_id,
        entry_date, description, reference_type, reference_id,
        status, created_by
      )
      VALUES (
        v_rec.company_id,
        v_rec.branch_id,
        v_fiscal_year_id,
        v_month_end,
        v_note,
        'recurring_rent',
        v_rec.id,
        'draft',
        v_actor_id
      )
      RETURNING id INTO v_je_id;

      INSERT INTO public.journal_entry_lines (
        journal_entry_id, account_id, company_id, branch_id, party_id,
        debit_amount, credit_amount, currency_code, exchange_rate, foreign_amount, description
      )
      VALUES
        (
          v_je_id, v_rec.debit_account_id, v_rec.company_id, v_rec.branch_id, NULL,
          v_base_amount, 0, UPPER(TRIM(v_rec.currency_code)), v_rate, v_rec.amount,
          v_note
        ),
        (
          v_je_id, v_rec.credit_account_id, v_rec.company_id, v_rec.branch_id, v_rec.party_id,
          0, v_base_amount, UPPER(TRIM(v_rec.currency_code)), v_rate, v_rec.amount,
          v_note
        );

      UPDATE public.journal_entries SET status = 'posted' WHERE id = v_je_id;

      INSERT INTO public.recurring_rent_runs (
        schedule_id, company_id, branch_id, period_month, posting_date,
        amount, currency_code, exchange_rate, base_amount,
        journal_entry_id, status, error_message, executed_at
      )
      VALUES (
        v_rec.id, v_rec.company_id, v_rec.branch_id, v_month_start, v_month_end,
        v_rec.amount, UPPER(TRIM(v_rec.currency_code)), v_rate, v_base_amount,
        v_je_id, 'posted', NULL, now()
      )
      ON CONFLICT (schedule_id, period_month) DO UPDATE SET
        posting_date = EXCLUDED.posting_date,
        amount = EXCLUDED.amount,
        currency_code = EXCLUDED.currency_code,
        exchange_rate = EXCLUDED.exchange_rate,
        base_amount = EXCLUDED.base_amount,
        journal_entry_id = EXCLUDED.journal_entry_id,
        status = 'posted',
        error_message = NULL,
        executed_at = now();

      UPDATE public.recurring_rent_schedules
      SET last_posted_month = v_month_start, updated_at = now()
      WHERE id = v_rec.id;

      v_posted_count := v_posted_count + 1;
      v_details := v_details || jsonb_build_object(
        'schedule', v_rec.name,
        'note', v_note,
        'status', 'posted',
        'period', v_period_ym,
        'posting_date', v_month_end,
        'amount', v_rec.amount,
        'currency_code', v_rec.currency_code,
        'base_amount', v_base_amount,
        'journal_entry_id', v_je_id
      );

    EXCEPTION WHEN OTHERS THEN
      v_err := SQLERRM;
      INSERT INTO public.recurring_rent_runs (
        schedule_id, company_id, branch_id, period_month, posting_date,
        amount, currency_code, exchange_rate, base_amount,
        journal_entry_id, status, error_message, executed_at
      )
      VALUES (
        v_rec.id, v_rec.company_id, v_rec.branch_id, v_month_start, v_month_end,
        v_rec.amount, UPPER(TRIM(v_rec.currency_code)), COALESCE(v_rate, 1), COALESCE(v_base_amount, 0),
        NULL, 'failed', v_err, now()
      )
      ON CONFLICT (schedule_id, period_month) DO UPDATE SET
        status = 'failed',
        error_message = EXCLUDED.error_message,
        executed_at = now();

      v_failed_count := v_failed_count + 1;
      v_details := v_details || jsonb_build_object(
        'schedule', v_rec.name,
        'status', 'failed',
        'error', v_err
      );
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'success', v_failed_count = 0,
    'ran', true,
    'period', v_period_ym,
    'posting_date', v_month_end,
    'posted_count', v_posted_count,
    'skipped_count', v_skipped_count,
    'failed_count', v_failed_count,
    'details', v_details
  );
END;
$func$;
