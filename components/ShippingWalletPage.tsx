import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  History,
  Plus,
  Search,
  Truck,
  Wallet as WalletIcon,
  X,
  CheckCircle2,
  Scale,
  RotateCcw
} from 'lucide-react';
import { Order, Settings, ShippingPointsTransaction, Treasury, Wallet } from '../types';
import { ensureStoreCommerceState } from '../utils/commerceEcosystem';
import {
  applyShippingPointsDeltaToSettings,
  computeCentralWalletAvailableBalance,
  getEffectivePrepaidShippingPoints,
  isShippingPointsPaidOrder
} from '../utils/shippingPointsWallet';
import { getStoreOwnedOrders } from '../utils/merchantProducts';
import { inAppToast } from '../utils/inAppAlert';

interface ShippingWalletPageProps {
  wallet: Wallet;
  setWallet: React.Dispatch<React.SetStateAction<Wallet>>;
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings>>;
  orders: Order[];
  treasury?: Treasury;
  setTreasury?: (updater: any) => void;
  currentUser?: any;
  activeStore?: { id?: string; name?: string };
  activeStoreId?: string;
}

type TxFilter = 'all' | 'topup' | 'deduction' | 'refund';

const ShippingWalletPage: React.FC<ShippingWalletPageProps> = ({
  wallet,
  setWallet,
  settings,
  setSettings,
  orders: allOrders,
  treasury,
  currentUser,
  activeStore,
  activeStoreId: propStoreId
}) => {
  const navigate = useNavigate();
  const { storeId: paramStoreId } = useParams();
  const activeStoreId = paramStoreId || propStoreId || activeStore?.id || '';
  const storePrefix = activeStoreId ? `/store/${activeStoreId}` : '';

  const orders = useMemo(() => getStoreOwnedOrders(allOrders), [allOrders]);

  const [txFilter, setTxFilter] = useState<TxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupAmount, setTopupAmount] = useState('500');

  const commerceState = useMemo(
    () => ensureStoreCommerceState(settings, activeStoreId),
    [settings, activeStoreId]
  );

  const balance = Number(commerceState.shippingPointsBalance || 0);
  const transactions: ShippingPointsTransaction[] = useMemo(
    () =>
      Array.isArray(commerceState.shippingPointsTransactions)
        ? commerceState.shippingPointsTransactions
        : [],
    [commerceState.shippingPointsTransactions]
  );

  const availableCentralBalance = useMemo(
    () => computeCentralWalletAvailableBalance(wallet, orders, settings, treasury),
    [wallet, orders, settings, treasury]
  );

  const stats = useMemo(() => {
    let totalToppedUp = 0;
    let totalDeducted = 0;
    let totalRefunded = 0;

    transactions.forEach(tx => {
      const amt = Number(tx.pointsDelta || 0);
      if (tx.type === 'topup_from_wallet' || tx.type === 'admin_grant') {
        totalToppedUp += Math.max(0, amt);
      } else if (tx.type === 'order_deduction' || tx.type === 'extra_carrier_adjustment') {
        totalDeducted += amt < 0 ? Math.abs(amt) : 0;
      } else if (tx.type === 'order_refund') {
        totalRefunded += Math.max(0, amt);
      }
    });

    const prepaidOrders = orders.filter(
      o => isShippingPointsPaidOrder(o) && !o.shippingPointsRefundedAt
    );
    const overageOrders = prepaidOrders.filter(o => Number(o.shippingOverageDeducted || 0) > 0);
    const totalOverageDeducted = overageOrders.reduce(
      (s, o) => s + Math.max(0, Number(o.shippingOverageDeducted || 0)),
      0
    );

    return {
      totalToppedUp: Math.round(totalToppedUp * 100) / 100,
      totalDeducted: Math.round(totalDeducted * 100) / 100,
      totalRefunded: Math.round(totalRefunded * 100) / 100,
      prepaidOrdersCount: prepaidOrders.length,
      overageOrdersCount: overageOrders.length,
      totalOverageDeducted: Math.round(totalOverageDeducted * 100) / 100,
      prepaidOrders
    };
  }, [transactions, orders]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter(tx => {
      if (txFilter === 'topup' && tx.type !== 'topup_from_wallet' && tx.type !== 'admin_grant') {
        return false;
      }
      if (
        txFilter === 'deduction' &&
        tx.type !== 'order_deduction' &&
        tx.type !== 'extra_carrier_adjustment'
      ) {
        return false;
      }
      if (txFilter === 'refund' && tx.type !== 'order_refund') {
        return false;
      }
      if (!q) return true;
      return (
        String(tx.titleAr || '').toLowerCase().includes(q) ||
        String(tx.orderNumber || '').toLowerCase().includes(q) ||
        String(tx.notes || '').toLowerCase().includes(q) ||
        String(tx.performedBy || '').toLowerCase().includes(q)
      );
    });
  }, [transactions, txFilter, searchQuery]);

  const handleTopupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(topupAmount) * 100) / 100;
    if (!Number.isFinite(amt) || amt <= 0) {
      inAppToast('أدخل مبلغاً صحيحاً أكبر من الصفر.', 'warning');
      return;
    }
    if (amt > availableCentralBalance) {
      inAppToast(
        `الرصيد المتاح بالمحفظة المركزية (${availableCentralBalance.toLocaleString()} ج.م) غير كافٍ.`,
        'error'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const txId = `SPT-TOP-${Date.now()}`;

    setWallet(prev => ({
      ...prev,
      balance: Number(((prev.balance || 0) - amt).toFixed(2)),
      transactions: [
        {
          id: txId,
          type: 'سحب',
          amount: amt,
          date: nowIso,
          status: 'completed',
          category: 'shipping',
          note: `شحن محفظة مصاريف الشحن المقدم (${amt.toLocaleString()} ج.م)`,
          details: { destinationType: 'shipping_points_wallet' }
        },
        ...(prev.transactions || [])
      ]
    }));

    setSettings(prev =>
      applyShippingPointsDeltaToSettings({
        settings: prev,
        storeId: activeStoreId,
        deltaPoints: amt,
        type: 'topup_from_wallet',
        txId,
        titleAr: `شحن محفظة الشحن المقدم من الأرباح المتاحة (+${amt.toLocaleString()} ج.م)`,
        notes: 'تحويل فوري من المحفظة المالية المركزية',
        performedBy: currentUser?.fullName || currentUser?.name || 'صاحب المتجر'
      }).nextSettings
    );

    setShowTopupModal(false);
    inAppToast(`تم شحن ${amt.toLocaleString()} ج.م في محفظة مصاريف الشحن المقدم بنجاح.`, 'success');
  };

  const getTxTypeLabel = (type: ShippingPointsTransaction['type']): string => {
    if (type === 'topup_from_wallet') return 'شحن من المحفظة المركزية';
    if (type === 'admin_grant') return 'شحن من الإدارة';
    if (type === 'order_deduction') return 'خصم شحن مقدم';
    if (type === 'extra_carrier_adjustment') return 'تعديل رسوم الشحن';
    if (type === 'order_refund') return 'استرداد ملغي قبل الإرسال';
    return 'حركة';
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6 text-right">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => navigate(`${storePrefix}/wallet`)}
              className="hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              المحفظة الماليّة المركزيّة
            </button>
            <span aria-hidden="true">/</span>
            <span className="text-slate-900 dark:text-slate-200 font-bold">
              محفظة مصاريف الشحن المقدم
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
            محفظة مصاريف الشحن المقدم
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
            يُشحن الرصيد بالجنيه ويُخصم منه الشحن والتأمين والمعاينة والضريبة ورسوم التحصيل مقدماً حسب إعدادات شركة الشحن، لتنزل مبالغ التحصيل كاملةً بالمحفظة المركزية باستثناء أي فرق وزن أو حجم تحتسبه شركة الشحن.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => navigate(`${storePrefix}/wallet`)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <WalletIcon size={15} />
            <span>المحفظة المركزية</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTopupModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus size={15} />
            <span>شحن محفظة الشحن المقدم</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>الرصيد المتاح للشحن المقدم</span>
            <Truck size={16} className="text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {balance.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
            <span className="text-xs font-bold text-slate-400">ج.م</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            المتاح بالمحفظة المركزية للتحويل:{' '}
            <span className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300">
              {availableCentralBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>إجمالي الشحنات المسددة مقدماً</span>
            <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.prepaidOrdersCount.toLocaleString('en-US')}{' '}
            <span className="text-xs font-bold text-slate-400">أوردر</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            إجمالي المخصوم مقدماً:{' '}
            <span className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300">
              {stats.totalDeducted.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>فروقات الوزن/الحجم المخصومة</span>
            <Scale size={16} className="text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.totalOverageDeducted.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
            <span className="text-xs font-bold text-slate-400">ج.م</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            عدد الشحنات بفروق وزن/حجم:{' '}
            <span className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300">
              {stats.overageOrdersCount}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>الإيداعات والاستردادات</span>
            <RotateCcw size={16} className="text-slate-500 dark:text-slate-400" />
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.totalToppedUp.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
            <span className="text-xs font-bold text-slate-400">ج.م</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            مسترد من الإلغاء قبل الإرسال:{' '}
            <span className="font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
              +{stats.totalRefunded.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
            </span>
          </div>
        </div>
      </div>

      {/* Ledger Section */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History size={17} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 className="text-sm font-black text-slate-900 dark:text-white">
              سجل حركات محفظة الشحن المقدم
            </h2>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              ({filteredTransactions.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                size={14}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الأوردر أو البيان..."
                className="pr-8 pl-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-56"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'topup', label: 'الإيداعات' },
                { id: 'deduction', label: 'خصومات الشحن' },
                { id: 'refund', label: 'الاستردادات' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTxFilter(tab.id as TxFilter)}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    txFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <Truck size={22} />
            </div>
            <div className="text-sm font-black text-slate-800 dark:text-slate-200">
              {transactions.length === 0
                ? 'لا توجد حركات في محفظة مصاريف الشحن المقدم حتى الآن'
                : 'لا توجد نتائج مطابقة للبحث أو الفلتر المحدد'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              يمكنك شحن الرصيد من أرباحك المتاحة بالمحفظة المركزية الآن لاستخدامه في سداد مصاريف الشحن مقدماً عند إنشاء الأوردرات.
            </p>
            {transactions.length === 0 && (
              <button
                type="button"
                onClick={() => setShowTopupModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-colors cursor-pointer"
              >
                <Plus size={14} />
                <span>شحن رصيد الشحن المقدم</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">البيان والتفاصيل</th>
                  <th className="py-3 px-4 whitespace-nowrap">النوع</th>
                  <th className="py-3 px-4 whitespace-nowrap">التاريخ</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">المبلغ</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">الرصيد بعد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredTransactions.map(tx => {
                  const isCredit = tx.pointsDelta >= 0;
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          {isCredit ? (
                            <ArrowDownLeft size={14} className="text-emerald-600 shrink-0" />
                          ) : (
                            <ArrowUpRight size={14} className="text-rose-600 shrink-0" />
                          )}
                          <span>{tx.titleAr}</span>
                        </div>
                        {(tx.notes || tx.orderNumber || tx.performedBy) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                            {tx.orderNumber && (
                              <span className="font-mono">أوردر #{tx.orderNumber}</span>
                            )}
                            {tx.orderNumber && tx.notes && <span aria-hidden="true">·</span>}
                            {tx.notes && <span>{tx.notes}</span>}
                            {(tx.orderNumber || tx.notes) && tx.performedBy && (
                              <span aria-hidden="true">·</span>
                            )}
                            {tx.performedBy && <span>{tx.performedBy}</span>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {getTxTypeLabel(tx.type)}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {new Date(tx.date).toLocaleString('ar-EG')}
                      </td>
                      <td
                        className={`py-3 px-4 text-left font-mono tabular-nums font-black whitespace-nowrap ${
                          isCredit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isCredit ? '+' : ''}
                        {Number(tx.pointsDelta || 0).toLocaleString('en-US', {
                          maximumFractionDigits: 2
                        })}{' '}
                        ج.م
                      </td>
                      <td className="py-3 px-4 text-left font-mono tabular-nums text-slate-700 dark:text-slate-300 font-bold whitespace-nowrap">
                        {Number(tx.balanceAfter || 0).toLocaleString('en-US', {
                          maximumFractionDigits: 2
                        })}{' '}
                        ج.م
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Prepaid Orders Summary */}
      {stats.prepaidOrders.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900 dark:text-white">
                الأوردرات المسددة من محفظة الشحن المقدم
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                عرض المبالغ المسددة مقدماً، مبلغ التحصيل الكامل للمحفظة المركزية، وأي فروقات وزن أو حجم مخصومة
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {stats.prepaidOrders.length} أوردر
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">رقم الطلب والعميل</th>
                  <th className="py-3 px-4">شركة الشحن والحالة</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">مبلغ التحصيل (المركزية)</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">الشحن المقدم المخصوم</th>
                  <th className="py-3 px-4 text-left whitespace-nowrap">فرق الوزن/الحجم</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {stats.prepaidOrders.slice(0, 50).map(order => {
                  const prepaid = getEffectivePrepaidShippingPoints(order);
                  const overage = Math.max(0, Number(order.shippingOverageDeducted || 0));
                  const codTotal = Math.max(
                    0,
                    Number(order.totalAmountOverride ?? order.totalPrice ?? 0)
                  );
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white font-mono">
                          #{order.orderNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {order.customerName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>{order.shippingCompany || 'غير محددة'}</span>
                        <span aria-hidden="true" className="mx-1.5 text-slate-400">
                          ·
                        </span>
                        <span>{String(order.status || '').replace(/_/g, ' ')}</span>
                      </td>
                      <td className="py-3 px-4 text-left font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {codTotal.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
                      </td>
                      <td className="py-3 px-4 text-left font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        -{prepaid.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
                      </td>
                      <td
                        className={`py-3 px-4 text-left font-mono tabular-nums font-bold whitespace-nowrap ${
                          overage > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {overage > 0
                          ? `-${overage.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`
                          : '0 ج.م'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Top-up Modal */}
      {showTopupModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setShowTopupModal(false)}
        >
          <form
            onClick={e => e.stopPropagation()}
            onSubmit={handleTopupSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 text-right"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <ArrowRightLeft size={17} className="text-indigo-600" />
                <span>شحن محفظة مصاريف الشحن المقدم</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowTopupModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
              <span>المتاح للتحويل من المحفظة المركزية:</span>
              <span className="font-mono tabular-nums font-black text-indigo-600 dark:text-indigo-400">
                {availableCentralBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1.5">
                المبلغ المطلوب شحنه (ج.م)
              </label>
              <input
                type="number"
                min={1}
                step="any"
                value={topupAmount}
                onChange={e => setTopupAmount(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono tabular-nums font-black text-slate-900 dark:text-white"
                required
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                يُخصص هذا الرصيد لسداد كامل مصاريف الشحن حسب إعدادات شركة الشحن مقدماً، ليصلك تحصيل الطلب كاملاً بالمحفظة المركزية (مع خصم فرق الوزن أو الحجم فقط إن وُجد).
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
              >
                تأكيد الشحن الآن
              </button>
              <button
                type="button"
                onClick={() => setShowTopupModal(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ShippingWalletPage;
