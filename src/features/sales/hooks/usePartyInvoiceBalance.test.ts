import { describe, expect, it } from 'vitest';
import { computeProjectedPartyBalance } from './usePartyInvoiceBalance';

describe('computeProjectedPartyBalance', () => {
  it('increases canonical balance for credit sales and subtracts partial payment', () => {
    const res = computeProjectedPartyBalance({
      mode: 'sale',
      baseBalanceSar: 500,
      balancesByCurrency: [{ currency_code: 'SAR', balance: 500 }],
      invoiceCurrency: 'SAR',
      invoiceType: 'credit',
      totalAmount: 300,
      paidAmount: 100,
    });

    expect(res.previousAmount).toBe(500);
    expect(res.status).toBe('debt');
    expect(res.deltaAmount).toBe(200);
    expect(res.afterAmount).toBe(700);
    expect(res.afterStatus).toBe('debt');
    expect(res.isApprox).toBe(false);
  });

  it('keeps balance unchanged for cash sales', () => {
    const res = computeProjectedPartyBalance({
      mode: 'sale',
      baseBalanceSar: 500,
      balancesByCurrency: [{ currency_code: 'SAR', balance: 500 }],
      invoiceCurrency: 'SAR',
      invoiceType: 'cash',
      totalAmount: 300,
      paidAmount: 0,
    });

    expect(res.deltaAmount).toBe(0);
    expect(res.deltaLabel).toBe('نقدي (مسدد)');
    expect(res.afterAmount).toBe(500);
  });

  it('decreases canonical balance (more owed to supplier) for credit purchases', () => {
    const res = computeProjectedPartyBalance({
      mode: 'purchase',
      baseBalanceSar: -1000,
      balancesByCurrency: [{ currency_code: 'SAR', balance: -1000 }],
      invoiceCurrency: 'SAR',
      invoiceType: 'credit',
      totalAmount: 600,
      paidAmount: 200,
    });

    expect(res.status).toBe('credit');
    expect(res.deltaAmount).toBe(-400);
    expect(res.afterAmount).toBe(-1400);
    expect(res.afterStatus).toBe('credit');
  });

  it('uses convertedEquivalent and marks approx when currency differs', () => {
    const res = computeProjectedPartyBalance({
      mode: 'sale',
      baseBalanceSar: 100,
      balancesByCurrency: [{ currency_code: 'SAR', balance: 100 }],
      invoiceCurrency: 'YER',
      exchangeRate: 430,
      invoiceType: 'credit',
      totalAmount: 5000,
      paidAmount: 0,
    });

    expect(res.previousCurrency).toBe('SAR');
    expect(res.previousAmount).toBe(100);
    expect(res.isApprox).toBe(true);
    expect(res.afterAmount).toBe(48000);
    expect(res.afterStatus).toBe('debt');
  });
});
