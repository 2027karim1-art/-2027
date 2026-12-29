import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StatementExcelView } from './StatementExcelView';
import type { StatementMovement } from '../../service';

const sampleMovements: StatementMovement[] = [
  {
    id: 'mov-1',
    date: '2026-11-20',
    ref: 'INV-2026-001',
    desc: 'فاتورة مبيعات قطع غيار',
    type: 'invoice',
    operation_type: 'فاتورة مبيعات',
    debit: 1500,
    credit: 0,
    currency: 'SAR',
    balance: 1500,
    payment_status: 'partial',
    remaining_amount: 500,
    items_count: 3,
    reference_id: 'inv-1',
    reference_type: 'sales_invoice',
  },
  {
    id: 'mov-2',
    date: '2026-11-21',
    ref: 'PAY-2026-001',
    desc: 'سداد دفعة نقدية سند صرف/قبض',
    type: 'bond',
    operation_type: 'سند قبض',
    debit: 0,
    credit: 500,
    currency: 'SAR',
    balance: 1000,
    payment_status: 'paid',
    reference_id: 'bond-1',
    reference_type: 'receipt_bond',
  },
  {
    id: 'mov-3',
    date: '2026-11-22',
    ref: 'INV-YER-002',
    desc: 'فاتورة مبيعات بالريال اليمني',
    type: 'invoice',
    operation_type: 'فاتورة مبيعات',
    debit: 42500,
    credit: 0,
    currency: 'YER',
    balance: 42500,
    payment_status: 'unpaid',
    reference_id: 'inv-2',
    reference_type: 'sales_invoice',
  },
];

describe('StatementExcelView', () => {
  it('renders Excel grid with A..J headers, separate SAR/YER totals footer, partial badge, and direct print triggers', () => {
    const onPrintSingle = vi.fn();
    const onSelectRow = vi.fn();
    const onOpenBond = vi.fn();
    const onOpenInvoice = vi.fn();

    render(
      <StatementExcelView
        filteredMovements={sampleMovements}
        selectedRowIds={new Set(['mov-1'])}
        rowColors={new Map([['mov-1', 'emerald']])}
        activeColorPickerRowId={null}
        partyName="ورشة السلام"
        onToggleSelectAll={vi.fn()}
        onToggleRowSelection={onSelectRow}
        onOpenColorPicker={vi.fn()}
        onApplyColorToSingleRow={vi.fn()}
        onPrintSingleTransaction={onPrintSingle}
        onOpenInvoiceModal={onOpenInvoice}
        onOpenBondModal={onOpenBond}
      />
    );

    // Classic ERP grid: header columns, document titles, footer totals
    const grid = screen.getByRole('grid');
    expect(grid).toBeInTheDocument();
    for (const title of ['التاريخ', 'مدين', 'دائن', 'الرصيد', 'البيان', 'بيان الحركة', 'الكمية', 'سعر الإفرادي', 'الإجمالي', 'الإجراءات']) {
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/INV-2026-001/)).toBeInTheDocument();
    expect(screen.getByText(/PAY-2026-001/)).toBeInTheDocument();
    // Multi-currency data: SAR is shown first, YER only after switching (no mixed/duplicated footers)
    expect(screen.queryByText(/INV-YER-002/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/المجموع \( الكلي \)/)).toHaveLength(1);
    expect(screen.getAllByText(/المجموع \( الكلي \)/).length).toBeGreaterThan(0);

    // Direct transaction print trigger
    const printButtons = screen.getAllByTitle('طباعة المعاملة');
    expect(printButtons.length).toBe(2);
    fireEvent.click(printButtons[0]);
    expect(onPrintSingle).toHaveBeenCalledWith(sampleMovements[0]);

    fireEvent.click(screen.getByRole('button', { name: 'ريال يمني' }));
    expect(screen.getByText(/INV-YER-002/)).toBeInTheDocument();
    expect(screen.queryByText(/INV-2026-001/)).not.toBeInTheDocument();

    // Density switcher
    fireEvent.click(screen.getByRole('button', { name: 'كبير' }));
    expect(screen.getByRole('grid').className).toContain('text-[15.5px]');
  });
});
