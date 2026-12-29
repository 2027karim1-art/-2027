import { create, type StoreApi } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Product } from '../inventory/types';
import { useDiscountStore } from '../settings/taxDiscountStore';
import { convertCurrency, getDefaultExchangeOperator } from '../../core/utils/currencyUtils';
import { formatLocalDate } from '../../core/utils/dateUtils';
import { logger } from '../../core/utils/logger';
import { STORAGE_KEYS } from '../../core/constants';

export interface PurchaseInvoiceItem {
  id: string;
  productId: string;
  sku: string;
  partNumber: string;
  brand: string;
  name: string;
  quantity: number;
  costPrice: number;
  discount: number;
}

export interface SupplierRef {
  id: string;
  name: string;
}

interface PurchaseState {
  items: PurchaseInvoiceItem[];
  supplier: SupplierRef | null;
  totals: { grandTotal: number; subTotal: number; totalDiscount: number };
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  exchangeRate: number;
  warehouseId: string;
  invoiceType: 'cash' | 'credit';
  cashboxId: string;
  paidAmount: number;
  invoiceDiscount: number;
  notes: string;
  showDiscount: boolean;
  serverDraftId: string | null;
  serverDraftNumber: string | null;
  initializeItems: (count: number) => void;
  bulkLoadItems: (newItems: Array<Record<string, unknown>>) => void;
  updateItem: (index: number, field: keyof PurchaseInvoiceItem, value: string | number) => void;
  setProductForRow: (index: number, product: Product) => void;
  addItem: () => void;
  removeItem: (index: number) => void;
  mergeDuplicateItems: () => number;
  calculateTotals: () => void;
  setSupplier: (supplier: SupplierRef | null) => void;
  setMetadata: (field: string, value: string | number | null) => void;
  toggleColumn: (field: 'showDiscount') => void;
  resetCart: () => void;
  loadCartState: (cartState: Partial<PurchaseState>) => void;
}

type PurchaseStoreSet = StoreApi<PurchaseState>['setState'];
type PurchaseStoreGet = StoreApi<PurchaseState>['getState'];
type PurchaseActions = Pick<
  PurchaseState,
  | 'initializeItems'
  | 'bulkLoadItems'
  | 'updateItem'
  | 'setProductForRow'
  | 'addItem'
  | 'removeItem'
  | 'mergeDuplicateItems'
>;
type PurchaseCalculationActions = Pick<PurchaseState, 'calculateTotals'>;
type PurchaseMetadataActions = Pick<
  PurchaseState,
  'setSupplier' | 'setMetadata' | 'toggleColumn' | 'resetCart' | 'loadCartState'
>;

const readString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
const readNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
      ? Number(value)
      : fallback;
const createNewItem = (): PurchaseInvoiceItem => ({
  id: crypto.randomUUID(),
  productId: '',
  sku: '',
  partNumber: '',
  brand: '',
  name: '',
  quantity: 0,
  costPrice: 0,
  discount: 0,
});
const mapImportedItem = (item: Record<string, unknown>): PurchaseInvoiceItem => ({
  id: crypto.randomUUID(),
  productId: readString(item.matchedProductId ?? item.productId, ''),
  sku: readString(item.matchedSku ?? item.sku),
  partNumber: readString(item.partNumber),
  brand: readString(item.brand),
  name: readString(item.name),
  quantity: readNumber(item.quantity, 1),
  costPrice: readNumber(item.unitPrice ?? item.costPrice),
  discount: readNumber(item.discount, 0),
});

const updateInvoiceItem = (
  item: PurchaseInvoiceItem,
  field: keyof PurchaseInvoiceItem,
  value: string | number
): PurchaseInvoiceItem => {
  switch (field) {
    case 'productId':
      return { ...item, productId: String(value) };
    case 'sku':
      return { ...item, sku: String(value) };
    case 'partNumber':
      return { ...item, partNumber: String(value) };
    case 'brand':
      return { ...item, brand: String(value) };
    case 'name':
      return { ...item, name: String(value) };
    case 'quantity':
      return { ...item, quantity: Number(value) };
    case 'costPrice':
      return { ...item, costPrice: Number(value) };
    case 'discount':
      return { ...item, discount: Number(value) };
    case 'id':
      return { ...item, id: String(value) };
    default:
      return item;
  }
};

