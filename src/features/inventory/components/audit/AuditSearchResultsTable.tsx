/**
 * AuditSearchResultsTable — جدول نتائج البحث الموحّد لجلسات الجرد والجرد السريع.
 * يعرض: الصنف، رقم القطعة/SKU، الشركة الصانعة، المقاس، الفرع، الكمية الموجودة،
 * ويعرض سعر الشراء وسعر البيع فقط لمن يملك صلاحية purchases:read / sales:read.
 */
import type React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { formatNumberDisplay, cn } from '../../../../core/utils';
import { usePermission } from '../../../../core/hooks/usePermission';
import type { SearchResultProduct } from '../../services/productSearchService';

export type SearchHighlightMode =
  | { type: 'branch'; id?: string | undefined }
  | { type: 'warehouse'; id: string };

interface AuditSearchResultsTableProps {
  results: SearchResultProduct[] | undefined;
  highlightMode: SearchHighlightMode;
  existingProductIds?: Set<string> | undefined;
  emptyQtyLabel?: '0' | '—';
  onSelect: (product: SearchResultProduct) => void;
}

interface StockRowEntry {
  key: string;
  label: string;
  tooltip: string;
  quantity: number;
  isHighlighted: boolean;
}

const firstNonEmpty = (values: Array<string | null | undefined>, fallback: string): string => {
  for (const raw of values) {
    const trimmed = raw?.trim() ?? '';
    if (trimmed !== '') return trimmed;
  }
  return fallback;
};

const isHighlightedEntry = (
  warehouseId: string,
  branchId: string | undefined,
  mode: SearchHighlightMode
): boolean => {
  if (mode.id === undefined || mode.id === '') return false;
  return mode.type === 'warehouse' ? warehouseId === mode.id : branchId === mode.id;
};

const buildStockEntries = (
  product: SearchResultProduct,
  mode: SearchHighlightMode
): StockRowEntry[] => {
  const dist = product.warehouse_distribution ?? [];
  const entries = dist
    .map((entry, idx) => {
      const isHighlighted = isHighlightedEntry(entry.warehouse_id, entry.branch_id, mode);
      const label = firstNonEmpty(
        [entry.branch_name, entry.branch_code, entry.warehouse_name],
        'مستودع غير محدد'
      );
      const keyBase = firstNonEmpty([entry.warehouse_id, entry.branch_id, label], 'wh');
      const tooltip = firstNonEmpty([entry.warehouse_name], label);
      return {
        key: `${keyBase}-${String(idx)}`,
        label,
        tooltip,
        quantity: Number.isFinite(entry.quantity) ? entry.quantity : 0,
        isHighlighted,
      };
    })
    .filter(e => e.quantity !== 0 || e.isHighlighted);

  return entries.sort((a, b) => {
    if (a.isHighlighted !== b.isHighlighted) return a.isHighlighted ? -1 : 1;
    return b.quantity - a.quantity;
  });
};

const formatPrice = (value: number | undefined): string => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '—';
  return formatNumberDisplay(num);
};

const StockBranchBadges: React.FC<{ entries: StockRowEntry[] }> = ({ entries }) => {
  if (entries.length === 0) {
    return <span className="text-xs font-bold text-gray-400 dark:text-slate-500">—</span>;
  }
  return (
    <div className="flex flex-col items-center gap-1">
      {entries.map(entry => (
        <span
          key={entry.key}
          className={cn(
            'inline-flex max-w-full items-center truncate rounded-md border px-2 py-0.5 text-xs font-bold',
            entry.isHighlighted
              ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
              : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
          )}
          title={entry.tooltip}
        >
          {entry.label}
        </span>
      ))}
    </div>
  );
};

const quantityToneClass = (quantity: number): string => {
  if (quantity > 0) return 'text-emerald-700 dark:text-emerald-400';
  if (quantity < 0) return 'text-rose-600 dark:text-rose-400';
  return 'text-gray-400 dark:text-slate-500';
};

const StockQtyList: React.FC<{ entries: StockRowEntry[]; emptyQtyLabel: '0' | '—' }> = ({
  entries,
  emptyQtyLabel,
}) => {
  if (entries.length === 0) {
    return (
      <span className="font-mono text-sm font-black text-gray-400 dark:text-slate-500">
        {emptyQtyLabel}
      </span>
    );
  }
  return (
    <div className="flex flex-col items-center gap-1">
      {entries.map(entry => (
        <span
          key={`qty-${entry.key}`}
          className={cn('font-mono text-sm font-black sm:text-[15px]', quantityToneClass(entry.quantity))}
        >
          {formatNumberDisplay(entry.quantity)}
        </span>
      ))}
    </div>
  );
};

