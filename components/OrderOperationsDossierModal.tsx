import React from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  FileText,
  Landmark,
  Link2,
  MessageSquare,
  Package,
  Receipt,
  Scale,
  ShieldAlert,
  Sparkles,
  Truck,
  Users,
  Wallet,
  X
} from 'lucide-react';
import {
  getOrderLifecycleBadgeMeta,
  Order360Dossier,
  Order360TimelineEvent
} from '../utils/orderOperations360';

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

export interface OrderOperationsTimelineViewProps {
  dossier: Order360Dossier;
  onPreviewBankProof?: () => void;
  onInspectCashout?: (cashoutId: string) => void;
  onOpenStoreOrder?: () => void;
  onSyncOrderFromSheet?: () => void;
  onLinkToSuggestedOrder?: () => void;
  compact?: boolean;
}

const getEventIcon = (stage: Order360TimelineEvent['stage']) => {
  switch (stage) {
    case 'order_created':
      return Package;
    case 'shipping':
      return Truck;
    case 'whatsapp':
      return MessageSquare;
    case 'cash_cycle':
      return Scale;
    case 'adjustment':
      return Sparkles;
    case 'cashout':
      return Receipt;
    case 'bank_proof':
      return Building2;
    case 'treasury':
      return Landmark;
    case 'merchant_settlement':
      return Users;
    case 'claim':
      return ShieldAlert;
    default:
      return Wallet;
  }
};

