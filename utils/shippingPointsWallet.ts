import { Order, Settings, ShippingPointsTransaction, Treasury, Wallet } from '../types';
import {
  calculateBostaVat,
  calculateCodFee,
  calculateInsuranceFee,
  calculateOrderProfitLoss,
  getCompanySpecificFees,
  getEffectiveInspectionFee,
  getEffectiveInsuranceRate,
  getStandardShippingFee,
  isPosOrDirectOrder
} from './financials';
import { ensureStoreCommerceState } from './commerceEcosystem';

export const computeCentralWalletAvailableBalance = (
  wallet: Wallet | undefined,
  orders: Order[],
  settings: Settings,
  treasury?: Treasury
): number => {
  const liveBalance = (wallet?.transactions || []).reduce((sum, t) => {
    const amount = Number(t.amount) || 0;
    const catStr = String(t.category || '');
    const typeStr = String(t.type || '');
    if (
      catStr.startsWith('supply_') ||
      catStr === 'supply_purchase' ||
      catStr === 'supply_deposit' ||
      catStr === 'supply_funding' ||
      catStr === 'supply_withdrawal' ||
      catStr === 'supplier_payment' ||
      catStr === 'inventory_purchase' ||
      t.details?.destinationType === 'supply_wallet' ||
      (t.id && String(t.id).endsWith('-in') && (t.note?.includes('محفظة التوريد') || t.note?.includes('التوريد')))
    ) {
      return sum;
    }
    if ((t.details?.paidByPartnerId || t.details?.expensePaidBy || t.note?.includes('دفعهم') || t.note?.includes('شريك')) && !t.note?.includes('المحفظة المركزية')) return sum;
    if (t.details?.cashHolderId || (t.details?.expensePaidBy && t.note?.includes('عهدة'))) return sum;

    if (catStr === 'treasury_sync' || typeStr === 'تحويل' || (t.id && String(t.id).startsWith('TR-'))) {
      const treasuryTxId = t.details?.treasuryTxId || String(t.id).replace('TR-', '').replace('-out', '').replace('-in', '');
      const tTx = treasury?.transactions?.find((x: any) => x.id === treasuryTxId);
      if (tTx) {
        if (tTx.fromAccountId === 'main_wallet' && tTx.toAccountId === 'supply_wallet') return sum - amount;
        if (tTx.fromAccountId === 'supply_wallet' && tTx.toAccountId === 'main_wallet') return sum + amount;
        if (tTx.fromAccountId === 'main_wallet') return sum - amount;
        if (tTx.toAccountId === 'main_wallet') return sum + amount;
        return sum;
      }
      if (t.details?.toAccountId === 'supply_wallet' || t.note?.includes('إلى محفظة التوريد') || t.note?.includes('إلى التوريد') || (t.id && String(t.id).endsWith('-out'))) return sum - amount;
      if (t.details?.fromAccountId === 'supply_wallet' || t.note?.includes('من محفظة التوريد') || t.note?.includes('من التوريد')) return sum + amount;
      if (t.details?.fromAccountId === 'main_wallet' || t.type === 'سحب') return sum - amount;
      if (t.details?.toAccountId === 'main_wallet' || t.type === 'إيداع') return sum + amount;
      if (t.note?.includes('إنستاباي') || t.note?.includes('بنك') || t.note?.includes('إيداع')) return sum + amount;
      return sum;
    }

    if (t.type === 'إيداع') {
      if (t.status === 'cancelled') return sum;
      if (t.status === 'pending' && (t.category === 'wallet_charge' || t.category === 'charge')) return sum;
      return sum + amount;
    }
    if (t.type === 'سحب') {
      if (t.details?.treasuryAccountId && t.details.treasuryAccountId !== 'main_wallet') return sum;
      return t.status === 'cancelled' ? sum : sum - amount;
    }
    return sum;
  }, 0);

  const autoClosingDiff = settings?.enableAutoClosingDifference
    ? Math.abs(
        orders
          .filter(o => ['تم_توصيلها', 'تم_التوصيل', 'تم_التحصيل', 'مدفوعة', 'مرتجع_جزئي'].includes(o.status))
          .reduce((sum, o) => sum + (calculateOrderProfitLoss(o, settings).closingDifference || 0), 0)
      )
    : settings?.hiddenWalletAmount || 0;
  const hidden = settings?.enableHiddenWalletAmount ? autoClosingDiff : 0;
  return Math.max(0, r2(liveBalance - hidden));
};

