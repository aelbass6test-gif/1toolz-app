import { EGYPT_GOVERNORATES } from '../constants';
import type { Order, OrderItem, Settings } from '../types';
import {
  calculateOrderProfitLoss,
  findProductInSettings,
  getLatestProductCost,
  getOrderCollectionAmount,
  getOrderProductCost,
  isCancelledOrderWithShippingLoss
} from './financials';

export type AnalyticsScope = 'collected' | 'pipeline' | 'returned' | 'all';
export type AnalyticsTimeframe = 'all' | 'today' | '7d' | '30d' | 'month';
export type OrderAnalyticsBucket = 'collected' | 'in_transit' | 'pending' | 'returned' | 'cancelled';

export interface OrderAnalyticsSummary {
  totalCount: number;
  collectedCount: number;
  inTransitCount: number;
  pendingCount: number;
  returnedCount: number;
  cancelledCount: number;
  // Scoped metrics (for active AnalyticsScope)
  scopedCount: number;
  scopedSalesTotal: number;
  scopedProductCostTotal: number;
  scopedCarrierFeesTotal: number;
  scopedNetProfitTotal: number;
  scopedAvgOrderValue: number;
  scopedProfitMarginPct: number;
  // Global real-world metrics across the filtered orders
  collectedSalesTotal: number;
  collectedNetProfitTotal: number;
  collectedProductCostTotal: number;
  collectedCarrierFeesTotal: number;
  pendingCollectionCod: number;
  actualDispatchedCarrierFeesTotal: number;
  returnedLossTotal: number;
  deliverySuccessRate: number;
  returnRate: number;
  decidedShipmentsCount: number;
}

export interface DailyAnalyticsPoint {
  dateStr: string;
  labelAr: string;
  sales: number;
  profit: number;
  carrierFees: number;
  count: number;
}

export interface GovernorateAnalyticsRow {
  name: string;
  count: number;
  sales: number;
  netProfit: number;
  successCount: number;
  returnCount: number;
  inTransitCount: number;
  deliveryRate: number | null;
  avgOrderValue: number;
}

export interface ProductAnalyticsRow {
  id: string;
  name: string;
  sku?: string;
  count: number;
  ordersCount: number;
  revenue: number;
  cost: number;
  carrierShare: number;
  estimatedProfit: number;
  profitMarginPct: number;
  deliveredUnits: number;
  returnedUnits: number;
  totalUnitsAllScopes: number;
  returnRatePct: number | null;
}

export interface CarrierAnalyticsRow {
  name: string;
  totalAssigned: number;
  dispatchedCount: number;
  preDispatchCount: number;
  delivered: number;
  inTransit: number;
  returned: number;
  cancelled: number;
  rate: number | null;
  fees: number;
  avgFee: number;
  collectedGross: number;
}

const COLLECTED_STATUSES = new Set([
  'تم_التحصيل',
  'تم_توصيلها',
  'تم_التوصيل',
  'مدفوعة',
  'تم_الاستبدال'
]);

const RETURNED_STATUSES = new Set([
  'مرتجع',
  'فشل_التوصيل',
  'تمت_الاعادة_لشركة_الشحن',
  'مرتجع_جزئي',
  'مرتجع_بعد_الاستلام'
]);

const CANCELLED_STATUSES = new Set(['ملغي', 'مؤرشف']);

const TRANSIT_STATUSES = new Set([
  'تم_الارسال',
  'قيد_الشحن',
  'تم_تحويلها',
  'جاري_الاسترجاع',
  'فشل_التوصيل_معالجة'
]);

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function classifyOrderAnalyticsBucket(order: Order): OrderAnalyticsBucket {
  if (CANCELLED_STATUSES.has(order.status)) return 'cancelled';
  if (RETURNED_STATUSES.has(order.status)) return 'returned';
  if (
    COLLECTED_STATUSES.has(order.status) ||
    (order.collectionProcessed === true && order.status !== 'ملغي')
  ) {
    return 'collected';
  }
  if (TRANSIT_STATUSES.has(order.status)) return 'in_transit';
  return 'pending';
}

