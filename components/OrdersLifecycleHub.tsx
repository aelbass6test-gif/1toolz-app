import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  Landmark,
  Link2,
  Package,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Truck,
  Unlink,
  Upload,
  Wallet,
  X
} from 'lucide-react';
import { Order, Settings } from '../types';
import {
  TwoWayCodAuditResult,
  SheetAuditRow,
  TransactionCashoutEntry,
  normalizeTrackingCode
} from '../utils/codReconciliation';
import { BankConfirmationRecord } from '../utils/codStorage';
import {
  detectInventoryProductsForSheetRow,
  resolveBostaShippingQuote
} from './SheetOrderLinkAndImportModal';

export interface OrdersLifecycleHubProps {
  storeName: string;
  orders: Order[];
  settings?: Settings;
  auditResult: TwoWayCodAuditResult;
  uploadedFilesCount: number;
  matchWithStoreOrders: boolean;
  bankConfirmedCashouts: Record<string, BankConfirmationRecord>;
  orderBasePath: string;
  onInspectWaybill: (trackingCode: string, cashoutId?: string) => void;
  onInspectCashout: (tx: TransactionCashoutEntry) => void;
  onOpenLinkOrImportModal: (row: SheetAuditRow) => void;
  onOpenEditOrderModal?: (row: SheetAuditRow) => void;
  onDeleteOrderFromStore?: (orderId: string) => void;
  manualMatches?: Record<string, string>;
  onUploadSheets: () => void;
  onOpenAuditWorkspace: () => void;
  onOpenWallet: () => void;
  onOpenErrorsCenter: () => void;
  errorsCount: number;
  onBulkSyncSheetStatuses?: (
    items: Array<{
      orderId: string;
      targetStatus: 'مرتجع' | 'تم_توصيلها';
      row: SheetAuditRow;
    }>
  ) => { updatedCount: number; restoredUnits: number; returnFeesCount: number };
  onBulkCreateOrdersFromSheet?: (params: {
    rows: SheetAuditRow[];
    billingMode: 'store_company_fees' | 'carrier_all_inclusive';
    deductInventory: boolean;
  }) => {
    importedCount: number;
    skippedNoMatch: number;
    skippedDuplicate: number;
    totalDeductedUnits: number;
  };
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

type DeliveryStage = 'delivered' | 'in_transit' | 'returned' | 'pending';
type PaymentStage = 'collected_cod' | 'paid_online' | 'pending_collection' | 'uncollected';
type CashoutStage =
  | 'bank_confirmed'
  | 'transferred_pending_bank'
  | 'in_bosta_wallet'
  | 'awaiting_delivery'
  | 'no_payout_return';

interface UnifiedOrderRecord {
  id: string;
  source: 'sheet_and_store' | 'sheet_only' | 'store_only';
  orderNumber: string;
  orderId?: string;
  trackingNumber: string;
  brandName: string;
  customerName: string;
  customerPhone: string;
  city: string;
  dateStr: string;
  sortTime: number;
  deliveryStage: DeliveryStage;
  deliveryLabel: string;
  deliverySubtext: string;
  paymentStage: PaymentStage;
  paymentLabel: string;
  grossAmount: number;
  feesAmount: number;
  netAmount: number;
  cashoutStage: CashoutStage;
  cashoutLabel: string;
  cashoutId?: string;
  cashoutEntry?: TransactionCashoutEntry;
  cashoutDate?: string;
  sheetRow?: SheetAuditRow;
  matchedOrder?: Order | null;
}

const PAGE_SIZE = 30;

const formatEgp = (val: number): string => {
  const num = Number.isFinite(val) ? val : 0;
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })} ج.م`;
};

const parseSortTimestamp = (val?: string): number => {
  if (!val) return 0;
  const t = Date.parse(val);
  return Number.isFinite(t) ? t : 0;
};

const normalizeBrandLabel = (raw?: string, fallback?: string): string => {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
  if (cleaned) return cleaned;
  return (fallback || 'المتجر الرئيسي').trim();
};

const inferOrderDeliveryStage = (order: Order): { stage: DeliveryStage; label: string } => {
  const s = order.status;
  if (s === 'تم_التوصيل' || s === 'تم_توصيلها' || s === 'تم_التحصيل' || s === 'مدفوعة') {
    return { stage: 'delivered', label: 'تم التسليم' };
  }
  if (
    s === 'مرتجع' ||
    s === 'مرتجع_جزئي' ||
    s === 'فشل_التوصيل' ||
    s === 'ملغي' ||
    s === 'مرتجع_بعد_الاستلام' ||
    s === 'تمت_الاعادة_لشركة_الشحن'
  ) {
    return { stage: 'returned', label: 'مرتجع / ملغي' };
  }
  if (s === 'تم_الارسال' || s === 'قيد_الشحن' || s === 'تم_الاستبدال') {
    return { stage: 'in_transit', label: 'في الطريق للتوصيل' };
  }
  return { stage: 'pending', label: 'قيد التجهيز' };
};

const inferSheetDeliveryStage = (row: SheetAuditRow): { stage: DeliveryStage; label: string } => {
  const st = (row.sheetStatus || '').toLowerCase();
  if (st.includes('exchanged') || st.includes('تم الاستبدال') || st.includes('تم التبديل')) {
    return {
      stage: 'delivered',
      label: st.includes('returned') ? 'تم الاستبدال واستلام المرتجع' : 'تم الاستبدال',
    };
  }
  if (
    row.category === 'not_collected_customer' ||
    st.includes('return') ||
    st.includes('cancel') ||
    st.includes('fail') ||
    st.includes('مرتجع') ||
    st.includes('ملغي') ||
    st.includes('مرفوض')
  ) {
    return { stage: 'returned', label: 'مرتجع / لم يُسلّم' };
  }
  if (
    row.category === 'in_transit_sheet' ||
    st.includes('transit') ||
    st.includes('picked') ||
    st.includes('out for delivery') ||
    st.includes('route') ||
    st.includes('pending') ||
    st.includes('created') ||
    st.includes('hub') ||
    st.includes('جاري') ||
    st.includes('قيد')
  ) {
    return { stage: 'in_transit', label: 'قيد التوصيل' };
  }
  if (
    st.includes('deliver') ||
    st.includes('تم التسليم') ||
    st.includes('تم التوصيل') ||
    row.sheetDeliveredAt ||
    row.sheetGrossAmount > 0
  ) {
    return { stage: 'delivered', label: 'تم التسليم' };
  }
  return { stage: 'pending', label: row.sheetStatus || 'قيد المتابعة' };
};

export default function OrdersLifecycleHub({
  storeName,
  orders,
  settings,
  auditResult,
  uploadedFilesCount,
  matchWithStoreOrders,
  bankConfirmedCashouts,
  orderBasePath,
  onInspectWaybill,
  onInspectCashout,
  onOpenLinkOrImportModal,
  onOpenEditOrderModal,
  onDeleteOrderFromStore,
  manualMatches,
  onUploadSheets,
  onOpenAuditWorkspace,
  onOpenWallet,
  onOpenErrorsCenter,
  errorsCount,
  onBulkSyncSheetStatuses,
  onBulkCreateOrdersFromSheet,
  onNotify
}: OrdersLifecycleHubProps) {
  const [selectedBrand, setSelectedBrand] = useState<string>('all');
  const [deliveryFilter, setDeliveryFilter] = useState<'all' | DeliveryStage>('all');
  const [cashoutFilter, setCashoutFilter] = useState<'all' | CashoutStage>('all');
  const [storeSyncFilter, setStoreSyncFilter] = useState<'all' | 'synced' | 'unsynced'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'highest_cod' | 'highest_net' | 'brand'>('newest');
  const [page, setPage] = useState(1);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<UnifiedOrderRecord | null>(null);
  const [bulkActionModal, setBulkActionModal] = useState<
    'sync_returns' | 'sync_delivered' | 'bulk_import' | null
  >(null);
  const [bulkImportBillingMode, setBulkImportBillingMode] = useState<
    'store_company_fees' | 'carrier_all_inclusive'
  >('carrier_all_inclusive');
  const [bulkImportDeductStock, setBulkImportDeductStock] = useState<boolean>(true);

  // Build lookup map for cashouts by normalized ID
  const cashoutById = useMemo(() => {
    const map = new Map<string, TransactionCashoutEntry>();
    for (const entry of auditResult.transactionsSummary.entries) {
      const key = (entry.cashoutId || '').trim().toUpperCase();
      if (key && key !== '-') {
        map.set(key, entry);
      }
    }
    return map;
  }, [auditResult.transactionsSummary.entries]);

  // Fuse uploaded sheet rows (source of truth for courier delivery + cashout) with live store orders
  const unifiedOrders = useMemo<UnifiedOrderRecord[]>(() => {
    const list: UnifiedOrderRecord[] = [];
    const seenOrderIds = new Set<string>();
    const seenTrackings = new Set<string>();

    // Always index live store orders by tracking/orderNumber/id so downloaded/linked orders
    // show their Store Sync state, Edit, and Cancel Download controls even when matchWithStoreOrders is OFF.
    const ordersByTracking = new Map<string, Order>();
    const ordersByNumber = new Map<string, Order>();
    const ordersById = new Map<string, Order>();
    for (const o of orders) {
      ordersById.set(o.id, o);
      for (const wb of [
        o.waybillNumber,
        o.bostaTrackingNumber,
        o.turboTrackingNumber,
        o.returnTrackingNumber
      ]) {
        const norm = normalizeTrackingCode(wb);
        if (norm && !ordersByTracking.has(norm)) ordersByTracking.set(norm, o);
      }
      for (const idKey of [o.orderNumber, o.referenceNumber, o.platformOrderId, o.id]) {
        const norm = normalizeTrackingCode(idKey);
        if (norm && !ordersByNumber.has(norm)) ordersByNumber.set(norm, o);
      }
    }

    // 1. Add all non-duplicate rows from uploaded sheets
    for (const row of auditResult.sheetRows) {
      if (row.category === 'duplicate') continue;
      const normRowTracking = normalizeTrackingCode(row.trackingKey);
      const normRowRef = normalizeTrackingCode(row.businessRefKey);
      const manualOrderId =
        (row.trackingKey && manualMatches?.[row.trackingKey]) ||
        (normRowTracking && manualMatches?.[normRowTracking]) ||
        '';
      const resolvedOrder =
        row.matchedOrder ||
        (manualOrderId ? ordersById.get(manualOrderId) : undefined) ||
        (normRowTracking ? ordersByTracking.get(normRowTracking) : undefined) ||
        (normRowRef ? ordersByNumber.get(normRowRef) : undefined) ||
        (normRowTracking ? ordersByNumber.get(normRowTracking) : undefined) ||
        null;

      if (resolvedOrder) {
        seenOrderIds.add(resolvedOrder.id);
      }
      const trkClean = (row.trackingKey || '').trim().toUpperCase();
      if (trkClean) seenTrackings.add(trkClean);

      const { stage: deliveryStage, label: deliveryLabel } = inferSheetDeliveryStage(row);
      const isOnlineOrFlex = Boolean(
        row.hasFlexShip ||
          (resolvedOrder?.paymentMethod || '').toLowerCase().includes('online') ||
          (resolvedOrder?.paymentMethod || '').toLowerCase().includes('card') ||
          (resolvedOrder?.paymentMethod || '').toLowerCase().includes('instapay')
      );

      let paymentStage: PaymentStage = 'pending_collection';
      let paymentLabel = 'بانتظار التحصيل';
      if (deliveryStage === 'returned') {
        paymentStage = 'uncollected';
        paymentLabel = 'لم يُحصّل (مرتجع)';
      } else if (isOnlineOrFlex && row.sheetGrossAmount === 0) {
        paymentStage = 'paid_online';
        paymentLabel = row.hasFlexShip ? 'فليكس / مدفوع مسبقاً' : 'مدفوع أونلاين';
      } else if (deliveryStage === 'delivered' || row.sheetGrossAmount > 0) {
        paymentStage = 'collected_cod';
        paymentLabel = 'تم التحصيل (COD)';
      } else {
        paymentStage = 'pending_collection';
        paymentLabel = 'قيد التحصيل مع المندوب';
      }

      const cashoutKey = (row.sheetCashoutId || '').trim().toUpperCase();
      const cashoutEntry = cashoutKey ? cashoutById.get(cashoutKey) : undefined;
      const isBankConfirmed = Boolean(
        (cashoutKey && bankConfirmedCashouts[cashoutKey]) ||
          (cashoutEntry?.id && bankConfirmedCashouts[cashoutEntry.id]) ||
          resolvedOrder?.collectionProcessed
      );

      let cashoutStage: CashoutStage = 'awaiting_delivery';
      let cashoutLabel = 'بانتظار التسليم';
      if (deliveryStage === 'returned') {
        if (cashoutKey) {
          cashoutStage = isBankConfirmed ? 'bank_confirmed' : 'transferred_pending_bank';
          cashoutLabel = isBankConfirmed ? 'سُوّيت رسومه بالبنك' : 'سُوّيت رسومه بدفعة بوسطة';
        } else {
          cashoutStage = 'no_payout_return';
          cashoutLabel = 'لا يوجد سحب (مرتجع)';
        }
      } else if (cashoutKey) {
        if (isBankConfirmed) {
          cashoutStage = 'bank_confirmed';
          cashoutLabel = 'وصل البنك (مؤكّد)';
        } else {
          cashoutStage = 'transferred_pending_bank';
          cashoutLabel = 'محوّل — بانتظار تأكيد البنك';
        }
      } else if (deliveryStage === 'delivered' || row.category === 'collected_untransferred') {
        cashoutStage = 'in_bosta_wallet';
        cashoutLabel = 'محصّل ولم يُسحب بعد';
      } else {
        cashoutStage = 'awaiting_delivery';
        cashoutLabel = 'بانتظار التسليم';
      }

      const brandName = normalizeBrandLabel(
        row.brandName ||
          resolvedOrder?.merchantBrandName ||
          resolvedOrder?.subSenderName ||
          resolvedOrder?.storeName,
        storeName
      );

      const dateStr =
        row.sheetDeliveredAt ||
        row.sheetPaidAt ||
        row.sheetDate ||
        resolvedOrder?.date ||
        resolvedOrder?.createdAt ||
        '';

      const deliverySubtext =
        deliveryStage === 'delivered'
          ? row.sheetDeliveredAt || row.dropoffCity || 'تم التسليم للعميل'
          : deliveryStage === 'returned'
          ? row.exceptionReason || row.warehouseReturnNote || row.sheetStatus || 'مرتجع'
          : row.currentHub || row.dropoffCity || row.sheetStatus || 'مع شركة الشحن';

      const rowForModal =
        resolvedOrder && !row.matchedOrder ? { ...row, matchedOrder: resolvedOrder } : row;

      list.push({
        id: `sheet_${row.id}`,
        source: resolvedOrder ? 'sheet_and_store' : 'sheet_only',
        orderNumber: resolvedOrder?.orderNumber || row.businessRefKey || '-',
        orderId: resolvedOrder?.id,
        trackingNumber: row.trackingKey,
        brandName,
        customerName: resolvedOrder?.customerName || row.customerName || 'عميل غير مسمّى',
        customerPhone: resolvedOrder?.customerPhone || row.phoneRaw || '',
        city: row.dropoffCity || resolvedOrder?.governorate || resolvedOrder?.city || '',
        dateStr,
        sortTime: parseSortTimestamp(dateStr),
        deliveryStage,
        deliveryLabel,
        deliverySubtext,
        paymentStage,
        paymentLabel,
        grossAmount: row.sheetGrossAmount,
        feesAmount: row.sheetFeesAmount,
        netAmount: row.sheetNetPayout,
        cashoutStage,
        cashoutLabel,
        cashoutId: row.sheetCashoutId || undefined,
        cashoutEntry,
        cashoutDate: cashoutEntry?.date || row.sheetPaidAt,
        sheetRow: rowForModal,
        matchedOrder: resolvedOrder
      });
    }

    // 2. Include live store orders not present in uploaded sheets (or all orders if no sheets uploaded)
    if (matchWithStoreOrders || uploadedFilesCount === 0) {
      for (const order of orders) {
        if (seenOrderIds.has(order.id)) continue;
        const trk = (order.waybillNumber || order.bostaTrackingNumber || '').trim();
        if (trk && seenTrackings.has(trk.toUpperCase())) continue;

        const { stage: deliveryStage, label: deliveryLabel } = inferOrderDeliveryStage(order);
        const gross =
          order.totalAmountOverride ??
          order.totalPrice ??
          Math.max(
            0,
            (order.productPrice || 0) + (order.shippingFee || 0) - (order.discount || 0)
          );
        const fees = (order.shippingFee || 0) + (order.insuranceFee || 0) + (order.codFee || 0);
        const net =
          deliveryStage === 'returned'
            ? -fees
            : order.netRevenue !== undefined
            ? order.netRevenue
            : Math.round((gross - fees) * 100) / 100;

        const isOnline =
          order.paymentStatus === 'مدفوع' &&
          (order.paymentMethod || '').toLowerCase() !== 'cod' &&
          !(order.paymentMethod || '').includes('استلام');

        let paymentStage: PaymentStage = 'pending_collection';
        let paymentLabel = 'بانتظار التحصيل';
        if (deliveryStage === 'returned' || order.paymentStatus === 'مرتجع') {
          paymentStage = 'uncollected';
          paymentLabel = 'لم يُحصّل (مرتجع)';
        } else if (isOnline) {
          paymentStage = 'paid_online';
          paymentLabel = order.paymentMethod || 'مدفوع أونلاين';
        } else if (
          order.paymentStatus === 'مدفوع' ||
          deliveryStage === 'delivered'
        ) {
          paymentStage = 'collected_cod';
          paymentLabel = 'تم التحصيل (COD)';
        }

        let cashoutStage: CashoutStage = 'awaiting_delivery';
        let cashoutLabel = 'بانتظار التسليم';
        if (deliveryStage === 'returned') {
          cashoutStage = 'no_payout_return';
          cashoutLabel = 'لا يوجد سحب (مرتجع)';
        } else if (order.collectionProcessed || order.status === 'تم_التحصيل' || order.status === 'مدفوعة') {
          cashoutStage = 'bank_confirmed';
          cashoutLabel = 'تم التحصيل بالمتجر';
        } else if (deliveryStage === 'delivered') {
          cashoutStage = 'in_bosta_wallet';
          cashoutLabel = 'محصّل — لم يُسحب بعد';
        }

        const brandName = normalizeBrandLabel(
          order.merchantBrandName || order.subSenderName || order.storeName,
          storeName
        );
        const dateStr = order.date || order.createdAt || '';

        list.push({
          id: `order_${order.id}`,
          source: 'store_only',
          orderNumber: order.orderNumber || order.id,
          orderId: order.id,
          trackingNumber: trk || '-',
          brandName,
          customerName: order.customerName || 'عميل',
          customerPhone: order.customerPhone || '',
          city: order.governorate || order.city || order.shippingArea || '',
          dateStr,
          sortTime: parseSortTimestamp(dateStr),
          deliveryStage,
          deliveryLabel,
          deliverySubtext: order.shippingCompany || order.shippingArea || 'من المتجر',
          paymentStage,
          paymentLabel,
          grossAmount: deliveryStage === 'returned' ? 0 : gross,
          feesAmount: fees,
          netAmount: net,
          cashoutStage,
          cashoutLabel,
          matchedOrder: order
        });
      }
    }

    return list;
  }, [
    auditResult.sheetRows,
    orders,
    manualMatches,
    matchWithStoreOrders,
    uploadedFilesCount,
    cashoutById,
    bankConfirmedCashouts,
    storeName
  ]);

  // Brand breakdown for the top Brand Selector
  const brandStats = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; delivered: number; inWallet: number; netSum: number }
    >();
    for (const item of unifiedOrders) {
      const curr = map.get(item.brandName) || {
        name: item.brandName,
        total: 0,
        delivered: 0,
        inWallet: 0,
        netSum: 0
      };
      curr.total += 1;
      if (item.deliveryStage === 'delivered') curr.delivered += 1;
      if (item.cashoutStage === 'in_bosta_wallet') curr.inWallet += 1;
      curr.netSum = Math.round((curr.netSum + item.netAmount) * 100) / 100;
      map.set(item.brandName, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [unifiedOrders]);

  // Orders filtered by selected Brand ONLY (for Executive KPIs & sub-filter counters)
  const brandOrders = useMemo(() => {
    if (selectedBrand === 'all') return unifiedOrders;
    return unifiedOrders.filter(o => o.brandName === selectedBrand);
  }, [unifiedOrders, selectedBrand]);

  // Executive KPIs for the currently selected Brand
  const kpis = useMemo(() => {
    let deliveredCount = 0;
    let inTransitCount = 0;
    let returnedCount = 0;
    let pendingCount = 0;

    let totalGross = 0;
    let totalFees = 0;
    let totalNet = 0;

    let bankConfirmedNet = 0;
    let bankConfirmedCount = 0;
    let transferredPendingNet = 0;
    let transferredPendingCount = 0;
    let unwithdrawnNet = 0;
    let unwithdrawnCount = 0;
    let inTransitValue = 0;

    for (const o of brandOrders) {
      if (o.deliveryStage === 'delivered') deliveredCount += 1;
      else if (o.deliveryStage === 'in_transit') {
        inTransitCount += 1;
        inTransitValue += o.grossAmount;
      } else if (o.deliveryStage === 'returned') returnedCount += 1;
      else pendingCount += 1;

      totalGross += o.grossAmount;
      totalFees += o.feesAmount;
      totalNet += o.netAmount;

      if (o.cashoutStage === 'bank_confirmed') {
        bankConfirmedNet += o.netAmount;
        bankConfirmedCount += 1;
      } else if (o.cashoutStage === 'transferred_pending_bank') {
        transferredPendingNet += o.netAmount;
        transferredPendingCount += 1;
      } else if (o.cashoutStage === 'in_bosta_wallet') {
        unwithdrawnNet += o.netAmount;
        unwithdrawnCount += 1;
      }
    }

    const finishedTotal = deliveredCount + returnedCount;
    const deliveryRate =
      finishedTotal > 0 ? Math.round((deliveredCount / finishedTotal) * 1000) / 10 : 0;

    return {
      totalCount: brandOrders.length,
      deliveredCount,
      inTransitCount,
      returnedCount,
      pendingCount,
      deliveryRate,
      totalGross: Math.round(totalGross * 100) / 100,
      totalFees: Math.round(totalFees * 100) / 100,
      totalNet: Math.round(totalNet * 100) / 100,
      bankConfirmedNet: Math.round(bankConfirmedNet * 100) / 100,
      bankConfirmedCount,
      transferredPendingNet: Math.round(transferredPendingNet * 100) / 100,
      transferredPendingCount,
      unwithdrawnNet: Math.round(unwithdrawnNet * 100) / 100,
      unwithdrawnCount,
      inTransitValue: Math.round(inTransitValue * 100) / 100
    };
  }, [brandOrders]);

  const storeSyncCounts = useMemo(() => {
    let synced = 0;
    let unsynced = 0;
    for (const o of brandOrders) {
      if (o.orderId) synced += 1;
      else if (o.sheetRow) unsynced += 1;
    }
    return { synced, unsynced };
  }, [brandOrders]);

  const bulkCandidates = useMemo(() => {
    const syncableReturns: Array<{ orderId: string; targetStatus: 'مرتجع'; row: SheetAuditRow; order: Order }> = [];
    const syncableDelivered: Array<{ orderId: string; targetStatus: 'تم_توصيلها'; row: SheetAuditRow; order: Order }> = [];
    const readyAutoImportRows: SheetAuditRow[] = [];
    let manualNeededCount = 0;

    if (uploadedFilesCount === 0) {
      return { syncableReturns, syncableDelivered, readyAutoImportRows, manualNeededCount };
    }

    const defaultWhId =
      (settings as unknown as { defaultWarehouseId?: string } | undefined)?.defaultWarehouseId ||
      settings?.warehouses?.find(w => w.isDefault)?.id ||
      settings?.warehouses?.[0]?.id ||
      'wh_main';

    const returnedStatuses = new Set([
      'مرتجع',
      'مرتجع_جزئي',
      'فشل_التوصيل',
      'ملغي',
      'مرتجع_بعد_الاستلام',
      'تمت_الاعادة_لشركة_الشحن'
    ]);
    const deliveredStatuses = new Set([
      'تم_التوصيل',
      'تم_توصيلها',
      'تم_التحصيل',
      'مدفوعة',
      'مرتجع',
      'ملغي'
    ]);

    for (const item of brandOrders) {
      if (item.sheetRow && item.orderId && item.matchedOrder) {
        if (item.deliveryStage === 'returned' && !returnedStatuses.has(item.matchedOrder.status)) {
          syncableReturns.push({
            orderId: item.orderId,
            targetStatus: 'مرتجع',
            row: item.sheetRow,
            order: item.matchedOrder
          });
        } else if (
          item.deliveryStage === 'delivered' &&
          !deliveredStatuses.has(item.matchedOrder.status)
        ) {
          syncableDelivered.push({
            orderId: item.orderId,
            targetStatus: 'تم_توصيلها',
            row: item.sheetRow,
            order: item.matchedOrder
          });
        }
      } else if (item.sheetRow && !item.orderId && settings) {
        const quote = resolveBostaShippingQuote(
          item.sheetRow.dropoffCity || '',
          item.sheetRow.dropoffCity || '',
          settings
        );
        const expectedProductPrice = Math.max(
          0,
          Math.round(((Number(item.sheetRow.sheetGrossAmount) || 0) - quote.price) * 100) / 100
        );
        const detection = detectInventoryProductsForSheetRow(
          item.sheetRow,
          settings.products || [],
          defaultWhId,
          expectedProductPrice,
          settings
        );
        if (detection.autoPicked.length > 0) {
          readyAutoImportRows.push(item.sheetRow);
        } else {
          manualNeededCount += 1;
        }
      }
    }

    return { syncableReturns, syncableDelivered, readyAutoImportRows, manualNeededCount };
  }, [brandOrders, uploadedFilesCount, settings]);

  // Apply delivery filter, cashout filter, store sync filter, search & sort
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows = brandOrders.filter(o => {
      if (deliveryFilter !== 'all' && o.deliveryStage !== deliveryFilter) return false;
      if (cashoutFilter !== 'all' && o.cashoutStage !== cashoutFilter) return false;
      if (storeSyncFilter === 'synced' && !o.orderId) return false;
      if (storeSyncFilter === 'unsynced' && Boolean(o.orderId)) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.trackingNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.brandName.toLowerCase().includes(q) ||
        (o.cashoutId || '').toLowerCase().includes(q) ||
        o.city.toLowerCase().includes(q)
      );
    });

    const sorted = [...rows];
    if (sortBy === 'highest_cod') {
      sorted.sort((a, b) => b.grossAmount - a.grossAmount);
    } else if (sortBy === 'highest_net') {
      sorted.sort((a, b) => b.netAmount - a.netAmount);
    } else if (sortBy === 'brand') {
      sorted.sort((a, b) => a.brandName.localeCompare(b.brandName, 'ar'));
    } else {
      sorted.sort((a, b) => b.sortTime - a.sortTime);
    }
    return sorted;
  }, [brandOrders, deliveryFilter, cashoutFilter, storeSyncFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const handleSelectBrand = (brand: string) => {
    setSelectedBrand(brand);
    setPage(1);
  };

  const handleExportBrandXlsx = () => {
    if (filteredOrders.length === 0) return;
    const rows = filteredOrders.map((o, idx) => ({
      '#': idx + 1,
      البراند: o.brandName,
      'رقم الأوردر': o.orderNumber,
      'رقم البوليصة': o.trackingNumber,
      العميل: o.customerName,
      الهاتف: o.customerPhone || '-',
      المحافظة: o.city || '-',
      التاريخ: o.dateStr || '-',
      'حالة التوصيل': o.deliveryLabel,
      'حالة الدفع': o.paymentLabel,
      'تحصيل COD (ج.م)': o.grossAmount,
      'مصاريف الشحن (ج.م)': o.feesAmount,
      'الصافي (ج.م)': o.netAmount,
      'حالة سحب الفلوس': o.cashoutLabel,
      'كود دفعة التحويل': o.cashoutId || '-',
      'تاريخ التحويل': o.cashoutDate || '-'
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'الأوردرات والماليات');
    const brandSlug = selectedBrand === 'all' ? 'all_brands' : selectedBrand.replace(/\s+/g, '_');
    XLSX.writeFile(wb, `orders_lifecycle_${brandSlug}.xlsx`);
    onNotify?.(`تم تصدير ${filteredOrders.length} أوردر لملف Excel بنجاح.`);
  };

  // Top 5 brands shown as direct segmented buttons; any extras placed in a clean dropdown
  const primaryBrands = brandStats.slice(0, 5);
  const overflowBrands = brandStats.slice(5);
  const isOverflowSelected =
    selectedBrand !== 'all' && !primaryBrands.some(b => b.name === selectedBrand);

  return (
    <div className="space-y-4">
      {/* 1. Streamlined Brand Filter & Contextual Export Bar */}
      {(brandStats.length > 0 || filteredOrders.length > 0) && (
        <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 ml-1 shrink-0">
              <Building2 className="w-3.5 h-3.5" />
              <span>البراند:</span>
            </span>

            <button
              type="button"
              onClick={() => handleSelectBrand('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                selectedBrand === 'all'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
              }`}
            >
              <span>الكل</span>
              <span className="font-mono tabular-nums opacity-85 mr-1.5">
                ({unifiedOrders.length.toLocaleString('en-US')})
              </span>
            </button>

            {primaryBrands.map(b => {
              const active = selectedBrand === b.name;
              return (
                <button
                  key={b.name}
                  type="button"
                  onClick={() => handleSelectBrand(b.name)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                      : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{b.name}</span>
                  <span className="font-mono tabular-nums opacity-75 mr-1.5">
                    ({b.total.toLocaleString('en-US')})
                  </span>
                </button>
              );
            })}

            {overflowBrands.length > 0 && (
              <select
                value={isOverflowSelected ? selectedBrand : ''}
                onChange={e => {
                  if (e.target.value) handleSelectBrand(e.target.value);
                }}
                aria-label="اختيار براند آخر"
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  isOverflowSelected
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <option value="">براندات أخرى ({overflowBrands.length})...</option>
                {overflowBrands.map(b => (
                  <option key={b.name} value={b.name}>
                    {b.name} ({b.total})
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportBrandXlsx}
            disabled={filteredOrders.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span>تصدير الجدول ({filteredOrders.length.toLocaleString('en-US')})</span>
          </button>
        </section>
      )}

      {/* Smart Bulk Actions Bar — Calm Single-Elevation Action Strip */}
      {uploadedFilesCount > 0 &&
        (bulkCandidates.syncableReturns.length > 0 ||
          bulkCandidates.syncableDelivered.length > 0 ||
          bulkCandidates.readyAutoImportRows.length > 0) && (
          <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 px-4 py-3.5 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <RefreshCw className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  إجراءات مزامنة سريعة جاهزة للتنفيذ
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  تحديث حالات الشحنات أو تنزيل الأوردرات المطابقة للمخزون بضغطة واحدة دون التأثير على الأوردرات اليدوية.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {bulkCandidates.syncableReturns.length > 0 && onBulkSyncSheetStatuses && (
                <button
                  type="button"
                  onClick={() => setBulkActionModal('sync_returns')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    تأكيد المرتجعات ({bulkCandidates.syncableReturns.length.toLocaleString('en-US')})
                  </span>
                </button>
              )}

              {bulkCandidates.syncableDelivered.length > 0 && onBulkSyncSheetStatuses && (
                <button
                  type="button"
                  onClick={() => setBulkActionModal('sync_delivered')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    تحديث المسلّم ({bulkCandidates.syncableDelivered.length.toLocaleString('en-US')})
                  </span>
                </button>
              )}

              {bulkCandidates.readyAutoImportRows.length > 0 && onBulkCreateOrdersFromSheet && (
                <button
                  type="button"
                  onClick={() => setBulkActionModal('bulk_import')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-bold transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>
                    تنزيل الجاهز ({bulkCandidates.readyAutoImportRows.length.toLocaleString('en-US')})
                  </span>
                </button>
              )}
            </div>
          </section>
        )}

      {/* 2. Executive 4-KPI Strip (Clickable Quick Filters) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setDeliveryFilter('all');
            setCashoutFilter('all');
            setPage(1);
          }}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            deliveryFilter === 'all' && cashoutFilter === 'all'
              ? 'border-slate-400 dark:border-slate-600 ring-2 ring-slate-900/5 dark:ring-white/5'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold">إجمالي الأوردرات والتوصيل</span>
            <Truck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2.5 font-mono tabular-nums text-2xl font-extrabold text-slate-900 dark:text-white leading-none">
            {kpis.totalCount.toLocaleString('en-US')}
            <span className="text-xs font-sans font-semibold text-slate-400 mr-1.5">أوردر</span>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              {kpis.deliveredCount} مسلّم ({kpis.deliveryRate}%)
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-600 dark:text-amber-400">{kpis.inTransitCount} بالطريق</span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-600 dark:text-rose-400">{kpis.returnedCount} مرتجع</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDeliveryFilter(prev => (prev === 'delivered' ? 'all' : 'delivered'));
            setCashoutFilter('all');
            setPage(1);
          }}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            deliveryFilter === 'delivered' && cashoutFilter === 'all'
              ? 'border-emerald-400 dark:border-emerald-500/80 ring-2 ring-emerald-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold">صافي التحصيل والمصاريف</span>
            <CreditCard className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2.5 font-mono tabular-nums text-2xl font-extrabold text-slate-900 dark:text-white leading-none">
            {formatEgp(kpis.totalNet)}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>تحصيل: {formatEgp(kpis.totalGross)}</span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-600 dark:text-rose-400">شحن: -{formatEgp(kpis.totalFees)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setCashoutFilter(prev => (prev === 'bank_confirmed' ? 'all' : 'bank_confirmed'));
            setDeliveryFilter('all');
            setPage(1);
          }}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            cashoutFilter === 'bank_confirmed'
              ? 'border-emerald-400 dark:border-emerald-500/80 ring-2 ring-emerald-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold">تم سحبه للبنك</span>
            <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2.5 font-mono tabular-nums text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 leading-none">
            {formatEgp(kpis.bankConfirmedNet + kpis.transferredPendingNet)}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              مؤكّد: {formatEgp(kpis.bankConfirmedNet)} ({kpis.bankConfirmedCount})
            </span>
            {kpis.transferredPendingCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-indigo-600 dark:text-indigo-400">
                  بانتظار التأكيد: {formatEgp(kpis.transferredPendingNet)} ({kpis.transferredPendingCount})
                </span>
              </>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setCashoutFilter(prev => (prev === 'in_bosta_wallet' ? 'all' : 'in_bosta_wallet'));
            setDeliveryFilter('all');
            setPage(1);
          }}
          className={`text-right bg-white dark:bg-[#0b1120] rounded-2xl border p-4 sm:p-5 transition-all duration-150 cursor-pointer ${
            cashoutFilter === 'in_bosta_wallet'
              ? 'border-amber-400 dark:border-amber-500/80 ring-2 ring-amber-500/10'
              : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-bold">محصّل ولم يُسحب بعد</span>
            <Wallet className="w-4 h-4 text-amber-500" />
          </div>
          <div
            className={`mt-2.5 font-mono tabular-nums text-2xl font-extrabold leading-none ${
              kpis.unwithdrawnNet > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatEgp(kpis.unwithdrawnNet)}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span>{kpis.unwithdrawnCount} أوردر بانتظار السحب</span>
            {kpis.inTransitValue > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>بالطريق: {formatEgp(kpis.inTransitValue)}</span>
              </>
            )}
          </div>
        </button>
      </section>

      {/* 3. Main Unified Orders Ledger — Search, Clean Filters & High-Legibility Table */}
      <section className="bg-white dark:bg-[#0b1120] rounded-2xl border border-slate-200/90 dark:border-slate-800/90 overflow-hidden shadow-xs">
        {/* Filter & Search Toolbar */}
        <div className="p-4 sm:px-5 border-b border-slate-100 dark:border-slate-800/80 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="بحث برقم الأوردر، البوليصة، اسم العميل، الهاتف، أو الدفعة..."
                className="w-full pr-9 pl-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/50 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 focus:bg-white dark:focus:bg-slate-900 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                النتائج:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {filteredOrders.length.toLocaleString('en-US')}
                </strong>
              </span>

              <div className="inline-flex items-center gap-1.5 text-xs">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as typeof sortBy)}
                  aria-label="ترتيب الأوردرات"
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="newest">الأحدث أولاً</option>
                  <option value="highest_cod">الأعلى تحصيل (COD)</option>
                  <option value="highest_net">الأعلى صافي</option>
                  <option value="brand">ترتيب حسب البراند</option>
                </select>
              </div>

              {(deliveryFilter !== 'all' || cashoutFilter !== 'all' || storeSyncFilter !== 'all' || searchQuery.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryFilter('all');
                    setCashoutFilter('all');
                    setStoreSyncFilter('all');
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>إعادة ضبط</span>
                </button>
              )}
            </div>
          </div>

          {/* Clean Segmented Filters */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/70">
              {(
                [
                  { id: 'all', label: 'كل التوصيل' },
                  { id: 'delivered', label: `مسلّم (${kpis.deliveredCount})` },
                  { id: 'in_transit', label: `بالطريق (${kpis.inTransitCount})` },
                  { id: 'returned', label: `مرتجع (${kpis.returnedCount})` }
                ] as const
              ).map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setDeliveryFilter(btn.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    deliveryFilter === btn.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/70">
              {(
                [
                  { id: 'all', label: 'كل السحب' },
                  { id: 'bank_confirmed', label: `وصل البنك (${kpis.bankConfirmedCount})` },
                  {
                    id: 'transferred_pending_bank',
                    label: `بانتظار التأكيد (${kpis.transferredPendingCount})`
                  },
                  { id: 'in_bosta_wallet', label: `لم يُسحب (${kpis.unwithdrawnCount})` }
                ] as const
              ).map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setCashoutFilter(btn.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cashoutFilter === btn.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800/70">
              {(
                [
                  { id: 'all', label: 'كل الربط' },
                  { id: 'synced', label: `مربوط (${storeSyncCounts.synced})` },
                  { id: 'unsynced', label: `غير مربوط (${storeSyncCounts.unsynced})` }
                ] as const
              ).map(btn => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setStoreSyncFilter(btn.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    storeSyncFilter === btn.id
                      ? btn.id === 'synced'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* High-Density Unified Orders Table */}
        {unifiedOrders.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <Package className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              لا توجد أوردرات معروضة حالياً
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              ارفع شيتات شركة الشحن من المنطقة بالأعلى لتظهر الأوردرات مع حالة التوصيل والتحصيل والتحويل للبنك تلقائياً.
            </p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-3">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              لا توجد أوردرات تطابق البحث أو الفلاتر الحالية.
            </p>
            <button
              type="button"
              onClick={() => {
                setDeliveryFilter('all');
                setCashoutFilter('all');
                setStoreSyncFilter('all');
                setSearchQuery('');
                setPage(1);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>عرض جميع الأوردرات</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead className="bg-slate-50/90 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-bold">الأوردر والعميل</th>
                  <th className="py-3 px-3 font-bold">حالة التوصيل</th>
                  <th className="py-3 px-3 font-bold">التحصيل والصافي</th>
                  <th className="py-3 px-3 font-bold">السحب للبنك</th>
                  <th className="py-3 px-3 font-bold text-center">المسار</th>
                  <th className="py-3 px-4 font-bold text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {paginatedOrders.map(item => {
                  const step1Done = item.deliveryStage === 'delivered';
                  const step1Fail = item.deliveryStage === 'returned';
                  const step2Done =
                    item.paymentStage === 'collected_cod' || item.paymentStage === 'paid_online';
                  const step3Done = item.cashoutStage === 'bank_confirmed';
                  const step3Pending = item.cashoutStage === 'transferred_pending_bank';

                  const isLandedFromSheet = Boolean(
                    item.orderId && item.matchedOrder?.platform === 'bosta_sheet_import'
                  );
                  const isLinkedToStore = Boolean(item.orderId && item.sheetRow);
                  const isNotYetInStore = Boolean(item.sheetRow && !item.orderId);

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      {/* 1. Order, Waybill, Brand, Customer */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {item.orderId ? (
                            <Link
                              to={`${orderBasePath}/${item.orderId}`}
                              className="font-mono tabular-nums font-extrabold text-slate-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline"
                            >
                              #{item.orderNumber}
                            </Link>
                          ) : (
                            <span className="font-mono tabular-nums font-extrabold text-slate-900 dark:text-white">
                              {item.orderNumber !== '-' ? `#${item.orderNumber}` : item.trackingNumber}
                            </span>
                          )}

                          {item.trackingNumber !== '-' && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                              <button
                                type="button"
                                onClick={() => onInspectWaybill(item.trackingNumber, item.cashoutId)}
                                title="فحص البوليصة فوراً"
                                className="font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {item.trackingNumber}
                              </button>
                            </>
                          )}

                          {isLandedFromSheet ? (
                            <span
                              title="تم تنزيل هذا الأوردر في أوردرات المتجر بنجاح"
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400"
                            >
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>نزل بالمتجر</span>
                              {item.matchedOrder?.stockDeducted && <span>(مخزون)</span>}
                            </span>
                          ) : isLinkedToStore ? (
                            <span
                              title="هذا الصف مربوط بأوردر موجود في المتجر"
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-teal-700 dark:text-teal-400"
                            >
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>مربوط بالمتجر</span>
                            </span>
                          ) : isNotYetInStore ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                              <span>غير مربوط بالمتجر</span>
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold truncate max-w-[170px]">
                            {item.customerName}
                          </span>
                          {item.customerPhone && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-slate-500">
                                {item.customerPhone}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-slate-400">
                          <span className="font-bold text-slate-500 dark:text-slate-400">
                            {item.brandName}
                          </span>
                          {item.city && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.city}</span>
                            </>
                          )}
                          {item.dateStr && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{item.dateStr}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* 2. Delivery Status */}
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div
                          className={`font-bold flex items-center gap-1.5 ${
                            item.deliveryStage === 'delivered'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.deliveryStage === 'returned'
                              ? 'text-rose-600 dark:text-rose-400'
                              : item.deliveryStage === 'in_transit'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.deliveryStage === 'delivered' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : item.deliveryStage === 'in_transit' ? (
                            <Truck className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{item.deliveryLabel}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 max-w-[165px] truncate">
                          {item.deliverySubtext}
                        </div>
                      </td>

                      {/* 3. Payment Status & Figures */}
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div
                          className={`font-bold ${
                            item.paymentStage === 'collected_cod'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.paymentStage === 'paid_online'
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : item.paymentStage === 'uncollected'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {item.paymentLabel}
                        </div>
                        <div className="mt-1 flex items-center gap-2 font-mono tabular-nums text-[11px]">
                          <span className="font-black text-slate-900 dark:text-white">
                            صافي: {formatEgp(item.netAmount)}
                          </span>
                          <span className="text-slate-400 text-[10px]">
                            (COD {formatEgp(item.grossAmount)}
                            {item.feesAmount > 0 ? ` · شحن -${formatEgp(item.feesAmount)}` : ''})
                          </span>
                        </div>
                        {item.matchedOrder && item.sheetRow && item.feesAmount > 0 && (() => {
                          const spread =
                            Math.round(
                              ((item.matchedOrder.shippingFee || 0) - item.feesAmount) * 100
                            ) / 100;
                          if (Math.abs(spread) < 0.5) return null;
                          return (
                            <div
                              className={`mt-0.5 text-[10px] font-mono tabular-nums font-bold ${
                                spread > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              فرق شحن العميل ({formatEgp(item.matchedOrder.shippingFee || 0)}):{' '}
                              {spread > 0 ? `+${formatEgp(spread)}` : formatEgp(spread)}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 4. Cashout / Bank Withdrawal Status */}
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div
                          className={`font-bold flex items-center gap-1.5 ${
                            item.cashoutStage === 'bank_confirmed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.cashoutStage === 'transferred_pending_bank'
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : item.cashoutStage === 'in_bosta_wallet'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {item.cashoutStage === 'bank_confirmed' ? (
                            <Landmark className="w-3.5 h-3.5 shrink-0" />
                          ) : item.cashoutStage === 'transferred_pending_bank' ? (
                            <Landmark className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Wallet className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{item.cashoutLabel}</span>
                        </div>

                        {item.cashoutId ? (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
                            {item.cashoutEntry ? (
                              <button
                                type="button"
                                onClick={() => onInspectCashout(item.cashoutEntry!)}
                                title="اضغط لعرض كل الأوردرات المرتبطة بهذه الدفعة"
                                className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {item.cashoutId}
                              </button>
                            ) : (
                              <span className="font-bold text-slate-600 dark:text-slate-300">
                                {item.cashoutId}
                              </span>
                            )}
                            {item.cashoutDate && (
                              <span className="text-slate-400 text-[10px]">· {item.cashoutDate}</span>
                            )}
                          </div>
                        ) : (
                          <div className="mt-1 text-[10px] text-slate-400">
                            {item.cashoutStage === 'in_bosta_wallet'
                              ? 'لم يصدر كود تحويل بعد'
                              : item.cashoutStage === 'no_payout_return'
                              ? 'بضاعة مرتجعة'
                              : 'بانتظار إغلاق دورة الشحن'}
                          </div>
                        )}
                      </td>

                      {/* 5. Compact 3-Step Visual Progress Track */}
                      <td className="py-3 px-3 align-middle whitespace-nowrap">
                        <div
                          className="flex flex-col items-center gap-1"
                          title="المسار: 1) التوصيل ← 2) التحصيل ← 3) السحب للبنك"
                        >
                          <div className="flex items-center gap-1 w-24">
                            <span
                              className={`h-1.5 flex-1 rounded-full ${
                                step1Done
                                  ? 'bg-emerald-500'
                                  : step1Fail
                                  ? 'bg-rose-500'
                                  : 'bg-amber-400'
                              }`}
                            />
                            <span
                              className={`h-1.5 flex-1 rounded-full ${
                                step2Done
                                  ? 'bg-emerald-500'
                                  : step1Fail
                                  ? 'bg-rose-300 dark:bg-rose-900'
                                  : 'bg-slate-200 dark:bg-slate-700'
                              }`}
                            />
                            <span
                              className={`h-1.5 flex-1 rounded-full ${
                                step3Done
                                  ? 'bg-emerald-500'
                                  : step3Pending
                                  ? 'bg-indigo-500'
                                  : 'bg-slate-200 dark:bg-slate-700'
                              }`}
                            />
                          </div>
                          <div className="text-[10px] text-slate-400 font-medium">
                            {step3Done
                              ? 'مكتمل 3/3'
                              : step3Pending
                              ? 'محوّل 2.5/3'
                              : step2Done
                              ? 'محصّل 2/3'
                              : step1Fail
                              ? 'مرتجع'
                              : 'شحن 1/3'}
                          </div>
                        </div>
                      </td>

                      {/* 6. Actions */}
                      <td className="py-3 px-4 align-middle text-center whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                          {item.sheetRow && !item.orderId && (
                            <button
                              type="button"
                              onClick={() => onOpenLinkOrImportModal(item.sheetRow!)}
                              title="ربط بأوردر متجر أو تنزيل كأوردر جديد مع خصم المخزون الموحّد"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer bg-[#008060] hover:bg-[#006b50] text-white"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>ربط / تنزيل</span>
                            </button>
                          )}
                          {item.orderId && (
                            item.sheetRow && onOpenEditOrderModal ? (
                              <button
                                type="button"
                                onClick={() => onOpenEditOrderModal(item.sheetRow!)}
                                title="تعديل بيانات الأوردر وحالته ومبلغ التحصيل والشحن"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 text-[11px] font-bold transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>تعديل</span>
                              </button>
                            ) : (
                              <Link
                                to={`${orderBasePath}/edit/${item.orderId}`}
                                title="تعديل بيانات الأوردر"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 text-[11px] font-bold transition-colors"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>تعديل</span>
                              </Link>
                            )
                          )}
                          {item.orderId && onDeleteOrderFromStore && (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteItem(item)}
                              title={
                                isLandedFromSheet
                                  ? 'إلغاء تنزيل الأوردر وحذفه من المتجر ومسح حركات المحفظة ورد المخزون'
                                  : 'فك الربط وحذف الأوردر من أوردرات المتجر مع مسح حركات المحفظة ورد المخزون'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/80 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Unlink className="w-3 h-3" />
                              <span>{isLandedFromSheet ? 'إلغاء النزول' : 'فك ربط / حذف'}</span>
                            </button>
                          )}
                          {item.sheetRow && item.orderId && (
                            <button
                              type="button"
                              onClick={() => onOpenLinkOrImportModal(item.sheetRow!)}
                              title="تسوية فرق سعر الشحن أو تغيير الربط"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>تسوية شحن</span>
                            </button>
                          )}
                          {item.trackingNumber !== '-' && (
                            <button
                              type="button"
                              onClick={() => onInspectWaybill(item.trackingNumber, item.cashoutId)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>فحص</span>
                            </button>
                          )}
                          {item.orderId && (
                            <Link
                              to={`${orderBasePath}/${item.orderId}`}
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-[11px] font-bold transition-opacity"
                            >
                              <span>الأوردر</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer Pagination & Quick Navigation Links */}
        {filteredOrders.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50/50 dark:bg-slate-900/40">
            <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              عرض {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('en-US')} –{' '}
              {Math.min(safePage * PAGE_SIZE, filteredOrders.length).toLocaleString('en-US')} من{' '}
              <strong className="text-slate-900 dark:text-white">
                {filteredOrders.length.toLocaleString('en-US')}
              </strong>{' '}
              أوردر
            </div>

            <div className="flex items-center gap-2">
              {errorsCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenErrorsCenter}
                  className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline ml-2 cursor-pointer"
                >
                  مركز الأخطاء ({errorsCount})
                </button>
              )}
              <button
                type="button"
                onClick={onOpenWallet}
                className="text-[11px] font-bold text-[#008060] dark:text-emerald-400 hover:underline ml-2 cursor-pointer"
              >
                فتح محفظة الصافي
              </button>
              <button
                type="button"
                onClick={onOpenAuditWorkspace}
                className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:underline ml-3 cursor-pointer"
              >
                التدقيق المحاسبي المفصّل
              </button>

              {totalPages > 1 && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label="الصفحة السابقة"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    aria-label="الصفحة التالية"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Confirm Unlink & Delete Order From Store Modal */}
      {pendingDeleteItem && pendingDeleteItem.orderId && onDeleteOrderFromStore && (() => {
        const linkedStoreOrder = orders.find(o => o.id === pendingDeleteItem.orderId);
        const stockUnits = linkedStoreOrder?.stockDeducted
          ? (linkedStoreOrder.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0)
          : 0;
        return (
          <div
            className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setPendingDeleteItem(null)}
          >
            <div
              className="bg-white dark:bg-[#0b1120] w-full max-w-md rounded-2xl border border-rose-200 dark:border-rose-900/60 shadow-2xl p-5 text-right space-y-4"
              dir="rtl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 border border-rose-200/70 dark:border-rose-800/60">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    فك ربط وحذف الأوردر #{pendingDeleteItem.orderNumber} من المتجر
                  </h3>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1">
                    {pendingDeleteItem.customerName !== '-' ? `العميل: ${pendingDeleteItem.customerName}` : ''}
                    {pendingDeleteItem.trackingNumber !== '-' ? ` · بوليصة #${pendingDeleteItem.trackingNumber}` : ''}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-900/50 p-3.5 text-xs text-rose-900 dark:text-rose-200 space-y-1.5 font-medium">
                <p className="font-black text-rose-700 dark:text-rose-300">سيتم تنفيذ الآتي تلقائياً:</p>
                <ul className="list-disc pr-4 space-y-1">
                  <li>حذف الأوردر من صفحة أوردرات المتجر وإلغاء علامة &quot;نزل بالمتجر&quot;.</li>
                  <li>مسح جميع حركات الأوردر من محفظة المتجر وعكس أثرها على الرصيد.</li>
                  <li>
                    {stockUnits > 0
                      ? `ردّ ${stockUnits} قطعة إلى المخزون الموحّد.`
                      : 'هذا الأوردر لم يخصم من المخزون الموحّد (لن يتأثر رصيد المخزون).'}
                  </li>
                  <li>سيظل صف البوليصة موجوداً في الشيت وتقدر تنزّله أو تربطه تاني في أي وقت.</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingDeleteItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = pendingDeleteItem.orderId!;
                    setPendingDeleteItem(null);
                    onDeleteOrderFromStore(targetId);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition-colors cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>تأكيد فك الربط والحذف</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Bulk Sync Returns / Delivered Confirmation Modal */}
      {(bulkActionModal === 'sync_returns' || bulkActionModal === 'sync_delivered') &&
        onBulkSyncSheetStatuses && (() => {
          const isReturns = bulkActionModal === 'sync_returns';
          const list = isReturns ? bulkCandidates.syncableReturns : bulkCandidates.syncableDelivered;
          const stockRestoreEstimate = isReturns
            ? list.reduce(
                (sum, it) =>
                  sum +
                  (it.order.stockDeducted
                    ? (it.order.items || []).reduce((s, p) => s + (Number(p.quantity) || 0), 0)
                    : 0),
                0
              )
            : 0;
          return (
            <div
              className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
              onClick={() => setBulkActionModal(null)}
            >
              <div
                className="bg-white dark:bg-[#0b1120] w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-right space-y-4"
                dir="rtl"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                        isReturns
                          ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200/70 dark:border-rose-800/60'
                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200/70 dark:border-emerald-800/60'
                      }`}
                    >
                      {isReturns ? <RotateCcw className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        {isReturns
                          ? `تأكيد تحويل ${list.length} أوردر إلى مرتجع`
                          : `تحديث ${list.length} أوردر إلى تم التوصيل`}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        تطبيق الحالة الفعلية الواردة من شركة الشحن على الطلبات المفتوحة بالمتجر.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBulkActionModal(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1.5">
                  {isReturns ? (
                    <>
                      <p>• تحويل حالة الأوردر والدفع إلى <strong>مرتجع</strong>.</p>
                      <p>
                        • رد الكميات للمخزون الموحّد:{' '}
                        <strong className="font-mono tabular-nums">
                          {stockRestoreEstimate > 0 ? `${stockRestoreEstimate} قطعة` : 'لا توجد كميات مخصومة لردها'}
                        </strong>
                        .
                      </p>
                      <p>• تطبيق رسوم المرتجع تلقائياً حسب إعدادات المتجر (دون تكرار إن وُجدت).</p>
                    </>
                  ) : (
                    <>
                      <p>• تحديث حالة الأوردرات من في الطريق إلى <strong>تم توصيلها</strong>.</p>
                      <p>• تجهيزها لاعتماد التحصيل وإغلاق دورة المحفظة عند تسوية الدفعة.</p>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setBulkActionModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const payload = list.map(it => ({
                        orderId: it.orderId,
                        targetStatus: it.targetStatus,
                        row: it.row
                      }));
                      setBulkActionModal(null);
                      const res = onBulkSyncSheetStatuses(payload);
                      onNotify?.(
                        isReturns
                          ? `تم تحديث ${res.updatedCount} أوردر كمرتجع${
                              res.restoredUnits > 0 ? ` · رد ${res.restoredUnits} قطعة للمخزون` : ''
                            }${res.returnFeesCount > 0 ? ` · تطبيق رسوم مرتجع على ${res.returnFeesCount} أوردر` : ''}.`
                          : `تم تحديث حالة ${res.updatedCount} أوردر إلى تم توصيلها بنجاح.`
                      );
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-black transition-colors cursor-pointer ${
                      isReturns ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#008060] hover:bg-[#006e52]'
                    }`}
                  >
                    <span>{isReturns ? 'تأكيد المرتجعات' : 'تحديث الآن'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Bulk Auto-Import Ready Sheet Rows Modal */}
      {bulkActionModal === 'bulk_import' && onBulkCreateOrdersFromSheet && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setBulkActionModal(null)}
        >
          <div
            className="bg-white dark:bg-[#0b1120] w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-right space-y-4"
            dir="rtl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 border border-indigo-200/70 dark:border-indigo-800/60">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    تنزيل جماعي للأوردرات المطابقة للمخزون ({bulkCandidates.readyAutoImportRows.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    سيتم إنشاء أوردرات المتجر آلياً للصفوف التي تم التعرّف على منتجها من وصف الشيت أو السعر.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBulkActionModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 p-3">
                <div className="text-emerald-700 dark:text-emerald-300 font-bold">جاهز للتنزيل الآلي</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-black text-emerald-800 dark:text-emerald-200">
                  {bulkCandidates.readyAutoImportRows.length.toLocaleString('en-US')}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 p-3">
                <div className="text-amber-700 dark:text-amber-300 font-bold">يتطلب مطابقة يدوية</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-black text-amber-800 dark:text-amber-200">
                  {bulkCandidates.manualNeededCount.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                أسلوب احتساب مصاريف الشحن للمتجر:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBulkImportBillingMode('carrier_all_inclusive')}
                  className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                    bulkImportBillingMode === 'carrier_all_inclusive'
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-black">خصم إجمالي مصاريف بوسطة (الافتراضي)</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    خصم صافي مصاريف الشحن المعتمدة كما وردت في تسوية شركة الشحن.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setBulkImportBillingMode('store_company_fees')}
                  className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                    bulkImportBillingMode === 'store_company_fees'
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-black">تسعيرة المتجر + الرسوم القياسية</div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    يعتمد سعر شحن المحافظة بالمتجر + الضريبة والرسوم دون كشف تكلفة الناقل الداخلية.
                  </div>
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={bulkImportDeductStock}
                onChange={e => setBulkImportDeductStock(e.target.checked)}
                className="w-4 h-4 rounded accent-[#008060]"
              />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                خصم الكميات تلقائياً من المخزون الموحّد للأوردرات غير المرتجعة
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBulkActionModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const rowsToImport = bulkCandidates.readyAutoImportRows;
                  const mode = bulkImportBillingMode;
                  const deduct = bulkImportDeductStock;
                  setBulkActionModal(null);
                  const res = onBulkCreateOrdersFromSheet({
                    rows: rowsToImport,
                    billingMode: mode,
                    deductInventory: deduct
                  });
                  onNotify?.(
                    `تم تنزيل ${res.importedCount} أوردر تلقائياً${
                      res.totalDeductedUnits > 0 ? ` · خصم ${res.totalDeductedUnits} قطعة من المخزون` : ''
                    }${res.skippedDuplicate > 0 ? ` · تخطي ${res.skippedDuplicate} مكرر` : ''}.`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#008060] hover:bg-[#006e52] text-white text-xs font-black transition-colors cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                <span>تأكيد التنزيل الجماعي</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
