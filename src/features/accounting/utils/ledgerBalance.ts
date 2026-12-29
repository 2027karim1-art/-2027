import type { LedgerEntry } from '../types/index';

export interface LedgerBalanceLabel {
  label: 'مدين' | 'دائن' | 'متوازن';
  isCredit: boolean;
}

export const isDebitNormalAccount = (accountType?: string): boolean =>
  accountType !== 'liability' && accountType !== 'equity' && accountType !== 'revenue';

export const getAccountNatureArabic = (accountType?: string): string => {
  switch (accountType) {
    case 'asset':
      return 'أصول (مدين)';
    case 'expense':
      return 'مصروفات (مدين)';
    case 'liability':
      return 'التزامات (دائن)';
    case 'equity':
      return 'حقوق ملكية (دائن)';
    case 'revenue':
      return 'إيرادات (دائن)';
    default:
      return 'حساب عام';
  }
};

/**
 * Signed balance change following the account's natural side:
 * - asset / expense → debit - credit
 * - liability / equity / revenue → credit - debit
 */
export const signedLedgerDelta = (
  debit: number,
  credit: number,
  accountType?: string
): number => (isDebitNormalAccount(accountType) ? debit - credit : credit - debit);

const magnitude = (value: number): number => (value < 0 ? -value : value);

export const isOpeningLedgerRow = (row: LedgerEntry): boolean =>
  row.entry_number === 0 && (row.journal_entry_id ?? '') === '';

/**
 * `get_account_ledger` returns a sign-normalised running balance:
 *   asset/expense  → positive = debit (مدين), negative = credit (دائن)
 *   liability/equity/revenue → positive = credit (دائن), negative = debit (مدين)
 * When the account type is unknown (legacy data) we fall back to debit-normal.
 */
export const getLedgerBalanceLabel = (balance: number, accountType?: string): LedgerBalanceLabel => {
  if (Math.abs(balance) <= 0.005) {
    return { label: 'مدين', isCredit: false };
  }
  const isCredit = isDebitNormalAccount(accountType) ? balance < 0 : balance > 0;
  return { label: isCredit ? 'دائن' : 'مدين', isCredit };
};

export interface LedgerCurrencyBucket {
  code: string;
  count: number;
  net: number;
}

export const extractLedgerCurrencyBuckets = (
  rows: readonly LedgerEntry[],
  accountCurrency: string,
  accountType?: string
): LedgerCurrencyBucket[] => {
  const defaultCurr = (accountCurrency || 'SAR').toUpperCase();
  const map = new Map<string, LedgerCurrencyBucket>();

  for (const row of rows) {
    if (isOpeningLedgerRow(row)) continue;
    const code = (row.currency_code || defaultCurr).toUpperCase();
    const prev = map.get(code) ?? { code, count: 0, net: 0 };
    const debit = row.debit_amount || 0;
    const credit = row.credit_amount || 0;
    const baseDelta = signedLedgerDelta(debit, credit, accountType);
    const hasForeign =
      code !== 'SAR' &&
      row.foreign_amount !== null &&
      row.foreign_amount !== undefined &&
      row.foreign_amount !== 0;

    const delta = hasForeign
      ? debit >= credit
        ? signedLedgerDelta(magnitude(row.foreign_amount ?? 0), 0, accountType)
        : signedLedgerDelta(0, magnitude(row.foreign_amount ?? 0), accountType)
      : baseDelta;

    prev.count += 1;
    prev.net += delta;
    map.set(code, prev);
  }

  return Array.from(map.values()).sort((a, b) => a.code.localeCompare(b.code));
};