const TableHeader: React.FC<{ showPurchase: boolean; showSale: boolean }> = ({
  showPurchase,
  showSale,
}) => (
  <thead className="sticky top-0 z-10 bg-slate-100/95 shadow-sm backdrop-blur-sm dark:bg-slate-900/95">
    <tr className="text-xs font-black text-slate-800 dark:text-slate-100 sm:text-[13px]">
      <th className="min-w-[260px] border border-slate-200 px-3 py-2.5 dark:border-slate-700">
        الصنف
      </th>
      <th className="w-32 border border-slate-200 px-2.5 py-2.5 text-center dark:border-slate-700">
        رقم القطعة / SKU
      </th>
      <th className="w-28 border border-slate-200 px-2.5 py-2.5 text-center dark:border-slate-700">
        الشركة الصانعة
      </th>
      <th className="w-20 border border-slate-200 px-2 py-2.5 text-center dark:border-slate-700">
        المقاس
      </th>
      <th className="w-36 border border-slate-200 px-2.5 py-2.5 text-center dark:border-slate-700">
        الفرع
      </th>
      <th className="w-24 border border-slate-200 bg-emerald-50/70 px-2.5 py-2.5 text-center text-emerald-800 dark:border-slate-700 dark:bg-emerald-950/40 dark:text-emerald-300">
        الكمية الموجودة
      </th>
      {showPurchase && (
        <th className="w-28 border border-slate-200 bg-amber-50/70 px-2.5 py-2.5 text-center text-amber-800 dark:border-slate-700 dark:bg-amber-950/40 dark:text-amber-300">
          سعر الشراء
        </th>
      )}
      {showSale && (
        <th className="w-28 border border-slate-200 bg-blue-50/70 px-2.5 py-2.5 text-center text-blue-800 dark:border-slate-700 dark:bg-blue-950/40 dark:text-blue-300">
          سعر البيع
        </th>
      )}
    </tr>
  </thead>
);

const PriceCells: React.FC<{
  purchasePrice: number | undefined;
  salePrice: number | undefined;
  showPurchase: boolean;
  showSale: boolean;
}> = ({ purchasePrice, salePrice, showPurchase, showSale }) => (
  <>
    {showPurchase && (
      <td className="border border-slate-200 bg-amber-50/30 px-2.5 py-3 text-center font-mono text-xs font-black text-amber-700 dark:border-slate-700 dark:bg-amber-950/15 dark:text-amber-300 sm:text-sm">
        {formatPrice(purchasePrice)}
      </td>
    )}
    {showSale && (
      <td className="border border-slate-200 bg-blue-50/30 px-2.5 py-3 text-center font-mono text-xs font-black text-blue-700 dark:border-slate-700 dark:bg-blue-950/15 dark:text-blue-300 sm:text-sm">
        {formatPrice(salePrice)}
      </td>
    )}
  </>
);

const AuditSearchRow: React.FC<{
  product: SearchResultProduct;
  highlightMode: SearchHighlightMode;
  isAlreadyAdded: boolean;
  emptyQtyLabel: '0' | '—';
  showPurchase: boolean;
  showSale: boolean;
  onSelect: (product: SearchResultProduct) => void;
}> = ({ product, highlightMode, isAlreadyAdded, emptyQtyLabel, showPurchase, showSale, onSelect }) => {
  const entries = buildStockEntries(product, highlightMode);
  const purchasePrice = product.purchase_price ?? product.cost_price;

  return (
    <tr
      onClick={() => { onSelect(product); }}
      className={cn(
        'cursor-pointer bg-[var(--app-surface)] transition-colors hover:bg-blue-50 dark:hover:bg-slate-700/80',
        isAlreadyAdded && 'bg-emerald-50/60 dark:bg-emerald-950/30'
      )}
    >
      <td className="border border-slate-200 px-3 py-3 text-sm font-black leading-snug text-slate-900 dark:border-slate-700 dark:text-slate-50 sm:text-[15px]">
        <div className="flex flex-wrap items-center gap-2">
          <span>{firstNonEmpty([product.name_ar, product.name], '—')}</span>
          {isAlreadyAdded && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 size={12} />
              موجود بالجرد
            </span>
          )}
        </div>
      </td>
      <td className="border border-slate-200 px-2.5 py-3 text-center font-mono text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200 sm:text-sm">
        {firstNonEmpty([product.part_number, product.sku], '-')}
      </td>
      <td className="border border-slate-200 px-2.5 py-3 text-center text-xs font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200 sm:text-sm">
        {firstNonEmpty([product.brand], '-')}
      </td>
      <td className="border border-slate-200 px-2 py-3 text-center text-xs font-bold text-blue-600 dark:border-slate-700 dark:text-blue-400 sm:text-sm">
        {firstNonEmpty([product.size], '-')}
      </td>
      <td className="border border-slate-200 px-2 py-2.5 text-center dark:border-slate-700">
        <StockBranchBadges entries={entries} />
      </td>
      <td className="border border-slate-200 bg-emerald-50/30 px-2 py-2.5 text-center dark:border-slate-700 dark:bg-emerald-950/15">
        <StockQtyList entries={entries} emptyQtyLabel={emptyQtyLabel} />
      </td>
      <PriceCells
        purchasePrice={purchasePrice}
        salePrice={product.sale_price}
        showPurchase={showPurchase}
        showSale={showSale}
      />
    </tr>
  );
};

export const AuditSearchResultsTable: React.FC<AuditSearchResultsTableProps> = ({
  results,
  highlightMode,
  existingProductIds,
  emptyQtyLabel = '0',
  onSelect,
}) => {
  const { hasPermission: canViewPurchasePrice } = usePermission('purchases:read');
  const { hasPermission: canViewSalePrice } = usePermission('sales:read');

  return (
    <div className="custom-scrollbar max-h-[65vh] overflow-x-auto overflow-y-auto">
      <table className="w-full min-w-[920px] border-collapse border border-slate-200 text-right text-sm dark:border-slate-700">
        <TableHeader showPurchase={canViewPurchasePrice} showSale={canViewSalePrice} />
        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
          {results?.map(product => (
            <AuditSearchRow
              key={product.id}
              product={product}
              highlightMode={highlightMode}
              isAlreadyAdded={existingProductIds?.has(product.id) ?? false}
              emptyQtyLabel={emptyQtyLabel}
              showPurchase={canViewPurchasePrice}
              showSale={canViewSalePrice}
              onSelect={onSelect}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};
