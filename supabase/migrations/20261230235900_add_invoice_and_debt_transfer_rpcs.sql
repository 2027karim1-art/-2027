-- Add atomic, idempotent, double-entry RPCs for:
--   1. Transferring an invoice to another party (public.transfer_invoice_party)
--   2. Transferring debt/balance between parties (public.transfer_party_debt)
-- Both RPCs NEVER mutate historical posted journal entries; they post a new balanced
-- reclassification entry on the AR/AP control account with single-sided party_id routing
-- and preserve multi-currency fields (currency_code, foreign_amount, exchange_rate).

CREATE TABLE IF NOT EXISTS public.party_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  branch_id uuid NULL REFERENCES public.branches(id),
  transfer_kind text NOT NULL CHECK (transfer_kind IN ('invoice', 'debt')),
  invoice_id uuid NULL REFERENCES public.invoices(id),
  from_party_id uuid NOT NULL REFERENCES public.parties(id),
  to_party_id uuid NOT NULL REFERENCES public.parties(id),
  amount numeric(18,4) NOT NULL CHECK (amount > 0),
  currency_code text NOT NULL DEFAULT 'SAR',
  exchange_rate numeric(18,6) NOT NULL DEFAULT 1,
  base_amount numeric(18,4) NOT NULL CHECK (base_amount > 0),
  account_side text NOT NULL DEFAULT 'ar' CHECK (account_side IN ('ar', 'ap')),
  journal_entry_id uuid NULL REFERENCES public.journal_entries(id),
  transfer_date date NOT NULL,
  reason text NULL,
  idempotency_key text NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_party_transfers_distinct_parties CHECK (from_party_id <> to_party_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_party_transfers_company_idempotency
  ON public.party_transfers (company_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_party_transfers_company_created
  ON public.party_transfers (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_party_transfers_invoice
  ON public.party_transfers (invoice_id)
  WHERE invoice_id IS NOT NULL;

ALTER TABLE public.party_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS party_transfers_select ON public.party_transfers;
CREATE POLICY party_transfers_select ON public.party_transfers
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR company_id IN (SELECT public.get_auth_companies())
  );

DROP POLICY IF EXISTS party_transfers_insert ON public.party_transfers;
CREATE POLICY party_transfers_insert ON public.party_transfers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      company_id IN (SELECT public.get_auth_companies())
      AND public.user_is_admin_or_manager(company_id)
    )
  );

GRANT SELECT ON public.party_transfers TO authenticated;
REVOKE ALL ON public.party_transfers FROM anon;