export function isOrderDispatchedToCarrier(order: Order): boolean {
  if (order.status === 'ملغي') {
    return isCancelledOrderWithShippingLoss(order);
  }
  const bucket = classifyOrderAnalyticsBucket(order);
  if (bucket === 'collected' || bucket === 'returned' || bucket === 'in_transit') {
    return true;
  }
  const hasWaybill = Boolean(
    (
      order.waybillNumber ||
      order.bostaTrackingNumber ||
      order.turboTrackingNumber ||
      (order as any).waybill ||
      ''
    )
      .toString()
      .trim()
  );
  return hasWaybill || Boolean(order.shippingAndInsuranceDeducted);
}

export function filterOrdersByAnalyticsTimeframe(
  orders: Order[],
  timeframe: AnalyticsTimeframe,
  nowMs: number = Date.now()
): Order[] {
  if (timeframe === 'all') return orders;
  const now = new Date(nowMs);
  let startMs = 0;

  if (timeframe === 'today') {
    startMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  } else if (timeframe === '7d') {
    startMs = nowMs - 7 * 24 * 60 * 60 * 1000;
  } else if (timeframe === '30d') {
    startMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  } else if (timeframe === 'month') {
    startMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  }

  return orders.filter((o) => {
    if (!o.date) return false;
    const ms = new Date(o.date).getTime();
    return Number.isFinite(ms) && ms >= startMs;
  });
}

export function filterOrdersByAnalyticsScope(
  orders: Order[],
  scope: AnalyticsScope
): Order[] {
  if (scope === 'all') return orders;
  return orders.filter((o) => {
    const bucket = classifyOrderAnalyticsBucket(o);
    if (scope === 'collected') return bucket === 'collected';
    if (scope === 'pipeline') return bucket === 'in_transit' || bucket === 'pending';
    if (scope === 'returned') return bucket === 'returned';
    return true;
  });
}

const ENGLISH_GOV_ALIASES: Record<string, string> = {
  cairo: 'القاهرة',
  'new cairo': 'القاهرة',
  helwan: 'القاهرة',
  maadi: 'القاهرة',
  'nasr city': 'القاهرة',
  giza: 'الجيزة',
  '6th of october': 'الجيزة',
  october: 'الجيزة',
  'sheikh zayed': 'الجيزة',
  haram: 'الجيزة',
  alex: 'الإسكندرية',
  alexandria: 'الإسكندرية',
  qalyubia: 'القليوبية',
  kalubia: 'القليوبية',
  qalubia: 'القليوبية',
  dakahlia: 'الدقهلية',
  mansoura: 'الدقهلية',
  sharqia: 'الشرقية',
  sharkia: 'الشرقية',
  zagazig: 'الشرقية',
  gharbia: 'الغربية',
  tanta: 'الغربية',
  monufia: 'المنوفية',
  menoufia: 'المنوفية',
  menofia: 'المنوفية',
  beheira: 'البحيرة',
  behira: 'البحيرة',
  damanhour: 'البحيرة',
  'kafr el-sheikh': 'كفر الشيخ',
  'kafr el sheikh': 'كفر الشيخ',
  'kafr elsheikh': 'كفر الشيخ',
  damietta: 'دمياط',
  'port said': 'بورسعيد',
  portsaid: 'بورسعيد',
  ismailia: 'الإسماعيلية',
  suez: 'السويس',
  'beni suef': 'بني سويف',
  benisuef: 'بني سويف',
  fayoum: 'الفيوم',
  faiyum: 'الفيوم',
  minya: 'المنيا',
  menya: 'المنيا',
  assiut: 'أسيوط',
  asyut: 'أسيوط',
  sohag: 'سوهاج',
  qena: 'قنا',
  luxor: 'الأقصر',
  aswan: 'أسوان',
  'red sea': 'البحر الأحمر',
  hurghada: 'البحر الأحمر',
  'new valley': 'الوادي الجديد',
  matrouh: 'مطروح',
  matruh: 'مطروح',
  'north sinai': 'شمال سيناء',
  'south sinai': 'جنوب سيناء',
  sharm: 'جنوب سيناء'
};

