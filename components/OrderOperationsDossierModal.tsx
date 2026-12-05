import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  ExternalLink,
  FileSearch,
  FileText,
  Filter,
  Landmark,
  Link2,
  MessageSquare,
  Package,
  PhoneCall,
  Printer,
  Receipt,
  Scale,
  Search,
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
import {
  isCustomerReturnPickupShipmentType,
  isExchangeShipmentType,
  isPickAndChooseShipmentType
} from '../utils/codReconciliation';
import { printHTMLDirectly } from '../utils/printHelper';
import { resolveOrderConfirmationState } from '../utils/confirmit';

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

const formatEventTimestamp = (timestampIso?: string, fallbackDate?: string): string => {
  if (timestampIso) {
    const parsed = new Date(timestampIso);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat('ar-EG', {
          dateStyle: 'medium',
          timeStyle: 'short'
        }).format(parsed);
      } catch {
        return timestampIso.slice(0, 16).replace('T', ' ');
      }
    }
  }
  return fallbackDate || '';
};

export interface OrderOperationsTimelineViewProps {
  dossier: Order360Dossier;
  onPreviewBankProof?: () => void;
  onInspectCashout?: (cashoutId: string) => void;
  onOpenStoreOrder?: () => void;
  onSyncOrderFromSheet?: () => void;
  onLinkToSuggestedOrder?: () => void;
  onNavigateTab?: (tab: 'details' | 'financials' | 'tracking' | 'operations') => void;
  compact?: boolean;
}

type TimelineFilterCategory =
  | 'all'
  | 'order_confirm'
  | 'shipping'
  | 'financials'
  | 'bank_treasury'
  | 'audit';

const matchesFilterCategory = (
  stage: Order360TimelineEvent['stage'],
  category: TimelineFilterCategory
): boolean => {
  if (category === 'all') return true;
  if (category === 'order_confirm') {
    return stage === 'order_created' || stage === 'confirmation' || stage === 'whatsapp';
  }
  if (category === 'shipping') {
    return stage === 'shipping';
  }
  if (category === 'financials') {
    return (
      stage === 'cash_cycle' ||
      stage === 'adjustment' ||
      stage === 'cashout' ||
      stage === 'claim' ||
      stage === 'merchant_settlement'
    );
  }
  if (category === 'bank_treasury') {
    return stage === 'bank_proof' || stage === 'treasury';
  }
  if (category === 'audit') {
    return stage === 'audit';
  }
  return true;
};

const mapStepIdToFilterCategory = (stepId: string): TimelineFilterCategory => {
  switch (stepId) {
    case 'order':
      return 'order_confirm';
    case 'waybill':
    case 'delivery':
      return 'shipping';
    case 'cycle':
    case 'cashout':
      return 'financials';
    case 'treasury':
    case 'bank':
      return 'bank_treasury';
    default:
      return 'all';
  }
};

const getEventIcon = (stage: Order360TimelineEvent['stage']) => {
  switch (stage) {
    case 'order_created':
      return Package;
    case 'confirmation':
      return PhoneCall;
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
    case 'audit':
      return FileSearch;
    default:
      return Wallet;
  }
};

const getStageLabelAr = (stage: Order360TimelineEvent['stage']): string => {
  switch (stage) {
    case 'order_created':
      return 'إنشاء الأوردر';
    case 'confirmation':
      return 'تأكيد العميل';
    case 'shipping':
      return 'الشحن والبوليصة';
    case 'whatsapp':
      return 'رسائل التواصل';
    case 'cash_cycle':
      return 'دورة التحصيل';
    case 'adjustment':
      return 'تسوية / مالي';
    case 'cashout':
      return 'دفعة تحويل';
    case 'bank_proof':
      return 'إثبات بنكي';
    case 'treasury':
      return 'الخزينة';
    case 'merchant_settlement':
      return 'حساب الموكل';
    case 'claim':
      return 'مطالبة تعويض';
    case 'audit':
      return 'سجل التدقيق';
    default:
      return 'عملية';
  }
};

