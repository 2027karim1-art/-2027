import { supabase } from '../../../lib/supabaseClient';

export interface ValidateProductUniquenessParams {
  companyId: string;
  name?: string;
  sku?: string;
  barcode?: string;
  partNumber?: string;
  brand?: string;
  excludeProductId?: string;
}

interface CurrentProductRow {
  name_ar?: string | null;
  sku?: string | null;
  barcode?: string | null;
  part_number?: string | null;
  brand?: string | null;
}

const normalizeText = (value?: string | null): string =>
  (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, ch => `\\${ch}`);

const fetchCurrentProduct = async (productId?: string): Promise<CurrentProductRow | null> => {
  if (!productId) return null;
  try {
    const { data } = await supabase
      .from('products')
      .select('name_ar, sku, barcode, part_number, brand')
      .eq('id', productId)
      .maybeSingle();
    return data ?? null;
  } catch {
    return null;
  }
};

const checkDuplicateName = async (
  companyId: string,
  trimmedName: string,
  excludeProductId?: string
): Promise<void> => {
  const normTarget = normalizeText(trimmedName);
  const likePattern = escapeLike(trimmedName.replace(/\s+/g, ' ')).replace(/ /g, '%');
  let query = supabase
    .from('products')
    .select('id, name_ar, sku')
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .ilike('name_ar', likePattern);

  if (excludeProductId) query = query.neq('id', excludeProductId);

  const { data } = await query.limit(20);
  const match = (data ?? []).find(row => normalizeText(row.name_ar) === normTarget);
  if (match) {
    const skuNote = match.sku ? ` (SKU: ${match.sku})` : '';
    const msg = excludeProductId
      ? `يوجد منتج آخر مسجل بنفس الاسم: "${match.name_ar}"${skuNote}`
      : `يوجد منتج مسجل مسبقاً بنفس الاسم: "${match.name_ar}"${skuNote}`;
    throw new Error(msg);
  }
};

const checkDuplicateSku = async (
  companyId: string,
  trimmedSku: string,
  excludeProductId?: string
): Promise<void> => {
  // uq_products_company_sku spans soft-deleted rows too — do not filter deleted_at here.
  let query = supabase
    .from('products')
    .select('id, name_ar, sku, deleted_at')
    .eq('company_id', companyId)
    .eq('sku', trimmedSku);

  if (excludeProductId) query = query.neq('id', excludeProductId);

  const { data } = await query.limit(1);
  const match = data?.[0];
  if (match) {
    const deletedNote = match.deleted_at ? ' (محذوف/مؤرشف)' : '';
    const msg = excludeProductId
      ? `رمز الصنف (SKU: ${trimmedSku}) مسجل مسبقاً لمنتج آخر: "${match.name_ar}"${deletedNote}`
      : `رمز الصنف (SKU: ${trimmedSku}) مسجل مسبقاً للمنتج: "${match.name_ar}"${deletedNote}`;
    throw new Error(msg);
  }
};

const checkDuplicateBarcode = async (
  companyId: string,
  trimmedBarcode: string,
  excludeProductId?: string
): Promise<void> => {
  let query = supabase
    .from('products')
    .select('id, name_ar, barcode')
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .eq('barcode', trimmedBarcode);

  if (excludeProductId) query = query.neq('id', excludeProductId);

  const { data } = await query.limit(1);
  const match = data?.[0];
  if (match) {
    const msg = excludeProductId
      ? `الباركود (${trimmedBarcode}) مسجل مسبقاً لمنتج آخر: "${match.name_ar}"`
      : `الباركود (${trimmedBarcode}) مسجل مسبقاً للمنتج: "${match.name_ar}"`;
    throw new Error(msg);
  }
};

const checkDuplicatePartNumber = async (
  companyId: string,
  trimmedPartNo: string,
  trimmedBrand: string,
  excludeProductId?: string
): Promise<void> => {
  let query = supabase
    .from('products')
    .select('id, name_ar, sku, part_number, brand')
    .eq('company_id', companyId)
    .is('deleted_at', null)
    .ilike('part_number', escapeLike(trimmedPartNo));

  if (trimmedBrand) {
    query = query.ilike('brand', escapeLike(trimmedBrand));
  } else {
    query = query.or('brand.is.null,brand.eq.');
  }
  if (excludeProductId) query = query.neq('id', excludeProductId);

  const { data } = await query.limit(10);
  const normBrand = normalizeText(trimmedBrand);
  const match = (data ?? []).find(
    row => row.brand === undefined || normalizeText(row.brand) === normBrand
  );
  if (match) {
    const brandPart = trimmedBrand ? ` - ${trimmedBrand}` : '';
    const skuNote = match.sku ? ` (SKU: ${match.sku})` : '';
    const msg = excludeProductId
      ? `رقم القطعة (${trimmedPartNo}${brandPart}) مسجل مسبقاً لمنتج آخر: "${match.name_ar}"${skuNote}`
      : `رقم القطعة (${trimmedPartNo}${brandPart}) مسجل مسبقاً للمنتج: "${match.name_ar}"${skuNote}`;
    throw new Error(msg);
  }
};

/**
 * Validates product uniqueness (name, SKU, barcode, and part number + brand) concurrently.
 * Matches `fn_guard_product_duplicates()` normalization so users get a clear Arabic message
 * instead of an opaque HTTP 409 conflict.
 */
export async function validateProductUniqueness({
  companyId,
  name,
  sku,
  barcode,
  partNumber,
  brand,
  excludeProductId,
}: ValidateProductUniquenessParams): Promise<void> {
  const trimmedName = (name ?? '').trim();
  const trimmedSku = (sku ?? '').trim();
  const trimmedBarcode = (barcode ?? '').trim();
  const trimmedPartNo = (partNumber ?? '').trim();
  const trimmedBrand = (brand ?? '').trim();

  const current = await fetchCurrentProduct(excludeProductId);
  const checks: Array<Promise<void>> = [];

  if (trimmedName && (!current || normalizeText(current.name_ar) !== normalizeText(trimmedName))) {
    checks.push(checkDuplicateName(companyId, trimmedName, excludeProductId));
  }
  if (trimmedSku && (!current || (current.sku ?? '').trim() !== trimmedSku)) {
    checks.push(checkDuplicateSku(companyId, trimmedSku, excludeProductId));
  }
  if (trimmedBarcode && (!current || (current.barcode ?? '').trim() !== trimmedBarcode)) {
    checks.push(checkDuplicateBarcode(companyId, trimmedBarcode, excludeProductId));
  }

  const partChanged =
    !current ||
    normalizeText(current.part_number) !== normalizeText(trimmedPartNo) ||
    normalizeText(current.brand) !== normalizeText(trimmedBrand);
  if (trimmedPartNo && partChanged) {
    checks.push(checkDuplicatePartNumber(companyId, trimmedPartNo, trimmedBrand, excludeProductId));
  }

  if (checks.length > 0) {
    await Promise.all(checks);
  }
}
