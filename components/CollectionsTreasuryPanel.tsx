import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CreditCard,
  Filter,
  Landmark,
  Plus,
  Search,
  Sparkles,
  Wallet,
  X
} from 'lucide-react';
import {
  CodBankConfirmationRecord,
  CodLockedPeriod,
  CodPlatformTreasuryAccount,
  CodPlatformTreasuryTransaction
} from '../types';
import { CashoutForensicAuditEntry, TwoWayCodAuditResult } from '../utils/codReconciliation';
import { isDateLockedByPeriods } from '../utils/codExecutiveTools';

interface CollectionsTreasuryPanelProps {
  storeName: string;
  storeWalletBalance?: number;
  accounts: CodPlatformTreasuryAccount[];
  transactions: CodPlatformTreasuryTransaction[];
  bankConfirmedCashouts: Record<string, CodBankConfirmationRecord>;
  auditResult: TwoWayCodAuditResult;
  lockedPeriods: CodLockedPeriod[];
  autoDepositOnBankMatch?: boolean;
  onToggleAutoDepositOnBankMatch?: (enabled: boolean) => void;
  onCreateAccount: (params: {
    bankName: string;
    beneficiaryName: string;
    iban?: string;
    openingBalance?: number;
  }) => void;
  onDepositCashout: (entry: CashoutForensicAuditEntry, preferredAccountId?: string) => void;
  onDepositAllReadyCashouts: (entries: CashoutForensicAuditEntry[]) => void;
  onPayoutMerchant: (params: {
    accountId: string;
    amount: number;
    reference?: string;
    note?: string;
  }) => void;
  onInspectCashoutId: (cashoutId: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج.م`;
};

export const CollectionsTreasuryPanel: React.FC<CollectionsTreasuryPanelProps> = ({
  storeName,
  storeWalletBalance,
  accounts,
  transactions,
  bankConfirmedCashouts,
  auditResult,
  lockedPeriods,
  autoDepositOnBankMatch = true,
  onToggleAutoDepositOnBankMatch,
  onCreateAccount,
  onDepositCashout,
  onDepositAllReadyCashouts,
  onPayoutMerchant,
  onInspectCashoutId,
  onNotify
}) => {
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('all');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'carrier_deposit' | 'merchant_payout'>(
    'all'
  );
  const [txSearch, setTxSearch] = useState('');

  // Create manual bank account drawer
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newBankName, setNewBankName] = useState('');
  const [newBeneficiaryName, setNewBeneficiaryName] = useState('');
  const [newIban, setNewIban] = useState('');
  const [newOpeningBalance, setNewOpeningBalance] = useState('');

  // Inline merchant payout form per account
  const [payoutAccountId, setPayoutAccountId] = useState<string | null>(null);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [payoutNote, setPayoutNote] = useState('');

  // Verified bank cashouts not yet deposited into Platform Collections Treasury
  const readyToDepositCashouts = useMemo(() => {
    const depositedInPlatform = new Set<string>();
    transactions.forEach(tx => {
      if (tx.type === 'carrier_deposit' && tx.cashoutId) {
        depositedInPlatform.add(tx.cashoutId.trim().toUpperCase());
      }
    });
    return (auditResult.cashoutForensicSummary?.cashoutAudits || []).filter(c => {
      if (c.bankMatchStatus !== 'bank_matched_exact') return false;
      if (isDateLockedByPeriods(c.date, lockedPeriods)) return false;
      if (depositedInPlatform.has((c.cashoutId || '').trim().toUpperCase())) return false;
      return true;
    });
  }, [auditResult.cashoutForensicSummary?.cashoutAudits, lockedPeriods, transactions]);

  // Executive Tariff-Aware Breakdown: Bank Balance vs Merchant Payable vs Platform Margin
  const breakdown = useMemo(() => {
    const totalBankBalance = r2(accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0));
    const totalCarrierDeposited = r2(
      accounts.reduce((s, a) => s + (Number(a.totalDeposited) || 0), 0)
    );
    const totalPaidOutToMerchants = r2(
      accounts.reduce((s, a) => s + (Number(a.totalPaidOutToMerchants) || 0), 0)
    );

    const depositedCashoutIds = new Set<string>();
    Object.values(bankConfirmedCashouts).forEach(rec => {
      if (rec?.treasuryTxId && rec.cashoutId) {
        depositedCashoutIds.add(rec.cashoutId.trim().toUpperCase());
      }
    });
    transactions.forEach(tx => {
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

    if (depositedCashoutIds.size > 0) {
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
  }, [accounts, transactions, bankConfirmedCashouts, auditResult.sheetRows]);

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter(tx => {
      if (selectedAccountFilter !== 'all' && tx.accountId !== selectedAccountFilter) return false;
      if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
      if (!q) return true;
      return (
        (tx.accountName || '').toLowerCase().includes(q) ||
        (tx.description || '').toLowerCase().includes(q) ||
        (tx.reference || '').toLowerCase().includes(q) ||
        (tx.cashoutId || '').toLowerCase().includes(q) ||
        (tx.operatorName || '').toLowerCase().includes(q) ||
        String(tx.amount).includes(q)
      );
    });
  }, [transactions, selectedAccountFilter, txTypeFilter, txSearch]);

  const handleSubmitNewAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim() && !newBeneficiaryName.trim()) {
      onNotify?.('أدخل اسم البنك أو اسم صاحب الحساب على الأقل.', 'error');
      return;
    }
    const openBal = Number(newOpeningBalance);
    onCreateAccount({
      bankName: newBankName.trim(),
      beneficiaryName: newBeneficiaryName.trim(),
      iban: newIban.trim() || undefined,
      openingBalance: Number.isFinite(openBal) && openBal > 0 ? openBal : 0
    });
    setNewBankName('');
    setNewBeneficiaryName('');
    setNewIban('');
    setNewOpeningBalance('');
    setShowAddAccount(false);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-600/20 flex items-center justify-center shrink-0">
              <Landmark className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span>خزينة التحصيلات البنكية</span>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                  داخل كاشف التحصيلات · منفصلة عن خزائن المتجر
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                حسابات البنوك المُستقبِلة لتحويلات شركات الشحن تُنشأ تلقائياً باسم البنك وصاحب الحساب والـ IBAN، مع فصل رصيد البنك الفعلي عن مستحقات محفظة صاحب المتجر (بتسعيرة الشحن المتحددة له) وهامش المنصة.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onToggleAutoDepositOnBankMatch && (
              <button
                type="button"
                onClick={() => onToggleAutoDepositOnBankMatch(!autoDepositOnBankMatch)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  autoDepositOnBankMatch
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/70'
                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="عند التفعيل يتم ترحيل أي دفعة تلقائياً لخزينة التحصيلات باسم البنك وصاحب الحساب فور وصول الفاتورة أو الإشعار البنكي"
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    autoDepositOnBankMatch ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span>
                  {autoDepositOnBankMatch
                    ? 'الترحيل التلقائي فور وصول الفاتورة: مفعّل'
                    : 'الترحيل التلقائي: متوقف'}
                </span>
              </button>
            )}
            {readyToDepositCashouts.length > 0 && (
              <button
                type="button"
                onClick={() => onDepositAllReadyCashouts(readyToDepositCashouts)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>ترحيل كل الدفعات المؤكدة ({readyToDepositCashouts.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddAccount(v => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer"
            >
              {showAddAccount ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{showAddAccount ? 'إغلاق' : 'إضافة حساب بنكي'}</span>
            </button>
          </div>
        </div>

        {/* Manual Bank Account Form */}
        {showAddAccount && (
          <form
            onSubmit={handleSubmitNewAccount}
            className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end"
          >
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                اسم البنك
              </label>
              <input
                type="text"
                value={newBankName}
                onChange={e => setNewBankName(e.target.value)}
                placeholder="مثال: البنك الأهلي المصري"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                اسم صاحب الحساب
              </label>
              <input
                type="text"
                value={newBeneficiaryName}
                onChange={e => setNewBeneficiaryName(e.target.value)}
                placeholder="اسم المستفيد كما في الإشعار"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                رقم الـ IBAN (اختياري)
              </label>
              <input
                type="text"
                value={newIban}
                onChange={e => setNewIban(e.target.value)}
                placeholder="EG..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                رصيد افتتاحي (اختياري)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={newOpeningBalance}
                onChange={e => setNewOpeningBalance(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold hover:opacity-90 transition cursor-pointer"
            >
              حفظ الحساب بالخزينة
            </button>
          </form>
        )}
      </section>

      {/* 4 Executive Financial Split KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>1. الرصيد الفعلي بخزينة التحصيلات</span>
            <Landmark className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {formatEgp(breakdown.totalBankBalance)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            وارد: {formatEgp(breakdown.totalCarrierDeposited)} · مصروف:{' '}
            {formatEgp(breakdown.totalPaidOutToMerchants)}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0b1120] rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            <span>2. مستحقات محفظة التاجر (بتسعيرته)</span>
            <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
            {formatEgp(breakdown.merchantWithdrawableReserved)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {breakdown.linkedDepositedOrderCount} أوردر مرحّل
            {typeof storeWalletBalance === 'number'
              ? ` · محفظة ${storeName}: ${formatEgp(storeWalletBalance)}`
              : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0b1120] rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            <span>3. هامش المنصة من فرق الشحن</span>
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
            {breakdown.platformShippingSpread >= 0 ? '+' : ''}
            {formatEgp(breakdown.platformShippingSpread)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            فرق تسعيرة التاجر مقابل تكلفة شركة الشحن الفعلية
            {breakdown.prepaidShippingPointsTotal > 0
              ? ` · يتضمن ${formatEgp(breakdown.prepaidShippingPointsTotal)} مغطاة بالشحن المقدم`
              : ''}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 p-4">
          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>4. الرصيد الحر للمنصة (بعد حجز التجار)</span>
            <CreditCard className="w-4 h-4 text-slate-500 shrink-0" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {formatEgp(breakdown.platformFreeBalance)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {breakdown.unlinkedDepositedOrderCount > 0
              ? `يتضمن ${breakdown.unlinkedDepositedOrderCount} بوليصة غير مربوطة (${formatEgp(
                  breakdown.unlinkedDepositedNet
                )})`
              : `${breakdown.depositedCashoutCount} دفعة بنكية مرحّلة`}
          </div>
        </div>
      </div>

      {/* Ready-to-Deposit Verified Cashouts Queue */}
      {readyToDepositCashouts.length > 0 && (
        <section className="bg-amber-50/60 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black text-amber-900 dark:text-amber-200">
                دفعات مؤكدة من البنك وجاهزة للترحيل إلى خزينة التحصيلات ({readyToDepositCashouts.length})
              </h3>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                كل دفعة تُرحّل تلقائياً إلى حساب البنك وصاحب الحساب المذكور في إشعار التحويل الخاص بها.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDepositAllReadyCashouts(readyToDepositCashouts)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              ترحيل الكل الآن
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {readyToDepositCashouts.map(c => (
              <div
                key={c.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-slate-800 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onInspectCashoutId(c.cashoutId)}
                    className="text-xs font-black font-mono tabular-nums text-slate-900 dark:text-white hover:text-indigo-600 cursor-pointer"
                  >
                    {c.cashoutId}
                  </button>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                    {c.bankCreditorBank || 'حساب بنكي'}
                    {c.bankCreditorName ? ` — ${c.bankCreditorName}` : ''}
                  </div>
                  <div className="text-xs font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatEgp(c.bankMatchedAmount ?? c.cashoutAmount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDepositCashout(c)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ترحيل</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Bank Accounts Grid */}
      <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>حسابات البنوك داخل خزينة التحصيلات ({accounts.length})</span>
          </h3>
          {selectedAccountFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedAccountFilter('all')}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              عرض حركات كل الحسابات
            </button>
          )}
        </div>

        {accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center space-y-1.5">
            <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد حسابات بنكية مُسجّلة في خزينة التحصيلات بعد
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
              بمجرد الضغط على «ترحيل للخزينة» لأي دفعة مؤكدة بإشعار بنكي (أو إضافة حساب بنكي يدوياً)، سيتم إنشاء الحساب هنا باسم البنك وصاحب الحساب ورقم الـ IBAN بدون أي تداخل مع خزائن المتجر.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {accounts.map(acc => {
              const isSelected = selectedAccountFilter === acc.id;
              const isPaying = payoutAccountId === acc.id;
              return (
                <div
                  key={acc.id}
                  className={`rounded-2xl border p-4 space-y-3 transition-all ${
                    isSelected
                      ? 'border-emerald-400 dark:border-emerald-600 bg-emerald-50/30 dark:bg-emerald-950/15 ring-2 ring-emerald-500/10'
                      : 'border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="truncate">{acc.name}</span>
                      </div>
                      {(acc.bankName || acc.beneficiaryName) && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {acc.bankName ? `البنك: ${acc.bankName}` : ''}
                          {acc.bankName && acc.beneficiaryName ? ' · ' : ''}
                          {acc.beneficiaryName ? `صاحب الحساب: ${acc.beneficiaryName}` : ''}
                        </div>
                      )}
                      {acc.iban && (
                        <div className="text-[10.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          IBAN: {acc.iban}
                        </div>
                      )}
                    </div>

                    <div className="text-left shrink-0">
                      <div className="text-lg font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatEgp(acc.balance)}
                      </div>
                      <div className="text-[10px] font-bold text-slate-400">الرصيد الفعلي بالبنك</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
                    <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                        وارد: {formatEgp(acc.totalDeposited)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                      <span className="text-indigo-700 dark:text-indigo-400 font-bold">
                        مصروف للتجار: {formatEgp(acc.totalPaidOutToMerchants)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedAccountFilter(prev => (prev === acc.id ? 'all' : acc.id))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Filter className="w-3 h-3" />
                        <span>{isSelected ? 'مُصفّى' : 'حركات الحساب'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isPaying) {
                            setPayoutAccountId(null);
                          } else {
                            setPayoutAccountId(acc.id);
                            const suggested = Math.min(
                              Math.max(0, acc.balance),
                              breakdown.merchantWithdrawableReserved || acc.balance
                            );
                            setPayoutAmount(suggested > 0 ? String(suggested) : '');
                            setPayoutRef('');
                            setPayoutNote('');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <ArrowUpRight className="w-3 h-3" />
                        <span>{isPaying ? 'إلغاء' : 'صرف سحب للتاجر'}</span>
                      </button>
                    </div>
                  </div>

                  {isPaying && (
                    <div className="rounded-xl bg-white dark:bg-slate-950 border border-indigo-200 dark:border-indigo-800 p-3 space-y-2.5">
                      <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                        صرف طلب سحب لصاحب متجر «{storeName}» (يُخصم من «{acc.name}» ومن محفظة المتجر معاً)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={payoutAmount}
                          onChange={e => setPayoutAmount(e.target.value)}
                          placeholder="المبلغ (ج.م)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
                        />
                        <input
                          type="text"
                          value={payoutRef}
                          onChange={e => setPayoutRef(e.target.value)}
                          placeholder="مرجع التحويل / إنستاباي"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                        <input
                          type="text"
                          value={payoutNote}
                          onChange={e => setPayoutNote(e.target.value)}
                          placeholder="ملاحظة (اختياري)"
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const amt = Number(payoutAmount);
                            if (!Number.isFinite(amt) || amt <= 0) {
                              onNotify?.('أدخل مبلغ سحب صحيح أكبر من صفر.', 'error');
                              return;
                            }
                            onPayoutMerchant({
                              accountId: acc.id,
                              amount: amt,
                              reference: payoutRef,
                              note: payoutNote
                            });
                            setPayoutAccountId(null);
                            setPayoutAmount('');
                            setPayoutRef('');
                            setPayoutNote('');
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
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
      </section>

      {/* Transactions Ledger Table */}
      <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-black text-slate-900 dark:text-white">
              دفتر حركات خزينة التحصيلات البنكية
            </h3>
            <span className="text-[10.5px] font-mono tabular-nums px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
              {filteredTransactions.length} حركة
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'carrier_deposit', label: 'إيداعات الشحن' },
                  { id: 'merchant_payout', label: 'مسحوبات التجار' }
                ] as const
              ).map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTxTypeFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                    txTypeFilter === f.id
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={txSearch}
                onChange={e => setTxSearch(e.target.value)}
                placeholder="بحث برقم الدفعة أو البنك أو المرجع..."
                className="pr-8 pl-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 w-56"
              />
            </div>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد حركات مطابقة في سجل خزينة التحصيلات البنكية حالياً.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800 text-[11px]">
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">التاريخ</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">الحساب البنكي</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">النوع</th>
                  <th className="py-2.5 px-3 font-bold">البيان</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">المرجع / الدفعة</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">المسؤول</th>
                  <th className="py-2.5 px-3 font-bold text-left whitespace-nowrap">المبلغ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTransactions.map(tx => (
                  <tr
                    key={tx.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {tx.date.slice(0, 10)}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {tx.accountName}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold ${
                          tx.type === 'merchant_payout'
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {tx.type === 'merchant_payout' ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownLeft className="w-3 h-3" />
                        )}
                        <span>{tx.type === 'merchant_payout' ? 'صرف للتاجر' : 'إيداع تحصيل'}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                      {tx.description}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] whitespace-nowrap">
                      {tx.cashoutId ? (
                        <button
                          type="button"
                          onClick={() => onInspectCashoutId(tx.cashoutId!)}
                          className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          {tx.cashoutId}
                        </button>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          {tx.reference || '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {tx.operatorName || '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono tabular-nums font-black text-left whitespace-nowrap ${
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
        )}
      </section>
    </div>
  );
};

export default CollectionsTreasuryPanel;
