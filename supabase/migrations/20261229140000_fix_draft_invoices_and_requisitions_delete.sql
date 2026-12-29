-- ============================================================================
-- Migration: 20261229140000_fix_draft_invoices_and_requisitions_delete.sql
-- Purpose:
--   1. Make invoices with status = 'draft' completely safe from side effects:
--      - fn_guard_sale_below_cost_price skips draft/cancelled/void
--      - fn_guard_invoice_item_currency_mismatch skips draft
--      - check_invoice_paid_status never flips a draft to 'paid'
--      - enqueue_sync_event never pushes drafts into sync_outbox (EFA12026)
--      - search_invoices_advanced excludes 'draft' when p_status IS NULL so
--        drafts only appear in the Drafts tab (or explicit status='draft' filter)
--   2. Provide atomic RPCs for real server-backed draft persistence:
--      - public.save_invoice_draft_v1(p_company_id, p_user_id, p_data)
--      - public.delete_invoice_draft_v1(p_invoice_id)
--   3. Provide atomic delete RPC for draft sales requisitions:
--      - public.delete_sales_requisition(p_pr_id)
-- ============================================================================

BEGIN;

-- 1) fn_guard_sale_below_cost_price: allow unfinished draft invoices
CREATE OR REPLACE FUNCTION public.fn_guard_sale_below_cost_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_inv_type      text;
  v_inv_status    text;
  v_inv_currency  text;
  v_inv_rate      numeric;
  v_cost_price    numeric;
  v_product_name  text;
  v_net_unit_doc  numeric;
  v_net_unit_base numeric;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.unit_price IS NOT DISTINCT FROM OLD.unit_price
     AND COALESCE(NEW.discount_amount, 0) IS NOT DISTINCT FROM COALESCE(OLD.discount_amount, 0)
     AND NEW.quantity IS NOT DISTINCT FROM OLD.quantity THEN
    RETURN NEW;
  END IF;

  IF NEW.product_id IS NULL OR COALESCE(NEW.quantity, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT i.type, i.status, COALESCE(i.currency_code, 'SAR'), COALESCE(i.exchange_rate, 1)
  INTO v_inv_type, v_inv_status, v_inv_currency, v_inv_rate
  FROM public.invoices i
  WHERE i.id = NEW.invoice_id;

  IF v_inv_type IS DISTINCT FROM 'sale' OR v_inv_status IN ('void', 'cancelled', 'draft') THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(p.cost_price, 0), COALESCE(p.name_ar, 'صنف غير محدد')
  INTO v_cost_price, v_product_name
  FROM public.products p
  WHERE p.id = NEW.product_id;

  IF COALESCE(v_cost_price, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  v_net_unit_doc := GREATEST(0, COALESCE(NEW.unit_price, 0) - (COALESCE(NEW.discount_amount, 0) / NEW.quantity));
  v_net_unit_base := CASE
    WHEN upper(v_inv_currency) = 'SAR' THEN v_net_unit_doc
    ELSE public.fn_to_base_amount(v_inv_currency, v_net_unit_doc, v_inv_rate, 'SAR')
  END;

  IF v_net_unit_base + 0.01 < v_cost_price THEN
    RAISE EXCEPTION 'يُمنع البيع بأقل من سعر الشراء للمنتج "%" — صافي سعر البيع (% ر.س) أقل من سعر الشراء (% ر.س)',
      v_product_name, ROUND(v_net_unit_base, 2), ROUND(v_cost_price, 2)
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

-- 2) fn_guard_invoice_item_currency_mismatch: skip unfinished draft invoices
CREATE OR REPLACE FUNCTION public.fn_guard_invoice_item_currency_mismatch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_inv RECORD;
    v_prod RECORD;
    v_unit_sar numeric;
BEGIN
    IF current_setting('app.skip_currency_guard', true) = 'true' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.unit_price IS NOT DISTINCT FROM OLD.unit_price THEN
        RETURN NEW;
    END IF;

    IF COALESCE(NEW.unit_price, 0) <= 0 OR NEW.product_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT inv.type, inv.status, inv.currency_code, inv.exchange_rate, inv.invoice_number
    INTO v_inv
    FROM public.invoices inv
    WHERE inv.id = NEW.invoice_id;

    IF NOT FOUND OR v_inv.type NOT IN ('sale', 'sale_return') OR v_inv.status IN ('draft', 'void', 'cancelled') THEN
        RETURN NEW;
    END IF;

    SELECT p.sku, p.sale_price
    INTO v_prod
    FROM public.products p
    WHERE p.id = NEW.product_id;

    IF NOT FOUND OR COALESCE(v_prod.sale_price, 0) < 10 OR COALESCE(v_prod.sku, '') = '1012347' THEN
        RETURN NEW;
    END IF;

    IF COALESCE(v_inv.currency_code, 'SAR') = 'SAR'
       AND NEW.unit_price >= (v_prod.sale_price * 50)
       AND NEW.unit_price >= 5000 THEN
        RAISE EXCEPTION 'تضارب عملة محتمل: سعر الوحدة (%) أكبر بـ 50 ضعفاً من سعر البيع المرجعي (% ر.س) على فاتورة بعملة SAR (فاتورة %). يرجى التحقق من اختيار العملة الصحيحة.',
            NEW.unit_price, v_prod.sale_price, COALESCE(v_inv.invoice_number, NEW.invoice_id::text)
            USING errcode = 'check_violation';
    END IF;

    IF v_inv.currency_code = 'YER'
       AND COALESCE(v_inv.exchange_rate, 0) > 0
       AND v_inv.exchange_rate < 0.05 THEN
        v_unit_sar := NEW.unit_price * v_inv.exchange_rate;
        IF v_unit_sar <= (v_prod.sale_price / 20.0) THEN
            RAISE EXCEPTION 'تضارب عملة محتمل: سعر الوحدة (% يمني ≈ % ر.س) أقل بكثير من السعر المرجعي (% ر.س) على فاتورة YER (فاتورة %). يرجى التحقق من العملة.',
                NEW.unit_price, ROUND(v_unit_sar, 2), v_prod.sale_price, COALESCE(v_inv.invoice_number, NEW.invoice_id::text)
                USING errcode = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

-- 3) check_invoice_paid_status: never flip a draft invoice to 'paid'
CREATE OR REPLACE FUNCTION public.check_invoice_paid_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
   IF NEW.status NOT IN ('paid', 'cancelled', 'void', 'draft') AND NEW.type IN ('sale', 'purchase') THEN
      IF (NEW.paid_amount >= (NEW.total_amount - 0.005)) AND (NEW.total_amount > 0) THEN
          NEW.status := 'paid';
      END IF;
   END IF;
   RETURN NEW;