type PurchaseItemActions = Pick<
  PurchaseActions,
  'initializeItems' | 'bulkLoadItems' | 'updateItem' | 'mergeDuplicateItems'
>;

const createItemActions = (set: PurchaseStoreSet, get: PurchaseStoreGet): PurchaseItemActions => ({
  initializeItems: count => {
    if (get().items.length === 0) set({ items: Array.from({ length: count }, createNewItem) });
  },
  bulkLoadItems: incomingItems => {
    const formattedItems = incomingItems.map(mapImportedItem);
    const paddedItems = [...formattedItems];
    while (paddedItems.length < 6) paddedItems.push(createNewItem());
    set({ items: paddedItems });
    get().calculateTotals();
  },
  updateItem: (index, field, value) => {
    set(state => ({
      items: state.items.map((item, itemIndex) =>
        itemIndex === index ? updateInvoiceItem(item, field, value) : item
      ),
    }));
    get().calculateTotals();
  },
  mergeDuplicateItems: () => {
    const current = get().items;
    const mergedMap = new Map<string, PurchaseInvoiceItem>();
    const order: PurchaseInvoiceItem[] = [];
    let mergedCount = 0;

    for (const item of current) {
      if (!item.productId) continue;
      const existing = mergedMap.get(item.productId);
      if (existing) {
        const totalQty = (existing.quantity || 0) + (item.quantity || 0);
        const weightedCost =
          totalQty > 0
            ? Number(
                (
                  ((existing.quantity || 0) * (existing.costPrice || 0) +
                    (item.quantity || 0) * (item.costPrice || 0)) /
                  totalQty
                ).toFixed(4)
              )
            : existing.costPrice;
        existing.quantity = totalQty;
        existing.costPrice = weightedCost;
        existing.discount = Number(((existing.discount || 0) + (item.discount || 0)).toFixed(2));
        mergedCount += 1;
      } else {
        const copy = { ...item };
        mergedMap.set(item.productId, copy);
        order.push(copy);
      }
    }

    if (mergedCount === 0) return 0;

    while (order.length < 6) order.push(createNewItem());
    set({ items: order });
    get().calculateTotals();
    return mergedCount;
  },
});

const computeConvertedRowCost = (costPrice: number, currency: string, rate: number): number | null => {
  if (currency === 'SAR') return costPrice;
  try {
    return convertCurrency(costPrice, rate, 'fromBase', getDefaultExchangeOperator(currency));
  } catch {
    logger.error('store', 'PurchaseStore: Invalid exchange rate for setProductForRow', {
      rate,
      currency,
    });
    return null;
  }
};

const createProductActions = (
  set: PurchaseStoreSet,
  get: PurchaseStoreGet
): Pick<PurchaseActions, 'setProductForRow' | 'addItem' | 'removeItem'> => ({
  setProductForRow: (index, product) => {
    set(state => {
      const convertedCost = computeConvertedRowCost(
        product.cost_price,
        state.currency,
        state.exchangeRate
      );
      if (convertedCost === null) return state;
      return {
        items: state.items.map((item, itemIndex) =>
          itemIndex === index
            ? {
                ...item,
                productId: product.id,
                name: product.name,
                sku: product.sku,
                partNumber: product.part_number ?? '',
                brand: product.brand ?? '',
                costPrice: convertedCost,
                quantity: 1,
              }
            : item
        ),
      };
    });
    get().calculateTotals();
  },
  addItem: () => {
    set(state => ({ items: [...state.items, createNewItem()] }));
  },
  removeItem: index => {
    set(state => {
      const newItems = state.items.filter((_, itemIndex) => itemIndex !== index);
      return { items: newItems.length > 0 ? newItems : [createNewItem()] };
    });
    get().calculateTotals();
  },
});

