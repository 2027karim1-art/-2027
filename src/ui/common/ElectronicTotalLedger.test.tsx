import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ElectronicTotalLedger } from './ElectronicTotalLedger';

afterEach(cleanup);

describe('ElectronicTotalLedger', () => {
  it('renders net total and electronic previous -> delta -> after progression', () => {
    render(
      <ElectronicTotalLedger
        title="صافي الفاتورة الحالية"
        totalAmount={300}
        currency="SAR"
        modeLabel="آجل"
        tone="credit"
        balanceSnapshot={{
          previousAmount: 500,
          previousCurrency: 'SAR',
          previousStatus: 'debt',
          deltaAmount: 200,
          documentCurrency: 'SAR',
          afterAmount: 700,
          afterStatus: 'debt',
          afterLabel: 'الرصيد بعد الفاتورة',
          partyName: 'مؤسسة الأمل',
        }}
      />
    );

    expect(screen.getByTestId('electronic-ledger-total')).toHaveTextContent('300.00');
    expect(screen.getByTestId('electronic-ledger-prev')).toHaveTextContent('500.00');
    expect(screen.getByTestId('electronic-ledger-after')).toHaveTextContent('700.00');
    expect(screen.getByText('مؤسسة الأمل')).toBeInTheDocument();
    expect(screen.getByText('الرصيد بعد الفاتورة')).toBeInTheDocument();
  });

  it('shows base currency equivalent for foreign currency invoices', () => {
    render(
      <ElectronicTotalLedger
        title="صافي الفاتورة الحالية"
        totalAmount={43000}
        currency="YER"
        baseEquivalent={100}
        exchangeRate={430}
      />
    );

    expect(screen.getByText(/المعادل:/)).toBeInTheDocument();
    expect(screen.getByText(/صرف 430/)).toBeInTheDocument();
    expect(screen.queryByTestId('electronic-ledger-balances')).not.toBeInTheDocument();
  });

  it('shows loading state while fetching live balance', () => {
    render(
      <ElectronicTotalLedger
        title="إجمالي فاتورة المشتريات"
        totalAmount={150}
        currency="SAR"
        balanceSnapshot={{
          previousAmount: 0,
          previousCurrency: 'SAR',
          previousStatus: 'settled',
          deltaAmount: 0,
          documentCurrency: 'SAR',
          afterAmount: 0,
          afterStatus: 'settled',
          isLoading: true,
        }}
      />
    );

    expect(screen.getByText(/جاري احتساب الرصيد السابق والجديد/)).toBeInTheDocument();
  });
});
