import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  History,
  Lock,
  Printer,
  ShieldAlert,
  TrendingUp,
  Unlock,
  Users
} from 'lucide-react';
import {
  CodAuditActivityEntry,
  CodBankConfirmationRecord,
  CodLockedPeriod,
  CodPeriodSnapshot,
  Order
} from '../types';
import { TwoWayCodAuditResult } from '../utils/codReconciliation';
import {
  buildCodCashFlowForecast,
  buildHubAndAgentScorecards,
  buildMonthlyVatClosingReport,
  buildPeriodDeltaComparison,
  exportVatClosingExcel,
  formatEgp,
  printVatClosingPdf
} from '../utils/codExecutiveTools';

export type ExecutiveInsightsSubTab =
  | 'forecast'
  | 'vat_closing'
  | 'period_delta'
  | 'scorecards'
  | 'locks_log';

interface CodScorecardsAndForecastPanelProps {
  storeName: string;
  orders: Order[];
  auditResult: TwoWayCodAuditResult;
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
  periodSnapshots: CodPeriodSnapshot[];
  lockedPeriods: CodLockedPeriod[];
  auditLog: CodAuditActivityEntry[];
  initialSubTab?: ExecutiveInsightsSubTab;
  onSaveSnapshot: (label?: string) => void;
  onLockPeriod: (params: { label: string; fromDate: string; toDate: string; notes?: string }) => void;
  onUnlockPeriod: (periodId: string) => void;
  onJumpToWaybill: (trackingKey: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export const CodScorecardsAndForecastPanel: React.FC<CodScorecardsAndForecastPanelProps> = ({
  storeName,
  orders,
  auditResult,
  bankConfirmedCashouts,
  periodSnapshots,
  lockedPeriods,
  auditLog,
  initialSubTab = 'forecast',
  onSaveSnapshot,
  onLockPeriod,
  onUnlockPeriod,
  onJumpToWaybill,
  onNotify
}) => {
  const [subTab, setSubTab] = useState<ExecutiveInsightsSubTab>(initialSubTab);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(() => periodSnapshots[0]?.id || '');
  const [snapshotLabelInput, setSnapshotLabelInput] = useState('');

  // Lock Period Form
  const [lockLabel, setLockLabel] = useState('');
  const [lockFrom, setLockFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [lockTo, setLockTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [lockNotes, setLockNotes] = useState('');
  const [logSearch, setLogSearch] = useState('');

  const forecast = useMemo(
    () => buildCodCashFlowForecast({ auditResult, bankConfirmedCashouts, horizonDays: 14 }),
    [auditResult, bankConfirmedCashouts]
  );

  const vatReport = useMemo(
    () => buildMonthlyVatClosingReport({ auditResult, bankConfirmedCashouts }),
    [auditResult, bankConfirmedCashouts]
  );

  const scorecards = useMemo(
    () => buildHubAndAgentScorecards({ auditResult, orders }),
    [auditResult, orders]
  );

  const activeSnapshot = useMemo(
    () => periodSnapshots.find(s => s.id === selectedSnapshotId) || periodSnapshots[0] || null,
    [periodSnapshots, selectedSnapshotId]
  );

  const deltaReport = useMemo(
    () => buildPeriodDeltaComparison(auditResult, activeSnapshot, bankConfirmedCashouts),
    [auditResult, activeSnapshot, bankConfirmedCashouts]
  );

  const maxForecastDay = Math.max(1, ...forecast.days.map(d => d.totalProjectedInflow));

  const filteredLog = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return auditLog;
    return auditLog.filter(
      item =>
        item.actor.toLowerCase().includes(q) ||
        item.action.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        (item.targetId || '').toLowerCase().includes(q)
    );
  }, [auditLog, logSearch]);

  const handleLockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockFrom || !lockTo || lockFrom > lockTo) {
      onNotify?.('يرجى تحديد نطاق تاريخ صحيح (من تاريخ ≤ إلى تاريخ).', 'error');
      return;
    }
    onLockPeriod({
      label: lockLabel.trim() || `فترة ${lockFrom} إلى ${lockTo}`,
      fromDate: lockFrom,
      toDate: lockTo,
      notes: lockNotes.trim() || undefined
    });
    setLockLabel('');
    setLockNotes('');
  };