const CITY_TO_GOV_MAP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  EGYPT_GOVERNORATES.forEach((g) => {
    map.set(g.name.trim().toLowerCase(), g.name);
    g.cities.forEach((c) => {
      const k = c.trim().toLowerCase();
      if (!map.has(k)) map.set(k, g.name);
    });
  });
  return map;
})();

export function normalizeEgyptGovernorateName(rawGov?: string, rawCity?: string): string {
  const candidates = [rawGov, rawCity]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const low = cand
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ');

    const exactAlias = ENGLISH_GOV_ALIASES[cand.toLowerCase()];
    if (exactAlias) return exactAlias;

    for (const [alias, arName] of Object.entries(ENGLISH_GOV_ALIASES)) {
      if (cand.toLowerCase().includes(alias)) return arName;
    }

    const fromGovOrCity = CITY_TO_GOV_MAP.get(cand.toLowerCase());
    if (fromGovOrCity) return fromGovOrCity;

    const matchedGov = EGYPT_GOVERNORATES.find((g) => {
      const gNorm = g.name
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي');
      return low === gNorm || low.includes(gNorm);
    });
    if (matchedGov) return matchedGov.name;
  }

  return candidates[0] || 'غير محدد';
}

export function resolveOrderItemDisplayName(
  item: OrderItem,
  order: Order,
  settings?: Settings
): string {
  const catalogMatch = findProductInSettings(item, settings);
  const rawBaseName = String(
    item.name ||
      item.productName ||
      catalogMatch?.name ||
      order.productName ||
      ''
  ).trim();

  const baseName = rawBaseName || 'منتج غير مسمى';
  const variant = String(item.variantName || '').trim();
  if (variant && !baseName.includes(variant)) {
    return `${baseName} (${variant})`;
  }
  return baseName;
}

function getOrderRevenueForAnalytics(order: Order, settings?: Settings): number {
  if (!settings) {
    return Number(order.totalAmountOverride ?? order.totalPrice ?? order.productPrice ?? 0) || 0;
  }
  if (order.platform === 'bosta_sheet_import') {
    const gross =
      order.totalAmountOverride !== undefined &&
      order.totalAmountOverride !== null &&
      String(order.totalAmountOverride).trim() !== ''
        ? Math.max(0, Number(order.totalAmountOverride) || 0)
        : Math.max(0, Number(order.totalPrice) || 0);
    return r2(gross + (Number(order.advancePayment) || 0));
  }
  const { netRevenue } = calculateOrderProfitLoss(order, settings);
  if (netRevenue > 0) return r2(netRevenue);
  return r2(getOrderCollectionAmount(order, settings, 'cod') + (Number(order.advancePayment) || 0));
}

