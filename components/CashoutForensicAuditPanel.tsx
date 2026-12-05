import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  Clipboard,
  Eye,
  FileSpreadsheet,
  FileText,
  Ghost,
  Landmark,
  Lock,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  Users
} from 'lucide-react';
import {
  BankStatementRow,
  CashoutForensicAuditEntry,
  CashoutForensicSummary,
  TwoWayCodAuditResult
} from '../utils/codReconciliation';
import {
  CodBankConfirmationRecord,
  CodLockedPeriod,
  CodPlatformTreasuryAccount,
  CodPlatformTreasuryTransaction,
  Settings,
  TreasuryAccount
} from '../types';
import {
  buildCashoutMerchantBreakdown,
  isDateLockedByPeriods
} from '../utils/codExecutiveTools';

interface CashoutForensicAuditPanelProps {
  summary: CashoutForensicSummary;
  searchQuery: string;
  onInspectCashoutId: (cashoutId: string) => void;
  onJumpToWaybill: (trackingKey: string) => void;
  onUploadBankStatement: () => void;
  bankConfirmedCashouts?: Record<string, CodBankConfirmationRecord>;
  treasuryAccounts?: TreasuryAccount[];
  platformTreasuryAccounts?: CodPlatformTreasuryAccount[];
  platformTreasuryTransactions?: CodPlatformTreasuryTransaction[];
  storeName?: string;
  storeWalletBalance?: number;
  onPayoutMerchantFromPlatformTreasury?: (params: {
    accountId: string;
    amount: number;
    reference?: string;
    note?: string;
  }) => void;
  auditResult?: TwoWayCodAuditResult;
  settings?: Settings;
  lockedPeriods?: CodLockedPeriod[];
  autoDepositOnBankMatch?: boolean;
  autoDepositTreasuryId?: string;
  onToggleAutoDepositOnBankMatch?: (enabled: boolean, treasuryId?: string) => void;
  onManualLinkBankRow?: (bankRowId: string, cashoutIds: string | string[]) => void;
  onBatchLinkBankMatches?: (links: Array<{ bankRowId: string; cashoutIds: string[] }>) => void;
  onOpenPasteBankSms?: () => void;
  onPreviewBankAttachment?: (params: {
    cashoutId?: string;
    forensic?: CashoutForensicAuditEntry;
    bankRow?: BankStatementRow;
  }) => void;
  onConfirmAndDepositCashout?: (entry: CashoutForensicAuditEntry, treasuryAccountId?: string) => void;
  onOpenClaimForCashout?: (entry: CashoutForensicAuditEntry) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

type ForensicSubView =
  | 'all'
  | 'cashouts'
  | 'platform_treasury'
  | 'phantom'
  | 'dvc'
  | 'cycles'
  | 'bank';

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

export const CashoutForensicAuditPanel: React.FC<CashoutForensicAuditPanelProps> = ({
  summary,
  searchQuery,
  onInspectCashoutId,
  onJumpToWaybill,
  onUploadBankStatement,
  bankConfirmedCashouts = {},
  treasuryAccounts = [],
  platformTreasuryAccounts = [],
  platformTreasuryTransactions = [],
  storeName = 'المتجر',
  storeWalletBalance,
  onPayoutMerchantFromPlatformTreasury,
  auditResult,
  settings,
  lockedPeriods = [],
  autoDepositOnBankMatch = true,
  autoDepositTreasuryId,
  onToggleAutoDepositOnBankMatch,
  onManualLinkBankRow,
  onBatchLinkBankMatches,
  onOpenPasteBankSms,
  onPreviewBankAttachment,
  onConfirmAndDepositCashout,
  onOpenClaimForCashout,
  onNotify
}) => {
  const [subView, setSubView] = useState<ForensicSubView>('all');
  const [showOnlyProblemCashouts, setShowOnlyProblemCashouts] = useState(false);
  const [showOutsideRangePhantoms, setShowOutsideRangePhantoms] = useState(false);
  const [expandedMerchantCashoutId, setExpandedMerchantCashoutId] = useState<string | null>(null);
  const [payoutAccountId, setPayoutAccountId] = useState<string | null>(null);
  const [payoutAmountInput, setPayoutAmountInput] = useState('');
  const [payoutRefInput, setPayoutRefInput] = useState('');
  const [payoutNoteInput, setPayoutNoteInput] = useState('');
  const [selectedDepositTreasuryId, setSelectedDepositTreasuryId] = useState<string>(() => {
    if (autoDepositTreasuryId) return autoDepositTreasuryId;
    return platformTreasuryAccounts[0]?.id || '';
  });
  const activeTreasuryId =
    autoDepositTreasuryId || selectedDepositTreasuryId || platformTreasuryAccounts[0]?.id || '';

  const platformTreasuryBreakdown = useMemo(() => {
    const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
    const totalBankBalance = r2(
      platformTreasuryAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
    );
    const totalCarrierDeposited = r2(
      platformTreasuryAccounts.reduce((s, a) => s + (Number(a.totalDeposited) || 0), 0)
    );
    const totalPaidOutToMerchants = r2(
      platformTreasuryAccounts.reduce((s, a) => s + (Number(a.totalPaidOutToMerchants) || 0), 0)
    );

    const depositedCashoutIds = new Set<string>();
    Object.values(bankConfirmedCashouts).forEach(rec => {
      if (rec?.treasuryTxId && rec.cashoutId) {
        depositedCashoutIds.add(rec.cashoutId.trim().toUpperCase());
      }
    });
    platformTreasuryTransactions.forEach(tx => {
      if (tx.type === 'carrier_deposit' && tx.cashoutId) {
        depositedCashoutIds.add(tx.cashoutId.trim().toUpperCase());
      }
    });

    let merchantTariffNetEarned = 0;
    let carrierActualNetForLinked = 0;
    let prepaidShippingPointsTotal = 0;
    let linkedDepositedOrderCount = 0;
    let unlinkedDepositedNet = 0;
    let unlinkedDepositedOrderCount = 0;

    if (auditResult && depositedCashoutIds.size > 0) {
      auditResult.sheetRows.forEach(row => {
        if (row.category === 'duplicate') return;
        const cid = (row.sheetCashoutId || '').trim().toUpperCase();
        if (!cid || !depositedCashoutIds.has(cid)) return;
        if (row.matchedOrder) {
          linkedDepositedOrderCount += 1;
          const tariffNet =
            row.expectation && Number.isFinite(row.expectation.expectedNetPayout)
              ? row.expectation.expectedNetPayout
              : row.sheetNetPayout;
          merchantTariffNetEarned += tariffNet;
          carrierActualNetForLinked += row.sheetNetPayout;
          prepaidShippingPointsTotal += row.expectation?.prepaidShippingPointsUsed || 0;
        } else {
          unlinkedDepositedOrderCount += 1;
          unlinkedDepositedNet += row.sheetNetPayout;
        }
      });
    }

    merchantTariffNetEarned = r2(merchantTariffNetEarned);
    carrierActualNetForLinked = r2(carrierActualNetForLinked);
    prepaidShippingPointsTotal = r2(prepaidShippingPointsTotal);
    unlinkedDepositedNet = r2(unlinkedDepositedNet);
    const platformShippingSpread = r2(carrierActualNetForLinked + prepaidShippingPointsTotal - merchantTariffNetEarned);
    const merchantWithdrawableReserved = r2(
      Math.max(0, merchantTariffNetEarned - totalPaidOutToMerchants)
    );
    const platformFreeBalance = r2(totalBankBalance - merchantWithdrawableReserved);

    return {
      totalBankBalance,
      totalCarrierDeposited,
      totalPaidOutToMerchants,
      merchantTariffNetEarned,
      carrierActualNetForLinked,
      prepaidShippingPointsTotal,
      platformShippingSpread,
      merchantWithdrawableReserved,
      platformFreeBalance,
      linkedDepositedOrderCount,
      unlinkedDepositedNet,
      unlinkedDepositedOrderCount,
      depositedCashoutCount: depositedCashoutIds.size
    };
  }, [platformTreasuryAccounts, platformTreasuryTransactions, bankConfirmedCashouts, auditResult]);

  const q = searchQuery.trim().toLowerCase();

  const filteredCashouts = useMemo(() => {
    return summary.cashoutAudits.filter(c => {
      if (showOnlyProblemCashouts) {
        const isIssue =
          c.verdict === 'short_cashout_deficit' ||
          c.bankMatchStatus === 'bank_missing_deposit' ||
          c.bankMatchStatus === 'bank_short_deposit';
        if (!isIssue) return false;
      }
      if (!q) return true;
      return (
        c.cashoutId.toLowerCase().includes(q) ||
        c.date.toLowerCase().includes(q) ||
        c.reasonSummary.toLowerCase().includes(q) ||
        (c.bankMatchedRef || '').toLowerCase().includes(q) ||
        (c.bankMatchedDescription || '').toLowerCase().includes(q) ||
        c.suspectedOmittedOrders.some(
          s =>
            s.trackingKey.toLowerCase().includes(q) ||
            (s.pairWithTrackingKey || '').toLowerCase().includes(q) ||
            (s.customerName || '').toLowerCase().includes(q)
        )
      );
    });
  }, [summary.cashoutAudits, showOnlyProblemCashouts, q]);

  const filteredPhantoms = useMemo(() => {
    return summary.phantomCashoutOrders.filter(p => {
      if (!showOutsideRangePhantoms && p.status !== 'phantom_missing_in_tx') return false;
      if (!q) return true;
      return (
        p.trackingKey.toLowerCase().includes(q) ||
        p.sheetCashoutId.toLowerCase().includes(q) ||
        (p.customerName || '').toLowerCase().includes(q) ||
        (p.brandName || '').toLowerCase().includes(q)
      );
    });
  }, [summary.phantomCashoutOrders, showOutsideRangePhantoms, q]);

  const filteredDvc = useMemo(() => {
    if (!q) return summary.deliveriesVsCyclesMismatches;
    return summary.deliveriesVsCyclesMismatches.filter(
      m =>
        m.trackingKey.toLowerCase().includes(q) ||
        (m.customerName || '').toLowerCase().includes(q) ||
        (m.brandName || '').toLowerCase().includes(q) ||
        (m.dropoffCity || '').toLowerCase().includes(q) ||
        (m.cyclesCashoutId || '').toLowerCase().includes(q)
    );
  }, [summary.deliveriesVsCyclesMismatches, q]);

  const filteredBankRows = useMemo(() => {
    if (!q) return summary.bankRows;
    return summary.bankRows.filter(
      b =>
        b.description.toLowerCase().includes(q) ||
        b.reference.toLowerCase().includes(q) ||
        b.date.toLowerCase().includes(q) ||
        (b.matchedCashoutId || '').toLowerCase().includes(q) ||
        String(b.amount).includes(q)
    );
  }, [summary.bankRows, q]);

  const renderVerdictBadge = (c: CashoutForensicAuditEntry) => {
    if (c.verdict === 'short_cashout_deficit') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-black whitespace-nowrap shrink-0">
          <ShieldAlert className="w-3 h-3 shrink-0" />
          <span>عجز {formatEgp(Math.abs(c.unexplainedVariance))}</span>
        </span>
      );
    }
    if (c.verdict === 'verified_exact') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>مطابق 100%</span>
        </span>
      );
    }
    if (c.verdict === 'explained_by_carryover') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold whitespace-nowrap shrink-0">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>مُفسّر بالمرحّل</span>
        </span>
      );
    }
    if (c.verdict === 'surplus_or_partial_cycles') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-bold whitespace-nowrap shrink-0">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>فائض +{formatEgp(c.unexplainedVariance)}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold whitespace-nowrap shrink-0">
        بدون بوالص مربوطة
      </span>
    );
  };

  const renderBankStatusBadge = (c: CashoutForensicAuditEntry) => {
    const confirmedRec = bankConfirmedCashouts[c.cashoutId];
    if (c.bankMatchStatus === 'no_bank_sheet') {
      return (
        <div className="space-y-1">
          {confirmedRec ? (
            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">
              ✓ وصل البنك{confirmedRec.confirmedBy ? ` (${confirmedRec.confirmedBy})` : ''}
            </div>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
              صدر من بوسطة · بانتظار رفع إثبات البنك
            </span>
          )}
        </div>
      );
    }
    if (c.bankMatchStatus === 'bank_rejected_advice') {
      return (
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-black">
            <ShieldAlert className="w-3 h-3 shrink-0" />
            إشعار بنكي مرفوض!
          </span>
          <div className="text-[10px] text-rose-600 dark:text-rose-400 max-w-[190px] truncate" title={c.bankMatchedDescription}>
            {c.bankMatchedDescription || 'رفض من البنك المركزي / ACH'}
          </div>
        </div>
      );
    }
    if (c.bankMatchStatus === 'bank_matched_exact') {
      const matchTag =
        c.bankCombinedCashoutIds && c.bankCombinedCashoutIds.length > 1
          ? 'تحويل مجمّع'
          : c.bankSourceType === 'pdf_ach'
          ? 'إشعار EG-ACH'
          : c.bankSourceType === 'receipt_ocr'
          ? 'إيصال OCR'
          : c.bankSourceType === 'bank_sms'
          ? 'رسالة بنك'
          : c.bankMatchedRef === 'ربط يدوي'
          ? 'ربط يدوي'
          : 'كشف البنك';
      return (
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold whitespace-nowrap">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            <span>{matchTag}</span>
          </span>
          <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {formatEgp(c.bankMatchedAmount ?? c.cashoutAmount)} · {c.bankMatchedDate || '-'}
          </div>
          {c.bankCombinedCashoutIds && c.bankCombinedCashoutIds.length > 1 && (
            <div className="text-[10px] font-mono tabular-nums text-indigo-600 dark:text-indigo-400 font-bold whitespace-nowrap">
              مجمّع: {c.bankCombinedCashoutIds.join(' + ')}
            </div>
          )}
          {c.bankIbanMismatch && (
            <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
              ⚠ تنبيه IBAN غير مطابق
            </div>
          )}
          {confirmedRec && (
            <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              ✓ {confirmedRec.treasuryTxId ? 'مؤكد ومرحّل للخزينة' : confirmedRec.autoConfirmed ? 'مؤكد تلقائياً' : 'مؤكد'}
              {confirmedRec.confirmedBy ? ` · ${confirmedRec.confirmedBy}` : ''}
            </div>
          )}
        </div>
      );
    }
    if (c.bankMatchStatus === 'bank_short_deposit') {
      return (
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-black">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            وصل ناقصاً {formatEgp(Math.abs(c.bankDepositDiff || 0))}
          </span>
          <div className="text-[10px] font-mono tabular-nums text-rose-600 dark:text-rose-400">
            إيداع فعلي: {formatEgp(c.bankMatchedAmount ?? 0)} ({c.bankMatchedDate || '-'})
          </div>
          {c.bankIbanMismatch && (
            <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
              ⚠ تنبيه IBAN غير مطابق
            </div>
          )}
        </div>
      );
    }
    if (c.bankMatchStatus === 'bank_missing_deposit') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-black">
          <ShieldAlert className="w-3 h-3 shrink-0" />
          لم يظهر بكشف البنك!
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-semibold">
        خارج فترة كشف البنك
      </span>
    );
  };

  const hasAnyData =
    summary.cashoutAudits.length > 0 ||
    summary.phantomCashoutOrders.length > 0 ||
    summary.deliveriesVsCyclesMismatches.length > 0 ||
    summary.hasBankStatementSheet;

  if (!hasAnyData) {
    return (
      <div className="py-16 px-6 text-center space-y-3">
        <Landmark className="w-10 h-10 text-slate-400 mx-auto" />
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
          ارفع ملفي Cash Cycles و Transactions (واختيارياً Deliveries وكشف حساب البنك) لتفعيل التدقيق الثلاثي.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
          يقارن المحرك كل دفعة Cash-out ID بمجموع صافي بوالصها والرصيد المرحّل، ويكتشف البوليصة الساقطة داخل الدفعة، والدفعات الوهمية، وتضارب COD بين Deliveries و Cash Cycles، ويطابق التحويلات مع كشف البنك.
        </p>
        <button
          type="button"
          onClick={onUploadBankStatement}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold hover:opacity-90 transition cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>رفع الشيتات أو كشف البنك</span>
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      {/* Top 4 Forensic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setSubView('cashouts');
            setShowOnlyProblemCashouts(summary.shortCashoutCount > 0);
          }}
          className={`text-right rounded-2xl border p-3.5 transition-all duration-150 cursor-pointer ${
            summary.shortCashoutCount > 0
              ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/70'
              : 'bg-white dark:bg-slate-900/80 border-slate-200/90 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              عجز دفعات التحويل (Cash-out)
            </span>
            <Scale
              className={`w-4 h-4 shrink-0 ${
                summary.shortCashoutCount > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <div
            className={`text-xl font-black font-mono tabular-nums ${
              summary.shortCashoutCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatEgp(summary.shortCashoutDeficitTotal)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {summary.shortCashoutCount} دفعة بها عجز · {summary.verifiedCashoutCount} مطابقة ·{' '}
            {summary.carryOverExplainedCount} بالرصيد المرحّل
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSubView('phantom')}
          className={`text-right rounded-2xl border p-3.5 transition-all duration-150 cursor-pointer ${
            summary.phantomCashoutCount > 0
              ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/70'
              : 'bg-white dark:bg-slate-900/80 border-slate-200/90 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              دفعات وهمية غير موجودة بـ Transactions
            </span>
            <Ghost
              className={`w-4 h-4 shrink-0 ${
                summary.phantomCashoutCount > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <div
            className={`text-xl font-black font-mono tabular-nums ${
              summary.phantomCashoutCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatEgp(summary.phantomCashoutAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {summary.phantomCashoutCount} بوليصة ({summary.phantomCashoutUniqueIds.length} كود دفعة)
            {summary.outsideTxRangeCount > 0
              ? ` · ${summary.outsideTxRangeCount} خارج فترة الكشف`
              : ''}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSubView('dvc')}
          className={`text-right rounded-2xl border p-3.5 transition-all duration-150 cursor-pointer ${
            summary.deliveriesCyclesMismatchCount > 0
              ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/70'
              : 'bg-white dark:bg-slate-900/80 border-slate-200/90 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              تضارب Deliveries ↔ Cash Cycles
            </span>
            <ArrowUpDown
              className={`w-4 h-4 shrink-0 ${
                summary.deliveriesCyclesMismatchCount > 0 ? 'text-amber-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <div
            className={`text-xl font-black font-mono tabular-nums ${
              summary.deliveriesCyclesMismatchCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatEgp(summary.deliveriesCyclesShortfallAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {summary.deliveriesCyclesMismatchCount} بوليصة بـ COD ناقص أو ساقطة من Cycles
          </div>
        </button>

        <div
          className={`rounded-2xl border p-3.5 ${
            summary.bankMissingCount > 0 || summary.bankShortCount > 0
              ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/70'
              : 'bg-white dark:bg-slate-900/80 border-slate-200/90 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              مطابقة كشف البنك / إنستاباي
            </span>
            <Building2
              className={`w-4 h-4 shrink-0 ${
                summary.bankMissingCount > 0 || summary.bankShortCount > 0
                  ? 'text-rose-600'
                  : summary.hasBankStatementSheet
                  ? 'text-emerald-600'
                  : 'text-slate-400'
              }`}
            />
          </div>
          {summary.hasBankStatementSheet ? (
            <button
              type="button"
              onClick={() => setSubView('bank')}
              className="w-full text-right cursor-pointer"
            >
              <div
                className={`text-xl font-black font-mono tabular-nums ${
                  summary.bankMissingCount > 0 || summary.bankShortCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {summary.bankMissingCount > 0 || summary.bankShortCount > 0
                  ? formatEgp(summary.bankMissingAmount + summary.bankShortAmount)
                  : `${summary.bankMatchedCount} دفعة مؤكدة`}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {summary.bankMatchedCount} مطابق · {summary.bankMissingCount} مفقود ·{' '}
                {summary.bankShortCount} ناقص
              </div>
            </button>
          ) : (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                لم يُرفع كشف بنك بعد
              </div>
              <button
                type="button"
                onClick={onUploadBankStatement}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold hover:opacity-90 transition cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>رفع كشف البنك / إنستاباي</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Sub-Navigation Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'العرض الشامل', count: null, alert: false },
              {
                id: 'cashouts',
                label: 'تدقيق دفعات Cash-out',
                count: summary.cashoutAudits.length,
                alert: summary.shortCashoutCount > 0
              },
              {
                id: 'platform_treasury',
                label: 'خزينة التحصيلات البنكية',
                count: platformTreasuryAccounts.length,
                alert: false
              },
              {
                id: 'phantom',
                label: 'دفعات وهمية',
                count: summary.phantomCashoutCount,
                alert: summary.phantomCashoutCount > 0
              },
              {
                id: 'dvc',
                label: 'تضارب Deliveries↔Cycles',
                count: summary.deliveriesVsCyclesMismatches.length,
                alert: summary.deliveriesCyclesMismatchCount > 0
              },
              {
                id: 'cycles',
                label: 'إجماليات الدورات',
                count: null,
                alert: false
              },
              {
                id: 'bank',
                label: 'كشف البنك',
                count: summary.bankRows.length,
                alert: summary.bankMissingCount > 0 || summary.bankShortCount > 0
              }
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
                subView === tab.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null && (
                <span
                  className={`font-mono tabular-nums text-[10px] px-1.5 py-0.2 rounded ${
                    subView === tab.id
                      ? 'bg-white/20 dark:bg-slate-900/15'
                      : tab.alert
                      ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {(subView === 'all' || subView === 'cashouts') && summary.cashoutAudits.length > 0 && (
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showOnlyProblemCashouts}
              onChange={e => setShowOnlyProblemCashouts(e.target.checked)}
              className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            <span>إظهار الدفعات التي بها عجز أو مشكلة بنك فقط</span>
          </label>
        )}
      </div>

      {/* PLATFORM COLLECTIONS TREASURY PANEL (ISOLATED FROM STORE LIQUIDITY TREASURIES) */}
      {(subView === 'platform_treasury' ||
        (subView === 'all' && platformTreasuryAccounts.length > 0)) && (
        <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900/80 overflow-hidden">
          <div className="px-4 py-3 border-b border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/50 dark:bg-emerald-950/25 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>خزينة التحصيلات البنكية (خزينة المنصة — منفصلة عن خزائن المتجر)</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                تُنشأ تلقائياً باسم البنك وصاحب الحساب من إشعارات التحويل، وتفصل رصيد البنك الفعلي عن مستحقات محفظة التاجر (بتسعيرة الشحن المتفق عليها) وهامش المنصة.
              </p>
            </div>
            <span className="text-[10.5px] font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
              {platformTreasuryAccounts.length} حساب بنكي · {platformTreasuryBreakdown.depositedCashoutCount} دفعة مرحّلة
            </span>
          </div>

          <div className="p-4 space-y-4">
            {/* 3 Executive Platform vs Merchant Breakdown Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 p-3">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  1. الرصيد الفعلي بخزينة التحصيلات (البنك)
                </div>
                <div className="mt-1 text-lg font-black font-mono tabular-nums text-slate-900 dark:text-white">
                  {formatEgp(platformTreasuryBreakdown.totalBankBalance)}
                </div>
                <div className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  وارد من الناقل: {formatEgp(platformTreasuryBreakdown.totalCarrierDeposited)} · مصروف للتجار:{' '}
                  {formatEgp(platformTreasuryBreakdown.totalPaidOutToMerchants)}
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-3">
                <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                  2. مستحقات محفظة التاجر (بتسعيرة المتجر)
                </div>
                <div className="mt-1 text-lg font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  {formatEgp(platformTreasuryBreakdown.merchantWithdrawableReserved)}
                </div>
                <div className="mt-1 text-[10.5px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  {platformTreasuryBreakdown.linkedDepositedOrderCount} أوردر مربوط مرحّل
                  {typeof storeWalletBalance === 'number'
                    ? ` · رصيد محفظة ${storeName}: ${formatEgp(storeWalletBalance)}`
                    : ''}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-3">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  3. هامش شحن المنصة + الرصيد الحر
                </div>
                <div className="mt-1 text-lg font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatEgp(platformTreasuryBreakdown.platformFreeBalance)}
                </div>
                <div className="mt-1 text-[10.5px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  فرق تسعيرة الشحن:{' '}
                  {platformTreasuryBreakdown.platformShippingSpread >= 0 ? '+' : ''}
                  {formatEgp(platformTreasuryBreakdown.platformShippingSpread)}
                  {platformTreasuryBreakdown.prepaidShippingPointsTotal > 0
                    ? ` · شحن مقدم: ${formatEgp(platformTreasuryBreakdown.prepaidShippingPointsTotal)}`
                    : ''}
                  {platformTreasuryBreakdown.unlinkedDepositedOrderCount > 0
                    ? ` · غير مربوط: ${formatEgp(platformTreasuryBreakdown.unlinkedDepositedNet)}`
                    : ''}
                </div>
              </div>
            </div>

            {platformTreasuryAccounts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لم يتم ترحيل أي دفعة بنكية بعد — اضغط <strong className="text-emerald-700 dark:text-emerald-400">«ترحيل للخزينة»</strong> على أي دفعة مؤكدة بالبنك ليتم إنشاء حساب البنك وصاحب الحساب تلقائياً هنا (بمعزل كامل عن خزائن وصناديق سيولة المتجر).
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {platformTreasuryAccounts.map(acc => {
                  const isPaying = payoutAccountId === acc.id;
                  return (
                    <div
                      key={acc.id}
                      className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/60 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="truncate">{acc.name}</span>
                          </div>
                          {acc.iban && (
                            <div className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              IBAN: {acc.iban}
                            </div>
                          )}
                        </div>
                        <div className="text-left shrink-0">
                          <div className="text-sm font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatEgp(acc.balance)}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            الرصيد الحالي
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[10.5px]">
                        <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          وارد: {formatEgp(acc.totalDeposited)} · مصروف للتجار:{' '}
                          {formatEgp(acc.totalPaidOutToMerchants)}
                        </div>
                        {onPayoutMerchantFromPlatformTreasury && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isPaying) {
                                setPayoutAccountId(null);
                              } else {
                                setPayoutAccountId(acc.id);
                                const suggested = Math.min(
                                  Math.max(0, acc.balance),
                                  platformTreasuryBreakdown.merchantWithdrawableReserved || acc.balance
                                );
                                setPayoutAmountInput(suggested > 0 ? String(suggested) : '');
                                setPayoutRefInput('');
                                setPayoutNoteInput('');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <span>{isPaying ? 'إلغاء' : 'صرف سحب للتاجر'}</span>
                          </button>
                        )}
                      </div>

                      {isPaying && onPayoutMerchantFromPlatformTreasury && (
                        <div className="rounded-xl bg-white dark:bg-slate-950 border border-indigo-200 dark:border-indigo-800 p-3 space-y-2">
                          <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                            صرف طلب سحب لصاحب متجر «{storeName}» (يُخصم من هذا الحساب البنكي + محفظة التاجر)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={payoutAmountInput}
                              onChange={e => setPayoutAmountInput(e.target.value)}
                              placeholder="المبلغ (ج.م)"
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                            />
                            <input
                              type="text"
                              value={payoutRefInput}
                              onChange={e => setPayoutRefInput(e.target.value)}
                              placeholder="رقم مرجع التحويل / إنستاباي"
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                            />
                            <input
                              type="text"
                              value={payoutNoteInput}
                              onChange={e => setPayoutNoteInput(e.target.value)}
                              placeholder="ملاحظة (اختياري)"
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                const amt = Number(payoutAmountInput);
                                if (!Number.isFinite(amt) || amt <= 0) {
                                  onNotify?.('أدخل مبلغ سحب صحيح أكبر من صفر.', 'error');
                                  return;
                                }
                                onPayoutMerchantFromPlatformTreasury({
                                  accountId: acc.id,
                                  amount: amt,
                                  reference: payoutRefInput,
                                  note: payoutNoteInput
                                });
                                setPayoutAccountId(null);
                                setPayoutAmountInput('');
                                setPayoutRefInput('');
                                setPayoutNoteInput('');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                            >
                              تأكيد الصرف والخصم من المحفظة
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {subView === 'platform_treasury' && platformTreasuryTransactions.length > 0 && (
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-black text-slate-700 dark:text-slate-200">
                  سجل حركات خزينة التحصيلات البنكية ({platformTreasuryTransactions.length})
                </div>
                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 text-[10.5px]">
                        <th className="py-2 px-3 font-bold">التاريخ</th>
                        <th className="py-2 px-3 font-bold">الحساب البنكي</th>
                        <th className="py-2 px-3 font-bold">النوع والبيان</th>
                        <th className="py-2 px-3 font-bold">المرجع</th>
                        <th className="py-2 px-3 font-bold text-left">المبلغ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {platformTreasuryTransactions.slice(0, 60).map(tx => (
                        <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {tx.date.slice(0, 10)}
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-800 dark:text-slate-200">
                            {tx.accountName}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                            <span
                              className={`inline-block ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                tx.type === 'merchant_payout'
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {tx.type === 'merchant_payout' ? 'صرف للتاجر' : 'إيداع تحصيل'}
                            </span>
                            {tx.description}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-[10.5px] text-slate-500 dark:text-slate-400">
                            {tx.reference || tx.cashoutId || '—'}
                          </td>
                          <td
                            className={`py-2 px-3 font-mono tabular-nums font-black text-left whitespace-nowrap ${
                              tx.type === 'merchant_payout'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {tx.type === 'merchant_payout' ? '-' : '+'}
                            {formatEgp(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 1: Closed-Equation Per-Cashout Audit Table + Smart Missing-Order Hunter */}
      {(subView === 'all' || subView === 'cashouts') && (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900">
            <div>
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>1. التدقيق الثلاثي لدفعات التحويل (Cash-out ID) وكاشف البوليصة الساقطة</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                يطابق المحوّل فعلياً في Transactions ضد صافي بوالص الدفعة في Cash Cycles + التسويات + الرصيد المرحّل − رسوم التحويل، ويبحث تلقائياً عن البوليصة المطابقة لأي عجز.
              </p>
            </div>
            {summary.txDateRange && (
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                نطاق Transactions: {summary.txDateRange.min} ← {summary.txDateRange.max}
              </span>
            )}
          </div>

          {filteredCashouts.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {showOnlyProblemCashouts
                ? 'ممتاز! لا توجد أي دفعة تحويل بها عجز غير مفسّر أو مشكلة مطابقة بنكية.'
                : 'لا توجد دفعات Cash Out في شيت Transactions المرفوع.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800 text-[11px]">
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">كود الدفعة</th>
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">البوالص والتسويات</th>
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">الرصيد المرحّل</th>
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">المحوّل / المستحق</th>
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">الحكم والفرق</th>
                    <th className="py-2.5 px-3 font-bold whitespace-nowrap">مطابقة البنك</th>
                    <th className="py-2.5 px-3 font-bold text-center whitespace-nowrap">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCashouts.map(c => {
                    const isDeficit = c.verdict === 'short_cashout_deficit';
                    const lockedPeriod = isDateLockedByPeriods(c.date, lockedPeriods);
                    const isMerchExpanded = expandedMerchantCashoutId === c.cashoutId;
                    const canPreviewAttachment =
                      Boolean(onPreviewBankAttachment) &&
                      Boolean(
                        c.bankMatchedFileName ||
                          c.bankMatchedRef ||
                          c.bankMatchStatus === 'bank_matched_exact' ||
                          c.bankMatchStatus === 'bank_short_deposit' ||
                          c.bankMatchStatus === 'bank_rejected_advice'
                      );
                    const isDepositedInPlatform = platformTreasuryTransactions.some(
                      tx =>
                        tx.type === 'carrier_deposit' &&
                        (tx.cashoutId || '').trim().toUpperCase() === c.cashoutId.trim().toUpperCase()
                    );
                    const canDepositToTreasury =
                      Boolean(onConfirmAndDepositCashout) &&
                      !lockedPeriod &&
                      c.bankMatchStatus === 'bank_matched_exact' &&
                      !isDepositedInPlatform;
                    const canOpenClaim =
                      Boolean(onOpenClaimForCashout) &&
                      (isDeficit ||
                        c.bankMatchStatus === 'bank_missing_deposit' ||
                        c.bankMatchStatus === 'bank_short_deposit' ||
                        c.bankMatchStatus === 'bank_rejected_advice');
                    const merchantBreakdown =
                      isMerchExpanded && auditResult && settings
                        ? buildCashoutMerchantBreakdown({
                            cashoutEntry: c,
                            auditResult,
                            settings,
                            bankConfirmedCashouts
                          })
                        : null;
                    return (
                      <React.Fragment key={c.id}>
                        <tr
                          className={`transition-colors ${
                            isDeficit || c.bankMatchStatus === 'bank_missing_deposit'
                              ? 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/80 dark:hover:bg-rose-950/25'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <div className="font-mono tabular-nums font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span>{c.cashoutId}</span>
                              {lockedPeriod && (
                                <span
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 text-[9px] font-sans font-bold"
                                  title={`مقفلة ضمن ${lockedPeriod.label}`}
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>مقفلة</span>
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {c.date || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap font-mono tabular-nums">
                            <button
                              type="button"
                              onClick={() => onInspectCashoutId(c.cashoutId)}
                              title="اضغط لعرض الأوردرات المرتبطة بهذه الدفعة"
                              className="font-bold text-slate-800 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline transition-colors cursor-pointer text-right"
                            >
                              {c.linkedOrderCount} بوليصة ({formatEgp(c.linkedNetTotal)})
                            </button>
                            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {c.linkedBrandNames && c.linkedBrandNames.length > 0 && (
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  {c.linkedBrandNames.join('، ')} ·{' '}
                                </span>
                              )}
                              {c.linkedAdjustmentsTotal !== 0 &&
                                `تسويات: ${c.linkedAdjustmentsTotal > 0 ? '+' : ''}${formatEgp(
                                  c.linkedAdjustmentsTotal
                                )} · `}
                              {c.transferFees > 0 ? `رسوم: -${formatEgp(c.transferFees)}` : 'بلا رسوم تحويل'}
                            </div>
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap font-mono tabular-nums text-[11px]">
                            {c.priorCarryOverBalance !== null ? (
                              <div className="space-y-0.5">
                                <div
                                  className={
                                    c.priorCarryOverBalance < 0
                                      ? 'text-rose-600 dark:text-rose-400 font-bold'
                                      : 'text-slate-700 dark:text-slate-300 font-semibold'
                                  }
                                >
                                  سابق: {formatEgp(c.priorCarryOverBalance)}
                                </div>
                                {c.endingBalanceAfterCashout !== null && (
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    متبقي: {formatEgp(c.endingBalanceAfterCashout)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap font-mono tabular-nums">
                            <button
                              type="button"
                              onClick={() => onInspectCashoutId(c.cashoutId)}
                              title="اضغط لعرض الأوردرات المرتبطة بمبلغ التحويل"
                              className="inline-flex items-center gap-1 text-[13px] font-black text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline decoration-emerald-500/60 underline-offset-4 transition-colors cursor-pointer"
                            >
                              <span>{formatEgp(c.cashoutAmount)}</span>
                            </button>
                            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              المستحق:{' '}
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                {c.linkedOrderCount > 0 ? formatEgp(c.expectedFromOrdersNet) : '-'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 align-middle min-w-[160px] max-w-[230px]">
                            <div>{renderVerdictBadge(c)}</div>
                            <div
                              className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-2"
                              title={c.reasonSummary}
                            >
                              {c.verdict === 'verified_exact'
                                ? 'مطابق لصافي البوالص والتسويات والرسوم'
                                : c.reasonSummary}
                            </div>
                            {(c.verdict === 'surplus_or_partial_cycles' ||
                              c.verdict === 'unlinked_no_cycles') && (
                              <button
                                type="button"
                                onClick={onUploadBankStatement}
                                className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                <Upload className="w-2.5 h-2.5" />
                                <span>رفع باقي شيت Cash Cycles</span>
                              </button>
                            )}
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            {renderBankStatusBadge(c)}
                          </td>
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <div className="flex flex-col items-center gap-1.5">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onInspectCashoutId(c.cashoutId)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                                >
                                  <Eye className="w-3 h-3 shrink-0" />
                                  <span>البوالص</span>
                                </button>
                                {canPreviewAttachment && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onPreviewBankAttachment!({
                                        cashoutId: c.cashoutId,
                                        forensic: c
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                                    title="عرض الفاتورة / الإيصال البنكي المرفق"
                                  >
                                    <FileText className="w-3 h-3 shrink-0" />
                                    <span>المرفق</span>
                                  </button>
                                )}
                                {auditResult && c.linkedOrderCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedMerchantCashoutId(prev =>
                                        prev === c.cashoutId ? null : c.cashoutId
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                                      isMerchExpanded
                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-indigo-50 text-indigo-700 dark:text-indigo-300'
                                    }`}
                                    title="توزيع حصص الموكلين والشركاء في الدفعة"
                                  >
                                    <Users className="w-3 h-3 shrink-0" />
                                    <span>الشركاء</span>
                                  </button>
                                )}
                              </div>
                              {(canDepositToTreasury || canOpenClaim || isDepositedInPlatform) && (
                                <div className="inline-flex items-center gap-1 w-full justify-center">
                                  {isDepositedInPlatform && (() => {
                                    const conf = bankConfirmedCashouts[c.cashoutId];
                                    const matchedTx = platformTreasuryTransactions.find(
                                      tx =>
                                        tx.type === 'carrier_deposit' &&
                                        (tx.cashoutId || '').trim().toUpperCase() ===
                                          c.cashoutId.trim().toUpperCase()
                                    );
                                    const accName =
                                      platformTreasuryAccounts.find(
                                        a => a.id === (matchedTx?.accountId || conf?.treasuryAccountId)
                                      )?.name ||
                                      matchedTx?.accountName ||
                                      (conf?.note?.startsWith('مرحّل لخزينة:')
                                        ? conf.note.replace('مرحّل لخزينة:', '').trim()
                                        : '');
                                    return (
                                      <div className="flex flex-col items-center w-full gap-0.5">
                                        <span
                                          className="inline-flex items-center justify-center gap-1 w-full px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-black whitespace-nowrap shrink-0"
                                          title={
                                            accName
                                              ? `تم الترحيل إلى: ${accName} — قيد ${conf?.treasuryTxId}`
                                              : `تم الترحيل للخزينة — قيد ${conf?.treasuryTxId}`
                                          }
                                        >
                                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                                          <span>مرحّل للخزينة</span>
                                        </span>
                                        {accName && (
                                          <span
                                            className="text-[9.5px] font-bold text-slate-500 dark:text-slate-400 truncate max-w-[165px]"
                                            title={accName}
                                          >
                                            {accName}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                  {canDepositToTreasury && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onConfirmAndDepositCashout!(
                                          c,
                                          activeTreasuryId
                                        )
                                      }
                                      className="inline-flex items-center justify-center gap-1 w-full px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                                      title="تأكيد وصول التحويل وترحيله لحساب الخزينة"
                                    >
                                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      <span>ترحيل للخزينة</span>
                                    </button>
                                  )}
                                  {canOpenClaim && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenClaimForCashout!(c)}
                                      className="inline-flex items-center justify-center gap-1 w-full px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                                      title="فتح تذكرة مطالبة لمتابعتها في سجل المطالبات"
                                    >
                                      <span>+ فتح مطالبة</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* Partner / Merchant Share Breakdown Drawer */}
                        {isMerchExpanded && merchantBreakdown && (
                          <tr className="bg-indigo-50/60 dark:bg-indigo-950/20 border-b border-indigo-200/80 dark:border-indigo-900/60">
                            <td colSpan={7} className="p-3">
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="font-black text-indigo-900 dark:text-indigo-200 flex items-center gap-2">
                                    <Users className="w-4 h-4 text-indigo-600" />
                                    <span>
                                      توزيع حصص الموكلين والشركاء للدفعة {c.cashoutId} ({merchantBreakdown.linkedOrdersCount} بوليصة)
                                    </span>
                                    {!merchantBreakdown.bankConfirmed && (
                                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                        ⚠ تحذير أمان: التحويل لم يُؤكد بالبنك بعد — لا تصرف قبل التأكد!
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const lines = [
                                        `توزيع حصص دفعة ${c.cashoutId} (${formatEgp(c.cashoutAmount)})`,
                                        ...merchantBreakdown.shares.map(
                                          s =>
                                            `• ${s.merchantName}: ${s.ordersCount} بوليصة | COD ${formatEgp(s.grossCod)} | شحن ${formatEgp(s.totalFees)} | الصافي ${formatEgp(s.netShare)}`
                                        )
                                      ].join('\n');
                                      navigator.clipboard?.writeText(lines);
                                      onNotify?.('تم نسخ كشف توزيع حصص الشركاء للدفعة.');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                                  >
                                    <Clipboard className="w-3 h-3" />
                                    <span>نسخ الكشف</span>
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {merchantBreakdown.shares.map(sh => (
                                    <div
                                      key={sh.merchantKey}
                                      className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-white dark:bg-slate-900 p-2.5 text-[11px]"
                                    >
                                      <div className="font-black text-slate-900 dark:text-white flex items-center justify-between">
                                        <span>{sh.merchantName}</span>
                                        <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                          {formatEgp(sh.netShare)}
                                        </span>
                                      </div>
                                      <div className="mt-1 font-mono tabular-nums text-[10px] text-slate-500 flex flex-wrap gap-x-2">
                                        <span>{sh.ordersCount} بوليصة ({sh.deliveredCount} مسلم/{sh.returnedCount} مرتجع)</span>
                                        <span>COD: {formatEgp(sh.grossCod)}</span>
                                        <span>شحن: {formatEgp(sh.totalFees)}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}

                        {/* Smart Missing-Order Hunter Row (appears directly beneath short cashouts with matching waybills) */}
                        {isDeficit && c.suspectedOmittedOrders.length > 0 && (
                          <tr className="bg-rose-50/80 dark:bg-rose-950/30 border-b border-rose-200/70 dark:border-rose-900/60">
                            <td colSpan={7} className="py-2.5 px-4">
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="inline-flex items-center gap-1 font-black text-rose-700 dark:text-rose-300 shrink-0">
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>
                                    كاشف البوليصة الساقطة (تطابق قيمة العجز{' '}
                                    {formatEgp(Math.abs(c.unexplainedVariance))}):
                                  </span>
                                </span>
                                {c.suspectedOmittedOrders.map((s, idx) => (
                                  <button
                                    key={`${c.id}_sus_${idx}`}
                                    type="button"
                                    onClick={() => onJumpToWaybill(s.trackingKey)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition cursor-pointer font-mono tabular-nums"
                                    title="اضغط للبحث عن هذه البوليصة"
                                  >
                                    <Search className="w-3 h-3 text-rose-500 shrink-0" />
                                    <span className="font-black">
                                      {s.matchType === 'pair_net'
                                        ? `${s.trackingKey} + ${s.pairWithTrackingKey}`
                                        : s.trackingKey}
                                    </span>
                                    <span className="text-[10px] font-sans font-bold text-slate-600 dark:text-slate-300">
                                      {s.matchType === 'pair_net'
                                        ? `(مجموع ${formatEgp(s.pairCombinedNet || 0)})`
                                        : s.matchType === 'exact_cod'
                                        ? `(COD ${formatEgp(s.sheetGrossAmount)})`
                                        : `(صافي ${formatEgp(s.sheetNetPayout)})`}
                                    </span>
                                    {s.customerName && (
                                      <span className="text-[10px] font-sans text-slate-500">
                                        · {s.customerName}
                                      </span>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: Phantom / Ghost Cash-out ID Radar */}
      {(subView === 'all' || subView === 'phantom') &&
        (summary.phantomCashoutOrders.length > 0 || subView === 'phantom') && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900">
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Ghost className="w-4 h-4 text-rose-600" />
                  <span>2. رادار الدفعات الوهمية (مختومة بـ Cash-out ID غير موجود في Transactions)</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  يكتشف البوالص التي تحمل كود تحويل داخل نطاق تواريخ ملف Transactions المرفوع لكنها لم تنزل كحركة تحويل فعلية!
                </p>
              </div>
              {summary.outsideTxRangeCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOutsideRangePhantoms}
                    onChange={e => setShowOutsideRangePhantoms(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  <span>إظهار ما هو خارج فترة الكشف ({summary.outsideTxRangeCount})</span>
                </label>
              )}
            </div>

            {filteredPhantoms.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                ممتاز! كل أكواد الـ Cash-out ID داخل نطاق كشف الحساب موجودة ومثبتة في Transactions.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                      <th className="py-2.5 px-3 font-bold">رقم البوليصة</th>
                      <th className="py-2.5 px-3 font-bold">العميل والبراند</th>
                      <th className="py-2.5 px-3 font-bold">كود الدفعة المزعوم</th>
                      <th className="py-2.5 px-3 font-bold">التاريخ</th>
                      <th className="py-2.5 px-3 font-bold">COD</th>
                      <th className="py-2.5 px-3 font-bold">الصافي المستحق</th>
                      <th className="py-2.5 px-3 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPhantoms.slice(0, 120).map(p => (
                      <tr
                        key={p.id}
                        className={
                          p.status === 'phantom_missing_in_tx'
                            ? 'bg-rose-50/35 dark:bg-rose-950/15 hover:bg-rose-50/70'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40 opacity-80'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {p.trackingKey}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {p.customerName || '-'}
                          </div>
                          {p.brandName && (
                            <div className="text-[10px] text-slate-500">{p.brandName}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded font-black text-[11px] ${
                              p.status === 'phantom_missing_in_tx'
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {p.sheetCashoutId}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {p.sheetPaidAt || p.sheetDeliveredAt || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          {formatEgp(p.sheetGrossAmount)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {formatEgp(p.sheetNetPayout)}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-[300px]">
                          {p.reasonSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      {/* SECTION 3: Direct Deliveries ↔ Cash Cycles COD Mismatch Audit */}
      {(subView === 'all' || subView === 'dvc') &&
        (summary.deliveriesVsCyclesMismatches.length > 0 || subView === 'dvc') && (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <ArrowUpDown className="w-4 h-4 text-amber-600" />
                <span>3. مطابقة قيمة التحصيل (COD) بين شيت Deliveries وشيت Cash Cycles</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                يكتشف أي شحنة سُلّمت بقيمة COD معينة في Deliveries لكنها نزلت في Cash Cycles بـ 0 أو بمبلغ أقل أو سقطت بالكامل.
              </p>
            </div>

            {filteredDvc.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                ممتاز! جميع قيم الـ COD في Deliveries مطابقة تماماً لشيت Cash Cycles.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                      <th className="py-2.5 px-3 font-bold">رقم البوليصة</th>
                      <th className="py-2.5 px-3 font-bold">العميل والبراند</th>
                      <th className="py-2.5 px-3 font-bold">COD في Deliveries</th>
                      <th className="py-2.5 px-3 font-bold">COD في Cash Cycles</th>
                      <th className="py-2.5 px-3 font-bold">الفارق</th>
                      <th className="py-2.5 px-3 font-bold">التشخيص</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredDvc.slice(0, 120).map(m => (
                      <tr
                        key={m.id}
                        className={
                          m.mismatchKind === 'cod_higher_in_cycles'
                            ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                            : 'bg-amber-50/30 dark:bg-amber-950/15 hover:bg-amber-50/60'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums font-black text-slate-900 dark:text-white whitespace-nowrap">
                          <div>{m.trackingKey}</div>
                          {m.cyclesCashoutId && (
                            <div className="text-[10px] font-normal text-slate-500">
                              {m.cyclesCashoutId}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {m.customerName || '-'}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {m.brandName || '-'}
                            {m.dropoffCity ? ` · ${m.dropoffCity}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatEgp(m.deliveriesCod)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold whitespace-nowrap">
                          <span
                            className={
                              m.cyclesCod < m.deliveriesCod
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {formatEgp(m.cyclesCod)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-black whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              m.codDifference > 0
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {m.codDifference > 0
                              ? `-${formatEgp(m.codDifference)}`
                              : `+${formatEgp(Math.abs(m.codDifference))}`}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-[320px]">
                          {m.reasonSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

      {/* SECTION 4: Aggregate Cycle Totals Comparison */}
      {(subView === 'all' || subView === 'cycles') && summary.cycleTotalsComparison.hasBothSheets && (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900">
            <div>
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>4. مقارنة إجماليات دورات التحصيل والمصاريف (Transactions مقابل Cash Cycles)</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {summary.cycleTotalsComparison.noteAr}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.cycleTotalsComparison.txDateRange && (
                <span>
                  Transactions: {summary.cycleTotalsComparison.txDateRange.min} ←{' '}
                  {summary.cycleTotalsComparison.txDateRange.max}
                </span>
              )}
              {summary.cycleTotalsComparison.cyclesDateRange && (
                <span>
                  Cash Cycles: {summary.cycleTotalsComparison.cyclesDateRange.min} ←{' '}
                  {summary.cycleTotalsComparison.cyclesDateRange.max}
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                  <th className="py-2.5 px-4 font-bold">البند الإجمالي</th>
                  <th className="py-2.5 px-4 font-bold">سجل Transactions (الدورات)</th>
                  <th className="py-2.5 px-4 font-bold">مجموع Cash Cycles (المدفوع)</th>
                  <th className="py-2.5 px-4 font-bold">إجمالي Cash Cycles (الكل)</th>
                  <th className="py-2.5 px-4 font-bold">الفارق (Transactions − المدفوع)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 px-4 font-sans font-bold text-slate-800 dark:text-slate-100">
                    إجمالي تحصيلات الكاش (Collection Cycle / COD)
                  </td>
                  <td className="py-2.5 px-4 font-bold text-emerald-700 dark:text-emerald-400">
                    {formatEgp(summary.cycleTotalsComparison.txCollectionCyclesTotal)}
                  </td>
                  <td className="py-2.5 px-4 font-bold text-slate-800 dark:text-slate-100">
                    {formatEgp(summary.cycleTotalsComparison.sheetsPaidCodTotal)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">
                    {formatEgp(summary.cycleTotalsComparison.sheetsAllCodTotal)}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-black ${
                      summary.cycleTotalsComparison.collectionGapVsPaid < -10
                        ? 'text-rose-600 dark:text-rose-400'
                        : summary.cycleTotalsComparison.collectionGapVsPaid > 10
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {summary.cycleTotalsComparison.collectionGapVsPaid > 0 ? '+' : ''}
                    {formatEgp(summary.cycleTotalsComparison.collectionGapVsPaid)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-sans font-bold text-slate-800 dark:text-slate-100">
                    إجمالي مصاريف بوسطة (Bosta Fees Cycle)
                  </td>
                  <td className="py-2.5 px-4 font-bold text-rose-700 dark:text-rose-400">
                    {formatEgp(summary.cycleTotalsComparison.txFeesCyclesTotal)}
                  </td>
                  <td className="py-2.5 px-4 font-bold text-slate-800 dark:text-slate-100">
                    {formatEgp(summary.cycleTotalsComparison.sheetsPaidFeesTotal)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">
                    {formatEgp(summary.cycleTotalsComparison.sheetsAllFeesTotal)}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-black ${
                      summary.cycleTotalsComparison.feesGapVsPaid > 10
                        ? 'text-rose-600 dark:text-rose-400'
                        : summary.cycleTotalsComparison.feesGapVsPaid < -10
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {summary.cycleTotalsComparison.feesGapVsPaid > 0 ? '+' : ''}
                    {formatEgp(summary.cycleTotalsComparison.feesGapVsPaid)}
                  </td>
                </tr>
                <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                  <td className="py-2.5 px-4 font-sans font-black text-slate-900 dark:text-white">
                    صافي الدورات (التحصيلات − المصاريف)
                  </td>
                  <td className="py-2.5 px-4 font-black text-slate-900 dark:text-white">
                    {formatEgp(summary.cycleTotalsComparison.txNetCyclesTotal)}
                  </td>
                  <td className="py-2.5 px-4 font-black text-slate-900 dark:text-white">
                    {formatEgp(summary.cycleTotalsComparison.sheetsPaidNetTotal)}
                  </td>
                  <td className="py-2.5 px-4 font-bold text-slate-600 dark:text-slate-300">
                    {formatEgp(summary.cycleTotalsComparison.sheetsAllNetTotal)}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-black ${
                      summary.cycleTotalsComparison.netCycleGapVsPaid < -10
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {summary.cycleTotalsComparison.netCycleGapVsPaid > 0 ? '+' : ''}
                    {formatEgp(summary.cycleTotalsComparison.netCycleGapVsPaid)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 5: Bank Statement / InstaPay CSV Matching */}
      {(subView === 'all' || subView === 'bank') && (
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-900">
            <div>
              <h3 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-emerald-600" />
                <span>5. مطابقة كشف الحساب البنكي / إنستاباي (Bank Statement Auto-Match)</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                يدعم كشوف حسابات CIB والأهلي وبنك مصر و QNB وإنستاباي (CSV / XLSX) لمطابقة كل تحويل Cash Out مع الإيداع الفعلي بحسابك.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {platformTreasuryAccounts.length > 0 && (
                <select
                  value={activeTreasuryId}
                  onChange={e => {
                    const nextId = e.target.value;
                    setSelectedDepositTreasuryId(nextId);
                    onToggleAutoDepositOnBankMatch?.(autoDepositOnBankMatch, nextId);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                  title="حساب خزينة التحصيلات الافتراضي عند غياب بيانات البنك في الفاتورة"
                >
                  {platformTreasuryAccounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      خزينة التحصيلات: {acc.name}
                    </option>
                  ))}
                </select>
              )}
              {onToggleAutoDepositOnBankMatch && (
                <label
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer select-none transition-colors ${
                    autoDepositOnBankMatch
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                  title="عند تفعيل هذا الخيار يرحّل النظام أي دفعة فور وصول الفاتورة أو الإشعار البنكي تلقائياً إلى خزينة التحصيلات باسم البنك وصاحب الحساب"
                >
                  <input
                    type="checkbox"
                    checked={autoDepositOnBankMatch}
                    onChange={e =>
                      onToggleAutoDepositOnBankMatch(e.target.checked, activeTreasuryId)
                    }
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>ترحيل تلقائي للخزينة فور وصول الفاتورة</span>
                </label>
              )}
              {summary.bankDateRange && (
                <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  فترة كشف البنك: {summary.bankDateRange.min} ← {summary.bankDateRange.max}
                </span>
              )}
              {onOpenPasteBankSms && (
                <button
                  type="button"
                  onClick={onOpenPasteBankSms}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition cursor-pointer"
                >
                  <Clipboard className="w-3.5 h-3.5" />
                  <span>لصق رابط بوسطة / رسالة بنك</span>
                </button>
              )}
              <button
                type="button"
                onClick={onUploadBankStatement}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold hover:opacity-90 transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{summary.hasBankStatementSheet ? 'إضافة كشف / PDF / صورة' : 'رفع كشف / PDF / صورة إيصال'}</span>
              </button>
            </div>
          </div>

          {summary.bankSuggestedMatches && summary.bankSuggestedMatches.length > 0 && (
            <div className="px-4 py-3 border-b border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black text-amber-800 dark:text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>
                    اقتراحات ربط ذكية بين كشف البنك والدفعات ({summary.bankSuggestedMatches.length})
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold">فرق مصاريف بنك أو فارق تاريخ ± أيام عمل</span>
                  {onBatchLinkBankMatches && (
                    <button
                      type="button"
                      onClick={() =>
                        onBatchLinkBankMatches(
                          summary.bankSuggestedMatches!.map(s => ({
                            bankRowId: s.bankRowId,
                            cashoutIds: s.cashoutIds
                          }))
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>اعتماد كل الاقتراحات ({summary.bankSuggestedMatches.length})</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {summary.bankSuggestedMatches.slice(0, 6).map(sug => (
                  <div
                    key={`${sug.bankRowId}_${sug.cashoutIds.join('_')}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        إيداع {formatEgp(sug.bankAmount)} ↔ دفعة{' '}
                        <span className="font-mono tabular-nums">{sug.cashoutIds.join(' + ')}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {sug.reason} · فرق {formatEgp(sug.diff)} · {sug.bankDate || '-'}
                      </div>
                    </div>
                    {onManualLinkBankRow && (
                      <button
                        type="button"
                        onClick={() => onManualLinkBankRow(sug.bankRowId, sug.cashoutIds)}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        ربط وتأكيد
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!summary.hasBankStatementSheet ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              ارفع ملف كشف حساب البنك (Excel أو CSV) وسيقوم النظام تلقائياً بتصنيفه ومطابقة كل دفعة Cash Out بإيداعها الفعلي وكشف أي تحويل لم يصل لحسابك.
            </div>
          ) : filteredBankRows.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد حركات إيداع (دائن) مطابقة للبحث في ملف كشف البنك المرفوع.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                    <th className="py-2.5 px-3 font-bold">التاريخ</th>
                    <th className="py-2.5 px-3 font-bold">مبلغ الإيداع (دائن)</th>
                    <th className="py-2.5 px-3 font-bold">البيان / الوصف</th>
                    <th className="py-2.5 px-3 font-bold">المرجع</th>
                    <th className="py-2.5 px-3 font-bold">دفعة بوسطة المطابقة</th>
                    {onPreviewBankAttachment && (
                      <th className="py-2.5 px-3 font-bold text-center whitespace-nowrap">الفاتورة المرفقة</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredBankRows.slice(0, 100).map(br => (
                    <tr
                      key={br.id}
                      className={
                        br.matchedCashoutId
                          ? 'bg-emerald-50/25 dark:bg-emerald-950/10 hover:bg-emerald-50/50'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {br.date || '-'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        +{formatEgp(br.amount)}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-700 dark:text-slate-200 max-w-[300px] truncate" title={br.description}>
                        {br.description || '-'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                        <div>{br.reference || '-'}</div>
                        {br.isDuplicateRef && (
                          <span className="text-[10px] font-sans font-bold text-rose-600 dark:text-rose-400">
                            ⚠ مرجع مكرر
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        {br.achStatus?.toLowerCase().includes('reject') ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-black">
                            مرفوض: {br.achReason || 'Rejected'}
                          </span>
                        ) : br.matchedCashoutId ? (
                          <button
                            type="button"
                            onClick={() => onInspectCashoutId(br.matchedCashoutId!)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono tabular-nums text-[11px] font-bold hover:underline cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>
                              {br.matchedCashoutIds && br.matchedCashoutIds.length > 1
                                ? br.matchedCashoutIds.join(' + ')
                                : br.matchedCashoutId}
                            </span>
                            {br.matchDiff !== undefined && Math.abs(br.matchDiff) > 0.01 && (
                              <span className="text-[10px] text-rose-600 dark:text-rose-400">
                                ({br.matchDiff > 0 ? '+' : ''}
                                {br.matchDiff})
                              </span>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">إيداع غير مربوط</span>
                        )}
                      </td>
                      {onPreviewBankAttachment && (
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewBankAttachment({
                                cashoutId: br.matchedCashoutId,
                                bankRow: br
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                            title={`عرض المرفق: ${br.fileName}`}
                          >
                            <FileText className="w-3 h-3" />
                            <span>عرض</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CashoutForensicAuditPanel;
