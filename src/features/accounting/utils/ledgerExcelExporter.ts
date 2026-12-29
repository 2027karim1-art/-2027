import {
  attachLiveSumFormula,
  enableWorkbookRtl,
  loadXLSX,
  sanitizeFileName,
  type XlsxCell,
  type XlsxSheet,
} from '../../../core/utils/excelExporterBase';
import { tafqeet } from '@/core/utils/tafqeet';
import type { LedgerEntry } from '../types/index';
import { getAccountNatureArabic, getLedgerBalanceLabel } from './ledgerBalance';
import { getCurrencyArabicLabel } from '@/features/parties/components/statement/excel/statementExcelHelpers';

export interface LedgerExcelExportParams {
  accountName: string;
  accountCode: string;
  accountType?: string | undefined;
  currencyCode: string;
  isForeignView: boolean;
  dateFrom: string;
  dateTo: string;
  openingBalance: number;
  openingForeignBalance: number;
  rows: readonly LedgerEntry[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  closingForeignBalance: number;
  reconciles: boolean;
}

const magnitude = (n: number): number => (n < 0 ? -n : n);

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'A9A9A9' } },
  bottom: { style: 'thin', color: { rgb: 'A9A9A9' } },
  left: { style: 'thin', color: { rgb: 'A9A9A9' } },
  right: { style: 'thin', color: { rgb: 'A9A9A9' } },
};

