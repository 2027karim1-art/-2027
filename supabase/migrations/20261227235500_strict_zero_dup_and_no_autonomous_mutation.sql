-- ============================================================================
-- Migration: 20261227235500_strict_zero_dup_and_no_autonomous_mutation.sql
-- Purpose:
--   Enforce strict, kernel-level guarantees requested by the owner:
--     1) ZERO duplicates across ALL document-posting families via partial
--        PostgreSQL UNIQUE indexes (race-condition proof):
--          - uq_je_active_posted_payment_family
--          - uq_je_active_posted_invoice_family
--          - uq_je_active_posted_expense
--     2) ZERO autonomous / system-initiated modifications of posted records:
--        - `fn_block_autonomous_posted_mutation()` trigger on invoices,
--          payments, expenses, journal_entries, and journal_entry_lines.
--        - Allows edits ONLY from:
--            (a) Frontend authenticated user (`auth.uid() IS NOT NULL`), OR
--            (b) Explicit owner-requested agent/admin session
--                (`current_setting('app.explicit_agent_edit', true) = 'true'`).
--        - Hard-blocks (`42501`) any cron, backfill, service_role, or silent
--          system script attempting to mutate or delete posted transactions.
--     3) Close legacy backdoors & widen posted-field immutability:
--        - Remove `app.reclassifying_je_branch` & `app.repairing_wave63`
--          bypasses from `restrict_journal_entry_update()`.
--        - Remove blanket `app.reposting_doc` bypass from
--          `prevent_posted_journal_line_modification()` (posted JE lines are
--          strictly immutable — always use balanced reversals).
--        - Lock ALL financial & identity fields on posted invoices
--          (`fn_guard_posted_invoice_immutability()`) and posted payments
--          (`fn_guard_payment_status_mutation()`).
-- ============================================================================

-- 1. Physical partial UNIQUE indexes (zero duplicate active posted JEs per doc)
CREATE UNIQUE INDEX IF NOT EXISTS uq_je_active_posted_payment_family
  ON public.journal_entries (company_id, reference_id)
  WHERE reference_id IS NOT NULL
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
    AND reference_type IN ('receipt_bond', 'payment_bond', 'transfer_bond', 'payment', 'voucher');

CREATE UNIQUE INDEX IF NOT EXISTS uq_je_active_posted_invoice_family
  ON public.journal_entries (company_id, reference_id)
  WHERE reference_id IS NOT NULL
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
    AND reference_type IN ('sales_invoice', 'sale_invoice', 'purchase_invoice', 'sales_return', 'purchase_return', 'invoice');

CREATE UNIQUE INDEX IF NOT EXISTS uq_je_active_posted_expense
  ON public.journal_entries (company_id, reference_id)
  WHERE reference_id IS NOT NULL
    AND status = 'posted'
    AND deleted_at IS NULL
    AND reversed_by_je_id IS NULL
    AND reference_type = 'expense';

-- 2. Strict anti-autonomous-mutation trigger function for all posted records
CREATE OR REPLACE FUNCTION public.fn_block_autonomous_posted_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_human_or_agent boolean := (
    (SELECT auth.uid()) IS NOT NULL
    OR current_setting('app.explicit_agent_edit', true) = 'true'
  );
  v_parent_status text;
  v_is_posted boolean := false;
BEGIN
  IF v_is_human_or_agent THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_TABLE_NAME = 'journal_entry_lines' THEN
    SELECT status INTO v_parent_status
    FROM public.journal_entries
    WHERE id = OLD.journal_entry_id;
    v_is_posted := (v_parent_status = 'posted');
  ELSE
    v_is_posted := (OLD.status IN ('posted', 'paid', 'partially_paid', 'approved'));
  END IF;

  IF NOT v_is_posted THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Ignore pure no-op updates (e.g. touching nothing meaningful).
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'updated_at') = (to_jsonb(OLD) - 'updated_at') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'autonomous_posted_mutation_blocked: يُمنع تعديل أو حذف أي معاملة مرحّلة (%) تلقائياً بواسطة النظام. التعديل مسموح فقط عبر الواجهة الأمامية أو بطلب صريح من المالك.',
    TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$function$;