END;
$function$;

-- 4) enqueue_sync_event: never push draft invoices to sync_outbox
CREATE OR REPLACE FUNCTION public.enqueue_sync_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  rec jsonb := case when TG_OP = 'DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  v_branch uuid := (rec->>'branch_id')::uuid;
  v_entity text;
  v_op text := lower(TG_OP);
  v_operation text;
  v_num text;
begin
  if current_setting('app.is_syncing', true) = 'true' then
    return coalesce(NEW, OLD);
  end if;

  if TG_TABLE_NAME = 'invoices' then
    if rec->>'status' = 'draft' then
      return coalesce(NEW, OLD);
    end if;
    v_entity := case when rec->>'type' = 'sale' then 'invoice_sale' else 'invoice_purchase' end;
  elsif TG_TABLE_NAME = 'payments' then
    v_entity := case when rec->>'type' = 'receipt' then 'receipt' else 'disbursement' end;
  else
    return coalesce(NEW, OLD);
  end if;

  if v_branch is distinct from '9c2e5d71-3a8f-4b6c-8d24-1e7f0a9b6c58'::uuid then
    return coalesce(NEW, OLD);
  end if;

  v_operation := case when v_op = 'delete' then 'delete' else 'create' end;

  if v_op = 'delete' then
    v_entity := v_entity || '_delete';
  end if;

  v_num := coalesce(rec->>'invoice_number', rec->>'payment_number');

  insert into public.sync_outbox (entity, entity_id, operation, branch_id, state, target_db, target_ref, payload, changed_at)
  values (v_entity, (rec->>'id')::uuid, v_operation, v_branch, 'pending', 'EFA12026', 'EFA12026',
          jsonb_build_object(
            'number', v_num,
            'event', v_op,
            'payment_method', rec->>'payment_method',
            'currency', rec->>'currency_code',
            'exchange_rate', rec->>'exchange_rate',
            'doc_total', coalesce(rec->>'total_document_amount', rec->>'amount'),
            'base_total', coalesce(rec->>'total_amount', rec->>'amount'),
            'issue_date', coalesce(rec->>'issue_date', rec->>'payment_date'),
            'notes', rec->>'notes',
            'party_id', rec->>'party_id',
            'status', rec->>'status'),
          now())
  on conflict (entity, entity_id, operation, target_ref) do update
    set state = 'pending', payload = excluded.payload, changed_at = now(),
        updated_at = now(), last_error = null;

  return coalesce(NEW, OLD);