export function buildOrderAnalyticsSummary(
  orders: Order[],
  settings: Settings | undefined,
  scope: AnalyticsScope
): OrderAnalyticsSummary {
  let collectedCount = 0;
  let inTransitCount = 0;
  let pendingCount = 0;
  let returnedCount = 0;
  let cancelledCount = 0;

  let collectedSalesTotal = 0;
  let collectedNetProfitTotal = 0;
  let collectedProductCostTotal = 0;
  let collectedCarrierFeesTotal = 0;

  let pendingCollectionCod = 0;
  let actualDispatchedCarrierFeesTotal = 0;
  let returnedLossTotal = 0;

  let scopedCount = 0;
  let scopedSalesTotal = 0;
  let scopedProductCostTotal = 0;
  let scopedCarrierFeesTotal = 0;
  let scopedNetProfitTotal = 0;

  const scopedSet = new Set(filterOrdersByAnalyticsScope(orders, scope).map((o) => o.id));

  orders.forEach((o) => {
    const bucket = classifyOrderAnalyticsBucket(o);
    const pnl = settings
      ? calculateOrderProfitLoss(o, settings)
      : { profit: 0, loss: 0, net: 0, carrierFees: 0, productCost: 0, netRevenue: 0, closingDifference: 0 };
    const rev = getOrderRevenueForAnalytics(o, settings);
    const dispatched = isOrderDispatchedToCarrier(o);

    if (bucket === 'collected') {
      collectedCount++;
      collectedSalesTotal += rev;
      collectedNetProfitTotal += pnl.net;
      collectedProductCostTotal += pnl.productCost;
      collectedCarrierFeesTotal += pnl.carrierFees;
    } else if (bucket === 'in_transit') {
      inTransitCount++;
      pendingCollectionCod += getOrderCollectionAmount(o, settings, 'cod');
    } else if (bucket === 'pending') {
      pendingCount++;
      pendingCollectionCod += getOrderCollectionAmount(o, settings, 'cod');
    } else if (bucket === 'returned') {
      returnedCount++;
      returnedLossTotal += pnl.loss;
    } else if (bucket === 'cancelled') {
      cancelledCount++;
      if (dispatched) {
        returnedLossTotal += pnl.loss;
      }
    }

    if (dispatched && bucket !== 'pending') {
      actualDispatchedCarrierFeesTotal += pnl.carrierFees;
    }

    if (scopedSet.has(o.id)) {
      scopedCount++;
      if (bucket === 'collected') {
        scopedSalesTotal += rev;
        scopedProductCostTotal += pnl.productCost;
      } else if (bucket === 'in_transit' || bucket === 'pending') {
        scopedSalesTotal += rev;
        scopedProductCostTotal += pnl.productCost;
      }
      if (dispatched || bucket === 'collected' || bucket === 'returned') {
        scopedCarrierFeesTotal += pnl.carrierFees;
      }
      scopedNetProfitTotal += pnl.net;
    }
  });

  const decidedShipmentsCount = collectedCount + returnedCount;
  const deliverySuccessRate =
    decidedShipmentsCount > 0 ? r2((collectedCount / decidedShipmentsCount) * 100) : 0;
  const returnRate =
    decidedShipmentsCount > 0 ? r2((returnedCount / decidedShipmentsCount) * 100) : 0;

  return {
    totalCount: orders.length,
    collectedCount,
    inTransitCount,
    pendingCount,
    returnedCount,
    cancelledCount,
    scopedCount,
    scopedSalesTotal: r2(scopedSalesTotal),
    scopedProductCostTotal: r2(scopedProductCostTotal),
    scopedCarrierFeesTotal: r2(scopedCarrierFeesTotal),
    scopedNetProfitTotal: r2(scopedNetProfitTotal),
    scopedAvgOrderValue: scopedCount > 0 ? r2(scopedSalesTotal / scopedCount) : 0,
    scopedProfitMarginPct:
      scopedSalesTotal > 0 ? r2((scopedNetProfitTotal / scopedSalesTotal) * 100) : 0,
    collectedSalesTotal: r2(collectedSalesTotal),
    collectedNetProfitTotal: r2(collectedNetProfitTotal),
    collectedProductCostTotal: r2(collectedProductCostTotal),
    collectedCarrierFeesTotal: r2(collectedCarrierFeesTotal),
    pendingCollectionCod: r2(pendingCollectionCod),
    actualDispatchedCarrierFeesTotal: r2(actualDispatchedCarrierFeesTotal),
    returnedLossTotal: r2(returnedLossTotal),
    deliverySuccessRate,
    returnRate,
    decidedShipmentsCount
  };
}