export interface ComputedLedgerSummary {
  openingBalance: number;
  openingForeignBalance: number;
  rows: LedgerEntry[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  closingForeignBalance: number;
  reconciles: boolean;
  displayCurrency: string;
  isForeignView: boolean;
}

export const computeLedgerSummary = (params: {
  entries: readonly LedgerEntry[];
  accountCurrency?: string | undefined;
  accountType?: string | undefined;
  selectedCurrency: string;
  searchTerm?: string | undefined;
  chronological?: boolean | undefined;
}): ComputedLedgerSummary => {
  const defaultCurr = (params.accountCurrency || 'SAR').toUpperCase();
  const targetCurr = (params.selectedCurrency || 'ALL').toUpperCase();
  const accountType = params.accountType;
  const chronological = params.chronological ?? true;

  const openingRow = params.entries.find(isOpeningLedgerRow);
  const movementRows = params.entries.filter(r => !isOpeningLedgerRow(r));

  let openingBalance = 0;
  let openingForeignBalance = 0;
  let workingRows: LedgerEntry[] = [];

  if (targetCurr === 'ALL') {
    openingBalance = openingRow?.balance ?? 0;
    openingForeignBalance = openingRow?.foreign_balance ?? openingBalance;
    workingRows = movementRows.map(r => ({ ...r }));
  } else {
    const openingCurr = (openingRow?.currency_code || defaultCurr).toUpperCase();
    if (openingRow && openingCurr === targetCurr) {
      openingBalance = openingRow.balance ?? 0;
      openingForeignBalance =
        targetCurr === 'SAR' ? openingBalance : (openingRow.foreign_balance ?? openingBalance);
    }

    let runningBase = openingBalance;
    let runningForeign = openingForeignBalance;

    workingRows = movementRows
      .filter(r => (r.currency_code || defaultCurr).toUpperCase() === targetCurr)
      .map(r => {
        const debit = r.debit_amount || 0;
        const credit = r.credit_amount || 0;
        const baseDelta = signedLedgerDelta(debit, credit, accountType);
        const hasForeign =
          targetCurr !== 'SAR' &&
          r.foreign_amount !== null &&
          r.foreign_amount !== undefined &&
          r.foreign_amount !== 0;

        const foreignDelta = hasForeign
          ? debit >= credit
            ? signedLedgerDelta(magnitude(r.foreign_amount ?? 0), 0, accountType)
            : signedLedgerDelta(0, magnitude(r.foreign_amount ?? 0), accountType)
          : baseDelta;

        runningBase = Math.round((runningBase + baseDelta) * 10000) / 10000;
        runningForeign = Math.round((runningForeign + foreignDelta) * 10000) / 10000;

        return {
          ...r,
          balance: runningBase,
          foreign_balance: runningForeign,
        };
      });
  }

  let totalDebit = 0;
  let totalCredit = 0;
  for (const r of workingRows) {
    totalDebit += r.debit_amount || 0;
    totalCredit += r.credit_amount || 0;
  }

  const lastRow = workingRows.length > 0 ? workingRows[workingRows.length - 1] : undefined;
  const closingBalance = lastRow ? lastRow.balance : openingBalance;
  const closingForeignBalance = lastRow
    ? (lastRow.foreign_balance ?? lastRow.balance)
    : openingForeignBalance;

  const expectedClosing = openingBalance + signedLedgerDelta(totalDebit, totalCredit, accountType);
  const reconciles = Math.abs(closingBalance - expectedClosing) <= 0.05;

  const q = (params.searchTerm ?? '').trim().toLowerCase();
  const visibleRows = q
    ? workingRows.filter(
        r =>
          (r.description || '').toLowerCase().includes(q) ||
          (r.party_name || '').toLowerCase().includes(q) ||
          String(r.entry_number || '').includes(q) ||
          (r.date || '').includes(q)
      )
    : workingRows;

  const displayCurrency = targetCurr !== 'ALL' ? targetCurr : defaultCurr;
  const isForeignView = displayCurrency !== 'SAR';

  return {
    openingBalance,
    openingForeignBalance,
    rows: chronological ? visibleRows : [...visibleRows].reverse(),
    totalDebit,
    totalCredit,
    closingBalance,
    closingForeignBalance,
    reconciles,
    displayCurrency,
    isForeignView,
  };
};
