import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  Landmark,
  Printer,
  ShieldAlert,
  Upload,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { renderPdfDataUrlPageToImage } from '../utils/pdfBankParser';

export interface BankReceiptPreviewData {
  cashoutId?: string;
  fileName?: string;
  sourceType?: 'pdf_ach' | 'csv_xlsx' | 'receipt_ocr' | 'bank_sms';
  attachmentDataUrl?: string;
  attachmentMimeType?: string;
  initialPageNumber?: number;
  amount?: number;
  expectedAmount?: number;
  date?: string;
  reference?: string;
  creditorBank?: string;
  creditorIban?: string;
  debtorName?: string;
  description?: string;
  achStatus?: string;
  achReason?: string;
  ibanMismatch?: boolean;
  treasuryDeposited?: boolean;
}

interface BankReceiptPreviewModalProps {
  data: BankReceiptPreviewData | null;
  onClose: () => void;
  onReuploadAttachment?: () => void;
}

const formatEgp = (val?: number): string => {
  const num = Number.isFinite(val) ? Number(val) : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

const SOURCE_LABELS: Record<NonNullable<BankReceiptPreviewData['sourceType']>, string> = {
  pdf_ach: 'إشعار تحويل بنكي (EG-ACH PDF)',
  receipt_ocr: 'صورة إيصال تحويل / إنستاباي',
  bank_sms: 'رسالة SMS / إيميل بنكي',
  csv_xlsx: 'كشف حساب بنكي (Excel / CSV)'
};

export const BankReceiptPreviewModal: React.FC<BankReceiptPreviewModalProps> = ({
  data,
  onClose,
  onReuploadAttachment
}) => {
  const [pageNumber, setPageNumber] = useState<number>(data?.initialPageNumber || 1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [renderedPdfImg, setRenderedPdfImg] = useState<string | null>(null);
  const [isRenderingPdf, setIsRenderingPdf] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(100);

  const isPdf =
    Boolean(data?.attachmentDataUrl) &&
    (data?.attachmentMimeType === 'application/pdf' ||
      data?.attachmentDataUrl?.startsWith('data:application/pdf'));

  const isImage =
    Boolean(data?.attachmentDataUrl) &&
    (Boolean(data?.attachmentMimeType?.startsWith('image/')) ||
      Boolean(data?.attachmentDataUrl?.startsWith('data:image/')));

  useEffect(() => {
    setPageNumber(data?.initialPageNumber || 1);
    setTotalPages(1);
    setZoom(100);
    setRenderError(null);
    setRenderedPdfImg(null);
  }, [data?.attachmentDataUrl, data?.initialPageNumber, data?.fileName, data?.cashoutId]);

  useEffect(() => {
    if (!data?.attachmentDataUrl || !isPdf) return;
    let cancelled = false;
    setIsRenderingPdf(true);
    setRenderError(null);

    renderPdfDataUrlPageToImage(data.attachmentDataUrl, pageNumber, 2.0)
      .then(res => {
        if (cancelled) return;
        setRenderedPdfImg(res.dataUrl);
        setTotalPages(res.totalPages);
        if (res.renderedPage !== pageNumber) {
          setPageNumber(res.renderedPage);
        }
      })
      .catch(err => {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : 'تعذر عرض صفحة ملف الـ PDF.');
      })
      .finally(() => {
        if (!cancelled) setIsRenderingPdf(false);
      });

    return () => {
      cancelled = true;
    };
  }, [data?.attachmentDataUrl, isPdf, pageNumber]);

  if (!data) return null;

  const isRejected = Boolean(data.achStatus && data.achStatus.toLowerCase().includes('reject'));
  const visualSrc = isPdf ? renderedPdfImg : isImage ? data.attachmentDataUrl || null : null;

  const handlePrint = () => {
    const imgToPrint = visualSrc;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    const safeTitle = `إثبات التحويل البنكي ${data.cashoutId || data.fileName || ''}`;
    doc.open();
    doc.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8" /><title>${safeTitle}</title><style>
      body { font-family: system-ui, -apple-system, sans-serif; margin: 16px; color: #0f172a; }
      .meta { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 16px; margin-bottom: 14px; font-size: 13px; line-height: 1.7; }
      img { max-width: 100%; height: auto; display: block; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; }
    </style></head><body>
      <div class="meta">
        <div><strong>إثبات التحويل البنكي:</strong> ${data.cashoutId || '-'}</div>
        <div><strong>الملف:</strong> ${data.fileName || '-'} · <strong>التاريخ:</strong> ${data.date || '-'} · <strong>المبلغ:</strong> ${formatEgp(data.amount)}</div>
        ${data.reference ? `<div><strong>المرجع:</strong> ${data.reference}</div>` : ''}
        ${data.creditorBank || data.creditorIban ? `<div><strong>البنك المستفيد:</strong> ${data.creditorBank || '-'} · <strong>IBAN:</strong> ${data.creditorIban || '-'}</div>` : ''}
        ${data.description ? `<div><strong>البيان:</strong> ${data.description}</div>` : ''}
      </div>
      ${imgToPrint ? `<img src="${imgToPrint}" />` : ''}
    </body></html>`);
    doc.close();
    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }, 250);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden"
        dir="rtl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/80 dark:bg-slate-950/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
              {isImage ? (
                <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                  الفاتورة / الإيصال البنكي المرفق
                </h3>
                {data.cashoutId && (
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono tabular-nums text-[11px] font-black">
                    {data.cashoutId}
                  </span>
                )}
                {data.sourceType && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    {SOURCE_LABELS[data.sourceType]}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {data.fileName || 'مستند بنكي مرفق'}
                {isPdf && totalPages > 1 ? ` · صفحة ${pageNumber} من ${totalPages}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {visualSrc && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.max(60, z - 20))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  title="تصغير"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono tabular-nums font-bold text-slate-600 dark:text-slate-300 w-10 text-center">
                  {zoom}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.min(200, z + 20))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  title="تكبير"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              title="طباعة الفاتورة المرفقة"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>

            {data.attachmentDataUrl && (
              <a
                href={data.attachmentDataUrl}
                download={data.fileName || `bank_receipt_${data.cashoutId || 'file'}.${isPdf ? 'pdf' : 'jpg'}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition"
                title="تحميل الملف الأصلي"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل</span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Extracted Bank Verification Summary Bar */}
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs shrink-0">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <div className="text-[10px] text-slate-500">مبلغ الإيداع البنكي</div>
            <div
              className={`font-mono tabular-nums font-black text-sm mt-0.5 ${
                isRejected ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {formatEgp(data.amount)}
            </div>
            {data.treasuryDeposited && (
              <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                مرحّل للخزينة ✓
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <div className="text-[10px] text-slate-500">تاريخ التسوية / الإيداع</div>
            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
              {data.date || '-'}
            </div>
            {data.achStatus && (
              <div
                className={`text-[10px] font-bold mt-0.5 ${
                  isRejected ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                الحالة: {data.achStatus}
                {data.achReason ? ` (${data.achReason})` : ''}
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <div className="text-[10px] text-slate-500">رقم المرجع (Ref / Tx ID)</div>
            <div
              className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5 truncate"
              title={data.reference}
            >
              {data.reference || '-'}
            </div>
            {data.debtorName && (
              <div className="text-[10px] text-slate-500 truncate mt-0.5" title={data.debtorName}>
                المرسل: {data.debtorName}
              </div>
            )}
          </div>

          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <div className="text-[10px] text-slate-500">البنك / الآيبان المستفيد</div>
            <div
              className="font-bold text-slate-900 dark:text-white mt-0.5 truncate"
              title={data.creditorBank || data.creditorIban}
            >
              {data.creditorBank || '-'}
            </div>
            {data.creditorIban && (
              <div
                dir="ltr"
                className={`text-[10px] font-mono tabular-nums truncate mt-0.5 text-right ${
                  data.ibanMismatch
                    ? 'text-rose-600 dark:text-rose-400 font-black'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                title={data.creditorIban}
              >
                {data.creditorIban}
              </div>
            )}
          </div>
        </div>

        {/* Security Alerts if Rejected or IBAN Mismatch */}
        {(isRejected || data.ibanMismatch) && (
          <div className="px-5 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300 shrink-0">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              {isRejected
                ? `تنبيه حرج: هذا الإشعار البنكي مرفوض (${data.achReason || data.achStatus}) ولم يتم إيداع المبلغ!`
                : 'تنبيه أمان: رقم الآيبان (IBAN) المستفيد في المستند لا يطابق حساب المتجر المسجّل!'}
            </span>
          </div>
        )}

        {/* Main Viewer Body */}
        <div className="flex-1 overflow-auto bg-slate-100/90 dark:bg-slate-950 p-4 flex flex-col items-center">
          {isPdf && isRenderingPdf ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400 text-xs font-bold">
              <span className="w-7 h-7 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
              <span>جاري تجهيز عرض صفحة الفاتورة ({pageNumber})...</span>
            </div>
          ) : isPdf && renderError ? (
            <div className="my-8 max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 p-5 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="text-xs font-bold text-rose-700 dark:text-rose-300">{renderError}</div>
              {data.attachmentDataUrl && (
                <a
                  href={data.attachmentDataUrl}
                  download={data.fileName || 'bank_advice.pdf'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل ملف PDF مباشرة</span>
                </a>
              )}
            </div>
          ) : visualSrc ? (
            <div className="w-full flex flex-col items-center gap-3">
              {isPdf && totalPages > 1 && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs text-xs font-bold">
                  <button
                    type="button"
                    disabled={pageNumber <= 1}
                    onClick={() => setPageNumber(p => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 px-2">
                    صفحة {pageNumber} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pageNumber >= totalPages}
                    onClick={() => setPageNumber(p => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                  >
                    <span>التالي</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="bg-white rounded-xl shadow-md border border-slate-200 dark:border-slate-800 p-2 max-w-full overflow-auto">
                <img
                  src={visualSrc}
                  alt={data.fileName || 'الفاتورة البنكية المرفقة'}
                  style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? '100%' : 'none' }}
                  className="mx-auto rounded-lg transition-all duration-150"
                />
              </div>
            </div>
          ) : (
            /* Structured Bank Proof Card (for Excel/CSV bank statements, SMS alerts, or legacy PDFs uploaded before preview storage) */
            <div className="my-4 max-w-xl w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                  <Landmark className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div>
                  <div className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>بيانات الإثبات البنكي المستخرجة</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    المصدر: {data.fileName || (data.sourceType ? SOURCE_LABELS[data.sourceType] : 'كشف الحساب البنكي')}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                {data.description && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
                    <div className="text-[10px] font-bold text-slate-500 mb-1">بيان / تفاصيل التحويل البنكي:</div>
                    <div className="text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                      {data.description}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <span className="text-slate-500 block">كود الدفعة</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                      {data.cashoutId || '-'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                    <span className="text-slate-500 block">البنك / الجهة</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {data.creditorBank || data.debtorName || '-'}
                    </span>
                  </div>
                </div>
              </div>

              {onReuploadAttachment && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {data.sourceType === 'pdf_ach' || data.sourceType === 'receipt_ocr'
                        ? 'هذا الملف تم رفعه قبل تفعيل المعاينة المرئية — أعد رفعه مرة واحدة لعرض صورة الفاتورة هنا.'
                        : 'يمكنك إرفاق نسخة PDF أو صورة الإيصال البنكي لعرضها مرئياً هنا.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onReuploadAttachment();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>رفع / تحديث ملف PDF أو صورة</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default BankReceiptPreviewModal;