const createCalculationActions = (set: PurchaseStoreSet): PurchaseCalculationActions => ({
  calculateTotals: () => {
    const { discountEnabled } = useDiscountStore.getState();
    set(state => {
      let subTotal = 0;
      let lineDiscountTotal = 0;
      state.items.forEach(item => {
        const sub = item.quantity * item.costPrice;
        const discount = discountEnabled && state.showDiscount ? Math.max(0, item.discount || 0) : 0;
        subTotal += sub;
        lineDiscountTotal += Math.min(sub, discount);
      });
      const remainingAfterLineDiscount = Math.max(0, subTotal - lineDiscountTotal);
      const effectiveInvoiceDiscount = Math.min(
        Math.max(0, state.invoiceDiscount || 0),
        remainingAfterLineDiscount
      );
      const totalDiscount = lineDiscountTotal + effectiveInvoiceDiscount;
      const rawGrandTotal = Math.max(0, subTotal - totalDiscount);
      // تقريب مالي صارم لمنع كسور الفاصلة العائمة
      const grandTotal = Math.round(rawGrandTotal * 100) / 100;
      const roundedSubTotal = Math.round(subTotal * 100) / 100;
      const roundedDiscount = Math.round(totalDiscount * 100) / 100;
      return { totals: { grandTotal, subTotal: roundedSubTotal, totalDiscount: roundedDiscount } };
    });
  },
});

/**
 * Distributes an invoice-level purchase discount proportionally across valid items
 * so that SUM(item.discount) matches (lineDiscounts + invoiceDiscount) to the exact cent.
 */
export const distributePurchaseInvoiceDiscount = (
  items: PurchaseInvoiceItem[],
  invoiceDiscount: number,
  includeLineDiscounts: boolean
): Array<PurchaseInvoiceItem & { effectiveDiscount: number }> => {
  const baseRows = items.map(item => {
    const gross = Math.max(0, (item.quantity || 0) * (item.costPrice || 0));
    const lineDisc = includeLineDiscounts ? Math.min(gross, Math.max(0, item.discount || 0)) : 0;
    const netBeforeInv = Math.max(0, gross - lineDisc);
    return { item, lineDisc, netBeforeInv };
  });

  const totalNet = baseRows.reduce((sum, r) => sum + r.netBeforeInv, 0);
  const clampedInvDiscount = Math.min(Math.max(0, Number(invoiceDiscount) || 0), totalNet);

  if (clampedInvDiscount <= 0 || totalNet <= 0) {
    return baseRows.map(r => ({
      ...r.item,
      effectiveDiscount: Math.round(r.lineDisc * 100) / 100,
    }));
  }

  let allocated = 0;
  const lastPositiveIdx = baseRows.reduce(
    (last, r, idx) => (r.netBeforeInv > 0 ? idx : last),
    -1
  );

  return baseRows.map((r, idx) => {
    if (r.netBeforeInv <= 0) {
      return { ...r.item, effectiveDiscount: Math.round(r.lineDisc * 100) / 100 };
    }
    let extra = 0;
    if (idx === lastPositiveIdx) {
      extra = Math.round((clampedInvDiscount - allocated) * 100) / 100;
    } else {
      extra = Math.round(((r.netBeforeInv / totalNet) * clampedInvDiscount) * 100) / 100;
      allocated = Math.round((allocated + extra) * 100) / 100;
    }
    const effectiveDiscount = Math.round((r.lineDisc + Math.max(0, extra)) * 100) / 100;
    return { ...r.item, effectiveDiscount };
  });
};

const STRING_METADATA_FIELDS = new Set([
  'invoiceNumber',
  'issueDate',
  'warehouseId',
  'invoiceType',
  'cashboxId',
  'notes',
]);