end $function$;

-- 5) save_invoice_draft_v1: atomic create/update of a sales or purchase draft
--    ZERO accounting side effects, ZERO stock mutation, ZERO sequence burn.
CREATE OR REPLACE FUNCTION public.save_invoice_draft_v1(
  p_company_id uuid,
  p_user_id uuid,
  p_data jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id          uuid;
  v_type             text;
  v_invoice_id       uuid;
  v_existing_status  text;
  v_existing_number  text;
  v_invoice_number   text;
  v_raw_id           text;
  v_raw_party        text;
  v_party_id         uuid;
  v_raw_branch       text;
  v_branch_id        uuid;
  v_raw_pay_acc      text;
  v_pay_acc_id       uuid;
  v_raw_wh           text;
  v_wh_id            uuid;
  v_issue_date       date;
  v_due_date         date;
  v_payment_method   text;
  v_currency         text;
  v_exchange_rate    numeric;
  v_notes            text;
  v_advance_payment  numeric;
  v_doc_discount     numeric;
  v_doc_subtotal     numeric := 0;
  v_doc_line_disc    numeric := 0;
  v_doc_tax          numeric := 0;
  v_doc_total        numeric := 0;
  v_base_subtotal    numeric := 0;
  v_base_discount    numeric := 0;
  v_base_tax         numeric := 0;
  v_base_total       numeric := 0;
  v_eff_rate         numeric;
  v_items            jsonb;
  v_item             jsonb;
  v_item_count       integer := 0;
  v_prod_id          uuid;
  v_raw_prod         text;
  v_raw_item_wh      text;
  v_item_wh_id       uuid;
  v_qty              numeric;
  v_unit_price       numeric;
  v_cost_price       numeric;
  v_item_disc        numeric;
  v_item_tax         numeric;
  v_item_total       numeric;
  v_desc             text;
  v_is_update        boolean := false;
BEGIN
  IF p_company_id IS NULL THEN
    RAISE EXCEPTION 'company_id_required: تعذّر تحديد المنشأة الحالية';
  END IF;
  PERFORM public.fn_assert_company_access(p_company_id);

  v_user_id := COALESCE(auth.uid(), p_user_id);
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id_required: انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول';
  END IF;

  v_type := LOWER(TRIM(COALESCE(p_data ->> 'type', 'sale')));
  IF v_type NOT IN ('sale', 'purchase') THEN
    RAISE EXCEPTION 'invalid_type: نوع المسودة غير مدعوم (%)', v_type;
  END IF;

  v_items := COALESCE(p_data -> 'items', '[]'::jsonb);
  IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'invalid_items: أضف صنفاً واحداً على الأقل لحفظ المسودة';
  END IF;

  v_raw_branch := TRIM(COALESCE(p_data ->> 'branch_id', ''));
  v_branch_id := CASE
    WHEN v_raw_branch ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN v_raw_branch::uuid
    ELSE NULL
  END;
  v_branch_id := public.fn_resolve_authorized_branch(p_company_id, v_branch_id);

  v_raw_party := TRIM(COALESCE(p_data ->> 'party_id', ''));
  IF v_raw_party ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT id INTO v_party_id
    FROM public.parties
    WHERE id = v_raw_party::uuid AND company_id = p_company_id;
  ELSE
    v_party_id := NULL;
  END IF;

  v_raw_pay_acc := TRIM(COALESCE(p_data ->> 'payment_account_id', ''));
  IF v_raw_pay_acc ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT id INTO v_pay_acc_id
    FROM public.accounts
    WHERE id = v_raw_pay_acc::uuid AND company_id = p_company_id;
  ELSE
    v_pay_acc_id := NULL;
  END IF;

  v_raw_wh := TRIM(COALESCE(p_data ->> 'warehouse_id', ''));
  IF v_raw_wh ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT id INTO v_wh_id
    FROM public.warehouses
    WHERE id = v_raw_wh::uuid AND company_id = p_company_id;
  ELSE
    v_wh_id := NULL;
  END IF;

  v_payment_method := LOWER(TRIM(COALESCE(p_data ->> 'payment_method', 'cash')));
  IF v_payment_method NOT IN ('cash', 'credit', 'bank', 'network') THEN
    v_payment_method := 'cash';
  END IF;

  v_currency := UPPER(COALESCE(NULLIF(TRIM(COALESCE(p_data ->> 'currency_code', '')), ''), 'SAR'));
  v_exchange_rate := COALESCE(NULLIF(TRIM(COALESCE(p_data ->> 'exchange_rate', '')), '')::numeric, 1);
  IF v_currency = 'SAR' OR v_exchange_rate <= 0 THEN
    v_exchange_rate := 1;
  END IF;
  v_eff_rate := CASE
    WHEN v_currency = 'SAR' THEN 1
    WHEN v_exchange_rate > 1 THEN 1.0 / v_exchange_rate
    ELSE v_exchange_rate
  END;

  BEGIN
    v_issue_date := COALESCE(NULLIF(TRIM(COALESCE(p_data ->> 'issue_date', '')), '')::date, CURRENT_DATE);
  EXCEPTION WHEN OTHERS THEN
    v_issue_date := CURRENT_DATE;
  END;

  BEGIN
    v_due_date := NULLIF(TRIM(COALESCE(p_data ->> 'due_date', '')), '')::date;
  EXCEPTION WHEN OTHERS THEN
    v_due_date := NULL;
  END;

  v_notes := NULLIF(TRIM(COALESCE(p_data ->> 'notes', '')), '');
  v_advance_payment := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(p_data ->> 'paid_amount', '')), '')::numeric, 0));
  v_doc_discount := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(p_data ->> 'discount_amount', '')), '')::numeric, 0));

  -- Check if updating an existing draft
  v_raw_id := TRIM(COALESCE(p_data ->> 'invoice_id', ''));
  IF v_raw_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_invoice_id := v_raw_id::uuid;
    SELECT status, invoice_number
      INTO v_existing_status, v_existing_number
    FROM public.invoices
    WHERE id = v_invoice_id
      AND company_id = p_company_id
      AND type = v_type
      AND deleted_at IS NULL;

    IF v_existing_status IS NULL THEN
      v_invoice_id := NULL;
    ELSIF v_existing_status <> 'draft' THEN
      RAISE EXCEPTION 'not_a_draft: لا يمكن تحديث فاتورة مرحّلة كمسودة';
    ELSE
      v_is_update := true;
      v_invoice_number := v_existing_number;
    END IF;
  END IF;

  -- Skip intermediate total recalculation while inserting draft items
  PERFORM set_config('app.reposting_doc', 'true', true);

  IF NOT v_is_update THEN
    v_invoice_number := 'DRF-' || CASE WHEN v_type = 'sale' THEN 'S' ELSE 'P' END || '-' ||
                        to_char(now(), 'YYYYMMDD') || '-' ||
                        UPPER(substring(replace(gen_random_uuid()::text, '-', '') from 1 for 6));

    INSERT INTO public.invoices (
      company_id, branch_id, party_id, invoice_number, type, status,
      issue_date, due_date, payment_method, payment_account_id,
      currency_code, exchange_rate, notes,
      subtotal, discount_amount, tax_amount, total_amount,
      subtotal_document_amount, total_document_amount,
      paid_amount, advance_payment,
      created_by, updated_by
    ) VALUES (
      p_company_id, v_branch_id, v_party_id, v_invoice_number, v_type, 'draft',
      v_issue_date, v_due_date, v_payment_method, v_pay_acc_id,
      v_currency, v_exchange_rate, v_notes,
      0, 0, 0, 0,
      0, 0,
      0, v_advance_payment,
      v_user_id, v_user_id
    )
    RETURNING id INTO v_invoice_id;
  ELSE
    UPDATE public.invoices
    SET
      branch_id = COALESCE(v_branch_id, branch_id),
      party_id = v_party_id,
      issue_date = v_issue_date,
      due_date = v_due_date,
      payment_method = v_payment_method,
      payment_account_id = v_pay_acc_id,
      currency_code = v_currency,
      exchange_rate = v_exchange_rate,
      notes = v_notes,
      advance_payment = v_advance_payment,
      paid_amount = 0,
      updated_by = v_user_id,
      updated_at = now()
    WHERE id = v_invoice_id AND company_id = p_company_id AND status = 'draft';

    DELETE FROM public.invoice_items
    WHERE invoice_id = v_invoice_id AND company_id = p_company_id;
  END IF;

  -- Insert draft items atomically
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) LOOP
    v_qty := COALESCE(NULLIF(TRIM(COALESCE(v_item ->> 'quantity', '')), '')::numeric, 0);
    IF v_qty <= 0 THEN
      CONTINUE;
    END IF;

    v_raw_prod := TRIM(COALESCE(v_item ->> 'product_id', ''));
    IF v_raw_prod ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT id INTO v_prod_id
      FROM public.products
      WHERE id = v_raw_prod::uuid AND company_id = p_company_id;
    ELSE
      v_prod_id := NULL;
    END IF;

    v_raw_item_wh := TRIM(COALESCE(v_item ->> 'warehouse_id', ''));
    IF v_raw_item_wh ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT id INTO v_item_wh_id
      FROM public.warehouses
      WHERE id = v_raw_item_wh::uuid AND company_id = p_company_id;
    ELSE
      v_item_wh_id := v_wh_id;
    END IF;

    v_unit_price := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(v_item ->> 'unit_price', '')), '')::numeric, 0));
    v_cost_price := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(v_item ->> 'cost_price', '')), '')::numeric, 0));
    v_item_disc := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(v_item ->> 'discount_amount', '')), '')::numeric, 0));
    v_item_tax := GREATEST(0, COALESCE(NULLIF(TRIM(COALESCE(v_item ->> 'tax_amount', '')), '')::numeric, 0));
    v_item_total := GREATEST(0, ROUND((v_qty * v_unit_price) - v_item_disc + v_item_tax, 2));
    v_desc := NULLIF(TRIM(COALESCE(v_item ->> 'description', '')), '');

    INSERT INTO public.invoice_items (
      company_id, invoice_id, product_id, description,
      quantity, unit_price, cost_price,
      discount_amount, tax_amount, total,
      source_warehouse_id
    ) VALUES (
      p_company_id, v_invoice_id, v_prod_id, COALESCE(v_desc, 'صنف'),
      v_qty, v_unit_price, v_cost_price,
      v_item_disc, v_item_tax, v_item_total,
      v_item_wh_id
    );

    v_doc_subtotal := v_doc_subtotal + ROUND(v_qty * v_unit_price, 2);
    v_doc_line_disc := v_doc_line_disc + v_item_disc;
    v_doc_tax := v_doc_tax + v_item_tax;
    v_item_count := v_item_count + 1;
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'invalid_items: أضف صنفاً واحداً على الأقل بكمية أكبر من صفر';
  END IF;

  -- Reconcile header totals (document & base currency)
  v_doc_discount := LEAST(v_doc_subtotal, GREATEST(v_doc_line_disc, v_doc_discount));
  v_doc_total := GREATEST(0, ROUND(v_doc_subtotal - v_doc_discount + v_doc_tax, 2));

  v_base_subtotal := ROUND(v_doc_subtotal * v_eff_rate, 2);
  v_base_discount := ROUND(v_doc_discount * v_eff_rate, 2);
  v_base_tax := ROUND(v_doc_tax * v_eff_rate, 2);
  v_base_total := GREATEST(0, ROUND(v_doc_total * v_eff_rate, 2));

  UPDATE public.invoices
  SET
    subtotal = v_base_subtotal,
    discount_amount = v_base_discount,
    tax_amount = v_base_tax,
    total_amount = v_base_total,
    subtotal_document_amount = v_doc_subtotal,
    total_document_amount = v_doc_total,
    updated_at = now()
  WHERE id = v_invoice_id AND company_id = p_company_id;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_invoice_id,
    'invoice_number', v_invoice_number,
    'status', 'draft',
    'type', v_type,
    'items_count', v_item_count,
    'total_document_amount', v_doc_total,
    'total_amount', v_base_total,
    'updated', v_is_update
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_invoice_draft_v1(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_invoice_draft_v1(uuid, uuid, jsonb) TO authenticated, service_role;

-- 6) delete_invoice_draft_v1: delete ONLY a draft invoice (never posted!)
CREATE OR REPLACE FUNCTION public.delete_invoice_draft_v1(p_invoice_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company_id uuid;
  v_status     text;
  v_number     text;
BEGIN
  SELECT company_id, status, invoice_number
    INTO v_company_id, v_status, v_number
  FROM public.invoices
  WHERE id = p_invoice_id AND deleted_at IS NULL;

  IF v_company_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'draft_not_found');
  END IF;

  PERFORM public.fn_assert_company_access(v_company_id);

  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'not_a_draft: يُمنع حذف الفواتير المرحّلة عبر حذف المسودة';
  END IF;

  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id AND company_id = v_company_id;
  DELETE FROM public.invoices WHERE id = p_invoice_id AND company_id = v_company_id AND status = 'draft';

  RETURN jsonb_build_object('success', true, 'id', p_invoice_id, 'invoice_number', v_number);
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_invoice_draft_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_invoice_draft_v1(uuid) TO authenticated, service_role;

