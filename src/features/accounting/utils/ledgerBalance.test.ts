import { describe, it, expect } from 'vitest';
import {
  computeLedgerSummary,
  extractLedgerCurrencyBuckets,
  getLedgerBalanceLabel,
  isDebitNormalAccount,
  signedLedgerDelta,
} from './ledgerBalance';
import type { LedgerEntry } from '../types/index';

describe('isDebitNormalAccount', () => {
  it('asset/expense are debit-normal', () => {
    expect(isDebitNormalAccount('asset')).toBe(true);
    expect(isDebitNormalAccount('expense')).toBe(true);
  });
  it('liability/equity/revenue are credit-normal', () => {
    expect(isDebitNormalAccount('liability')).toBe(false);
    expect(isDebitNormalAccount('equity')).toBe(false);
    expect(isDebitNormalAccount('revenue')).toBe(false);
  });
  it('unknown account type falls back to debit-normal', () => {
    expect(isDebitNormalAccount()).toBe(true);
    expect(isDebitNormalAccount('weird')).toBe(true);
  });
});

describe('getLedgerBalanceLabel', () => {
  it('asset with positive balance → مدين (debit)', () => {
    expect(getLedgerBalanceLabel(500, 'asset')).toEqual({ label: 'مدين', isCredit: false });
  });
  it('asset with negative balance → دائن (credit)', () => {
    expect(getLedgerBalanceLabel(-200, 'asset')).toEqual({ label: 'دائن', isCredit: true });
  });
  it('liability with positive balance → دائن (credit) [the H2 bug case]', () => {
    expect(getLedgerBalanceLabel(300, 'liability')).toEqual({ label: 'دائن', isCredit: true });
  });
  it('liability with negative balance → مدين (debit)', () => {
    expect(getLedgerBalanceLabel(-300, 'liability')).toEqual({ label: 'مدين', isCredit: false });
  });
  it('revenue with positive balance → دائن', () => {
    expect(getLedgerBalanceLabel(100, 'revenue').label).toBe('دائن');
  });
  it('expense with positive balance → مدين', () => {
    expect(getLedgerBalanceLabel(100, 'expense').label).toBe('مدين');
  });
  it('zero balance → مدين (neutral, debit-normal)', () => {
    expect(getLedgerBalanceLabel(0, 'asset').label).toBe('مدين');
    expect(getLedgerBalanceLabel(0, 'liability').label).toBe('مدين');
  });
});

describe('signedLedgerDelta', () => {
  it('uses debit - credit for asset/expense', () => {
    expect(signedLedgerDelta(200, 50, 'asset')).toBe(150);
    expect(signedLedgerDelta(50, 200, 'expense')).toBe(-150);
  });
  it('uses credit - debit for liability/equity/revenue', () => {
    expect(signedLedgerDelta(50, 200, 'liability')).toBe(150);
    expect(signedLedgerDelta(200, 50, 'revenue')).toBe(-150);
  });
});

describe('computeLedgerSummary', () => {
  const mkEntry = (overrides: Partial<LedgerEntry>): LedgerEntry => ({
    date: '2026-12-01',
    journal_entry_id: 'je-1',
    entry_number: 101,
    description: 'حركة',
    debit_amount: 0,
    credit_amount: 0,
    balance: 0,
    foreign_balance: 0,
    currency_code: 'SAR',
    exchange_rate: 1,
    foreign_amount: 0,
    ...overrides,
  });

  it('preserves opening balance and computes credit-normal running balances when filtering by currency', () => {
    const entries: LedgerEntry[] = [
      mkEntry({
        journal_entry_id: '',
        entry_number: 0,
        description: 'رصيد افتتاحي',
        balance: 1000,
        foreign_balance: 1000,
        currency_code: 'SAR',
        accountType: 'liability',
      }),
      mkEntry({
        journal_entry_id: 'je-2',
        entry_number: 102,
        credit_amount: 500,
        balance: 1500,
        currency_code: 'SAR',
        accountType: 'liability',
      }),
      mkEntry({
        journal_entry_id: 'je-3',
        entry_number: 103,
        debit_amount: 200,
        balance: 1300,
        currency_code: 'SAR',
        accountType: 'liability',
      }),
    ];

    const summary = computeLedgerSummary({
      entries,
      accountCurrency: 'SAR',
      accountType: 'liability',
      selectedCurrency: 'SAR',
    });

    expect(summary.openingBalance).toBe(1000);
    expect(summary.totalDebit).toBe(200);
    expect(summary.totalCredit).toBe(500);
    expect(summary.closingBalance).toBe(1300);
    expect(summary.reconciles).toBe(true);
    expect(summary.rows[0]?.balance).toBe(1500);
    expect(summary.rows[1]?.balance).toBe(1300);
  });

  it('extracts currency buckets excluding opening rows and respects account nature', () => {
    const entries: LedgerEntry[] = [
      mkEntry({ journal_entry_id: '', entry_number: 0, description: 'رصيد افتتاحي', balance: 500 }),
      mkEntry({ journal_entry_id: 'je-a', entry_number: 1, credit_amount: 300, currency_code: 'SAR' }),
      mkEntry({
        journal_entry_id: 'je-b',
        entry_number: 2,
        credit_amount: 232.6,
        foreign_amount: 100000,
        currency_code: 'YER',
      }),
    ];

    const buckets = extractLedgerCurrencyBuckets(entries, 'SAR', 'liability');
    expect(buckets).toHaveLength(2);
    expect(buckets.find(b => b.code === 'SAR')?.net).toBe(300);
    expect(buckets.find(b => b.code === 'YER')?.net).toBe(100000);
  });
});