const BANNER_STYLE = {
  font: { name: 'Arial', sz: 12, bold: true, color: { rgb: '000080' } },
  fill: { fgColor: { rgb: 'F5F5F5' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const HEADER_STYLE = {
  font: { name: 'Arial', sz: 11, bold: true, color: { rgb: '000000' } },
  fill: { fgColor: { rgb: 'FAEBD7' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const FOOTER_STYLE = {
  font: { name: 'Arial', sz: 11, bold: true, color: { rgb: 'FF0000' } },
  fill: { fgColor: { rgb: 'F0F8FF' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: THIN_BORDER,
};

const makeRowStyle = (rgb: string, horizontal: 'right' | 'center' | 'left', bold = true) => ({
  font: { name: 'Arial', sz: 10.5, bold, color: { rgb } },
  fill: { fgColor: { rgb: 'FFFAF0' } },
  alignment: { horizontal, vertical: 'center', wrapText: true },
  border: THIN_BORDER,
});

const balanceWithLabel = (value: number, accountType?: string): string => {
  const absVal = magnitude(value);
  const numStr = absVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (absVal <= 0.005) return '0.00';
  return `${numStr} ${getLedgerBalanceLabel(value, accountType).label}`;
};

const setCell = (sheet: XlsxSheet, ref: string, cell: XlsxCell): void => {
  // Excel A1 references are generated strictly by encode_cell({ r, c }).
  // eslint-disable-next-line security/detect-object-injection
  sheet[ref] = cell;
};

/**
 * Exports the currently displayed General Ledger view to a styled RTL Excel workbook
 * matching the Classic Al-Meezan palette with live SUM formulas and Arabic tafqeet.
 */
export async function exportLedgerToExcel(params: LedgerExcelExportParams): Promise<string> {
  const XLSX = await loadXLSX();
  const wb = XLSX.utils.book_new();
  const currLabel = getCurrencyArabicLabel(params.currencyCode);
  const natureLabel = getAccountNatureArabic(params.accountType);
  const codePart = params.accountCode ? ` (${params.accountCode})` : '';

  const bannerLeft = `دفتر الأستاذ: ${params.accountName}${codePart}`;
  const bannerRight = `${natureLabel} | ${currLabel} | ${params.dateFrom} ← ${params.dateTo}`;

  const data: unknown[][] = [
    [bannerLeft, '', '', '', bannerRight, '', ''],
    ['التاريخ', 'رقم القيد', 'مدين', 'دائن', 'الرصيد', 'البيان', 'العميل / المورد'],
    [
      params.dateFrom ? params.dateFrom.replace(/-/g, '/') : '',
      '—',
      null,
      null,
      balanceWithLabel(
        params.isForeignView ? params.openingForeignBalance : params.openingBalance,
        params.accountType
      ),
      'الرصيد السابق (أول المدة)',
      '',
    ],
  ];

  const firstMovementRowIdx = 3; // 0-indexed Excel row 4
  for (const row of params.rows) {
    const shownBalance =
      params.isForeignView && row.foreign_balance !== undefined && row.foreign_balance !== null
        ? row.foreign_balance
        : row.balance;
    data.push([
      row.date ? row.date.replace(/-/g, '/') : '',
      row.entry_number > 0 ? `#${row.entry_number}` : '—',
      row.debit_amount > 0 ? Number(row.debit_amount) : null,
      row.credit_amount > 0 ? Number(row.credit_amount) : null,
      balanceWithLabel(shownBalance, params.accountType),
      row.description || '',
      row.party_name || '',
    ]);
  }

  const totalsRowIdx = data.length;
  const closingStatus = getLedgerBalanceLabel(params.closingBalance, params.accountType);
  const reconLabel = params.reconciles ? 'مطابق' : 'فرق مطابقة';
  data.push([
    `${params.rows.length} حركة`,
    '',
    params.totalDebit,
    params.totalCredit,
    balanceWithLabel(
      params.isForeignView ? params.closingForeignBalance : params.closingBalance,
      params.accountType
    ),
    `المجموع (الختامي): ${closingStatus.label} — ${reconLabel}`,
    '',
  ]);

  const tafqeetRowIdx = data.length;
  const closingTafqeet = tafqeet(
    magnitude(params.isForeignView ? params.closingForeignBalance : params.closingBalance),
    currLabel
  );
  data.push([`فقط ${closingTafqeet} لا غير — الرصيد (${closingStatus.label})`, '', '', '', '', '', '']);

  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [
    { wch: 13 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 19 },
    { wch: 44 },
    { wch: 24 },
  ];
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 0, c: 4 }, e: { r: 0, c: 6 } },
    { s: { r: totalsRowIdx, c: 0 }, e: { r: totalsRowIdx, c: 1 } },
    { s: { r: totalsRowIdx, c: 5 }, e: { r: totalsRowIdx, c: 6 } },
    { s: { r: tafqeetRowIdx, c: 0 }, e: { r: tafqeetRowIdx, c: 6 } },
  ];

  // Apply Classic Al-Meezan styles
  for (let c = 0; c < 7; c++) {
    setCell(ws, XLSX.utils.encode_cell({ r: 0, c }), {
      v: c === 0 ? bannerLeft : c === 4 ? bannerRight : '',
      t: 's',
      s: BANNER_STYLE,
    });
    setCell(ws, XLSX.utils.encode_cell({ r: 1, c }), {
      v: data[1]?.[c] ?? '',
      t: 's',
      s: HEADER_STYLE,
    });
    // Opening balance row
    const opVal = data[2]?.[c];
    setCell(ws, XLSX.utils.encode_cell({ r: 2, c }), {
      v: opVal ?? '',
      t: typeof opVal === 'number' ? 'n' : 's',
      s: makeRowStyle('000000', c === 5 ? 'right' : c === 4 ? 'left' : 'center', true),
    });
  }

  for (let i = 0; i < params.rows.length; i++) {
    const r = firstMovementRowIdx + i;
    const row = params.rows[i];
    if (!row) continue;
    const isCredit = row.credit_amount > 0 && row.debit_amount === 0;
    const isDebit = row.debit_amount > 0;
    const textRgb = isCredit ? '00008B' : isDebit ? '800000' : '000000';

    for (let c = 0; c < 7; c++) {
      const val = data[r]?.[c];
      const align = c === 5 || c === 6 ? 'right' : c === 2 || c === 3 || c === 4 ? 'left' : 'center';
      const isAmount = (c === 2 || c === 3) && typeof val === 'number';
      setCell(ws, XLSX.utils.encode_cell({ r, c }), {
        v: val ?? '',
        t: isAmount ? 'n' : 's',
        ...(isAmount ? { z: '#,##0.00' } : {}),
        s: makeRowStyle(textRgb, align, c !== 6),
      });
    }
  }

  for (let c = 0; c < 7; c++) {
    const totVal = data[totalsRowIdx]?.[c];
    setCell(ws, XLSX.utils.encode_cell({ r: totalsRowIdx, c }), {
      v: totVal ?? '',
      t: typeof totVal === 'number' ? 'n' : 's',
      ...(typeof totVal === 'number' ? { z: '#,##0.00' } : {}),
      s: {
        ...FOOTER_STYLE,
        alignment: {
          horizontal: c === 5 ? 'right' : c === 2 || c === 3 || c === 4 ? 'left' : 'center',
          vertical: 'center',
          wrapText: true,
        },
      },
    });
    setCell(ws, XLSX.utils.encode_cell({ r: tafqeetRowIdx, c }), {
      v: c === 0 ? data[tafqeetRowIdx]?.[0] ?? '' : '',
      t: 's',
      s: FOOTER_STYLE,
    });
  }

  if (params.rows.length > 0) {
    const lastMovementRowIdx = firstMovementRowIdx + params.rows.length - 1;
    attachLiveSumFormula({
      sheet: ws,
      targetRef: XLSX.utils.encode_cell({ r: totalsRowIdx, c: 2 }),
      startRef: XLSX.utils.encode_cell({ r: firstMovementRowIdx, c: 2 }),
      endRef: XLSX.utils.encode_cell({ r: lastMovementRowIdx, c: 2 }),
    });
    attachLiveSumFormula({
      sheet: ws,
      targetRef: XLSX.utils.encode_cell({ r: totalsRowIdx, c: 3 }),
      startRef: XLSX.utils.encode_cell({ r: firstMovementRowIdx, c: 3 }),
      endRef: XLSX.utils.encode_cell({ r: lastMovementRowIdx, c: 3 }),
    });
  }

  const sheetName = sanitizeFileName(`دفتر_الأستاذ_${params.accountCode || 'GL'}`).slice(0, 31) || 'Ledger';
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  enableWorkbookRtl(wb);

  const fileName = `${sanitizeFileName(`دفتر_الأستاذ_${params.accountName}_${params.currencyCode}_${params.dateTo}`)}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