DROP TRIGGER IF EXISTS trg_00_block_autonomous_posted_mutation ON public.invoices;
CREATE TRIGGER trg_00_block_autonomous_posted_mutation
  BEFORE UPDATE OR DELETE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_autonomous_posted_mutation();

DROP TRIGGER IF EXISTS trg_00_block_autonomous_posted_mutation ON public.payments;
CREATE TRIGGER trg_00_block_autonomous_posted_mutation
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_autonomous_posted_mutation();

DROP TRIGGER IF EXISTS trg_00_block_autonomous_posted_mutation ON public.expenses;
CREATE TRIGGER trg_00_block_autonomous_posted_mutation
  BEFORE UPDATE OR DELETE ON public.expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_autonomous_posted_mutation();

DROP TRIGGER IF EXISTS trg_00_block_autonomous_posted_mutation ON public.journal_entries;
CREATE TRIGGER trg_00_block_autonomous_posted_mutation
  BEFORE UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_autonomous_posted_mutation();

DROP TRIGGER IF EXISTS trg_00_block_autonomous_posted_mutation ON public.journal_entry_lines;
CREATE TRIGGER trg_00_block_autonomous_posted_mutation
  BEFORE UPDATE OR DELETE ON public.journal_entry_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_block_autonomous_posted_mutation();

-- 3. Close legacy bypasses in restrict_journal_entry_update()
CREATE OR REPLACE FUNCTION public.restrict_journal_entry_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_human_or_agent boolean := (
    (SELECT auth.uid()) IS NOT NULL
    OR current_setting('app.explicit_agent_edit', true) = 'true'
  );
BEGIN
  IF OLD.status = 'posted' THEN
    IF v_is_human_or_agent
       AND NEW.status = 'posted'
       AND OLD.reversed_by_je_id IS NULL
       AND NEW.reversed_by_je_id IS NOT NULL
       AND NEW.deleted_at IS NULL
       AND NEW.entry_date IS NOT DISTINCT FROM OLD.entry_date
       AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id
       AND NEW.branch_id IS NOT DISTINCT FROM OLD.branch_id
       AND NEW.reference_type IS NOT DISTINCT FROM OLD.reference_type
       AND NEW.reference_id IS NOT DISTINCT FROM OLD.reference_id
       AND current_setting('app.reversing_doc', true) = 'true' THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'لا يمكن تعديل قيد مرحّل إلا عبر ربطه بقيد عكسي رسمي من الواجهة أو بطلب صريح'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'reversed' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'لا يمكن تعديل قيد مُعكوس بالفعل'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

-- 4. Strictly immutable posted journal_entry_lines (remove blanket app.reposting_doc bypass)
CREATE OR REPLACE FUNCTION public.prevent_posted_journal_line_modification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_status FROM public.journal_entries WHERE id = OLD.journal_entry_id;
    IF v_status = 'posted' THEN
      RAISE EXCEPTION 'Cannot modify lines of a posted journal entry (Entry: %). Use a balanced reversal.', OLD.journal_entry_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO v_status FROM public.journal_entries WHERE id = NEW.journal_entry_id;
    IF v_status = 'posted' THEN
      RAISE EXCEPTION 'Cannot add lines to a posted journal entry (Entry: %). Use a balanced reversal.', NEW.journal_entry_id
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