-- ---------------------------------------------------------------------------
-- 1) transfer_invoice_party
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.transfer_invoice_party(uuid, uuid, uuid, text, date, text);
CREATE OR REPLACE FUNCTION public.transfer_invoice_party(
  p_company_id uuid,
  p_invoice_id uuid,
  p_to_party_id uuid,
  p_reason text DEFAULT NULL,
  p_transfer_date date DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv record;
  v_from_party record;
  v_to_party record;
  v_existing record;
  v_base_currency text := 'SAR';
  v_cur text;
  v_rate numeric(18,6);
  v_doc_amount numeric(18,4);
  v_base_amount numeric(18,4);
  v_effective_date date := COALESCE(p_transfer_date, (timezone('Asia/Aden', now()))::date);
  v_control_account_id uuid;
  v_account_side text := 'ar';
  v_debit_party_id uuid;
  v_credit_party_id uuid;
  v_je_id uuid;
  v_entry_number bigint;
  v_transfer_id uuid;
  v_desc text;
  v_note_line text;
  v_fiscal_year_id uuid;
  v_clean_key text := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_clean_reason text := NULLIF(TRIM(COALESCE(p_reason, '')), '');
BEGIN
  IF v_uid IS NULL AND COALESCE(current_setting('app.explicit_agent_edit', true), '') <> 'true' THEN
    RAISE EXCEPTION 'unauthorized: يجب تسجيل الدخول لتنفيذ تحويل الفاتورة' USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NOT NULL THEN
    PERFORM public.fn_assert_company_access(p_company_id);
  END IF;

  -- Idempotency replay
  IF v_clean_key IS NOT NULL THEN
    SELECT pt.*, je.entry_number
      INTO v_existing
      FROM public.party_transfers pt
      LEFT JOIN public.journal_entries je ON je.id = pt.journal_entry_id
     WHERE pt.company_id = p_company_id
       AND pt.idempotency_key = v_clean_key
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'transfer_id', v_existing.id,
        'journal_entry_id', v_existing.journal_entry_id,
        'entry_number', v_existing.entry_number,
        'invoice_id', v_existing.invoice_id,
        'from_party_id', v_existing.from_party_id,
        'to_party_id', v_existing.to_party_id,
        'amount', v_existing.amount,
        'currency_code', v_existing.currency_code,
        'base_amount', v_existing.base_amount
      );
    END IF;
  END IF;

  SELECT *
    INTO v_inv
    FROM public.invoices
   WHERE id = p_invoice_id
     AND company_id = p_company_id
     AND deleted_at IS NULL
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invoice_not_found: الفاتورة غير موجودة أو محذوفة' USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.status IN ('void', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_invoice_status: لا يمكن تحويل فاتورة ملغاة (%).', COALESCE(v_inv.invoice_number, v_inv.id::text)
      USING ERRCODE = '22023';
  END IF;

  IF v_inv.party_id IS NULL THEN
    RAISE EXCEPTION 'missing_source_party: الفاتورة غير مرتبطة بطرف مصدر لتحويلها.' USING ERRCODE = '22023';
  END IF;

  IF v_inv.party_id = p_to_party_id THEN
    RAISE EXCEPTION 'same_party: لا يمكن تحويل الفاتورة إلى نفس العميل/الطرف الحالي.' USING ERRCODE = '22023';
  END IF;

  SELECT id, name, status, deleted_at
    INTO v_from_party
    FROM public.parties
   WHERE id = v_inv.party_id
     AND company_id = p_company_id;

  SELECT id, name, status, deleted_at
    INTO v_to_party
    FROM public.parties
   WHERE id = p_to_party_id
     AND company_id = p_company_id
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'target_party_not_found: العميل/الطرف المستلم غير موجود.' USING ERRCODE = 'P0002';
  END IF;

  IF v_to_party.status <> 'active' THEN
    RAISE EXCEPTION 'target_party_inactive: لا يمكن التحويل إلى طرف غير نشط أو موقوف (%).', v_to_party.name
      USING ERRCODE = '22023';
  END IF;

  SELECT UPPER(COALESCE(NULLIF(TRIM(c.base_currency), ''), 'SAR'))
    INTO v_base_currency
    FROM public.companies c
   WHERE c.id = p_company_id
   LIMIT 1;
  v_base_currency := COALESCE(v_base_currency, 'SAR');

  v_cur := UPPER(COALESCE(NULLIF(TRIM(v_inv.currency_code), ''), v_base_currency));
  v_rate := COALESCE(NULLIF(v_inv.exchange_rate, 0), 1);
  v_doc_amount := ROUND(COALESCE(v_inv.total_amount, 0), 4);
  v_base_amount := ROUND(public.fn_to_base_amount(v_cur, v_doc_amount, v_rate, v_base_currency), 4);

  IF v_doc_amount <= 0 OR v_base_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount: مبلغ الفاتورة يجب أن يكون أكبر من صفر.' USING ERRCODE = '22023';
  END IF;

  -- Determine account side & control account (prefer original posted AR/AP line if present)
  IF v_inv.type IN ('purchase', 'purchase_return') THEN
    v_account_side := 'ap';
  ELSE
    v_account_side := 'ar';
  END IF;

  IF COALESCE(v_inv.payment_method, 'cash') <> 'cash' AND v_inv.status IN ('posted', 'paid', 'partially_paid', 'approved') THEN
    SELECT jel.account_id
      INTO v_control_account_id
      FROM public.journal_entry_lines jel
      JOIN public.journal_entries je ON je.id = jel.journal_entry_id
     WHERE je.company_id = p_company_id
       AND je.reference_id = p_invoice_id
       AND je.status = 'posted'
       AND je.deleted_at IS NULL
       AND jel.deleted_at IS NULL
       AND jel.party_id = v_inv.party_id
     ORDER BY je.entry_date DESC, je.entry_number DESC, jel.created_at DESC
     LIMIT 1;

    IF v_control_account_id IS NULL THEN
      SELECT a.id
        INTO v_control_account_id
        FROM public.accounts a
       WHERE a.company_id = p_company_id
         AND a.deleted_at IS NULL
         AND a.code = CASE WHEN v_account_side = 'ap' THEN '2100' ELSE '1100' END
       LIMIT 1;
    END IF;

    IF v_control_account_id IS NULL THEN
      RAISE EXCEPTION 'control_account_missing: تعذر العثور على حساب الذمم الموحّد (1100/2100) للشركة.' USING ERRCODE = '22023';
    END IF;

    -- sale / purchase_return originally debited party => move debit to target, credit source
    -- purchase / sale_return originally credited party => debit source, credit target
    IF v_inv.type IN ('sale', 'purchase_return') THEN
      v_debit_party_id := p_to_party_id;
      v_credit_party_id := v_inv.party_id;
    ELSE
      v_debit_party_id := v_inv.party_id;
      v_credit_party_id := p_to_party_id;
    END IF;

    SELECT fy.id
      INTO v_fiscal_year_id
      FROM public.fiscal_years fy
     WHERE fy.company_id = p_company_id
       AND fy.start_date <= v_effective_date
       AND fy.end_date >= v_effective_date
     ORDER BY fy.start_date DESC
     LIMIT 1;

    v_desc := format(
      'تحويل فاتورة %s من [%s] إلى [%s]%s',
      COALESCE(v_inv.invoice_number, v_inv.id::text),
      COALESCE(v_from_party.name, ''),
      COALESCE(v_to_party.name, ''),
      CASE WHEN v_clean_reason IS NOT NULL THEN ' — ' || v_clean_reason ELSE '' END
    );

    INSERT INTO public.journal_entries (
      company_id, branch_id, fiscal_year_id, entry_date, description,
      reference_type, reference_id, status, created_by
    ) VALUES (
      p_company_id, v_inv.branch_id, v_fiscal_year_id, v_effective_date, v_desc,
      'party_invoice_transfer', p_invoice_id, 'draft', v_uid
    )
    RETURNING id, entry_number INTO v_je_id, v_entry_number;

    INSERT INTO public.journal_entry_lines (
      company_id, branch_id, journal_entry_id, account_id, party_id,
      debit_amount, credit_amount, currency_code, foreign_amount, exchange_rate, description
    ) VALUES
      (
        p_company_id, v_inv.branch_id, v_je_id, v_control_account_id, v_debit_party_id,
        v_base_amount, 0, v_cur, v_doc_amount, v_rate, v_desc
      ),
      (
        p_company_id, v_inv.branch_id, v_je_id, v_control_account_id, v_credit_party_id,
        0, v_base_amount, v_cur, v_doc_amount, v_rate, v_desc
      );

    UPDATE public.journal_entries
       SET status = 'posted'
     WHERE id = v_je_id;
  END IF;

  -- Update invoice party_id cleanly via official repost session flags
  v_note_line := format(
    '[تحويل %s] من "%s" إلى "%s"%s',
    v_effective_date::text,
    COALESCE(v_from_party.name, ''),
    COALESCE(v_to_party.name, ''),
    CASE WHEN v_clean_reason IS NOT NULL THEN ' — ' || v_clean_reason ELSE '' END
  );

  PERFORM set_config('app.reposting_doc', 'true', true);
  IF v_inv.type IN ('purchase', 'purchase_return') THEN
    PERFORM set_config('app.updating_purchase_invoice', 'true', true);
  ELSE
    PERFORM set_config('app.updating_sales_invoice', 'true', true);
  END IF;

  UPDATE public.invoices
     SET party_id = p_to_party_id,
         notes = CASE
           WHEN NULLIF(TRIM(COALESCE(notes, '')), '') IS NULL THEN v_note_line
           ELSE notes || E'\n' || v_note_line
         END,
         updated_at = now()
   WHERE id = p_invoice_id
     AND company_id = p_company_id;

  INSERT INTO public.party_transfers (
    company_id, branch_id, transfer_kind, invoice_id, from_party_id, to_party_id,
    amount, currency_code, exchange_rate, base_amount, account_side,
    journal_entry_id, transfer_date, reason, idempotency_key, created_by
  ) VALUES (
    p_company_id, v_inv.branch_id, 'invoice', p_invoice_id, v_inv.party_id, p_to_party_id,
    v_doc_amount, v_cur, v_rate, v_base_amount, v_account_side,
    v_je_id, v_effective_date, v_clean_reason, v_clean_key, v_uid
  )
  RETURNING id INTO v_transfer_id;

  RETURN jsonb_build_object(
    'success', true,
    'idempotent_replay', false,
    'transfer_id', v_transfer_id,
    'journal_entry_id', v_je_id,
    'entry_number', v_entry_number,
    'invoice_id', p_invoice_id,
    'invoice_number', v_inv.invoice_number,
    'from_party_id', v_inv.party_id,
    'to_party_id', p_to_party_id,
    'amount', v_doc_amount,
    'currency_code', v_cur,
    'base_amount', v_base_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_invoice_party(uuid, uuid, uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_invoice_party(uuid, uuid, uuid, text, date, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) transfer_party_debt
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.transfer_party_debt(uuid, uuid, uuid, numeric, text, numeric, text, text, date, text);
CREATE OR REPLACE FUNCTION public.transfer_party_debt(
  p_company_id uuid,
  p_from_party_id uuid,
  p_to_party_id uuid,
  p_amount numeric,
  p_currency_code text DEFAULT 'SAR',
  p_exchange_rate numeric DEFAULT 1,
  p_account_side text DEFAULT 'ar',
  p_reason text DEFAULT NULL,
  p_transfer_date date DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_from_party record;
  v_to_party record;
  v_existing record;
  v_base_currency text := 'SAR';
  v_cur text;
  v_rate numeric(18,6);
  v_doc_amount numeric(18,4);
  v_base_amount numeric(18,4);
  v_side text := LOWER(COALESCE(NULLIF(TRIM(p_account_side), ''), 'ar'));
  v_effective_date date := COALESCE(p_transfer_date, (timezone('Asia/Aden', now()))::date);
  v_control_account_id uuid;
  v_debit_party_id uuid;
  v_credit_party_id uuid;
  v_branch_id uuid;
  v_fiscal_year_id uuid;
  v_je_id uuid;
  v_entry_number bigint;
  v_transfer_id uuid;
  v_desc text;
  v_clean_key text := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
  v_clean_reason text := NULLIF(TRIM(COALESCE(p_reason, '')), '');
BEGIN
  IF v_uid IS NULL AND COALESCE(current_setting('app.explicit_agent_edit', true), '') <> 'true' THEN
    RAISE EXCEPTION 'unauthorized: يجب تسجيل الدخول لتنفيذ تحويل الدين' USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NOT NULL THEN
    PERFORM public.fn_assert_company_access(p_company_id);
  END IF;

  IF v_side NOT IN ('ar', 'ap') THEN
    RAISE EXCEPTION 'invalid_account_side: نوع الذمة يجب أن يكون ar أو ap' USING ERRCODE = '22023';
  END IF;

  IF p_from_party_id = p_to_party_id THEN
    RAISE EXCEPTION 'same_party: لا يمكن تحويل الدين إلى نفس العميل/الطرف.' USING ERRCODE = '22023';
  END IF;

  -- Idempotency replay
  IF v_clean_key IS NOT NULL THEN
    SELECT pt.*, je.entry_number
      INTO v_existing
      FROM public.party_transfers pt
      LEFT JOIN public.journal_entries je ON je.id = pt.journal_entry_id
     WHERE pt.company_id = p_company_id
       AND pt.idempotency_key = v_clean_key
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true,
        'idempotent_replay', true,
        'transfer_id', v_existing.id,
        'journal_entry_id', v_existing.journal_entry_id,
        'entry_number', v_existing.entry_number,
        'from_party_id', v_existing.from_party_id,
        'to_party_id', v_existing.to_party_id,
        'amount', v_existing.amount,
        'currency_code', v_existing.currency_code,
        'base_amount', v_existing.base_amount,
        'account_side', v_existing.account_side
      );
    END IF;
  END IF;

  SELECT id, name, branch_id, status
    INTO v_from_party
    FROM public.parties
   WHERE id = p_from_party_id
     AND company_id = p_company_id
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'source_party_not_found: الطرف المصدر غير موجود.' USING ERRCODE = 'P0002';
  END IF;

  SELECT id, name, branch_id, status
    INTO v_to_party
    FROM public.parties
   WHERE id = p_to_party_id
     AND company_id = p_company_id
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'target_party_not_found: الطرف المستلم غير موجود.' USING ERRCODE = 'P0002';
  END IF;

  IF v_to_party.status <> 'active' THEN
    RAISE EXCEPTION 'target_party_inactive: لا يمكن تحويل الدين إلى طرف غير نشط أو موقوف (%).', v_to_party.name
      USING ERRCODE = '22023';
  END IF;

  SELECT UPPER(COALESCE(NULLIF(TRIM(c.base_currency), ''), 'SAR'))
    INTO v_base_currency
    FROM public.companies c
   WHERE c.id = p_company_id
   LIMIT 1;
  v_base_currency := COALESCE(v_base_currency, 'SAR');

  v_cur := UPPER(COALESCE(NULLIF(TRIM(p_currency_code), ''), v_base_currency));
  v_rate := COALESCE(NULLIF(p_exchange_rate, 0), 1);
  v_doc_amount := ROUND(COALESCE(p_amount, 0), 4);
  v_base_amount := ROUND(public.fn_to_base_amount(v_cur, v_doc_amount, v_rate, v_base_currency), 4);

  IF v_doc_amount <= 0 OR v_base_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount: مبلغ التحويل يجب أن يكون أكبر من صفر.' USING ERRCODE = '22023';
  END IF;

  SELECT a.id
    INTO v_control_account_id
    FROM public.accounts a
   WHERE a.company_id = p_company_id
     AND a.deleted_at IS NULL
     AND a.code = CASE WHEN v_side = 'ap' THEN '2100' ELSE '1100' END
   LIMIT 1;

  IF v_control_account_id IS NULL THEN
    RAISE EXCEPTION 'control_account_missing: تعذر العثور على حساب الذمم الموحّد (1100/2100).' USING ERRCODE = '22023';
  END IF;

  -- For AR (customer debt): move debit from source to target (DR target, CR source)
  -- For AP (supplier payable): move credit from source to target (DR source, CR target)
  IF v_side = 'ar' THEN
    v_debit_party_id := p_to_party_id;
    v_credit_party_id := p_from_party_id;
  ELSE
    v_debit_party_id := p_from_party_id;
    v_credit_party_id := p_to_party_id;
  END IF;

  v_branch_id := COALESCE(v_from_party.branch_id, v_to_party.branch_id);

  SELECT fy.id
    INTO v_fiscal_year_id
    FROM public.fiscal_years fy
   WHERE fy.company_id = p_company_id
     AND fy.start_date <= v_effective_date
     AND fy.end_date >= v_effective_date
   ORDER BY fy.start_date DESC
   LIMIT 1;

  v_desc := format(
    'تحويل %s بمبلغ %s %s من [%s] إلى [%s]%s',
    CASE WHEN v_side = 'ap' THEN 'التزام مورد' ELSE 'مديونية عميل' END,
    v_doc_amount::text,
    v_cur,
    v_from_party.name,
    v_to_party.name,
    CASE WHEN v_clean_reason IS NOT NULL THEN ' — ' || v_clean_reason ELSE '' END
  );

  INSERT INTO public.journal_entries (
    company_id, branch_id, fiscal_year_id, entry_date, description,
    reference_type, reference_id, status, created_by
  ) VALUES (
    p_company_id, v_branch_id, v_fiscal_year_id, v_effective_date, v_desc,
    'party_debt_transfer', p_from_party_id, 'draft', v_uid
  )
  RETURNING id, entry_number INTO v_je_id, v_entry_number;

  INSERT INTO public.journal_entry_lines (
    company_id, branch_id, journal_entry_id, account_id, party_id,
    debit_amount, credit_amount, currency_code, foreign_amount, exchange_rate, description
  ) VALUES
    (
      p_company_id, v_branch_id, v_je_id, v_control_account_id, v_debit_party_id,
      v_base_amount, 0, v_cur, v_doc_amount, v_rate, v_desc
    ),
    (
      p_company_id, v_branch_id, v_je_id, v_control_account_id, v_credit_party_id,
      0, v_base_amount, v_cur, v_doc_amount, v_rate, v_desc
    );

  UPDATE public.journal_entries
     SET status = 'posted'
   WHERE id = v_je_id;

  INSERT INTO public.party_transfers (
    company_id, branch_id, transfer_kind, invoice_id, from_party_id, to_party_id,
    amount, currency_code, exchange_rate, base_amount, account_side,
    journal_entry_id, transfer_date, reason, idempotency_key, created_by
  ) VALUES (
    p_company_id, v_branch_id, 'debt', NULL, p_from_party_id, p_to_party_id,
    v_doc_amount, v_cur, v_rate, v_base_amount, v_side,
    v_je_id, v_effective_date, v_clean_reason, v_clean_key, v_uid
  )
  RETURNING id INTO v_transfer_id;

  RETURN jsonb_build_object(
    'success', true,
    'idempotent_replay', false,
    'transfer_id', v_transfer_id,
    'journal_entry_id', v_je_id,
    'entry_number', v_entry_number,
    'from_party_id', p_from_party_id,
    'to_party_id', p_to_party_id,
    'amount', v_doc_amount,
    'currency_code', v_cur,
    'base_amount', v_base_amount,
    'account_side', v_side
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_party_debt(uuid, uuid, uuid, numeric, text, numeric, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_party_debt(uuid, uuid, uuid, numeric, text, numeric, text, text, date, text) TO authenticated;