const buildMetadataPatch = (
  field: string,
  value: unknown,
  currentCurrency: string
): Partial<PurchaseState> | null => {
  if (field === 'currency') {
    const newCurrency = String(value);
    return newCurrency === 'SAR'
      ? { currency: 'SAR', exchangeRate: 1 }
      : { currency: newCurrency };
  }
  if (STRING_METADATA_FIELDS.has(field)) {
    return { [field]: String(value) };
  }
  if (field === 'exchangeRate') {
    return { exchangeRate: currentCurrency === 'SAR' ? 1 : Number(value) };
  }
  if (field === 'paidAmount') {
    return { paidAmount: Math.max(0, readNumber(value)) };
  }
  if (field === 'invoiceDiscount') {
    return { invoiceDiscount: Math.max(0, readNumber(value)) };
  }
  if (field === 'serverDraftId') {
    return { serverDraftId: typeof value === 'string' && value !== '' ? value : null };
  }
  if (field === 'serverDraftNumber') {
    return { serverDraftNumber: typeof value === 'string' && value !== '' ? value : null };
  }
  return null;
};

const createMetadataActions = (
  set: PurchaseStoreSet,
  get: PurchaseStoreGet
): PurchaseMetadataActions => ({
  setSupplier: supplier => {
    set({ supplier });
  },
  setMetadata: (field, value) => {
    const patch = buildMetadataPatch(field, value, get().currency);
    if (patch !== null) {
      set(patch);
      if (field === 'invoiceDiscount') {
        get().calculateTotals();
      }
    }
  },
  toggleColumn: _field => {
    set(state => ({ showDiscount: !state.showDiscount }));
    get().calculateTotals();
  },
  resetCart: () => {
    set({
      items: Array.from({ length: 6 }, createNewItem),
      supplier: null,
      totals: { grandTotal: 0, subTotal: 0, totalDiscount: 0 },
      currency: 'SAR',
      exchangeRate: 1,
      warehouseId: '',
      invoiceType: 'cash',
      cashboxId: '',
      paidAmount: 0,
      invoiceDiscount: 0,
      notes: '',
      showDiscount: false,
      invoiceNumber: '',
      issueDate: formatLocalDate(),
      serverDraftId: null,
      serverDraftNumber: null,
    });
  },
  loadCartState: cartState => {
    set(state => ({ ...state, ...cartState }));
    get().calculateTotals();
  },
});

export const usePurchaseStore = create<PurchaseState>()(
  persist(
    (set, get) => ({
      items: [],
      supplier: null,
      totals: { grandTotal: 0, subTotal: 0, totalDiscount: 0 },
      invoiceNumber: '',
      issueDate: formatLocalDate(),
      currency: 'SAR',
      exchangeRate: 1,
      warehouseId: '',
      invoiceType: 'cash',
      cashboxId: '',
      paidAmount: 0,
      invoiceDiscount: 0,
      notes: '',
      showDiscount: false,
      serverDraftId: null,
      serverDraftNumber: null,
      ...createItemActions(set, get),
      ...createProductActions(set, get),
      ...createCalculationActions(set),
      ...createMetadataActions(set, get),
    }),
    {
      name: STORAGE_KEYS.PURCHASES_DRAFT,
      partialize: state => ({
        items: state.items,
        supplier: state.supplier,
        totals: state.totals,
        invoiceNumber: state.invoiceNumber,
        issueDate: state.issueDate,
        currency: state.currency,
        exchangeRate: state.exchangeRate,
        paidAmount: state.paidAmount,
        invoiceDiscount: state.invoiceDiscount,
        invoiceType: state.invoiceType,
        cashboxId: state.cashboxId,
        warehouseId: state.warehouseId,
        notes: state.notes,
        showDiscount: state.showDiscount,
        serverDraftId: state.serverDraftId,
        serverDraftNumber: state.serverDraftNumber,
      }),
      onRehydrateStorage: () => state => {
        if (state?.currency === 'SAR') {
          state.exchangeRate = 1;
        }
      },
    }
  )
);

// إعادة حساب إجماليات المشتريات تلقائياً عند تفعيل/تعطيل الخصم من الإعدادات
// مطابق لآلية sales/store.ts لضمان تناسق السلوك بين النظامين
useDiscountStore.subscribe((state, prevState) => {
  if (state.discountEnabled !== prevState.discountEnabled) {
    usePurchaseStore.getState().calculateTotals();
  }
});
