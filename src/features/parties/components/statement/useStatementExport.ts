import { useMemo, useRef, useState } from 'react';
import type { Party } from '../../types';
import { type StatementMovement, partiesService } from '../../service';
import { logger } from '../../../../core/utils/logger';
import {
  isMobileShareDevice,
  normalizeWhatsAppPhone,
  shareExcelViaWhatsApp,
  shareMultipleFilesViaWhatsApp,
} from '../../../../core/utils/shareUtils';
import { buildWarmStatementGreeting } from '../../../../core/utils/whatsappGreeting';
import {
  buildCurrencyStatementFileName,
  splitStatementEntriesByCurrency,
} from '../../utils/statementCurrencySplit';
import { generatePDFBlob } from '../../../../core/utils/pdfExporter';
import { useAuthStore } from '../../../auth/store';
import { useFeedbackStore } from '../../../feedback/store';

interface UseStatementExportOptions {
  selectedPartyId: string;
  selectedParty: Party | undefined;
  exportPartyType: 'customer' | 'supplier';
  chronologicalStatement: StatementMovement[];
  hasStatement: boolean;
  companyNameAr: string;
  startDate: string;
  endDate: string;
  onRequireWhatsAppModal: () => void;
}

export function useStatementExport({
  selectedPartyId,
  selectedParty,
  exportPartyType,
  chronologicalStatement,
  hasStatement,
  companyNameAr,
  startDate,
  endDate,
  onRequireWhatsAppModal,
}: UseStatementExportOptions) {
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfRenderTarget, setPdfRenderTarget] = useState<{
    currency: string;
    movements: StatementMovement[];
  } | null>(null);
  const pdfCaptureRef = useRef<HTMLDivElement>(null);
  const user = useAuthStore(state => state.user);
  const { showToast } = useFeedbackStore();

  const currencySplit = useMemo(
    () => splitStatementEntriesByCurrency(chronologicalStatement, exportPartyType),
    [chronologicalStatement, exportPartyType]
  );

  // تحويل StatementMovement[] → StatementEntry[] (يضمن balance إلزامياً و currency و is_opening) لتمريره للمصدِّرات.
  const statementEntries = useMemo(
    () =>
      chronologicalStatement.map(r => ({
        date: r.date,
        operation_type: r.operation_type ?? '',
        reference_no: r.ref,
        desc: r.desc,
        debit: r.debit || 0,
        credit: r.credit || 0,
        balance: r.balance ?? 0,
        payment_status: r.payment_status,
        currency: r.currency || 'SAR',
        ...(r.is_bf === 1 || r.type === 'opening_balance' || r.type === 'brought_forward'
          ? { is_opening: true }
          : {}),
      })),
    [chronologicalStatement]
  );

  const handleShareExcel = async () => {
    if (!selectedPartyId || !hasStatement || !user?.company_id || !selectedParty) return;
    const targetPhone = normalizeWhatsAppPhone(selectedParty.phone, selectedParty.name);
    if (targetPhone.length < 9) {
      onRequireWhatsAppModal();
      return;
    }

    const preOpenedWindow = !isMobileShareDevice() ? window.open('about:blank', '_blank') : null;
    setIsExporting(true);
    try {
      const companyDetails = await partiesService.getCompanyDetails(user.company_id);
      const companyObj = {
        ...companyDetails,
        address: companyDetails.address || '',
        phone: companyDetails.phone || '',
        tax_number: companyDetails.tax_number || '',
        logo_url: companyDetails.logo_url || '',
      };

      const { generateStatementExcelBlob } = await import('../../utils/statementExcelExporter');
      const isDual = currencySplit.isDualOrMultiCurrency;
      const groups = currencySplit.groups;
      const greetingText = buildWarmStatementGreeting({
        partyName: selectedParty.name,
        partyType: exportPartyType,
        companyName: companyNameAr,
        dateRangeText: startDate && endDate ? `من ${startDate} إلى ${endDate}` : undefined,
        attachmentFormat: isDual ? 'Excel — كشفين منفصلين' : 'Excel (.xlsx)',
        isSeparateDualFiles: isDual,
        currencies: groups.map(g => ({
          currency: g.currency,
          totalDebit: g.totalDebit,
          totalCredit: g.totalCredit,
          finalBalance: g.finalBalance,
        })),
      });

      if (isDual) {
        const files: Array<{ blob: Blob; fileName: string; mimeType: string }> = [];
        for (const grp of groups) {
          const blob = await generateStatementExcelBlob(
            companyObj,
            selectedParty.name,
            grp.entries,
            {
              partyType: exportPartyType,
              partyPhone: targetPhone,
              currencyCode: grp.currency,
              dateFrom: startDate,
              dateTo: endDate,
            }
          );
          files.push({
            blob,
            fileName: buildCurrencyStatementFileName(selectedParty.name, grp.currency, 'xlsx', true),
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
        }
        await shareMultipleFilesViaWhatsApp({
          files,
          shareText: greetingText,
          phone: targetPhone,
          openWhatsAppOnDesktop: true,
          preOpenedWindow,
        });
      } else {
        const blob = await generateStatementExcelBlob(
          companyObj,
          selectedParty.name,
          groups[0]?.entries ?? statementEntries,
          {
            partyType: exportPartyType,
            partyPhone: targetPhone,
            dateFrom: startDate,
            dateTo: endDate,
          }
        );

        await shareExcelViaWhatsApp({
          blob,
          fileName: buildCurrencyStatementFileName(
            selectedParty.name,
            groups[0]?.currency || 'SAR',
            'xlsx',
            false
          ),
          shareTitle: `كشف حساب ${selectedParty.name}`,
          shareText: greetingText,
          phone: targetPhone,
          openWhatsAppOnDesktop: true,
          preOpenedWindow,
        });
      }
    } catch (err) {
      if (preOpenedWindow && !preOpenedWindow.closed) {
        preOpenedWindow.close();
      }
      logger.error('StatementView', 'Share failed', err);
      showToast('تعذر مشاركة كشف الحساب عبر واتساب', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportExcel = async () => {
    if (!selectedPartyId || !hasStatement || !user?.company_id || !selectedParty) return;
    setIsExporting(true);
    try {
      const companyDetails = await partiesService.getCompanyDetails(user.company_id);
      const companyObj = {
        ...companyDetails,
        address: companyDetails.address || '',
        phone: companyDetails.phone || '',
        tax_number: companyDetails.tax_number || '',
        logo_url: companyDetails.logo_url || '',
      };
      const { exportStatementToExcel, generateStatementExcelBlob } = await import(
        '../../utils/statementExcelExporter'
      );
      if (currencySplit.isDualOrMultiCurrency) {
        for (let i = 0; i < currencySplit.groups.length; i++) {
          const grp = currencySplit.groups[i];
          if (!grp) continue;
          const blob = await generateStatementExcelBlob(
            companyObj,
            selectedParty.name,
            grp.entries,
            {
              partyType: exportPartyType,
              ...(selectedParty.phone ? { partyPhone: selectedParty.phone } : {}),
              currencyCode: grp.currency,
              dateFrom: startDate,
              dateTo: endDate,
            }
          );
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = buildCurrencyStatementFileName(
            selectedParty.name,
            grp.currency,
            'xlsx',
            true
          );
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          if (i < currencySplit.groups.length - 1) {
            await new Promise<void>(resolve => setTimeout(resolve, 300));
          }
        }
      } else {
        await exportStatementToExcel(companyObj, selectedParty.name, statementEntries, {
          partyType: exportPartyType,
          ...(selectedParty.phone ? { partyPhone: selectedParty.phone } : {}),
          dateFrom: startDate,
          dateTo: endDate,
        });
      }
    } catch (err) {
      logger.error('StatementView', 'Export failed', err);
      showToast('تعذر تصدير كشف الحساب Excel', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (!selectedPartyId || !hasStatement || !selectedParty) return;
    setIsExportingPdf(true);
    try {
      const isDual = currencySplit.isDualOrMultiCurrency;
      const targets = currencySplit.groups.length > 0 ? currencySplit.groups : [null];
      for (let i = 0; i < targets.length; i++) {
        const grp = targets[i] ?? null;
        setPdfRenderTarget(
          grp
            ? { currency: grp.currency, movements: grp.movements }
            : { currency: 'ALL', movements: chronologicalStatement }
        );
        await new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 140)))
        );
        if (!pdfCaptureRef.current) throw new Error('Statement PDF element missing');
        const blob = await generatePDFBlob(pdfCaptureRef.current);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = buildCurrencyStatementFileName(
          selectedParty.name,
          grp ? grp.currency : 'SAR',
          'pdf',
          isDual
        );
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        if (i < targets.length - 1) {
          await new Promise<void>(resolve => setTimeout(resolve, 300));
        }
      }
    } catch (err) {
      logger.error('StatementView', 'PDF export failed', err);
      showToast('تعذر إنشاء ملف PDF لكشف الحساب', 'error');
    } finally {
      setIsExportingPdf(false);
      setPdfRenderTarget(null);
    }
  };

  return {
    isExporting,
    isExportingPdf,
    pdfRenderTarget,
    pdfCaptureRef,
    handleShareExcel,
    handleExportExcel,
    handleExportPdf,
  };
}