export function buildDailyTrend(
  orders: Order[],
  settings: Settings | undefined,
  scope: AnalyticsScope
): DailyAnalyticsPoint[] {
  const scoped = filterOrdersByAnalyticsScope(orders, scope);
  const dailyMap = new Map<string, DailyAnalyticsPoint>();

  scoped.forEach((o) => {
    if (!o.date) return;
    const d = new Date(o.date);
    if (isNaN(d.getTime())) return;

    const dateStr = d.toISOString().split('T')[0];
    const bucket = classifyOrderAnalyticsBucket(o);
    const pnl = settings
      ? calculateOrderProfitLoss(o, settings)
      : { net: 0, carrierFees: 0 };
    const salesVal =
      bucket === 'returned' || bucket === 'cancelled' ? 0 : getOrderRevenueForAnalytics(o, settings);

    const existing = dailyMap.get(dateStr) || {
      dateStr,
      labelAr: d.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' }),
      sales: 0,
      profit: 0,
      carrierFees: 0,
      count: 0
    };

    existing.sales = r2(existing.sales + salesVal);
    existing.profit = r2(existing.profit + pnl.net);
    existing.carrierFees = r2(existing.carrierFees + (isOrderDispatchedToCarrier(o) ? pnl.carrierFees : 0));
    existing.count += 1;
    dailyMap.set(dateStr, existing);
  });

  return Array.from(dailyMap.values())
    .sort((a, b) => a.dateStr.localeCompare(b.dateStr))
    .slice(-30);
}

export function buildGovernorateBreakdown(
  orders: Order[],
  settings: Settings | undefined,
  scope: AnalyticsScope
): GovernorateAnalyticsRow[] {
  const scoped = filterOrdersByAnalyticsScope(orders, scope);
  const govMap = new Map<
    string,
    {
      name: string;
      count: number;
      sales: number;
      netProfit: number;
      successCount: number;
      returnCount: number;
      inTransitCount: number;
    }
  >();

  scoped.forEach((o) => {
    const govName = normalizeEgyptGovernorateName(o.governorate, o.city || o.shippingArea);
    const bucket = classifyOrderAnalyticsBucket(o);
    const pnl = settings ? calculateOrderProfitLoss(o, settings) : { net: 0 };
    const salesVal =
      bucket === 'returned' || bucket === 'cancelled' ? 0 : getOrderRevenueForAnalytics(o, settings);

    const entry = govMap.get(govName) || {
      name: govName,
      count: 0,
      sales: 0,
      netProfit: 0,
      successCount: 0,
      returnCount: 0,
      inTransitCount: 0
    };

    entry.count += 1;
    entry.sales = r2(entry.sales + salesVal);
    entry.netProfit = r2(entry.netProfit + pnl.net);
    if (bucket === 'collected') entry.successCount += 1;
    else if (bucket === 'returned') entry.returnCount += 1;
    else if (bucket === 'in_transit' || bucket === 'pending') entry.inTransitCount += 1;

    govMap.set(govName, entry);
  });

  return Array.from(govMap.values())
    .map((item) => {
      const decided = item.successCount + item.returnCount;
      return {
        ...item,
        deliveryRate: decided > 0 ? r2((item.successCount / decided) * 100) : null,
        avgOrderValue: item.count > 0 ? r2(item.sales / item.count) : 0
      };
    })
    .sort((a, b) => b.sales - a.sales || b.count - a.count);
}

