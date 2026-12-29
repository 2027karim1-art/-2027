import type { StatementMovement, StatementTransactionDetails } from '../../../service';
import type { PartyType } from '../../../types';

export interface RowColorStyle {
  bg: string;
  border: string;
  text: string;
  badge: string;
}

export type StatementRowSemanticTone = 'rose' | 'emerald';

/**
 * Resolves the automatic Red/Green visual tone for a statement transaction:
 * - Green ('emerald'): payments, receipts, returns, or fully paid transactions reducing/settling debt.
 * - Red ('rose'): unpaid/partial invoices or charges increasing the party balance.
 */
export function getStatementRowSemanticTone(
  row: Pick<StatementMovement, 'debit' | 'credit' | 'payment_status' | 'type' | 'reference_type' | 'operation_type'>,
  partyType: PartyType = 'customer'
): StatementRowSemanticTone {
  const debit = row.debit ?? 0;
  const credit = row.credit ?? 0;
  const isSupplier = partyType === 'supplier';

  if (row.payment_status === 'paid') {
    return 'emerald';
  }

  if (isSupplier) {
    if (debit > 0 && credit === 0) return 'emerald';
    if (credit > 0) return 'rose';
    return 'emerald';
  }

  if (credit > 0 && debit === 0) return 'emerald';
  if (debit > 0) return 'rose';
  return 'emerald';
}

export const COLOR_MAP = new Map<string, RowColorStyle>([
  [
    'emerald',
    {
      bg: 'bg-emerald-50/90 dark:bg-emerald-950/35',
      border: 'border-r-[3px] border-r-emerald-600',
      text: 'text-emerald-950 dark:text-emerald-200',
      badge: 'bg-emerald-500',
    },
  ],
  [
    'rose',
    {
      bg: 'bg-rose-50/90 dark:bg-rose-950/35',
      border: 'border-r-[3px] border-r-rose-600',
      text: 'text-rose-950 dark:text-rose-200',
      badge: 'bg-rose-500',
    },
  ],
  [
    'amber',
    {
      bg: 'bg-amber-50/90 dark:bg-amber-950/35',
      border: 'border-r-[3px] border-r-amber-500',
      text: 'text-amber-950 dark:text-amber-200',
      badge: 'bg-amber-500',
    },
  ],
  [
    'blue',
    {
      bg: 'bg-blue-50/90 dark:bg-blue-950/35',
      border: 'border-r-[3px] border-r-blue-600',
      text: 'text-blue-950 dark:text-blue-200',
      badge: 'bg-blue-500',
    },
  ],
]);

export const EXCEL_COL_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const EXCEL_COL_TITLES = [
  'التاريخ',
  'مدين',
  'دائن',
  'الرصيد',
  'البيان',
  'بيان الحركة',
  'الكمية',
  'سعر الإفرادي',
  'الإجمالي',
  'الإجراءات',
];

export type ExcelDensityMode = 'compact' | 'comfortable' | 'large';

export interface ExcelDensityStyles {
  label: string;
  tableText: string;
  headerText: string;
  monoText: string;
  badgeText: string;
  cellPad: string;
  subCellPad: string;
  footerText: string;
}

export const EXCEL_DENSITY_MAP = new Map<ExcelDensityMode, ExcelDensityStyles>([
  [
    'compact',
    {
      label: 'مضغوط',
      tableText: 'text-[12.5px] leading-snug',
      headerText: 'text-[13px] leading-tight',
      monoText: 'text-[12.5px] leading-snug',
      badgeText: 'text-[11px] leading-tight',
      cellPad: 'px-1.5 py-1',
      subCellPad: 'px-1.5 py-0.5',
      footerText: 'text-[13px] leading-tight',
    },
  ],
  [
    'comfortable',
    {
      label: 'واضح (افتراضي)',
      tableText: 'text-[14px] leading-snug',
      headerText: 'text-[14px] leading-tight',
      monoText: 'text-[13.5px] leading-snug',
      badgeText: 'text-[11.5px] leading-tight',
      cellPad: 'px-2 py-1.5',
      subCellPad: 'px-2 py-1',
      footerText: 'text-[14px] leading-snug',
    },
  ],
  [
    'large',
    {
      label: 'كبير ومريح',
      tableText: 'text-[15.5px] leading-relaxed',
      headerText: 'text-[15px] leading-tight',
      monoText: 'text-[15px] leading-relaxed',
      badgeText: 'text-[12.5px] leading-tight',
      cellPad: 'px-2.5 py-2',
      subCellPad: 'px-2.5 py-1.5',
      footerText: 'text-[15.5px] leading-snug',
    },
  ],
]);

