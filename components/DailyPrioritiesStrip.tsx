import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  CheckCircle2,
  Landmark,
  Package,
  Scale,
  ShieldAlert,
  Ticket
} from 'lucide-react';
import { CodClaimCategory, CodClaimTicket } from '../types';
import { TwoWayCodAuditResult } from '../utils/codReconciliation';

export interface DailyPriorityAction {
  id: string;
  title: string;
  subtitle: string;
  amount: number;
  count: number;
  severity: 'critical' | 'high' | 'medium';
  targetTab: string;
  claimCategory?: CodClaimCategory;
}

interface DailyPrioritiesStripProps {
  auditResult: TwoWayCodAuditResult;
  claimTickets: CodClaimTicket[];
  hasUploadedFiles: boolean;
  onJumpToTab: (tab: string) => void;
  onQuickCreateClaim?: (priority: DailyPriorityAction) => void;
}

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

export const DailyPrioritiesStrip: React.FC<DailyPrioritiesStripProps> = ({
  auditResult,
  claimTickets,
  hasUploadedFiles,
  onJumpToTab,
  onQuickCreateClaim
}) => {
  const priorities = useMemo<DailyPriorityAction[]>(() => {
    const items: DailyPriorityAction[] = [];
    const { totals, cashoutForensicSummary } = auditResult;

    if (cashoutForensicSummary.bankRejectedCount > 0 || totals.bankMissingDepositAmount > 0) {
      const missingAmt = Math.round(totals.bankMissingDepositAmount * 100) / 100;
      const missingCount = totals.bankMissingDepositCount;
      if (missingAmt > 0 || missingCount > 0) {
        items.push({
          id: 'prio_bank_missing',
          title:
            cashoutForensicSummary.bankRejectedCount > 0
              ? 'إشعارات بنك مرفوضة / مبالغ لم تدخل الحساب'
              : 'دفعات تحصيل لم تظهر بكشف البنك',
          subtitle: `${missingCount} دفعة تحتاج فحص إشعار البنك فوراً`,
          amount: missingAmt,
          count: missingCount,
          severity: 'critical',
          targetTab: 'cashout_audit',
          claimCategory: 'bank_missing_deposit'
        });
      }
    }

    if (totals.collectedUntransferredAmount > 0) {
      items.push({
        id: 'prio_untransferred',
        title: 'مبالغ محصّلة متأخرة التحويل',
        subtitle: `${auditResult.collectedUntransferred.length} شحنة مسلّمة ومحصّلة لم تُحوّل بعد`,
        amount: totals.collectedUntransferredAmount,
        count: auditResult.collectedUntransferred.length,
        severity: 'critical',
        targetTab: 'untransferred',
        claimCategory: 'untransferred_cod'
      });
    }

    if (totals.cashoutShortfallAmount > 0) {
      items.push({
        id: 'prio_cashout_deficit',
        title: 'عجز مالي داخل دفعات Cash-out',
        subtitle: `${totals.cashoutShortfallCount} دفعة محوّلة بأقل من صافي البوالص`,
        amount: totals.cashoutShortfallAmount,
        count: totals.cashoutShortfallCount,
        severity: 'critical',
        targetTab: 'cashout_audit',
        claimCategory: 'cashout_shortfall'
      });
    }

    if (totals.missingCompensationsAmount > 0 || totals.underCompensatedShortfallAmount > 0) {
      const amt = Math.round((totals.missingCompensationsAmount + totals.underCompensatedShortfallAmount) * 100) / 100;
      const cnt = auditResult.missingCompensations.length + totals.underCompensatedCount;
      items.push({
        id: 'prio_missing_comp',
        title: 'تعويضات مفقودة أو ناقصة',
        subtitle: `${cnt} شحنة تالفة أو مفقودة تحتاج مطالبة تعويض`,
        amount: amt,
        count: cnt,
        severity: 'high',
        targetTab: 'missing_comp',
        claimCategory: 'missing_compensation'
      });
    }

    if (totals.uncompensatedRateSizeOverchargeAmount > 0 || totals.returnedInsuranceWithVat > 0) {
      const amt = Math.round((totals.uncompensatedRateSizeOverchargeAmount + totals.returnedInsuranceWithVat) * 100) / 100;
      items.push({
        id: 'prio_fee_overcharge',
        title: 'رسوم شحن وتأمين زائدة بدون تعويض',
        subtitle: `${auditResult.feeAnomalies.length} مخالفة تسعير أو وزن`,
        amount: amt,
        count: auditResult.feeAnomalies.length,
        severity: 'high',
        targetTab: 'fee_anomalies',
        claimCategory: 'fee_overcharge'
      });
    }

    if (totals.stuckReturnsValueAmount > 0 || auditResult.stuckReturns.length > 0) {
      items.push({
        id: 'prio_stuck_returns',
        title: 'مرتجعات محتجزة بفروع الشحن',
        subtitle: `${auditResult.stuckReturns.length} شحنة لم ترجع للمخزن بعد`,
        amount: totals.stuckReturnsValueAmount,
        count: auditResult.stuckReturns.length,
        severity: 'medium',
        targetTab: 'stuck_returns',
        claimCategory: 'stuck_return'
      });
    }

    const overdueClaims = claimTickets.filter(t => {
      if (t.status === 'compensated' || t.status === 'rejected') return false;
      const ms = Date.parse(t.openedAt);
      return Number.isFinite(ms) && (Date.now() - ms) / 86400000 >= 3;
    });
    if (overdueClaims.length > 0) {
      const amt = Math.round(overdueClaims.reduce((s, t) => s + (Number(t.amount) || 0), 0) * 100) / 100;
      items.push({
        id: 'prio_overdue_claims',
        title: 'تذاكر مطالبات متأخرة (+3 أيام)',
        subtitle: `${overdueClaims.length} تذكرة لم يتم الرد عليها أو تعويضها`,
        amount: amt,
        count: overdueClaims.length,
        severity: 'high',
        targetTab: 'claims_tracker'
      });
    }

    return items.sort((a, b) => b.amount - a.amount).slice(0, 4);
  }, [auditResult, claimTickets]);

  if (!hasUploadedFiles && priorities.length === 0) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0b1120] p-4 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
            أولويات التحصيل اليومية (مرتّبة حسب أعلى قيمة مالية معرّضة للضياع)
          </h2>
        </div>
        <button
          type="button"
          onClick={() => onJumpToTab('claims_tracker')}
          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          <Ticket className="w-3.5 h-3.5" />
          <span>سجل المطالبات المفتوحة ({claimTickets.filter(t => t.status !== 'compensated' && t.status !== 'rejected').length})</span>
        </button>
      </div>

      {priorities.length === 0 ? (
        <div className="rounded-xl border border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>ممتاز! لا توجد مبالغ متأخرة أو فروقات مالية عاجلة في الشيتات المرفوعة حالياً.</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {priorities.map(p => (
            <div
              key={p.id}
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2 transition ${
                p.severity === 'critical'
                  ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20'
                  : p.severity === 'high'
                  ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-black text-slate-800 dark:text-slate-100 leading-snug">
                    {p.title}
                  </span>
                  {p.id === 'prio_bank_missing' ? (
                    <Landmark className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  ) : p.id === 'prio_fee_overcharge' ? (
                    <Scale className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  ) : p.id === 'prio_stuck_returns' ? (
                    <Package className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                  )}
                </div>
                <div
                  className={`mt-1 text-lg font-black font-mono tabular-nums ${
                    p.severity === 'critical'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {formatEgp(p.amount)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {p.subtitle}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onJumpToTab(p.targetTab)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-800 dark:text-slate-200 hover:text-emerald-600 cursor-pointer"
                >
                  <span>فحص التفاصيل</span>
                  <ArrowUpLeft className="w-3 h-3" />
                </button>
                {onQuickCreateClaim && p.claimCategory && (
                  <button
                    type="button"
                    onClick={() => onQuickCreateClaim(p)}
                    className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    + فتح مطالبة
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default DailyPrioritiesStrip;
