import React, { useMemo } from 'react';
import { Landmark, Plus, X, Tag, Calendar, FileText, ShieldAlert } from 'lucide-react';
import type { UseFormRegister } from 'react-hook-form';
import type { ExpenseCategory, ExpenseFormData } from '../../../types';
import Button from '../../../../../ui/base/Button';
import Input from '../../../../../ui/base/Input';

interface ExpenseCategorySectionProps {
  register: UseFormRegister<ExpenseFormData>;
  categories: ExpenseCategory[];
  selectedCategoryId?: string;
  newCatMode: boolean;
  setNewCatMode: (v: boolean) => void;
  newCatName: string;
  setNewCatName: (v: string) => void;
  newCatGroup: 'operating' | 'rent';
  setNewCatGroup: (v: 'operating' | 'rent') => void;
  handleAddCategory: () => void;
  isAddingCategory: boolean;
}

const GROUP_ORDER = ['rent', 'payroll', 'operating', 'freight', 'owner_draw'] as const;
const GROUP_LABELS: Record<string, string> = {
  rent: 'إيجارات الفرع (المؤجرون)',
  payroll: 'رواتب وأجور العمال',
  operating: 'المصاريف التشغيلية للمحل',
  freight: 'نقل وشحن البضائع',
  owner_draw: 'مسحوبات مالك الشركة (حقوق ملكية)',
};

export const ExpenseCategorySection: React.FC<ExpenseCategorySectionProps> = ({
  register,
  categories,
  selectedCategoryId,
  newCatMode,
  setNewCatMode,
  newCatName,
  setNewCatName,
  newCatGroup,
  setNewCatGroup,
  handleAddCategory,
  isAddingCategory,
}) => {
  const groupedCategories = useMemo(() => {
    const safeList = Array.isArray(categories) ? categories : [];
    const groups: Record<string, ExpenseCategory[]> = {};
    for (const cat of safeList) {
      const grp = cat.category_group || 'operating';
      if (!groups[grp]) groups[grp] = [];
      groups[grp].push(cat);
    }
    return groups;
  }, [categories]);

  const selectedCategory = useMemo(
    () => (Array.isArray(categories) ? categories.find(c => c.id === selectedCategoryId) : undefined),
    [categories, selectedCategoryId]
  );

  return (
    <div className="space-y-4 border-b bg-gray-50/30 p-5 dark:border-slate-800 dark:bg-slate-950/30">
      <div className="space-y-2">
        <label className="px-1 text-[10px] font-bold uppercase tracking-widest text-gray-400">
          تصنيف المصروف
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <select
              {...register('category_id', { required: true })}
              className="w-full appearance-none rounded-xl border border-gray-200 bg-white px-10 py-3 text-sm font-bold outline-none dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">-- اختر التصنيف المناسب --</option>
              {GROUP_ORDER.map(groupKey => {
                const items = groupedCategories[groupKey];
                if (!items || items.length === 0) return null;
                return (
                  <optgroup key={groupKey} label={GROUP_LABELS[groupKey] || groupKey}>
                    {items.map(cat => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                        {cat.default_amount && cat.default_currency
                          ? ` (${Number(cat.default_amount).toLocaleString('en-US')} ${cat.default_currency})`
                          : ''}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
            <Landmark
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400"
              size={16}
            />
          </div>
          <button
            type="button"
            title="إضافة تصنيف أو مؤجر إيجار جديد لهذا الفرع"
            onClick={() => {
              setNewCatMode(true);
            }}
            className="flex h-12 w-12 items-center justify-center rounded-xl border bg-gray-100 text-gray-400 transition-colors hover:bg-blue-50 hover:text-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
          >
            <Plus size={16} />
          </button>
        </div>

        {selectedCategory?.category_group === 'owner_draw' && (
          <div className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-[11px] font-bold text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-300">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" />
            <span>
              مسحوبات مالك (حقوق ملكية): سيتم ترحيلها على حساب جاري المالك ولن تُحتسب ضمن المصاريف التشغيلية أو تؤثر على صافي أرباح الفرع.
            </span>
          </div>
        )}

        {newCatMode && (
          <div className="animate-in fade-in space-y-2 rounded-xl border border-blue-100 bg-blue-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNewCatGroup('rent')}
                className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                  newCatGroup === 'rent'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-gray-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                إيجار / مؤجر خاص بهذا الفرع
              </button>
              <button
                type="button"
                onClick={() => setNewCatGroup('operating')}
                className={`flex-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                  newCatGroup === 'operating'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-gray-600 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                مصروف تشغيلي عام
              </button>
            </div>
            <div className="flex gap-2">
              <input
                autoFocus
                value={newCatName}
                onChange={e => {
                  setNewCatName(e.target.value);
                }}
                placeholder={
                  newCatGroup === 'rent'
                    ? 'مثال: إيجار محل فرع محمد — اسم المؤجر'
                    : 'اسم التصنيف الجديد...'
                }
                className="flex-1 rounded-lg border-none bg-white px-3 py-1.5 text-sm font-bold outline-none dark:bg-slate-700"
              />
              <Button
                type="button"
                onClick={handleAddCategory}
                isLoading={isAddingCategory}
                size="sm"
                className="px-4"
              >
                حفظ
              </Button>
              <button
                type="button"
                onClick={() => {
                  setNewCatMode(false);
                }}
                className="p-2 text-gray-400 hover:text-rose-500"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      <Input
        label="بيان المصروف"
        placeholder="مثال: إيجار المحل / أجور نقل بضاعة / عمولة حوالة..."
        {...register('description', { required: true })}
        icon={<Tag className="text-blue-500" />}
      />

      <div className="grid grid-cols-2 gap-4">
        <Input
          label="تاريخ الصرف"
          type="date"
          {...register('expense_date', { required: true })}
          dir="ltr"
          icon={<Calendar className="text-emerald-500" />}
        />
        <Input
          label="رقم السند المرجعي"
          {...register('voucher_number')}
          dir="ltr"
          icon={<FileText className="text-amber-500" />}
        />
      </div>
    </div>
  );
};