export const OrderOperationsTimelineView: React.FC<OrderOperationsTimelineViewProps> = ({
  dossier,
  onPreviewBankProof,
  onInspectCashout,
  onOpenStoreOrder,
  onSyncOrderFromSheet,
  onLinkToSuggestedOrder,
  onNavigateTab,
  compact = false
}) => {
  const [activeCategory, setActiveCategory] = useState<TimelineFilterCategory>('all');
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortNewestFirst, setSortNewestFirst] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const triggerCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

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

  const categoryCounts = useMemo(() => {
    const counts: Record<TimelineFilterCategory, number> = {
      all: dossier.timeline.length,
      order_confirm: 0,
      shipping: 0,
      financials: 0,
      bank_treasury: 0,
      audit: 0
    };
    dossier.timeline.forEach(ev => {
      if (matchesFilterCategory(ev.stage, 'order_confirm')) counts.order_confirm += 1;
      if (matchesFilterCategory(ev.stage, 'shipping')) counts.shipping += 1;
      if (matchesFilterCategory(ev.stage, 'financials')) counts.financials += 1;
      if (matchesFilterCategory(ev.stage, 'bank_treasury')) counts.bank_treasury += 1;
      if (matchesFilterCategory(ev.stage, 'audit')) counts.audit += 1;
    });
    return counts;
  }, [dossier.timeline]);

  const filteredTimeline = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = dossier.timeline.filter(ev => {
      if (!matchesFilterCategory(ev.stage, activeCategory)) return false;
      if (!q) return true;
      const hay = [
        ev.title,
        ev.subtitle,
        ev.reference,
        ev.trackingNumber,
        ev.actor,
        ev.badge,
        ev.date
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    return sortNewestFirst ? [...list].reverse() : list;
  }, [dossier.timeline, activeCategory, searchQuery, sortNewestFirst]);

  const confirmationState = useMemo(
    () => resolveOrderConfirmationState(dossier.order, dossier.waybillNumber),
    [dossier.order, dossier.waybillNumber]
  );

  const confirmSourceLabel = useMemo(() => {
    if (!dossier.order || confirmationState.status === 'pending') return null;
    return confirmationState.label;
  }, [dossier.order, confirmationState]);

  const buildSummaryText = (): string => {
    const lines = [
      `ملف عمليات الأوردر 360° — طلب #${dossier.orderNumber || dossier.key}`,
      `العميل: ${dossier.customerName} (${dossier.customerPhone || '-'})`,
      `شركة الشحن: ${dossier.carrierName}${dossier.waybillNumber ? ` | بوليصة: #${dossier.waybillNumber}` : ''}`,
      confirmSourceLabel ? `حالة التأكيد: ${confirmSourceLabel}` : '',
      `المرحلة الحالية: ${badgeMeta.label}`,
      `تحصيل COD: ${formatEgp(dossier.financials.grossCod)} | مصاريف الشحن: -${formatEgp(dossier.financials.carrierFees)} | تكلفة البضاعة: -${formatEgp(dossier.financials.productCost)} | صافي الربح: ${formatEgp(dossier.financials.trueNetProfit ?? 0)}`,
      `--- سجل العمليات (${dossier.timeline.length}) ---`,
      ...dossier.timeline.map(
        (ev, idx) =>
          `${idx + 1}. [${getStageLabelAr(ev.stage)}] ${ev.title}${ev.subtitle ? ` — ${ev.subtitle}` : ''}${ev.date ? ` (${ev.date})` : ''}`
      )
    ].filter(Boolean);
    return lines.join('\n');
  };

  const handlePrintDossier360 = () => {
    const html = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8" />
        <title>ملف عمليات الأوردر 360° #${dossier.orderNumber || dossier.key}</title>
        <style>
          body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; margin: 24px; color: #0f172a; direction: rtl; }
          .header { border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-start; }
          .title { font-size: 20px; font-weight: 800; margin: 0 0 6px 0; }
          .meta { font-size: 12px; color: #475569; }
          .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 20px; }
          .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; background: #f8fafc; }
          .card-label { font-size: 11px; color: #64748b; }
          .card-val { font-size: 14px; font-weight: 800; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
          th { background: #f1f5f9; font-weight: 800; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">ملف عمليات الأوردر الموحّد (360°) — طلب #${dossier.orderNumber || dossier.key}</h1>
            <div class="meta">العميل: ${dossier.customerName} | الهاتف: ${dossier.customerPhone || '-'} | الشحن: ${dossier.carrierName} ${dossier.waybillNumber ? `| بوليصة #${dossier.waybillNumber}` : ''}</div>
          </div>
          <div class="meta">${badgeMeta.label}</div>
        </div>
        <div class="grid">
          <div class="card"><div class="card-label">تحصيل COD</div><div class="card-val">${formatEgp(dossier.financials.grossCod)}</div></div>
          <div class="card"><div class="card-label">مصاريف الشحن</div><div class="card-val">-${formatEgp(dossier.financials.carrierFees)}</div></div>
          <div class="card"><div class="card-label">التعويضات والتسويات</div><div class="card-val">${formatEgp(dossier.financials.adjustmentsTotal)}</div></div>
          <div class="card"><div class="card-label">تكلفة البضاعة</div><div class="card-val">-${formatEgp(dossier.financials.productCost)}</div></div>
          <div class="card"><div class="card-label">صافي الربح الحقيقي</div><div class="card-val">${formatEgp(dossier.financials.trueNetProfit ?? 0)}</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>المرحلة</th>
              <th>العملية</th>
              <th>التفاصيل</th>
              <th>التاريخ</th>
              <th>المبلغ</th>
            </tr>
          </thead>
          <tbody>
            ${dossier.timeline
              .map(
                (ev, i) => `
              <tr>
                <td>${i + 1}</td>
                <td>${getStageLabelAr(ev.stage)}</td>
                <td><strong>${ev.title}</strong></td>
                <td>${ev.subtitle || '-'}</td>
                <td>${formatEventTimestamp(ev.timestampIso, ev.date)}</td>
                <td>${typeof ev.amount === 'number' ? formatEgp(ev.amount) : '-'}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </body>
      </html>
    `;
    printHTMLDirectly(html);
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'} dir="rtl">
      {/* 0. Quick Operations & Waybill Action Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {dossier.waybillNumber ? (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 text-xs font-black">
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>بوليصة {dossier.carrierName}:</span>
              <span className="font-mono tabular-nums" dir="ltr">
                #{dossier.waybillNumber}
              </span>
              <button
                type="button"
                onClick={() => triggerCopy(dossier.waybillNumber, 'waybill_main')}
                className="p-1 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors cursor-pointer"
                title="نسخ رقم البوليصة"
              >
                {copiedKey === 'waybill_main' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
              <Clock className="w-3.5 h-3.5 text-amber-500" />
              <span>لم تصدر بوليصة شحن بعد</span>
            </span>
          )}

          {confirmSourceLabel && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-black ${
                confirmationState.status === 'confirmed'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                  : confirmationState.status === 'cancelled'
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
                  : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable'
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700/70 text-amber-800 dark:text-amber-300'
                  : 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800/60 text-sky-700 dark:text-sky-300'
              }`}
              title={confirmationState.sublabel || confirmationState.label}
            >
              {confirmationState.status === 'confirmed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : confirmationState.status === 'cancelled' ? (
                <X className="w-3.5 h-3.5 shrink-0" />
              ) : confirmationState.status === 'help_requested' || confirmationState.status === 'unreachable' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{confirmSourceLabel}</span>
            </span>
          )}

          {confirmationState.isCancelled && confirmationState.helpRequested && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/70 text-amber-800 dark:text-amber-300 text-xs font-black">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>طلب مساعدة قبل الإلغاء</span>
            </span>
          )}

          {dossier.waybillNumber && (
            <button
              type="button"
              onClick={() =>
                triggerCopy(
                  `https://bosta.co/tracking-shipments?shipment-number=${encodeURIComponent(
                    dossier.waybillNumber
                  )}`,
                  'bosta_track_url'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              title="نسخ رابط تتبع الشحنة المباشر"
            >
              {copiedKey === 'bosta_track_url' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600 dark:text-emerald-400">تم نسخ رابط التتبع</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-indigo-500" />
                  <span>نسخ رابط تتبع الشحنة</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigateTab && (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('tracking')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition-colors cursor-pointer"
              >
                <FileSearch className="w-3.5 h-3.5" />
                <span>سجل التدقيق</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('financials')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                <span>المعادلة المالية</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => triggerCopy(buildSummaryText(), 'dossier_summary')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
            title="نسخ ملخص ملف العمليات 360° بالكامل"
          >
            {copiedKey === 'dossier_summary' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-600 dark:text-emerald-400">تم نسخ التقرير</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ التقرير 360°</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrintDossier360}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold transition-colors cursor-pointer"
            title="طباعة أو حفظ PDF لملف عمليات الأوردر 360°"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>طباعة 360°</span>
          </button>
        </div>
      </div>

      {/* 1. Lifecycle Progress Strip (Interactive Click-to-Filter) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="text-xs font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
            <span>مسار الأوردر المالي واللوجستي</span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className={`font-bold ${toneTextClass}`}>{badgeMeta.label}</span>
            {isExchangeShipmentType(
              dossier.sheetRow?.sheetType,
              dossier.sheetRow?.oldType,
              dossier.order?.shipmentType,
              dossier.order?.orderType,
              dossier.order?.bostaDeliveryType
            ) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                {isPickAndChooseShipmentType(dossier.sheetRow?.sheetType, dossier.sheetRow?.oldType)
                  ? '📦 تسليم جزئي'
                  : '🔄 تبديل / استبدال'}
              </span>
            )}
            {(dossier.sheetRow?.isCustomerReturnPickup ||
              isCustomerReturnPickupShipmentType(
                dossier.sheetRow?.sheetType,
                dossier.sheetRow?.oldType,
                dossier.order?.shipmentType,
                dossier.order?.orderType,
                dossier.order?.bostaDeliveryType
              )) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                ↩️ استرجاع من العميل (CRP / صيانة)
              </span>
            )}
            {(dossier.sheetRow?.isCarrierOnlinePayment ||
              (dossier.sheetRow?.onlinePaymentAmount || 0) > 0) && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                💳 دفع أونلاين لشركة الشحن
                {(dossier.sheetRow?.onlinePaymentAmount || 0) > 0
                  ? ` (${formatEgp(dossier.sheetRow!.onlinePaymentAmount!)})`
                  : ''}
              </span>
            )}
            {(dossier.sheetRow?.pointsCreditsUsed || 0) > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
                {dossier.sheetRow?.pointsUsageMode === 'partial_points_cod_diff'
                  ? `⭐ نقاط (${formatEgp(dossier.sheetRow.pointsCreditsUsed!)}) + فرق من التحصيل (${formatEgp(dossier.sheetRow.codFeeDifferenceDeducted || 0)})`
                  : `⭐ خصم مصاريف من النقاط (${formatEgp(dossier.sheetRow!.pointsCreditsUsed!)})`}
              </span>
            )}
          </div>
          {dossier.cashoutId ? (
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
          ) : (
            <span className="text-[10px] font-bold text-slate-400">
              اضغط على أي مرحلة لفلترة العمليات المرتبطة بها
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {dossier.lifecycleSteps.map((step, idx) => {
            const isSelected = selectedStepId === step.id;
            return (
              <button
                type="button"
                key={step.id}
                onClick={() => {
                  if (isSelected) {
                    setSelectedStepId(null);
                    setActiveCategory('all');
                  } else {
                    setSelectedStepId(step.id);
                    setActiveCategory(mapStepIdToFilterCategory(step.id));
                  }
                }}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-bold transition-all text-right cursor-pointer ${
                  isSelected ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900' : ''
                } ${
                  step.alert
                    ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                    : step.done
                    ? 'border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500 hover:border-slate-300'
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
              </button>
            );
          })}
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

      {/* 6. Unified Chronological 360° Operations Timeline with Interactive Filter/Search/Sort Options */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-slate-900 dark:text-white">
                سجل العمليات الكامل للأوردر ({dossier.timeline.length} عملية مربوطة)
              </span>
              {activeCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveCategory('all');
                    setSelectedStepId(null);
                  }}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  إعادة تعيين الفلتر
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="بحث في العمليات أو البوليصة..."
                  className="pr-8 pl-3 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500 w-44 sm:w-56"
                />
              </div>

              <button
                type="button"
                onClick={() => setSortNewestFirst(prev => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                title="تغيير ترتيب العرض الزمني"
              >
                <ArrowUpDown className="w-3 h-3 text-indigo-500" />
                <span>{sortNewestFirst ? 'الأحدث أولاً' : 'الأقدم أولاً'}</span>
              </button>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400 ml-1" />
            {(
              [
                { id: 'all', label: 'الكل', count: categoryCounts.all },
                { id: 'order_confirm', label: 'الأوردر والتأكيد', count: categoryCounts.order_confirm },
                { id: 'shipping', label: 'الشحن والبوليصة', count: categoryCounts.shipping },
                { id: 'financials', label: 'التحصيل والتسويات', count: categoryCounts.financials },
                { id: 'bank_treasury', label: 'البنك والخزينة', count: categoryCounts.bank_treasury },
                { id: 'audit', label: 'سجل التدقيق', count: categoryCounts.audit }
              ] as Array<{ id: TimelineFilterCategory; label: string; count: number }>
            ).map(tab => (
              <button
                type="button"
                key={tab.id}
                onClick={() => {
                  setActiveCategory(tab.id);
                  setSelectedStepId(null);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  activeCategory === tab.id
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono tabular-nums ${
                    activeCategory === tab.id
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {filteredTimeline.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
            <div>
              {dossier.timeline.length === 0
                ? 'لا توجد عمليات مالية أو شحن مسجّلة لهذا الأوردر بعد — ارفع شيتات شركة الشحن في كاشف التحصيلات ليتم الربط تلقائياً.'
                : 'لا توجد عمليات مطابقة للفلتر أو البحث الحالي.'}
            </div>
            {activeCategory !== 'all' || searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all');
                  setSelectedStepId(null);
                  setSearchQuery('');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 font-bold text-xs cursor-pointer"
              >
                عرض جميع العمليات ({dossier.timeline.length})
              </button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTimeline.map(ev => {
              const Icon = getEventIcon(ev.stage);
              const iconTone =
                ev.status === 'done'
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                  : ev.status === 'error'
                  ? 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40'
                  : ev.status === 'warning'
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40'
                  : 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40';

              const copyableRef = ev.trackingNumber || ev.reference;

              return (
                <div
                  key={ev.id}
                  className="px-3.5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${iconTone}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {getStageLabelAr(ev.stage)}
                        </span>
                        <span>{ev.title}</span>
                        {ev.badge && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60">
                            {ev.badge}
                          </span>
                        )}
                      </div>
                      {ev.subtitle && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {ev.subtitle}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                        {(ev.timestampIso || ev.date) && (
                          <span className="font-mono tabular-nums">
                            🕒 {formatEventTimestamp(ev.timestampIso, ev.date)}
                          </span>
                        )}
                        {ev.actor && (
                          <span>
                            بواسطة: <strong className="text-slate-600 dark:text-slate-300">{ev.actor}</strong>
                          </span>
                        )}
                        {copyableRef && (
                          <button
                            type="button"
                            onClick={() => triggerCopy(copyableRef, `ref_${ev.id}`)}
                            className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-mono cursor-pointer"
                            title="نسخ المرجع / البوليصة"
                          >
                            {copiedKey === `ref_${ev.id}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-600">تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>#{copyableRef}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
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