-- 7) delete_sales_requisition: delete ONLY a draft requisition
CREATE OR REPLACE FUNCTION public.delete_sales_requisition(p_pr_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_company_id uuid;
  v_status     text;
  v_pr_number  text;
  v_branch_id  text;
BEGIN
  SELECT company_id, status, pr_number, branch_id
    INTO v_company_id, v_status, v_pr_number, v_branch_id
  FROM public.prc_purchase_requests
  WHERE pr_id = p_pr_id AND source = 'sales_requisitions';

  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'requisition_not_found: لم يُعثر على الطلب';
  END IF;

  PERFORM public.fn_assert_company_access(v_company_id);

  IF auth.uid() IS NOT NULL AND NOT public.has_permission('purchases:create', v_company_id) THEN
    RAISE EXCEPTION 'access_denied: لا تمتلك صلاحية حذف طلبات الشراء'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.fn_is_branch_scoped_row_allowed(
    v_company_id,
    CASE
      WHEN v_branch_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN v_branch_id::uuid
      ELSE NULL
    END
  ) THEN
    RAISE EXCEPTION 'access_denied: غير مصرح بحذف طلبات هذا الفرع'
      USING ERRCODE = '42501';
  END IF;

  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'invalid_transition: يمكن حذف المسودات فقط — استخدم الإلغاء للطلبات المرسلة';
  END IF;

  DELETE FROM public.prc_purchase_request_items WHERE pr_id = p_pr_id AND company_id = v_company_id;
  DELETE FROM public.prc_purchase_requests WHERE pr_id = p_pr_id AND company_id = v_company_id AND status = 'draft';

  BEGIN
    PERFORM public.audit_write(
      'requisition_deleted',
      'prc_purchase_requests',
      p_pr_id,
      v_company_id,
      jsonb_build_object('pr_number', v_pr_number, 'status', v_status)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object('success', true, 'id', p_pr_id, 'pr_number', v_pr_number);
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_sales_requisition(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_sales_requisition(uuid) TO authenticated, service_role;

-- 8) search_invoices_advanced: patch default p_status IS NULL to exclude drafts
DO $patch$
DECLARE
  v_def text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef(p.oid)
    INTO v_def
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'search_invoices_advanced'
  LIMIT 1;

  IF v_def IS NOT NULL AND position('AND (p_status IS NULL OR i.status = p_status)' in v_def) > 0 THEN
    v_updated := replace(
      v_def,
      'AND (p_status IS NULL OR i.status = p_status)',
      'AND ((p_status IS NULL AND i.status <> ''draft'') OR i.status = p_status)'
    );
    EXECUTE v_updated;
  END IF;
END $patch$;

COMMIT;