export const SHIPPING_POINTS_PRE_DISPATCH_STATUSES = [
  'في_انتظار_المكالمة',
  'جاري_المراجعة',
  'قيد_التنفيذ',
  'مؤجل',
  'مجدول',
  'مؤكد'
];

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/**
 * Returns true when an order uses the Shipping Points Wallet (prepaid upfront shipping & carrier fees)
 * instead of postpaid deduction from COD collection.
 */
export const isShippingPointsPaidOrder = (order?: Partial<Order> | null): boolean => {
  if (!order) return false;
  return order.shippingBillingMode === 'shipping_points' || order.payWithBostaPoints === true;
};

/**
 * Returns the active prepaid shipping points covering this order's carrier fees (0 if postpaid or refunded before dispatch).
 */
export const getEffectivePrepaidShippingPoints = (order?: Partial<Order> | null): number => {
  if (!isShippingPointsPaidOrder(order)) return 0;
  if (order?.shippingPointsRefundedAt) return 0;
  const base = Math.max(0, Number(order?.shippingPointsDeducted || 0));
  const extra = Math.max(0, Number(order?.shippingPointsExtraDeducted || 0));
  return r2(base + extra);
};

export interface ShippingPointsCostBreakdown {
  baseShipping: number;
  insuranceFee: number;
  inspectionFee: number;
  vatValue: number;
  codFee: number;
  flexShipCompanyFee: number;
  totalPoints: number;
}

/**
 * Computes the complete upfront Prepaid Shipping Wallet deduction (in EGP) for an order,
 * strictly following the shipping company settings (base shipping by area/weight, insurance,
 * inspection fee, VAT, and COD fee).
 */
export const calculateOrderShippingPointsCost = (
  order: Partial<Order>,
  settings?: Settings
): ShippingPointsCostBreakdown => {
  const safeOrder = (order || {}) as Order;
  if (isPosOrDirectOrder(safeOrder)) {
    return {
      baseShipping: 0,
      insuranceFee: 0,
      inspectionFee: 0,
      vatValue: 0,
      codFee: 0,
      flexShipCompanyFee: 0,
      totalPoints: 0
    };
  }

  const manualShippingFee =
    safeOrder.isManualShippingOverride && safeOrder.shippingFee !== undefined
      ? Math.max(0, Number(safeOrder.shippingFee) || 0)
      : null;

  const standardCarrierShipping = settings ? getStandardShippingFee(safeOrder, settings) : 0;
  const baseShipping = r2(
    manualShippingFee !== null
      ? manualShippingFee
      : standardCarrierShipping > 0
      ? standardCarrierShipping
      : Math.max(0, Number(safeOrder.shippingFee) || 0)
  );

  const compFees = getCompanySpecificFees(settings, safeOrder.shippingCompany);
  const useCustom = compFees?.useCustomFees ?? false;

  const isInsured = safeOrder.isInsured ?? true;
  const insuranceRate = settings
    ? useCustom
      ? Number(compFees?.insuranceFeePercent ?? 0)
      : getEffectiveInsuranceRate(safeOrder, settings)
    : 0;
  const rawInsurance =
    safeOrder.insuranceFee !== undefined &&
    safeOrder.insuranceFee !== null &&
    Number(safeOrder.insuranceFee) > 0
      ? Number(safeOrder.insuranceFee)
      : isInsured && settings
      ? calculateInsuranceFee({ ...safeOrder, shippingFee: baseShipping }, insuranceRate, settings)
      : 0;
  const insuranceFee = isInsured ? r2(Math.max(0, rawInsurance)) : 0;

  const allowInspection =
    safeOrder.includeInspectionFee !== false && safeOrder.allowOpenShipment !== false;
  const defaultInspection = settings
    ? useCustom
      ? Number(compFees?.inspectionFee ?? 0)
      : getEffectiveInspectionFee(safeOrder, settings)
    : 0;
  const rawInspection =
    safeOrder.inspectionFee !== undefined &&
    safeOrder.inspectionFee !== null &&
    Number(safeOrder.inspectionFee) > 0
      ? Number(safeOrder.inspectionFee)
      : defaultInspection;
  const inspectionFee = allowInspection ? r2(Math.max(0, rawInspection)) : 0;

  const codFee = settings
    ? r2(Math.max(0, calculateCodFee({ ...safeOrder, shippingFee: baseShipping }, settings)))
    : r2(Math.max(0, Number(safeOrder.codFee || 0)));

  const vatValue = settings
    ? r2(
        Math.max(
          0,
          calculateBostaVat(
            { ...safeOrder, shippingFee: baseShipping, isManualShippingOverride: true },
            insuranceFee,
            settings
          )
        )
      )
    : r2(Math.max(0, Number(safeOrder.vatValue || 0)));

  const flexShipCompanyFee = 0;

  const totalPoints = r2(baseShipping + insuranceFee + inspectionFee + vatValue + codFee + flexShipCompanyFee);

  return {
    baseShipping,
    insuranceFee,
    inspectionFee,
    vatValue,
    codFee,
    flexShipCompanyFee,
    totalPoints
  };
};