  return (
    <div className="p-4 space-y-4">
      {/* Segmented Executive Insights Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'forecast' as const, label: 'توقّع السيولة (7/14 يوم)', Icon: TrendingUp },
            { id: 'vat_closing' as const, label: 'الإقفال المالي و 14% VAT', Icon: Building2 },
            { id: 'period_delta' as const, label: `مقارنة الفترات (${periodSnapshots.length})`, Icon: Camera },
            { id: 'scorecards' as const, label: 'تقييم الفروع والموظفين', Icon: Users },
            { id: 'locks_log' as const, label: `قفل الفترة وسجل المحاسبين (${lockedPeriods.length})`, Icon: Lock }
          ].map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                subTab === item.id
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70'
              }`}
            >
              <item.Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* #9: 7 / 14-DAY CASH FLOW FORECAST */}
      {subTab === 'forecast' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5">
              <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                السيولة المتوقعة خلال 7 أيام
              </div>
              <div className="mt-1 text-2xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatEgp(forecast.total7Days)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                متوسط دورة التحويل: {forecast.avgPayoutLagDays} أيام
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                السيولة المتوقعة خلال 14 يوماً
              </div>
              <div className="mt-1 text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                {formatEgp(forecast.total14Days)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                نسبة التسليم التاريخية: {forecast.historicalDeliveryRate}%
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                دفعات صادرة بانتظار البنك + محصّل بلا تحويل
              </div>
              <div className="mt-1 text-lg font-black font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                {formatEgp(forecast.confirmedCashoutsPendingBank + forecast.collectedUntransferredPool)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                أعلى موثوقية (مُحصّلة فعلياً)
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                شحنات جارية مرجّحة بالتسليم
              </div>
              <div className="mt-1 text-lg font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {formatEgp(forecast.weightedInTransitPool)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                مرجّحة بنسبة التسليم الفعلية للشيت
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <h3 className="text-xs font-black text-slate-900 dark:text-white">
                التدفق النقدي البنكي المتوقع يومياً (14 يوم قادمة)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                    <th className="py-2.5 px-3 font-bold">اليوم والتاريخ</th>
                    <th className="py-2.5 px-3 font-bold">دفعات صادرة منتظرة</th>
                    <th className="py-2.5 px-3 font-bold">محصّل لم يُحوّل</th>
                    <th className="py-2.5 px-3 font-bold">جاري مرجّح</th>
                    <th className="py-2.5 px-3 font-bold">الإجمالي المتوقع</th>
                    <th className="py-2.5 px-3 font-bold w-48">مؤشر التدفق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {forecast.days.map(d => {
                    const pct = Math.round((d.totalProjectedInflow / maxForecastDay) * 100);
                    return (
                      <tr key={d.dateIso} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 font-sans font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          <span>{d.dateLabel}</span>
                          <span className="text-[10px] font-mono text-slate-400 mr-1.5">{d.dateIso}</span>
                        </td>
                        <td className="py-2 px-3 text-indigo-600 dark:text-indigo-400">
                          {d.pendingBankCashouts > 0 ? formatEgp(d.pendingBankCashouts) : '-'}
                        </td>
                        <td className="py-2 px-3 text-emerald-700 dark:text-emerald-400">
                          {d.collectedUntransferredNet > 0 ? formatEgp(d.collectedUntransferredNet) : '-'}
                        </td>
                        <td className="py-2 px-3 text-amber-600 dark:text-amber-400">
                          {d.weightedInTransitNet > 0 ? formatEgp(d.weightedInTransitNet) : '-'}
                        </td>
                        <td className="py-2 px-3 font-black text-slate-900 dark:text-white">
                          {formatEgp(d.totalProjectedInflow)}
                        </td>
                        <td className="py-2 px-3">
                          <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                              style={{ width: `${Math.max(pct, d.totalProjectedInflow > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* #4: MONTHLY FINANCIAL & 14% VAT CLOSING REPORT */}
      {subTab === 'vat_closing' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                تقرير الإقفال المالي وضريبة القيمة المضافة (14% VAT)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                تجميع شهري لكل شركة شحن: إجمالي COD، صافي الشحن، التأمين والفتح، ضريبة 14% VAT، التعويضات، والتحويلات المؤكدة بالبنك.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={vatReport.rows.length === 0}
                onClick={() => {
                  exportVatClosingExcel(vatReport, storeName);
                  onNotify?.('تم تصدير تقرير الإقفال والـ VAT بصيغة Excel.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير Excel</span>
              </button>
              <button
                type="button"
                disabled={vatReport.rows.length === 0}
                onClick={() => {
                  const ok = printVatClosingPdf(vatReport, storeName);
                  if (!ok) onNotify?.('تعذر فتح نافذة الطباعة.', 'error');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة / PDF</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            {vatReport.rows.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-500">
                ارفع شيتات الشحن لتوليد تقرير الإقفال الشهري والضريبي تلقائياً.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                      <th className="py-2.5 px-3 font-bold">الشهر</th>
                      <th className="py-2.5 px-3 font-bold">الشركة</th>
                      <th className="py-2.5 px-3 font-bold text-center">البوالص (مسلم/مرتجع)</th>
                      <th className="py-2.5 px-3 font-bold">إجمالي COD</th>
                      <th className="py-2.5 px-3 font-bold">شحن قبل الضريبة</th>
                      <th className="py-2.5 px-3 font-bold">تأمين / فتح</th>
                      <th className="py-2.5 px-3 font-bold">ضريبة 14% VAT</th>
                      <th className="py-2.5 px-3 font-bold">إجمالي المصاريف</th>
                      <th className="py-2.5 px-3 font-bold">تعويضات</th>
                      <th className="py-2.5 px-3 font-bold">الصافي المتوقع</th>
                      <th className="py-2.5 px-3 font-bold">المؤكد بالبنك</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {vatReport.rows.map(r => (
                      <tr key={`${r.periodKey}_${r.carrierName}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{r.periodKey}</td>
                        <td className="py-2.5 px-3 font-sans font-bold text-slate-700 dark:text-slate-200">{r.carrierName}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-bold">{r.ordersCount}</span>
                          <span className="text-[10px] text-slate-400 mr-1">({r.deliveredCount}/{r.returnedCount})</span>
                        </td>
                        <td className="py-2.5 px-3 font-bold">{formatEgp(r.grossCod)}</td>
                        <td className="py-2.5 px-3">{formatEgp(r.shippingAndOtherFeesExclVat)}</td>
                        <td className="py-2.5 px-3 text-slate-500">{formatEgp(r.insuranceFees + r.openingFees)}</td>
                        <td className="py-2.5 px-3 font-bold text-indigo-600 dark:text-indigo-400">{formatEgp(r.vat14Amount)}</td>
                        <td className="py-2.5 px-3 font-bold text-rose-600 dark:text-rose-400">{formatEgp(r.totalFeesInclVat)}</td>
                        <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400">{formatEgp(r.compensationsAmount)}</td>
                        <td className="py-2.5 px-3 font-black">{formatEgp(r.netExpectedPayout)}</td>
                        <td className="py-2.5 px-3 font-black text-emerald-700 dark:text-emerald-400">{formatEgp(r.bankConfirmedTransfers)}</td>
                      </tr>
                    ))}
                    <tr className="bg-emerald-50/70 dark:bg-emerald-950/30 font-black border-t-2 border-emerald-200 dark:border-emerald-800">
                      <td className="py-2.5 px-3 font-sans" colSpan={2}>الإجمالي العام</td>
                      <td className="py-2.5 px-3 text-center">
                        {vatReport.totals.ordersCount} ({vatReport.totals.deliveredCount}/{vatReport.totals.returnedCount})
                      </td>
                      <td className="py-2.5 px-3">{formatEgp(vatReport.totals.grossCod)}</td>
                      <td className="py-2.5 px-3">{formatEgp(vatReport.totals.shippingAndOtherFeesExclVat)}</td>
                      <td className="py-2.5 px-3">{formatEgp(vatReport.totals.insuranceFees + vatReport.totals.openingFees)}</td>
                      <td className="py-2.5 px-3 text-indigo-700 dark:text-indigo-300">{formatEgp(vatReport.totals.vat14Amount)}</td>
                      <td className="py-2.5 px-3 text-rose-700 dark:text-rose-300">{formatEgp(vatReport.totals.totalFeesInclVat)}</td>
                      <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-300">{formatEgp(vatReport.totals.compensationsAmount)}</td>
                      <td className="py-2.5 px-3">{formatEgp(vatReport.totals.netExpectedPayout)}</td>
                      <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-300">{formatEgp(vatReport.totals.bankConfirmedTransfers)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* #2: PERIOD DELTA COMPARISON */}
      {subTab === 'period_delta' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={snapshotLabelInput}
                onChange={e => setSnapshotLabelInput(e.target.value)}
                placeholder="اسم اللقطة (مثال: قبل تسوية نهاية الأسبوع)"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-64"
              />
              <button
                type="button"
                disabled={auditResult.sheetRows.length === 0}
                onClick={() => {
                  onSaveSnapshot(snapshotLabelInput);
                  setSnapshotLabelInput('');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>حفظ لقطة الوضع الحالي للمقارنة</span>
              </button>
            </div>

            {periodSnapshots.length > 0 && (
              <select
                value={activeSnapshot?.id || ''}
                onChange={e => setSelectedSnapshotId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
              >
                {periodSnapshots.map(s => (
                  <option key={s.id} value={s.id}>
                    المقارنة مع: {s.label} ({new Date(s.createdAt).toLocaleDateString('ar-EG')})
                  </option>
                ))}
              </select>
            )}
          </div>

          {!deltaReport.hasPrevious ? (
            <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              لم يتم حفظ أي لقطة فترة سابقة بعد. اضغط «حفظ لقطة الوضع الحالي للمقارنة» الآن ثم عند رفع شيتات جديدة ستظهر كل الفروقات وتغييرات المصاريف تلقائياً.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5">
                  <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>خرجت من «متحصل بلا تحويل» وتمت تسويتها</span>
                  </div>
                  <div className="mt-1 text-xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatEgp(deltaReport.newlySettledAmount)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {deltaReport.newlySettledRows.length} بوليصة تحولت لمطابق
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-3.5">
                  <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>بوالص جديدة تحولت إلى «متحصل بلا تحويل»</span>
                  </div>
                  <div className="mt-1 text-xl font-black font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {formatEgp(deltaReport.newlyUntransferredAmount)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {deltaReport.newlyUntransferredRows.length} بوليصة جديدة
                  </div>
                </div>

                <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-3.5">
                  <div className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
                    زيادات بأثر رجعي في رسوم الشحن
                  </div>
                  <div className="mt-1 text-xl font-black font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    +{formatEgp(deltaReport.retroactiveFeeHikesTotal)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {deltaReport.retroactiveFeeHikes.length} بوليصة زادت مصاريفها
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3.5">
                  <div className="text-[11px] font-bold text-slate-500">
                    بوالص اختفت من الشيت الحالي
                  </div>
                  <div className="mt-1 text-xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                    {deltaReport.disappearedTrackingKeys.length} بوليصة
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    تغير المؤكد بالبنك: {deltaReport.bankConfirmedDelta >= 0 ? '+' : ''}
                    {formatEgp(deltaReport.bankConfirmedDelta)}
                  </div>
                </div>
              </div>

              {deltaReport.retroactiveFeeHikes.length > 0 && (
                <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 overflow-hidden">
                  <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/30 text-xs font-black text-rose-800 dark:text-rose-300">
                    تنبيه: زيادات رسوم بأثر رجعي مقارنة باللقطة السابقة ({deltaReport.retroactiveFeeHikes.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                        <tr>
                          <th className="py-2 px-3">البوليصة</th>
                          <th className="py-2 px-3">العميل</th>
                          <th className="py-2 px-3">الرسوم السابقة</th>
                          <th className="py-2 px-3">الرسوم الحالية</th>
                          <th className="py-2 px-3">الزيادة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                        {deltaReport.retroactiveFeeHikes.slice(0, 40).map(h => (
                          <tr key={h.trackingKey}>
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() => onJumpToWaybill(h.trackingKey)}
                                className="font-black text-indigo-600 hover:underline cursor-pointer"
                              >
                                {h.trackingKey}
                              </button>
                            </td>
                            <td className="py-2 px-3 font-sans">{h.customerName || '-'}</td>
                            <td className="py-2 px-3">{formatEgp(h.prevFees)}</td>
                            <td className="py-2 px-3 font-bold">{formatEgp(h.currentFees)}</td>
                            <td className="py-2 px-3 font-black text-rose-600">+{formatEgp(h.diff)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* #5: HUB & CONFIRMATION AGENT SCORECARDS */}
      {subTab === 'scorecards' && (
        <div className="space-y-5">
          {/* Carrier Hubs Scorecard */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-indigo-600" />
                <span>1. بطاقة أداء فروع ومحطات شركة الشحن ({scorecards.hubs.length})</span>
              </h3>
            </div>
            {scorecards.hubs.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-500">لا توجد بيانات فروع بالشيتات بعد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                      <th className="py-2.5 px-3 font-bold">الفرع / المحافظة</th>
                      <th className="py-2.5 px-3 font-bold text-center">إجمالي الشحنات</th>
                      <th className="py-2.5 px-3 font-bold text-center">نسبة التسليم</th>
                      <th className="py-2.5 px-3 font-bold text-center">مرتجع بلا محاولات</th>
                      <th className="py-2.5 px-3 font-bold text-center">مرتجعات عالقة</th>
                      <th className="py-2.5 px-3 font-bold">شحن محروق</th>
                      <th className="py-2.5 px-3 font-bold text-center">متوسط التحويل</th>
                      <th className="py-2.5 px-3 font-bold">التقييم والتوصية</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {scorecards.hubs.slice(0, 40).map(h => (
                      <tr key={h.hubName} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 font-sans font-bold text-slate-900 dark:text-white">{h.hubName}</td>
                        <td className="py-2 px-3 text-center">
                          {h.totalOrders} <span className="text-[10px] text-slate-400">({h.deliveredCount}/{h.returnedCount})</span>
                        </td>
                        <td className="py-2 px-3 text-center font-black">
                          <span className={h.deliveryRatePct < 60 ? 'text-rose-600' : h.deliveryRatePct < 75 ? 'text-amber-600' : 'text-emerald-600'}>
                            {h.deliveryRatePct}%
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-bold text-rose-600">{h.zeroAttemptReturns || '-'}</td>
                        <td className="py-2 px-3 text-center font-bold text-amber-600">{h.stuckReturns || '-'}</td>
                        <td className="py-2 px-3 font-bold text-rose-600">{formatEgp(h.burnedFees)}</td>
                        <td className="py-2 px-3 text-center">{h.avgPayoutLagDays !== null ? `${h.avgPayoutLagDays} ي` : '-'}</td>
                        <td className="py-2 px-3 font-sans text-[11px]">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-bold mr-1 ${
                              h.riskLevel === 'critical'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : h.riskLevel === 'watch'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {h.hint}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Staff Confirmation Scorecard */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-600" />
                <span>2. بطاقة أداء موظفي التأكيد والمبيعات ({scorecards.agents.length})</span>
              </h3>
            </div>
            {scorecards.agents.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-500">لا توجد بيانات موظفين مسجلين على الطلبات.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                      <th className="py-2.5 px-3 font-bold">الموظف</th>
                      <th className="py-2.5 px-3 font-bold text-center">إجمالي الطلبات</th>
                      <th className="py-2.5 px-3 font-bold text-center">مسلّم / مرتجع</th>
                      <th className="py-2.5 px-3 font-bold text-center">نسبة المرتجع</th>
                      <th className="py-2.5 px-3 font-bold text-center">أخطاء COD</th>
                      <th className="py-2.5 px-3 font-bold">شحن محروق</th>
                      <th className="py-2.5 px-3 font-bold">صافي التحصيل المحقق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    {scorecards.agents.map(a => (
                      <tr key={a.agentName} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2 px-3 font-sans font-bold text-slate-900 dark:text-white">{a.agentName}</td>
                        <td className="py-2 px-3 text-center font-bold">{a.totalOrders}</td>
                        <td className="py-2 px-3 text-center">
                          <span className="text-emerald-600 font-bold">{a.deliveredCount}</span> /{' '}
                          <span className="text-rose-600 font-bold">{a.returnedCount}</span>
                        </td>
                        <td className="py-2 px-3 text-center font-black">
                          <span className={a.returnRatePct >= 35 ? 'text-rose-600' : a.returnRatePct >= 22 ? 'text-amber-600' : 'text-emerald-600'}>
                            {a.returnRatePct}%
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-bold text-amber-600">{a.wrongCodErrorsCount || '-'}</td>
                        <td className="py-2 px-3 font-bold text-rose-600">{formatEgp(a.burnedFees)}</td>
                        <td className="py-2 px-3 font-black text-emerald-700 dark:text-emerald-400">{formatEgp(a.collectedNetValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* #10: AUDIT PERIOD LOCK & ACCOUNTANT ACTIVITY LOG */}
      {subTab === 'locks_log' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Lock Period Card */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-4">
            <div>
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-amber-600" />
                <span>إقفال وحماية الفترات المحاسبية (Period Lock)</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                أي فترة مقفلة تمنع إلغاء تأكيدات البنك أو عكس الدفعات أو تعديل الربط داخل نطاق تواريخها لحماية الإقفال الشهري.
              </p>
            </div>

            <form onSubmit={handleLockSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">اسم الفترة</label>
                <input
                  type="text"
                  value={lockLabel}
                  onChange={e => setLockLabel(e.target.value)}
                  placeholder="مثال: إقفال شهر نوفمبر 2026"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={lockFrom}
                  onChange={e => setLockFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={lockTo}
                  onChange={e => setLockTo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-amber-600 text-white text-xs font-bold hover:opacity-90 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>قفل الفترة ومنع التعديل بأثر رجعي</span>
                </button>
              </div>
            </form>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {lockedPeriods.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-4">لا توجد فترات مقفلة حالياً.</div>
              ) : (
                lockedPeriods.map(p => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50 text-xs"
                  >
                    <div>
                      <div className="font-black text-slate-900 dark:text-white flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        <span>{p.label}</span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {p.fromDate} ← {p.toDate} · بواسطة {p.lockedBy || 'المحاسب'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUnlockPeriod(p.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold hover:bg-slate-100 cursor-pointer"
                    >
                      <Unlock className="w-3 h-3" />
                      <span>فك القفل</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Accountant Activity Log */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <History className="w-4 h-4 text-indigo-600" />
                <span>سجل حركات المحاسبين والاعتمادات ({filteredLog.length})</span>
              </h3>
              <input
                type="text"
                value={logSearch}
                onChange={e => setLogSearch(e.target.value)}
                placeholder="بحث بالمحاسب أو الدفعة..."
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px]"
              />
            </div>

            <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
              {filteredLog.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-8">
                  <Activity className="w-6 h-6 mx-auto mb-1 opacity-50" />
                  سيتم تسجيل كل تأكيد بنكي، ربط يدوي، قفل فترة، أو مطالبة تلقائياً هنا.
                </div>
              ) : (
                filteredLog.map(entry => (
                  <div
                    key={entry.id}
                    className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-slate-900 dark:text-white">{entry.action}</span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-400">
                        {new Date(entry.timestamp).toLocaleString('ar-EG')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{entry.detail}</div>
                    <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold mt-0.5 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{entry.actor}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CodScorecardsAndForecastPanel;