export function formatStatementNumber(value: number | null | undefined): string {
  const num = value ?? 0;
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Formats a balance in classic ERP style: negative balances display with trailing minus (e.g. "9,692.29-").
 */
export function formatClassicBalance(value: number | null | undefined): string {
  const num = value ?? 0;
  if (!Number.isFinite(num) || Math.abs(num) < 0.005) return '0.00';
  const absFormatted = formatStatementNumber(Math.abs(num));
  return num < 0 ? `${absFormatted}-` : absFormatted;
}

export function getCurrencyArabicLabel(code: string | null | undefined): string {
  const normalized = (code ?? 'SAR').toUpperCase();
  if (normalized === 'ALL') return 'جميع العملات';
  if (normalized === 'SAR') return 'ريال سعودي';
  if (normalized === 'YER') return 'ريال يمني';
  if (normalized === 'USD') return 'دولار أمريكي';
  if (normalized === 'AED') return 'درهم إماراتي';
  if (normalized === 'OMR') return 'ريال عماني';
  return normalized;
}

export function buildDocumentHeaderTitle(
  row: StatementMovement,
  partyType: PartyType = 'customer'
): string {
  const op = (row.operation_type ?? row.type ?? 'قيد محاسبي').trim();
  const ref = (row.ref ?? '').trim();
  const dateStr = row.date ? row.date.replace(/-/g, '/') : '';
  const isPaymentLeg = isInvoicePaymentLeg(row, partyType);
  const paymentNote =
    row.payment_status === 'paid'
      ? 'نقدي / خالص'
      : row.payment_status === 'unpaid' || row.payment_status === 'partial' || row.payment_status === 'partially_paid'
        ? 'آجل'
        : '';

  const kind = isPaymentLeg ? 'سداد فاتورة' : op;
  const base = ref.length > 0 ? `${kind} (${ref})` : kind;
  const withNote = !isPaymentLeg && paymentNote.length > 0 ? `${base} ${paymentNote}` : base;
  return dateStr.length > 0 ? `${withNote}  |  [ التاريخ: ${dateStr} ]` : withNote;
}

export function getExcelCellDisplayValue(
  row: StatementMovement,
  colIdx: number,
  formatAmount: (amount: number, currency: string) => string
): string {
  const currency = (row.currency || 'SAR').toUpperCase();
  switch (colIdx) {
    case 0:
      return row.date ? row.date.replace(/-/g, '/') : '—';
    case 1:
      return row.debit > 0 ? formatAmount(row.debit, currency) : '0.00';
    case 2:
      return row.credit > 0 ? formatAmount(row.credit, currency) : '0.00';
    case 3:
      return formatClassicBalance(Number(row.balance) || 0);
    case 4:
      return buildDocumentHeaderTitle(row);
    case 5:
      return row.desc || '—';
    case 6:
      return row.items_count !== undefined && row.items_count > 0 ? String(row.items_count) : '—';
    default:
      return '';
  }
}

export interface CurrencyFooterTotal {
  currency: string;
  count: number;
  debit: number;
  credit: number;
  closingBalance: number;
  totalQuantity: number;
  totalItemsValue: number;
}

export function computeFooterTotalsByCurrency(
  movements: StatementMovement[],
  isNewestFirst = false,
  batchDetailsMap?: Map<string, StatementTransactionDetails>,
  partyType: PartyType = 'customer',
  chronologicalAllMovements?: StatementMovement[]
): CurrencyFooterTotal[] {
  const map = new Map<string, CurrencyFooterTotal>();
  const countedDocs = new Set<string>();
  for (const m of movements) {
    const code = (m.currency ?? 'SAR').toUpperCase();
    let rowQty = 0;
    let rowItemsVal = 0;
    const refId = m.reference_id;
    if (
      refId !== null &&
      refId !== undefined &&
      refId !== '' &&
      !countedDocs.has(refId) &&
      !isInvoicePaymentLeg(m, partyType) &&
      batchDetailsMap instanceof Map
    ) {
      const detail = batchDetailsMap.get(refId);
      if (detail?.kind === 'invoice' && Array.isArray(detail.items)) {
        countedDocs.add(refId);
        for (const item of detail.items) {
          rowQty += item.quantity ?? 0;
          rowItemsVal += item.total_amount ?? 0;
        }
      }
    }

    const debitVal = m.debit ?? 0;
    const creditVal = m.credit ?? 0;
    const balanceVal = m.balance ?? 0;

    const existing = map.get(code);
    if (!existing) {
      map.set(code, {
        currency: code,
        count: 1,
        debit: Math.round(debitVal * 100) / 100,
        credit: Math.round(creditVal * 100) / 100,
        closingBalance: Math.round(balanceVal * 100) / 100,
        totalQuantity: Math.round(rowQty * 100) / 100,
        totalItemsValue: Math.round(rowItemsVal * 100) / 100,
      });
    } else {
      existing.count += 1;
      existing.debit = Math.round((existing.debit + debitVal) * 100) / 100;
      existing.credit = Math.round((existing.credit + creditVal) * 100) / 100;
      existing.totalQuantity = Math.round((existing.totalQuantity + rowQty) * 100) / 100;
      existing.totalItemsValue = Math.round((existing.totalItemsValue + rowItemsVal) * 100) / 100;
      if (!isNewestFirst) {
        existing.closingBalance = Math.round(balanceVal * 100) / 100;
      }
    }
  }

  // Always anchor each currency's closing balance to the chronologically latest row of the full period
  // so hiding settled invoices via settlementFilter never shows a stale/misleading balance or tafqeet.
  if (Array.isArray(chronologicalAllMovements) && chronologicalAllMovements.length > 0) {
    const canonicalClosing = new Map<string, number>();
    for (const m of chronologicalAllMovements) {
      const code = (m.currency ?? 'SAR').toUpperCase();
      canonicalClosing.set(code, Math.round((m.balance ?? 0) * 100) / 100);
    }
    for (const [code, entry] of map.entries()) {
      const exactClosing = canonicalClosing.get(code);
      if (exactClosing !== undefined) {
        entry.closingBalance = exactClosing;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.currency === 'SAR' ? -1 : b.currency === 'SAR' ? 1 : a.currency.localeCompare(b.currency)
  );
}

export function computeOpeningBalance(
  movements: StatementMovement[],
  isNewestFirst = false,
  partyType: PartyType = 'customer'
): number {
  if (movements.length === 0) return 0;
  const firstChronological = isNewestFirst ? movements[movements.length - 1] : movements[0];
  if (!firstChronological) return 0;
  const bal = firstChronological.balance ?? 0;
  const debit = firstChronological.debit ?? 0;
  const credit = firstChronological.credit ?? 0;
  const opening =
    partyType === 'supplier' ? bal - credit + debit : bal - debit + credit;
  return Math.round(opening * 100) / 100;
}

export interface StatementMovementClassification {
  refType: string;
  isInv: boolean;
  isEditableSalesInvoice: boolean;
  isBond: boolean;
  isPartialStatus: boolean;
}

export function classifyStatementMovement(row: StatementMovement): StatementMovementClassification {
  const op = (row.operation_type ?? row.type ?? '').toLowerCase();
  const refType = (row.reference_type ?? row.type ?? '').toLowerCase();
  const isInv =
    refType.includes('invoice') ||
    refType.includes('sale') ||
    refType.includes('purchase') ||
    op.includes('فاتورة');
  const isEditableSalesInvoice =
    Boolean(row.reference_id) &&
    (refType.includes('invoice') || op.includes('invoice') || op.includes('مبيعات')) &&
    !refType.includes('purchase') &&
    !op.includes('مشتريات') &&
    !refType.includes('return') &&
    !op.includes('مرتجع') &&
    !refType.includes('void');
  const isBond =
    refType.includes('bond') ||
    refType.includes('payment') ||
    refType.includes('receipt') ||
    refType.includes('voucher');
  const isPartialStatus =
    row.payment_status === 'partial' || row.payment_status === 'partially_paid';

  return { refType, isInv, isEditableSalesInvoice, isBond, isPartialStatus };
}

/**
 * A credit (customer) / debit (supplier) movement that points at an invoice is the payment leg
 * of that invoice, not the invoice itself. It must not repeat the invoice items or quantities.
 */
export function isInvoicePaymentLeg(row: StatementMovement, partyType: PartyType = 'customer'): boolean {
  const { isInv, refType } = classifyStatementMovement(row);
  const op = (row.operation_type ?? row.type ?? '').toLowerCase();
  if (!isInv || refType.includes('return') || op.includes('مرتجع')) return false;
  const debit = row.debit ?? 0;
  const credit = row.credit ?? 0;
  return partyType === 'supplier' ? debit > 0 && credit === 0 : credit > 0 && debit === 0;
}