export function buildTopProductsAnalytics(
  orders: Order[],
  settings: Settings | undefined,
  scope: AnalyticsScope
): ProductAnalyticsRow[] {
  const scopedIds = new Set(filterOrdersByAnalyticsScope(orders, scope).map((o) => o.id));
  const prodMap = new Map<
    string,
    {
      id: string;
      name: string;
      sku?: string;
      count: number;
      orderIds: Set<string>;
      revenue: number;
      cost: number;
      carrierShare: number;
      realizedProfit: number;
      deliveredUnits: number;
      returnedUnits: number;
      totalUnitsAllScopes: number;
    }
  >();

  const getProductKey = (item: OrderItem, resolvedName: string, catalogSku?: string): string => {
    const pid = String(item.productId || '').trim();
    const isSyntheticId =
      !pid ||
      pid === 'unknown' ||
      pid.startsWith('bosta-') ||
      pid.startsWith('sheet-') ||
      pid.startsWith('external-') ||
      pid.startsWith('custom-');
    if (!isSyntheticId) {
      return `id:${pid}${item.variantId ? `:${item.variantId}` : ''}`;
    }
    if (catalogSku) return `sku:${catalogSku.trim().toLowerCase()}`;
    return `name:${resolvedName.toLowerCase().replace(/\s+/g, ' ')}`;
  };

  orders.forEach((o) => {
    const bucket = classifyOrderAnalyticsBucket(o);
    const inScope = scopedIds.has(o.id);
    const items: OrderItem[] =
      o.items && o.items.length > 0
        ? o.items
        : o.productName
        ? [
            {
              productId: 'fallback',
              name: o.productName,
              quantity: 1,
              price: Number(o.productPrice) || 0,
              cost: Number(o.productCost) || 0,
              weight: Number(o.weight) || 1
            }
          ]
        : [];

    if (items.length === 0) return;

    const pnl = settings
      ? calculateOrderProfitLoss(o, settings)
      : { net: 0, carrierFees: 0, productCost: 0 };
    const orderCarrierFees = isOrderDispatchedToCarrier(o) ? pnl.carrierFees : 0;
    const totalOrderLineValue = items.reduce(
      (sum, it) => sum + Math.max(0, (Number(it.price) || 0) * Math.max(1, Number(it.quantity) || 1)),
      0
    );

    items.forEach((item) => {
      const catalogMatch = findProductInSettings(item, settings);
      const displayName = resolveOrderItemDisplayName(item, o, settings);
      const key = getProductKey(item, displayName, catalogMatch?.sku);
      const qty = Math.max(1, Number(item.quantity) || 1);
      const linePrice = Math.max(0, Number(item.price) || 0) * qty;
      const effectiveLineRevenue =
        linePrice > 0
          ? linePrice
          : items.length === 1
          ? Math.max(0, Number(o.productPrice) || 0)
          : 0;

      // Resolve unit cost cleanly: item catalog -> supply history -> item.cost -> fallback order productCost
      let unitCost = 0;
      if (settings && item.productId) {
        unitCost = getLatestProductCost(item.productId, settings);
      }
      if (unitCost <= 0 && catalogMatch) {
        const variantMatch = item.variantId
          ? catalogMatch.variants?.find((v) => v.id === item.variantId)
          : undefined;
        unitCost = Number(variantMatch?.costPrice ?? catalogMatch.costPrice) || 0;
      }
      if (unitCost <= 0 && Number(item.cost) > 0 && Number(item.cost) !== Number(item.price)) {
        unitCost = Number(item.cost);
      }
      if (unitCost <= 0 && items.length === 1 && Number(o.productCost) > 0) {
        unitCost = Number(o.productCost) / qty;
      }

      const lineCost = r2(unitCost * qty);
      const feeRatio =
        totalOrderLineValue > 0
          ? linePrice / totalOrderLineValue
          : 1 / items.length;
      const lineCarrierShare = r2(orderCarrierFees * feeRatio);
      const lineRealizedProfit =
        bucket === 'collected'
          ? r2(effectiveLineRevenue - lineCost - lineCarrierShare)
          : bucket === 'returned' || bucket === 'cancelled'
          ? r2(-lineCarrierShare)
          : 0;

      const entry = prodMap.get(key) || {
        id: key,
        name: displayName,
        sku: catalogMatch?.sku,
        count: 0,
        orderIds: new Set<string>(),
        revenue: 0,
        cost: 0,
        carrierShare: 0,
        realizedProfit: 0,
        deliveredUnits: 0,
        returnedUnits: 0,
        totalUnitsAllScopes: 0
      };

      // Prefer a non-placeholder name if a later record has the real catalog name
      if (entry.name === 'منتج غير مسمى' && displayName !== 'منتج غير مسمى') {
        entry.name = displayName;
      }

      entry.totalUnitsAllScopes += qty;
      if (bucket === 'collected') entry.deliveredUnits += qty;
      if (bucket === 'returned') entry.returnedUnits += qty;

      if (inScope) {
        entry.count += qty;
        entry.orderIds.add(o.id);
        const recognizedRev =
          bucket === 'returned' || bucket === 'cancelled' ? 0 : effectiveLineRevenue;
        const recognizedCost =
          bucket === 'returned' || bucket === 'cancelled' ? 0 : lineCost;
        entry.revenue = r2(entry.revenue + recognizedRev);
        entry.cost = r2(entry.cost + recognizedCost);
        entry.carrierShare = r2(entry.carrierShare + lineCarrierShare);
        entry.realizedProfit = r2(entry.realizedProfit + lineRealizedProfit);
      }

      prodMap.set(key, entry);
    });
  });

  return Array.from(prodMap.values())
    .filter((p) => p.count > 0)
    .map((p) => {
      const estimatedProfit = r2(p.realizedProfit);
      const decidedUnits = p.deliveredUnits + p.returnedUnits;
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        count: p.count,
        ordersCount: p.orderIds.size,
        revenue: p.revenue,
        cost: p.cost,
        carrierShare: p.carrierShare,
        estimatedProfit,
        profitMarginPct: p.revenue > 0 ? r2((estimatedProfit / p.revenue) * 100) : 0,
        deliveredUnits: p.deliveredUnits,
        returnedUnits: p.returnedUnits,
        totalUnitsAllScopes: p.totalUnitsAllScopes,
        returnRatePct: decidedUnits > 0 ? r2((p.returnedUnits / decidedUnits) * 100) : null
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.count - a.count);
}

export function buildCarrierPerformance(
  orders: Order[],
  settings?: Settings
): CarrierAnalyticsRow[] {
  const carrierMap = new Map<string, CarrierAnalyticsRow>();

  orders.forEach((o) => {
    const carrierName = (o.shippingCompany || '').trim();
    if (!carrierName || carrierName === 'كاشير - بيع مباشر') return;

    const bucket = classifyOrderAnalyticsBucket(o);
    const dispatched = isOrderDispatchedToCarrier(o);
    const pnl = settings ? calculateOrderProfitLoss(o, settings) : { carrierFees: Number(o.shippingFee) || 0 };

    const row = carrierMap.get(carrierName) || {
      name: carrierName,
      totalAssigned: 0,
      dispatchedCount: 0,
      preDispatchCount: 0,
      delivered: 0,
      inTransit: 0,
      returned: 0,
      cancelled: 0,
      rate: null,
      fees: 0,
      avgFee: 0,
      collectedGross: 0
    };

    row.totalAssigned += 1;

    if (bucket === 'collected') {
      row.dispatchedCount += 1;
      row.delivered += 1;
      row.fees = r2(row.fees + pnl.carrierFees);
      row.collectedGross = r2(row.collectedGross + getOrderRevenueForAnalytics(o, settings));
    } else if (bucket === 'returned') {
      row.dispatchedCount += 1;
      row.returned += 1;
      row.fees = r2(row.fees + pnl.carrierFees);
    } else if (bucket === 'in_transit') {
      row.dispatchedCount += 1;
      row.inTransit += 1;
      row.fees = r2(row.fees + pnl.carrierFees);
    } else if (bucket === 'cancelled') {
      row.cancelled += 1;
      if (dispatched) {
        row.dispatchedCount += 1;
        row.fees = r2(row.fees + pnl.carrierFees);
      }
    } else {
      if (dispatched) {
        row.dispatchedCount += 1;
        row.inTransit += 1;
        row.fees = r2(row.fees + pnl.carrierFees);
      } else {
        row.preDispatchCount += 1;
      }
    }

    carrierMap.set(carrierName, row);
  });

  return Array.from(carrierMap.values())
    .map((row) => {
      const decided = row.delivered + row.returned;
      return {
        ...row,
        rate: decided > 0 ? r2((row.delivered / decided) * 100) : null,
        avgFee: row.dispatchedCount > 0 ? r2(row.fees / row.dispatchedCount) : 0
      };
    })
    .sort((a, b) => b.dispatchedCount - a.dispatchedCount || b.totalAssigned - a.totalAssigned);
}