export const getShippingPointsBalance = (settings?: Partial<Settings> | null, storeId?: string): number => {
  const commerce = ensureStoreCommerceState(settings, storeId);
  return r2(Number(commerce.shippingPointsBalance || 0));
};

export const getShippingPointsTransactions = (
  settings?: Partial<Settings> | null,
  storeId?: string
): ShippingPointsTransaction[] => {
  const commerce = ensureStoreCommerceState(settings, storeId);
  return Array.isArray(commerce.shippingPointsTransactions) ? commerce.shippingPointsTransactions : [];
};

export interface ApplyShippingPointsDeltaParams {
  settings: Settings;
  storeId?: string;
  deltaPoints: number; // positive = credit, negative = debit
  type: ShippingPointsTransaction['type'];
  titleAr: string;
  notes?: string;
  orderId?: string;
  orderNumber?: string;
  performedBy?: string;
  txId?: string;
  breakdown?: ShippingPointsTransaction['breakdown'];
}

export const applyShippingPointsDeltaToSettings = ({
  settings,
  storeId,
  deltaPoints,
  type,
  titleAr,
  notes,
  orderId,
  orderNumber,
  performedBy,
  txId,
  breakdown
}: ApplyShippingPointsDeltaParams): { nextSettings: Settings; transaction: ShippingPointsTransaction; nextBalance: number } => {
  const prevState = ensureStoreCommerceState(settings, storeId);
  const currentBal = r2(Number(prevState.shippingPointsBalance || 0));
  const cleanDelta = r2(deltaPoints);
  const nextBalance = r2(Math.max(0, currentBal + cleanDelta));
  const nowIso = new Date().toISOString();

  const existingTxs = Array.isArray(prevState.shippingPointsTransactions)
    ? prevState.shippingPointsTransactions
    : [];

  if (txId && existingTxs.some(t => t.id === txId)) {
    const existing = existingTxs.find(t => t.id === txId)!;
    return { nextSettings: settings, transaction: existing, nextBalance: currentBal };
  }

  const transaction: ShippingPointsTransaction = {
    id: txId || `SPT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: nowIso,
    type,
    pointsDelta: cleanDelta,
    balanceAfter: nextBalance,
    orderId,
    orderNumber,
    titleAr,
    notes,
    performedBy,
    breakdown
  };

  const nextSettings: Settings = {
    ...settings,
    commerceState: {
      ...prevState,
      shippingPointsBalance: nextBalance,
      shippingPointsTransactions: [transaction, ...existingTxs].slice(0, 300)
    }
  };

  return { nextSettings, transaction, nextBalance };
};

export const canRefundShippingPointsOnCancel = (
  previousStatus: string,
  order?: Partial<Order> | null
): boolean => {
  if (!order || !isShippingPointsPaidOrder(order)) return false;
  if (order.shippingPointsRefundedAt) return false;
  const deducted = Number(order.shippingPointsDeducted || 0);
  if (deducted <= 0) return false;
  const hasWaybill = Boolean((order.waybillNumber || '').trim());
  if (hasWaybill) return false;
  return SHIPPING_POINTS_PRE_DISPATCH_STATUSES.includes(previousStatus);
};