-- 5. Lock ALL financial & identity fields on posted invoices
CREATE OR REPLACE FUNCTION public.fn_guard_posted_invoice_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_official_repost boolean := (
    COALESCE(current_setting('app.reposting_doc', true), '') = 'true'
    AND (
      COALESCE(current_setting('app.updating_sales_invoice', true), '') = 'true'
      OR COALESCE(current_setting('app.updating_purchase_invoice', true), '') = 'true'
    )
    AND (
      (SELECT auth.uid()) IS NOT NULL
      OR current_setting('app.explicit_agent_edit', true) = 'true'
    )
  );
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('posted', 'paid', 'partially_paid', 'approved') THEN
      RAISE EXCEPTION 'posted_invoice_delete_blocked: يُمنع حذف فاتورة مرحّلة (%) مباشرة. يجب إلغاؤها رسمياً عبر void_invoice.',
        COALESCE(OLD.invoice_number, OLD.id::text)
        USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('posted', 'paid', 'partially_paid', 'approved')
       AND NOT v_official_repost
       AND (
         NEW.party_id IS DISTINCT FROM OLD.party_id
         OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
         OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
         OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
         OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
         OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
         OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate
         OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
         OR NEW.type IS DISTINCT FROM OLD.type
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       ) THEN
      RAISE EXCEPTION 'posted_invoice_immutable: لا يمكن تعديل بيانات/مبالغ فاتورة مرحّلة (%) مباشرة. يجب استخدام التعديل الرسمي مع قيد عكسي.',
        COALESCE(OLD.invoice_number, OLD.id::text)
        USING ERRCODE = '23514';
    END IF;

    IF NEW.status = 'paid' AND NEW.total_amount > 0 AND (NEW.paid_amount < NEW.total_amount - 0.05) THEN
      RAISE EXCEPTION 'invalid_status_transition: لا يمكن تعيين الفاتورة كـ مسددة (paid) لأن المبلغ المدفوع (%) أقل من الإجمالي (%)',
        NEW.paid_amount, NEW.total_amount
        USING ERRCODE = '23514';
    END IF;

    IF NEW.status IN ('posted', 'paid', 'partially_paid') AND OLD.status = 'draft' THEN
      IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id = NEW.id) THEN
        RAISE EXCEPTION 'cannot_post_empty_invoice: لا يمكن ترحيل فاتورة فارغة لا تحتوي على بنود'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 6. Lock ALL financial & identity fields on posted payments
CREATE OR REPLACE FUNCTION public.fn_guard_payment_status_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_role text;
  v_is_authorized boolean := false;
  v_official_repost boolean := (
    COALESCE(current_setting('app.reposting_doc', true), '') = 'true'
    AND (
      (SELECT auth.uid()) IS NOT NULL
      OR current_setting('app.explicit_agent_edit', true) = 'true'
    )
  );
BEGIN
  IF OLD.status IN ('posted', 'approved')
     AND NOT v_official_repost
     AND (
       NEW.party_id IS DISTINCT FROM OLD.party_id
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.exchange_rate IS DISTINCT FROM OLD.exchange_rate
       OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
       OR NEW.account_id IS DISTINCT FROM OLD.account_id
       OR NEW.counterparty_account_id IS DISTINCT FROM OLD.counterparty_account_id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     ) THEN
    RAISE EXCEPTION 'posted_payment_immutable: لا يمكن تعديل بيانات/مبالغ سند مرحّل (%) مباشرة. يجب إلغاء السند بقيد عكسي وإنشاء سند جديد.',
      COALESCE(OLD.payment_number, OLD.id::text)
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('posted', 'void', 'cancelled') OR OLD.status IN ('posted', 'void', 'cancelled') THEN
      IF current_setting('app.rpc_authorized', true) = 'true' THEN
        v_is_authorized := true;
      ELSIF is_super_admin() THEN
        v_is_authorized := true;
      ELSE
        SELECT role INTO v_caller_role
        FROM public.user_company_roles
        WHERE user_id = (SELECT auth.uid()) AND company_id = NEW.company_id
        LIMIT 1;

        IF v_caller_role IN ('owner', 'admin', 'manager', 'accountant') THEN
          v_is_authorized := true;
        END IF;
      END IF;

      IF NOT v_is_authorized THEN
        RAISE EXCEPTION 'access_denied: لا يسمح بتعديل حالة السند المالي مباشرة إلا للمحاسب أو المدير أو عبر void_bond';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
