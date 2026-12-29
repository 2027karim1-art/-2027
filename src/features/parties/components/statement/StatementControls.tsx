import type React from 'react';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { Party, PartyType } from '../../types';
import type { StatementMovement } from '../../service';
import type { StatementPartyScope } from '../../hooks/useStatementController';
import Button from '../../../../ui/base/Button';
import {
  Share2,
  FileDown,
  FileText,
  Printer,
  Maximize2,
  Minimize2,
  Users,
  Truck,
  Layers,
  ChevronDown,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { cn } from '../../../../core/utils';
import { PdfCaptureHost } from '../../../../core/components/PdfCaptureHost';
import { StatementPrintSheet } from './StatementPrintSheet';
import { StatementDateRangeControls } from './StatementDateRangeControls';
import { useStatementExport } from './useStatementExport';
import { useCompany } from '../../../settings/hooks';
import { SmartPartySelect } from '../SmartPartySelect';
const StatementWhatsAppModal = lazy(() =>
  import('./StatementWhatsAppModal').then(m => ({ default: m.StatementWhatsAppModal }))
);

interface StatementControlsProps {
  partyType: PartyType;
  partyScope?: StatementPartyScope;
  onPartyScopeChange?: (scope: StatementPartyScope) => void;
  effectivePartyType?: 'customer' | 'supplier';
  parties?: Party[];
  selectedPartyId: string;
  onSelectPartyId: (id: string) => void;
  selectedCurrency?: string;
  startDate: string;
  onStartDateChange: (val: string) => void;
  endDate: string;
  onEndDateChange: (val: string) => void;
  /** Chronological (oldest -> newest) movements for accurate running-balance calculation in Excel/PDF/WhatsApp. */
  statement?: StatementMovement[];
  companyNameAr: string;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

const SCOPE_OPTIONS: ReadonlyArray<{
  id: StatementPartyScope;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'الكل',
    icon: Layers,
    activeClass: 'bg-slate-900 text-white shadow-sm dark:bg-blue-600',
  },
  {
    id: 'customer',
    label: 'العملاء',
    icon: Users,
    activeClass: 'bg-emerald-600 text-white shadow-sm',
  },
  {
    id: 'supplier',
    label: 'الموردون',
    icon: Truck,
    activeClass: 'bg-blue-600 text-white shadow-sm',
  },
];

export const StatementControls: React.FC<StatementControlsProps> = ({
  partyType,
  partyScope = partyType === 'supplier' ? 'supplier' : partyType === 'customer' ? 'customer' : 'all',
  onPartyScopeChange,
  effectivePartyType,
  parties,
  selectedPartyId,
  onSelectPartyId,
  selectedCurrency = 'ALL',
  startDate,
  onStartDateChange,
  endDate,
  onEndDateChange,
  statement,
  companyNameAr,
  isFullscreen = false,
  onToggleFullscreen,
}) => {
  const controlsRef = useRef<HTMLDivElement>(null);
  const [isMobileControlsOpen, setIsMobileControlsOpen] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const { data: settingsCompany } = useCompany();

  useEffect(() => {
    if (!isMobileControlsOpen) return;
    const onOutside = (e: MouseEvent): void => {
      if (controlsRef.current && !controlsRef.current.contains(e.target as Node)) {
        setIsMobileControlsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setIsMobileControlsOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [isMobileControlsOpen]);

  const selectedParty = parties?.find(p => p.id === selectedPartyId);
  const chronologicalStatement = useMemo(() => {
    const raw = statement ?? [];
    if (!selectedCurrency || selectedCurrency === 'ALL') return raw;
    const target = selectedCurrency.toUpperCase().trim();
    return raw.filter(m => (m.currency || 'SAR').toUpperCase().trim() === target);
  }, [statement, selectedCurrency]);
  const exportPartyType: 'customer' | 'supplier' =
    effectivePartyType ??
    (selectedParty?.type === 'supplier' || partyType === 'supplier' ? 'supplier' : 'customer');
  const selectPartyType: PartyType = partyType === 'employee' ? 'employee' : partyScope;

  const {
    isExporting,
    isExportingPdf,
    pdfRenderTarget,
    pdfCaptureRef,
    handleShareExcel,
    handleExportExcel,
    handleExportPdf,
  } = useStatementExport({
    selectedPartyId,
    selectedParty,
    exportPartyType,
    chronologicalStatement,
    hasStatement: Boolean(statement),
    companyNameAr,
    startDate,
    endDate,
    onRequireWhatsAppModal: () => setIsWhatsAppModalOpen(true),
  });

  const handleWhatsAppShare = (): void => {
    if (selectedPartyId === '' || !statement || !selectedParty) return;
    setIsWhatsAppModalOpen(true);
  };

  const hasDateFilter = Boolean(startDate || endDate);

  return (
    <div
      ref={controlsRef}
      className="no-print relative z-30 shrink-0 rounded border border-[#A9A9A9] bg-[#F5F5F5] px-2 py-1 shadow-2xs dark:border-slate-700 dark:bg-slate-900"
    >
      {/* Mobile Compact Summary Toggle Bar */}
      <div className="flex items-center justify-between gap-1.5 md:hidden">
        <button
          type="button"
          onClick={() => {
            setIsMobileControlsOpen(prev => !prev);
          }}
          aria-expanded={isMobileControlsOpen}
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-bold transition-all active:scale-95',
            isMobileControlsOpen
              ? 'border-[#000080] bg-[#B4D4E9] text-[#000080]'
              : 'border-[#A9A9A9] bg-white text-[#000080] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
          )}
        >
          <SlidersHorizontal size={12} />
          <span>بحث وفترة</span>
          {hasDateFilter && <span className="h-2 w-2 rounded-full bg-amber-500" />}
          <ChevronDown
            size={12}
            className={cn('transition-transform', isMobileControlsOpen && 'rotate-180')}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            setIsMobileControlsOpen(prev => !prev);
          }}
          className="flex min-w-0 flex-1 items-center justify-end gap-1 text-[10px] font-bold"
        >
          <span
            className={cn(
              'truncate rounded border px-1.5 py-0.5',
              selectedParty?.name
                ? 'border-[#A9A9A9] bg-white text-[#000080] dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200'
                : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
            )}
          >
            {selectedParty?.name || 'اختر حساباً'}
          </span>
        </button>
      </div>

      <div
        className={cn(
          'flex-nowrap items-center gap-1.5 md:flex',
          isMobileControlsOpen
            ? 'max-md:absolute max-md:left-0 max-md:right-0 max-md:top-full max-md:z-40 max-md:mt-1 max-md:flex max-md:flex-wrap max-md:rounded-xl max-md:border max-md:border-blue-500/70 max-md:bg-[var(--app-surface)] max-md:p-2 max-md:shadow-2xl'
            : 'hidden'
        )}
      >
        {/* Mobile close header */}
        <div className="flex w-full items-center justify-between border-b border-[var(--app-border)] pb-1 md:hidden">
          <span className="text-[11px] font-black text-[var(--app-text)]">
            البحث والفترة والتصدير
          </span>
          <button
            type="button"
            onClick={() => {
              setIsMobileControlsOpen(false);
            }}
            className="inline-flex items-center gap-0.5 rounded bg-[var(--app-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--app-text-secondary)]"
          >
            <X size={11} />
            إغلاق
          </button>
        </div>

        {/* 1. Unified Party Scope Switcher (compact, always 1 line) */}
        {partyType !== 'employee' && onPartyScopeChange && (
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[#A9A9A9] bg-white p-0.5 dark:border-slate-700/80 dark:bg-slate-900/70">
            {SCOPE_OPTIONS.map(opt => {
              const Icon = opt.icon;
              const active = partyScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onPartyScopeChange(opt.id)}
                  className={cn(
                    'inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-[11px] font-bold transition-colors',
                    active
                      ? 'bg-[#B4D4E9] text-[#000080] dark:bg-blue-600 dark:text-white'
                      : 'text-slate-700 hover:bg-[#F5F5F5] dark:text-slate-300 dark:hover:bg-slate-800'
                  )}
                >
                  <Icon size={11} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 2. Unified Smart Search Box */}
        <div className="min-w-[180px] flex-1 max-md:w-full">
          <SmartPartySelect
            partyType={selectPartyType}
            selectedPartyId={selectedPartyId}
            onSelectPartyId={onSelectPartyId}
            placeholder={
              selectPartyType === 'all'
                ? 'ابحث عن عميل أو مورد...'
                : selectPartyType === 'supplier'
                  ? 'ابحث عن مورد...'
                  : 'ابحث عن عميل...'
            }
            {...(parties ? { parties } : {})}
          />
        </div>

        {/* 3. Ultra-Compact Date Range Group */}
        <div className="shrink-0 max-md:w-full">
          <StatementDateRangeControls
            startDate={startDate}
            endDate={endDate}
            hasDateFilter={hasDateFilter}
            onStartDateChange={onStartDateChange}
            onEndDateChange={onEndDateChange}
          />
        </div>

        {/* 4. Compact Action Buttons */}
        <div className="flex shrink-0 items-center gap-1 max-md:w-full max-md:flex-wrap max-md:justify-end">
          {selectedPartyId && selectedParty && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={handleWhatsAppShare}
                className="gap-1.5 rounded-xl border-emerald-200 bg-emerald-50/50 px-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100/80 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300 sm:text-xs"
                title="إرسال كشف الحساب عبر واتساب (مع الهيدر الرسمي)"
              >
                <Share2 size={13} />
                واتساب
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleShareExcel}
                className="gap-1.5 rounded-xl border-blue-200 bg-blue-50/40 px-2.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100/70 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-300 sm:text-xs"
                disabled={isExporting}
              >
                <FileDown size={13} />
                مشاركة
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  void handleExportPdf();
                }}
                isLoading={isExportingPdf}
                className="rounded-xl bg-blue-600 px-2.5 text-[11px] font-bold text-white shadow-sm hover:bg-blue-700 sm:text-xs"
                leftIcon={<FileText size={13} />}
                title="تنزيل كشف حساب PDF ملون (يفصل SAR و YER في ملفين منفصلين تلقائياً)"
              >
                PDF
              </Button>
              <Button
                size="sm"
                onClick={handleExportExcel}
                isLoading={isExporting}
                className="rounded-xl bg-emerald-600 px-2.5 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700 sm:text-xs"
                leftIcon={<FileDown size={13} />}
              >
                Excel
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  window.print();
                }}
                leftIcon={<Printer size={13} />}
                className="rounded-xl px-2.5 text-[11px] font-bold shadow-sm sm:text-xs"
              >
                طباعة
              </Button>
            </>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className={cn(
                'inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-all sm:text-xs',
                isFullscreen
                  ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              )}
              title={isFullscreen ? 'إنهاء وضع ملء الشاشة (Esc)' : 'تكبير كشف الحساب لملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span className="hidden sm:inline">{isFullscreen ? 'تصغير' : 'ملء الشاشة'}</span>
            </button>
          )}
        </div>
      </div>

      {selectedParty && isWhatsAppModalOpen && (
        <Suspense fallback={null}>
          <StatementWhatsAppModal
            isOpen={isWhatsAppModalOpen}
            onClose={() => setIsWhatsAppModalOpen(false)}
            party={selectedParty}
            partyType={exportPartyType}
            movements={chronologicalStatement}
            startDate={startDate}
            endDate={endDate}
            company={{
              name_ar: companyNameAr,
              address: settingsCompany?.address || '',
              phone: settingsCompany?.phone || '',
              tax_number: settingsCompany?.tax_number || '',
              logo_url: settingsCompany?.logo_url || '',
              bank_name:
                (settingsCompany as { bank_name?: string } | null | undefined)?.bank_name || '',
              bank_account_iban:
                (settingsCompany as { bank_account_iban?: string } | null | undefined)
                  ?.bank_account_iban || '',
            }}
            companyNameAr={companyNameAr}
          />
        </Suspense>
      )}

      {selectedParty && isExportingPdf && (
        <PdfCaptureHost innerRef={pdfCaptureRef}>
          <StatementPrintSheet
            forPdf
            currency={pdfRenderTarget?.currency ?? 'ALL'}
            company={{
              nameAr: companyNameAr,
              nameEn: '',
              address: settingsCompany?.address || '',
              phone: settingsCompany?.phone || '',
              taxNumber: settingsCompany?.tax_number || '',
              specialization: '',
              headerText: '',
              logoUrl: settingsCompany?.logo_url || undefined,
            }}
            partyType={exportPartyType}
            partyName={selectedParty.name}
            partyPhone={selectedParty.phone || undefined}
            movements={pdfRenderTarget?.movements ?? chronologicalStatement}
            printSubtitle={
              pdfRenderTarget && pdfRenderTarget.currency !== 'ALL'
                ? `كشف حساب ${pdfRenderTarget.currency === 'SAR' ? 'الريال السعودي (SAR)' : pdfRenderTarget.currency === 'YER' ? 'الريال اليمني (YER)' : pdfRenderTarget.currency}`
                : undefined
            }
          />
        </PdfCaptureHost>
      )}
    </div>
  );
};
