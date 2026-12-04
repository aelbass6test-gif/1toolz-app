import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  ArrowUpDown,
  Calculator,
  CheckCircle2,
  Download,
  MapPin,
  Package,
  Search,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Truck
} from 'lucide-react';
import type { Order, Settings } from '../types';
import {
  type AnalyticsScope,
  type AnalyticsTimeframe,
  buildCarrierPerformance,
  buildDailyTrend,
  buildGovernorateBreakdown,
  buildOrderAnalyticsSummary,
  buildTopProductsAnalytics,
  filterOrdersByAnalyticsTimeframe
} from '../utils/orderAnalytics';

export type AnalyticsTabId = 'summary' | 'chart' | 'govs' | 'products' | 'carriers';

interface OrdersAnalyticsDashboardProps {
  orders: Order[];
  settings?: Settings;
  activeTab: AnalyticsTabId;
  onTabChange: (tab: AnalyticsTabId) => void;
  onExportExcel?: () => void;
}

const CHART_PALETTE = ['#0f766e', '#2563eb', '#d97706', '#e11d48', '#475569', '#0891b2'];

const fmtMoney = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const fmtInt = (n: number): string =>
  Math.round(n).toLocaleString('en-US');

export const OrdersAnalyticsDashboard: React.FC<OrdersAnalyticsDashboardProps> = ({
  orders,
  settings,
  activeTab,
  onTabChange,
  onExportExcel
}) => {
  const [scope, setScope] = useState<AnalyticsScope>('collected');
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('all');
  const [chartMetric, setChartMetric] = useState<'financial' | 'volume'>('financial');
  const [productSearch, setProductSearch] = useState('');
  const [productSort, setProductSort] = useState<'revenue' | 'count' | 'profit' | 'returnRate'>('revenue');

  const timeframeOrders = useMemo(
    () => filterOrdersByAnalyticsTimeframe(orders, timeframe),
    [orders, timeframe]
  );

  const summary = useMemo(
    () => buildOrderAnalyticsSummary(timeframeOrders, settings, scope),
    [timeframeOrders, settings, scope]
  );

  const dailyTrendData = useMemo(
    () => buildDailyTrend(timeframeOrders, settings, scope),
    [timeframeOrders, settings, scope]
  );

  const govBreakdownData = useMemo(
    () => buildGovernorateBreakdown(timeframeOrders, settings, scope),
    [timeframeOrders, settings, scope]
  );

  const allProductsInScope = useMemo(
    () => buildTopProductsAnalytics(timeframeOrders, settings, scope),
    [timeframeOrders, settings, scope]
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = q
      ? allProductsInScope.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.sku && p.sku.toLowerCase().includes(q))
        )
      : allProductsInScope;

    return [...list].sort((a, b) => {
      if (productSort === 'count') return b.count - a.count || b.revenue - a.revenue;
      if (productSort === 'profit') return b.estimatedProfit - a.estimatedProfit;
      if (productSort === 'returnRate') {
        return (b.returnRatePct ?? -1) - (a.returnRatePct ?? -1) || b.returnedUnits - a.returnedUnits;
      }
      return b.revenue - a.revenue || b.count - a.count;
    });
  }, [allProductsInScope, productSearch, productSort]);

  const topChartProducts = useMemo(
    () => filteredProducts.slice(0, 6),
    [filteredProducts]
  );

  const carrierPerformanceData = useMemo(
    () => buildCarrierPerformance(timeframeOrders, settings),
    [timeframeOrders, settings]
  );

  const scopeLabelMap: Record<AnalyticsScope, string> = {
    collected: 'المُسلَّمة والمُحصَّلة فعلياً',
    pipeline: 'قيد التشغيل والشحن',
    returned: 'المرتجعات والفشل',
    all: 'كافة الطلبات'
  };

  const tabs: Array<{ id: AnalyticsTabId; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'summary', label: 'الملخص التنفيذي', icon: Calculator },
    { id: 'chart', label: 'الأداء الزمني', icon: TrendingUp },
    { id: 'govs', label: 'المحافظات', icon: MapPin },
    { id: 'products', label: 'تحليل المنتجات', icon: ShoppingBag },
    { id: 'carriers', label: 'شركات الشحن', icon: Truck }
  ];

  const scopeOptions: Array<{ id: AnalyticsScope; label: string; count: number }> = [
    { id: 'collected', label: 'المُسلَّمة والمُحصَّلة', count: summary.collectedCount },
    { id: 'pipeline', label: 'قيد الشحن والتجهيز', count: summary.inTransitCount + summary.pendingCount },
    { id: 'returned', label: 'المرتجعات والفشل', count: summary.returnedCount },
    { id: 'all', label: 'كافة الطلبات', count: summary.totalCount }
  ];

  const timeframeOptions: Array<{ id: AnalyticsTimeframe; label: string }> = [
    { id: 'all', label: 'كل الفترة' },
    { id: 'today', label: 'اليوم' },
    { id: '7d', label: 'آخر 7 أيام' },
    { id: '30d', label: 'آخر 30 يوم' },
    { id: 'month', label: 'هذا الشهر' }
  ];

  return (
    <div
      dir="rtl"
      className="w-full mt-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm text-right"
    >
      {/* Top Control Header */}
      <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              تحليلات المبيعات والأداء المالي
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span>النطاق المعروض: {scopeLabelMap[scope]}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{fmtInt(summary.scopedCount)} طلب داخل النطاق</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">إجمالي الفلترة {fmtInt(summary.totalCount)} طلب</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe Selector */}
            <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-x-auto max-w-full">
              {timeframeOptions.map((tf) => {
                const active = timeframe === tf.id;
                return (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setTimeframe(tf.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tf.label}
                  </button>
                );
              })}
            </div>

            {onExportExcel && (
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Download size={14} />
                <span>تصدير Excel</span>
              </button>
            )}
          </div>
        </div>

        {/* Scope & Section Navigation Row */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-1">
          {/* Primary Analytics Tabs */}
          <div className="flex items-center gap-1 border-b xl:border-b-0 border-slate-200 dark:border-slate-800 pb-2 xl:pb-0 overflow-x-auto no-scrollbar">
            {tabs.map((tab) => {
              const IconComp = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                      : 'bg-transparent text-slate-600 dark:text-slate-300 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <IconComp size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Scope Segmented Control */}
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg overflow-x-auto max-w-full">
            {scopeOptions.map((opt) => {
              const isSelected = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="tabular-nums opacity-75">({fmtInt(opt.count)})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Analytics Content Body */}
      <div className="p-5 sm:p-6 space-y-6">
        {/* TAB 1: EXECUTIVE SUMMARY */}
        {activeTab === 'summary' && (
          <div className="space-y-6">
            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  المبيعات المُحصَّلة فعلياً
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {fmtMoney(summary.collectedSalesTotal)}{' '}
                  <span className="text-xs font-normal text-slate-500">ج.م</span>
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  من {fmtInt(summary.collectedCount)} طلب مُسلَّم ومُحصَّل · متوسط{' '}
                  {summary.collectedCount > 0
                    ? fmtMoney(summary.collectedSalesTotal / summary.collectedCount)
                    : '0'}{' '}
                  ج.م
                </p>
              </div>

              <div className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  صافي الربح المُحقق (بعد كل التكاليف)
                </p>
                <p
                  className={`mt-2 text-2xl font-bold tabular-nums flex items-center gap-1.5 ${
                    summary.collectedNetProfitTotal >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {summary.collectedNetProfitTotal >= 0 ? (
                    <TrendingUp size={18} />
                  ) : (
                    <TrendingDown size={18} />
                  )}
                  <span>
                    {fmtMoney(summary.collectedNetProfitTotal)}{' '}
                    <span className="text-xs font-normal opacity-75">ج.م</span>
                  </span>
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  هامش صافي:{' '}
                  {summary.collectedSalesTotal > 0
                    ? ((summary.collectedNetProfitTotal / summary.collectedSalesTotal) * 100).toFixed(1)
                    : '0.0'}
                  %
                </p>
              </div>

              <div className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  مصاريف الشحن والرسوم الفعلية
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {fmtMoney(summary.actualDispatchedCarrierFeesTotal)}{' '}
                  <span className="text-xs font-normal text-slate-500">ج.م</span>
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  شامل الشحن والتأمين والضريبة · خسائر المرتجع: {fmtMoney(summary.returnedLossTotal)} ج.م
                </p>
              </div>

              <div className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  تحصيلات متوقعة (قيد التشغيل)
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {fmtMoney(summary.pendingCollectionCod)}{' '}
                  <span className="text-xs font-normal text-slate-500">ج.م</span>
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  نسبة نجاح التسليم الفعلية: {summary.deliverySuccessRate.toFixed(1)}% · مرتجع{' '}
                  {summary.returnRate.toFixed(1)}%
                </p>
              </div>
            </div>

            {/* Pipeline Distribution + Financial Breakdown Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Order Pipeline Lifecycle Table */}
              <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                  <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    توزيع دورة الطلبات
                  </h5>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    اضغط على أي صف لتغيير نطاق التحليل
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                  {[
                    {
                      label: 'مُسلَّمة ومُحصَّلة فعلياً',
                      count: summary.collectedCount,
                      scopeTarget: 'collected' as AnalyticsScope,
                      tone: 'text-emerald-700 dark:text-emerald-400',
                      barClass: 'bg-emerald-600'
                    },
                    {
                      label: 'قيد الشحن والتوصيل مع المندوب',
                      count: summary.inTransitCount,
                      scopeTarget: 'pipeline' as AnalyticsScope,
                      tone: 'text-blue-700 dark:text-blue-400',
                      barClass: 'bg-blue-600'
                    },
                    {
                      label: 'بانتظار التأكيد أو التجهيز (لم تُشحن)',
                      count: summary.pendingCount,
                      scopeTarget: 'pipeline' as AnalyticsScope,
                      tone: 'text-amber-700 dark:text-amber-400',
                      barClass: 'bg-amber-500'
                    },
                    {
                      label: 'مرتجعات وفشل توصيل',
                      count: summary.returnedCount,
                      scopeTarget: 'returned' as AnalyticsScope,
                      tone: 'text-rose-700 dark:text-rose-400',
                      barClass: 'bg-rose-600'
                    },
                    {
                      label: 'ملغاة أو مؤرشفة',
                      count: summary.cancelledCount,
                      scopeTarget: 'all' as AnalyticsScope,
                      tone: 'text-slate-600 dark:text-slate-400',
                      barClass: 'bg-slate-400'
                    }
                  ].map((stage) => {
                    const pct =
                      summary.totalCount > 0 ? (stage.count / summary.totalCount) * 100 : 0;
                    return (
                      <button
                        key={stage.label}
                        type="button"
                        onClick={() => setScope(stage.scopeTarget)}
                        className="w-full px-5 py-3.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                              {stage.label}
                            </span>
                            <span className={`text-xs font-bold tabular-nums ${stage.tone}`}>
                              {fmtInt(stage.count)} ({pct.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${stage.barClass}`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scoped Financial Ledger Statement */}
              <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                  <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ملخص قائمة الدخل ({scopeLabelMap[scope]})
                  </h5>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {fmtInt(summary.scopedCount)} طلب
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs flex-1">
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      إجمالي قيمة الطلبات المحققة
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                      {fmtMoney(summary.scopedSalesTotal)} ج.م
                    </span>
                  </div>
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      (-) تكلفة البضائع (COGS)
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      {fmtMoney(summary.scopedProductCostTotal)} ج.م
                    </span>
                  </div>
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      (-) مصاريف الشحن والرسوم والضرائب
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      {fmtMoney(summary.scopedCarrierFeesTotal)} ج.م
                    </span>
                  </div>
                  <div className="px-5 py-3.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      متوسط قيمة الطلب الواحد
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      {fmtMoney(summary.scopedAvgOrderValue)} ج.م
                    </span>
                  </div>
                  <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {scope === 'collected'
                        ? '(=) صافي الربح الفعلي للنطاق'
                        : scope === 'returned'
                        ? '(=) صافي أثر المرتجعات'
                        : '(=) صافي الربح / الخسارة (تقديري)'}
                    </span>
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        summary.scopedNetProfitTotal >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {fmtMoney(summary.scopedNetProfitTotal)} ج.م
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: TIME SERIES */}
        {activeTab === 'chart' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  التطور اليومي للمبيعات والأرباح — {scopeLabelMap[scope]}
                </h5>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  آخر 30 يوماً نشطاً داخل النطاق الزمني المحدد
                </p>
              </div>
              <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setChartMetric('financial')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    chartMetric === 'financial'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  الإيراد وصافي الربح (ج.م)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('volume')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    chartMetric === 'volume'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  عدد الطلبات يومياً
                </button>
              </div>
            </div>

            {dailyTrendData.length === 0 ? (
              <div className="p-10 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-500 dark:text-slate-400">
                لا توجد طلبات ضمن «{scopeLabelMap[scope]}» في الفترة المحددة. جرّب اختيار «كافة الطلبات» أو نطاق زمني أوسع.
              </div>
            ) : (
              <>
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5">
                  <div className="h-72 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      {chartMetric === 'financial' ? (
                        <AreaChart data={dailyTrendData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                          <defs>
                            <linearGradient id="analyticsSalesFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#2563eb" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="analyticsProfitFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#059669" stopOpacity={0.25} />
                              <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.6} />
                          <XAxis dataKey="labelAr" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                          <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                          <Tooltip
                            formatter={(val: number, name: string) => [`${fmtMoney(Number(val))} ج.م`, name]}
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              border: '1px solid #1e293b',
                              borderRadius: '8px',
                              color: '#f8fafc',
                              fontSize: '12px',
                              textAlign: 'right'
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                          <Area
                            type="monotone"
                            name="المبيعات (ج.م)"
                            dataKey="sales"
                            stroke="#2563eb"
                            strokeWidth={2.5}
                            fill="url(#analyticsSalesFill)"
                          />
                          <Area
                            type="monotone"
                            name={
                              scope === 'collected'
                                ? 'صافي الربح الفعلي (ج.م)'
                                : scope === 'returned'
                                ? 'صافي أثر المرتجعات (ج.م)'
                                : 'صافي الربح التقديري (ج.م)'
                            }
                            dataKey="profit"
                            stroke="#059669"
                            strokeWidth={2.5}
                            fill="url(#analyticsProfitFill)"
                          />
                        </AreaChart>
                      ) : (
                        <BarChart data={dailyTrendData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.6} />
                          <XAxis dataKey="labelAr" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                          <Tooltip
                            formatter={(val: number) => [`${fmtInt(Number(val))} طلب`, 'عدد الطلبات']}
                            contentStyle={{
                              backgroundColor: '#0f172a',
                              border: '1px solid #1e293b',
                              borderRadius: '8px',
                              color: '#f8fafc',
                              fontSize: '12px',
                              textAlign: 'right'
                            }}
                          />
                          <Bar name="عدد الطلبات" dataKey="count" fill="#0f766e" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Compact Daily Audit Table */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">التاريخ</th>
                        <th className="py-2.5 px-4 font-semibold">الطلبات</th>
                        <th className="py-2.5 px-4 font-semibold">إجمالي المبيعات</th>
                        <th className="py-2.5 px-4 font-semibold">مصاريف الشحن</th>
                        <th className="py-2.5 px-4 font-semibold">
                          {scope === 'collected'
                            ? 'صافي الربح الفعلي'
                            : scope === 'returned'
                            ? 'صافي أثر المرتجعات'
                            : 'صافي الربح (تقديري)'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {[...dailyTrendData].reverse().slice(0, 10).map((d) => (
                        <tr key={d.dateStr} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                            {d.dateStr}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                            {fmtInt(d.count)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white tabular-nums">
                            {fmtMoney(d.sales)} ج.م
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                            {fmtMoney(d.carrierFees)} ج.م
                          </td>
                          <td
                            className={`py-2.5 px-4 font-bold tabular-nums ${
                              d.profit >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtMoney(d.profit)} ج.م
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: GOVERNORATES */}
        {activeTab === 'govs' && (
          <div className="space-y-5">
            <div>
              <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                توزيع المبيعات وكفاءة التسليم حسب المحافظة — {scopeLabelMap[scope]}
              </h5>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تم توحيد أسماء المحافظات العربية والإنجليزية تلقائياً لدمج طلبات المتجر وشيتات الشحن
              </p>
            </div>

            {govBreakdownData.length === 0 ? (
              <div className="p-10 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-500 dark:text-slate-400">
                لا توجد شحنات مسجلة في «{scopeLabelMap[scope]}» خلال الفترة المحددة.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Governorate Table */}
                <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-3 px-4 font-semibold">المحافظة</th>
                        <th className="py-3 px-3 font-semibold">الطلبات</th>
                        <th className="py-3 px-3 font-semibold">المبيعات</th>
                        <th className="py-3 px-3 font-semibold">صافي الربح</th>
                        <th className="py-3 px-3 font-semibold">نسبة النجاح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {govBreakdownData.slice(0, 12).map((gov) => (
                        <tr key={gov.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                            {gov.name}
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300 tabular-nums">
                            {fmtInt(gov.count)}
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white tabular-nums">
                            {fmtMoney(gov.sales)} ج.م
                          </td>
                          <td
                            className={`py-3 px-3 font-bold tabular-nums ${
                              gov.netProfit >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fmtMoney(gov.netProfit)} ج.م
                          </td>
                          <td className="py-3 px-3 tabular-nums">
                            {gov.deliveryRate === null ? (
                              <span className="text-slate-400">قيد التشغيل</span>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  gov.deliveryRate >= 80
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : gov.deliveryRate >= 55
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {gov.deliveryRate.toFixed(0)}%
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Governorate Bar Chart */}
                <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h6 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-3">
                    أعلى 8 محافظات حسب قيمة المبيعات
                  </h6>
                  <div className="h-72 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={govBreakdownData.slice(0, 8)}
                        margin={{ top: 10, right: 10, left: 0, bottom: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.6} />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 10, fill: '#64748b' }}
                          tickLine={false}
                        />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} />
                        <Tooltip
                          formatter={(val: number, name: string) => [
                            name.includes('مبيعات') ? `${fmtMoney(Number(val))} ج.م` : fmtInt(Number(val)),
                            name
                          ]}
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            border: '1px solid #1e293b',
                            borderRadius: '8px',
                            color: '#f8fafc',
                            fontSize: '12px'
                          }}
                        />
                        <Bar name="المبيعات (ج.م)" dataKey="sales" fill="#0f766e" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: PRODUCTS PERFORMANCE */}
        {activeTab === 'products' && (
          <div className="space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  أداء المنتجات — {scopeLabelMap[scope]}
                </h5>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يعرض الإيراد الفعلي وتكلفة البضاعة وحصة الشحن وصافي الربح ونسبة المرتجع لكل منتج
                </p>
              </div>

              {/* Search & Sort Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="بحث باسم المنتج أو الكود..."
                    className="pr-8 pl-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 w-48 sm:w-56"
                  />
                </div>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                  <ArrowUpDown size={13} className="text-slate-400" />
                  <select
                    value={productSort}
                    onChange={(e) => setProductSort(e.target.value as any)}
                    className="bg-transparent text-slate-700 dark:text-slate-200 font-semibold focus:outline-none cursor-pointer"
                  >
                    <option value="revenue">ترتيب: الأعلى إيراداً</option>
                    <option value="count">ترتيب: الأعلى كمية</option>
                    <option value="profit">ترتيب: الأعلى صافي ربح</option>
                    <option value="returnRate">ترتيب: الأعلى مرتجعاً</option>
                  </select>
                </div>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="p-10 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-500 dark:text-slate-400 space-y-2">
                <Package size={24} className="mx-auto text-slate-400" />
                <p>
                  {productSearch
                    ? 'لا توجد منتجات مطابقة لعبارة البحث.'
                    : `لا توجد مبيعات منتجات مسجلة ضمن «${scopeLabelMap[scope]}» في هذا النطاق.`}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Full Products Audit Table */}
                <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-3 px-4 font-semibold">#</th>
                        <th className="py-3 px-3 font-semibold">المنتج</th>
                        <th className="py-3 px-3 font-semibold">الكمية</th>
                        <th className="py-3 px-3 font-semibold">الإيراد</th>
                        <th className="py-3 px-3 font-semibold">التكلفة + الشحن</th>
                        <th className="py-3 px-3 font-semibold">صافي الربح</th>
                        <th className="py-3 px-3 font-semibold">المرتجع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredProducts.map((p, index) => (
                        <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-3 px-4 text-slate-400 font-semibold tabular-nums">
                            {index + 1}
                          </td>
                          <td className="py-3 px-3 max-w-[230px]">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate" title={p.name}>
                              {p.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                              {fmtInt(p.ordersCount)} طلب
                              {p.sku ? ` · ${p.sku}` : ''}
                            </p>
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {fmtInt(p.count)} قطعة
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                            {fmtMoney(p.revenue)} ج.م
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {fmtMoney(p.cost + p.carrierShare)} ج.م
                          </td>
                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            <span
                              className={`font-bold ${
                                p.estimatedProfit >= 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {fmtMoney(p.estimatedProfit)} ج.م
                            </span>
                            {p.revenue > 0 && (
                              <span className="text-[11px] text-slate-400 mr-1.5">
                                ({p.profitMarginPct.toFixed(0)}%)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            {p.returnRatePct === null ? (
                              <span className="text-slate-400">-</span>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  p.returnRatePct > 20
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : p.returnRatePct > 0
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {p.returnRatePct.toFixed(0)}% ({fmtInt(p.returnedUnits)})
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Revenue Share Donut + Clean Full-Name Breakdown */}
                <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div>
                    <h6 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      حصة المنتجات من الإيرادات
                    </h6>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      أعلى {topChartProducts.length} منتجات في النطاق المحدد
                    </p>
                  </div>

                  <div className="h-48 w-full" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={topChartProducts}
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={72}
                          paddingAngle={3}
                          dataKey="revenue"
                        >
                          {topChartProducts.map((entry, idx) => (
                            <Cell
                              key={entry.id}
                              fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(v: number, _n: string, props: any) => [
                            `${fmtMoney(Number(v))} ج.م`,
                            props?.payload?.name || ''
                          ]}
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            border: '1px solid #1e293b',
                            borderRadius: '8px',
                            color: '#f8fafc',
                            fontSize: '12px',
                            textAlign: 'right'
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                    {topChartProducts.map((p, idx) => {
                      const totalRev = topChartProducts.reduce((s, x) => s + x.revenue, 0);
                      const sharePct = totalRev > 0 ? (p.revenue / totalRev) * 100 : 0;
                      return (
                        <div
                          key={p.id}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-sm shrink-0"
                              style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                            />
                            <span className="text-slate-700 dark:text-slate-200 font-medium truncate" title={p.name}>
                              {p.name}
                            </span>
                          </div>
                          <span className="text-slate-900 dark:text-white font-semibold tabular-nums shrink-0">
                            {sharePct.toFixed(0)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: SHIPPING CARRIERS PERFORMANCE */}
        {activeTab === 'carriers' && (
          <div className="space-y-5">
            <div>
              <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                أداء شركات الشحن والتوصيل الفعلي
              </h5>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يحسب نسبة النجاح على الشحنات المنتهية فقط (مُسلَّمة مقابل مرتجع) ويفصل الطلبات التي لم تُشحن بعد
              </p>
            </div>

            {carrierPerformanceData.length === 0 ? (
              <div className="p-10 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-sm text-slate-500 dark:text-slate-400">
                لا توجد شحنات مسجلة عبر شركات الشحن ضمن الفلتر الحالي.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {carrierPerformanceData.map((item) => {
                  const rateVal = item.rate ?? 0;
                  const decidedCount = item.delivered + item.returned;
                  const rateColor =
                    item.rate === null
                      ? 'text-slate-500 dark:text-slate-400'
                      : rateVal >= 80
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : rateVal >= 60
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400';
                  const barColor =
                    item.rate === null
                      ? 'bg-slate-300 dark:bg-slate-700'
                      : rateVal >= 80
                      ? 'bg-emerald-600'
                      : rateVal >= 60
                      ? 'bg-amber-500'
                      : 'bg-rose-600';

                  return (
                    <div
                      key={item.name}
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                    >
                      {/* Carrier Identity & Counts Breakdown */}
                      <div className="min-w-[220px] space-y-1">
                        <div className="flex items-center gap-2">
                          <Truck size={16} className="text-slate-500 shrink-0" />
                          <h6 className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.name}
                          </h6>
                          {item.rate !== null && item.rate >= 85 && decidedCount >= 3 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 size={12} /> أداء ممتاز
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {fmtInt(item.dispatchedCount)} شحنة مُرسلة فعلياً
                          {item.preDispatchCount > 0
                            ? ` · ${fmtInt(item.preDispatchCount)} طلب قبل الشحن`
                            : ''}
                          {item.cancelled > 0 ? ` · ${fmtInt(item.cancelled)} ملغي` : ''}
                        </p>
                      </div>

                      {/* Delivery Success Progress & Counters */}
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            نسبة التسليم الفعلية ({fmtInt(decidedCount)} منتهية)
                          </span>
                          <span className={`font-bold tabular-nums ${rateColor}`}>
                            {item.rate === null ? 'لا توجد شحنات منتهية بعد' : `${item.rate.toFixed(1)}%`}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${barColor} transition-all duration-300`}
                            style={{ width: `${item.rate === null ? 0 : Math.min(100, rateVal)}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {fmtInt(item.delivered)} ناجحة
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-blue-700 dark:text-blue-400 font-semibold">
                            {fmtInt(item.inTransit)} في الطريق
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">
                            {fmtInt(item.returned)} مرتجع
                          </span>
                        </div>
                      </div>

                      {/* Actual Carrier Cost Summary */}
                      <div className="flex sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-2 lg:min-w-[160px] pt-3 lg:pt-0 border-t lg:border-t-0 lg:border-r border-slate-200 dark:border-slate-800 lg:pr-5">
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            متوسط تكلفة الشحنة
                          </p>
                          <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                            {fmtMoney(item.avgFee)}{' '}
                            <span className="text-xs font-normal text-slate-500">ج.م</span>
                          </p>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          إجمالي الرسوم: {fmtMoney(item.fees)} ج.م
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