export const OrderOperationsTimelineView: React.FC<OrderOperationsTimelineViewProps> = ({
  dossier,
  onPreviewBankProof,
  onInspectCashout,
  onOpenStoreOrder,
  onSyncOrderFromSheet,
  onLinkToSuggestedOrder,
  compact = false
}) => {
  const badgeMeta = getOrderLifecycleBadgeMeta(dossier.lifecycleStage);
  const toneTextClass =
    badgeMeta.tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-400'
      : badgeMeta.tone === 'rose'
      ? 'text-rose-700 dark:text-rose-400'
      : badgeMeta.tone === 'indigo'
      ? 'text-indigo-700 dark:text-indigo-400'
      : badgeMeta.tone === 'amber'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-slate-600 dark:text-slate-300';

  const canShowBankPreviewBtn =
    Boolean(onPreviewBankProof) &&
    Boolean(
      dossier.bankProof.verified ||
        dossier.bankProof.fileName ||
        dossier.bankProof.reference ||
        dossier.bankProof.rejected
    );

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'} dir="rtl">
      {/* 1. Lifecycle Progress Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
            <span>مسار الأوردر المالي واللوجستي</span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className={`font-bold ${toneTextClass}`}>{badgeMeta.label}</span>
          </div>
          {dossier.cashoutId && (
            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span>دفعة: {dossier.cashoutId}</span>
              {onInspectCashout && (
                <button
                  type="button"
                  onClick={() => onInspectCashout(dossier.cashoutId)}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline font-sans font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  عرض الدفعة
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {dossier.lifecycleSteps.map((step, idx) => (
            <div
              key={step.id}
              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-bold transition-colors ${
                step.alert
                  ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                  : step.done
                  ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500'
              }`}
            >
              {step.alert ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : step.done ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Circle className="w-3.5 h-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
              )}
              <span className="truncate">
                {idx + 1}. {step.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. True Net Profit & Financial Breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">تحصيل COD</div>
          <div className="mt-1 text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {formatEgp(dossier.financials.grossCod)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">مصاريف الشحن الفعلية</div>
          <div className="mt-1 text-sm font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
            -{formatEgp(dossier.financials.carrierFees)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">التعويضات والتسويات</div>
          <div
            className={`mt-1 text-sm font-black font-mono tabular-nums ${
              dossier.financials.adjustmentsTotal > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : dossier.financials.adjustmentsTotal < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {dossier.financials.adjustmentsTotal > 0 ? '+' : ''}
            {formatEgp(dossier.financials.adjustmentsTotal)}
          </div>
          {dossier.linkedAdjustments.length > 0 && (
            <div className="mt-0.5 text-[10px] text-slate-400">
              {dossier.linkedAdjustments.length} حركة مرتبطة
            </div>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">تكلفة البضاعة</div>
          <div className="mt-1 text-sm font-black font-mono tabular-nums text-slate-700 dark:text-slate-300">
            {dossier.financials.productCost > 0
              ? `-${formatEgp(dossier.financials.productCost)}`
              : 'غير مسجّلة'}
          </div>
        </div>
        <div
          className={`col-span-2 sm:col-span-1 rounded-xl border p-3 ${
            (dossier.financials.trueNetProfit ?? 0) >= 0
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
              : 'border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20'
          }`}
        >
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
            صافي الربح الحقيقي
          </div>
          <div
            className={`mt-1 text-sm font-black font-mono tabular-nums ${
              (dossier.financials.trueNetProfit ?? 0) >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {dossier.financials.trueNetProfit !== null
              ? `${dossier.financials.trueNetProfit > 0 ? '+' : ''}${formatEgp(
                  dossier.financials.trueNetProfit
                )}`
              : '-'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            صافي الشحن: {formatEgp(dossier.financials.netPayout)}
          </div>
        </div>
      </div>

      {/* 3. Smart Unlinked Suggestion Alert (when sheet row isn't linked to a store order yet) */}
      {!dossier.order && dossier.sheetRow?.suggestedOrderMatch && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/25 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="text-xs font-black text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>
                تم العثور على أوردر متجر مطابق مقترح (#{dossier.sheetRow.suggestedOrderMatch.orderNumber})
              </span>
            </div>
            <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
              {dossier.sheetRow.suggestedOrderMatch.customerName} ·{' '}
              <span className="font-mono tabular-nums">{dossier.sheetRow.suggestedOrderMatch.phone}</span> ·{' '}
              {dossier.sheetRow.suggestedOrderMatch.reason}
            </div>
          </div>
          {onLinkToSuggestedOrder && (
            <button
              type="button"
              onClick={onLinkToSuggestedOrder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span>ربط بالأوردر الآن</span>
            </button>
          )}
        </div>
      )}

      {/* 4. Bank Proof & Treasury Verification Banner */}
      {(dossier.bankProof.verified || dossier.bankProof.rejected || dossier.treasuryProof.deposited) && (
        <div
          className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
            dossier.bankProof.rejected
              ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/60 dark:bg-rose-950/25'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            <div
              className={`text-xs font-black flex items-center gap-1.5 ${
                dossier.bankProof.rejected
                  ? 'text-rose-800 dark:text-rose-300'
                  : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span>{dossier.bankProof.statusLabel}</span>
              {dossier.treasuryProof.deposited && (
                <>
                  <span className="text-emerald-400">·</span>
                  <span>
                    مُرحّل للخزينة
                    {dossier.treasuryProof.accountName
                      ? ` (${dossier.treasuryProof.accountName})`
                      : ''}
                  </span>
                </>
              )}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {dossier.bankProof.date && <span>تاريخ البنك: {dossier.bankProof.date}</span>}
              {dossier.bankProof.creditorBank && (
                <>
                  <span>·</span>
                  <span className="font-sans">{dossier.bankProof.creditorBank}</span>
                </>
              )}
              {dossier.bankProof.reference && (
                <>
                  <span>·</span>
                  <span>مرجع: {dossier.bankProof.reference}</span>
                </>
              )}
              {dossier.bankProof.fileName && (
                <>
                  <span>·</span>
                  <span className="font-sans truncate max-w-[220px]">
                    {dossier.bankProof.fileName}
                    {dossier.bankProof.pageNumber ? ` (ص ${dossier.bankProof.pageNumber})` : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          {canShowBankPreviewBtn && (
            <button
              type="button"
              onClick={onPreviewBankProof}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>عرض الفاتورة المرفقة</span>
            </button>
          )}
        </div>
      )}

      {/* 5. Linked Adjustments / Compensations / Packing Breakdown */}
      {dossier.linkedAdjustments.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
            <span className="text-xs font-black text-slate-900 dark:text-white">
              التعويضات والتسويات المرتبطة بالأوردر ({dossier.linkedAdjustments.length})
            </span>
            <span
              className={`text-xs font-mono tabular-nums font-black ${
                dossier.financials.adjustmentsTotal >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              الإجمالي: {dossier.financials.adjustmentsTotal > 0 ? '+' : ''}
              {formatEgp(dossier.financials.adjustmentsTotal)}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {dossier.linkedAdjustments.map(adj => (
              <div
                key={adj.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                    {adj.label}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {adj.date || '-'}
                    {adj.cashoutId ? ` · دفعة ${adj.cashoutId}` : ''}
                    {adj.reference ? ` · مرجع ${adj.reference}` : ''}
                  </div>
                </div>
                <span
                  className={`font-mono tabular-nums font-black whitespace-nowrap shrink-0 ${
                    adj.amount >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {adj.amount > 0 ? '+' : ''}
                  {formatEgp(adj.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. Unified Chronological 360° Operations Timeline */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
          <span className="text-xs font-black text-slate-900 dark:text-white">
            سجل العمليات الكامل للأوردر ({dossier.timeline.length} عملية مربوطة)
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            مرتب حسب مراحل التنفيذ
          </span>
        </div>

        {dossier.timeline.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد عمليات مالية أو شحن مسجّلة لهذا الأوردر بعد — ارفع شيتات شركة الشحن في كاشف التحصيلات ليتم الربط تلقائياً.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {dossier.timeline.map(ev => {
              const Icon = getEventIcon(ev.stage);
              const iconTone =
                ev.status === 'done'
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                  : ev.status === 'error'
                  ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                  : ev.status === 'warning'
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40'
                  : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800';

              return (
                <div
                  key={ev.id}
                  className="px-3.5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${iconTone}`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2">
                        <span>{ev.title}</span>
                        {ev.date && (
                          <span className="text-[10px] font-mono tabular-nums font-normal text-slate-400">
                            {ev.date}
                          </span>
                        )}
                      </div>
                      {ev.subtitle && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {ev.subtitle}
                        </div>
                      )}
                      {ev.canPreviewBankProof && canShowBankPreviewBtn && (
                        <button
                          type="button"
                          onClick={onPreviewBankProof}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          <span>فتح إثبات التحويل المرفق</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {typeof ev.amount === 'number' && (
                    <div
                      className={`font-mono tabular-nums text-xs font-black whitespace-nowrap shrink-0 ${
                        ev.amountSign === 'credit'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ev.amountSign === 'debit'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {ev.amountSign === 'credit' && ev.amount > 0 ? '+' : ''}
                      {ev.amountSign === 'debit' && ev.amount > 0 ? '-' : ''}
                      {formatEgp(ev.amount)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional Footer Actions inside embedded view */}
      {(onSyncOrderFromSheet || onOpenStoreOrder) && (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {onSyncOrderFromSheet && (
            <button
              type="button"
              onClick={onSyncOrderFromSheet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>تحديث الأوردر من الشيت</span>
            </button>
          )}
          {onOpenStoreOrder && (
            <button
              type="button"
              onClick={onOpenStoreOrder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span>فتح الأوردر بالمتجر</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export interface OrderOperationsDossierModalProps {
  dossier: Order360Dossier | null;
  onClose: () => void;
  onPreviewBankProof?: () => void;
  onInspectCashout?: (cashoutId: string) => void;
  onOpenStoreOrder?: () => void;
  onSyncOrderFromSheet?: () => void;
  onLinkToSuggestedOrder?: () => void;
}

export const OrderOperationsDossierModal: React.FC<OrderOperationsDossierModalProps> = ({
  dossier,
  onClose,
  onPreviewBankProof,
  onInspectCashout,
  onOpenStoreOrder,
  onSyncOrderFromSheet,
  onLinkToSuggestedOrder
}) => {
  if (!dossier) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        dir="rtl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
              ملف عمليات الأوردر الموحّد (360°)
            </div>
            <h3 className="text-base font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2 mt-0.5">
              {dossier.orderNumber && (
                <span className="font-mono tabular-nums">أوردر #{dossier.orderNumber}</span>
              )}
              {dossier.waybillNumber && (
                <>
                  {dossier.orderNumber && <span className="text-slate-300 dark:text-slate-700">·</span>}
                  <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                    بوليصة {dossier.waybillNumber}
                  </span>
                </>
              )}
            </h3>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {dossier.customerName}
              </span>
              {dossier.customerPhone && (
                <>
                  <span>·</span>
                  <span className="font-mono tabular-nums">{dossier.customerPhone}</span>
                </>
              )}
              <span>·</span>
              <span>{dossier.carrierName}</span>
              {dossier.order?.codOperations?.lastSyncedAt && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-[10px]">
                    <Clock className="w-3 h-3" />
                    محدّث تلقائياً
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
            title="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          <OrderOperationsTimelineView
            dossier={dossier}
            onPreviewBankProof={onPreviewBankProof}
            onInspectCashout={onInspectCashout}
            onOpenStoreOrder={onOpenStoreOrder}
            onSyncOrderFromSheet={onSyncOrderFromSheet}
            onLinkToSuggestedOrder={onLinkToSuggestedOrder}
          />
        </div>
      </div>
    </div>
  );
};

export default OrderOperationsDossierModal;
