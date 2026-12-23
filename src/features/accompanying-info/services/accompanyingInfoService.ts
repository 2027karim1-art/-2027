import { supabase } from '../../../lib/supabaseClient';
import {
  computeEffectiveLineCost,
  computeEffectiveProductMarginPercent,
} from '../../../core/utils/profitCalculation';
import { fetchAllRpcPages } from '../../../core/utils/dataFetching';
import { buildIlikeOrFilter } from '../../../core/utils/postgrestFilter';
import type {
  PartyCompanionData,
  InvoiceCompanionData,
  ProductCompanionData,
  CurrencyBalanceRow,
} from '../types';

export const accompanyingInfoService = {
  /**
   * جلب كشف المعلومات المرافقة للطرف (عميل / مورد)
   * يطابق تماماً تفصيل العملات: مجموع مدين، مجموع دائن، والرصيد
   */
  fetchPartyInfo: async (
    partyId: string,
    companyId: string,
    branchId?: string | null
  ): Promise<PartyCompanionData | null> => {
    if (!partyId) return null;
    // 1. بيانات الطرف الأساسية
    const { data: party, error: partyErr } = await supabase
      .from('parties')
      .select(
        'id, name, phone, type, tax_number, commercial_registration, credit_limit, payment_terms_days'
      )
      .eq('id', partyId)
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .maybeSingle();

    if (partyErr) throw partyErr;
    if (!party) {
      return null;
    }

    // 2. جلب الأرصدة القانونية الموحدة للطرف بالعملة الأساسية ولكل عملة (مع احترام عزل الفروع)
    // Single RPC call when branch-scoped: fn_canonical_party_balances merely sums
    // base_balance from fn_canonical_party_currency_balances.
    let baseRes: { balance: number };
    let rawCurrencyRows: Array<{ currency_code: string | null; balance: number | null }>;

    if (branchId) {
      const r = await fetchAllRpcPages<{
        party_id: string;
        currency_code: string | null;
        currency_balance: number | null;
        base_balance: number | null;
      }>(
        supabase,
        'fn_canonical_party_currency_balances',
        { p_company_id: companyId, p_branch_id: branchId },
        ['party_id', 'currency_code']
      );
      if (r.error !== null) throw new Error(r.error.message);
      const partyRows = r.data.filter(row => row.party_id === partyId);
      baseRes = {
        balance: partyRows.reduce((sum, row) => sum + (Number(row.base_balance) || 0), 0),
      };
      rawCurrencyRows = partyRows.map(row => ({
        currency_code: row.currency_code ?? 'SAR',
        balance: row.currency_balance ?? 0,
      }));
    } else {
      const [baseQueryRes, currQueryRes] = await Promise.all([
        supabase
          .from('party_balances')
          .select('balance')
          .eq('company_id', companyId)
          .eq('party_id', partyId)
          .maybeSingle(),
        supabase
          .from('party_balances_by_currency')
          .select('currency_code, balance')
          .eq('company_id', companyId)
          .eq('party_id', partyId),
      ]);
      if (baseQueryRes.error !== null) throw new Error(baseQueryRes.error.message);
      if (currQueryRes.error !== null) throw new Error(currQueryRes.error.message);
      baseRes = { balance: Number(baseQueryRes.data?.balance) || 0 };
      rawCurrencyRows = currQueryRes.data;
    }

    const currencies: CurrencyBalanceRow[] = [];
    const currencyNames: Record<string, string> = {
      SAR: 'ريال سعودي',
      YER: 'ريال يمني',
      USD: 'دولار أمريكي',
    };

    const baseBalance = Math.round(baseRes.balance * 100) / 100;

    currencies.push({
      currency_code: 'BASE',
      currency_name: 'العملة الأساسية (ريال سعودي)',
      total_debit: baseBalance > 0 ? baseBalance : 0,
      total_credit: baseBalance < 0 ? Math.abs(baseBalance) : 0,
      balance: baseBalance,
      balance_type: baseBalance > 0.001 ? 'debit' : baseBalance < -0.001 ? 'credit' : 'zero',
    });

    rawCurrencyRows.forEach(row => {
      const code = (row.currency_code || 'SAR').toUpperCase().trim();
      const bal = Math.round((Number(row.balance) || 0) * 100) / 100;
      const totalDebit = bal > 0 ? bal : 0;
      const totalCredit = bal < 0 ? Math.abs(bal) : 0;
      currencies.push({
        currency_code: code,
        currency_name: currencyNames[code] || code,
        total_debit: totalDebit,
        total_credit: totalCredit,
        balance: bal,
        balance_type: bal > 0.001 ? 'debit' : bal < -0.001 ? 'credit' : 'zero',
      });
    });

    // 4. جلب آخر فواتير للطرف
    let invQuery = supabase
      .from('invoices')
      .select('id, invoice_number, issue_date, total_amount, paid_amount, payment_method, status')
      .eq('company_id', companyId)
      .eq('party_id', partyId)
      .is('deleted_at', null);
    if (branchId) {
      invQuery = invQuery.eq('branch_id', branchId);
    }
    const { data: recentInvoices } = await invQuery
      .order('issue_date', { ascending: false })
      .limit(5);

    return {
      id: party.id,
      name: party.name,
      code: party.id.slice(0, 8),
      phone: party.phone || undefined,
      type: party.type as 'customer' | 'supplier' | 'both',
      tax_number: party.tax_number || undefined,
      commercial_register: party.commercial_registration || undefined,
      email: undefined,
      address: undefined,
      city: undefined,
      credit_limit: party.credit_limit ? party.credit_limit : undefined,
      payment_terms_days: party.payment_terms_days ? party.payment_terms_days : undefined,
      currencies,
      recent_invoices: (recentInvoices || []).map(inv => ({
        id: inv.id,
        invoice_number: inv.invoice_number || '',
        issue_date: inv.issue_date,
        total_amount: inv.total_amount || 0,
        paid_amount:
          inv.payment_method === 'cash' ? inv.total_amount || 0 : inv.paid_amount || 0,
        status: inv.status,
      })),
    };
  },

  /**
   * جلب كشف المعلومات المرافقة للفاتورة
   * يطابق تماماً الصورة 2: الفرع، المستودع، العملة، المعادل، الإجمالي، الصافي، الربح...
   */
  fetchInvoiceInfo: async (
    invoiceId: string,
    companyId: string
  ): Promise<InvoiceCompanionData | null> => {
    if (!invoiceId) return null;
    // 1. جلب رأس الفاتورة مع المستودع والفرع
    const { data: inv, error: invErr } = await supabase
      .from('invoices')
      .select(
        `
        id,
        invoice_number,
        issue_date,
        currency_code,
        exchange_rate,
        payment_method,
        total_amount,
        total_document_amount,
        tax_amount,
        discount_amount,
        paid_amount,
        status,
        type,
        notes,
        branch:branches(name),
        items:invoice_items(
          quantity,
          unit_price,
          cost_price,
          discount_amount,
          tax_amount,
          total,
          product:products(cost_price, purchase_price)
        )
      `
      )
      .eq('id', invoiceId)
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .maybeSingle();

    if (invErr || !inv) {
      return null;
    }

    const items =
      (inv.items as unknown as Array<{
        quantity: number;
        unit_price: number;
        cost_price: number;
        discount_amount: number;
        tax_amount: number;
        total: number;
        product?: { cost_price?: number | null; purchase_price?: number | null } | null;
      }>) || [];

    const netTotal = inv.total_amount || 0;
    const totalDocAmount = inv.total_document_amount ?? 0;
    const invCurrency = (inv.currency_code || 'SAR').toUpperCase();
    const rawRate = inv.exchange_rate ?? 1;
    const docToBase =
      invCurrency === 'SAR'
        ? 1
        : totalDocAmount > 0 && netTotal > 0
          ? netTotal / totalDocAmount
          : rawRate > 0 && rawRate < 1
            ? rawRate
            : rawRate > 1
              ? 1 / rawRate
              : 1;

    const itemsCount = items.length;
    let totalQty = 0;
    let totalCost = 0;

    items.forEach(it => {
      const q = it.quantity || 0;
      totalQty += q;
      const rawLineTotal = it.total || q * (it.unit_price || 0);
      const lineTax = it.tax_amount || 0;
      const lineNetBase = Math.max(0, rawLineTotal - lineTax) * docToBase;
      const prodCost =
        Number(it.product?.cost_price) || Number(it.product?.purchase_price) || 0;
      const rawItemCost = it.cost_price || 0;
      const unitCostBase =
        rawItemCost > 0
          ? invCurrency !== 'SAR' && q > 0 && rawItemCost * q > lineNetBase * 5
            ? rawItemCost * docToBase
            : rawItemCost
          : prodCost;

      totalCost += computeEffectiveLineCost({
        lineNetSaleAmount: lineNetBase,
        quantity: q,
        unitCost: unitCostBase,
      }).cost;
    });

    // جلب اسم المستودع من حركة المخزون المرتبطة بالفاتورة أو المستودع الافتراضي للشركة
    let warehouseName = 'المحل';
    const { data: invTx } = await supabase
      .from('inventory_transactions')
      .select('warehouse:warehouses(name_ar)')
      .eq('company_id', companyId)
      .eq('reference_id', invoiceId)
      .limit(1)
      .maybeSingle();

    if (invTx?.warehouse && typeof invTx.warehouse === 'object' && 'name_ar' in invTx.warehouse) {
      warehouseName = (invTx.warehouse as { name_ar?: string }).name_ar || 'المحل';
    } else {
      const { data: defaultWh } = await supabase
        .from('warehouses')
        .select('name_ar')
        .eq('company_id', companyId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (defaultWh?.name_ar) {
        warehouseName = defaultWh.name_ar;
      }
    }

    const discountAmount = inv.discount_amount || 0;
    const taxAmount = inv.tax_amount || 0;
    const paidAmount = inv.payment_method === 'cash' ? netTotal : inv.paid_amount || 0;
    const subtotal = netTotal + discountAmount - taxAmount;
    const remainingAmount = inv.payment_method === 'cash' ? 0 : Math.max(0, netTotal - paidAmount);

    const estimatedProfit = Math.round((netTotal - taxAmount - totalCost) * 100) / 100;
    const profitPercentage = netTotal > 0 ? Math.round((estimatedProfit / netTotal) * 100) : 0;

    const branchName = (inv.branch as { name?: string } | null)?.name || 'الفرع الرئيسي';
    const createdByName = undefined;

    return {
      id: inv.id,
      invoice_number: inv.invoice_number || '',
      branch_name: branchName,
      warehouse_name: warehouseName,
      issue_date: inv.issue_date,
      currency_code: inv.currency_code || 'SAR',
      exchange_rate: inv.exchange_rate || 1,
      payment_method: inv.payment_method === 'credit' ? 'آجل' : 'نقدي',
      notes: inv.notes || undefined,
      customer_ref: undefined,
      created_by_name: createdByName,
      items_count: itemsCount,
      total_quantity: Math.round(totalQty * 100) / 100,
      expenses_amount: 0,
      subtotal: Math.round(subtotal * 100) / 100,
      discount_amount: discountAmount,
      additions_amount: 0,
      tax_amount: taxAmount,
      net_total: netTotal,
      paid_amount: paidAmount,
      remaining_amount: Math.round(remainingAmount * 100) / 100,
      estimated_profit: estimatedProfit,
      profit_percentage: profitPercentage,
    };
  },

  /**
   * جلب كشف المعلومات المرافقة للصنف / القطعة
   * يوضح رقم القطعة، الماركة، أسعار البيع والتكلفة، وتوزيع المخزون عبر المستودعات
   */
  fetchProductInfo: async (
    productId: string,
    companyId: string
  ): Promise<ProductCompanionData | null> => {
    if (!productId) return null;
    const { data: p, error: pErr } = await supabase
      .from('products')
      .select(
        `
        id,
        name_ar,
        sku,
        part_number,
        barcode,
        brand,
        description,
        unit,
        category:product_categories(name),
        sale_price,
        purchase_price,
        cost_price,
        min_stock_level,
        alternative_numbers,
        stock:product_stock(
          quantity,
          warehouse_id,
          warehouses(
            name_ar,
            branches(name)
          )
        )
      `
      )
      .eq('id', productId)
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .maybeSingle();

    if (pErr || !p) {
      return null;
    }

    const rawStock =
      (p.stock as unknown as Array<{
        quantity: number;
        warehouse_id: string;
        warehouses?: {
          name_ar?: string;
          branches?: { name?: string } | null;
        } | null;
      }>) || [];

    let totalStock = 0;
    const warehousesStock = rawStock.map(st => {
      const q = st.quantity || 0;
      totalStock += q;
      return {
        warehouse_id: st.warehouse_id,
        warehouse_name: st.warehouses?.name_ar || 'مستودع',
        branch_name: st.warehouses?.branches?.name || undefined,
        quantity: q,
        min_stock_level: p.min_stock_level ? p.min_stock_level : undefined,
      };
    });

    const salePrice = p.sale_price || 0;
    const costPrice = p.cost_price || p.purchase_price || 0;
    const minAllowedPrice = Math.round(salePrice * 0.7 * 100) / 100;

    const profitMargin =
      salePrice > 0 ? computeEffectiveProductMarginPercent(salePrice, costPrice) : undefined;

    let alternatives: string[] = [];
    if (Array.isArray(p.alternative_numbers)) {
      alternatives = p.alternative_numbers.map(String);
    } else if (typeof p.alternative_numbers === 'string') {
      alternatives = p.alternative_numbers.split(/[,;\s]+/).filter(Boolean);
    }

    return {
      id: p.id,
      name_ar: p.name_ar,
      sku: p.sku || undefined,
      part_number: p.part_number || undefined,
      barcode: p.barcode || undefined,
      brand: p.brand || undefined,
      category_name: (p.category as { name?: string } | null)?.name || undefined,
      size: undefined,
      description: p.description || undefined,
      unit: p.unit || 'حبة',
      sale_price: salePrice,
      purchase_price: p.purchase_price || 0,
      cost_price: p.cost_price ? p.cost_price : undefined,
      min_allowed_price: minAllowedPrice,
      total_stock: Math.round(totalStock * 100) / 100,
      profit_margin_percent: profitMargin,
      warehouses_stock: warehousesStock,
      alternatives,
    };
  },

  /**
   * بحث سريع عن الأطراف والأصناف والفواتير للنافذة المرافقة
   */
  searchEntities: async (
    q: string,
    companyId: string
  ): Promise<
    Array<{
      type: 'customer' | 'supplier' | 'product' | 'invoice';
      id: string;
      label: string;
      sub?: string | undefined;
    }>
  > => {
    const query = q.trim();
    if (!query || !companyId) return [];

    const list: Array<{
      type: 'customer' | 'supplier' | 'product' | 'invoice';
      id: string;
      label: string;
      sub?: string | undefined;
    }> = [];

    // 1. بحث في العملاء والموردين
    const { data: parties } = await supabase
      .from('parties')
      .select('id, name, type, phone')
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .or(buildIlikeOrFilter(['name', 'phone'], query))
      .limit(4);

    (parties || []).forEach(p => {
      list.push({
        type: p.type === 'supplier' ? 'supplier' : 'customer',
        id: p.id,
        label: p.name,
        sub: p.phone ? `هاتف: ${p.phone}` : undefined,
      });
    });

    // 2. بحث في المنتجات
    const { data: products } = await supabase
      .from('products')
      .select('id, name_ar, sku, part_number')
      .eq('company_id', companyId)
      .is('deleted_at', null)
      .or(buildIlikeOrFilter(['name_ar', 'sku', 'part_number'], query))
      .limit(4);

    (products || []).forEach(pr => {
      list.push({
        type: 'product',
        id: pr.id,
        label: pr.name_ar,
        sub: pr.part_number || pr.sku || undefined,
      });
    });

    return list;
  },
};
