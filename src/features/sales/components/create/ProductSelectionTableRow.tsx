import React, { useMemo } from 'react';
import { Plus, Eye as EyeIcon, ArrowRightLeft, ExternalLink } from 'lucide-react';
import type { Product } from '../../../inventory/types';
import type { ColumnConfig } from '../../hooks/useProductTableConfig';
import { BranchStockAvailabilityCell } from '../../../inventory/components/products/BranchStockAvailabilityCell';
import { summarizeProductBranchAvailability } from '../../../inventory/utils/branchStockSummary';
import { buildGoogleSearchUrl } from '../../../ai/automotiveCrossSell';
import { EntityInfoDot } from '../../../entity-inspector';

interface ProductSelectionTableRowProps {
  product: Product;
  index: number;
  visibleColumns: ColumnConfig[];
  effectiveBranchId: string | null;
  mode: 'sale' | 'purchase' | 'quotation';
  fontSizeClass: string;
  isFocused: boolean;
  isSelected?: boolean;
  onSelect: (product: Product) => void;
  onToggleSelect?: (product: Product) => void;
  onViewProduct: (product: Product) => void;
  onRequestFromBranch: (product: Product) => void;
  onRowClick: (product: Product) => void;
  onMouseEnter: () => void;
}

export const ProductSelectionTableRow: React.FC<ProductSelectionTableRowProps> = React.memo(({
  product,
  index,
  visibleColumns,
  effectiveBranchId,
  mode,
  fontSizeClass,
  isFocused,
  isSelected = false,
  onSelect,
  onToggleSelect,
  onViewProduct,
  onRequestFromBranch,
  onRowClick,
  onMouseEnter,
}) => {
  const branchAvailability = useMemo(
    () => summarizeProductBranchAvailability(product, effectiveBranchId),
    [product, effectiveBranchId]
  );
  const googleUrl = useMemo(
    () =>
      buildGoogleSearchUrl({
        name: product.name || product.name_ar,
        partNumber: product.part_number,
        brand: product.brand,
      }),
    [product.name, product.name_ar, product.part_number, product.brand]
  );
  const renderCellContent = (col: ColumnConfig) => {
    switch (col.id) {
      case 'index':
        return (
          <div className="flex items-center justify-center gap-1">
            {onToggleSelect && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => {
                  onToggleSelect(product);
                }}
                onClick={e => {
                  e.stopPropagation();
                }}
                aria-label={`تحديد ${product.name || product.name_ar}`}
                className="h-3.5 w-3.5 cursor-pointer rounded border-slate-400 text-emerald-600 accent-emerald-600 focus:ring-emerald-500"
              />
            )}
            <span className="font-mono text-xs font-extrabold text-black dark:text-slate-200">
              {index + 1}
            </span>
          </div>
        );
      case 'name':
        return (
          <div className="flex min-w-0 items-center gap-1.5">
            <EntityInfoDot
              type="product"
              id={product.id}
              label={product.name || product.name_ar}
              size="sm"
            />
            <span className="block truncate text-[15px] font-extrabold text-black dark:text-white">
              {product.name}
            </span>
          </div>
        );
      case 'part_number':
        return (
          <span
            className="block truncate font-mono text-[14px] font-extrabold text-black dark:text-slate-100"
            dir="ltr"
          >
            {product.part_number || product.alternative_numbers || '---'}
          </span>
        );
      case 'brand':
        return (
          <span className="block truncate font-extrabold text-black dark:text-slate-100">
            {product.brand || '---'}
          </span>
        );
      case 'branch': {
        return (
          <BranchStockAvailabilityCell
            product={product}
            activeBranchId={effectiveBranchId}
            compact
            maxVisiblePills={2}
          />
        );
      }
      case 'stock': {
        const qty = product.stock_quantity;
        const isLow = qty <= product.min_stock_level;
        return (
          <span
            className={`font-mono text-[14px] font-black ${
              isLow ? 'text-rose-700 dark:text-rose-400' : 'text-black dark:text-white'
            }`}
          >
            {qty}
          </span>
        );
      }
      case 'price': {
        const formatPrice = (val: number) =>
          Number.isInteger(val) ? String(val) : val.toFixed(2);
        const costPrice = Number(product.cost_price) || 0;
        const salePrice = Number(product.selling_price || product.sale_price) || 0;

        if (mode === 'purchase') {
          if (costPrice <= 0) {
            return (
              <div className="flex flex-col items-end leading-tight">
                <span
                  dir="ltr"
                  className="font-mono text-[14px] font-black text-slate-400 dark:text-slate-500"
                >
                  0
                </span>
                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  غير مسعّر
                </span>
              </div>
            );
          }

          const isAboveSale = salePrice > 0 && costPrice > salePrice + 0.01;
          return (
            <div className="flex flex-col items-end leading-tight">
              <span
                dir="ltr"
                className={`font-mono text-[15px] font-black ${
                  isAboveSale
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-violet-800 dark:text-violet-300'
                }`}
              >
                {formatPrice(costPrice)}
              </span>
              {isAboveSale && (
                <span
                  className="text-[10px] font-bold text-rose-600 dark:text-rose-400"
                  title={`سعر الشراء (${formatPrice(costPrice)}) أعلى من سعر البيع (${formatPrice(salePrice)})`}
                >
                  &gt; بيع
                </span>
              )}
            </div>
          );
        }

        if (salePrice <= 0 && costPrice > 0) {
          return (
            <span
              className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-black text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
              title={`لم يُحدد سعر بيع بعد — سعر الشراء: ${formatPrice(costPrice)}`}
            >
              غير مسعّر
            </span>
          );
        }

        const isAtOrBelowCost = salePrice > 0 && costPrice > 0 && salePrice <= costPrice;
        return (
          <div className="inline-flex items-center gap-1">
            <span
              dir="ltr"
              className={`font-mono text-[15px] font-black ${
                isAtOrBelowCost
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-800 dark:text-emerald-400'
              }`}
              title={
                isAtOrBelowCost
                  ? `تنبيه: سعر البيع (${formatPrice(salePrice)}) ${salePrice === costPrice ? 'يساوي' : 'أقل من'} سعر الشراء (${formatPrice(costPrice)})`
                  : undefined
              }
            >
              {formatPrice(salePrice)}
            </span>
            {isAtOrBelowCost && (
              <span className="rounded bg-rose-100 px-1 py-0.5 text-[10px] font-black text-rose-700 dark:bg-rose-900/50 dark:text-rose-300">
                {salePrice === costPrice ? '= شراء' : '< شراء'}
              </span>
            )}
          </div>
        );
      }
      case 'size':
        return (
          <span className="block truncate font-extrabold text-black dark:text-slate-100">
            {product.size || '---'}
          </span>
        );
      case 'specs':
        return (
          <span
            className="block truncate font-extrabold text-black dark:text-slate-100"
            title={product.specifications || ''}
          >
            {product.specifications || '---'}
          </span>
        );
      case 'actions':
        return (
          <div
            className="flex items-center justify-center gap-1 max-md:gap-1"
            onClick={e => {
              e.stopPropagation();
            }}
          >
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onSelect(product);
              }}
              className="rounded bg-emerald-100 p-1 text-emerald-700 transition-colors hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50 max-md:p-1"
              title="إضافة مباشرة بنقرة واحدة"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onRequestFromBranch(product);
              }}
              className={`rounded p-1 transition-colors max-md:p-1 ${
                branchAvailability.availableOnlyInOtherBranches
                  ? 'bg-amber-100 text-amber-700 ring-1 ring-amber-400/70 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-300'
                  : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300 dark:hover:bg-indigo-900/50'
              }`}
              title={
                branchAvailability.availableOnlyInOtherBranches
                  ? 'غير متوفر بفرعك ومتوفر بفروع أخرى — اضغط لطلب مناقلة'
                  : 'طلب القطعة من فرع آخر'
              }
            >
              <ArrowRightLeft size={12} />
            </button>
            <a
              href={googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={e => {
                e.stopPropagation();
              }}
              className="rounded bg-sky-50 p-1 text-sky-600 transition-colors hover:bg-sky-100 dark:bg-sky-900/30 dark:text-sky-300 dark:hover:bg-sky-900/50 max-md:p-1"
              title="البحث عن القطعة في جوجل"
            >
              <ExternalLink size={12} />
            </a>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onViewProduct(product);
              }}
              className="rounded bg-gray-100 p-1 text-gray-600 transition-colors hover:bg-blue-100 hover:text-blue-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 max-md:p-1"
              title="معاينة التفاصيل"
            >
              <EyeIcon size={12} />
            </button>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <tr
      data-inspect-type="product"
      data-inspect-id={product.id}
      onClick={e => {
        if ((e.ctrlKey || e.metaKey) && onToggleSelect) {
          e.preventDefault();
          onToggleSelect(product);
          return;
        }
        onRowClick(product);
      }}
      onMouseEnter={onMouseEnter}
      aria-selected={isSelected}
      title="اضغط Ctrl + نقر لتحديد عدة أصناف، أو Enter لإضافة الصنف"
      className={`group cursor-pointer outline-none transition-colors hover:bg-blue-50 dark:hover:bg-blue-900/20 ${fontSizeClass} ${
        isSelected
          ? 'bg-emerald-50 ring-1 ring-emerald-400/70 dark:bg-emerald-950/35 dark:ring-emerald-500/60'
          : isFocused
            ? 'bg-blue-100 ring-1 ring-blue-400 dark:bg-blue-900/40 dark:ring-blue-500'
            : ''
      }`}
    >
      {visibleColumns.map(col => (
        <td
          key={`${product.id}-${col.id}`}
          className={`border-l border-gray-200 px-2 py-1.5 last:border-l-0 dark:border-slate-700 ${
            col.id === 'index' || col.id === 'stock' || col.id === 'actions' ? 'text-center' : ''
          }`}
        >
          {renderCellContent(col)}
        </td>
      ))}
    </tr>
  );
});

ProductSelectionTableRow.displayName = 'ProductSelectionTableRow';
